use reqwest::blocking::Client;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, io::{Read, Write}, net::{TcpListener, TcpStream}, sync::{atomic::{AtomicU64, Ordering}, Mutex}, time::{Duration, Instant}};
use url::Url;

const GOOGLE_SCOPE: &str = "https://www.googleapis.com/auth/drive.appdata";
const DROPBOX_SCOPE: &str = "files.content.read files.content.write files.metadata.read";
const SERVICE: &str = "Notepad Desktop OAuth";

// Build-time configuration for a public, installed OAuth client. The client
// secret is never passed to the WebView; user tokens remain in Credential Manager.
fn bundled_google() -> Option<(&'static str, &'static str)> {
    let id=option_env!("NOTEPAD_GOOGLE_DESKTOP_CLIENT_ID")?.trim();
    let secret=option_env!("NOTEPAD_GOOGLE_DESKTOP_CLIENT_SECRET")?.trim();
    if id.is_empty() || id.len()>256 || !id.ends_with(".apps.googleusercontent.com") || secret.is_empty() || secret.len()>256 {return None;}
    Some((id,secret))
}
pub fn bundled_google_client_id() -> Option<&'static str> {
    bundled_google().map(|(id,_)|id)
}
fn resolve_google_secret(id:&str, supplied:String, bundled:Option<(&str,&str)>) -> Result<String,String> {
    let secret=if supplied.trim().is_empty() {
        bundled.filter(|(configured,_)|*configured==id).map(|(_,secret)|secret.to_owned())
    } else {Some(supplied.trim().to_owned())};
    secret.filter(|s|!s.is_empty()&&s.len()<=256)
        .ok_or_else(||"Enter the Google Desktop OAuth client secret in Advanced settings.".into())
}


#[derive(Clone, Serialize, Deserialize)]
struct Credential {
    client_id: String,
    client_secret: String,
    refresh_token: String,
}
#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    expires_in: Option<u64>,
    refresh_token: Option<String>,
    scope: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Token {
    token: String,
    expires_in: u64,
    stored: bool,
}
pub struct Auth {
    credential_scope: String,
    generation: AtomicU64,
    credentials: Mutex<HashMap<String, Credential>>,
}
impl Auth {
    pub fn new(portable: bool, data_dir: &std::path::Path) -> Self {
        // Installed credentials keep their existing key. Each portable notebook
        // gets a separate Windows-user credential namespace, not a file beside the EXE.
        let credential_scope=if portable {format!("portable:{}:",data_dir.canonicalize().unwrap_or_else(|_|data_dir.to_path_buf()).display())} else {String::new()};
        Self { credential_scope, generation: AtomicU64::new(0), credentials: Mutex::new(HashMap::new()) }
    }

