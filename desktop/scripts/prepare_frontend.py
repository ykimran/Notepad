"""Generate the Windows frontend from the Android/PWA editor without modifying dist."""
from pathlib import Path
import shutil

desktop = Path(__file__).resolve().parents[1]
root = desktop.parent
out = desktop / "frontend"
if out.exists():
    shutil.rmtree(out)
shutil.copytree(root / "dist", out)
for path in (desktop / "ui").iterdir():
    shutil.copy2(path, out / path.name)

def replacement(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f"Expected one source anchor: {old[:90]!r}; got {text.count(old)}")
    return text.replace(old, new, 1)

def segment(text, start, end, new):
    a, b = text.index(start), text.index(end, text.index(start) + len(start))
    return text[:a] + new + text[b:]

p = out / "index.html"
s = p.read_text(encoding="utf-8")
s = replacement(s, '<link rel="stylesheet" href="./style.css">','<link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./desktop.css">')
# Desktop-only window chrome. Keep native Android HTML unchanged.
s = replacement(s, '<main id="main" data-view="list">', """<header id="desktopTitlebar" class="desktop-titlebar" aria-label="Window title bar">
  <div class="desktop-drag" data-tauri-drag-region>
    <img src="./icon-192.png" width="20" height="20" alt="" draggable="false" aria-hidden="true">
    <span id="desktopWindowName">Notepad</span>
  </div>
  <div class="desktop-window-controls">
    <button type="button" id="desktopMinimize" class="window-control" aria-label="Minimize" title="Minimize"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button>
    <button type="button" id="desktopMaximize" class="window-control" aria-label="Maximize" title="Maximize"><svg class="maximize-glyph" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="1"/></svg><svg class="restore-glyph" viewBox="0 0 24 24" aria-hidden="true" hidden><path d="M9 5V3h12v12h-2"/><rect x="3" y="9" width="12" height="12" rx="1"/></svg></button>
    <button type="button" id="desktopClose" class="window-control close-window" aria-label="Close" title="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-close"/></svg></button>
  </div>
</header>
<main id="main" data-view="list">""")
# Put desktop creation controls in the headings and offer a reversible sidebar toggle.
sidebar_icon='<svg class="sidebar-glyph sidebar-show" aria-hidden="true"></svg>'
sidebar_button=lambda id,label,expanded:f'<button id="{id}" class="icon-btn sidebar-toggle" aria-label="{label}" title="{label}" aria-controls="folders" aria-expanded="{expanded}">{sidebar_icon}</button>'
s=replacement(s,'<header class="topbar"><button id="foldersBack"', '<header class="topbar">'+sidebar_button("showFolders","Show folders","false")+'<button id="foldersBack"')
s=replacement(s,'<h1 id="heading">All Notes</h1>','<div class="pane-heading"><h1 id="heading">All Notes</h1><button id="desktopRefresh" type="button" class="icon-btn" aria-label="Sync now" title="Sync now"><svg aria-hidden="true"><use href="#i-refresh"/></svg></button><button id="newNote" class="icon-btn" aria-label="Create note" title="New note"><svg aria-hidden="true"><use href="#i-plus"/></svg></button></div>')
s=replacement(s,'<button id="newNote" class="compose" aria-label="Create note"><svg><use href="#i-plus"/></svg></button>','')
# Desktop-only Settings category; shortcut data is rendered from desktop.js.
s=replacement(s,'<button type="button" data-page="about">','<button type="button" data-page="shortcuts"><svg aria-hidden="true"><use href="#i-keyboard"/></svg><span>Keyboard shortcuts</span><svg class="settings-chevron" aria-hidden="true"><use href="#i-chevron"/></svg></button><button type="button" data-page="about">')
s=replacement(s,'<symbol id="i-edit"','<symbol id="i-keyboard" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 16h8"/></symbol><symbol id="i-edit"')
s=replacement(s,'<section class="settings-section" id="aboutSettings"', '<section class="settings-section" data-settings="shortcuts"><h3><svg aria-hidden="true"><use href="#i-keyboard"/></svg>Keyboard shortcuts</h3><dl id="desktopShortcutList" aria-label="Keyboard shortcuts"></dl><p class="muted">Shift + N works outside text fields.</p></section><section class="settings-section" id="aboutSettings"')
# No generic advanced-settings drawer: standard Google accounts need no developer settings.
# Keep manual configuration inline when Dropbox or a custom/unbundled Google client requires it.
s=replacement(s,'<details id="syncAdvanced" class="settings-details" hidden><summary>Account setup</summary>','<div id="syncAdvanced" class="settings-details" hidden>')
s=replacement(s,'<label>Provider<select id="provider">','<label hidden>Provider<select id="provider">')
s=replacement(s,'</details>\n</section>\n<section class="settings-section" data-settings="backup">','</div>\n</section>\n<section class="settings-section" data-settings="backup">')
s=replacement(s,'<aside id="folders" class="pane">','<div id="desktopFoldersFrame"><aside id="folders" class="pane">')
s=replacement(s,'</aside>\n<button id="drawerScrim"','</aside></div>\n<button id="drawerScrim"')
# Both splitters live in the existing grid; they disappear in the narrow layout.
s = replacement(s, '</main>', """  <div id="foldersDivider" class="pane-divider" role="separator" aria-label="Resize folders pane" aria-orientation="vertical" aria-controls="folders" tabindex="0"></div>
  <div id="notesDivider" class="pane-divider" role="separator" aria-label="Resize notes pane" aria-orientation="vertical" aria-controls="list" tabindex="0"></div>
</main>""")
s = replacement(s, '<script type="module" src="./app.js"></script>', '<script type="module" src="./window-chrome.js"></script><script type="module" src="./app.js"></script>')
s = replacement(s, '<div id="cloudSetup" class="muted"></div>', '<label id="desktopSecretLabel" hidden>Desktop client secret<input id="desktopGoogleSecret" type="password" autocomplete="off" spellcheck="false"></label><div id="cloudSetup" class="muted"></div>')
# The current About text describes both platforms and includes the source link. Keep it shared.
import json, re
version = json.loads((desktop/'package.json').read_text())['version']
s = re.sub(r'(id="(?:aboutVersion|whatsNewVersion)"[^>]*>Version )[^<]+', lambda m: m[1]+version, s)
# The Windows desktop instance, not the installable web version.
s = replacement(s, '<button id="install" class="settings-pill">Install app</button>', '<button id="install" class="settings-pill" hidden>Install app</button>')
p.write_text(s, encoding="utf-8")

