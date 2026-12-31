package com.memento.notes;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.widget.EditText;
import android.text.InputFilter;
import android.transition.AutoTransition;
import android.transition.TransitionManager;
import java.util.Arrays;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.hardware.fingerprint.FingerprintManager;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Device-local app gate. The Android credential protects access, not the note database itself. */
final class AppLock {
    static final int CREDENTIAL_REQUEST=305;
    private final NotesHostActivity host;
    private final SharedPreferences prefs;
    private final FrameLayout contents;
    private final LinearLayout cover;
    private final TextView title, description;
    private final Button unlock, devicePin;
    private final AppPin pin;
    private final LinearLayout keypad;
    private final TextView pinDots;
    private final StringBuilder pinEntry=new StringBuilder();
    private boolean keypadOpen,pinChecking,setupInFlight;
    private AlertDialog pinDialog;
    private boolean customPending, webPrompt;
    private int ink=Color.rgb(32,36,33),accent=Color.rgb(101,84,158);
    private String font="";
    private Runnable resetFailure;
    private final ImageView icon;
    private volatile boolean locked;
    private boolean resumed, pending, ownCredentialActivity, unlockOnResume;
    private int generation;
    private long backgroundAt=-1;
    private CancellationSignal signal;
    private java.util.function.Consumer<Boolean> completion;

