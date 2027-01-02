const GOOGLE_SCOPE='https://www.googleapis.com/auth/drive.appdata';
const PREFIX='memento-v1-',RECOVERY_PREFIX='memento-recovery-v1-';
export const isNoteSnapshot=f=>/^memento-v1-[a-zA-Z0-9_-]+\.json$/.test(f.name);
export function recoveryName(salt){if(typeof salt!=='string'||!/^[A-Za-z0-9+/]{22}==$/.test(salt))throw Error('Invalid note salt');return RECOVERY_PREFIX+salt.replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')+'.json';}
const isRecoveryFile=f=>/^memento-recovery-v1-[a-zA-Z0-9_-]{22}\.json$/.test(f.name);
const enc=new TextEncoder();
const b64url=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const random=()=>b64url(crypto.getRandomValues(new Uint8Array(32)));
export const redirectUri=()=>location.origin+location.pathname;
let auth=null;
let nativeWait=null,authGeneration=0,requestSerial=0,needsReconnect=false;
export const nativeAvailable=()=>typeof window.MementoNative!=='undefined';
export function nativeConfig(){try{return nativeAvailable()?JSON.parse(window.MementoNative.configuration()):{}}catch{return {}}}
export const reauthorizationRequired=()=>needsReconnect;
function forgetAccess(){auth=null;sessionStorage.removeItem('memento-auth');}
window.mementoNativeAuth=result=>{
 const w=nativeWait;if(!w||result.requestId!==w.id)return;
 nativeWait=null;clearTimeout(w.timer);
 if(result.error){needsReconnect=!!result.reconnect;if(needsReconnect)forgetAccess();w.reject(Error(result.error));return;}
 try{acceptAuth(w.provider,w.key,result.token,result.expiresIn);w.resolve(true);}catch(e){w.reject(e);}
};
function nativeAuthorize(provider,key,interactive,staleToken=''){
 if(nativeWait){if(nativeWait.provider===provider&&nativeWait.key===key)return nativeWait.promise;return Promise.reject(Error('Another sign-in is in progress.'));}
 const id=String(++requestSerial),w={provider,key,id};
 const promise=new Promise((resolve,reject)=>{w.resolve=resolve;w.reject=reject;w.timer=setTimeout(()=>{if(nativeWait===w)nativeWait=null;reject(Error('Authorization timed out. Try again.'));},180000);});
 w.promise=promise;nativeWait=w;
 try{window.MementoNative.authorizeSession(provider,interactive,id,staleToken,key);}catch(e){clearTimeout(w.timer);nativeWait=null;w.reject(e);}
 return promise;
}
export async function refreshNativeAuth(provider,key,staleToken=''){
 if(!nativeAvailable())return false;
 if(connected(provider)&&!staleToken)return true;
 const cfg=nativeConfig();
 if(provider==='google'&&cfg.google!==false||provider==='dropbox'&&key)return nativeAuthorize(provider,key,false,staleToken);
 return false;
}

export const connected=provider=>!needsReconnect&&auth?.provider===provider&&auth.expires>Date.now()+15000;
export const clearAuth=()=>{authGeneration++;needsReconnect=false;forgetAccess();sessionStorage.removeItem('memento-pkce');if(nativeWait){const w=nativeWait;nativeWait=null;clearTimeout(w.timer);w.reject(Error('Cloud account changed.'));}if(nativeAvailable())try{window.MementoNative.disconnect()}catch{}};
function acceptAuth(provider,key,accessToken,expiresIn){
 if(!accessToken)throw Error('No access token received');needsReconnect=false;auth={provider,key,token:accessToken,expires:Date.now()+Math.max(0,Number(expiresIn||3600))*1000};
 // Access token limited to this browser tab/session; no long-lived refresh token.
 try{sessionStorage.setItem('memento-auth',JSON.stringify(auth))}catch{}
}
try{const a=JSON.parse(sessionStorage.getItem('memento-auth'));if(a?.expires>Date.now())auth=a;}catch{}
export function restoreAuth(provider,key){if(auth?.provider!==provider||auth?.key!==key){auth=null;sessionStorage.removeItem('memento-auth');}}
let gisPromise=null;
export function loadGoogle(){
 if(globalThis.google?.accounts?.oauth2)return Promise.resolve();
 if(!gisPromise)gisPromise=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=resolve;script.onerror=()=>{gisPromise=null;reject(Error('Google sign-in could not load. Check your connection.'))};document.head.append(script);});
 return gisPromise;
}
export async function authorize(provider,key){
 if(nativeAvailable()){const cfg=nativeConfig();if(provider==='google'){if(cfg.google===false)throw Error('Native Google authorization is not included in this build.');return nativeAuthorize(provider,key||'native-google',true);}if(provider==='dropbox'&&cfg.dropboxKey&&key===cfg.dropboxKey)return nativeAuthorize(provider,key,true);}
 if(!key)throw Error('Enter your app client ID first.');
 if(provider==='google'){
  await loadGoogle();
  return new Promise((resolve,reject)=>{const tokenClient=google.accounts.oauth2.initTokenClient({client_id:key,scope:GOOGLE_SCOPE,include_granted_scopes:false,callback:r=>{if(r.error)return reject(Error(r.error_description||r.error));if(!r.scope?.split(' ').includes(GOOGLE_SCOPE))return reject(Error('Google Drive permission was not granted.'));acceptAuth('google',key,r.access_token,r.expires_in);resolve(true)},error_callback:e=>reject(Error(e.type||'Sign-in canceled'))});tokenClient.requestAccessToken({prompt:'consent'});});
 }
 const verifier=random(),state=random(),challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));
 sessionStorage.setItem('memento-pkce',JSON.stringify({verifier,state,key,redirect:redirectUri()}));
 const params=new URLSearchParams({client_id:key,response_type:'code',redirect_uri:redirectUri(),state,code_challenge:challenge,code_challenge_method:'S256',token_access_type:nativeAvailable()?'offline':'online',scope:'files.content.read files.content.write files.metadata.read'});
 if(nativeAvailable()){
  params.delete('redirect_uri');sessionStorage.setItem('memento-pkce',JSON.stringify({verifier,state,key,redirect:null}));
  window.MementoNative.openExternal('https://www.dropbox.com/oauth2/authorize?'+params);
  throw Error('Complete Dropbox permission in your browser, copy the authorization code, return here and tap Enter Dropbox code.');
 }
 location.assign('https://www.dropbox.com/oauth2/authorize?'+params);
}
export function pendingDropboxCode(){try{return nativeAvailable()&&!!JSON.parse(sessionStorage.getItem('memento-pkce')||'null')?.verifier}catch{return false}}
export async function completeDropboxCode(code){
 const pending=JSON.parse(sessionStorage.getItem('memento-pkce')||'null'),generation=authGeneration;
 if(!pending||pending.redirect!==null)throw Error('Start Dropbox sign-in first.');
 const resp=await fetch('https://api.dropboxapi.com/oauth2/token',{method:'POST',body:new URLSearchParams({code:code.trim(),grant_type:'authorization_code',client_id:pending.key,code_verifier:pending.verifier})});
 if(!resp.ok)throw Error('Dropbox code failed or expired. Start sign-in again.');
 const data=await resp.json();if(generation!==authGeneration)throw Error('Cloud account changed.');
 if(!data.refresh_token||!window.MementoNative.storeDropboxAuthorization(pending.key,data.access_token,data.refresh_token,Number(data.expires_in)||3600))throw Error('Could not save Dropbox offline access. Start sign-in again.');
 acceptAuth('dropbox',pending.key,data.access_token,data.expires_in);sessionStorage.removeItem('memento-pkce');return true;
}
export async function handleRedirect(){
 const params=new URLSearchParams(location.search);if(!params.has('code')&&!params.has('error'))return false;
 const pending=JSON.parse(sessionStorage.getItem('memento-pkce')||'null');if(!pending)return false;
 sessionStorage.removeItem('memento-pkce');history.replaceState(null,'',location.pathname);
 if(params.get('state')!==pending.state)throw Error('Sign-in state mismatch. Please reconnect.');
 if(params.has('error'))throw Error(params.get('error_description')||params.get('error'));
 const resp=await fetch('https://api.dropboxapi.com/oauth2/token',{method:'POST',body:new URLSearchParams({code:params.get('code'),grant_type:'authorization_code',client_id:pending.key,code_verifier:pending.verifier,redirect_uri:pending.redirect})});
 if(!resp.ok)throw Error('Dropbox sign-in failed ('+resp.status+'). Verify the app key and redirect URL.');
 const data=await resp.json();acceptAuth('dropbox',pending.key,data.access_token,data.expires_in);return true;
}
let refreshInFlight=null;
function refreshRequestAuth(provider,key,staleToken=''){
 const generation=authGeneration;
 if(staleToken&&connected(provider)&&auth.token!==staleToken)return Promise.resolve(true);
 if(refreshInFlight?.generation===generation&&refreshInFlight.provider===provider&&refreshInFlight.key===key)return refreshInFlight.promise;
 const pending={generation,provider,key};pending.promise=Promise.resolve().then(()=>refreshNativeAuth(provider,key,staleToken)).finally(()=>{if(refreshInFlight===pending)refreshInFlight=null;});
 refreshInFlight=pending;return pending.promise;
}
async function request(url,init={}){
 if(!auth)throw Error('Account session expired. Sync again.');
 const {provider,key}=auth,generation=authGeneration;
 const ensureSame=()=>{if(generation!==authGeneration||auth?.provider!==provider||auth?.key!==key)throw Error('Cloud account changed. Sync canceled.');};
 for(let attempt=0;attempt<2;attempt++){
  if(!connected(provider)){if(!await refreshRequestAuth(provider,key))throw Error('Account session expired. Connect again.');}
  ensureSame();const token=auth.token,controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),45000);
  try{
   const response=await fetch(url,{...init,signal:controller.signal,headers:{Authorization:'Bearer '+token,...(init.headers||{})}});
   ensureSame();
   if(response.ok)return response;
   if(response.status===401){
    if(attempt===0&&await refreshRequestAuth(provider,key,token)){ensureSame();continue;}
    forgetAccess();needsReconnect=true;throw Error('Cloud authorization needs attention. Reconnect in Settings.');
   }
   throw Error('Cloud request failed ('+response.status+').');
  }finally{clearTimeout(timeout);}
 }
}
// Fetch only the signed-in Drive user's email using the existing app-data scope.
export async function cloudAccountEmail(){
 if(!connected('google'))return '';
 const generation=authGeneration,key=auth.key;
 const result=await (await request('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)')).json();
 if(generation!==authGeneration||auth?.provider!=='google'||auth?.key!==key||!connected('google'))return '';
 const email=result?.user?.emailAddress;
 return typeof email==='string'&&email.length<=320&&email.includes('@')?email:'';
}
const googleBase='https://www.googleapis.com/drive/v3/files';
const dropboxBase='https://api.dropboxapi.com/2/files/';
const contentBase='https://content.dropboxapi.com/2/files/';
async function dbJson(method,args){return (await request(dropboxBase+method,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)})).json()}
export async function cloudList(provider,includeRecovery=false){
 if(!connected(provider))throw Error('Connect your account first.');
 let out=[];
 if(provider==='google'){
  let pageToken='';do{
   const q=new URLSearchParams({spaces:'appDataFolder',q:"("+("name contains '"+PREFIX+"'")+(includeRecovery?" or name contains '"+RECOVERY_PREFIX+"'":"")+") and trashed = false",fields:'nextPageToken,files(id,name,version,size)',pageSize:'1000'});if(pageToken)q.set('pageToken',pageToken);
   const r=await (await request(googleBase+'?'+q)).json();out.push(...(r.files||[]).map(f=>({id:f.id,name:f.name,revision:f.version,size:Number(f.size)||0})));pageToken=r.nextPageToken||'';
  }while(pageToken);
 }else{
  let r=await dbJson('list_folder',{path:'',recursive:false,include_deleted:false,limit:1000});do{
   out.push(...r.entries.filter(f=>f['.tag']==='file').map(f=>({id:f.path_lower,name:f.name,revision:f.rev,size:Number(f.size)||0})));if(!r.has_more)break;r=await dbJson('list_folder/continue',{cursor:r.cursor});
  }while(true);
 }
 return out.filter(f=>isNoteSnapshot(f)||(includeRecovery&&isRecoveryFile(f)));
}
export async function cloudRead(provider,file){
 const response=provider==='google'?await request(googleBase+'/'+encodeURIComponent(file.id)+'?alt=media'):await request(contentBase+'download',{method:'POST',headers:{'Dropbox-API-Arg':JSON.stringify({path:file.id})}});
 const text=await response.text();if(text.length>60_000_000)throw Error('Cloud snapshot is too large.');return JSON.parse(text);
}
export async function cloudWrite(provider,device,data,files){return cloudWriteNamed(provider,PREFIX+device+'.json',data,files);}
export async function cloudWriteRecovery(provider,salt,token,files){
 if(typeof token!=='string'||!/^rk1:[A-Za-z0-9+/]{43}=$/.test(token))throw Error('Invalid account recovery key');
 return cloudWriteNamed(provider,recoveryName(salt),{v:1,salt,key:token},files);
}
async function cloudWriteNamed(provider,name,data,files){
 const body=JSON.stringify(data);if(body.length>60_000_000)throw Error('Cloud snapshot exceeds 60 MB. Export a backup and remove large attachments first.');
 if(provider==='google'){
  const old=files.find(f=>f.name===name);
  if(old){await request('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(old.id)+'?uploadType=media',{method:'PATCH',headers:{'Content-Type':'application/json;charset=UTF-8'},body});}
  else{const boundary='memento_'+random();const payload='--'+boundary+'\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'+JSON.stringify({name,parents:['appDataFolder'],mimeType:'application/json'})+'\r\n--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+body+'\r\n--'+boundary+'--';
   await request('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body:payload});}
 }else{
  await request(contentBase+'upload',{method:'POST',headers:{'Content-Type':'application/octet-stream','Dropbox-API-Arg':JSON.stringify({path:'/'+name,mode:'overwrite',autorename:false,mute:true})},body});
 }
}


// Backup names are deliberately disjoint from memento-v1-* live sync snapshots.
const BACKUP_PREFIX='notepad-backup-v1-';
const backupName=/^notepad-backup-v1-(\d{13})-[a-zA-Z0-9_-]+\.json$/;
export async function cloudBackupList(){
 if(!connected('google'))throw Error('Connect Google Drive first.');
 const result=[];let pageToken='';
 do{
  const q=new URLSearchParams({spaces:'appDataFolder',q:"name contains '"+BACKUP_PREFIX+"' and trashed = false",fields:'nextPageToken,files(id,name,size,createdTime)',pageSize:'1000'});
  if(pageToken)q.set('pageToken',pageToken);
  const r=await (await request(googleBase+'?'+q)).json();
  for(const file of r.files||[]){const match=backupName.exec(file.name);if(match)result.push({id:file.id,name:file.name,created:Number(match[1]),size:Number(file.size)||0});}
  pageToken=r.nextPageToken||'';
 }while(pageToken);
 return result;
}
export async function cloudBackupWrite(data){
 if(!connected('google'))throw Error('Connect Google Drive first.');
 if(new TextEncoder().encode(JSON.stringify(data)).byteLength>60_000_000)throw Error('Backup exceeds 60 MB.');
 const name=BACKUP_PREFIX+Date.now()+'-'+crypto.randomUUID()+'.json';
 await cloudWriteNamed('google',name,data,[]);
}
export async function cloudBackupRead(id){
 const items=await cloudBackupList();const file=items.find(item=>item.id===id);if(!file)throw Error('Backup no longer exists.');
 return cloudRead('google',file);
}
export async function cloudBackupDelete(id){
 const items=await cloudBackupList();if(!items.some(item=>item.id===id))throw Error('Backup no longer exists.');
 await request(googleBase+'/'+encodeURIComponent(id),{method:'DELETE'});
}