    fn entry(&self, provider: &str) -> Result<keyring::Entry, String> {
        let account=format!("{}{}",self.credential_scope,provider);
        keyring::Entry::new(SERVICE, &account).map_err(|_| "Windows Credential Manager is unavailable.".into())
    }
    fn cached(&self, provider: &str) -> Option<Credential> {
        let mut creds = self.credentials.lock().ok()?;
        if let Some(c) = creds.get(provider) { return Some(c.clone()); }
        let raw = self.entry(provider).ok()?.get_password().ok()?;
        let c: Credential = serde_json::from_str(&raw).ok()?;
        creds.insert(provider.to_string(), c.clone());
        Some(c)
    }
    pub fn has(&self, provider: &str, client_id: &str) -> bool {
        valid_provider(provider) && self.cached(provider).is_some_and(|c| c.client_id == client_id && !c.refresh_token.is_empty())
    }
    pub fn clear(&self) -> Result<(), String> {
        self.generation.fetch_add(1, Ordering::SeqCst);
        let mut creds = self.credentials.lock().map_err(|_| "Credential state unavailable")?;
        creds.clear();
        for name in ["google","dropbox"] {
            if let Err(e) = self.entry(name)?.delete_credential() {
                if !matches!(e, keyring::Error::NoEntry) { return Err("Could not clear Windows credentials.".into()); }
            }
        }
        Ok(())
    }
    fn save(&self, provider: &str, c: Credential, generation: u64) -> Result<bool, String> {
        if c.refresh_token.is_empty() { return Ok(false); }
        let mut creds = self.credentials.lock().map_err(|_| "Credential state unavailable")?;
        if generation != self.generation.load(Ordering::SeqCst) { return Err("Account changed. Connect again.".into()); }
        let raw = serde_json::to_string(&c).map_err(|_| "Credential serialization failed")?;
        self.entry(provider)?.set_password(&raw).map_err(|_| "Unable to save authorization in Windows Credential Manager.")?;
        creds.insert(provider.to_string(), c);
        Ok(true)
    }
    fn finish(&self, provider: &str, id: String, secret: String, response: TokenResponse,
              previous: String, generation: u64) -> Result<Token, String> {
        if generation != self.generation.load(Ordering::SeqCst) { return Err("Account changed. Connect again.".into()); }
        if let Some(scope) = &response.scope {
            let scopes: Vec<&str> = scope.split_whitespace().collect();
            if provider == "google" && !scopes.contains(&GOOGLE_SCOPE) { return Err("Google Drive permission was not granted.".into()); }
            if provider == "dropbox" && !DROPBOX_SCOPE.split_whitespace().all(|s| scopes.contains(&s)) { return Err("Required Dropbox permissions were not granted.".into()); }
        }
        let refresh_token = response.refresh_token.unwrap_or(previous);
        let stored = self.save(provider, Credential { client_id: id, client_secret: secret, refresh_token }, generation)?;
        Ok(Token { token: response.access_token, expires_in: response.expires_in.unwrap_or(3600), stored })
    }
    pub fn google(&self, id: String, secret: String, verifier: String, challenge: String, state: String) -> Result<Token, String> {
        validate_pkce(&verifier)?;
        validate_pkce(&challenge)?;
        validate_pkce(&state)?;
        if id.is_empty() || id.len()>256 { return Err("Enter a valid Google Desktop OAuth client ID.".into()); }
        let secret=resolve_google_secret(&id,secret,bundled_google())?;
        let generation = self.generation.load(Ordering::SeqCst);
        let listener = TcpListener::bind(("127.0.0.1", 0)).map_err(|_| "Cannot start the local authorization callback.")?;
        listener.set_nonblocking(true).map_err(|_| "Cannot start authorization.")?;
        let redirect = format!("http://127.0.0.1:{}/oauth2/callback", listener.local_addr().map_err(|_| "Cannot start authorization.")?.port());
        let mut url = Url::parse("https://accounts.google.com/o/oauth2/v2/auth").unwrap();
        url.query_pairs_mut().extend_pairs([
            ("client_id",id.as_str()),("redirect_uri",redirect.as_str()),("response_type","code"),
            ("scope",GOOGLE_SCOPE),("code_challenge",challenge.as_str()),("code_challenge_method","S256"),
            ("state",state.as_str()),("access_type","offline"),("prompt","consent"),
        ]);
        open::that(url.as_str()).map_err(|_| "Could not open the system browser.")?;
        let code = self.wait_callback(listener, &state, generation)?;
        let response = token_request("google", &[
            ("client_id", id.as_str()), ("client_secret",secret.as_str()), ("code",code.as_str()),
            ("code_verifier",verifier.as_str()), ("redirect_uri",redirect.as_str()), ("grant_type","authorization_code"),
        ])?;
        self.finish("google",id,secret,response,String::new(),generation)
    }
    fn wait_callback(&self, listener: TcpListener, state: &str, generation: u64) -> Result<String,String> {
        let until = Instant::now()+Duration::from_secs(180);
        while Instant::now()<until {
            if generation != self.generation.load(Ordering::SeqCst) { return Err("Authorization canceled.".into()); }
            match listener.accept() {
                Ok((mut stream,_)) => {
                    if let Some(result) = read_callback(&mut stream,state) { return result; }
                },
                Err(e) if e.kind()==std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(50)),
                Err(_) => return Err("Authorization callback failed.".into()),
            }
        }
        Err("Sign-in timed out. Try again.".into())
    }
    pub fn dropbox(&self, id: String, code: String, verifier: String) -> Result<Token,String> {
        validate_pkce(&verifier)?;
        if id.is_empty() || id.len()>256 || code.trim().is_empty() || code.len()>4096 { return Err("Enter a valid Dropbox authorization code.".into()); }
        let generation = self.generation.load(Ordering::SeqCst);
        let response = token_request("dropbox", &[
            ("client_id",id.as_str()),("code",code.trim()),("code_verifier",verifier.as_str()),("grant_type","authorization_code"),
        ])?;
        self.finish("dropbox",id,String::new(),response,String::new(),generation)
    }
    pub fn refresh(&self, provider: &str, id: &str) -> Result<Token,String> {
        if !valid_provider(provider) { return Err("Invalid cloud provider.".into()); }
        let generation = self.generation.load(Ordering::SeqCst);
        let mut c = self.cached(provider).filter(|c| c.client_id==id && !c.refresh_token.is_empty()).ok_or("Connect the account first.")?;
        if provider=="google" {
            if let Some((configured,secret))=bundled_google().filter(|(configured,_)|*configured==id) {
                debug_assert_eq!(configured,id);
                c.client_secret=secret.to_owned();
            }
        }
        let mut data = vec![("client_id",c.client_id.as_str()),("refresh_token",c.refresh_token.as_str()),("grant_type","refresh_token")];
        if provider=="google" { data.push(("client_secret",c.client_secret.as_str())); }
        let response = token_request(provider,&data)?;
        self.finish(provider,c.client_id,c.client_secret,response,c.refresh_token,generation)
    }
}

