#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod oauth;
mod storage;
mod updater;
mod folder_auth;
mod note_vault;
#[cfg(windows)]
mod context_menu;
use base64::{Engine, engine::general_purpose::STANDARD};
use oauth::{Auth, Token};
use serde::Serialize;
use std::{path::{Path,PathBuf}, sync::{Arc,atomic::{AtomicBool,Ordering}}};
use storage::Storage;
use tauri::{Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;

struct Desktop {
    storage: Arc<Storage>,
    backup_location_file: PathBuf,
    auth: Arc<Auth>,
    portable: bool,
    closing: AtomicBool,
    updater: Arc<updater::Updater>,
    note_vault: Arc<note_vault::Vault>,
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct Info {
    version: &'static str,
    portable: bool,
    google_client_id: Option<&'static str>,
}
#[tauri::command]
fn desktop_info(state: State<'_, Desktop>) -> Info {
    Info {version:env!("CARGO_PKG_VERSION"),portable:state.portable,google_client_id:oauth::bundled_google_client_id()}
}
#[tauri::command]
async fn desktop_read(state: State<'_, Desktop>) -> Result<Option<String>,String> {
    let store=state.storage.clone();
    tauri::async_runtime::spawn_blocking(move || store.read()).await.map_err(|_| "Read failed".to_string())?
}
#[tauri::command]
async fn desktop_write(state: State<'_, Desktop>, notebook: String) -> Result<(),String> {
    let store=state.storage.clone();
    tauri::async_runtime::spawn_blocking(move || store.write(notebook)).await.map_err(|_| "Save failed".to_string())?
}
#[tauri::command]
async fn desktop_save_file(app: tauri::AppHandle, name: String, data: String) -> Result<bool,String> {
    let clean=Path::new(&name).file_name().and_then(|n|n.to_str()).filter(|n|!n.is_empty()&&n.len()<=240).ok_or("Invalid file name")?.to_owned();
    if data.len()>256_000_000 {return Err("Export exceeds 192 MB.".into());}
    tauri::async_runtime::spawn_blocking(move || {
        let bytes=STANDARD.decode(data).map_err(|_| "Invalid export data")?;
        let selected=app.dialog().file().set_file_name(clean).blocking_save_file();
        if let Some(path)=selected {
            let path=path.into_path().map_err(|_| "Invalid destination")?;
            std::fs::write(path,bytes).map_err(|e|e.to_string())?;
            Ok(true)
        } else {Ok(false)}
    }).await.map_err(|_| "Export failed".to_string())?
}
fn backup_directory(config:&Path) -> Option<PathBuf> {
    let value=std::fs::read_to_string(config).ok()?;
    if value.is_empty(){None}else{let path=PathBuf::from(value);if path.is_dir(){Some(path)}else{None}}
}
fn backup_filename(name:&str)->bool {
    name.len()<=140 && name.starts_with("notepad-backup-") && name.ends_with(".json")
        && name[..name.len()-5].bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-')
}
fn backup_location(config:&Path)->serde_json::Value{
    let path=backup_directory(config).map(|p|p.to_string_lossy().into_owned()).unwrap_or_default();
    serde_json::json!({"id":path,"label":path})
}
#[tauri::command]
fn desktop_backup_location(state: State<'_, Desktop>)->serde_json::Value{
    backup_location(&state.backup_location_file)
}
#[tauri::command]
async fn desktop_choose_backup_location(app:tauri::AppHandle,state:State<'_,Desktop>)->Result<serde_json::Value,String>{
    let config=state.backup_location_file.clone();
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(folder)=app.dialog().file().blocking_pick_folder(){
            let path=folder.into_path().map_err(|_|"Invalid backup directory")?;
            if !path.is_dir(){return Err("Invalid backup directory".into());}
            let value=path.to_str().ok_or("Invalid directory path")?;
            std::fs::write(&config,value).map_err(|e|e.to_string())?;
        }
        Ok(backup_location(&config))
    }).await.map_err(|_|"Folder selection failed".to_string())?
}
#[tauri::command]
fn desktop_clear_backup_location(state:State<'_,Desktop>)->Result<serde_json::Value,String>{
    match std::fs::remove_file(&state.backup_location_file){
        Ok(())=>{},Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},Err(e)=>return Err(e.to_string())
    }
    Ok(backup_location(&state.backup_location_file))
}
#[tauri::command]
async fn desktop_write_backup_copy(state:State<'_,Desktop>,name:String,location:String,data:String)->Result<(),String>{
    if !backup_filename(&name)||data.len()>80_000_000{return Err("Invalid backup file".into());}
    let config=state.backup_location_file.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let dir=backup_directory(&config).ok_or("No backup location selected")?;
        if dir.to_string_lossy().as_ref()!=location.as_str(){return Err("Backup location changed".into());}
        let bytes=STANDARD.decode(data).map_err(|_|"Invalid backup data")?;
        if bytes.len()>60_000_000{return Err("Backup exceeds 60 MB".into());}
        let target=dir.join(&name);
        if target.exists(){return Err("Backup file already exists".into());}
        let temp=dir.join(format!("{name}.partial"));
        use std::io::Write;
        let mut f=std::fs::OpenOptions::new().write(true).create_new(true).open(&temp).map_err(|e|e.to_string())?;
        let result=f.write_all(&bytes).and_then(|_|f.sync_all());drop(f);
        if let Err(e)=result.and_then(|_|std::fs::rename(&temp,&target)){let _=std::fs::remove_file(&temp);return Err(e.to_string());}
        Ok(())
    }).await.map_err(|_|"Backup write failed".to_string())?
}
#[tauri::command]
async fn desktop_remove_backup_copy(state:State<'_,Desktop>,name:String,location:String)->Result<(),String>{
    if !backup_filename(&name){return Err("Invalid backup name".into());}
    let config=state.backup_location_file.clone();
    tauri::async_runtime::spawn_blocking(move||{
        let dir=backup_directory(&config).ok_or("No backup location selected")?;
        if dir.to_string_lossy().as_ref()!=location.as_str(){return Err("Backup location changed".into());}
        match std::fs::remove_file(dir.join(name)){
            Ok(())=>Ok(()),Err(e) if e.kind()==std::io::ErrorKind::NotFound=>Ok(()),Err(e)=>Err(e.to_string())
        }
    }).await.map_err(|_|"Backup removal failed".to_string())?
}
#[tauri::command]
fn desktop_open_url(url: String) -> Result<(),String> {
    let parsed=url::Url::parse(&url).map_err(|_| "Invalid link")?;
    if parsed.scheme()!="https" || parsed.host_str().is_none() || !parsed.username().is_empty() || parsed.password().is_some() {return Err("Only HTTPS links are allowed.".into());}
    open::that(parsed.as_str()).map_err(|_|"Could not open your browser.".into())
}
#[tauri::command]
fn desktop_report_bug() -> Result<(),String> {
    let url=format!("mailto:notepad.support@gmail.com?subject=Notepad%20%E2%80%93%20Bug%20report&body=Version%3A%20{}%0APlatform%3A%20Windows%0A%0ADescribe%20the%20issue%3A%0A",env!("CARGO_PKG_VERSION"));
    open::that(&url).map_err(|_|"Could not open your email application. Contact notepad.support@gmail.com.".into())
}
#[tauri::command]
async fn desktop_auth_present(state: State<'_, Desktop>,provider:String,client_id:String) -> Result<bool,String> {
    let auth=state.auth.clone();
    tauri::async_runtime::spawn_blocking(move ||auth.has(&provider,&client_id)).await.map_err(|_|"Credential check failed".into())
}
#[tauri::command]
async fn desktop_clear_auth(state: State<'_, Desktop>) -> Result<(),String> {
    let auth=state.auth.clone();
    tauri::async_runtime::spawn_blocking(move ||auth.clear()).await.map_err(|_|"Credential removal failed".to_string())?
}
#[tauri::command]
async fn desktop_google_auth(state: State<'_, Desktop>,client_id:String,client_secret:String,verifier:String,challenge:String,csrf_state:String) -> Result<Token,String> {
    let auth=state.auth.clone();
    tauri::async_runtime::spawn_blocking(move ||auth.google(client_id,client_secret,verifier,challenge,csrf_state)).await.map_err(|_|"Authorization failed".to_string())?
}
#[tauri::command]
async fn desktop_dropbox_auth(state: State<'_, Desktop>,client_id:String,code:String,verifier:String) -> Result<Token,String> {
    let auth=state.auth.clone();
    tauri::async_runtime::spawn_blocking(move ||auth.dropbox(client_id,code,verifier)).await.map_err(|_|"Authorization failed".to_string())?
}
#[tauri::command]
async fn desktop_refresh_auth(state: State<'_, Desktop>,provider:String,client_id:String) -> Result<Token,String> {
    let auth=state.auth.clone();
    tauri::async_runtime::spawn_blocking(move ||auth.refresh(&provider,&client_id)).await.map_err(|_|"Authorization failed".to_string())?
}
#[tauri::command]
async fn desktop_authenticate_folder(window:WebviewWindow,purpose:String)->Result<&'static str,String>{
    #[cfg(windows)]
    {
        let handle=window.hwnd().map_err(|_|"Notepad window is unavailable.")?.0 as isize;
        tauri::async_runtime::spawn_blocking(move||folder_auth::verify(handle,&purpose)).await.map_err(|_|"Windows authentication failed.".to_string())?
    }
    #[cfg(not(windows))]
    {let _=(window,purpose);Ok("unavailable")}
}
#[tauri::command]
async fn desktop_note_has(state:State<'_,Desktop>,id:String,salt:String)->Result<bool,String>{
    let vault=state.note_vault.clone();
    tauri::async_runtime::spawn_blocking(move||vault.has(&id,&salt)).await.map_err(|_|"Could not check local note key.".to_string())?
}
#[tauri::command]
async fn desktop_note_auth(window:WebviewWindow,state:State<'_,Desktop>,method:String,id:String,salt:String,secret:Option<String>)->Result<note_vault::VaultResult,String>{
    #[cfg(windows)]
    {
        let vault=state.note_vault.clone();
        let handle=window.hwnd().map_err(|_|"Notepad window is unavailable.")?.0 as isize;
        tauri::async_runtime::spawn_blocking(move||vault.authenticate(handle,&method,&id,&salt,secret)).await.map_err(|_|"Windows authentication failed.".to_string())?
    }
    #[cfg(not(windows))]
    {let _=(window,state,method,id,salt,secret);Err("Windows Hello is unavailable.".into())}
}
#[tauri::command]
async fn desktop_note_forget(state:State<'_,Desktop>,id:String,salt:String)->Result<(),String>{
    let vault=state.note_vault.clone();
    tauri::async_runtime::spawn_blocking(move||vault.forget(&id,&salt)).await.map_err(|_|"Could not remove local note key.".to_string())?
}
#[tauri::command]
async fn desktop_note_sync_recovery(state:State<'_,Desktop>,id:String,salt:String,provider:String,access_token:String)->Result<bool,String>{
    let vault=state.note_vault.clone();
    tauri::async_runtime::spawn_blocking(move||vault.sync_recovery(&id,&salt,&provider,&access_token)).await.map_err(|_|"Could not sync protected note recovery.".to_string())?
}
#[tauri::command]
async fn desktop_check_updates(state:State<'_,Desktop>)->Result<Option<updater::Update>,String>{
    let service=state.updater.clone();let portable=state.portable;
    tauri::async_runtime::spawn_blocking(move||service.check(portable)).await.map_err(|_|"Update check failed".to_string())?
}
#[tauri::command]
async fn desktop_download_update(state:State<'_,Desktop>,version:String,on_progress:tauri::ipc::Channel<updater::Progress>)->Result<(),String>{
    let service=state.updater.clone();
    tauri::async_runtime::spawn_blocking(move||service.download(&version,|p|{let _=on_progress.send(p);})).await.map_err(|_|"Update download failed".to_string())?
}
#[tauri::command]
fn desktop_install_update(app:tauri::AppHandle,state:State<'_,Desktop>)->Result<(),String>{
    state.updater.install(state.portable)?;
    state.closing.store(true,Ordering::SeqCst);
    app.exit(0);
    Ok(())
}
#[tauri::command]
fn desktop_finish_close(window: WebviewWindow,state:State<'_,Desktop>) -> Result<(),String> {
    state.closing.store(true,Ordering::SeqCst);
    window.close().map_err(|e|e.to_string())
}