p = out / "cloud.js"
s = "import {desktop} from './desktop.js';\n" + p.read_text(encoding="utf-8")
s = replacement(s, "JSON.parse(window.MementoNative.configuration()):{}", "JSON.parse(window.MementoNative.configuration()):desktop.info")
# Replace entire function to avoid unreachable native-only code and comments.
s = segment(s, "export async function refreshNativeAuth(", "\n\nexport const connected", "export async function refreshNativeAuth(provider,key,staleToken=''){if(connected(provider)&&!staleToken)return true;const generation=authGeneration;let result;try{result=await desktop.refresh(provider,key);}catch(e){if(generation===authGeneration&&e.message==='Cloud authorization expired. Reconnect in Settings.'){forgetAccess();needsReconnect=true;}throw e;}if(generation!==authGeneration)throw Error('Cloud account changed.');acceptAuth(provider,key,result.token,result.expiresIn);return true;}")
s = replacement(s, "export const clearAuth=()=>{authGeneration++;", "export const clearAuth=()=>{desktop.clearAuth();authGeneration++;")
s = replacement(s, "try{sessionStorage.setItem('memento-auth',JSON.stringify(auth))}catch{}", "// Desktop access tokens remain in memory; refresh tokens use Windows credentials.")
s = replacement(s, "try{const a=JSON.parse(sessionStorage.getItem('memento-auth'));if(a?.expires>Date.now())auth=a;}catch{}", "sessionStorage.removeItem('memento-auth');")
s = replacement(s, "export function restoreAuth(provider,key){", "export function restoreAuth(provider,key){desktop.restoreStored(provider,key);")
s = segment(s, "export async function authorize(provider,key){", "export async function handleRedirect()", '''export async function authorize(provider,key){
 if(!key)throw Error('Enter your cloud app client ID first.');
 const verifier=random(),state=random(),challenge=b64url(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));
 if(provider==='google'){
  const field=document.getElementById('desktopGoogleSecret'),secret=field.value.trim();
  if(!secret&&!desktop.isBundledGoogle(key))throw Error('Enter the Google Desktop OAuth client secret in Account & sync.');
  field.value='';
  const result=await desktop.google(key,secret,verifier,challenge,state);
  acceptAuth(provider,key,result.token,result.expiresIn);return;
 }
 if(provider!=='dropbox')throw Error('Choose a cloud provider.');
 sessionStorage.setItem('memento-pkce',JSON.stringify({verifier,state,key,redirect:null}));
 const params=new URLSearchParams({client_id:key,response_type:'code',state,code_challenge:challenge,code_challenge_method:'S256',token_access_type:'offline',scope:'files.content.read files.content.write files.metadata.read'});
 await desktop.open('https://www.dropbox.com/oauth2/authorize?'+params);
 throw Error('Finish Dropbox permission in your browser, then tap Enter Dropbox code.');
}
export function pendingDropboxCode(){try{return !!JSON.parse(sessionStorage.getItem('memento-pkce')||'null')?.verifier}catch{return false}}
export async function completeDropboxCode(code){
 const pending=JSON.parse(sessionStorage.getItem('memento-pkce')||'null');
 if(!pending||pending.redirect!==null)throw Error('Start Dropbox sign-in first.');
 const result=await desktop.dropbox(pending.key,code.trim(),pending.verifier);
 acceptAuth('dropbox',pending.key,result.token,result.expiresIn);
 sessionStorage.removeItem('memento-pkce');return true;
}
''')
# Drop browser redirect handling, unnecessary in the Tauri shell.
s = segment(s, 'export async function handleRedirect(){','let refreshInFlight=', 'export async function handleRedirect(){return false;}\n')
# Recovery keys are uploaded inside the native vault, not exposed via sync IPC.
s=replacement(s,"async function cloudWriteNamed(provider,name,data,files){", """export async function cloudWriteDesktopNoteRecovery(provider,id,salt){
 if(!connected(provider))throw Error('Connect your account first.');
 const generation=authGeneration,key=auth.key;
 const uploaded=await desktop.syncNoteRecovery(provider,id,salt,auth.token);
 if(generation!==authGeneration||auth?.provider!==provider||auth?.key!==key)throw Error('Cloud account changed. Sync canceled.');
 return uploaded;
}
async function cloudWriteNamed(provider,name,data,files){""")
p.write_text(s,encoding="utf-8")

