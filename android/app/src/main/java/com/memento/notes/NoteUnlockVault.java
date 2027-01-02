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
    // Independent switches make both experiments reversible without changing
    // keys, ciphertext, recovery tokens, or the existing platform prompt.
    private volatile boolean customFingerprint=true;
    private static volatile boolean fingerprintHardwareReady;
    private boolean prewarmEnabled=true;
    private static final java.util.concurrent.atomic.AtomicBoolean warmed=new java.util.concurrent.atomic.AtomicBoolean();
    private Runnable systemFallback;
    private boolean customPromptOpen;
    private String localUnlockIdentity;
    private boolean localPinMode;
    void prewarm() {
        if(!prewarmEnabled||!warmed.compareAndSet(false,true))return;
        // No key creation, secret access, authentication, UI work or I/O on the main thread.
        Thread t=new Thread(()->{try {
            android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_BACKGROUND);
            fingerprintHardwareReady=hasFingerprintHardware();canBiometric();keyStore();Cipher.getInstance("AES/GCM/NoPadding");
        }catch(Exception ignored){}}, "notepad-biometric-warmup");t.start();
    }
    boolean customFingerprintEnabled(){return prefs.getBoolean("experimental.customFingerprint",true);}
    boolean prewarmEnabled(){return prefs.getBoolean("experimental.prewarm",true);}
    void setCustomFingerprint(boolean enabled){customFingerprint=enabled;prefs.edit().putBoolean("experimental.customFingerprint",enabled).apply();}
    void setPrewarmEnabled(boolean enabled){prewarmEnabled=enabled;prefs.edit().putBoolean("experimental.prewarm",enabled).apply();if(enabled)prewarm();}
    boolean canPreviewCustomFingerprint(){return customFingerprintEnabled()&&fingerprintHardwareReady;}
    private boolean hasFingerprintHardware(){
        try{FingerprintManager fp=activity.getSystemService(FingerprintManager.class);return fp!=null&&fp.isHardwareDetected()&&fp.hasEnrolledFingerprints();}
        catch(Exception ignored){return false;}
    }
    void cancelCustomFingerprint(){if(customPromptOpen)cancel();}
    private void closeCustomFingerprint(){
        systemFallback=null;
        if(customPromptOpen){customPromptOpen=false;activity.fingerprintDialog(null,"");}
    }

    NoteUnlockVault(NotesHostActivity activity) {
        this.activity = activity;
        prefs = activity.getSharedPreferences("memento-note-unlock-vault", Context.MODE_PRIVATE);customFingerprint=customFingerprintEnabled();prewarmEnabled=prewarmEnabled();
    }

    private static String identity(String id, String salt) throws Exception {
        if (id == null || id.isEmpty() || id.length() > 128 || salt == null || salt.length() != 24 ||
                Base64.decode(salt, Base64.DEFAULT).length != 16) throw new IllegalArgumentException("Invalid note");
        return Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(
                (id + "\n" + salt).getBytes(StandardCharsets.UTF_8)), Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
    }
    boolean has(String id, String salt) {
        try { String key=identity(id,salt);return prefs.contains(key+".bio")||prefs.contains(key+".recovery")||prefs.contains(key+".pin"); } catch (Exception e) { return false; }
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
            if((!prefs.contains(identity+".bio")&&!prefs.contains(identity+".pin")&&!prefs.contains(identity+".recovery"))||!isRecoveryKey(token))return false;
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
        Result result=pending;pending=null;generation++;closeCustomFingerprint();
        localUnlockIdentity=null;localPinMode=false;activity.closeNotePrompt();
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
        d.show();
        d.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        fields[0].requestFocus();
        d.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            if(next.apply(fields)){for(EditText field:fields)field.setText("");d.dismiss();if(dialog==d)dialog=null;}
        });
    }
    // New note locks require the Android strong-biometric prompt. A legacy
    // four-digit PIN is never offered as an ordinary unlock method.
    void enroll(String id,String salt,String secret,Result result) {
        if(!start(result))return;
        try {
            String identity=identity(id,salt);
            if(secret==null||secret.length()<8||secret.length()>512){finish("error",null);return;}
            if(!canBiometric()){finish("unavailable",null);return;}
            enrollBiometric(identity,secret,false);
        } catch(Exception e){finish("error",null);}
    }
    private SharedPreferences.Editor removeLegacyPin(SharedPreferences.Editor update,String identity){
        return update.remove(identity+".pin").remove(identity+".attempts").remove(identity+".until").remove(identity+".elapsed");
    }
    private void enrollBiometric(String identity,String secret,boolean unlockAfter) {
        if(!canBiometric()){finish("unavailable",null);return;}
        try {
            Cipher c=cipher(Cipher.ENCRYPT_MODE,newBioKey(identity),identity,null);
            prompt(unlockAfter?"Unlock note":"Lock note","Use your fingerprint",c,authenticated->{
                try {
                    SharedPreferences.Editor update=prefs.edit().putString(identity+".bio",seal(authenticated,secret,identity));
                    if(isRecoveryKey(secret))update.putString(identity+".recovery",protectRecovery(identity,secret)).putBoolean(identity+".account",true);
                    if(!removeLegacyPin(update,identity).commit())throw new IllegalStateException("Cannot save biometric key");
                    completeAuthenticatedNote(unlockAfter?secret:null,!unlockAfter);
                } catch(Exception ex){finish("error",null);}
            });
        } catch(Exception e){finish("error",null);}
    }
    private String cachedRecovery(String identity){
        try{
            String encrypted=prefs.getString(identity+".recovery",null);
            if(encrypted==null)return null;
            byte[][] data=blob(encrypted);
            String token=unseal(cipher(Cipher.DECRYPT_MODE,recoveryMaster(),identity,data[0]),data[1],identity);
            return isRecoveryKey(token)?token:null;
        }catch(Exception e){return null;}
    }
    private void recoverLocal(String identity){
        String token=cachedRecovery(identity);
        if(token!=null){enrollBiometric(identity,token,true);return;}
        finish(prefs.contains(identity+".pin")?"legacy":"recovery",null);
    }
    // The PIN is the existing native Notepad verifier, not a JavaScript-provided
    // assertion. Only a locally enrolled note with its encrypted recovery token
    // can offer PIN access; syncing or recovering a new note still needs biometrics.
    private boolean localPinAvailable(){
        return localUnlockIdentity!=null&&activity.hasSharedNotePin()&&prefs.contains(localUnlockIdentity+".recovery");
    }
    private void stopLocalBiometric(){
        generation++;CancellationSignal old=signal;signal=null;systemFallback=null;
        if(old!=null)old.cancel();
    }
    private boolean showLocalNotePrompt(String message){
        return localUnlockIdentity!=null&&activity.showNotePrompt(message,localPinAvailable(),this::selectLocalPin,this::retryLocalFingerprint,this::cancel,this::verifiedLocalPin);
    }
    private void selectLocalPin(){
        if(pending==null||!localPinAvailable()){finish("error",null);return;}
        localPinMode=true;stopLocalBiometric();
    }
    private void retryLocalFingerprint(){
        if(pending==null||localUnlockIdentity==null)return;
        localPinMode=false;stopLocalBiometric();prepareLocalBiometric();
    }
    private void verifiedLocalPin(){
        if(pending==null||!localPinMode||!localPinAvailable()||!activity.noteAuthForeground()){finish("cancel",null);return;}
        final int request=generation;final String identity=localUnlockIdentity;
        new Thread(()->{
            String secret=cachedRecovery(identity);
            activity.runOnUiThread(()->{
                if(request!=generation||pending==null||!localPinMode)return;
                if(!activity.noteAuthForeground()){finish("cancel",null);return;}
                finish(secret==null?"error":"ok",secret);
            });
        },"notepad-note-pin-recovery").start();
    }
    private void offerLocalPin(){
        if(!localPinAvailable()||!showLocalNotePrompt("Use your fingerprint or Notepad PIN")){finish("unavailable",null);return;}
        activity.notePromptPin();
    }
    private void completeAuthenticatedNote(String secret,boolean newEnrollment){
        if(pending==null)return;
        closeCustomFingerprint();activity.closeNotePrompt();
        if(activity.hasSharedNotePin()){finish("ok",secret);return;}
        // Creating the shared PIN requires a successful strong-biometric note
        // operation. Canceling setup must not strand an existing encrypted note.
        final int request=generation;
        activity.ensureSharedNotePin(saved->{
            if(pending==null||request!=generation)return;
            finish(saved||!newEnrollment?"ok":"cancel",saved||!newEnrollment?secret:null);
        });
    }
    void unlock(String id,String salt,Result result) {
        if(!start(result))return;
        try{localUnlockIdentity=identity(id,salt);}catch(Exception e){finish("recovery",null);return;}
        localPinMode=false;
        if(customFingerprint&&fingerprintHardwareReady)showLocalNotePrompt("Preparing fingerprint…");
        prepareLocalBiometric();
    }
    private void prepareLocalBiometric(){
        final int token=generation;final String identity=localUnlockIdentity;
        if(identity==null||pending==null)return;
        // Existing-key initialization can block on Android Keystore IPC. Keep it
        // off the UI thread so the dialog and cancellation stay responsive.
        new Thread(()->{
            boolean supported=canBiometric();
            fingerprintHardwareReady=hasFingerprintHardware();
            activity.runOnUiThread(()->{
                if(generation!=token||pending==null||localPinMode)return;
                if(!supported){if(localPinAvailable())offerLocalPin();else finish("unavailable",null);return;}
                if(customFingerprint&&fingerprintHardwareReady)showLocalNotePrompt("Preparing fingerprint…");
            });
            if(!supported)return;
            byte[][] data=null;Cipher prepared=null;
            try{
                String stored=prefs.getString(identity+".bio",null);
                if(stored!=null){
                    data=blob(stored);
                    SecretKey key=(SecretKey)keyStore().getKey(bioAlias(identity),null);
                    prepared=cipher(Cipher.DECRYPT_MODE,key,identity,data[0]);
                }
            }catch(Exception ignored){/* Invalidated keys still require fresh authentication via recovery. */}
            final byte[][] encrypted=data;final Cipher challenge=prepared;
            activity.runOnUiThread(()->{
                if(generation!=token||pending==null||localPinMode)return;
                if(challenge==null){recoverLocal(identity);return;}
                try{
                    prompt("Unlock note","Use your fingerprint",challenge,authenticated->{
                        try{
                            String secret=unseal(authenticated,encrypted[1],identity);
                            SharedPreferences.Editor update=prefs.edit();
                            if(isRecoveryKey(secret)&&!prefs.contains(identity+".recovery"))update.putString(identity+".recovery",protectRecovery(identity,secret)).putBoolean(identity+".account",true);
                            if(!removeLegacyPin(update,identity).commit())throw new IllegalStateException();
                            completeAuthenticatedNote(secret,false);
                        }catch(Exception e){recoverLocal(identity);}
                    });
                }catch(Exception e){recoverLocal(identity);}
            });
        },"notepad-unlock-prepare").start();
    }
    // Only used on an explicit request to migrate a legacy PIN-only note
    // that has neither a usable biometric key nor a cached/account recovery key.
    void migrateLegacy(String id,String salt,Result result){
        if(!start(result))return;
        try{
            String identity=identity(id,salt);
            if(!canBiometric()){finish("unavailable",null);return;}
            if(!prefs.contains(identity+".pin")){finish("recovery",null);return;}
            String token=cachedRecovery(identity);
            if(token!=null){enrollBiometric(identity,token,true);return;}
            showPin(identity);
        }catch(Exception e){finish("error",null);}
    }
    // A fresh strong biometric challenge for the device-local folder privacy gate.
    void authenticateFolder(String purpose,Result result){
        if(!start(result))return;
        if(!canBiometric()){finish("unavailable",null);return;}
        try{
            String identity="folder-access-v1";
            Cipher challenge=cipher(Cipher.ENCRYPT_MODE,newBioKey(identity),identity,null);
            String title="lock".equals(purpose)?"Lock folder":"remove".equals(purpose)?"Remove folder lock":"export".equals(purpose)?"Export protected folders":"Unlock folder";
            String subtitle="lock".equals(purpose)?"Protect access on this device":"Use your fingerprint";
            prompt(title,subtitle,challenge,authenticated->{
                try{authenticated.doFinal(new byte[]{1});finish("ok",null);}
                catch(Exception e){finish("error",null);}
                finally{try{keyStore().deleteEntry(bioAlias(identity));}catch(Exception ignored){}}
            });
        }catch(Exception e){finish("error",null);}
    }
    private void prompt(String title,String subtitle,Cipher c,java.util.function.Consumer<Cipher> success) {
        if(!canBiometric()){if(localPinAvailable())offerLocalPin();else finish("unavailable",null);return;}
        // FingerprintManager supplies a hardware-authenticated CryptoObject, not a
        // JavaScript assertion. Face-only/new sensor devices retain BiometricPrompt.
        if(customFingerprint&&activity.canShowFingerprintDialog()){
            try{
                FingerprintManager fp=activity.getSystemService(FingerprintManager.class);
                if(fp!=null&&fp.isHardwareDetected()&&fp.hasEnrolledFingerprints()){
                    final int token=generation;final CancellationSignal cancel=new CancellationSignal();signal=cancel;
                    systemFallback=()->{
                        if(token!=generation||pending==null||signal!=cancel)return;
                        // Invalidate legacy callbacks before starting the secure native prompt.
                        signal=null;cancel.cancel();closeCustomFingerprint();activity.closeNotePrompt();try{promptSystem(title,subtitle,c,success);}catch(Exception e){finish("error",null);}
                    };
                    if(localUnlockIdentity!=null){
                        if(!showLocalNotePrompt("Touch your fingerprint sensor")){finish("cancel",null);return;}
                    }else{customPromptOpen=true;activity.fingerprintDialog(title,"Touch your fingerprint sensor");}
                    fp.authenticate(new FingerprintManager.CryptoObject(c),cancel,0,new FingerprintManager.AuthenticationCallback(){
                        private boolean active(){return generation==token&&pending!=null&&signal==cancel;}
                        @Override public void onAuthenticationSucceeded(FingerprintManager.AuthenticationResult result){
                            if(!active())return;
                            if(result.getCryptoObject()==null||result.getCryptoObject().getCipher()==null){finish("error",null);return;}
                            signal=null;closeCustomFingerprint();success.accept(result.getCryptoObject().getCipher());
                        }
                        @Override public void onAuthenticationFailed(){if(active()){if(localUnlockIdentity!=null)activity.notePromptStatus("Fingerprint not recognized. Try again.",true);else activity.fingerprintDialog(title,"Fingerprint not recognized. Try again.",true);}}
                        @Override public void onAuthenticationHelp(int code,CharSequence message){if(active()){String value=message==null?"Try again.":message.toString();if(localUnlockIdentity!=null)activity.notePromptStatus(value,false);else activity.fingerprintDialog(title,value);}}
                        @Override public void onAuthenticationError(int code,CharSequence message){
                            if(!active())return;
                            if(code==FingerprintManager.FINGERPRINT_ERROR_CANCELED){finish("cancel",null);return;}
                            Runnable fallback=systemFallback;if(fallback!=null)fallback.run();else finish("error",null);
                        }
                    },new android.os.Handler(android.os.Looper.getMainLooper()));
                    return;
                }
            }catch(Exception unsupported){
                CancellationSignal old=signal;signal=null;if(old!=null)old.cancel();closeCustomFingerprint();
            }
        }
        closeCustomFingerprint();activity.closeNotePrompt();promptSystem(title,subtitle,c,success);
    }
    private void promptSystem(String title,String subtitle,Cipher c,java.util.function.Consumer<Cipher> success) {
        if(!canBiometric()){if(localPinAvailable())offerLocalPin();else finish("unavailable",null);return;}
        int token=generation;CancellationSignal cancel=new CancellationSignal();signal=cancel;
        BiometricPrompt.Builder builder=new BiometricPrompt.Builder(activity).setTitle(title).setSubtitle(subtitle)
                .setNegativeButton(localPinAvailable()?"Use PIN":"Cancel",activity.getMainExecutor(),(d,w)->{if(token==generation&&pending!=null){if(localPinAvailable()){stopLocalBiometric();offerLocalPin();}else finish("cancel",null);}});
        if(Build.VERSION.SDK_INT>=30)builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
        builder.build().authenticate(new BiometricPrompt.CryptoObject(c),cancel,activity.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){
                if(token!=generation||pending==null||signal!=cancel)return;signal=null;
                if(result.getCryptoObject()==null||result.getCryptoObject().getCipher()==null){finish("error",null);return;}
                success.accept(result.getCryptoObject().getCipher());
            }
            @Override public void onAuthenticationError(int code,CharSequence message){
                if(token!=generation||pending==null||signal!=cancel)return;signal=null;
                if(code==BiometricPrompt.BIOMETRIC_ERROR_CANCELED||code==BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED)finish("cancel",null);
                else if(localPinAvailable()&&(code==BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT||code==BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT||code==BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT||code==BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS))offerLocalPin();
                else if(code==BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT||code==BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS)finish("unavailable",null);
                else finish("error",null);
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
        pinDialog("Migrate old note lock","Enter your previous PIN one last time, then authenticate with your fingerprint.","Continue",null,null,fields->{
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
                enrollBiometric(identity,secret,true);return true;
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