fn data_location(app:&tauri::App) -> Result<(PathBuf,bool),Box<dyn std::error::Error>> {
    let exe=std::env::current_exe()?;
    let portable=std::env::args().any(|a|a=="--portable") ||
        exe.file_stem().and_then(|s|s.to_str()).is_some_and(|s|s.to_ascii_lowercase().ends_with("-portable"));
    let dir=if portable {exe.parent().ok_or("Missing executable directory")?.join("Notepad-data")} else {app.path().app_local_data_dir()?};
    Ok((dir,portable))
}

fn main() {
    if updater::maybe_run_helper(){return;}
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let (dir,portable)=data_location(app)?;
            let store=Storage::open(&dir).map_err(|e| {
                app.dialog().message(format!("Could not open your notebook.\n{e}")).title("Notepad").blocking_show();
                std::io::Error::other(e)
            })?;
            let profile=dir.join("webview");
            std::fs::create_dir_all(&profile)?;
            app.manage(Desktop{storage:Arc::new(store),backup_location_file:dir.join("backup-location.txt"),auth:Arc::new(Auth::new(portable,&dir)),portable,closing:AtomicBool::new(false),updater:Arc::new(updater::Updater::new()),note_vault:Arc::new(note_vault::Vault::new(&dir))});
            let window=WebviewWindowBuilder::new(app,"main",WebviewUrl::App("index.html".into()))
                .title(if portable {"Notepad (Portable)"} else {"Notepad"})
                .decorations(false)
                .shadow(true)
                .inner_size(1200.0,780.0)
                .min_inner_size(870.0,520.0)
                .data_directory(profile)
                .disable_drag_drop_handler()
                .on_navigation(|url| url.port().is_none() && ((url.scheme()=="tauri" && url.host_str()==Some("localhost")) || (matches!(url.scheme(),"http"|"https") && url.host_str()==Some("tauri.localhost"))))
                .on_new_window(|_,_|tauri::webview::NewWindowResponse::Deny)
                .build()?;
            #[cfg(windows)]
            context_menu::install(&window)?;
            Ok(())
        })
        .on_window_event(|window,event| {
            if let WindowEvent::Focused(active)=event{
                if let Some(webview)=window.app_handle().get_webview_window("main"){
                    let _=webview.eval(if *active{"window.notepadNativeFocusChanged?.(true)"}else{"window.notepadNativeFocusChanged?.(false)"});
                }
            }
            if let WindowEvent::CloseRequested{api,..}=event {
                if !window.state::<Desktop>().closing.load(Ordering::SeqCst) {
                    api.prevent_close();
                    if let Some(webview)=window.app_handle().get_webview_window("main") {
                        let _=webview.eval("window.notepadPrepareClose ? window.notepadPrepareClose() : window.__TAURI__.core.invoke('desktop_finish_close')");
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![desktop_info,desktop_read,desktop_write,desktop_save_file,desktop_backup_location,desktop_choose_backup_location,desktop_clear_backup_location,desktop_write_backup_copy,desktop_remove_backup_copy,desktop_open_url,desktop_report_bug,desktop_auth_present,desktop_clear_auth,desktop_google_auth,desktop_dropbox_auth,desktop_refresh_auth,desktop_authenticate_folder,desktop_note_has,desktop_note_auth,desktop_note_forget,desktop_note_sync_recovery,desktop_check_updates,desktop_download_update,desktop_install_update,desktop_finish_close])
        .run(tauri::generate_context!())
        .expect("Notepad could not start");
}

