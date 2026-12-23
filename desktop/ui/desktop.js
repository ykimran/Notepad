// Desktop-only adapter. No Android bridge impersonation and no unrestricted filesystem API.
const invoke = window.__TAURI__.core.invoke;
const call = (name,args={}) => invoke(name,args).catch(error=>{throw new Error(String(error?.message||error));});
let credential = null, epoch = 0, clearing = Promise.resolve(), authenticating = false;
const changed=()=>window.dispatchEvent(new Event('notepad-desktop-auth-changed'));
async function guardedAuth(provider,clientId,command,args){
 if(authenticating)throw Error('Another sign-in is already in progress.');
 const generation=epoch;authenticating=true;
 try{
  await clearing;
  if(generation!==epoch)throw Error('Account changed. Connect again.');
  const result=await call(command,args);
  if(generation!==epoch)throw Error('Account changed. Connect again.');
  credential={provider,clientId,stored:result.stored};changed();return result;
 }finally{authenticating=false;}
}

export const desktop = {
 info:{version:'0.1.3',portable:false,googleClientId:null},
 googleClientKey(configured=''){return String(configured||'').trim()||this.info.googleClientId||'';},
 isBundledGoogle(clientId){return !!this.info.googleClientId&&clientId===this.info.googleClientId;},
 async init(){this.info=await call('desktop_info');document.body.dataset.desktop='true';document.body.dataset.portable=String(this.info.portable);const name=document.getElementById?.('desktopWindowName');if(name)name.textContent=this.info.portable?'Notepad (Portable)':'Notepad';},
 async read(){const data=await call('desktop_read');return data===null?null:JSON.parse(data);},
 write(notebook){return call('desktop_write',{notebook:JSON.stringify(notebook)});},
 open(url){return call('desktop_open_url',{url});},
 async saveBlob(blob,name){
  if(blob.size>192_000_000)throw Error('Export exceeds 192 MB.');
  const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return call('desktop_save_file',{name,data:btoa(binary)});
 },
 hasStoredAuth(provider,id){return credential?.provider===provider&&credential?.clientId===id&&credential.stored===true;},
 restoreStored(provider,clientId){
  if(!['google','dropbox'].includes(provider)||!clientId)return;
  const generation=epoch;
  clearing.then(()=>call('desktop_auth_present',{provider,clientId})).then(stored=>{
   if(epoch===generation){credential={provider,clientId,stored};changed();}
  }).catch(()=>{});
 },
 clearAuth(){
  epoch++;credential=null;
  clearing=clearing.catch(()=>{}).then(()=>call('desktop_clear_auth')).catch(e=>{window.dispatchEvent(new CustomEvent('notepad-desktop-error',{detail:e.message}));});
 },
 google(clientId,clientSecret,verifier,challenge,csrfState){
  return guardedAuth('google',clientId,'desktop_google_auth',{clientId,clientSecret,verifier,challenge,csrfState});
 },
 dropbox(clientId,code,verifier){
  return guardedAuth('dropbox',clientId,'desktop_dropbox_auth',{clientId,code,verifier});
 },
 refresh(provider,clientId){
  return guardedAuth(provider,clientId,'desktop_refresh_auth',{provider,clientId});
 },
 finishClose(){return call('desktop_finish_close');},
 async checkUpdates(){
  const response=await fetch('https://api.github.com/repos/ykimran/Notepad/releases?per_page=100',{headers:{Accept:'application/vnd.github+json'}});
  if(!response.ok)throw Error('Could not check GitHub.');
  const list=await response.json(),version=s=>s.split('.').map(Number),compare=(a,b)=>{
   const av=version(a),bv=version(b);for(let i=0;i<3;i++){const d=(av[i]||0)-(bv[i]||0);if(d)return d;}return 0;
  };
  const release=list.filter(r=>!r.draft&&/^desktop-v\d+\.\d+\.\d+$/.test(r.tag_name)&&r.assets?.some(a=>a.name==='Notepad-'+r.tag_name.slice(9)+'-windows-x64-setup.exe'||a.name==='Notepad-'+r.tag_name.slice(9)+'-windows-x64-portable.exe')).sort((a,b)=>compare(b.tag_name.slice(9),a.tag_name.slice(9)))[0];
  if(!release||compare(release.tag_name.slice(9),this.info.version)<=0)return null;
  return {version:release.tag_name.slice(9),url:'https://github.com/ykimran/Notepad/releases/tag/'+release.tag_name};
 }
};