fn valid_provider(p: &str) -> bool { p=="google" || p=="dropbox" }
fn validate_pkce(s: &str) -> Result<(), String> {
    if (43..=128).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b)) { Ok(()) } else { Err("Invalid authorization request.".into()) }
}
fn token_request(provider: &str,data: &[(&str,&str)]) -> Result<TokenResponse,String> {
    let url = match provider { "google"=>"https://oauth2.googleapis.com/token", "dropbox"=>"https://api.dropboxapi.com/oauth2/token", _=>return Err("Invalid cloud provider.".into()) };
    let client=Client::builder().timeout(Duration::from_secs(30)).redirect(reqwest::redirect::Policy::none()).build().map_err(|_| "Could not initialize secure connection.")?;
    let res=client.post(url).form(data).send().map_err(|_| "Cloud authorization connection failed.")?;
    if !res.status().is_success() {
        let status=res.status().as_u16();
        let code=res.json::<serde_json::Value>().ok().and_then(|v|v.get("error").and_then(|e|e.as_str()).map(str::to_owned));
        if code.as_deref()==Some("invalid_grant") { return Err("Cloud authorization expired. Reconnect in Settings.".into()); }
        return Err(format!("Cloud authorization failed ({}). Reconnect and verify your OAuth settings.",status));
    }
    res.json::<TokenResponse>().map_err(|_| "Invalid authorization response.".into())
}
fn read_callback(stream: &mut TcpStream, expected_state: &str) -> Option<Result<String,String>> {
    stream.set_read_timeout(Some(Duration::from_secs(2))).ok()?;
    stream.set_write_timeout(Some(Duration::from_secs(2))).ok()?;
    let mut buf=[0u8;8192]; let mut len=0;
    while len<buf.len() {
        let n=stream.read(&mut buf[len..]).ok()?;
        if n==0 { return None; }
        len+=n;
        if buf[..len].windows(2).any(|p| p==b"\r\n") { break; }
    }
    let first=std::str::from_utf8(&buf[..len]).ok()?.lines().next()?;
    let mut parts=first.split_whitespace();
    if parts.next()!=Some("GET") { return None; }
    let target=parts.next()?;
    if !target.starts_with("/oauth2/callback?") { return None; }
    let url=Url::parse(&format!("http://127.0.0.1{target}")).ok()?;
    let params:HashMap<_,_>=url.query_pairs().into_owned().collect();
    if params.get("state").map(String::as_str)!=Some(expected_state) {
        let _=stream.write_all(b"HTTP/1.1 400 Bad Request\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
        return None;
    }
    let result=params.get("code").filter(|c| !c.is_empty()&&c.len()<4096).cloned().ok_or_else(||"Authorization canceled or denied.".to_string());
    let body=if result.is_ok() {"Authorization received. Return to Notepad."} else {"Authorization denied. Return to Notepad."};
    let _=write!(stream,"HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: {}\r\n\r\n{}",body.len(),body);
    Some(result)
}


#[cfg(test)]
mod tests {
    use super::resolve_google_secret;
    #[test]
    fn bundled_client_matches_exact_id() {
        let bundled=Some(("built-in-id","example-test-secret"));
        assert_eq!(resolve_google_secret("built-in-id",String::new(),bundled).unwrap(),"example-test-secret");
        assert!(resolve_google_secret("other-id",String::new(),bundled).is_err());
        assert!(resolve_google_secret("built-in-id",String::new(),None).is_err());
        assert_eq!(resolve_google_secret("other-id","manual-test-secret".into(),bundled).unwrap(),"manual-test-secret");
        assert_eq!(resolve_google_secret("built-in-id","manual-test-secret".into(),bundled).unwrap(),"manual-test-secret");
    }
}
