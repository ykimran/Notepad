// Windows-user credential storage for the existing encrypted note recovery keys.
// UI unlock/enrollment requires Windows Hello. Recovery sync uploads directly
// to the connected private cloud account without returning a key to the WebView.
use base64::{Engine,engine::general_purpose::STANDARD};
use serde::Serialize;
use sha2::{Digest,Sha256};
use std::{path::Path,time::Duration};

const SERVICE:&str="Notepad Desktop Protected Notes";

#[derive(Serialize)]
pub struct VaultResult{
    pub status:&'static str,
    #[serde(skip_serializing_if="Option::is_none")]
    pub secret:Option<String>,
}
fn result(status:&'static str)->VaultResult{VaultResult{status,secret:None}}
fn valid_salt(salt:&str)->bool{
    salt.len()==24&&STANDARD.decode(salt).is_ok_and(|v|v.len()==16&&STANDARD.encode(v)==salt)
}
fn valid_recovery(token:&str)->bool{
    token.strip_prefix("rk1:").is_some_and(|v|v.len()==44&&STANDARD.decode(v).is_ok_and(|raw|raw.len()==32&&STANDARD.encode(raw)==v))
}
fn identity(scope:&str,id:&str,salt:&str)->Result<String,String>{
    if id.is_empty()||id.len()>100||!id.bytes().all(|b|b.is_ascii_alphanumeric()||b==b'_'||b==b'-')||!valid_salt(salt){
        return Err("Invalid protected note.".into());
    }
    Ok(format!("{:x}",Sha256::digest(format!("{scope}\n{id}\n{salt}"))))
}
fn recovery_name(salt:&str)->String{
    format!("memento-recovery-v1-{}.json",salt.trim_end_matches('=').replace('+',"-").replace('/',"_"))
}
pub struct Vault{scope:String}
impl Vault{
    pub fn new(data_dir:&Path)->Self{
        Self{scope:data_dir.canonicalize().unwrap_or_else(|_|data_dir.to_path_buf()).to_string_lossy().into_owned()}
    }
    fn entry(&self,id:&str,salt:&str)->Result<keyring::Entry,String>{
        keyring::Entry::new(SERVICE,&identity(&self.scope,id,salt)?).map_err(|_|"Windows Credential Manager is unavailable.".into())
    }
    fn read(&self,id:&str,salt:&str)->Result<Option<String>,String>{
        match self.entry(id,salt)?.get_password(){
            Ok(key) if valid_recovery(&key)=>Ok(Some(key)),
            Ok(_)=>Err("Invalid local recovery key.".into()),
            Err(keyring::Error::NoEntry)=>Ok(None),
            Err(_)=>Err("Could not access Windows Credential Manager.".into())
        }
    }
    pub fn has(&self,id:&str,salt:&str)->Result<bool,String>{Ok(self.read(id,salt)?.is_some())}
    pub fn forget(&self,id:&str,salt:&str)->Result<(),String>{
        match self.entry(id,salt)?.delete_credential(){
            Ok(())|Err(keyring::Error::NoEntry)=>Ok(()),
            Err(_)=>Err("Could not remove local note key.".into())
        }
    }
    #[cfg(windows)]
    pub fn authenticate(&self,handle:isize,method:&str,id:&str,salt:&str,secret:Option<String>)->Result<VaultResult,String>{
        identity(&self.scope,id,salt)?;
        let purpose=match method{
            "enroll"=>{if !secret.as_deref().is_some_and(valid_recovery){return Err("Invalid recovery key.".into())}"note-lock"},
            "unlock"=>"note-open",
            _=>return Err("Invalid note authentication request.".into())
        };
        let status=crate::folder_auth::verify(handle,purpose)?;
        if status!="verified"{return Ok(result(match status{"canceled"=>"cancel","unavailable"=>"unavailable",_=>"error"}))}
        if method=="enroll"{
            let key=secret.ok_or("Missing recovery key.")?;
            self.entry(id,salt)?.set_password(&key).map_err(|_|"Could not save protected note key.")?;
            Ok(result("ok"))
        }else{
            match self.read(id,salt)?{
                Some(secret)=>Ok(VaultResult{status:"ok",secret:Some(secret)}),
                None=>Ok(result("missing"))
            }
        }
    }
    // A recovery file follows the same schema/name used by Android. Never return
    // its key via a sync IPC command, and never send credentials to redirects.
    pub fn sync_recovery(&self,id:&str,salt:&str,provider:&str,access_token:&str)->Result<bool,String>{
        if !matches!(provider,"google"|"dropbox")||access_token.is_empty()||access_token.len()>8192{return Err("Invalid cloud session.".into())}
        let Some(key)=self.read(id,salt)? else{return Ok(false)};
        let name=recovery_name(salt);
        let payload=serde_json::json!({"v":1,"salt":salt,"key":key}).to_string();
        let client=reqwest::blocking::Client::builder().timeout(Duration::from_secs(45))
            .redirect(reqwest::redirect::Policy::none()).build().map_err(|_|"Could not initialize recovery sync.")?;
        let request=if provider=="google"{
            // A hex boundary cannot occur in the fixed JSON keys/base64 values with the prefix.
            let boundary=format!("notepad_recovery_{:x}",Sha256::digest(salt));
            let meta=serde_json::json!({"name":name,"parents":["appDataFolder"],"mimeType":"application/json"});
            let body=format!("--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{meta}\r\n--{boundary}\r\nContent-Type: application/json\r\n\r\n{payload}\r\n--{boundary}--");
            client.post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart")
                .header("Content-Type",format!("multipart/related; boundary={boundary}")).body(body)
        }else{
            let args=serde_json::json!({"path":format!("/{name}"),"mode":"overwrite","autorename":false,"mute":true});
            client.post("https://content.dropboxapi.com/2/files/upload").header("Content-Type","application/octet-stream")
                .header("Dropbox-API-Arg",args.to_string()).body(payload)
        };
        let response=request.bearer_auth(access_token).send().map_err(|_|"Could not sync protected note recovery.")?;
        if !response.status().is_success(){return Err(format!("Protected note recovery sync failed ({}).",response.status().as_u16()))}
        Ok(true)
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn validates_recovery_keys_and_isolates_notebooks(){
        let salt=STANDARD.encode([7u8;16]);
        let token=format!("rk1:{}",STANDARD.encode([9u8;32]));
        assert!(valid_recovery(&token));assert!(!valid_recovery("rk1:fake"));
        assert!(valid_salt(&salt));assert!(!valid_salt("../../bad"));
        assert_ne!(identity("one","note",&salt).unwrap(),identity("two","note",&salt).unwrap());
        assert!(identity("one","../note",&salt).is_err());
        assert_eq!(recovery_name(&STANDARD.encode([255u8;16])),"memento-recovery-v1-_____________________w.json");
    }
}