    AppLock(NotesHostActivity host, FrameLayout shell, FrameLayout contents) {
        this.host=host;this.contents=contents;
        prefs=host.getSharedPreferences("notepad.app-lock", Context.MODE_PRIVATE);pin=new AppPin(prefs);
        cover=new LinearLayout(host);cover.setOrientation(LinearLayout.VERTICAL);
        cover.setGravity(Gravity.CENTER);cover.setPadding(dp(24),dp(24),dp(24),dp(24));
        cover.setClickable(true);cover.setFocusable(true);
        icon=new ImageView(host);icon.setImageResource(R.drawable.lucide_lock);
        cover.addView(icon,new LinearLayout.LayoutParams(dp(56),dp(56)));
        icon.setContentDescription("Retry fingerprint");icon.setOnClickListener(v->requestUnlock());
        title=new TextView(host);title.setText("Notepad locked");title.setTextSize(24);title.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        title.setGravity(Gravity.CENTER);cover.addView(title,new LinearLayout.LayoutParams(-1,-2));
        description=new TextView(host);description.setText("Unlock with your device security");description.setTextSize(15);description.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams textParams=new LinearLayout.LayoutParams(-1,-2);textParams.topMargin=dp(10);cover.addView(description,textParams);
        unlock=new Button(host);unlock.setText("Unlock");unlock.setAllCaps(false);
        LinearLayout.LayoutParams buttonParams=new LinearLayout.LayoutParams(dp(172),dp(48));buttonParams.topMargin=dp(24);cover.addView(unlock,buttonParams);
        unlock.setOnClickListener(v->requestUnlock());
        devicePin=new Button(host);devicePin.setText("Use PIN");devicePin.setAllCaps(false);
        LinearLayout.LayoutParams pinParams=new LinearLayout.LayoutParams(dp(210),dp(48));pinParams.topMargin=dp(24);cover.addView(devicePin,pinParams);
        devicePin.setOnClickListener(v->useDevicePin());
        keypad=new LinearLayout(host);keypad.setOrientation(LinearLayout.VERTICAL);keypad.setGravity(Gravity.CENTER);
        pinDots=new TextView(host);pinDots.setTextSize(23);pinDots.setGravity(Gravity.CENTER);keypad.addView(pinDots,new LinearLayout.LayoutParams(-1,dp(45)));
        for(int row=0;row<4;row++){LinearLayout line=new LinearLayout(host);line.setGravity(Gravity.CENTER);
            for(int column=0;column<3;column++){int index=row*3+column;String label=index<9?String.valueOf(index+1):index==9?"Fingerprint":index==10?"0":"⌫";
                Button key=new Button(host);key.setAllCaps(false);key.setText(label);key.setTextSize(index==9?11:22);
                key.setContentDescription(index==9?"Use fingerprint":index==11?"Delete digit":label);
                LinearLayout.LayoutParams kp=new LinearLayout.LayoutParams(dp(86),dp(55));kp.setMargins(dp(3),dp(2),dp(3),dp(2));line.addView(key,kp);
                key.setOnClickListener(v->{if(index==9){closeKeypad();requestUnlock();}else if(index==11){if(!pinChecking&&pinEntry.length()>0)pinEntry.deleteCharAt(pinEntry.length()-1);renderPinDots();}else enterPinDigit(label);});
            }keypad.addView(line,new LinearLayout.LayoutParams(-1,-2));
        }
        cover.addView(keypad,new LinearLayout.LayoutParams(-1,-2));keypad.setVisibility(View.GONE);
        setFont("google-sans");
        shell.addView(cover,new FrameLayout.LayoutParams(-1,-1));
        updateAppearance(Color.rgb(245,246,243),false);
        cover.setVisibility(View.GONE);setRecentsPrivacy();
        if(enabled())lock();
    }
    private int dp(int n){return Math.round(n*host.getResources().getDisplayMetrics().density);}
    boolean enabled(){return prefs.getBoolean("enabled",false);}
    boolean locked(){return locked;}
    String delay(){String value=prefs.getString("delay","immediate");return validDelay(value)?value:"immediate";}
    private static boolean validDelay(String value){return "immediate".equals(value)||"1min".equals(value)||"5min".equals(value)||"restart".equals(value);}
    private boolean withinGrace(){
        if(backgroundAt<0)return false;
        String timing=delay();long elapsed=SystemClock.elapsedRealtime()-backgroundAt;
        return "restart".equals(timing)||("1min".equals(timing)&&elapsed<60_000)||("5min".equals(timing)&&elapsed<300_000);
    }
    void setDelay(String value){
        if(!validDelay(value)||locked||pending){host.appLockStatus(enabled(),"Unlock the app first.");return;}
        if(value.equals(delay())){host.appLockStatus(enabled(),"");return;}
        if(!enabled()){prefs.edit().putString("delay",value).apply();host.appLockStatus(false,"");return;}
        authenticate("Change app lock timing",ok->{
            if(ok&&!prefs.edit().putString("delay",value).commit()){host.appLockStatus(enabled(),"Could not save the setting.");return;}
            host.appLockStatus(enabled(),ok?"App lock timing updated":"Authentication canceled");
        });
    }
    private KeyguardManager keyguard(){return host.getSystemService(KeyguardManager.class);}
    private boolean secure(){KeyguardManager k=keyguard();return k!=null&&k.isDeviceSecure();}
    void updateAppearance(int background,boolean dark){
        cover.setBackgroundColor(background);ink=dark?Color.rgb(240,240,240):Color.rgb(32,36,33);
        icon.setColorFilter(locked&&customSupported()?accent:ink);title.setTextColor(ink);description.setTextColor(ink);
        pinDots.setTextColor(ink);devicePin.setTextColor(ink);GradientDrawable outline=new GradientDrawable();outline.setColor(Color.TRANSPARENT);outline.setCornerRadius(dp(28));outline.setStroke(dp(1),accent);devicePin.setBackground(outline);
    }
    void setStyle(int color,String selectedFont){accent=color;setFont(selectedFont);if(resetFailure==null)icon.setColorFilter(locked&&customSupported()?accent:ink);devicePin.setTextColor(ink);GradientDrawable outline=new GradientDrawable();outline.setColor(Color.TRANSPARENT);outline.setCornerRadius(dp(28));outline.setStroke(dp(1),accent);devicePin.setBackground(outline);}
    private void setFont(String id){
        if(id.equals(font))return;font=id;
        Typeface regular=Typeface.DEFAULT,bold=Typeface.DEFAULT_BOLD;
        if(id.matches("google-sans|google-sans-code|dm-mono|liberation-serif"))try{regular=Typeface.createFromAsset(host.getAssets(),"fonts/"+id+"-regular.ttf");bold=Typeface.create(regular,Typeface.BOLD);if(!id.equals("dm-mono"))bold=Typeface.createFromAsset(host.getAssets(),"fonts/"+id+"-bold.ttf");}catch(Exception ignored){}
        title.setTypeface(bold);description.setTypeface(regular);unlock.setTypeface(regular);devicePin.setTypeface(regular);
    }
    @SuppressWarnings("deprecation")
    private boolean customSupported(){try{FingerprintManager fp=host.getSystemService(FingerprintManager.class);return host.notepadFingerprintSelected()&&fp!=null&&fp.isHardwareDetected()&&fp.hasEnrolledFingerprints();}catch(Exception e){return false;}}
    private void updateLockPrompt(){
        boolean custom=customSupported();icon.setImageResource(custom?R.drawable.notepad_fingerprint:R.drawable.lucide_lock);icon.setColorFilter(custom?accent:ink);icon.setClickable(custom);
        icon.setVisibility(keypadOpen?View.GONE:View.VISIBLE);unlock.setVisibility(!keypadOpen&&!custom?View.VISIBLE:View.GONE);devicePin.setVisibility(!keypadOpen&&pin.exists()?View.VISIBLE:View.GONE);
        description.setText(keypadOpen?"Enter your Notepad PIN":custom?"Touch your fingerprint sensor":pin.exists()?"Use your fingerprint or Notepad PIN to continue.":"Authenticate to set up your Notepad PIN.");
    }
    @SuppressWarnings("deprecation")
    private boolean enrolledFingerprint(){try{FingerprintManager f=host.getSystemService(FingerprintManager.class);return f!=null&&f.isHardwareDetected()&&f.hasEnrolledFingerprints();}catch(Exception e){return false;}}
    private void morphKeypad(){if(android.animation.ValueAnimator.areAnimatorsEnabled())TransitionManager.beginDelayedTransition(cover,new AutoTransition().setDuration(260));}
    private void renderPinDots(){StringBuilder dots=new StringBuilder();for(int i=0;i<pin.length();i++)dots.append(i<pinEntry.length()?"● ":"○ ");pinDots.setText(dots.toString());}
    private void clearPinEntry(){for(int i=0;i<pinEntry.length();i++)pinEntry.setCharAt(i,'\0');pinEntry.setLength(0);renderPinDots();}
    private void closeKeypad(){if(!keypadOpen)return;morphKeypad();generation++;pinChecking=false;keypadOpen=false;clearPinEntry();keypad.setVisibility(View.GONE);updateLockPrompt();}
    private void showKeypad(){
        if(!locked||!resumed||!pin.exists())return;
        if(pending){CancellationSignal old=signal;generation++;pending=false;completion=null;signal=null;customPending=false;ownCredentialActivity=false;clearFailure();if(old!=null)old.cancel();}
        morphKeypad();keypadOpen=true;clearPinEntry();keypad.setVisibility(View.VISIBLE);updateLockPrompt();cover.requestFocus();
    }
    private void enterPinDigit(String digit){
        if(!keypadOpen||pinChecking||!resumed||!locked)return;
        long wait=pin.waitMillis();if(wait>0){description.setText("Try again in "+((wait+999)/1000)+" seconds");return;}
        if(pinEntry.length()>=pin.length())clearPinEntry();pinEntry.append(digit);renderPinDots();if(pinEntry.length()!=pin.length())return;
        char[] candidate=new char[pinEntry.length()];pinEntry.getChars(0,pinEntry.length(),candidate,0);pinChecking=true;final int request=++generation;
        new Thread(()->{boolean ok=pin.check(candidate);host.runOnUiThread(()->{
            if(request!=generation||!resumed||!locked||!keypadOpen)return;pinChecking=false;clearPinEntry();
            if(ok){closeKeypad();reveal();}else{long remaining=pin.waitMillis();description.setText(remaining>0?"Try again in "+((remaining+999)/1000)+" seconds":"Incorrect PIN. Try again.");}
        });},"notepad-pin-verify").start();
    }
    private EditText pinField(String hint){EditText field=new EditText(host);field.setInputType(InputType.TYPE_CLASS_NUMBER|InputType.TYPE_NUMBER_VARIATION_PASSWORD);field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(6)});field.setHint(hint);return field;}
    private void createPin(java.util.function.Consumer<Boolean> done){
        if(setupInFlight||!resumed){done.accept(false);return;}setupInFlight=true;
        LinearLayout fields=new LinearLayout(host);fields.setOrientation(LinearLayout.VERTICAL);fields.setPadding(dp(22),dp(8),dp(22),0);
        EditText first=pinField("4 or 6 digits"),second=pinField("Confirm PIN");fields.addView(first);fields.addView(second);
        AlertDialog dialog=new AlertDialog.Builder(host).setTitle("Set Notepad PIN").setMessage("Use this PIN or your fingerprint to unlock Notepad.").setView(fields).setNegativeButton("Cancel",null).setPositiveButton("Set PIN",null).create();
        final boolean[] complete={false};pinDialog=dialog;
        dialog.setOnDismissListener(d->{pinDialog=null;setupInFlight=false;first.setText("");second.setText("");if(!complete[0])done.accept(false);});
        dialog.show();dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{
            int n=first.length();if(n!=4&&n!=6){first.setError("Choose 4 or 6 digits");return;}if(!first.getText().toString().contentEquals(second.getText())){second.setError("PINs do not match");return;}
            char[] code=new char[n];first.getText().getChars(0,n,code,0);first.setText("");second.setText("");dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);
            final int request=++generation;new Thread(()->{boolean ok=pin.set(code);host.runOnUiThread(()->{
                if(request!=generation||!resumed||!dialog.isShowing()){if(ok)pin.clear();return;}
                if(ok){complete[0]=true;dialog.dismiss();done.accept(true);}else{dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);first.setError("Could not save PIN. Try again.");}
            });},"notepad-pin-setup").start();
        });
    }
    private void checkPinDialog(){
        if(!pin.exists()||!pending||!resumed){finish(false);return;}
        EditText field=pinField("Notepad PIN");AlertDialog dialog=new AlertDialog.Builder(host).setTitle("Enter Notepad PIN").setView(field).setNegativeButton("Cancel",null).setPositiveButton("Unlock",null).create();pinDialog=dialog;
        final boolean[] complete={false};dialog.setOnDismissListener(d->{pinDialog=null;field.setText("");if(!complete[0])finish(false);});dialog.show();dialog.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v->{long wait=pin.waitMillis();if(wait>0){field.setError("Try again in "+((wait+999)/1000)+" seconds");return;}if(field.length()!=pin.length()){field.setError("Enter your full PIN");return;}char[] code=new char[field.length()];field.getText().getChars(0,code.length,code,0);field.setText("");dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(false);final int request=++generation;
            new Thread(()->{boolean ok=pin.check(code);host.runOnUiThread(()->{if(request!=generation||!pending||!resumed||!dialog.isShowing())return;if(ok){complete[0]=true;dialog.dismiss();finish(true);}else{dialog.getButton(AlertDialog.BUTTON_POSITIVE).setEnabled(true);field.setError("Incorrect PIN. Try again.");}});},"notepad-pin-confirm").start();});
    }
    boolean hasPin(){return pin.exists();}
    private void clearFailure(){if(resetFailure!=null){cover.removeCallbacks(resetFailure);resetFailure=null;}icon.setColorFilter(customSupported()?accent:ink);}
    private void setRecentsPrivacy(){
        // Do not block screenshots. Recents thumbnails are separately suppressed
        // when app lock is enabled so the task switcher cannot expose private notes.
        if(Build.VERSION.SDK_INT>=33)host.setRecentsScreenshotEnabled(!enabled());
    }
    private void lock(){
        locked=true;closeKeypad();cover.animate().cancel();cover.setAlpha(1f);clearFailure();updateLockPrompt();host.refreshSystemBars();contents.setVisibility(View.INVISIBLE);
        contents.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        cover.setVisibility(View.VISIBLE);cover.bringToFront();cover.requestFocus();
        host.setNotebookForeground(false);
        InputMethodManager ime=host.getSystemService(InputMethodManager.class);
        if(ime!=null)ime.hideSoftInputFromWindow(contents.getWindowToken(),0);
    }
    private void reveal(){
        locked=false;host.refreshSystemBars();backgroundAt=-1;contents.setVisibility(View.VISIBLE);
        if(cover.getVisibility()==View.VISIBLE)cover.animate().alpha(0f).setDuration(180).withEndAction(()->{if(!locked){cover.setVisibility(View.GONE);cover.setAlpha(1f);}}).start();
        contents.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
        if(resumed)host.setNotebookForeground(true);
    }
    void resume(){
        resumed=true;if(unlockOnResume){unlockOnResume=false;if(pin.exists())reveal();else createPin(saved->{if(saved&&resumed)reveal();});}else if(locked&&!pending&&withinGrace())reveal();if(locked&&!pending&&!keypadOpen&&!setupInFlight)cover.post(()->{if(resumed&&locked&&!pending&&!keypadOpen&&!setupInFlight)requestUnlock();});
    }
    void pause(){resumed=false;}
    void stop(){
        unlockOnResume=false;if(pinDialog!=null){generation++;pinDialog.dismiss();}if(enabled()){if(!locked)backgroundAt=SystemClock.elapsedRealtime();lock();}
        // A separate credential activity intentionally remains in flight. Cancel a biometric
        // prompt if Android backgrounds the app, so a later callback cannot reveal content.
        if(pending&&!ownCredentialActivity&&signal!=null){CancellationSignal s=signal;finish(false);s.cancel();}
    }
    void destroy(){if(pinDialog!=null)pinDialog.dismiss();generation++;clearFailure();cover.animate().cancel();resumed=false;completion=null;pending=false;if(signal!=null){signal.cancel();signal=null;}}
    void setEnabled(boolean value){
        if(locked||pending){host.appLockStatus(enabled(),"Unlock the app first.");return;}
        if(value==enabled()){host.appLockStatus(enabled(),"");return;}
        if(value&&!enrolledFingerprint()){host.appLockStatus(enabled(),"Enroll a fingerprint in Android Settings first.");return;}
        if(!secure()&&(value||!pin.exists())){host.appLockStatus(enabled(),"Enable Android screen security first.");return;}
        authenticate(value?"Enable app lock":"Turn off app lock",ok->{
            if(!ok){host.appLockStatus(enabled(),"Authentication canceled");return;}
            if(value){createPin(saved->{if(saved&&prefs.edit().putBoolean("enabled",true).commit()){setRecentsPrivacy();host.appLockStatus(true,"App lock enabled");}else{if(saved)pin.clear();host.appLockStatus(enabled(),"PIN setup canceled or could not be saved");}});}
            else{if(!prefs.edit().putBoolean("enabled",false).commit()){host.appLockStatus(enabled(),"Could not save the setting.");return;}pin.clear();setRecentsPrivacy();reveal();host.appLockStatus(false,"App lock disabled");}
        });
    }
    private void requestUnlock(){
        if(!locked||pending||!resumed||setupInFlight)return;
        if(!secure()&&!pin.exists()){
            description.setText("Set a screen lock in Android Settings, then try again.");
            try{host.startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS));}catch(Exception ignored){}
            return;
        }
        if(keypadOpen)return;
        authenticate("Unlock Notepad",ok->{if(ok&&resumed){if(pin.exists())reveal();else createPin(saved->{if(saved&&resumed)reveal();else if(locked)updateLockPrompt();});}else if(ok){unlockOnResume=true;}else if(locked){updateLockPrompt();if(pin.exists())description.setText("Touch fingerprint to retry or use your Notepad PIN.");}});
    }
    private void finish(boolean success){
        if(!pending)return;generation++;pending=false;ownCredentialActivity=false;signal=null;customPending=false;unlock.setEnabled(true);clearFailure();
        if(webPrompt){webPrompt=false;host.appLockFingerprintDialog(null,"",false);}
        java.util.function.Consumer<Boolean> done=completion;completion=null;if(done!=null)done.accept(success);
    }
    @SuppressWarnings("deprecation")
    private void credential(String text) {
        try {
            Intent intent=keyguard().createConfirmDeviceCredentialIntent(text,"Confirm your device screen lock");
            if(intent==null){finish(false);return;}
            ownCredentialActivity=true;host.startActivityForResult(intent,CREDENTIAL_REQUEST);
        } catch(Exception e){finish(false);}
    }
    void credentialResult(int result){if(pending&&ownCredentialActivity)finish(result==Activity.RESULT_OK);}
    void cancelCustom(){if(customPending){CancellationSignal old=signal;finish(false);if(old!=null)old.cancel();}}
    void useDevicePin(){
        if(!resumed||!pin.exists())return;
        if(locked){showKeypad();return;}
        if(!pending)return;
        CancellationSignal old=signal;generation++;signal=null;customPending=false;clearFailure();
        if(webPrompt){webPrompt=false;host.appLockFingerprintDialog(null,"",false);}
        if(old!=null)old.cancel();checkPinDialog();
    }
    @SuppressWarnings("deprecation")
    private void authenticate(String text,java.util.function.Consumer<Boolean> done){
        if(pending)return;pending=true;completion=done;unlock.setEnabled(false);
        if(customSupported()){
            try{
                FingerprintManager fp=host.getSystemService(FingerprintManager.class);
                final int request=++generation;signal=new CancellationSignal();customPending=true;webPrompt=!locked;
                if(webPrompt)host.appLockFingerprintDialog(text,"Touch your fingerprint sensor",false);else updateLockPrompt();
                fp.authenticate(null,signal,0,new FingerprintManager.AuthenticationCallback(){
                    @Override public void onAuthenticationSucceeded(FingerprintManager.AuthenticationResult result){if(request==generation&&pending&&!ownCredentialActivity&&resumed)finish(true);}
                    @Override public void onAuthenticationFailed(){if(request!=generation||!pending)return;if(webPrompt)host.appLockFingerprintDialog(text,"Fingerprint not recognized. Try again.",true);else{clearFailure();icon.setColorFilter(Color.rgb(190,55,55));description.setText("Fingerprint not recognized. Try again.");resetFailure=()->{resetFailure=null;icon.setColorFilter(accent);if(locked&&pending)description.setText("Touch your fingerprint sensor");};cover.postDelayed(resetFailure,1500);}}
                    @Override public void onAuthenticationError(int code,CharSequence message){if(request!=generation||!pending)return;if(code==FingerprintManager.FINGERPRINT_ERROR_CANCELED){finish(false);return;}fallback(text);}
                },null);return;
            }catch(Exception e){fallback(text);return;}
        }
        systemAuthenticate(text);
    }
    private void fallback(String text){
        CancellationSignal old=signal;generation++;signal=null;customPending=false;clearFailure();if(webPrompt){webPrompt=false;host.appLockFingerprintDialog(null,"",false);}if(old!=null)old.cancel();systemAuthenticate(text);
    }
    @SuppressWarnings("deprecation")
    private void systemAuthenticate(String text){
        final int request=++generation;
        if(Build.VERSION.SDK_INT<28){if(pin.exists()){if(locked)showKeypad();else checkPinDialog();}else credential(text);return;}
        try{
            BiometricPrompt.Builder builder=new BiometricPrompt.Builder(host).setTitle(text).setSubtitle("Confirm your identity");
            if(Build.VERSION.SDK_INT>=30){
                if(pin.exists()){
                    builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);
                    builder.setNegativeButton("Use PIN",host.getMainExecutor(),(d,w)->useDevicePin());
                }else if(enabled())builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG|BiometricManager.Authenticators.DEVICE_CREDENTIAL);
                else {builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG);builder.setNegativeButton("Cancel",host.getMainExecutor(),(d,w)->finish(false));}
            }else{
                // A legacy prompt uses a separate Android credential confirmation as fallback.
                android.hardware.fingerprint.FingerprintManager fp=host.getSystemService(android.hardware.fingerprint.FingerprintManager.class);
                if(fp==null||!fp.isHardwareDetected()||!fp.hasEnrolledFingerprints()){if(pin.exists()){if(locked)showKeypad();else checkPinDialog();}else if(enabled())credential(text);else finish(false);return;}
                builder.setNegativeButton(pin.exists()?"Use PIN":enabled()?"Use device PIN":"Cancel",host.getMainExecutor(),(d,w)->{if(pin.exists())useDevicePin();else if(enabled())credential(text);else finish(false);});
            }
            signal=new CancellationSignal();
            builder.build().authenticate(signal,host.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){if(request==generation&&pending&&!ownCredentialActivity)finish(true);}
                @Override public void onAuthenticationError(int code,CharSequence error){
                    if(request!=generation||!pending||ownCredentialActivity)return;
                    if(code==BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT||code==BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT||code==BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT||code==BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS){if(pin.exists()){if(locked)showKeypad();else checkPinDialog();}else if(enabled())credential(text);else finish(false);return;}
                    finish(false);
                }
            });
        }catch(Exception e){if(pin.exists()){if(locked)showKeypad();else checkPinDialog();}else if(enabled())credential(text);else finish(false);}
    }
}