p=out/"app.js"
s="import {desktop} from './desktop.js';\n"+p.read_text(encoding="utf-8")
s=segment(s,'function putState(next){','// Serialize database writes', '''function putState(next){return desktop.write(next);}
function openDb(){return desktop.init();}
function readDb(){return desktop.read();}
''')
s=replacement(s,"function downloadData(data,name){if(nativeAvailable()", "function downloadData(data,name){if(data.startsWith('data:')){fetch(data).then(r=>r.blob()).then(blob=>downloadBlob(blob,name)).catch(()=>toast('Could not save attachment'));return;}if(nativeAvailable()")
s=segment(s,"async function downloadBlob(blob,name){","// Export a separate plaintext snapshot",'''async function downloadBlob(blob,name){try{if(await desktop.saveBlob(blob,name))toast('File saved');}catch(e){toast('Export failed: '+e.message);}}
''')
s=replacement(s,"else window.open(href,'_blank','noopener,noreferrer');","else desktop.open(href).catch(e=>toast(e.message));")
s=replacement(s,"$('bugReport').onclick=e=>{\n if(nativeAvailable()&&window.MementoNative.reportBug){e.preventDefault();window.MementoNative.reportBug();return;}\n e.currentTarget.href='mailto:notepad.support@gmail.com?subject='+encodeURIComponent('Notepad – Bug report')+'&body='+encodeURIComponent('Version: '+installedVersion()+'\\nPlatform: Web\\n\\nDescribe the issue:\\n');\n};","$('bugReport').onclick=e=>{e.preventDefault();desktop.reportBug().catch(err=>toast(err.message));};")
s=replacement(s,"$('developerWebsite').onclick=e=>{if(nativeAvailable()&&window.MementoNative.openNoteLink){e.preventDefault();window.MementoNative.openNoteLink('https://ykimran.github.io');}};","$('developerWebsite').onclick=e=>{e.preventDefault();desktop.open('https://ykimran.github.io').catch(e=>toast(e.message));};")
s=replacement(s,"for(const id of ['notepadWebsite','privacyWebsite','sourceWebsite'])$(id).onclick=e=>{if(nativeAvailable()&&window.MementoNative.openNoteLink){e.preventDefault();window.MementoNative.openNoteLink(e.currentTarget.href);}};","for(const id of ['notepadWebsite','privacyWebsite','sourceWebsite'])$(id).onclick=e=>{e.preventDefault();desktop.open(e.currentTarget.href).catch(err=>toast(err.message));};")
# Use native Windows Hello for encrypted notes, retaining Android's shared recovery format.
s=replacement(s,"cloudWrite,cloudWriteRecovery,","cloudWrite,cloudWriteRecovery,cloudWriteDesktopNoteRecovery,")
s=segment(s,"// Android biometrics authenticate the portable encrypted note key.","async function accountRecovery(note){",'''// Windows Hello authenticates the portable encrypted note key.
const nativeNoteLock=()=>true,nativeAccountRecovery=()=>true;
let nativeUnlockRequest=null;
async function nativeUnlock(method,id,salt,secret){
 if(nativeUnlockRequest||desktopFolderAuthPending)return {status:'cancel'};
 if(method!=='enrollNoteUnlock'&&method!=='unlockNote')return {status:'error'};
 nativeUnlockRequest={id,salt};desktopFolderAuthPending=true;
 try{
  const result=await desktop.authenticateNote(method==='enrollNoteUnlock'?'enroll':'unlock',id,salt,secret);
  return result;
 }catch(e){toast(e.message||'Windows Hello authentication failed.');return {status:'error'};}
 finally{nativeUnlockRequest=null;desktopFolderAuthPending=false;}
}
function forgetNativeUnlock(id,salt){void desktop.forgetNoteUnlock(id,salt).catch(()=>{});}
async function rememberLegacyRecovery(){} // Legacy passwords are converted on successful enrollment.
''')
s=replacement(s,"nativeNoteLock()&&window.MementoNative.hasNoteUnlock(note.id,note.value.lock.salt)","await desktop.hasNoteUnlock(note.id,note.value.lock.salt)")
s=s.replace("Set up a fingerprint in Android Settings first.","Set up Windows Hello (PIN or fingerprint) in Windows Settings first.").replace("Fingerprint authentication failed. Try again.","Windows Hello authentication failed. Try again.").replace("Could not set fingerprint lock.","Could not set Windows Hello lock.")
s=replacement(s,"   if(!nativeAccountRecovery())throw Error('Update the Android app to use account recovery.');","")
s=replacement(s,"    if(known.has(name)||!window.MementoNative.hasNoteRecovery(n.id,salt))continue;\n    const token=window.MementoNative.noteRecoveryForSync(n.id,salt);\n    if(!isRecoveryKey(token))throw Error('Could not read a local recovery key.');\n    await cloudWriteRecovery(p,salt,token,files);known.add(name);","    if(known.has(name))continue;\n    if(await cloudWriteDesktopNoteRecovery(p,n.id,salt))known.add(name);\n    verify();")

