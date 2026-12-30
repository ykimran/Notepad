package com.memento.notes;

import android.app.Activity;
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
        prefs=host.getSharedPreferences("notepad.app-lock", Context.MODE_PRIVATE);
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
        devicePin=new Button(host);devicePin.setText("Use device PIN");devicePin.setAllCaps(false);
        LinearLayout.LayoutParams pinParams=new LinearLayout.LayoutParams(dp(210),dp(48));pinParams.topMargin=dp(24);cover.addView(devicePin,pinParams);
        devicePin.setOnClickListener(v->{if(customPending)useDevicePin();else if(!pending&&locked&&resumed){pending=true;completion=ok->{if(ok&&resumed)reveal();else if(ok)unlockOnResume=true;};credential("Unlock Notepad");}});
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
        devicePin.setTextColor(ink);GradientDrawable outline=new GradientDrawable();outline.setColor(Color.TRANSPARENT);outline.setCornerRadius(dp(28));outline.setStroke(dp(1),accent);devicePin.setBackground(outline);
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
    private void updateLockPrompt(){boolean custom=customSupported();icon.setImageResource(custom?R.drawable.notepad_fingerprint:R.drawable.lucide_lock);icon.setColorFilter(custom?accent:ink);icon.setClickable(custom);unlock.setVisibility(custom?View.GONE:View.VISIBLE);devicePin.setVisibility(custom?View.VISIBLE:View.GONE);description.setText(custom?"Touch your fingerprint sensor":"Use your fingerprint or device screen lock to continue.");}
    private void clearFailure(){if(resetFailure!=null){cover.removeCallbacks(resetFailure);resetFailure=null;}icon.setColorFilter(customSupported()?accent:ink);}
    private void setRecentsPrivacy(){
        // Do not block screenshots. Recents thumbnails are separately suppressed
        // when app lock is enabled so the task switcher cannot expose private notes.
        if(Build.VERSION.SDK_INT>=33)host.setRecentsScreenshotEnabled(!enabled());
    }
    private void lock(){
        locked=true;cover.animate().cancel();cover.setAlpha(1f);clearFailure();updateLockPrompt();host.refreshSystemBars();contents.setVisibility(View.INVISIBLE);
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
        resumed=true;if(unlockOnResume){unlockOnResume=false;reveal();}else if(locked&&!pending&&withinGrace())reveal();if(locked&&!pending)cover.post(()->{if(resumed&&locked&&!pending)requestUnlock();});
    }
    void pause(){resumed=false;}
    void stop(){
        unlockOnResume=false;if(enabled()){if(!locked)backgroundAt=SystemClock.elapsedRealtime();lock();}
        // A separate credential activity intentionally remains in flight. Cancel a biometric
        // prompt if Android backgrounds the app, so a later callback cannot reveal content.
        if(pending&&!ownCredentialActivity&&signal!=null){CancellationSignal s=signal;finish(false);s.cancel();}
    }
    void destroy(){clearFailure();cover.animate().cancel();resumed=false;completion=null;pending=false;if(signal!=null){signal.cancel();signal=null;}}
    void setEnabled(boolean value){
        if(locked||pending){host.appLockStatus(enabled(),"Unlock the app first.");return;}
        if(value==enabled()){host.appLockStatus(enabled(),"");return;}
        if(!secure()){host.appLockStatus(enabled(),"Set a device PIN, pattern or password in Android Settings first.");return;}
        authenticate(value?"Enable app lock":"Turn off app lock",ok->{
            if(ok){
                if(!prefs.edit().putBoolean("enabled",value).commit()){host.appLockStatus(enabled(),"Could not save the setting.");return;}
                setRecentsPrivacy();if(!value)reveal();
            }
            host.appLockStatus(enabled(),ok?(value?"App lock enabled":"App lock disabled"):"Authentication canceled");
        });
    }
    private void requestUnlock(){
        if(!locked||pending||!resumed)return;
        if(!secure()){
            description.setText("Set a screen lock in Android Settings, then try again.");
            try{host.startActivity(new Intent(Settings.ACTION_SECURITY_SETTINGS));}catch(Exception ignored){}
            return;
        }
        authenticate("Unlock Notepad",ok->{if(ok&&resumed)reveal();else if(ok){unlockOnResume=true;}else if(locked){updateLockPrompt();description.setText(customSupported()?"Touch fingerprint to retry or use your device PIN":"Use your fingerprint or device screen lock to continue.");}});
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
        if(!pending||!customPending)return;
        CancellationSignal old=signal;generation++;signal=null;customPending=false;clearFailure();
        if(webPrompt){webPrompt=false;host.appLockFingerprintDialog(null,"",false);}
        if(old!=null)old.cancel();credential(locked?"Unlock Notepad":"Confirm your identity");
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
        if(Build.VERSION.SDK_INT<28){credential(text);return;}
        try{
            BiometricPrompt.Builder builder=new BiometricPrompt.Builder(host).setTitle(text).setSubtitle("Confirm your identity");
            if(Build.VERSION.SDK_INT>=30){
                builder.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG|BiometricManager.Authenticators.DEVICE_CREDENTIAL);
            }else{
                // A legacy prompt uses a separate Android credential confirmation as fallback.
                android.hardware.fingerprint.FingerprintManager fp=host.getSystemService(android.hardware.fingerprint.FingerprintManager.class);
                if(fp==null||!fp.isHardwareDetected()||!fp.hasEnrolledFingerprints()){credential(text);return;}
                builder.setNegativeButton("Use device PIN",host.getMainExecutor(),(d,w)->credential(text));
            }
            signal=new CancellationSignal();
            builder.build().authenticate(signal,host.getMainExecutor(),new BiometricPrompt.AuthenticationCallback(){
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result){if(request==generation&&pending&&!ownCredentialActivity)finish(true);}
                @Override public void onAuthenticationError(int code,CharSequence error){
                    if(request!=generation||!pending||ownCredentialActivity)return;
                    if(Build.VERSION.SDK_INT<30&&(code==BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT||code==BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT||code==BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT||code==BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS)){credential(text);return;}
                    finish(false);
                }
            });
        }catch(Exception e){credential(text);}
    }
}

