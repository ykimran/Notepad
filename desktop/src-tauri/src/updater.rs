// Only official Notepad GitHub release assets can be downloaded or launched.
// The release asset digest verifies integrity; Windows releases are not Authenticode signed.
use reqwest::{blocking::Client, redirect::Policy};
use serde::{Deserialize, Serialize};
use sha2::{Digest,Sha256};
use std::{fs::{self,File},io::{Read,Write},path::{Path,PathBuf},process::Command,sync::Mutex,time::Duration};
use tempfile::{Builder,TempDir};

const MANIFEST:&str="https://github.com/ykimran/Notepad/releases/latest/download/updates.json";
const MAX_MANIFEST:u64=64_000;
const DOWNLOAD:&str="https://github.com/ykimran/Notepad/releases/download/";
const MAX_EXE:u64=128*1024*1024;
const MAX_ATTEMPTS:u32=3;
#[derive(Deserialize)]
struct Manifest { schema:u32, tag_name:String, version_code:u32, assets:Vec<Asset> }
#[derive(Clone,Deserialize)]
struct Asset { name:String, size:u64, digest:String, browser_download_url:String }
#[derive(Clone,Serialize)]
#[serde(rename_all="camelCase")]
pub struct Update { pub version:String, pub size:u64, #[serde(skip)] url:String, #[serde(skip)] digest:String }
#[derive(Clone,Serialize)]
pub struct Progress { pub received:u64, pub total:u64 }
struct Prepared { dir:TempDir, path:PathBuf, update:Update }

pub struct Updater { pending:Mutex<Option<Update>>, ready:Mutex<Option<Prepared>> }
fn version(tag:&str)->Option<([u32;3],&str)> {
    let raw=tag.strip_prefix("desktop-v").or_else(||tag.strip_prefix('v')).unwrap_or(tag);
    let parts:Vec<_>=raw.split('.').collect();
    if !(2..=3).contains(&parts.len()) || parts.iter().any(|p|p.is_empty()||p.len()>5||!p.bytes().all(|b|b.is_ascii_digit())) {return None}
    let mut v=[0;3];
    for (i,p) in parts.iter().enumerate(){v[i]=p.parse().ok()?;}
    Some((v,raw))
}
fn sha256_valid(digest:&str)->bool {
    digest.len()==71 && digest.starts_with("sha256:") && digest[7..].bytes().all(|b|b.is_ascii_hexdigit())
}
fn select_manifest(manifest:Manifest,installed:&str,portable:bool)->Result<Option<Update>,String> {
    let (current,_)=version(installed).ok_or("Invalid installed version.")?;
    let (number,raw)=version(&manifest.tag_name).ok_or("Invalid update version.")?;
    if manifest.schema!=1 || manifest.version_code==0 || manifest.version_code>i32::MAX as u32 ||
        manifest.tag_name!=format!("v{raw}") || raw.split('.').count()!=3 || manifest.assets.len()!=3 {
        return Err("Invalid update manifest.".into());
    }
    let suffix=if portable{"portable"}else{"setup"};
    let name=format!("Notepad-{raw}-windows-x64-{suffix}.exe");
    let url=format!("{DOWNLOAD}{}/{name}",manifest.tag_name);
    let mut candidates=manifest.assets.iter().filter(|a|a.name==name);
    let asset=candidates.next().ok_or("Windows update missing from manifest.")?;
    if candidates.next().is_some()||asset.browser_download_url!=url||asset.size==0||asset.size>MAX_EXE||!sha256_valid(&asset.digest){
        return Err("Invalid Windows update metadata.".into());
    }
    if number<=current{return Ok(None)}
    Ok(Some(Update{version:raw.to_owned(),size:asset.size,url,digest:asset.digest.to_ascii_lowercase()}))
}
fn trusted_url(url:&url::Url)->bool {
    url.scheme()=="https"&&url.port().is_none_or(|p|p==443)&&url.username().is_empty()&&url.password().is_none()&&
        (url.host_str()==Some("github.com")&&url.path().starts_with("/ykimran/Notepad/releases/")||
         matches!(url.host_str(),Some("release-assets.githubusercontent.com"|"objects.githubusercontent.com"|"github-releases.githubusercontent.com")))
}
fn client()->Result<Client,String>{
    Client::builder().user_agent(format!("Notepad-Windows/{}",env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15)).timeout(Duration::from_secs(180))
        .redirect(Policy::custom(|attempt|if attempt.previous().len()<6&&trusted_url(attempt.url()){attempt.follow()}else{attempt.error("Unexpected update redirect")}))
        .build().map_err(|_|"Could not initialize the updater.".into())
}
fn verify(path:&Path,update:&Update)->Result<(),String>{
    let mut file=File::open(path).map_err(|_|"Update file is missing.")?;
    let mut digest=Sha256::new();let mut buffer=[0u8;65536];let mut count=0u64;
    loop{
        let n=file.read(&mut buffer).map_err(|_|"Could not read the update file.")?;
        if n==0{break} count+=n as u64;
        if count>update.size{return Err("Unexpected update size.".into())}
        digest.update(&buffer[..n]);
    }
    if count!=update.size || format!("sha256:{:x}",digest.finalize())!=update.digest{return Err("Update checksum mismatch. Download again.".into())}
    Ok(())
}
fn download_once(path:&Path,update:&Update,progress:&impl Fn(Progress))->Result<(),(String,bool)>{
    let mut response=client().map_err(|e|(e,false))?.get(&update.url)
        .header("Cache-Control","no-cache").send()
        .map_err(|e|("Could not download update.".to_string(),!e.is_redirect()&&!e.is_builder()))?;
    if !response.status().is_success(){
        let code=response.status().as_u16();
        return Err((format!("Update download failed ({code})."),matches!(code,403|408|429|500..=599)))
    }
    let mut file=File::create(path).map_err(|_|("Could not save the update.".to_string(),false))?;
    let mut buffer=[0u8;65536];let mut received=0u64;let mut last=0;
    progress(Progress{received,total:update.size});
    loop{
        let n=response.read(&mut buffer).map_err(|_|("Update download interrupted.".to_string(),true))?;
        if n==0{break}received+=n as u64;
        if received>update.size{return Err(("Unexpected update size.".to_string(),false))}
        file.write_all(&buffer[..n]).map_err(|_|("Could not save the update.".to_string(),false))?;
        let percent=received*100/update.size;
        if percent>last{last=percent;progress(Progress{received,total:update.size});}
    }
    file.sync_all().map_err(|_|("Could not save the update.".to_string(),false))?;drop(file);
    verify(path,update).map_err(|message|{let retryable=message.starts_with("Update checksum mismatch");(message,retryable)})?;
    Ok(())
}
impl Updater {
    pub fn new()->Self{Self{pending:Mutex::new(None),ready:Mutex::new(None)}}
    pub fn check(&self,portable:bool)->Result<Option<Update>,String>{
        let response=client()?.get(MANIFEST).header("Accept","application/json, application/octet-stream").header("Cache-Control","no-cache").send()
            .map_err(|_|"Could not reach the update manifest. Try again.")?;
        if !response.status().is_success(){return Err(format!("Update manifest unavailable ({}). Try again.",response.status().as_u16()))}
        let mut data=Vec::new();
        response.take(MAX_MANIFEST+1).read_to_end(&mut data).map_err(|_|"Could not read the update manifest.")?;
        if data.len() as u64>MAX_MANIFEST{return Err("Update manifest is too large.".into())}
        let manifest:Manifest=serde_json::from_slice(&data).map_err(|_|"Invalid update manifest.")?;
        let next=select_manifest(manifest,env!("CARGO_PKG_VERSION"),portable)?;
        *self.pending.lock().map_err(|_|"Updater unavailable.")?=next.clone();
        *self.ready.lock().map_err(|_|"Updater unavailable.")?=None;
        Ok(next)
    }
    pub fn download(&self,version:&str,progress:impl Fn(Progress))->Result<(),String>{
        let update=self.pending.lock().map_err(|_|"Updater unavailable.")?.as_ref().filter(|u|u.version==version).cloned().ok_or("Check for updates again.")?;
        let dir=Builder::new().prefix("notepad-update-").tempdir().map_err(|_|"Could not create update folder.")?;
        let path=dir.path().join("Notepad-update.exe");
        // Bounded retries always start at byte zero and follow a fresh
        // official asset redirect. An unsafe URL or disk error is terminal.
        for attempt in 1..=MAX_ATTEMPTS {
            match download_once(&path,&update,&progress) {
                Ok(())=>break,
                Err((message,retryable))=>{
                    let _=fs::remove_file(&path);
                    if !retryable||attempt==MAX_ATTEMPTS{return Err(message)}
                    std::thread::sleep(Duration::from_secs(attempt.into()));
                }
            }
        }
        *self.ready.lock().map_err(|_|"Updater unavailable.")?=Some(Prepared{dir,path,update});
        Ok(())
    }
    pub fn install(&self,portable:bool)->Result<(),String>{
        let mut ready=self.ready.lock().map_err(|_|"Updater unavailable.")?;
        let prepared=ready.as_ref().ok_or("Download the update first.")?;
        verify(&prepared.path,&prepared.update)?;
        let mut command=Command::new(&prepared.path);
        if portable {
            let target=std::env::current_exe().map_err(|_|"Could not locate the portable executable.")?;
            command.arg("--notepad-finish-portable-update").arg(target)
                .arg(std::process::id().to_string()).arg(&prepared.update.digest).arg(prepared.update.size.to_string());
        } else {
            // Tauri NSIS's passive upgrade mode preserves data and restarts the installed app.
            command.args(["/P","/UPDATE","/R"]);
        }
        command.spawn().map_err(|_|"Could not start the update. Windows may have blocked it.")?;
        // The installer/helper is now a separate process; do not remove its executable.
        if let Some(p)=ready.take(){let _=p.dir.keep();}
        Ok(())
    }
}

#[cfg(windows)]
mod windows {
    use super::*;
    use std::{ffi::c_void,os::windows::ffi::OsStrExt};
    #[link(name="kernel32")]
    extern "system" {
        fn OpenProcess(access:u32,inherit:i32,pid:u32)->*mut c_void;
        fn WaitForSingleObject(handle:*mut c_void,ms:u32)->u32;
        fn CloseHandle(handle:*mut c_void)->i32;
        fn GetLastError()->u32;
    }
    #[link(name="user32")]
    extern "system" {fn MessageBoxW(window:*mut c_void,text:*const u16,caption:*const u16,kind:u32)->i32;}
    fn wait_for_parent(pid:u32)->Result<(),String>{
        if pid==0||pid==std::process::id(){return Err("Invalid update process.".into())}
        unsafe{
            let handle=OpenProcess(0x00100000,0,pid); // SYNCHRONIZE: wait only, never terminate another process.
            if handle.is_null(){return if GetLastError()==87{Ok(())}else{Err("Could not wait for Notepad to close.".into())}}
            let result=WaitForSingleObject(handle,30_000);CloseHandle(handle);
            if result==0{Ok(())}else{Err("Notepad did not close. The existing executable has not been changed.".into())}
        }
    }
    fn replace_portable(target:&Path,pid:u32,digest:String,size:u64)->Result<(),String>{
        let source=std::env::current_exe().map_err(|_|"Could not locate downloaded update.")?;
        let target=target.canonicalize().map_err(|_|"Could not locate original Notepad executable.")?;
        let parent=target.parent().ok_or("Invalid portable folder.")?;
        if target==source||!target.extension().is_some_and(|v|v.to_string_lossy().eq_ignore_ascii_case("exe"))
            ||!parent.join("Notepad-data").join("notes.sqlite3").is_file()||!sha256_valid(&digest)||size==0||size>MAX_EXE{
            return Err("Invalid portable update destination.".into())
        }
        let update=Update{version:env!("CARGO_PKG_VERSION").into(),size,url:String::new(),digest};
        verify(&source,&update)?;
        wait_for_parent(pid)?;
        // Stage and back up on the same filesystem, never touch Notepad-data.
        let stage=Builder::new().prefix(".notepad-update-").tempdir_in(parent).map_err(|_|"Could not write to the portable folder.")?;
        let replacement=stage.path().join("replacement.exe");let backup=stage.path().join("previous.exe");
        fs::copy(&source,&replacement).map_err(|_|"Could not prepare the replacement executable.")?;
        verify(&replacement,&update)?;
        fs::rename(&target,&backup).map_err(|_|"Could not replace Notepad. Close other windows and try again.")?;
        if fs::rename(&replacement,&target).is_err(){
            if fs::rename(&backup,&target).is_err(){let saved=stage.keep();return Err(format!("Could not restore the executable. Your old Notepad is at {}.",saved.join("previous.exe").display()))}
            return Err("Could not replace Notepad. The old executable was restored.".into())
        }
        if Command::new(&target).arg("--portable").current_dir(parent).spawn().is_err(){
            // Do not discard the original if starting the new version fails.
            let restored=fs::rename(&target,&replacement).and_then(|_|fs::rename(&backup,&target)).is_ok();
            if !restored{let saved=stage.keep();return Err(format!("Could not restart. Your old Notepad is at {}.",saved.join("previous.exe").display()))}
            return Err("Could not restart the update. The old executable was restored.".into())
        }
        Ok(()) // tempdir removes the previous executable only after successful launch.
    }
    pub fn maybe_run()->bool{
        let args:Vec<_>=std::env::args_os().collect();
        if args.get(1).and_then(|a|a.to_str())!=Some("--notepad-finish-portable-update"){return false}
        let result=(||{
            if args.len()!=6{return Err("Invalid update request.".into())}
            let pid=args[3].to_str().and_then(|v|v.parse().ok()).ok_or("Invalid update process.")?;
            let digest=args[4].to_str().ok_or("Invalid update digest.")?.to_string();
            let size=args[5].to_str().and_then(|v|v.parse().ok()).ok_or("Invalid update size.")?;
            replace_portable(Path::new(&args[2]),pid,digest,size)
        })();
        if let Err(message)=result{
            let text:Vec<u16>=std::ffi::OsStr::new(&message).encode_wide().chain(Some(0)).collect();
            let title:Vec<u16>="Notepad update".encode_utf16().chain(Some(0)).collect();
            unsafe{MessageBoxW(std::ptr::null_mut(),text.as_ptr(),title.as_ptr(),0x10);}
        }
        true
    }
}
#[cfg(windows)]
pub use windows::maybe_run as maybe_run_helper;
#[cfg(not(windows))]
pub fn maybe_run_helper()->bool{false}

#[cfg(test)]
mod tests {
    use super::*;
    fn manifest(tag:&str)->Manifest {
        let (_,v)=version(tag).unwrap();
        let names=[format!("Notepad-{tag}.apk"),format!("Notepad-{v}-windows-x64-setup.exe"),format!("Notepad-{v}-windows-x64-portable.exe")];
        Manifest{schema:1,tag_name:tag.into(),version_code:26,assets:names.into_iter().map(|name|
            Asset{size:100,digest:format!("sha256:{}","a".repeat(64)),browser_download_url:format!("{DOWNLOAD}{tag}/{name}"),name}).collect()}
    }
    #[test]fn selects_exact_platform_and_only_newer_release(){
        let update=select_manifest(manifest("v0.21.1"),"0.21.0",true).unwrap().unwrap();
        assert_eq!(update.version,"0.21.1");assert!(update.url.ends_with("-portable.exe"));
        let update=select_manifest(manifest("v0.21.1"),"0.21.0",false).unwrap().unwrap();
        assert!(update.url.ends_with("-setup.exe"));
        assert!(select_manifest(manifest("v0.21.0"),"0.21.0",true).unwrap().is_none());
        assert!(select_manifest(manifest("v0.21.1"),"0.22.0",false).unwrap().is_none());
    }
    #[test]fn rejects_untrusted_url_missing_digest_and_invalid_schema(){
        let mut r=manifest("v0.21.1");r.assets[1].browser_download_url="https://example.com/update.exe".into();
        assert!(select_manifest(r,"0.21.0",false).is_err());
        let mut r=manifest("v0.21.1");r.assets[1].digest="".into();
        assert!(select_manifest(r,"0.21.0",false).is_err());
        let mut r=manifest("v0.21.1");r.schema=2;
        assert!(select_manifest(r,"0.21.0",false).is_err());
        let mut r=manifest("v0.21.1");r.assets[1].size=0;
        assert!(select_manifest(r,"0.21.0",false).is_err());
        assert!(!trusted_url(&url::Url::parse("https://github.com.example.com/file").unwrap()));
        assert!(!trusted_url(&url::Url::parse("https://github.com/other/repo/releases/download/v1.0.0/update.exe").unwrap()));
        assert!(trusted_url(&url::Url::parse(MANIFEST).unwrap()));
        assert!(trusted_url(&url::Url::parse("https://release-assets.githubusercontent.com/file").unwrap()));
        assert!(!trusted_url(&url::Url::parse("http://github.com/ykimran/Notepad/releases/latest/download/updates.json").unwrap()));
    }
    #[test]fn checksum_and_length(){
        let dir=tempfile::tempdir().unwrap();let path=dir.path().join("update.exe");fs::write(&path,b"notepad").unwrap();
        let update=Update{version:"0.21.0".into(),size:7,url:String::new(),digest:format!("sha256:{:x}",Sha256::digest(b"notepad"))};
        assert!(verify(&path,&update).is_ok());fs::write(&path,b"tampered").unwrap();assert!(verify(&path,&update).is_err());
    }
}
