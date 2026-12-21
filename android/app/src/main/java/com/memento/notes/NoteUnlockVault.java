package com.memento.notes;

import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.fingerprint.FingerprintManager;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.text.InputFilter;
import android.text.InputType;
import android.util.Base64;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.Mac;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/** Device-local shortcuts to the existing encrypted note password. No PIN/password is persisted in plaintext. */
final class NoteUnlockVault {
    interface Result { void finish(String status, String secret); }
    private static final String PIN_KEY = "memento.note.pin.v1";
    private static final String RECOVERY_KEY = "memento.note.account-recovery.v1";
    private final NotesHostActivity activity;
    private final SharedPreferences prefs;
    private AlertDialog dialog;
    private CancellationSignal signal;
    private Result pending;
    private int generation;

    NoteUnlockVault(NotesHostActivity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("memento-note-unlock-vault", Context.MODE_PRIVATE);
    }

    private static String identity(String id, String salt) throws Exception {
        if (id == null || id.isEmpty() || id.length() > 128 || salt == null || salt.length() != 24 ||
                Base64.decode(salt, Base64.DEFAULT).length != 16) throw new IllegalArgumentException("Invalid note");
        return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(
                (id + "\n" + salt).getBytes(StandardCharsets.UTF_8)), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }
    boolean has(String id, String salt) {
        try { return prefs.contains(identity(id,salt)+".pin"); } catch (Exception e) { return false; }
    }
    void forget(String id, String salt) {
        try {
            String key=identity(id,salt);
            prefs.edit().remove(key+".pin").remove(key+".bio").remove(key+".attempts")
                    .remove(key+".until").remove(key+".elapsed").remove(key+".recovery").remove(key+".account").commit();
            keyStore().deleteEntry(bioAlias(key));
        } catch (Exception ignored) {}
    }
    private static KeyStore keyStore() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null); return store;
    }
    private static SecretKey pinMaster() throws Exception {
        KeyStore store=keyStore();
        if (store.containsAlias(PIN_KEY)) return (SecretKey)store.getKey(PIN_KEY,null);
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(PIN_KEY,KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_VERIFY)
                .setDigests(KeyProperties.DIGEST_SHA256).build());
        return generator.generateKey();
    }
    private static SecretKey pinKey(String identity,String pin) throws Exception {
        Mac mac=Mac.getInstance("HmacSHA256"); mac.init(pinMaster());
        byte[] raw=mac.doFinal(("note-pin-v1:"+identity+":"+pin).getBytes(StandardCharsets.UTF_8));
        try { return new SecretKeySpec(raw,"AES"); } finally { Arrays.fill(raw,(byte)0); }
    }
    private static Cipher cipher(int mode,SecretKey key,String identity,byte[] iv) throws Exception {
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        if (mode==Cipher.ENCRYPT_MODE) cipher.init(mode,key);
        else cipher.init(mode,key,new GCMParameterSpec(128,iv));
        return cipher;
    }
    private static String seal(Cipher cipher,String secret,String identity) throws Exception {
        cipher.updateAAD(identity.getBytes(StandardCharsets.UTF_8));
        return Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(
                cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
    }
    private static String unseal(Cipher cipher,byte[] data,String identity) throws Exception {
        cipher.updateAAD(identity.getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(data),StandardCharsets.UTF_8);
    }
    private static boolean isRecoveryKey(String token){
        return token!=null&&token.matches("rk1:[A-Za-z0-9+/]{43}=");
    }
    private static synchronized SecretKey recoveryMaster() throws Exception {
        KeyStore store=keyStore();
        if(store.containsAlias(RECOVERY_KEY))return (SecretKey)store.getKey(RECOVERY_KEY,null);
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(RECOVERY_KEY,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
    private static String protectRecovery(String identity,String token) throws Exception {
        if(!isRecoveryKey(token))throw new IllegalArgumentException("Invalid recovery key");
        return seal(cipher(Cipher.ENCRYPT_MODE,recoveryMaster(),identity,null),token,identity);
    }
    boolean cacheRecovery(String id,String salt,String token){
        try{
            String identity=identity(id,salt);
            if(!prefs.contains(identity+".pin")||!isRecoveryKey(token))return false;
            if(prefs.contains(identity+".recovery"))return true;
            return prefs.edit().putString(identity+".recovery",protectRecovery(identity,token)).commit();
        }catch(Exception e){return false;}
    }
    boolean hasRecovery(String id,String salt){try{return prefs.contains(identity(id,salt)+".recovery");}catch(Exception e){return false;}}
    String recoveryForSync(String id,String salt){
        try{
            String identity=identity(id,salt),encrypted=prefs.getString(identity+".recovery",null);
            if(encrypted==null)return "";
            byte[][] data=blob(encrypted);
            String token=unseal(cipher(Cipher.DECRYPT_MODE,recoveryMaster(),identity,data[0]),data[1],identity);
            return isRecoveryKey(token)?token:"";
        }catch(Exception e){return "";}
    }
    private static byte[][] blob(String value) {
        String[] parts=value.split("\\.",-1);
        if(parts.length!=2) throw new IllegalArgumentException("Invalid vault");
        return new byte[][]{Base64.decode(parts[0],Base64.NO_WRAP),Base64.decode(parts[1],Base64.NO_WRAP)};
    }
    private static String bioAlias(String identity) { return "memento.note.bio."+identity; }
    private boolean canBiometric() {
        try {
            if (Build.VERSION.SDK_INT>=30) return activity.getSystemService(BiometricManager.class)
                    .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)==BiometricManager.BIOMETRIC_SUCCESS;
            if (Build.VERSION.SDK_INT==29) return activity.getSystemService(BiometricManager.class)
                    .canAuthenticate()==BiometricManager.BIOMETRIC_SUCCESS;
            if (Build.VERSION.SDK_INT==28) {
                FingerprintManager fp=activity.getSystemService(FingerprintManager.class);
                return fp!=null && fp.isHardwareDetected() && fp.hasEnrolledFingerprints();
            }
        } catch (Exception ignored) {}
        return false;
    }
    private static SecretKey newBioKey(String identity) throws Exception {
        KeyStore store=keyStore(); String alias=bioAlias(identity);store.deleteEntry(alias);
        KeyGenParameterSpec.Builder spec=new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setUserAuthenticationRequired(true).setInvalidatedByBiometricEnrollment(true);
        if(Build.VERSION.SDK_INT>=30) spec.setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG);
        else spec.setUserAuthenticationValidityDurationSeconds(-1);
        KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
        generator.init(spec.build());return generator.generateKey();
    }
    private boolean start(Result callback) {
        if(pending!=null || activity.isFinishing() || activity.isDestroyed()) { callback.finish("cancel",null);return false; }
        pending=callback;generation++;return true;
    }
    void cancel() { finish("cancel",null); }
    private void finish(String status,String secret) {
        if(pending==null)return;
        Result result=pending;pending=null;generation++;
        if(dialog!=null){dialog.dismiss();dialog=null;}
        if(signal!=null){signal.cancel();signal=null;}
        result.finish(status,secret);
    }
    private void pinDialog(String title,String hint,String positive,String alternative, Runnable alternate,
                           java.util.function.Function<EditText[],Boolean> next, boolean twice) {
        LinearLayout layout=new LinearLayout(activity);
        layout.setOrientation(LinearLayout.VERTICAL);
        int pad=(int)(24*activity.getResources().getDisplayMetrics().density);
        layout.setPadding(pad,0,pad,0);
        EditText[] fields=new EditText[twice?2:1];
        for(int i=0;i<fields.length;i++){
            EditText input=new EditText(activity);input.setSingleLine(true);
            input.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_VARIATION_PASSWORD);
            input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(4)});
            input.setHint(i==0?"4-digit PIN":"Confirm PIN"); input.setSaveEnabled(false);
            fields[i]=input;layout.addView(input);
        }
        AlertDialog.Builder builder=new AlertDialog.Builder(activity).setTitle(title).setMessage(hint).setView(layout)
                .setPositiveButton(positive,null).setNegativeButton("Cancel",(d,w)->finish("cancel",null));
        if(alternative!=null)builder.setNeutralButton(alternative,(d,w)->alternate.run());
        AlertDialog d=builder.create(); dialog=d;
        d.setOnCancelListener(x->finish("cancel",null));
        d.show();d.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        d.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        fields[0].requestFocus();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(next.apply(fields)){for(EditText field:fields)field.setText("");d.dismiss();if(dialog==d)dialog=null;}
        });
    }
    void enroll(String id,String salt,String secret,Result result) {
        if(!start(result))return;
        try {
            String identity=identity(id,salt);
            if(secret==null||secret.length()<8||secret.length()>512){finish("error",null);return;}
            pinDialog("Set note PIN","Choose a 4-digit PIN for this device.","Continue",null,null,fields->{
                String pin=fields[0].getText().toString();
                if(!pin.matches("[0-9]{4}")){fields[0].setError("Enter four digits");return false;}
                if(!pin.contentEquals(fields[1].getText())){fields[1].setError("PINs do not match");return false;}
                try {
                    String encrypted=seal(cipher(Cipher.ENCRYPT_MODE,pinKey(identity,pin),identity,null),secret,identity);
                    // Commit before enabling the shortcut. The PIN is never stored.
                    SharedPreferences.Editor update=prefs.edit().putString(identity+".pin",encrypted).remove(identity+".bio")
                            .remove(identity+".attempts").remove(identity+".until").remove(identity+".elapsed");
                    if(isRecoveryKey(secret))update.putString(identity+".recovery",protectRecovery(identity,secret)).putBoolean(identity+".account",true);
                    if(!update.commit())
                        throw new IllegalStateException("Cannot save PIN");
                    if(canBiometric()) enrollBiometric(identity,secret,false);
                    else finish("ok",null);
                } catch(Exception ex){finish("error",null);}
                return true;
            },true);
        } catch(Exception e){finish("error",null);}
    }
    private void enrollBiometric(String identity,String secret,boolean unlockAfter) {
        String output=unlockAfter?secret:null;
        if(Build.VERSION.SDK_INT<28){finish("ok",output);return;}
        try {
            Cipher c=cipher(Cipher.ENCRYPT_MODE,newBioKey(identity),identity,null);
            prompt("Enable biometric unlock","Use your fingerprint or supported face unlock", "Use PIN only",c,authenticated->{
                try {
                    if(!prefs.edit().putString(identity+".bio",seal(authenticated,secret,identity)).commit()) throw new IllegalStateException();
                } catch(Exception ignored) {}
                finish("ok",output);
            },()->finish("ok",output));
        } catch(Exception e){finish("ok",output);}
    }
    void unlock(String id,String salt,Result result) {
        if(!start(result))return;
        try {
            String identity=identity(id,salt);
            if(!prefs.contains(identity+".pin")){finish("recovery",null);return;}
            String stored=prefs.getString(identity+".bio",null);
            if(canBiometric() && stored!=null && Build.VERSION.SDK_INT>=28){
                try {
                    byte[][] data=blob(stored);
                    SecretKey key=(SecretKey)keyStore().getKey(bioAlias(identity),null);
                    Cipher c=cipher(Cipher.DECRYPT_MODE,key,identity,data[0]);
                    prompt("Unlock note","Authenticate with your biometric","Use PIN",c,authenticated->{
                        try {finish("ok",unseal(authenticated,data[1],identity));}
                        catch(Exception ex){prefs.edit().remove(identity+".bio").commit();showPin(identity);}
                    },()->showPin(identity));
                    return;
                } catch(Exception ignored){prefs.edit().remove(identity+".bio").commit();} // Key can be invalidated when biometrics change.
            }
            showPin(identity);
        } catch(Exception e){finish("recovery",null);}
    }
    private void prompt(String title,String subtitle,String fallback,Cipher c,java.util.function.Consumer<Cipher> success,Runnable alternate) {
        if(Build.VERSION.SDK_INT<28){alternate.run();return;}
        // The callback is bound to this request; stale results after backgrounding are ignored.
        int token=generation;
        CancellationSignal cancel=new CancellationSignal();signal=cancel;
        BiometricPrompt.Builder builder=new BiometricPrompt.Builder(activity).setTitle(title).setSubtitle(subtitle)
                .setNegativeButton(fallback,activity.getMainExecutor(),(d,w)->{if(token==generation&&pending!=null){signal=null;alternate.run();}});
        if(Build.VERSION.SDK_INT>=30)builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        builder.build().authenticate(new BiometricPrompt.CryptoObject(c),cancel,activity.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){
                if(token!=generation||pending==null||signal!=cancel)return;signal=null;
                if(result.getCryptoObject()==null||result.getCryptoObject().getCipher()==null){alternate.run();return;}
                success.accept(result.getCryptoObject().getCipher());
            }
            @Override public void onAuthenticationError(int code,CharSequence message){
                if(token!=generation||pending==null||signal!=cancel)return;signal=null;
                if((code==BiometricPrompt.BIOMETRIC_ERROR_CANCELED||code==BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED)&&!"Use PIN only".equals(fallback))finish("cancel",null);
                else alternate.run();
            }
        });
    }
    private long waitMillis(String identity) {
        long wall=Math.max(0,prefs.getLong(identity+".until",0)-System.currentTimeMillis());
        long elapsed=prefs.getLong(identity+".elapsed",0)-SystemClock.elapsedRealtime();
        // Bound any wall clock rollback; elapsed time additionally protects a running device.
        return Math.max(Math.min(wall,900_000),Math.min(Math.max(0,elapsed),900_000));
    }
    private void showPin(String identity){
        if(pending==null)return;
        pinDialog("Unlock note","Enter your 4-digit PIN.","Unlock",prefs.getBoolean(identity+".account",false)?null:"Password",()->finish("recovery",null),fields->{
            long wait=waitMillis(identity);
            if(wait>0){fields[0].setError("Try again in "+((wait+999)/1000)+" seconds");return false;}
            String pin=fields[0].getText().toString();
            if(!pin.matches("[0-9]{4}")){fields[0].setError("Enter four digits");return false;}
            try{
                byte[][] data=blob(prefs.getString(identity+".pin",""));
                String secret=unseal(cipher(Cipher.DECRYPT_MODE,pinKey(identity,pin),identity,data[0]),data[1],identity);
                if(!prefs.edit().remove(identity+".attempts").remove(identity+".until").remove(identity+".elapsed").commit()){
                    finish("error",null);return true;
                }
                if(canBiometric()&&!prefs.contains(identity+".bio"))enrollBiometric(identity,secret,true);
                else finish("ok",secret);return true;
            }catch(Exception e){
                int attempts=Math.min(20,prefs.getInt(identity+".attempts",0)+1);
                long delay=attempts<5?0:Math.min(900_000L,30_000L<<(Math.min(5,attempts-5)));
                if(!prefs.edit().putInt(identity+".attempts",attempts).putLong(identity+".until",System.currentTimeMillis()+delay)
                        .putLong(identity+".elapsed",SystemClock.elapsedRealtime()+delay).commit()){finish("error",null);return true;}
                fields[0].setText("");fields[0].setError(delay>0?"Too many attempts. Wait "+delay/1000+" seconds.":"Incorrect PIN");
                return false;
            }
        },false);
    }
}
