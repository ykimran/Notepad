package com.memento.notes;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.AnimatorSet;
import android.animation.ObjectAnimator;
import android.graphics.Rect;
import android.view.ViewTreeObserver;
import android.view.animation.PathInterpolator;
import android.app.Activity;
import android.app.Dialog;
import android.content.res.ColorStateList;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Window;
import android.widget.ScrollView;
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
    private final LinearLayout cover,coverContent;
    private final ScrollView coverScroll;
    private final TextView title, description;
    private final Button unlock, devicePin;
    private final AppPin pin;
    private final LinearLayout keypad;
    private final TextView pinDots;
    private ImageView fingerprintKey, movingFingerprint;
    private AnimatorSet keypadMotion;
    private ViewTreeObserver.OnPreDrawListener pendingKeypadLayout;
    private static final long KEYPAD_MOTION_MS=230;
    private final StringBuilder pinEntry=new StringBuilder();
    private boolean keypadOpen,pinChecking,setupInFlight;
    private Dialog pinDialog;
    private boolean customPending, webPrompt;
    private int ink=Color.rgb(32,36,33),accent=Color.rgb(101,84,158),surface=Color.rgb(245,246,243);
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
        cover.setGravity(Gravity.CENTER);cover.setPadding(dp(16),dp(12),dp(16),dp(12));
        cover.setClickable(true);cover.setFocusable(true);
        coverScroll=new ScrollView(host);coverScroll.setFillViewport(true);coverScroll.setClipToPadding(false);
        coverContent=new LinearLayout(host);coverContent.setOrientation(LinearLayout.VERTICAL);coverContent.setGravity(Gravity.CENTER);
        coverScroll.addView(coverContent,new ScrollView.LayoutParams(-1,-2));
        cover.addView(coverScroll,new LinearLayout.LayoutParams(-1,-1));
        icon=new ImageView(host);icon.setImageResource(R.drawable.lucide_lock);
        coverContent.addView(icon,new LinearLayout.LayoutParams(dp(56),dp(56)));
        icon.setContentDescription("Retry fingerprint");icon.setOnClickListener(v->requestUnlock());
        title=new TextView(host);title.setText("Notepad locked");title.setTextSize(24);title.setTypeface(Typeface.DEFAULT,Typeface.BOLD);
        title.setGravity(Gravity.CENTER);coverContent.addView(title,new LinearLayout.LayoutParams(-1,-2));
        description=new TextView(host);description.setText("Unlock with your device security");description.setTextSize(15);description.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams textParams=new LinearLayout.LayoutParams(-1,-2);textParams.topMargin=dp(10);coverContent.addView(description,textParams);
        unlock=new Button(host);unlock.setText("Unlock");unlock.setAllCaps(false);
        LinearLayout.LayoutParams buttonParams=new LinearLayout.LayoutParams(dp(172),dp(48));buttonParams.topMargin=dp(24);coverContent.addView(unlock,buttonParams);
        unlock.setOnClickListener(v->requestUnlock());
        devicePin=new Button(host);devicePin.setText("Use PIN");devicePin.setAllCaps(false);
        LinearLayout.LayoutParams pinParams=new LinearLayout.LayoutParams(dp(210),dp(48));pinParams.topMargin=dp(24);coverContent.addView(devicePin,pinParams);
        devicePin.setOnClickListener(v->useDevicePin());
        keypad=new LinearLayout(host);keypad.setOrientation(LinearLayout.VERTICAL);keypad.setGravity(Gravity.CENTER);
        pinDots=new TextView(host);pinDots.setTextSize(23);pinDots.setGravity(Gravity.CENTER);keypad.addView(pinDots,new LinearLayout.LayoutParams(-1,dp(45)));
        addPinKeys(keypad,true,digit->{
            if("fingerprint".equals(digit)){closeKeypad(true);requestUnlock();}
            else if("delete".equals(digit)){if(!pinChecking&&pinEntry.length()>0){pinEntry.setCharAt(pinEntry.length()-1,'\0');pinEntry.setLength(pinEntry.length()-1);}renderPinDots();}
            else enterPinDigit(digit);
        });
        coverContent.addView(keypad,new LinearLayout.LayoutParams(-1,-2));keypad.setVisibility(View.GONE);
        coverScroll.addOnLayoutChangeListener((v,l,t,r,b,ol,ot,or,ob)->{
            if(r-l!=or-ol||b-t!=ob-ot)resizeCoverKeys();
        });
        setFont("google-sans");
        shell.addView(cover,new FrameLayout.LayoutParams(-1,-1));
        updateAppearance(Color.rgb(245,246,243),false);
        cover.setVisibility(View.GONE);setRecentsPrivacy();
        if(enabled())lock();
    }
    void setSystemInsets(int left,int top,int right,int bottom){
        int l=left+dp(16),t=top+dp(12),r=right+dp(16),b=bottom+dp(12);
        if(cover.getPaddingLeft()!=l||cover.getPaddingTop()!=t||cover.getPaddingRight()!=r||cover.getPaddingBottom()!=b)
            cover.setPadding(l,t,r,b);
    }
    private void resizeCoverKeys(){
        if(coverScroll.getHeight()<=0)return;
        int height=coverScroll.getHeight()-title.getMeasuredHeight()-description.getMeasuredHeight()-dp(10+45+40);
        int max=Math.min(dp(60),Math.min((coverScroll.getWidth()-dp(36))/3,height/4));
        int size=Math.max(dp(44),max);
        for(int r=1;r<keypad.getChildCount();r++){
            if(!(keypad.getChildAt(r) instanceof LinearLayout))continue;
            LinearLayout line=(LinearLayout)keypad.getChildAt(r);
            for(int c=0;c<line.getChildCount();c++){
                View key=line.getChildAt(c);LinearLayout.LayoutParams lp=(LinearLayout.LayoutParams)key.getLayoutParams();
                if(lp.width==size&&lp.height==size)continue;
                lp.width=size;lp.height=size;key.setLayoutParams(lp);
                if(key instanceof ImageView){int pad=Math.max(0,(size-dp(26))/2);key.setPadding(pad,pad,pad,pad);}
            }
        }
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
        surface=background;cover.setBackgroundColor(background);ink=dark?Color.rgb(240,240,240):Color.rgb(32,36,33);
        icon.setColorFilter(locked&&customSupported()?accent:ink);title.setTextColor(ink);description.setTextColor(ink);
        pinDots.setTextColor(accent);devicePin.setTextColor(ink);GradientDrawable outline=new GradientDrawable();outline.setColor(Color.TRANSPARENT);outline.setCornerRadius(dp(28));outline.setStroke(dp(1),accent);devicePin.setBackground(outline);stylePinKeys(keypad);
    }
    void setStyle(int color,String selectedFont){accent=color;pinDots.setTextColor(accent);setFont(selectedFont);if(resetFailure==null)icon.setColorFilter(locked&&customSupported()?accent:ink);devicePin.setTextColor(ink);GradientDrawable outline=new GradientDrawable();outline.setColor(Color.TRANSPARENT);outline.setCornerRadius(dp(28));outline.setStroke(dp(1),accent);devicePin.setBackground(outline);stylePinKeys(keypad);}
    private void setFont(String id){
        if(id.equals(font))return;font=id;
        Typeface regular=Typeface.DEFAULT,bold=Typeface.DEFAULT_BOLD;
        if(id.matches("google-sans|google-sans-code|dm-mono|liberation-serif"))try{regular=Typeface.createFromAsset(host.getAssets(),"fonts/"+id+"-regular.ttf");bold=Typeface.create(regular,Typeface.BOLD);if(!id.equals("dm-mono"))bold=Typeface.createFromAsset(host.getAssets(),"fonts/"+id+"-bold.ttf");}catch(Exception ignored){}
        title.setTypeface(bold);description.setTypeface(regular);unlock.setTypeface(regular);devicePin.setTypeface(regular);stylePinKeys(keypad);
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
    private Rect boundsInCover(View view){
        int[] from=new int[2],to=new int[2];view.getLocationInWindow(from);cover.getLocationInWindow(to);
        int x=from[0]-to[0],y=from[1]-to[1];
        return new Rect(x,y,x+view.getWidth(),y+view.getHeight());
    }
    private Rect glyphBounds(ImageView view){
        Rect bounds=boundsInCover(view);
        bounds.left+=view.getPaddingLeft();bounds.right-=view.getPaddingRight();
        bounds.top+=view.getPaddingTop();bounds.bottom-=view.getPaddingBottom();
        int size=Math.min(bounds.width(),bounds.height());
        return new Rect(bounds.centerX()-size/2,bounds.centerY()-size/2,bounds.centerX()+(size+1)/2,bounds.centerY()+(size+1)/2);
    }
    private void resetKeypadVisuals(){
        for(View view:new View[]{title,description,devicePin,keypad}){
            view.setTranslationX(0);view.setTranslationY(0);view.setScaleX(1);view.setScaleY(1);view.setAlpha(1);
        }
        icon.setImageAlpha(255);if(fingerprintKey!=null)fingerprintKey.setImageAlpha(255);
        if(movingFingerprint!=null){cover.getOverlay().remove(movingFingerprint);movingFingerprint=null;}
    }
    private void cancelKeypadMotion(){
        if(pendingKeypadLayout!=null){ViewTreeObserver observer=cover.getViewTreeObserver();if(observer.isAlive())observer.removeOnPreDrawListener(pendingKeypadLayout);pendingKeypadLayout=null;}
        if(keypadMotion!=null){AnimatorSet previous=keypadMotion;keypadMotion=null;previous.cancel();}
        resetKeypadVisuals();
    }
    private void morphKeypad(boolean opening,boolean animate){
        cancelKeypadMotion();
        boolean motion=animate&&cover.isLaidOut()&&cover.isShown()&&android.animation.ValueAnimator.areAnimatorsEnabled();
        boolean shared=motion&&customSupported()&&fingerprintKey!=null;
        ImageView from=opening?icon:fingerprintKey,to=opening?fingerprintKey:icon;
        Rect startGlyph=shared?glyphBounds(from):null;
        Rect startTitle=motion?boundsInCover(title):null,startDescription=motion?boundsInCover(description):null;
        Rect startControl=motion?boundsInCover(opening?devicePin:keypad):null;
        keypadOpen=opening;keypad.setVisibility(opening?View.VISIBLE:View.GONE);updateLockPrompt();if(opening)resizeCoverKeys();else coverScroll.scrollTo(0,0);
        if(!motion)return;
        if(shared){icon.setImageAlpha(0);fingerprintKey.setImageAlpha(0);}
        pendingKeypadLayout=new ViewTreeObserver.OnPreDrawListener(){
            @Override public boolean onPreDraw(){
                cover.getViewTreeObserver().removeOnPreDrawListener(this);pendingKeypadLayout=null;
                if(!locked||!cover.isShown()||keypadOpen!=opening){resetKeypadVisuals();return true;}
                java.util.ArrayList<Animator> animations=new java.util.ArrayList<>();
                for(View view:new View[]{title,description}){
                    Rect before=view==title?startTitle:startDescription;
                    float dy=before.top-boundsInCover(view).top;
                    view.setTranslationY(dy);animations.add(ObjectAnimator.ofFloat(view,View.TRANSLATION_Y,dy,0));
                }
                View control=opening?keypad:devicePin;Rect endControl=boundsInCover(control);
                control.setPivotX(control.getWidth()/2f);control.setPivotY(control.getHeight()/2f);
                float dy=startControl.centerY()-endControl.centerY();
                float sx=Math.max(.65f,Math.min(1.20f,(float)startControl.width()/Math.max(1,endControl.width())));
                float sy=Math.max(.45f,Math.min(1.20f,(float)startControl.height()/Math.max(1,endControl.height())));
                control.setTranslationY(dy);control.setScaleX(sx);control.setScaleY(sy);control.setAlpha(.25f);
                animations.add(ObjectAnimator.ofFloat(control,View.TRANSLATION_Y,dy,0));
                animations.add(ObjectAnimator.ofFloat(control,View.SCALE_X,sx,1));
                animations.add(ObjectAnimator.ofFloat(control,View.SCALE_Y,sy,1));
                animations.add(ObjectAnimator.ofFloat(control,View.ALPHA,.25f,1));
                if(shared&&startGlyph.width()>0){
                    // The destination key's layout is final, but its parent is being
                    // transformed. Capture the glyph's final bounds without that transform.
                    control.setTranslationY(0);control.setScaleX(1);control.setScaleY(1);
                    Rect end=glyphBounds(to);
                    control.setTranslationY(dy);control.setScaleX(sx);control.setScaleY(sy);
                    if(end.width()>0){
                        ImageView ghost=new ImageView(host);ghost.setImageResource(R.drawable.notepad_fingerprint);ghost.setScaleType(ImageView.ScaleType.FIT_CENTER);
                        ghost.setColorFilter(opening?accent:ink);ghost.setPivotX(0);ghost.setPivotY(0);
                        cover.getOverlay().add(ghost);ghost.measure(View.MeasureSpec.makeMeasureSpec(startGlyph.width(),View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(startGlyph.height(),View.MeasureSpec.EXACTLY));ghost.layout(startGlyph.left,startGlyph.top,startGlyph.right,startGlyph.bottom);movingFingerprint=ghost;
                        float scale=(float)end.width()/startGlyph.width();
                        animations.add(ObjectAnimator.ofFloat(ghost,View.TRANSLATION_X,0,end.left-startGlyph.left));
                        animations.add(ObjectAnimator.ofFloat(ghost,View.TRANSLATION_Y,0,end.top-startGlyph.top));
                        animations.add(ObjectAnimator.ofFloat(ghost,View.SCALE_X,1,scale));animations.add(ObjectAnimator.ofFloat(ghost,View.SCALE_Y,1,scale));
                        android.animation.ValueAnimator color=android.animation.ValueAnimator.ofArgb(opening?accent:ink,opening?ink:accent);color.addUpdateListener(a->ghost.setColorFilter((Integer)a.getAnimatedValue()));animations.add(color);
                    }else{icon.setImageAlpha(255);fingerprintKey.setImageAlpha(255);}
                }else if(shared){icon.setImageAlpha(255);fingerprintKey.setImageAlpha(255);}
                AnimatorSet motionSet=new AnimatorSet();keypadMotion=motionSet;motionSet.playTogether(animations);
                motionSet.setDuration(KEYPAD_MOTION_MS);motionSet.setInterpolator(new PathInterpolator(.2f,.75f,.25f,1f));
                motionSet.addListener(new AnimatorListenerAdapter(){@Override public void onAnimationEnd(Animator animation){if(keypadMotion==motionSet){keypadMotion=null;resetKeypadVisuals();}}});
                motionSet.start();return true;
            }
        };
        cover.getViewTreeObserver().addOnPreDrawListener(pendingKeypadLayout);
    }
    private void renderPinDots(){StringBuilder dots=new StringBuilder();for(int i=0;i<pin.length();i++)dots.append(i<pinEntry.length()?"● ":"○ ");pinDots.setText(dots.toString());}
    private void clearPinEntry(){for(int i=0;i<pinEntry.length();i++)pinEntry.setCharAt(i,'\0');pinEntry.setLength(0);renderPinDots();}
    private void closeKeypad(boolean animate){if(!keypadOpen){if(!animate)cancelKeypadMotion();return;}generation++;pinChecking=false;clearPinEntry();morphKeypad(false,animate);}
    private void showKeypad(){
        if(!locked||!resumed||!pin.exists()||keypadOpen)return;
        if(pending){CancellationSignal old=signal;generation++;pending=false;completion=null;signal=null;customPending=false;ownCredentialActivity=false;clearFailure();if(old!=null)old.cancel();}
        clearPinEntry();morphKeypad(true,true);cover.requestFocus();
    }
    private void enterPinDigit(String digit){
        if(!keypadOpen||pinChecking||!resumed||!locked)return;
        long wait=pin.waitMillis();if(wait>0){description.setText("Try again in "+((wait+999)/1000)+" seconds");return;}
        if(pinEntry.length()>=pin.length())clearPinEntry();pinEntry.append(digit);renderPinDots();if(pinEntry.length()!=pin.length())return;
        char[] candidate=new char[pinEntry.length()];pinEntry.getChars(0,pinEntry.length(),candidate,0);pinChecking=true;final int request=++generation;
        new Thread(()->{boolean ok=pin.check(candidate);host.runOnUiThread(()->{
            if(request!=generation||!resumed||!locked||!keypadOpen)return;pinChecking=false;clearPinEntry();
            if(ok){closeKeypad(false);reveal(true);}else{long remaining=pin.waitMillis();description.setText(remaining>0?"Try again in "+((remaining+999)/1000)+" seconds":"Incorrect PIN. Try again.");}
        });},"notepad-pin-verify").start();
    }
    private int onAccent(){return Color.luminance(accent)>.179?Color.BLACK:Color.WHITE;}
    private GradientDrawable shape(int color,int radius){
        GradientDrawable d=new GradientDrawable();d.setColor(color);d.setCornerRadius(dp(radius));return d;
    }
    private RippleDrawable keyBackground(int color,int radius){
        return new RippleDrawable(ColorStateList.valueOf(Color.argb(32,Color.red(ink),Color.green(ink),Color.blue(ink))),shape(color,radius),shape(Color.WHITE,radius));
    }
    private RippleDrawable pinKeyBackground(int color){
        int ripple=Color.argb(42,Color.red(accent),Color.green(accent),Color.blue(accent));
        return new RippleDrawable(ColorStateList.valueOf(ripple),shape(color,999),shape(Color.WHITE,999));
    }
    private int neutralKeyColor(){
        if(Color.luminance(surface)>.45)return Color.rgb(233,233,233);
        return Color.luminance(surface)<.012?Color.rgb(41,41,41):Color.rgb(48,48,48);
    }
    private void centerDigit(TextView number){
        number.setIncludeFontPadding(false);
        number.setGravity(Gravity.CENTER);number.setLetterSpacing(0);
        Rect glyphs=new Rect();number.getPaint().getTextBounds("0123456789",0,10,glyphs);
        android.graphics.Paint.FontMetricsInt fm=number.getPaint().getFontMetricsInt();
        int shift=fm.ascent+fm.descent-glyphs.top-glyphs.bottom;
        number.setPadding(0,Math.max(0,shift),0,Math.max(0,-shift));

    }
    private void addPinKeys(LinearLayout pad,boolean fingerprint,java.util.function.Consumer<String> onKey){
        int size=Math.min(60,Math.max(44,(host.getResources().getConfiguration().screenWidthDp-104)/3));
        for(int row=0;row<4;row++){
            LinearLayout line=new LinearLayout(host);line.setGravity(Gravity.CENTER);
            for(int col=0;col<3;col++){
                int index=row*3+col;
                String digit=index<9?String.valueOf(index+1):index==9?"fingerprint":index==10?"0":"delete";
                View key;
                if(index==9&&!fingerprint){key=new View(host);}
                else if(index==9||index==11){
                    ImageView image=new ImageView(host);image.setImageResource(index==9?R.drawable.notepad_fingerprint:R.drawable.lucide_delete);
                    image.setScaleType(ImageView.ScaleType.CENTER_INSIDE);
                    int iconPadding=dp((size-26)/2);image.setPadding(iconPadding,iconPadding,iconPadding,iconPadding);key=image;
                    if(index==9&&fingerprint)fingerprintKey=image;
                    key.setContentDescription(index==9?"Use fingerprint":"Delete digit");
                }else{
                    Button number=new Button(host);number.setAllCaps(false);number.setMinHeight(0);number.setMinimumHeight(0);number.setMinWidth(0);number.setMinimumWidth(0);number.setPadding(0,0,0,0);number.setText(digit);number.setTextSize(25);number.setStateListAnimator(null);number.setElevation(0);number.setTranslationZ(0);
                    number.setGravity(Gravity.CENTER);key=number;key.setContentDescription(digit);
                }
                LinearLayout.LayoutParams kp=new LinearLayout.LayoutParams(dp(size),dp(size));kp.setMargins(dp(6),dp(5),dp(6),dp(5));line.addView(key,kp);
                if(index!=9||fingerprint){key.setTag("pin-key");key.setFocusable(true);key.setElevation(0);key.setTranslationZ(0);key.setOnClickListener(v->onKey.accept(digit));}
            }
            pad.addView(line,new LinearLayout.LayoutParams(-1,-2));
        }
        stylePinKeys(pad);
    }
    private void stylePinKeys(LinearLayout pad){
        if(pad==null)return;
        int tint=neutralKeyColor();
        for(int r=0;r<pad.getChildCount();r++)if(pad.getChildAt(r) instanceof LinearLayout){
            LinearLayout line=(LinearLayout)pad.getChildAt(r);
            for(int c=0;c<line.getChildCount();c++){
                View key=line.getChildAt(c);if(!"pin-key".equals(key.getTag()))continue;
                key.setBackgroundTintList(null);key.setBackground(pinKeyBackground(tint));
                if(key instanceof TextView){((TextView)key).setTextColor(ink);((TextView)key).setTypeface(description.getTypeface());centerDigit((TextView)key);}
                else if(key instanceof ImageView)((ImageView)key).setColorFilter(ink);
            }
        }
    }
    private static void wipe(StringBuilder entry){
        for(int i=0;i<entry.length();i++)entry.setCharAt(i,'\0');entry.setLength(0);
    }
    private static char[] copyEntry(StringBuilder entry){
        char[] value=new char[entry.length()];entry.getChars(0,entry.length(),value,0);return value;
    }
    /** Shared, masked, themed keypad for setup and verification. The PIN verifier remains unchanged. */
    private final class PinSheet {
        final Dialog dialog=new Dialog(host);
        final LinearLayout panel=new LinearLayout(host),body=new LinearLayout(host),pad=new LinearLayout(host);
        final TextView heading=new TextView(host),hint=new TextView(host),dots=new TextView(host);
        final Button cancel=new Button(host),next=new Button(host);
        final boolean setup;
        final java.util.function.Consumer<Boolean> done;
        final StringBuilder entry=new StringBuilder();
        char[] first;
        boolean busy,complete;
        PinSheet(boolean setup,java.util.function.Consumer<Boolean> done){
            this.setup=setup;this.done=done;
            dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
            panel.setOrientation(LinearLayout.VERTICAL);panel.setGravity(Gravity.CENTER_HORIZONTAL);
            panel.setPadding(dp(20),dp(20),dp(20),dp(20));
            panel.setClipToPadding(false);
            panel.setBackground(shape(surface,22));
            heading.setTextSize(22);heading.setTypeface(title.getTypeface());heading.setTextColor(ink);heading.setGravity(Gravity.CENTER);
            hint.setTextSize(14);hint.setTypeface(description.getTypeface());hint.setTextColor(ink);hint.setGravity(Gravity.CENTER);
            dots.setTextSize(22);dots.setTypeface(description.getTypeface());dots.setTextColor(accent);dots.setGravity(Gravity.CENTER);
            body.setOrientation(LinearLayout.VERTICAL);body.setGravity(Gravity.CENTER_HORIZONTAL);
            body.addView(heading,new LinearLayout.LayoutParams(-1,-2));
            LinearLayout.LayoutParams hp=new LinearLayout.LayoutParams(-1,-2);hp.topMargin=dp(8);body.addView(hint,hp);
            body.addView(dots,new LinearLayout.LayoutParams(-1,dp(42)));
            pad.setOrientation(LinearLayout.VERTICAL);pad.setGravity(Gravity.CENTER);body.addView(pad,new LinearLayout.LayoutParams(-1,-2));
            addPinKeys(pad,false,this::press);
            ScrollView scroll=new ScrollView(host);scroll.setFillViewport(false);scroll.setClipToPadding(false);scroll.addView(body);
            panel.addView(scroll,new LinearLayout.LayoutParams(-1,0,1f));
            LinearLayout actions=new LinearLayout(host);actions.setGravity(Gravity.CENTER);panel.addView(actions,new LinearLayout.LayoutParams(-1,-2));
            cancel.setText("Cancel");next.setText("Continue");
            for(Button button:new Button[]{cancel,next}){
                button.setAllCaps(false);button.setTypeface(description.getTypeface());button.setTextSize(14);
                button.setStateListAnimator(null);button.setElevation(0);button.setBackgroundTintList(null);button.setMinHeight(0);button.setMinimumHeight(0);button.setPadding(dp(10),0,dp(10),0);
                LinearLayout.LayoutParams bp=new LinearLayout.LayoutParams(0,dp(46),1f);bp.setMargins(dp(4),dp(12),dp(4),0);actions.addView(button,bp);
            }
            cancel.setTextColor(ink);cancel.setBackground(keyBackground(neutralKeyColor(),24));
            next.setTextColor(onAccent());next.setBackground(keyBackground(accent,24));
            cancel.setOnClickListener(v->dialog.dismiss());next.setOnClickListener(v->submit());
            dialog.setContentView(panel);
            dialog.setOnDismissListener(d->{
                if(pinDialog==dialog)pinDialog=null;
                if(setup&&(!busy||complete))setupInFlight=false;
                wipe(entry);if(first!=null)Arrays.fill(first,'\0');
                if(!complete){generation++;done.accept(false);}
            });
            renderStage();
        }
        void show(){
            pinDialog=dialog;dialog.show();
            Window w=dialog.getWindow();if(w!=null){
                w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
                w.addFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND);
                w.setDimAmount(.40f);
                Rect frame=new Rect();host.getWindow().getDecorView().getWindowVisibleDisplayFrame(frame);
                int available=frame.width()>0?frame.width():host.getResources().getDisplayMetrics().widthPixels;
                int maxHeight=frame.height()>0?frame.height():host.getResources().getDisplayMetrics().heightPixels;
                int width=Math.min(dp(360),available-dp(28));
                // A bounded window and a zero-height weighted scrolling body
                // give the action row real space, even on short displays.
                body.measure(View.MeasureSpec.makeMeasureSpec(Math.max(dp(100),width-dp(40)),View.MeasureSpec.EXACTLY),View.MeasureSpec.makeMeasureSpec(0,View.MeasureSpec.UNSPECIFIED));
                int desired=body.getMeasuredHeight()+dp(40+58);
                w.setLayout(width,Math.min(desired,Math.max(dp(130),maxHeight-dp(24))));
            }
        }
        int limit(){return !setup?pin.length():first==null?6:first.length;}
        void renderStage(){
            heading.setText(!setup?"Enter Notepad PIN":first==null?"Set Notepad PIN":"Confirm your PIN");
            hint.setText(!setup?"Enter your Notepad PIN to continue.":first==null?"Choose a 4 or 6 digit PIN.":"Enter the same PIN again.");
            next.setText(!setup?"Unlock":first==null?"Continue":"Set PIN");
            // Only the initial setup needs a Continue button (4 or 6 digits).
            // A known-length PIN verifies automatically, including confirmation.
            next.setCompoundDrawables(null,null,null,null);
            next.setVisibility(setup&&first==null?View.VISIBLE:View.GONE);
            drawDots();
        }
        void drawDots(){
            StringBuilder masked=new StringBuilder();
            int count=setup&&first==null&&entry.length()<=4?4:limit();
            for(int i=0;i<count;i++)masked.append(i<entry.length()?"● ":"○ ");
            dots.setText(masked.toString().trim());dots.setContentDescription(entry.length()+" digits entered");
            next.setEnabled(!busy&&(setup&&first==null?(entry.length()==4||entry.length()==6):entry.length()==limit()));
            next.setAlpha(next.isEnabled()?1f:.45f);
        }
        void press(String digit){
            if(busy)return;
            if("delete".equals(digit)){if(entry.length()>0){entry.setCharAt(entry.length()-1,'\0');entry.setLength(entry.length()-1);}}
            else if(entry.length()<limit())entry.append(digit);
            drawDots();
            if((!setup||first!=null)&&entry.length()==limit())submit();
        }
        void submit(){
            if(busy||!next.isEnabled())return;
            if(setup&&first==null){
                first=copyEntry(entry);wipe(entry);
                if(android.animation.ValueAnimator.areAnimatorsEnabled())TransitionManager.beginDelayedTransition(panel,new AutoTransition().setDuration(220));
                renderStage();return;
            }
            char[] candidate=copyEntry(entry);wipe(entry);
            if(setup&&!Arrays.equals(first,candidate)){
                Arrays.fill(candidate,'\0');Arrays.fill(first,'\0');first=null;renderStage();hint.setText("PINs do not match. Choose your PIN again.");return;
            }
            if(!setup&&pin.waitMillis()>0){
                Arrays.fill(candidate,'\0');hint.setText("Try again in "+((pin.waitMillis()+999)/1000)+" seconds");drawDots();return;
            }
            if(first!=null){Arrays.fill(first,'\0');first=null;}
            busy=true;cancel.setEnabled(false);dialog.setCancelable(false);drawDots();
            final int request=++generation;
            new Thread(()->{
                boolean ok=setup?pin.set(candidate):pin.check(candidate);
                host.runOnUiThread(()->{
                    if(request!=generation||!resumed||!dialog.isShowing()){if(setup){if(ok)pin.clear();setupInFlight=false;}return;}
                    if(ok){complete=true;dialog.dismiss();done.accept(true);}
                    else{busy=false;cancel.setEnabled(true);dialog.setCancelable(true);renderStage();
                        long remaining=setup?0:pin.waitMillis();
                        hint.setText(setup?"Could not save PIN. Try again.":remaining>0?"Try again in "+((remaining+999)/1000)+" seconds":"Incorrect PIN. Try again.");}
                });
            },setup?"notepad-pin-setup":"notepad-pin-confirm").start();
        }
    }
    private void createPin(java.util.function.Consumer<Boolean> done){
        if(setupInFlight||!resumed){done.accept(false);return;}
        setupInFlight=true;new PinSheet(true,done).show();
    }
    private void checkPinDialog(){
        if(!pin.exists()||!pending||!resumed){finish(false);return;}
        new PinSheet(false,this::finish).show();
    }
    boolean hasPin(){return pin.exists();}
    private void clearFailure(){if(resetFailure!=null){cover.removeCallbacks(resetFailure);resetFailure=null;}icon.setColorFilter(customSupported()?accent:ink);}
    private void setRecentsPrivacy(){
        // Do not block screenshots. Recents thumbnails are separately suppressed
        // when app lock is enabled so the task switcher cannot expose private notes.
        if(Build.VERSION.SDK_INT>=33)host.setRecentsScreenshotEnabled(!enabled());
    }
    private void lock(){
        locked=true;closeKeypad(false);cover.animate().cancel();cover.setAlpha(1f);clearFailure();updateLockPrompt();host.refreshSystemBars();contents.setVisibility(View.INVISIBLE);
        contents.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        cover.setVisibility(View.VISIBLE);cover.bringToFront();cover.requestFocus();
        host.setNotebookForeground(false);
        InputMethodManager ime=host.getSystemService(InputMethodManager.class);
        if(ime!=null)ime.hideSoftInputFromWindow(contents.getWindowToken(),0);
    }
    private void reveal(){reveal(false);}
    private void reveal(boolean immediate){
        cancelKeypadMotion();cover.animate().cancel();
        locked=false;host.refreshSystemBars();backgroundAt=-1;contents.setVisibility(View.VISIBLE);
        if(immediate){cover.setVisibility(View.GONE);cover.setAlpha(1f);}
        else if(cover.getVisibility()==View.VISIBLE)cover.animate().alpha(0f).setDuration(180).withEndAction(()->{if(!locked){cover.setVisibility(View.GONE);cover.setAlpha(1f);}}).start();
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
    void destroy(){if(pinDialog!=null)pinDialog.dismiss();generation++;clearFailure();cancelKeypadMotion();cover.animate().cancel();resumed=false;completion=null;pending=false;if(signal!=null){signal.cancel();signal=null;}}
    void setEnabled(boolean value){
        if(locked||pending||setupInFlight){host.appLockStatus(enabled(),"Unlock the app first.");return;}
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