# Windows folder protection uses the OS consent dialog, not Android's biometric vault.
s=segment(s,"async function authenticateFolder(purpose='open'){","function allFolders()",'''let desktopFolderAuthPending=false;
async function authenticateFolder(purpose='open'){
 if(desktopFolderAuthPending)return false;
 desktopFolderAuthPending=true;
 try{
  const status=await desktop.authenticateFolder(purpose);
  // Native Windows activation is checked after Windows Hello returns Verified.
  // Document focus is unreliable while the WebView restores keyboard focus.
  if(status==='verified')return true;
  if(status==='inactive'){toast('Return to Notepad and try again.');return false;}
  if(status==='unavailable')toast('Windows Hello is unavailable. Set up a PIN or biometrics in Windows 11 Settings → Accounts → Sign-in options.');
  else if(status==='busy')toast('Windows Hello is busy. Try again.');
  else if(status!=='canceled')toast('Identity verification failed. Try again.');
  return false;
 }catch(e){toast(e.message||'Windows authentication failed.');return false;}
 finally{desktopFolderAuthPending=false;}
}
''')
assert s.count("if(nativeAvailable()&&window.MementoNative.authenticateFolder)items.push(")==2
s=s.replace("if(nativeAvailable()&&window.MementoNative.authenticateFolder)items.push(","items.push(")
s=replacement(s,"if(!startupReady||!nativeAvailable()||!state||!foreground()", "if(!startupReady||!state||!foreground()")
s=replacement(s,"function showSettings(){$('aboutVersion').textContent","function showSettings(){$('checkUpdate').hidden=false;$('install').hidden=true;$('installHint').hidden=true;$('aboutVersion').textContent")
s=replacement(s,"function hasStoredAuth(p){","function hasStoredAuth(p){return desktop.hasStoredAuth(p,state?.prefs?.[p]);\n")
s=segment(s,"function hasStoredAuth(p){","function canSync()", "function hasStoredAuth(p){return desktop.hasStoredAuth(p,state?.prefs?.[p]);}\n")
s=segment(s,"function updateCloudPanel(){","function resetCloudReceipts()",'''function desktopGoogleFieldVisibility(){
 const p=state.prefs.provider,key=desktop.googleClientKey($('clientKey').value);
 $('desktopSecretLabel').hidden=p!=='google'||desktop.isBundledGoogle(key);
}
function updateCloudPanel(){
 const p=state.prefs.provider;
 $('cloudConfig').hidden=p==='none';$('cloudAdvanced').hidden=p==='none';$('desktopGoogleSecret').value='';
 if(p==='none'){desktopGoogleFieldVisibility();syncUI();return;}
 $('keyLabel').hidden=false;
 $('keyLabel').firstChild.textContent=p==='google'?(desktop.info.googleClientId?'Google OAuth client ID (optional override)':'Google Desktop OAuth client ID'):'Dropbox app key';
 $('clientKey').value=p==='google'?desktop.googleClientKey(state.prefs[p]):state.prefs[p]||'';
 desktopGoogleFieldVisibility();
 const setup=$('cloudSetup');setup.replaceChildren();
 const details=el('details');details.append(el('summary','',p==='google'&&desktop.info.googleClientId?'Manual OAuth configuration':'One-time account setup'));
 const googleHelp=desktop.info.googleClientId?'Google sign-in is built in. Normally just choose Continue with Google. Only enter a different Desktop OAuth client ID and secret if you manage an alternative Google Cloud project. Clear the client ID to return to the built-in client.':'In the same Google Cloud project used by Android, enable Drive API and create a Desktop app OAuth client. Enter that client ID and secret above. Sign-in opens your system browser.';
 details.append(el('p','',p==='google'?googleHelp:'Use the same Dropbox App folder app key as Android, with files.content.read, files.content.write and files.metadata.read scopes. Sign-in opens your browser and gives you an authorization code.'));
 const link=el('a','',p==='google'?'Google Cloud Console':'Dropbox App Console');link.href=p==='google'?'https://console.cloud.google.com/apis/credentials':'https://www.dropbox.com/developers/apps';
 link.onclick=e=>{e.preventDefault();desktop.open(link.href).catch(e=>toast(e.message));};
 details.append(link);setup.append(details);
 if(desktop.info.portable)setup.append(el('p','muted','Portable mode: authorization is saved in Windows Credential Manager for this notebook on this PC, never inside the portable folder.'));
 syncUI();
}
''')
# Windows icon actions use mouse-hover labels rather than touch holds.
s=segment(s,"function bindIconHold(button,label,action){","function showMenu(title,items", """function bindIconHold(button,label,action){
 let timer=0;
 const cancel=()=>{clearTimeout(timer);timer=0;clearMenuTip();};
 const show=()=>{if(!menu.open||menuClosing)return;clearMenuTip();const tip=$('menuTip');tip.textContent=label;tip.hidden=false;};
 button.addEventListener('pointerenter',e=>{if(e.pointerType==='touch')return;cancel();timer=setTimeout(show,300);});
 button.addEventListener('pointerleave',cancel);
 button.addEventListener('pointercancel',cancel);
 button.addEventListener('focus',()=>{if(button.matches(':focus-visible'))show();});
 button.addEventListener('blur',cancel);
 button.addEventListener('contextmenu',e=>{e.preventDefault();show();});
 button.onclick=()=>{cancel();action();};
}
""")
# Desktop narrow layout keeps the existing drawer interaction; selection still has a cancel button.
# Use inline setup only when the current provider actually needs developer credentials.
s=replacement(s,"$('cloudConfig').hidden=p==='none';$('cloudAdvanced').hidden=p==='none';$('desktopGoogleSecret').value='';","$('cloudConfig').hidden=p==='none';$('cloudAdvanced').hidden=p==='none';$('desktopGoogleSecret').value='';\n const manual=p==='dropbox'||p==='google'&&!desktop.isBundledGoogle(desktop.googleClientKey(state.prefs.google));$('syncAdvanced').hidden=!manual;")
s=replacement(s,"$('syncAdvanced').open=false;","")
# Only the desktop generator changes account-selection behavior.
s=replacement(s,"$('clientKey').onchange=()=>{const p=state.prefs.provider;if(p==='none')return;clearAuth();resetCloudReceipts();state.prefs[p]=$('clientKey').value.trim();save();syncUI();};",'''$('clientKey').oninput=()=>desktopGoogleFieldVisibility();
$('clientKey').onchange=()=>{const p=state.prefs.provider;if(p==='none')return;const next=p==='google'?desktop.googleClientKey($('clientKey').value):$('clientKey').value.trim();$('clientKey').value=next;desktopGoogleFieldVisibility();if(next===state.prefs[p])return;clearAuth();resetCloudReceipts();state.prefs[p]=next;save();syncUI();};''')
s=replacement(s,"const p=state.prefs.provider,cfg=nativeConfig(),key=nativeAvailable()&&p==='google'?'native-google':nativeAvailable()&&p==='dropbox'&&cfg.dropboxKey?cfg.dropboxKey:$('clientKey').value.trim();","const p=state.prefs.provider,key=p==='google'?desktop.googleClientKey($('clientKey').value):$('clientKey').value.trim();")
s=replacement(s,"if(!key){$('syncAdvanced').hidden=false;$('syncAdvanced').open=true;toast('Complete the account setup below.');return;}try","if(!key||p==='google'&&!desktop.isBundledGoogle(key)&&!$('desktopGoogleSecret').value.trim()){$('syncAdvanced').hidden=false;toast('Complete the account setup below.');return;}try")
s=replacement(s,"const c=nativeConfig();if(nativeAvailable()&&(p==='google'&&c.google!==false||p==='dropbox'&&c.dropboxKey)||state.prefs[p])connectProvider();","if(p==='google'&&desktop.googleClientKey(state.prefs.google)||state.prefs[p])connectProvider();else $('syncAdvanced').hidden=false;")
s=replacement(s,"$('connect').textContent=saved?'Reconnect':'Connect';","$('connect').textContent=p==='google'&&desktop.isBundledGoogle(desktop.googleClientKey(state.prefs.google))?(saved?'Reconnect to Google':'Continue with Google'):(saved?'Reconnect':'Connect');")

