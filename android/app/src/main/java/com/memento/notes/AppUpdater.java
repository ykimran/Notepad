package com.memento.notes;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/** Foreground launch metadata check and user-initiated signed APK update. */
final class AppUpdater {
    static final int INSTALL_PERMISSION_REQUEST=307;
    private static final String MANIFEST="https://github.com/ykimran/Notepad/releases/latest/download/updates.json";
    private static final int MAX_MANIFEST=64_000;
    private static final String DOWNLOAD="https://github.com/ykimran/Notepad/releases/download/";
    private static final long MAX_APK=100L*1024*1024;
    private static final int MAX_ATTEMPTS=3;
    private static final Object TRANSFER_LOCK=new Object();
    private static final class PermanentDownloadError extends IOException{PermanentDownloadError(String message){super(message);}}
    private final NotesHostActivity activity;
    private volatile Thread worker;
    private volatile HttpsURLConnection connection;
    private volatile boolean cancelled;
    private File verified;
    private boolean awaitingPermission,checkingOnly,manualRequested,installAfterPermission;
    private volatile String lastStatus="";
    private volatile boolean lastBusy,launchInstaller;
    private final android.content.SharedPreferences pending;
    private static final String PENDING="download-pending";
    AppUpdater(NotesHostActivity activity){this.activity=activity;pending=activity.getSharedPreferences("notepad.updater",0);}
    private void status(String message,boolean busy){
        lastStatus=message;lastBusy=busy;
        activity.runOnUiThread(()->activity.updateStatus(message,busy));
    }
    void checkAvailability(){
        if(worker!=null||awaitingPermission)return;
        if(pending.getBoolean(PENDING,false)){check(false);return;}
        cancelled=false;checkingOnly=true;
        worker=new Thread(()->{
            String version=null;
            try{Release release=latest();active();if(release!=null)version=release.version;}catch(Exception ignored){}
            finally{
                connection=null;
                final String found=version;
                activity.runOnUiThread(()->{
                    worker=null;checkingOnly=false;
                    if(activity.isFinishing()||activity.isDestroyed())return;
                    if(manualRequested){manualRequested=false;check();}
                    else if(found!=null&&!cancelled)activity.updateAvailable(found);
                });
            }
        },"notepad-update-availability");worker.start();
    }
    void onForeground(){
        if(!lastStatus.isEmpty())activity.updateStatus(lastStatus,lastBusy);
        if(installAfterPermission){installAfterPermission=false;if(activity.canInstallUpdate()&&verified!=null&&verified.isFile())requestInstall(verified);return;}
        if(!lastBusy&&worker==null&&!awaitingPermission&&activity.canInstallUpdate()&&pending.getBoolean(PENDING,false)&&!lastStatus.isEmpty())check(false);
    }
    void check(){check(true);}
    private void check(boolean installWhenReady){
        if(awaitingPermission)return;
        if(worker!=null){if(checkingOnly)manualRequested=true;return;}
        cancelled=false;launchInstaller=installWhenReady;
        pending.edit().putBoolean(PENDING,true).apply();
        activity.updateTransferActive(true);
        worker=new Thread(()->{synchronized(TRANSFER_LOCK){run();}},"notepad-manual-update");
        status("Checking for updates…",true);worker.start();
    }
    void cancelDownload(){
        if(manualRequested)status("Update check paused. Tap to retry.",false);manualRequested=false;Thread t=worker;if(t==null)return;
        cancelled=true;HttpsURLConnection c=connection;if(c!=null)c.disconnect();t.interrupt();
    }
    private void active() throws IOException{
        if(cancelled||Thread.currentThread().isInterrupted())throw new IOException("Update canceled");
    }
    private HttpsURLConnection get(URL url,boolean manifest) throws Exception{
        for(int redirects=0;redirects<6;redirects++){
            active();String host=url.getHost().toLowerCase(Locale.ROOT);
            if(!"https".equals(url.getProtocol())||url.getUserInfo()!=null||url.getPort()!=-1&&url.getPort()!=443||
                !("github.com".equals(host)&&url.getPath().startsWith("/ykimran/Notepad/releases/")||
                 "release-assets.githubusercontent.com".equals(host)||"objects.githubusercontent.com".equals(host)||
                 "github-releases.githubusercontent.com".equals(host)))
                throw new PermanentDownloadError("Unexpected download host");
            HttpsURLConnection c=(HttpsURLConnection)url.openConnection();connection=c;
            c.setInstanceFollowRedirects(false);c.setConnectTimeout(12000);c.setReadTimeout(20000);
            c.setRequestProperty("User-Agent","Notepad-Android/"+BuildConfig.VERSION_NAME);
            c.setUseCaches(false);c.setRequestProperty("Cache-Control","no-cache");
            if(manifest)c.setRequestProperty("Accept","application/json, application/octet-stream");
            int code=c.getResponseCode();
            if(code>=300&&code<400){
                String location=c.getHeaderField("Location");c.disconnect();
                if(location==null)throw new PermanentDownloadError("Invalid redirect");url=new URL(url,location);continue;
            }
            if(code!=200){
                c.disconnect();String message=(manifest?"Update manifest unavailable (":"Update download failed (")+code+")";
                if(code==403||code==408||code==429||code>=500)throw new IOException(message);
                throw new PermanentDownloadError(message);
            }
            return c;
        }
        throw new PermanentDownloadError("Too many redirects");
    }
    private static final class Release{
        final String version,url,digest;final long bytes,versionCode;
        Release(String version,String url,String digest,long bytes,long versionCode){this.version=version;this.url=url;this.digest=digest;this.bytes=bytes;this.versionCode=versionCode;}
    }
    static int compareVersion(String a,String b){
        String[] x=a.split("\\."),y=b.split("\\.");
        for(int i=0;i<Math.max(x.length,y.length);i++){
            int n=i<x.length?Integer.parseInt(x[i]):0,m=i<y.length?Integer.parseInt(y[i]):0;
            if(n!=m)return Integer.compare(n,m);
        }
        return 0;
    }
    // Only transient transfer/integrity errors are retried; cancellation,
    // invalid redirect/metadata and APK identity/signature checks are terminal.
    private interface Attempt<T>{T run()throws Exception;}
    private <T>T retry(Attempt<T> attempt,String label)throws Exception{
        for(int number=1;;number++){
            active();
            try{return attempt.run();}
            catch(IOException e){
                HttpsURLConnection c=connection;if(c!=null)c.disconnect();connection=null;
                active();
                if(number>=MAX_ATTEMPTS||e instanceof PermanentDownloadError||e instanceof javax.net.ssl.SSLException)throw e;
                status(label+" (attempt "+(number+1)+"/"+MAX_ATTEMPTS+")",true);
                Thread.sleep(number*1000L);
            }
        }
    }
    private Release latest() throws Exception{
        HttpsURLConnection c=get(new URL(MANIFEST),true);
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(InputStream in=c.getInputStream()){
            byte[] buffer=new byte[8192];int n;
            while((n=in.read(buffer))!=-1){active();if(out.size()+n>MAX_MANIFEST)throw new PermanentDownloadError("Update manifest too large");out.write(buffer,0,n);}
        }finally{c.disconnect();connection=null;}
        return selectManifest(new JSONObject(out.toString("UTF-8")),BuildConfig.VERSION_NAME,BuildConfig.VERSION_CODE);
    }
    static Release selectManifest(JSONObject manifest,String installed,long installedCode) throws Exception{
        String tag=manifest.optString("tag_name","");
        long code=manifest.optLong("version_code",-1);
        if(manifest.optInt("schema",-1)!=1||!tag.matches("v[0-9]{1,5}\\.[0-9]{1,5}\\.[0-9]{1,5}")||code<=0||code>Integer.MAX_VALUE)
            throw new PermanentDownloadError("Invalid update manifest");
        String v=tag.substring(1),name="Notepad-"+tag+".apk",url=DOWNLOAD+tag+"/"+name;
        JSONArray assets=manifest.getJSONArray("assets");Release selected=null;
        if(assets.length()!=3)throw new PermanentDownloadError("Invalid update asset list");
        for(int i=0;i<assets.length();i++){
            JSONObject a=assets.getJSONObject(i);
            if(!name.equals(a.optString("name")))continue;
            long size=a.optLong("size",-1);String digest=a.optString("digest","");
            if(selected!=null||!url.equals(a.optString("browser_download_url"))||size<=0||size>MAX_APK||
                !digest.matches("sha256:[a-fA-F0-9]{64}"))throw new PermanentDownloadError("Invalid APK update metadata");
            selected=new Release(v,url,digest.toLowerCase(Locale.ROOT),size,code);
        }
        if(selected==null)throw new PermanentDownloadError("APK missing from update manifest");
        if(compareVersion(v,installed)<=0)return null;
        if(code<=installedCode)throw new PermanentDownloadError("Update version code is not newer");
        return selected;
    }
    private void run(){
        File part=null;
        try{
            active();
            if(verified==null)verified=new File(new File(activity.getCacheDir(),"updates"),"Notepad-update.apk");
            if(verified.isFile()){
                try{verify(verified,null);finishDownload(verified);return;}catch(Exception e){verified.delete();verified=null;}
            }
            Release update=retry(this::latest,"Retrying update check…");active();
            if(update==null){pending.edit().remove(PENDING).apply();status("You're up to date (v"+BuildConfig.VERSION_NAME+").",false);return;}
            status("Downloading v"+update.version+"…",true);
            File dir=new File(activity.getCacheDir(),"updates");if(!dir.exists()&&!dir.mkdirs())throw new IOException("Could not create update folder");
            // Retain only one staged package, and never use a user-controlled path.
            part=new File(dir,"update-part.apk");if(part.exists())part.delete();
            final File partial=part;
            retry(()->{downloadOnce(update,partial);return null;},"Retrying download…");
            status("Verifying APK…",true);try{verify(part,update);}catch(Exception invalid){pending.edit().remove(PENDING).apply();throw invalid;}active();
            File apk=new File(dir,"Notepad-update.apk");if(apk.exists()&&!apk.delete())throw new IOException("Could not replace old update");
            if(!part.renameTo(apk))throw new IOException("Could not prepare update");part=null;verified=apk;finishDownload(apk);
        }catch(Exception e){
            if(e instanceof PermanentDownloadError||e instanceof javax.net.ssl.SSLException)pending.edit().remove(PENDING).apply();
            status(cancelled?"Update paused. Tap to retry.":"Update failed: "+(e.getMessage()==null?"Try again.":e.getMessage())+" Tap to retry.",false);
        }finally{
            if(part!=null)part.delete();connection=null;
            activity.runOnUiThread(()->{worker=null;activity.updateTransferActive(false);});
        }
    }
    private void downloadOnce(Release update,File part)throws Exception{
        // Reopen the original official asset URL; never reuse an expiring
        // redirect or append data from a previous failed download.
        if(part.exists()&&!part.delete())throw new PermanentDownloadError("Could not remove incomplete update");
        status("Downloading v"+update.version+" · 0%",true);
            MessageDigest sha=MessageDigest.getInstance("SHA-256");long bytes=0;
            HttpsURLConnection c=get(new URL(update.url),false);
            try(InputStream in=c.getInputStream();OutputStream out=new FileOutputStream(part)){
                byte[] buffer=new byte[65536];int n,last=-1;
                while((n=in.read(buffer))!=-1){
                    active();bytes+=n;if(bytes>MAX_APK||bytes>update.bytes)throw new PermanentDownloadError("Unexpected APK size");
                    sha.update(buffer,0,n);out.write(buffer,0,n);
                    int progress=(int)(bytes*100/update.bytes);if(progress/10!=last){last=progress/10;status("Downloading v"+update.version+" · "+progress+"%",true);}
                }
            }finally{c.disconnect();connection=null;}
            active();if(bytes!=update.bytes)throw new IOException("Incomplete APK download");
            if(!update.digest.equalsIgnoreCase("sha256:"+hex(sha.digest())))throw new IOException("APK checksum mismatch");
    }
    private void finishDownload(File apk){
        activity.runOnUiThread(()->{
            pending.edit().remove(PENDING).apply();
            if(cancelled||!launchInstaller||!activity.canInstallUpdate()){status("Update ready. Tap to install.",false);return;}
            status("Update ready to install.",false);requestInstall(apk);
        });
    }
    private void verify(File apk,Release expected) throws Exception{
        PackageManager pm=activity.getPackageManager();
        // Android 9's archive parser collects certificates only when GET_SIGNATURES is
        // present, even when GET_SIGNING_CERTIFICATES was requested. Request both
        // so the platform actually verifies the archive and returns signer data.
        int flag=PackageManager.GET_SIGNATURES;
        if(Build.VERSION.SDK_INT>=28)flag|=PackageManager.GET_SIGNING_CERTIFICATES;
        PackageInfo installed=pm.getPackageInfo(activity.getPackageName(),flag),candidate=pm.getPackageArchiveInfo(apk.getAbsolutePath(),flag);
        if(candidate==null||!activity.getPackageName().equals(candidate.packageName))throw new IOException("APK is not Notepad");
        long old=Build.VERSION.SDK_INT>=28?installed.getLongVersionCode():installed.versionCode;
        long newer=Build.VERSION.SDK_INT>=28?candidate.getLongVersionCode():candidate.versionCode;
        if(newer<=old)throw new IOException("APK is not a newer version");
        if(expected!=null&&(newer!=expected.versionCode||!expected.version.equals(candidate.versionName)))throw new IOException("APK version differs from update manifest");
        Set<String> installedSigners=signers(installed),candidateSigners=signers(candidate);
        if(installedSigners.isEmpty()||candidateSigners.isEmpty())throw new IOException("Could not verify APK signature. Download from Notepad GitHub Releases and install over the existing app.");
        if(!installedSigners.equals(candidateSigners))throw new IOException("APK signature does not match this app");
    }
    private static Set<String> signers(PackageInfo info)throws Exception{
        Signature[] signatures=null;
        if(Build.VERSION.SDK_INT>=28&&info.signingInfo!=null)signatures=info.signingInfo.getApkContentsSigners();
        // Some older framework/OEM builds return only the legacy field even
        // after certificate collection. Never accept missing certificates.
        if(signatures==null||signatures.length==0)signatures=info.signatures;
        Set<String> out=new HashSet<>();if(signatures!=null)for(Signature s:signatures)out.add(hex(MessageDigest.getInstance("SHA-256").digest(s.toByteArray())));
        return out;
    }
    private static String hex(byte[] bytes){StringBuilder out=new StringBuilder();for(byte b:bytes)out.append(String.format(Locale.ROOT,"%02x",b&255));return out.toString();}
    private void requestInstall(File apk){
        try{
            if(!activity.getPackageManager().canRequestPackageInstalls()){
                awaitingPermission=true;status("Allow Notepad to install updates, then return.",false);
                activity.startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+activity.getPackageName())),INSTALL_PERMISSION_REQUEST);
                return;
            }
            Uri uri=FileProvider.getUriForFile(activity,activity.getPackageName()+".updates",apk);
            Intent install=new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            activity.startActivity(install);
        }catch(Exception e){awaitingPermission=false;status("Could not open Android installer. Tap to retry.",false);}
    }
    void permissionResult(){
        if(!awaitingPermission)return;awaitingPermission=false;
        if(activity.getPackageManager().canRequestPackageInstalls()&&verified!=null&&verified.isFile()){
            if(activity.canInstallUpdate())requestInstall(verified);
            else{installAfterPermission=true;status("Update ready. Tap to install.",false);}
        }else status("Installation permission not granted. Tap to retry.",false);
    }
}


