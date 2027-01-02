package com.memento.notes;

import androidx.activity.ComponentActivity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.view.View;
import android.view.MotionEvent;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowInsetsAnimation;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import com.dropbox.core.DbxRequestConfig;
import com.dropbox.core.android.Auth;
import com.dropbox.core.oauth.DbxCredential;
import com.dropbox.core.oauth.DbxOAuthException;
import com.dropbox.core.oauth.DbxOAuthError;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

public class NotesHostActivity extends ComponentActivity {
    private static final String ORIGIN = "https://appassets.androidplatform.net/";
    private static final String DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.appdata";
    private static final int GOOGLE_REQUEST=301, PICK_FILE=302, SAVE_FILE=303, BACKUP_DIRECTORY=304;
    private static final String DROPBOX_KEY = BuildConfig.DROPBOX_APP_KEY;
    private static final String[] DROPBOX_SCOPES={"files.content.read","files.content.write","files.metadata.read"};
    private static final DbxRequestConfig DBX_CONFIG=DbxRequestConfig.newBuilder("Notepad/0.4").build();
    private static final Set<String> ALLOWED_ASSETS=new HashSet<>(Arrays.asList("index.html","style.css","app.js","history.js","checklist.js","model.js","lock.js","cloud.js","changelog.js","backup.js","backup-store.js","markdown-import.js","markdown-format.js","marked.esm.js","manifest.webmanifest","icon-192.png","icon-512.png","sidebar-hide.png","sidebar-show.png","sw.js","fonts/dm-mono-italic.ttf","fonts/dm-mono-regular.ttf","fonts/google-sans-regular.ttf","fonts/google-sans-italic.ttf","fonts/google-sans-bold.ttf","fonts/google-sans-bold-italic.ttf","fonts/google-sans-code-regular.ttf","fonts/google-sans-code-italic.ttf","fonts/google-sans-code-bold.ttf","fonts/google-sans-code-bold-italic.ttf","fonts/liberation-serif-regular.ttf","fonts/liberation-serif-italic.ttf","fonts/liberation-serif-bold.ttf","fonts/liberation-serif-bold-italic.ttf"));
    private final ExecutorService executor=Executors.newSingleThreadExecutor();
    private final Map<String,Export> exports=new HashMap<>();
    private static final long MAX_EXPORT=250_000_000;
    protected WebView web;
    protected FrameLayout root;
    private ValueCallback<Uri[]> fileCallback;
    private Export pendingExport;
    private SharedPreferences prefs,startupPrefs;
    private boolean startupRevealed=false;
    private android.widget.TextView startupError;
    private final Runnable startupTimeout=()->{
        if(startupRevealed||isDestroyed()||web==null)return;
        startupError=new android.widget.TextView(this);
        startupError.setText("Notepad is taking longer than expected. Tap to retry.");
        startupError.setTextColor(this.systemBarDark?Color.WHITE:Color.BLACK);
        startupError.setGravity(android.view.Gravity.CENTER);
        startupError.setPadding(32,24,32,24);
        startupError.setClickable(true);
        startupError.setOnClickListener(v->recreate());
        root.addView(startupError,new FrameLayout.LayoutParams(-1,-1));
    };
    private NoteUnlockVault noteVault;
    private AppUpdater updater;
    private boolean activityResumed, syncTransfer, updateTransfer, transferServiceStarted;
    private long appearanceGeneration;
    boolean canInstallUpdate(){return activityResumed&&!isFinishing()&&!isDestroyed()&&(appLock==null||!appLock.locked());}
    void updateTransferActive(boolean active){if(isDestroyed())return;updateTransfer=active;refreshTransferService();}
    private void refreshTransferService(){
        boolean needed=updateTransfer||syncTransfer&&!activityResumed;
        if(needed==transferServiceStarted)return;
        Intent service=new Intent(this,TransferService.class);
        if(needed){
            // Android can reject foreground-service starts after the UI has gone.
            // The operation still runs best-effort and is retried on return.
            try{startForegroundService(service);transferServiceStarted=true;}catch(Exception ignored){}
        }else{stopService(service);transferServiceStarted=false;}
    }
    private AppLock appLock;
    private boolean awaitingDropbox=false, dropboxPaused=false;
    private volatile String activeAuthId="";
    private String googlePendingId="",dropboxPendingId="";
    private boolean imeVisible=false;
    private int imeAnimationDepth=0;
    private int systemBarBase=Color.rgb(245,246,243),lastSystemBarColor=0;
    private boolean systemBarDark=false,lastSystemBarDark=false;
    private float webBarScrim=0f,nativeMenuBarScrim=0f;
    private int drawerSwipeMode=DrawerSwipe.OFF,drawerDownMode=DrawerSwipe.OFF;
    private float drawerDownX,drawerDownY;
    private boolean drawerCandidate,drawerConsumed;
    private final ArrayDeque<JSONObject> pendingShares=new ArrayDeque<>();
    private static final int SHARE_LIMIT=8_000_000;
    // Only content URIs granted by the sending app are opened. Never accept
    // file paths or arbitrary URLs, or launch shared markup as executable code.
    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);setIntent(intent);receiveShare(intent);
    }
    private void receiveShare(Intent intent){
        if(intent==null||!Intent.ACTION_SEND.equals(intent.getAction()))return;
        final String id=UUID.randomUUID().toString();
        final String mime=intent.getType();
        final CharSequence chars=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        final String text=chars==null?"":chars.toString().substring(0,Math.min(chars.length(),200_000));
        final android.os.Parcelable extra=intent.getParcelableExtra(Intent.EXTRA_STREAM);
        final Uri stream=extra instanceof Uri?(Uri)extra:null;
        // Consume this intent once so a recreated activity won't import it again.
        intent.setAction(Intent.ACTION_MAIN);
        executor.execute(()->{
            try{
                JSONObject share=new JSONObject();share.put("id",id);share.put("text",text);
                if(stream!=null&&"content".equals(stream.getScheme())&&mime!=null&&mime.startsWith("image/")){
                    String type=getContentResolver().getType(stream);
                    if(type==null)type=mime;
                    if(!Arrays.asList("image/png","image/jpeg","image/webp","image/gif").contains(type))throw new IOException("Unsupported image");
                    ByteArrayOutputStream data=new ByteArrayOutputStream();
                    try(InputStream in=getContentResolver().openInputStream(stream)){
                        if(in==null)throw new IOException("Cannot read shared image");
                        byte[] buffer=new byte[16384];int count;
                        while((count=in.read(buffer))!=-1){if(data.size()+count>SHARE_LIMIT)throw new IOException("Shared image exceeds 8 MB");data.write(buffer,0,count);}
                    }
                    JSONObject attachment=new JSONObject();attachment.put("id",UUID.randomUUID().toString());attachment.put("name","Shared image."+type.substring(6));attachment.put("type",type);
                    attachment.put("data","data:"+type+";base64,"+Base64.encodeToString(data.toByteArray(),Base64.NO_WRAP));share.put("attachment",attachment);
                }
                if(text.isEmpty()&&!share.has("attachment"))throw new IOException("No supported shared content");
                synchronized(pendingShares){if(pendingShares.size()>=4)throw new IOException("Too many pending shares");pendingShares.addLast(share);}
                runOnUiThread(()->{if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoShareReady?.()",null);});
            }catch(Exception e){runOnUiThread(()->Toast.makeText(this,"Could not import shared item. Use text or a supported image under 8 MB.",Toast.LENGTH_LONG).show());}
        });
    }
    private static class Export {
        File file; String name,mime; long bytes;
        Export(File f,String n,String m){file=f;name=n;mime=m;}
    }
    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        prefs=getSharedPreferences("memento-authorizations",MODE_PRIVATE);
        noteVault=new NoteUnlockVault(this);updater=new AppUpdater(this);
        startupPrefs=getSharedPreferences("notepad.startup-appearance",MODE_PRIVATE);
        // This is a launch-only mirror. IndexedDB remains authoritative for
        // preferences and notes. Unknown/upgrading installs use a dark neutral
        // background rather than flashing a guessed light notebook.
        String mode=startupPrefs.getString("mode","");
        systemBarDark=mode.isEmpty()||"dark".equals(mode)||("system".equals(mode)&&systemDark());
        systemBarBase=systemBarDark?(startupPrefs.getBoolean("amoled",false)?Color.BLACK:0xFF202521):0xFFFCFCFA;
        root=new FrameLayout(this);
        root.setBackgroundColor(systemBarBase);
        getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(systemBarBase));
        FrameLayout shell=new FrameLayout(this);shell.addView(root,new FrameLayout.LayoutParams(-1,-1));setContentView(shell);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            // Let the same view hierarchy paint both inset backgrounds and content.
            // Avoid separate window-manager color updates on each scrim frame.
            getWindow().setStatusBarColor(Color.TRANSPARENT);
            getWindow().setNavigationBarColor(Color.TRANSPARENT);
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
            root.setOnApplyWindowInsetsListener((v,i)->{
                if(imeAnimationDepth==0)applyEditorInsets(i);
                return WindowInsets.CONSUMED;
            });
            root.setWindowInsetsAnimationCallback(new WindowInsetsAnimation.Callback(WindowInsetsAnimation.Callback.DISPATCH_MODE_STOP){
                @Override public void onPrepare(WindowInsetsAnimation animation){
                    if((animation.getTypeMask()&WindowInsets.Type.ime())!=0)imeAnimationDepth++;
                }
                @Override public WindowInsets onProgress(WindowInsets insets,List<WindowInsetsAnimation> animations){
                    applyEditorInsets(insets);return insets;
                }
                @Override public void onEnd(WindowInsetsAnimation animation){
                    if((animation.getTypeMask()&WindowInsets.Type.ime())!=0){
                        imeAnimationDepth=Math.max(0,imeAnimationDepth-1);
                        if(imeAnimationDepth==0&&root.getRootWindowInsets()!=null)applyEditorInsets(root.getRootWindowInsets());
                    }
                }
            });
        }
        refreshSystemBars();
        web=new WebView(this);
        // Keep WebView attached and drawing, but never expose uninitialized HTML.
        web.setBackgroundColor(BuildConfig.NATIVE_LIST_PREVIEW?Color.TRANSPARENT:systemBarBase);
        web.setAlpha(0f);root.addView(web,new FrameLayout.LayoutParams(-1,-1));
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setJavaScriptCanOpenWindowsAutomatically(false);s.setSupportMultipleWindows(false);
        s.setBuiltInZoomControls(false);s.setDisplayZoomControls(false);
        s.setSafeBrowsingEnabled(true);
        if(Build.VERSION.SDK_INT>=33)s.setAlgorithmicDarkeningAllowed(false);
        web.addJavascriptInterface(new Bridge(),"MementoNative");
        web.setWebViewClient(new WebViewClient(){
            @Override public void onPageFinished(WebView view,String url){
                if(Build.VERSION.SDK_INT>=30)sendKeyboardVisibility();
                sendSystemTheme();
                if(appLock!=null&&appLock.locked())setNotebookForeground(false);
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest req){
                Uri uri=req.getUrl();
                if(!"https".equals(uri.getScheme())||!"appassets.androidplatform.net".equals(uri.getHost()))return null;
                String path=uri.getPath();String asset=path==null||path.equals("/")?"index.html":path.substring(1);
                if(!ALLOWED_ASSETS.contains(asset))return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
                try{
                    String mime=asset.endsWith(".html")?"text/html":asset.endsWith(".js")?"text/javascript":asset.endsWith(".css")?"text/css":asset.endsWith(".png")?"image/png":asset.endsWith(".ttf")?"font/ttf":"application/manifest+json";
                    Map<String,String> headers=new HashMap<>();
                    headers.put("Cache-Control","no-store");
                    headers.put("X-Content-Type-Options","nosniff");
                    headers.put("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' https://www.googleapis.com https://api.dropboxapi.com https://content.dropboxapi.com; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'self'");
                    return new WebResourceResponse(mime,(asset.endsWith(".png")||asset.endsWith(".ttf"))?null:"UTF-8",200,"OK",headers,getAssets().open(asset));
                }catch(IOException e){return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));}
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                Uri u=req.getUrl();if("https".equals(u.getScheme())&&"appassets.androidplatform.net".equals(u.getHost()))return false;
                // External note links are opened only via the explicit, validated bridge.
                // Block any incidental WebView navigation from an editable anchor.
                return true;
            }
            @Override public void onReceivedSslError(WebView v,SslErrorHandler handler,android.net.http.SslError e){handler.cancel();}
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> callback,FileChooserParams params){
                if(fileCallback!=null)fileCallback.onReceiveValue(null);fileCallback=callback;
                try{Intent pick=params.createIntent();pick.addCategory(Intent.CATEGORY_OPENABLE);if(params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE)pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);startActivityForResult(pick,PICK_FILE);return true;}
                catch(Exception e){fileCallback.onReceiveValue(null);fileCallback=null;return false;}
            }
        });
        appLock=new AppLock(this,shell,root);
        appLock.updateAppearance(systemBarBase,systemBarDark);
        root.postDelayed(startupTimeout,20_000);
        web.loadUrl(ORIGIN+"index.html");
        if(saved==null)receiveShare(getIntent());
    }
    @android.annotation.TargetApi(30)
    private void applyEditorInsets(WindowInsets insets){
        android.graphics.Insets bars=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
        android.graphics.Insets keyboard=insets.getInsets(WindowInsets.Type.ime());
        int bottom=Math.max(bars.bottom,keyboard.bottom);
        if(root.getPaddingLeft()!=bars.left||root.getPaddingTop()!=bars.top||root.getPaddingRight()!=bars.right||root.getPaddingBottom()!=bottom)
            root.setPadding(bars.left,bars.top,bars.right,bottom);
        if(appLock!=null)appLock.setSystemInsets(bars.left,bars.top,bars.right,bars.bottom);
        // Ignore target insets during animation (see listener above); follow
        // actual interpolated overlap with a small hysteresis, not a timeout.
        int overlap=keyboard.bottom-bars.bottom;
        int threshold=imeAnimationDepth==0?0:Math.round(getResources().getDisplayMetrics().density*(imeVisible?0:8));
        boolean visible=imeAnimationDepth>0&&imeVisible||overlap>threshold;
        if(visible!=imeVisible){imeVisible=visible;sendKeyboardVisibility();}
    }
    protected void setNativeMenuBarScrim(float opacity){
        if(nativeMenuBarScrim==opacity)return;
        nativeMenuBarScrim=opacity;refreshSystemBars();
    }
    void refreshSystemBars(){
        if(root==null||isDestroyed())return;
        boolean covered=appLock!=null&&appLock.locked();
        int color=systemBarBase;
        if(!covered){
            color=blendSystemBar(color,0xFF101510,webBarScrim);
            color=blendSystemBar(color,Color.BLACK,nativeMenuBarScrim);
        }
        // Contrast-aware system glyphs; keep dark theme glyphs light.
        boolean dark=systemBarDark||Color.luminance(color)<0.18f;
        if(color==lastSystemBarColor&&dark==lastSystemBarDark)return;
        boolean appearanceChanged=lastSystemBarColor==0||dark!=lastSystemBarDark;
        lastSystemBarColor=color;lastSystemBarDark=dark;
        // On edge-to-edge Android the root's inset padding paints the bars.
        // Only legacy (non-edge-to-edge) windows need explicit system-bar colors.
        root.setBackgroundColor(color);
        if(Build.VERSION.SDK_INT<30){
            getWindow().setStatusBarColor(color);getWindow().setNavigationBarColor(color);
            if(Build.VERSION.SDK_INT>=29)getWindow().setNavigationBarContrastEnforced(false);
        }
        if(!appearanceChanged)return;
        if(Build.VERSION.SDK_INT>=30){
            WindowInsetsController controller=getWindow().getInsetsController();
            int flags=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if(controller!=null)controller.setSystemBarsAppearance(dark?0:flags,flags);
        }else{
            int flags=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            View decor=getWindow().getDecorView();decor.setSystemUiVisibility((decor.getSystemUiVisibility()&~flags)|(dark?0:flags));
        }
    }
    private static int blendSystemBar(int base,int tint,float opacity){
        float alpha=Math.max(0f,Math.min(1f,opacity)),rest=1f-alpha;
        return Color.rgb(Math.round(Color.red(base)*rest+Color.red(tint)*alpha),
            Math.round(Color.green(base)*rest+Color.green(tint)*alpha),Math.round(Color.blue(base)*rest+Color.blue(tint)*alpha));
    }
    private boolean systemDark(){
        return (getApplicationContext().getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;
    }
    private void sendSystemTheme(){
        if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoSystemThemeChanged?.("+systemDark()+")",null);
    }
    @Override public void onConfigurationChanged(Configuration config){
        super.onConfigurationChanged(config);
        sendSystemTheme();
    }
    private void sendKeyboardVisibility(){
        if(web!=null)web.evaluateJavascript("window.mementoKeyboardChanged?.("+imeVisible+")",null);
    }
    private void openBrowser(Uri uri){if(!"https".equals(uri.getScheme()))return;try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception e){Toast.makeText(this,"No browser is available.",Toast.LENGTH_SHORT).show();}}
    private void jsResult(String id,String token,long expires,String error,boolean reconnect){
        runOnUiThread(()->{if(web==null||!id.equals(activeAuthId))return;JSONObject result=new JSONObject();
            try{result.put("requestId",id);if(error!=null){result.put("error",error);result.put("reconnect",reconnect);}else{result.put("token",token);result.put("expiresIn",expires);}}catch(Exception ignored){}
            web.evaluateJavascript("window.mementoNativeAuth&&window.mementoNativeAuth("+result.toString()+")",null);});
    }
    private void authError(String id,String error,boolean reconnect){jsResult(id,null,0,error,reconnect);}
    private void googleAuthorize(String id,boolean interactive,String staleToken){
        if(!id.equals(activeAuthId))return;
        if(!interactive&&!prefs.getBoolean("google-linked",false)){authError(id,"Google Drive is not connected.",true);return;}
        try{
            if(!staleToken.isEmpty()){
                Identity.getAuthorizationClient(this).clearToken(ClearTokenRequest.builder().setToken(staleToken).build())
                    .addOnSuccessListener(ignored->googleAuthorize(id,interactive,""))
                    .addOnFailureListener(e->authError(id,"Could not renew Google Drive access. Try syncing again.",false));
                return;
            }
            AuthorizationRequest request=AuthorizationRequest.builder().setRequestedScopes(Collections.singletonList(new Scope(DRIVE_SCOPE))).build();
            Identity.getAuthorizationClient(this).authorize(request).addOnSuccessListener(result->{
                if(!id.equals(activeAuthId))return;
                if(result.hasResolution()){
                    if(!interactive){authError(id,"Reconnect Google Drive in Settings.",true);return;}
                    if(!googlePendingId.isEmpty()){authError(id,"Finish the previous Google authorization first.",false);return;}
                    try{PendingIntent pi=result.getPendingIntent();if(pi==null)throw new IllegalStateException();googlePendingId=id;startIntentSenderForResult(pi.getIntentSender(),GOOGLE_REQUEST,null,0,0,0);}
                    catch(Exception e){googlePendingId="";authError(id,"Could not open Google authorization.",false);}
                }else googleResult(id,result);
            }).addOnFailureListener(e->authError(id,"Google Drive authorization unavailable. Check your connection and try again.",false));
        }catch(Exception e){authError(id,"Google Play services authorization is unavailable.",false);}
    }
    private synchronized void googleResult(String id,AuthorizationResult r){
        if(!id.equals(activeAuthId))return;
        String token=r.getAccessToken();if(token==null||token.isEmpty()){authError(id,"Drive permission was not granted.",true);return;}
        prefs.edit().putBoolean("google-linked",true).apply();jsResult(id,token,3300,null,false);
    }
    private SecretKey credentialKey() throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(!ks.containsAlias("memento-dropbox-token")){
            KeyGenerator kg=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            kg.init(new KeyGenParameterSpec.Builder("memento-dropbox-token",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());kg.generateKey();
        }
        return (SecretKey)ks.getKey("memento-dropbox-token",null);
    }
    private void saveDropbox(DbxCredential d)throws Exception{
        JSONObject o=new JSONObject();o.put("access",d.getAccessToken());o.put("expires",d.getExpiresAt()==null?0:d.getExpiresAt());o.put("refresh",d.getRefreshToken());o.put("key",d.getAppKey());
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,credentialKey());String payload=Base64.encodeToString(c.getIV(),Base64.NO_WRAP)+"."+Base64.encodeToString(c.doFinal(o.toString().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);prefs.edit().putString("dropbox-encrypted",payload).apply();
    }
    private DbxCredential readDropbox(String key)throws Exception{
        String s=prefs.getString("dropbox-encrypted","");if(s.isEmpty())return null;String[] parts=s.split("\\.",2);Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,credentialKey(),new GCMParameterSpec(128,Base64.decode(parts[0],Base64.NO_WRAP)));JSONObject o=new JSONObject(new String(c.doFinal(Base64.decode(parts[1],Base64.NO_WRAP)),StandardCharsets.UTF_8));if(!key.equals(o.optString("key")))return null;
        return new DbxCredential(o.getString("access"),o.optLong("expires"),o.optString("refresh"),key);
    }
    private void dropboxResult(String id,DbxCredential d){
        runOnUiThread(()->{synchronized(NotesHostActivity.this){if(!id.equals(activeAuthId))return;
            try{if(d==null||d.getAccessToken()==null)throw new IllegalStateException();saveDropbox(d);Long expires=d.getExpiresAt();jsResult(id,d.getAccessToken(),expires==null?3300:Math.max(1,(expires-System.currentTimeMillis())/1000),null,false);}
            catch(Exception e){authError(id,"Dropbox permission could not be saved. Please reconnect.",true);}
        }});
    }
    private void dropboxAuthorize(String id,boolean interactive,String staleToken,String key){
        if(key==null||!key.matches("[A-Za-z0-9_-]{5,128}")){authError(id,"Dropbox app registration must be configured first.",true);return;}
        if(interactive){if(!DROPBOX_KEY.equals(key)){authError(id,"Connect your Dropbox app in the browser.",true);return;}if(awaitingDropbox){authError(id,"Finish the previous Dropbox authorization first.",false);return;}try{dropboxPendingId=id;awaitingDropbox=true;dropboxPaused=false;Auth.startOAuth2PKCE(this,DROPBOX_KEY,DBX_CONFIG,Arrays.asList(DROPBOX_SCOPES));}catch(Exception e){awaitingDropbox=false;dropboxPendingId="";authError(id,"Could not start Dropbox authorization.",false);}return;}
        executor.execute(()->{try{
            DbxCredential d=readDropbox(key);if(d==null){authError(id,"Dropbox is not connected.",true);return;}
            if(d.aboutToExpire()||!staleToken.isEmpty()){
                if(d.getRefreshToken()==null||d.getRefreshToken().isEmpty()){authError(id,"Reconnect Dropbox in Settings.",true);return;}
                d.refresh(DBX_CONFIG);
            }
            dropboxResult(id,d);
        }catch(DbxOAuthException e){boolean revoked=e.getDbxOAuthError()!=null&&DbxOAuthError.INVALID_GRANT.equals(e.getDbxOAuthError().getError());authError(id,revoked?"Reconnect Dropbox in Settings.":"Could not renew Dropbox access. Try syncing again.",revoked);}
        catch(Exception e){authError(id,"Could not renew Dropbox access. Check your connection and try again.",false);}});
    }
    @Override protected void onPause(){super.onPause();activityResumed=false;refreshTransferService();if(appLock!=null)appLock.pause();if(web!=null){web.evaluateJavascript("window.mementoForeground?.(false)",null);if(!syncTransfer)web.onPause();}if(awaitingDropbox)dropboxPaused=true;}
    @Override protected void onResume(){super.onResume();activityResumed=true;refreshTransferService();if(updater!=null)updater.onForeground();if(web!=null){web.onResume();sendSystemTheme();setNotebookForeground(appLock==null||!appLock.locked());}if(appLock!=null)appLock.resume();if(awaitingDropbox&&dropboxPaused){awaitingDropbox=false;dropboxPaused=false;String id=dropboxPendingId;dropboxPendingId="";DbxCredential d=Auth.getDbxCredential();if(d!=null)dropboxResult(id,d);else authError(id,"Dropbox authorization canceled or incomplete.",true);}}
    private String color(String name,String fallback){if(Build.VERSION.SDK_INT<31)return fallback;int res=getResources().getIdentifier(name,"color","android");return res==0?fallback:String.format("#%06X",0xffffff&getColor(res));}
    private JSONObject palette(boolean dark)throws Exception{JSONObject p=new JSONObject();p.put("accent",color(dark?"system_accent1_200":"system_accent1_600",dark?"#b7d5a7":"#49653e"));p.put("tint",color(dark?"system_accent1_700":"system_accent1_100",dark?"#354b2d":"#dbe9d0"));p.put("on-tint",color(dark?"system_accent1_100":"system_accent1_900",dark?"#dbe9d0":"#172e12"));return p;}
    private String certificateSha1(){try{android.content.pm.PackageInfo info=getPackageManager().getPackageInfo(getPackageName(),Build.VERSION.SDK_INT>=28?android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES:android.content.pm.PackageManager.GET_SIGNATURES);android.content.pm.Signature[] signatures=Build.VERSION.SDK_INT>=28?info.signingInfo.getApkContentsSigners():info.signatures;byte[] digest=java.security.MessageDigest.getInstance("SHA-1").digest(signatures[0].toByteArray());StringBuilder out=new StringBuilder();for(byte b:digest){if(out.length()>0)out.append(':');out.append(String.format("%02X",b&255));}return out.toString();}catch(Exception e){return "";}}
    // Recognize horizontal gestures before dispatch to either Compose or WebView.
    // Vertical scrolling, taps, and multi-touch remain with their original view.
    protected boolean drawerSwipeAllowed(){return true;}
    private boolean canSwipeDrawer(){
        return drawerSwipeMode!=DrawerSwipe.OFF&&!imeVisible&&web!=null&&!isDestroyed()
            &&(appLock==null||!appLock.locked())&&drawerSwipeAllowed();
    }
    @Override public boolean dispatchTouchEvent(MotionEvent event){
        final int kind=event.getActionMasked();
        if(kind==MotionEvent.ACTION_DOWN){
            drawerConsumed=false;drawerCandidate=canSwipeDrawer();drawerDownMode=drawerSwipeMode;
            drawerDownX=event.getRawX();drawerDownY=event.getRawY();
        }else if(drawerConsumed){
            if(kind==MotionEvent.ACTION_UP||kind==MotionEvent.ACTION_CANCEL)drawerConsumed=false;
            return true;
        }else if(kind==MotionEvent.ACTION_MOVE&&drawerCandidate){
            if(event.getPointerCount()!=1||drawerSwipeMode!=drawerDownMode||!canSwipeDrawer())drawerCandidate=false;
            else{
                final float density=getResources().getDisplayMetrics().density;
                int decision=DrawerSwipe.classify(drawerDownMode,(event.getRawX()-drawerDownX)/density,(event.getRawY()-drawerDownY)/density);
                if(decision==DrawerSwipe.CANCEL)drawerCandidate=false;
                else if(decision!=DrawerSwipe.WAIT){
                    drawerCandidate=false;drawerConsumed=true;
                    MotionEvent cancel=MotionEvent.obtain(event);cancel.setAction(MotionEvent.ACTION_CANCEL);
                    try{super.dispatchTouchEvent(cancel);}finally{cancel.recycle();}
                    web.evaluateJavascript("window.mementoDrawerSwipe?.('" +(decision==DrawerSwipe.OPEN?"open":"close")+ "')",null);
                    return true;
                }
            }
        }else if(kind==MotionEvent.ACTION_POINTER_DOWN||kind==MotionEvent.ACTION_UP||kind==MotionEvent.ACTION_CANCEL){
            drawerCandidate=false;
        }
        return super.dispatchTouchEvent(event);
    }
    protected void onNativeList(String payload) {}
    protected void onNativeListHidden() {}
    protected void onNativeMenu(String payload) {}
    protected void onNativeMenuDismissed() {}
    @Override protected void onStop(){if(appLock!=null)appLock.stop();if(noteVault!=null)noteVault.cancel();super.onStop();}
    private void noteUnlockResult(String request,String status,String secret){
        if(web==null||isDestroyed())return;
        try{JSONObject result=new JSONObject();result.put("request",request);result.put("status",status);if(secret!=null)result.put("secret",secret);
            web.evaluateJavascript("window.mementoNoteUnlockResult?.("+result.toString()+")",null);
        }catch(Exception ignored){}
    }
    void updateAvailable(String version){
        if(web==null||isDestroyed())return;
        web.evaluateJavascript("window.mementoUpdateAvailable?.("+JSONObject.quote(version)+")",null);
    }
    void updateStatus(String message,boolean busy){
        if(web==null||isDestroyed())return;
        web.evaluateJavascript("window.mementoUpdateStatus?.("+JSONObject.quote(message)+","+busy+")",null);
    }
    void setNotebookForeground(boolean active){if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoForeground?.("+active+")",null);}
    void appLockStatus(boolean enabled,String message){if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoAppLockStatus?.("+enabled+","+JSONObject.quote(message)+")",null);}
    boolean notepadFingerprintSelected(){return noteVault!=null&&noteVault.customFingerprintEnabled();}
    void appLockFingerprintDialog(String title,String message,boolean failed){if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoFingerprintDialog?.("+(title==null?"null":JSONObject.quote(title))+","+JSONObject.quote(message)+","+failed+","+(appLock!=null&&appLock.hasPin())+")",null);}
    boolean hasSharedNotePin(){return appLock!=null&&appLock.hasPin();}
    void ensureSharedNotePin(java.util.function.Consumer<Boolean> done){if(appLock==null){done.accept(false);return;}appLock.ensureNotePin(done);}
    boolean showNotePrompt(String message,boolean allowPin,Runnable selected,Runnable fingerprint,Runnable cancel,Runnable verified){
        return activityResumed&&appLock!=null&&appLock.showNotePrompt(message,allowPin,selected,fingerprint,cancel,verified);
    }
    void notePromptStatus(String message,boolean failed){if(appLock!=null)appLock.notePromptStatus(message,failed);}
    void notePromptPin(){if(appLock!=null)appLock.notePromptPin();}
    void closeNotePrompt(){if(appLock!=null)appLock.closeNotePrompt();}
    boolean noteAuthForeground(){return activityResumed&&!isFinishing()&&!isDestroyed()&&appLock!=null&&!appLock.locked();}
    boolean canShowFingerprintDialog(){return web!=null&&!isFinishing()&&!isDestroyed()&&startupRevealed&&(appLock==null||!appLock.locked());}
    void fingerprintDialog(String title,String message){fingerprintDialog(title,message,false);}
    void fingerprintDialog(String title,String message,boolean failed){
        if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoFingerprintDialog?.("+(title==null?"null":JSONObject.quote(title))+","+JSONObject.quote(message)+","+failed+")",null);
    }
    private String backupLocation(){
        try{
            String path=prefs.getString("backup.tree",""),token=prefs.getString("backup.tree.token","");
            Uri uri=path.isEmpty()?null:Uri.parse(path);boolean writable=false;
            if(uri!=null)for(android.content.UriPermission permission:getContentResolver().getPersistedUriPermissions())if(uri.equals(permission.getUri())&&permission.isWritePermission()){writable=true;break;}
            String label="";
            if(writable){String doc=android.provider.DocumentsContract.getTreeDocumentId(uri);if("com.android.externalstorage.documents".equals(uri.getAuthority())){String[] parts=doc.split(":",2);label=("primary".equals(parts[0])?"Internal storage":parts[0])+(parts.length>1&&!parts[1].isEmpty()?"/"+parts[1]:"");}else{label=doc;}}
            JSONObject result=new JSONObject();result.put("id",writable?token:"");result.put("label",label);return result.toString();
        }catch(Exception e){return "{}";}
    }
    private void backupLocationChanged(){
        if(web!=null&&!isDestroyed())web.evaluateJavascript("window.mementoBackupLocationChanged?.("+backupLocation()+")",null);
    }
    private static boolean backupFileName(String name){
        return name!=null&&name.length()<=140&&name.matches("notepad-backup-[a-zA-Z0-9-]+\\.json");
    }
    private class Bridge {
        @JavascriptInterface public String getBackupLocation(){return backupLocation();}
        @JavascriptInterface public void chooseBackupLocation(){
            runOnUiThread(()->{
                try{Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);startActivityForResult(intent,BACKUP_DIRECTORY);}
                catch(Exception e){Toast.makeText(NotesHostActivity.this,"No folder picker available.",Toast.LENGTH_SHORT).show();backupLocationChanged();}
            });
        }
        @JavascriptInterface public void clearBackupLocation(){prefs.edit().remove("backup.tree").remove("backup.tree.token").apply();runOnUiThread(NotesHostActivity.this::backupLocationChanged);}
        @JavascriptInterface public synchronized boolean finishBackupExport(String id,String locationToken){
            Export e=exports.remove(id);if(e==null)return false;Uri dest=null;
            try{
                String path=prefs.getString("backup.tree",""),token=prefs.getString("backup.tree.token","");
                if(path.isEmpty()||!token.equals(locationToken)||!backupFileName(e.name))return false;
                Uri tree=Uri.parse(path),parent=android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,android.provider.DocumentsContract.getTreeDocumentId(tree));
                dest=android.provider.DocumentsContract.createDocument(getContentResolver(),parent,"application/json",e.name);
                if(dest==null)return false;
                try(InputStream in=new FileInputStream(e.file);OutputStream out=getContentResolver().openOutputStream(dest,"w")){
                    if(out==null)throw new IOException();byte[] buffer=new byte[64*1024];int n;while((n=in.read(buffer))!=-1)out.write(buffer,0,n);
                }
                return true;
            }catch(Exception ex){if(dest!=null)try{android.provider.DocumentsContract.deleteDocument(getContentResolver(),dest);}catch(Exception ignored){}return false;}
            finally{e.file.delete();}
        }
        @JavascriptInterface public boolean removeBackupCopy(String name,String locationToken){
            if(!backupFileName(name)||!locationToken.equals(prefs.getString("backup.tree.token","")))return false;
            try{
                Uri tree=Uri.parse(prefs.getString("backup.tree","")),children=android.provider.DocumentsContract.buildChildDocumentsUriUsingTree(tree,android.provider.DocumentsContract.getTreeDocumentId(tree));
                String[] columns={android.provider.DocumentsContract.Document.COLUMN_DOCUMENT_ID,android.provider.DocumentsContract.Document.COLUMN_DISPLAY_NAME};
                try(android.database.Cursor c=getContentResolver().query(children,columns,null,null,null)){
                    if(c==null)return false;
                    while(c.moveToNext())if(name.equals(c.getString(1)))return android.provider.DocumentsContract.deleteDocument(getContentResolver(),android.provider.DocumentsContract.buildDocumentUriUsingTree(tree,c.getString(0)));
                    return true;
                }
            }catch(Exception e){return false;}
        }
        @JavascriptInterface public void cancelFingerprintDialog(){runOnUiThread(()->{if(appLock!=null)appLock.cancelCustom();if(noteVault!=null)noteVault.cancelCustomFingerprint();});}
        @JavascriptInterface public boolean hasNativeNotePrompt(){return true;}
        @JavascriptInterface public boolean canPreviewCustomFingerprint(){return noteVault!=null&&noteVault.canPreviewCustomFingerprint();}
        @JavascriptInterface public boolean customFingerprintEnabled(){return noteVault!=null&&noteVault.customFingerprintEnabled();}
        @JavascriptInterface public boolean biometricPrewarmEnabled(){return noteVault!=null&&noteVault.prewarmEnabled();}
        @JavascriptInterface public void setBiometricPrewarm(boolean enabled){runOnUiThread(()->noteVault.setPrewarmEnabled(enabled));}
        @JavascriptInterface public void setCustomFingerprint(boolean enabled){runOnUiThread(()->noteVault.setCustomFingerprint(enabled));}

        @JavascriptInterface public String peekShare(){
            if(appLock!=null&&appLock.locked())return "";
            synchronized(pendingShares){JSONObject s=pendingShares.peekFirst();return s==null?"":s.toString();}
        }
        @JavascriptInterface public void acknowledgeShare(String id){
            synchronized(pendingShares){JSONObject s=pendingShares.peekFirst();if(s!=null&&s.optString("id").equals(id))pendingShares.removeFirst();}
        }
        @JavascriptInterface public void appLockUseDevicePin(){runOnUiThread(()->{if(appLock!=null)appLock.useDevicePin();});}
        @JavascriptInterface public void setAppLockStyle(String accent,String font){if(accent==null||!accent.matches("#[0-9a-fA-F]{6}")||font==null)return;runOnUiThread(()->{if(appLock!=null)appLock.setStyle(Color.parseColor(accent),font);});}
        @JavascriptInterface public boolean appLockEnabled(){return appLock!=null&&appLock.enabled();}
        @JavascriptInterface public String appLockDelay(){return appLock==null?"immediate":appLock.delay();}
        @JavascriptInterface public void setAppLockDelay(String delay){runOnUiThread(()->{if(appLock!=null)appLock.setDelay(delay);});}
        @JavascriptInterface public boolean appLocked(){return appLock!=null&&appLock.locked();}
        @JavascriptInterface public void setAppLock(boolean enabled){runOnUiThread(()->{if(appLock!=null)appLock.setEnabled(enabled);});}

        @JavascriptInterface public void setSyncTransferActive(boolean active){
            runOnUiThread(()->{if(isDestroyed())return;syncTransfer=active;refreshTransferService();if(!activityResumed&&web!=null){if(active)web.onResume();else web.onPause();}});
        }
        @JavascriptInterface public void checkUpdateAvailability(){runOnUiThread(()->{if(updater!=null)updater.checkAvailability();});}
        @JavascriptInterface public void checkForUpdates(){runOnUiThread(()->{if(updater!=null)updater.check();});}

        @JavascriptInterface public void authenticateFolder(String request,String purpose,String ignoredSalt){
            if(request==null||request.length()>128)return;
            runOnUiThread(()->noteVault.authenticateFolder(purpose,(status,value)->noteUnlockResult(request,status,null)));
        }
        @JavascriptInterface public boolean hasNoteRecovery(String id,String salt){return noteVault!=null&&noteVault.hasRecovery(id,salt);}
        @JavascriptInterface public boolean cacheNoteRecovery(String id,String salt,String token){return noteVault!=null&&noteVault.cacheRecovery(id,salt,token);}
        @JavascriptInterface public String noteRecoveryForSync(String id,String salt){return noteVault==null?"":noteVault.recoveryForSync(id,salt);}
        @JavascriptInterface public boolean hasNoteUnlock(String id,String salt){return noteVault!=null&&noteVault.has(id,salt);}
        @JavascriptInterface public void enrollNoteUnlock(String request,String id,String salt,String secret){
            if(request==null||request.length()>128)return;
            runOnUiThread(()->noteVault.enroll(id,salt,secret,(status,value)->noteUnlockResult(request,status,value)));
        }
        @JavascriptInterface public void unlockNote(String request,String id,String salt){
            if(request==null||request.length()>128)return;
            runOnUiThread(()->noteVault.unlock(id,salt,(status,value)->noteUnlockResult(request,status,value)));
        }
        @JavascriptInterface public void migrateLegacyNoteUnlock(String request,String id,String salt){
            if(request==null||request.length()>128)return;
            runOnUiThread(()->noteVault.migrateLegacy(id,salt,(status,value)->noteUnlockResult(request,status,value)));
        }
        @JavascriptInterface public void forgetNoteUnlock(String id,String salt){runOnUiThread(()->noteVault.forget(id,salt));}

        @JavascriptInterface public void setDrawerSwipeMode(String mode){
            final int next="open".equals(mode)?DrawerSwipe.OPEN:"close".equals(mode)?DrawerSwipe.CLOSE:DrawerSwipe.OFF;
            runOnUiThread(()->{drawerSwipeMode=next;if(next!=drawerDownMode)drawerCandidate=false;});
        }

        @JavascriptInterface public void nativeList(String payload){
            if(!BuildConfig.NATIVE_LIST_PREVIEW||payload==null||payload.length()>2_000_000)return;
            runOnUiThread(()->{if(!isDestroyed())onNativeList(payload);});
        }
        @JavascriptInterface public void hideNativeList(){if(BuildConfig.NATIVE_LIST_PREVIEW)runOnUiThread(()->{if(!isDestroyed())onNativeListHidden();});}

        @JavascriptInterface public void showNativeMenu(String payload){
            if(!BuildConfig.NATIVE_LIST_PREVIEW||payload==null||payload.length()>100_000)return;
            runOnUiThread(()->{if(!isDestroyed())onNativeMenu(payload);});
        }
        @JavascriptInterface public void dismissNativeMenu(){
            if(BuildConfig.NATIVE_LIST_PREVIEW)runOnUiThread(()->{if(!isDestroyed())onNativeMenuDismissed();});
        }
        @JavascriptInterface public void notebookToast(String text){
            if(text==null)return;
            runOnUiThread(()->{if(!isDestroyed())Toast.makeText(NotesHostActivity.this,text,Toast.LENGTH_SHORT).show();});
        }

        @JavascriptInterface public void cacheStartupAppearance(String mode,boolean amoled){
            if(!"light".equals(mode)&&!"dark".equals(mode)&&!"system".equals(mode))return;
            startupPrefs.edit().putString("mode",mode).putBoolean("amoled",amoled).apply();
        }
        @JavascriptInterface public void startupReady(){
            runOnUiThread(()->{
                if(isDestroyed()||web==null||startupRevealed)return;
                // Wait for the compositor, not merely onPageFinished: that
                // callback can occur before the loaded notebook is painted.
                web.postVisualStateCallback(1,new WebView.VisualStateCallback(){
                    @Override public void onComplete(long requestId){
                        if(isDestroyed()||web==null||startupRevealed)return;
                        startupRevealed=true;root.removeCallbacks(startupTimeout);
                        if(startupError!=null){root.removeView(startupError);startupError=null;}
                        web.setAlpha(1f);
                        // Warm only after the first frame has been revealed.
                        root.postDelayed(()->{if(!isDestroyed()&&noteVault!=null)noteVault.prewarm();},3000);
                    }
                });
            });
        }
        @JavascriptInterface public void setAppearance(String background,boolean dark){
            if(background==null||!background.matches("#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?"))return;
            final String hex=background.length()==4?"#"+background.charAt(1)+background.charAt(1)+background.charAt(2)+background.charAt(2)+background.charAt(3)+background.charAt(3):background;
            runOnUiThread(()->{
                if(isDestroyed())return;
                int color=Color.parseColor(hex);final long generation=++appearanceGeneration;
                Runnable apply=()->{
                    if(isDestroyed()||web==null||generation!=appearanceGeneration)return;
                    systemBarBase=color;systemBarDark=dark;
                    web.setBackgroundColor(BuildConfig.NATIVE_LIST_PREVIEW?Color.TRANSPARENT:color);
                    if(appLock!=null)appLock.updateAppearance(color,dark);
                    refreshSystemBars();
                };
                // JS may have changed the theme but WebView has not drawn that
                // update yet. Commit inset color and glyphs with its visual state.
                if(web!=null&&startupRevealed&&activityResumed&&(appLock==null||!appLock.locked()))
                    web.postVisualStateCallback(generation,new WebView.VisualStateCallback(){
                        @Override public void onComplete(long requestId){apply.run();}
                    });
                else apply.run();
            });
        }
        @JavascriptInterface public void setSystemBarScrim(float opacity){
            if(!Float.isFinite(opacity)||opacity<0||opacity>1)return;
            runOnUiThread(()->{
                if(!isDestroyed()&&webBarScrim!=opacity){webBarScrim=opacity;refreshSystemBars();}
            });
        }
        @JavascriptInterface public String configuration(){JSONObject result=new JSONObject();try{result.put("google",true);result.put("systemDark",systemDark());result.put("imeInsets",Build.VERSION.SDK_INT>=30);result.put("nativeListPreview",BuildConfig.NATIVE_LIST_PREVIEW);result.put("dropboxKey",DROPBOX_KEY);result.put("packageName",getPackageName());result.put("version",BuildConfig.VERSION_NAME);result.put("sha1",certificateSha1());if(Build.VERSION.SDK_INT>=31){result.put("lightPalette",palette(false));result.put("darkPalette",palette(true));}}catch(Exception ignored){}return result.toString();}
        @JavascriptInterface public boolean hasStoredAuthorization(String provider){
            if("google".equals(provider))return prefs.getBoolean("google-linked",false);
            return "dropbox".equals(provider)&&prefs.contains("dropbox-encrypted");
        }
        @JavascriptInterface public void authorizeSession(String provider,boolean interactive,String id,String staleToken,String key){runOnUiThread(()->{activeAuthId=id;if("google".equals(provider))googleAuthorize(id,interactive,staleToken);else if("dropbox".equals(provider))dropboxAuthorize(id,interactive,staleToken,key);else authError(id,"Unknown provider.",true);});}
        @JavascriptInterface public boolean storeDropboxAuthorization(String key,String access,String refresh,long lifetime){
            synchronized(NotesHostActivity.this){
                if(key==null||!key.matches("[A-Za-z0-9_-]{5,128}")||access==null||access.isEmpty()||refresh==null||refresh.isEmpty()||lifetime<1||lifetime>86400)return false;
                try{activeAuthId="";saveDropbox(new DbxCredential(access,System.currentTimeMillis()+1000*lifetime,refresh,key));return true;}catch(Exception e){return false;}
            }
        }
        @JavascriptInterface public void disconnect(){synchronized(NotesHostActivity.this){activeAuthId="";prefs.edit().remove("google-linked").remove("dropbox-encrypted").apply();}}
        @JavascriptInterface public void reportBug(){runOnUiThread(()->{
            String subject="Notepad – Bug report",body="Version: "+BuildConfig.VERSION_NAME+"\nPlatform: Android\n\nDescribe the issue:\n";
            Uri mail=Uri.parse("mailto:notepad.support@gmail.com?subject="+Uri.encode(subject)+"&body="+Uri.encode(body));
            try{startActivity(new Intent(Intent.ACTION_SENDTO,mail));}
            catch(Exception e){Toast.makeText(NotesHostActivity.this,"No email app is available. Contact notepad.support@gmail.com.",Toast.LENGTH_LONG).show();}
        });}
        @JavascriptInterface public void openNoteLink(String url){runOnUiThread(()->{try{Uri uri=Uri.parse(url);if("https".equals(uri.getScheme())&&uri.getHost()!=null&&uri.getUserInfo()==null)openBrowser(uri);}catch(Exception ignored){}});}
        @JavascriptInterface public void openExternal(String url){runOnUiThread(()->{try{Uri u=Uri.parse(url);if("https".equals(u.getScheme())&&("www.dropbox.com".equals(u.getHost())||"developers.dropbox.com".equals(u.getHost())||"console.cloud.google.com".equals(u.getHost())))openBrowser(u);}catch(Exception ignored){}});}
        @JavascriptInterface public synchronized String beginExport(String name,String mime){
            try{if(exports.size()>5||pendingExport!=null)return "";String clean=name.replaceAll("[/\\\\\r\n\u0000]","_");if(clean.length()>140)clean=clean.substring(0,140);String id=UUID.randomUUID().toString();File f=File.createTempFile("memento-export-",".tmp",getCacheDir());exports.put(id,new Export(f,clean,mime));return id;}catch(Exception e){return "";}
        }
        @JavascriptInterface public synchronized boolean appendExport(String id,String encoded){
            Export e=exports.get(id);if(e==null||encoded.length()>300000)return false;try{byte[] data=Base64.decode(encoded,Base64.DEFAULT);if(e.bytes+data.length>MAX_EXPORT)throw new IOException();try(FileOutputStream f=new FileOutputStream(e.file,true)){f.write(data);}e.bytes+=data.length;return true;}catch(Exception bad){e.file.delete();exports.remove(id);return false;}
        }
        @JavascriptInterface public synchronized void finishExport(String id){Export e=exports.remove(id);if(e==null)return;runOnUiThread(()->{if(pendingExport!=null){e.file.delete();return;}pendingExport=e;try{Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType(e.mime);i.putExtra(Intent.EXTRA_TITLE,e.name);startActivityForResult(i,SAVE_FILE);}catch(Exception ex){e.file.delete();pendingExport=null;Toast.makeText(NotesHostActivity.this,"No file manager available.",Toast.LENGTH_SHORT).show();}});}
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==BACKUP_DIRECTORY){
            if(result==RESULT_OK&&data!=null&&data.getData()!=null){
                try{
                    Uri tree=data.getData();int flags=data.getFlags()&(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    if((flags&Intent.FLAG_GRANT_WRITE_URI_PERMISSION)==0)throw new SecurityException("Folder is read only");
                    getContentResolver().takePersistableUriPermission(tree,flags);
                    String former=prefs.getString("backup.tree","");
                    if(!former.equals(tree.toString())||prefs.getString("backup.tree.token","").isEmpty())prefs.edit().putString("backup.tree",tree.toString()).putString("backup.tree.token",UUID.randomUUID().toString()).apply();
                }catch(Exception e){Toast.makeText(this,"Could not access the selected folder.",Toast.LENGTH_SHORT).show();}
            }
            backupLocationChanged();return;
        }
        if(request==AppLock.CREDENTIAL_REQUEST){if(appLock!=null)appLock.credentialResult(result);return;}
        if(request==AppUpdater.INSTALL_PERMISSION_REQUEST){if(updater!=null)updater.permissionResult();return;}
        if(request==GOOGLE_REQUEST){String id=googlePendingId;googlePendingId="";if(!id.equals(activeAuthId))return;if(result!=RESULT_OK){authError(id,"Google authorization canceled.",true);return;}try{googleResult(id,Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(data));}catch(Exception e){authError(id,"Google authorization failed. Try again.",false);}}
        if(request==PICK_FILE&&fileCallback!=null){Uri[] uris=null;if(result==RESULT_OK&&data!=null){if(data.getClipData()!=null){int n=data.getClipData().getItemCount();uris=new Uri[n];for(int i=0;i<n;i++)uris[i]=data.getClipData().getItemAt(i).getUri();}else if(data.getData()!=null)uris=new Uri[]{data.getData()};}fileCallback.onReceiveValue(uris);fileCallback=null;}
        if(request==SAVE_FILE){Export export=pendingExport;pendingExport=null;if(export==null)return;if(result!=RESULT_OK||data==null||data.getData()==null){export.file.delete();return;}Uri destination=data.getData();executor.execute(()->{boolean ok=false;try(InputStream in=new FileInputStream(export.file);OutputStream out=getContentResolver().openOutputStream(destination,"w")){if(out==null)throw new IOException();byte[] buffer=new byte[64*1024];int n;while((n=in.read(buffer))!=-1)out.write(buffer,0,n);ok=true;}catch(Exception e){}finally{export.file.delete();}boolean success=ok;runOnUiThread(()->Toast.makeText(this,success?"File saved":"Could not save file",Toast.LENGTH_SHORT).show());});}
    }
    @Override public void onBackPressed(){if(appLock!=null&&appLock.locked()){moveTaskToBack(true);return;}if(web!=null)web.evaluateJavascript("window.mementoBack&&window.mementoBack()",result->{if(!"true".equals(result)){if(updateTransfer||syncTransfer)moveTaskToBack(true);else super.onBackPressed();}});else super.onBackPressed();}
    @Override public void onDestroy(){if(root!=null)root.removeCallbacks(startupTimeout);if(appLock!=null)appLock.destroy();if(updater!=null)updater.cancelDownload();syncTransfer=false;updateTransfer=false;refreshTransferService();if(noteVault!=null)noteVault.cancel();if(fileCallback!=null)fileCallback.onReceiveValue(null);for(Export e:exports.values())e.file.delete();exports.clear();executor.shutdownNow();if(web!=null){web.removeJavascriptInterface("MementoNative");web.destroy();web=null;}super.onDestroy();}
}