s=replacement(s,"if(!nativeAvailable()&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{console.warn('Offline installation unavailable');});","/* Windows uses bundled offline assets and native storage; no service worker. */")
s=segment(s,"function startAutomaticUpdateCheck(){","$('checkUpdate').onclick=", "function startAutomaticUpdateCheck(){void startDesktopAutomaticUpdateCheck();}\n")
s=segment(s,"$('checkUpdate').onclick=()=>{","// Keep the existing settings inputs",'''let desktopUpdating=false,nextDesktopUpdate=null,desktopUpdateReady=false;
async function startDesktopAutomaticUpdateCheck(){
 if(updateCheckStarted||desktopUpdating||!startupReady||!foreground())return;
 updateCheckStarted=true;desktopUpdating=true;
 try{
  nextDesktopUpdate=await desktop.checkUpdates();
  if(nextDesktopUpdate){
   ($('checkUpdate').querySelector?.('span')||$('checkUpdate')).textContent='Download update';
   window.mementoUpdateStatus('Version '+nextDesktopUpdate.version+' available.',false);
   window.mementoUpdateAvailable(nextDesktopUpdate.version);
  }
 }catch{}finally{desktopUpdating=false;}
}

$('checkUpdate').onclick=async()=>{
 if(desktopUpdating||desktopClosing)return;dismissUpdateOffer();desktopUpdating=true;
 const button=$('checkUpdate');
 try{
  if(!nextDesktopUpdate){
   window.mementoUpdateStatus('Checking for updates…',true);
   nextDesktopUpdate=await desktop.checkUpdates();
   if(!nextDesktopUpdate){window.mementoUpdateStatus('You have the latest version.',false);return;}
   (button.querySelector?.('span')||button).textContent='Download update';
   window.mementoUpdateStatus('Version '+nextDesktopUpdate.version+' available.',false);
   return;
  }
  if(!desktopUpdateReady){
   window.mementoUpdateStatus('Downloading update…',true);
   await desktop.downloadUpdate(nextDesktopUpdate.version,p=>window.mementoUpdateStatus('Downloading · '+Math.floor(p.received*100/p.total)+'%',true));
   desktopUpdateReady=true;(button.querySelector?.('span')||button).textContent='Install and restart';
   window.mementoUpdateStatus('Update verified. Your notes will be kept.',false);
   return;
  }
  desktopClosing=true;
  window.mementoUpdateStatus('Saving and installing update…',true);
  if(state&&!await flushDraft())throw Error('Could not save your note.');
  await queue;
  await desktop.installUpdate();
 }catch(e){desktopClosing=false;window.mementoUpdateStatus(e.message||'Update failed. Try again.',false);}
 finally{desktopUpdating=false;}
};
''')
# An explicit first sync waits for the user's return from the browser, even
# when periodic sync is disabled. The app remains local-first.
s=replacement(s,"await authorize(p,key);await saving;syncUI();await sync();","await authorize(p,key);await saving;syncUI();if(foreground())await sync();else desktopSyncOnFocus=true;")
s=replacement(s,"function updateToolbarVisibility(){","function updateToolbarVisibility(){")
s=replacement(s,"const mobileKeyboard=(nativeAvailable()&&!!nativeConfig().packageName)||matchMedia('(pointer:coarse) and (max-width:850px)').matches;","const mobileKeyboard=false;")
s=replacement(s,"if(!pickingAttachment&&relockFolder())","if(!pickingAttachment&&!desktopFolderAuthPending&&relockFolder())")
# Native account/disk bridge is never installed on desktop. Keep all Android code out of the generated active paths.
s=replacement(s,"\ninit();",'''let desktopSyncOnFocus=false;
window.addEventListener('notepad-desktop-auth-changed',()=>{if(state){syncUI();scheduleSync();}});
window.addEventListener('notepad-desktop-error',e=>toast(e.detail||'Desktop operation failed'));
desktop.bindSettingsBack(()=>{if(photoViewer.open){closePhoto();return true;}if(!settings.open)return false;if(settingsPage)openSettingsPage('');else settings.close();return true;});
window.addEventListener('focus',()=>{nativeForeground=true;if(state){updateGoogleAccountEmail();if(desktopSyncOnFocus){desktopSyncOnFocus=false;sync();}else scheduleSync();scheduleBackupCheck();maybeOfferUpdate();startAutomaticUpdateCheck();}});
window.addEventListener('blur',()=>{nativeForeground=false;cancelSyncTimers();});
window.notepadNativeFocusChanged=active=>{
 if(!active&&state&&!pickingAttachment&&!desktopFolderAuthPending){
  if(relockFolder())return;
  if(unlocked&&!navigating){
   dismissEditorOverlays();$('editing').hidden=true;
   leaveEditor('list').then(ok=>{if(selected&&unlocked&&foreground())$('editing').hidden=false;});
  }
 }
};
document.addEventListener('click',e=>{
 const link=e.target.closest?.('a[href]');
 if(link && !editor.contains(link) && safeExternalUrl(link.href) && !e.defaultPrevented){e.preventDefault();desktop.open(link.href).catch(err=>toast(err.message));}
});
desktop.bindShortcuts({
 newNote:()=>{if(!selectionMode)createNote();},
 newFolder:()=>{if(!selectionMode)flushDraft().then(ok=>{if(ok)makeFolder();});},
 search:async()=>{if(smallScreen.matches&&$('main').dataset.view!=='list')await leaveEditor('list');$('search').focus();$('search').select();},
 save:()=>flushDraft().then(ok=>{if(ok)toast('Note saved');}),
 settings:()=>flushDraft().then(ok=>{if(ok)showSettings();}),
 sidebar:()=>{if(selectionMode)return;if(smallScreen.matches){if($('main').dataset.view==='folders')view('list');else leaveEditor('folders');}else ($('main').classList.contains('folders-collapsed')?$('showFolders'):$('hideFolders')).click();}
},()=>!!state&&!navigating&&!document.querySelector('dialog[open]'));
let desktopClosing=false;
window.notepadPrepareClose=async()=>{
 if(desktopClosing)return;desktopClosing=true;
 try{if(state&&!await flushDraft())throw Error('Could not save your note.');await queue;await desktop.finishClose();}
 catch(e){toast(e.message||'Could not close safely.');desktopClosing=false;}
};
init();''')
p.write_text(s, encoding="utf-8")
print("Desktop frontend generated.")

