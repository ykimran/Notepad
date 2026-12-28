import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
globalThis.document={body:{dataset:{}},addEventListener(){},getElementById(){return null}};
let db=null;
let saved=false;
let commands=[];
globalThis.window={__TAURI__:{core:{invoke:async(name,args={})=>{
 commands.push([name,args]);
 if(name==='desktop_info')return {version:'0.20.0',portable:true,googleClientId:'test-bundled.apps.googleusercontent.com'};
 if(name==='desktop_read')return db;
 if(name==='desktop_write'){db=args.notebook;return;}
 if(name==='desktop_save_file'){saved=true;return true}
 if(name==='desktop_auth_present')return true;
 if(name==='desktop_google_auth')return {token:'test-token',expiresIn:3600,stored:true};
 if(name==='desktop_clear_auth')return;
 throw Error('Unexpected command '+name);
}}},dispatchEvent(){}};
const {desktop,bindScrollIndicators,bindToolbarWheel,fitPaneWidths,resizePaneWidth,bindPaneResize,bindFolderToggle,wideSidebar,bindSettingsMouseBack,desktopShortcut,keyboardShortcuts,bindDesktopShortcuts,bindContextMenus}=await import('../frontend/desktop.js');
await desktop.init();assert.equal(document.body.dataset.portable,'true');assert.equal(await desktop.read(),null);
await desktop.write({schema:1,device:'test',prefs:{},records:{id:{kind:'note'}}});
assert.equal((await desktop.read()).records.id.kind,'note');
await desktop.saveBlob(new Blob(['notepad']),'backup.txt');assert.equal(saved,true);
let result=await desktop.google('test-id','test-secret','v','c','s');assert.equal(result.token,'test-token');
assert.equal(desktop.hasStoredAuth('google','test-id'),true);desktop.clearAuth();assert.equal(desktop.hasStoredAuth('google','test-id'),false);
const bundled='test-bundled.apps.googleusercontent.com';
assert.equal(desktop.googleClientKey(''),bundled);
assert.equal(desktop.googleClientKey('other-id'),'other-id');
assert.equal(desktop.isBundledGoogle(bundled),true);
assert.equal(desktop.isBundledGoogle('other-id'),false);
let field={value:''},accepted=null;
const cloud=readFileSync(new URL('../frontend/cloud.js',import.meta.url),'utf8');
const source=cloud.slice(cloud.indexOf('export async function authorize(provider,key){'),cloud.indexOf('export function pendingDropboxCode()')).replace('export async function','async function');
const authContext=vm.createContext({
 desktop, random:()=> 'test-state', b64url:bytes=>Buffer.from(bytes).toString('base64url'), crypto:webcrypto, enc:new TextEncoder(),
 document:{getElementById:()=>field}, acceptAuth:(provider,key,token,expiresIn)=>{accepted={provider,key,token,expiresIn};},
 sessionStorage:{setItem(){}},URLSearchParams
});
vm.runInContext(source,authContext);
await authContext.authorize('google',bundled);
assert.equal(accepted.key,bundled);
const nativeCall=commands.filter(c=>c[0]==='desktop_google_auth').at(-1)[1];
assert.equal(nativeCall.clientId,bundled);
assert.equal(nativeCall.clientSecret,''); // Native Rust only resolves the bundled secret.
await assert.rejects(authContext.authorize('google','other-id'),/client secret/);
field.value='custom-test-secret';
await authContext.authorize('google','other-id');
assert.equal(field.value,'');
assert.equal(commands.filter(c=>c[0]==='desktop_google_auth').at(-1)[1].clientSecret,'custom-test-secret');
assert.equal(desktop.hasStoredAuth('google','other-id'),true);
desktop.clearAuth();
const configured=desktop.info.googleClientId;
desktop.info.googleClientId=null;
assert.equal(desktop.googleClientKey(''),'');
assert.equal(desktop.isBundledGoogle(bundled),false);
desktop.info.googleClientId=configured;
console.log('PASS one-click bundled Google OAuth, manual fallback, and matching credential keys');

const app=readFileSync(new URL('../frontend/app.js',import.meta.url),'utf8');
assert.match(app,/function readDb\(\)\{return desktop.read\(\);\}/);
assert.doesNotMatch(app,/Unlock it on Android|items\.splice\(2,1\)/);
assert.match(app,/desktop.authenticateNote/);
assert.match(app,/await desktop.hasNoteUnlock/);
assert.match(app,/cloudWriteDesktopNoteRecovery\(p,n.id,salt\)/);
assert.doesNotMatch(app,/window.MementoNative.noteRecoveryForSync\(n.id,salt\)/);
assert.match(app,/window\.notepadPrepareClose=async/);
assert.doesNotMatch(app,/navigator\.serviceWorker\.register/);
assert.match(app,/desktop\.googleClientKey\(state\.prefs\.google\)/);
assert.match(app,/Continue with Google/);
console.log('PASS desktop SQLite bridge, save dialog bridge, credential state, close and protected-note safeguards');

const {bindWindowChrome}=await import('../frontend/window-chrome.js');
function mockControl(){
 return {listeners:{},attributes:{},addEventListener(type,handler){this.listeners[type]=handler},setAttribute(key,value){this.attributes[key]=value},toggleAttribute(key,hidden){this.attributes[key]=!!hidden}};
}
const min=mockControl(),max=mockControl(),close=mockControl(),maxIcon=mockControl(),restoreIcon=mockControl();
max.querySelector=selector=>selector==='.maximize-glyph'?maxIcon:restoreIcon;
let maximized=false;const interactions=[];
bindWindowChrome({
 minimize:async()=>interactions.push('minimize'),
 toggleMaximize:async()=>{interactions.push('toggle');maximized=!maximized},
 close:async()=>interactions.push('close'),
 isMaximized:async()=>maximized,
 onResized:async()=>()=>{},
},{getElementById:id=>({desktopMinimize:min,desktopMaximize:max,desktopClose:close})[id]},error=>{throw error});
const tick=()=>new Promise(r=>setTimeout(r,0));
await tick();assert.equal(max.attributes['aria-label'],'Maximize');
min.listeners.click();max.listeners.click();await tick();assert.equal(max.attributes['aria-label'],'Restore');assert.equal(restoreIcon.attributes.hidden,false);
max.listeners.click();await tick();assert.equal(max.attributes['aria-label'],'Maximize');close.listeners.click();await tick();
assert.deepEqual(interactions,['minimize','toggle','toggle','close']);
const html=readFileSync(new URL('../frontend/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../frontend/desktop.css',import.meta.url),'utf8');
assert.match(html,/id="desktopTitlebar"/);assert.match(html,/data-tauri-drag-region/);assert.match(css,/height:calc\(calc\(100dvh \/ var\(--app-zoom,1\)\) - var\(--desktop-titlebar-height\)\)/);
console.log('PASS themed titlebar markup, window controls, maximize and restore labels');


const scheduled=new Map();let serial=0,scrollHandler;
const fakeTimers={setTimeout(fn,delay){assert.equal(delay,750);scheduled.set(++serial,fn);return serial;},clearTimeout(id){scheduled.delete(id);}};
const scrollDoc={addEventListener(name,handler,options){assert.equal(name,'scroll');assert.deepEqual(options,{capture:true,passive:true});scrollHandler=handler;}};
const region=()=>{const classes=new Set();return {classes,classList:{add:c=>classes.add(c),remove:c=>classes.delete(c)}};};
const a=region(),b=region();bindScrollIndicators(scrollDoc,fakeTimers);
scrollHandler({target:a});assert.equal(a.classes.has('scroll-active'),true);
scrollHandler({target:a});assert.equal(scheduled.size,1);
scrollHandler({target:b});assert.equal(scheduled.size,2);
for(const [id,fn] of [...scheduled]){scheduled.delete(id);fn();}
assert.equal(a.classes.size+b.classes.size,0);
scrollHandler({target:{...region(),id:'toolScroll'}});assert.equal(scheduled.size,0);
assert.deepEqual(fitPaneWidths(1000,[225,300]),[225,300]);
const constrained=fitPaneWidths(851,[450,400]);
assert.equal(constrained[0]+constrained[1],531);
assert.ok(constrained[0]>=165&&constrained[1]>=220);
assert.deepEqual(resizePaneWidth(1000,[225,300],0,999),[380,300]);
assert.deepEqual(resizePaneWidth(1000,[225,300],1,100),[225,220]);
assert.deepEqual(fitPaneWidths(1600,[450,400]),[450,400]);
assert.match(html,/id="foldersDivider" class="pane-divider" role="separator"/);
assert.match(html,/id="notesDivider" class="pane-divider" role="separator"/);
console.log('PASS independent transient scrollbars and constrained desktop pane resizing');

const stored=new Map();
globalThis.localStorage={getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)};
let resize;
globalThis.ResizeObserver=class{constructor(callback){resize=callback;}observe(){}};
const handle=()=>({...mockControl(),...region(),focus(){},setPointerCapture(id){this.captured=id;}});
const handles=[handle(),handle()],cssVars=new Map();
const grid={clientWidth:1200,style:{setProperty:(k,v)=>cssVars.set(k,v)}};
const doc={body:region(),getElementById:id=>({main:grid,foldersDivider:handles[0],notesDivider:handles[1]})[id]};
bindPaneResize(doc);
const gesture=(x)=>({button:0,isPrimary:true,pointerId:1,clientX:x,preventDefault(){}});
handles[0].listeners.pointerdown(gesture(225));handles[0].listeners.pointermove(gesture(325));
assert.equal(cssVars.get('--folders-width'),'325px');assert.equal(cssVars.get('--notes-width'),'300px');
handles[0].listeners.pointerup(gesture(325));assert.equal(doc.body.classes.size,0);
assert.deepEqual(JSON.parse(stored.get('notepad.desktop.paneWidths')),[325,300]);
handles[1].listeners.keydown({key:'ArrowRight',preventDefault(){}});
assert.equal(cssVars.get('--notes-width'),'308px');
grid.clientWidth=851;resize();assert.equal(parseInt(cssVars.get('--folders-width'))+parseInt(cssVars.get('--notes-width')),531);
grid.clientWidth=1200;resize();assert.equal(cssVars.get('--folders-width'),'325px');assert.equal(cssVars.get('--notes-width'),'308px');
handles[1].listeners.dblclick();assert.equal(cssVars.get('--notes-width'),'300px');
console.log('PASS pointer drag, persisted widths, keyboard resize, viewport clamping and reset');

const updateCode=app.slice(app.indexOf('let desktopUpdating=false,'),app.indexOf('// Keep the existing settings inputs'));
const updateButton={textContent:'Check for updates'},status=[],events=[];
let requireSave=true;
const updater=vm.createContext({
 $:()=>updateButton,state:{},queue:Promise.resolve(),
 desktopClosing:false,dismissUpdateOffer(){},flushDraft:async()=>{events.push('save');return requireSave;},
 window:{mementoUpdateStatus:(message,busy)=>status.push([message,busy])},
 desktop:{checkUpdates:async()=>({version:'0.21.0'}),downloadUpdate:async(v,callback)=>{assert.equal(v,'0.21.0');events.push('download');callback({received:50,total:100});},installUpdate:async()=>events.push('install')}
});
vm.runInContext(updateCode,updater);
await updateButton.onclick();assert.equal(updateButton.textContent,'Download update');assert.deepEqual(events,[]);
await updateButton.onclick();assert.equal(updateButton.textContent,'Install and restart');assert.deepEqual(events,['download']);
assert.ok(status.some(([text])=>text==='Downloading · 50%'));
requireSave=false;await updateButton.onclick();assert.deepEqual(events,['download','save']);
requireSave=true;await updateButton.onclick();assert.deepEqual(events,['download','save','save','install']);
assert.doesNotMatch(updateCode,/desktop\.open|confirm\(/);
console.log('PASS in-app updater check/download/verify/install and save-before-restart safeguards');

let wheelHandler;
const toolStrip={scrollWidth:900,clientWidth:300,scrollLeft:0};
const toolBar={addEventListener(type,handler,options){assert.equal(type,'wheel');assert.deepEqual(options,{passive:false});wheelHandler=handler}};
bindToolbarWheel({getElementById:id=>({tools:toolBar,toolScroll:toolStrip})[id]});
const wheel=(deltaY,deltaX=0,deltaMode=0,ctrlKey=false)=>{const e={deltaY,deltaX,deltaMode,ctrlKey,preventDefault(){this.prevented=true;}};wheelHandler(e);return e;};
assert.equal(wheel(120).prevented,true);assert.equal(toolStrip.scrollLeft,120);
wheel(-50);assert.equal(toolStrip.scrollLeft,70);
wheel(2,30);assert.equal(toolStrip.scrollLeft,100);
wheel(1,0,1);assert.equal(toolStrip.scrollLeft,116);
assert.equal(wheel(120,0,0,true).prevented,undefined);assert.equal(toolStrip.scrollLeft,116);
toolStrip.scrollWidth=300;assert.equal(wheel(120).prevented,undefined);assert.equal(toolStrip.scrollLeft,116);
console.log('PASS hovered formatting toolbar wheel scrolling, trackpad input, zoom and non-overflow behavior');

const folderAuthCode=app.slice(app.indexOf('let desktopFolderAuthPending=false;'),app.indexOf('function allFolders()'));
let answer='verified',focused=true,visibility='visible';
const notices=[];const requests=[];
const auth=vm.createContext({desktop:{authenticateFolder:async p=>{requests.push(p);return answer;}},document:{get visibilityState(){return visibility},hasFocus:()=>focused},toast:m=>notices.push(m),setTimeout:fn=>{fn();}});
vm.runInContext(folderAuthCode,auth);
assert.equal(await auth.authenticateFolder(),true);
assert.equal(await auth.authenticateFolder('lock'),true);
assert.deepEqual(requests,['open','lock']);
for(const denied of ['canceled','unavailable','busy','denied','unknown']){
 answer=denied;assert.equal(await auth.authenticateFolder('remove'),false);
}
assert.ok(notices.some(m=>m.includes('Windows Hello is unavailable')));
answer='verified';focused=false;assert.equal(await auth.authenticateFolder(),true);
focused=true;visibility='hidden';assert.equal(await auth.authenticateFolder(),true);
answer='inactive';assert.equal(await auth.authenticateFolder(),false);assert.ok(notices.includes('Return to Notepad and try again.'));answer='verified';
visibility='visible';assert.equal(await auth.authenticateFolder('export'),true);
assert.doesNotMatch(app,/Protected folder\. Unlock it on an Android device/);
assert.match(app,/items\.push\(\[locked\?'Unlock folder':'Lock folder'/);
assert.match(app,/!desktopFolderAuthPending\)\{[\s\S]*?if\(relockFolder\(\)\)return;/);
console.log('PASS Windows Hello folder grants only after successful foreground verification, lock/unlock/export routes, and relock on blur');

// Wide sidebar collapse preserves the actual notebook view and the original pane width.
const toggleClasses=new Set(),toggleEvents=[];
const toggleStyle={};const toggleMain={clientWidth:1200,style:{setProperty:(k,v)=>toggleStyle[k]=v},classList:{toggle:(c,on)=>on?toggleClasses.add(c):toggleClasses.delete(c),add:c=>toggleClasses.add(c),remove:c=>toggleClasses.delete(c)},dispatchEvent:e=>toggleEvents.push(e.type)};
const hideFolders={...mockControl(),focus(){}},showFolders={...mockControl(),focus(){}},frame={inert:false};
let drawerClosed=false;
const toggleDoc={getElementById:id=>({main:toggleMain,hideFolders,showFolders,desktopFoldersFrame:frame,drawerScrim:{click(){drawerClosed=true}}})[id]};
bindFolderToggle(toggleDoc,localStorage);
hideFolders.listeners.click();assert.equal(frame.inert,true);assert.equal(toggleClasses.has('folders-collapsed'),true);assert.equal(showFolders.attributes['aria-expanded'],'false');assert.equal(toggleStyle['--folder-track'],'0px');assert.equal(showFolders.hidden,false);
assert.equal(stored.get('notepad.desktop.foldersCollapsed'),'true');
assert.deepEqual(fitPaneWidths(900,[325,400],true),[325,400]);
assert.deepEqual(resizePaneWidth(900,[325,400],1,999,true),[325,580]);
showFolders.listeners.click();assert.equal(frame.inert,false);assert.equal(toggleClasses.has('folders-collapsed'),false);assert.equal(toggleStyle['--folder-track'],'var(--folders-width,225px)');assert.equal(showFolders.hidden,true);
toggleMain.clientWidth=700;hideFolders.listeners.click();assert.equal(drawerClosed,true);
assert.match(html,/<div class="pane-heading"><h1>Folders<\/h1><button id="folderAdd"/);
assert.match(html,/<div class="pane-heading"><h1 id="heading">All Notes<\/h1><button id="desktopRefresh"[^>]*aria-label="Sync now"[^>]*>[\s\S]*?<button id="newNote" class="icon-btn"/);
assert.doesNotMatch(html,/<summary>Advanced settings<\/summary>/);
assert.match(app,/syncAdvanced'\)\.hidden=!manual/);
assert.match(css,/main\.folders-collapsed #desktopFoldersFrame #folders/);
assert.match(css,/main\.folders-transitioning\{transition:grid-template-columns var\(--motion-page\)/);
assert.match(css,/main\.folders-collapsed #desktopFoldersFrame\{pointer-events:none\}/);
assert.match(css,/grid-template-columns:var\(--folder-track,var\(--folders-width,225px\)\) var\(--notes-width,300px\)/);
assert.equal(wideSidebar({clientWidth:850.5}),true);
globalThis.matchMedia=()=>({matches:true});assert.equal(wideSidebar({clientWidth:851}),false);delete globalThis.matchMedia;
console.log('PASS collapsible sidebar, restored widths, header creation controls and simplified account settings');

// A settings mouse-Back goes up one level; Forward never navigates.
const mouseHandlers={},mouseSettings={open:true},mousePhoto={open:false};
let backs=0;
bindSettingsMouseBack({getElementById:id=>id==='settings'?mouseSettings:mousePhoto,addEventListener:(name,fn)=>mouseHandlers[name]=fn},()=>{if(mousePhoto.open){mousePhoto.open=false;return;}backs++;if(backs===2)mouseSettings.open=false;});
const mouseEvent=button=>({button,prevented:false,stopped:false,preventDefault(){this.prevented=true},stopPropagation(){this.stopped=true}});
let e=mouseEvent(4);mouseHandlers.pointerdown(e);assert.equal(backs,0);assert.equal(e.prevented,true);
e=mouseEvent(3);mouseHandlers.pointerdown(e);assert.equal(backs,1);assert.equal(e.prevented,true);
e=mouseEvent(3);mouseHandlers.pointerdown(e);assert.equal(backs,2);assert.equal(mouseSettings.open,false);
e=mouseEvent(3);mouseHandlers.auxclick(e);assert.equal(e.prevented,true);
e=mouseEvent(3);mouseHandlers.pointerdown(e);assert.equal(e.prevented,false);
mousePhoto.open=true;e=mouseEvent(3);mouseHandlers.pointerdown(e);assert.equal(mousePhoto.open,false);assert.equal(e.prevented,true);
console.log('PASS settings and preview mouse Back and no Forward navigation');

// Keybinding matching must not turn normal typing into navigation or create
// duplicate notes from repeats. Settings lists the same bound commands.
const keyEvent=(key,options={})=>({key,target:{closest:()=>null},...options});
assert.equal(desktopShortcut(keyEvent('N',{shiftKey:true})),'newNote');
assert.equal(desktopShortcut(keyEvent('N',{shiftKey:true,target:{closest:()=>({})}})),null);
assert.equal(desktopShortcut(keyEvent('N',{shiftKey:true,target:{isContentEditable:true}})),null);
assert.equal(desktopShortcut(keyEvent('n',{ctrlKey:true})),'newNote');
assert.equal(desktopShortcut(keyEvent('N',{ctrlKey:true,shiftKey:true})),'newFolder');
assert.equal(desktopShortcut(keyEvent('f',{ctrlKey:true})),'search');
assert.equal(desktopShortcut(keyEvent('s',{ctrlKey:true})),'save');
assert.equal(desktopShortcut(keyEvent(',',{ctrlKey:true})),'settings');
assert.equal(desktopShortcut(keyEvent('B',{ctrlKey:true,shiftKey:true})),'sidebar');
assert.equal(desktopShortcut(keyEvent('n',{ctrlKey:true,repeat:true})),null);
assert.equal(desktopShortcut(keyEvent('n',{ctrlKey:true,isComposing:true})),null);
assert.equal(desktopShortcut(keyEvent('f',{ctrlKey:true,altKey:true})),null);
assert.equal(desktopShortcut(keyEvent('F',{ctrlKey:true,shiftKey:true})),null);
const shortcutHandlers={},shortcutRows=[];
const node=()=>({children:[],append(...children){this.children.push(...children);}});
let modal=false,created=0,prevented=0;
bindDesktopShortcuts({getElementById:()=>({replaceChildren(...rows){shortcutRows.push(...rows)}}),createElement:node,addEventListener:(type,fn)=>shortcutHandlers[type]=fn},{newNote:()=>created++},()=>!modal);
assert.equal(shortcutRows.length,keyboardShortcuts.length);
shortcutHandlers.keydown(keyEvent('N',{shiftKey:true,preventDefault:()=>prevented++}));
assert.equal(created,1);assert.equal(prevented,1);
modal=true;shortcutHandlers.keydown(keyEvent('N',{shiftKey:true,preventDefault:()=>prevented++}));
assert.equal(created,1);
assert.match(html,/data-page="shortcuts"/);assert.match(html,/id="desktopShortcutList"/);
assert.match(css,/\.note-row strong\{font-size:15px\}/);
assert.match(css,/\.note-row small\{font-size:13px/);
console.log('PASS desktop keybindings, text-field and dialog guards, visible shortcut reference, larger list type');

// Desktop icon actions launch on click. Hover shows a persistent label without holding.
const hoverSource=app.slice(app.indexOf('function bindIconHold('),app.indexOf('function showMenu('));
let menuOpen=true,clicks=0,label={textContent:'',hidden:true},timerId=0,menuTimers=new Map();
const hoverCtx=vm.createContext({menu:{get open(){return menuOpen;}},menuClosing:null,
 $:()=>label,clearMenuTip(){label.hidden=true;label.textContent='';},
 clearTimeout:id=>menuTimers.delete(id),setTimeout:fn=>{menuTimers.set(++timerId,fn);return timerId;}});
vm.runInContext(hoverSource,hoverCtx);
const pointerButton={...mockControl(),matches:()=>true};
hoverCtx.bindIconHold(pointerButton,'Pin note',()=>clicks++);
pointerButton.listeners.pointerenter({pointerType:'mouse'});
assert.equal(label.hidden,true);
for(const fn of [...menuTimers.values()])fn();assert.equal(label.textContent,'Pin note');assert.equal(label.hidden,false);
pointerButton.listeners.pointerleave();assert.equal(label.hidden,true);
pointerButton.listeners.focus();assert.equal(label.hidden,false);
pointerButton.onclick();assert.equal(clicks,1);assert.equal(label.hidden,true);
assert.match(css,/#menu\.icon-menu #menuItems button\{width:42px;height:40px/);
console.log('PASS smaller Windows contextual buttons and hover/keyboard labels');

assert.match(css,/body\[data-desktop=true\] #editorSyncBadge\{display:none\}/);
assert.doesNotMatch(css,/#folderSyncBadge\{display:none\}/);
console.log('PASS desktop shows only the folders sync indicator');

let contextHandler;
let contextSelection=null;
bindContextMenus({addEventListener(type,handler){assert.equal(type,'contextmenu');contextHandler=handler;},getSelection:()=>contextSelection});
const contextEvent=(target,defaultPrevented=false)=>({target,defaultPrevented,preventDefault(){this.defaultPrevented=true;}});
const plain={closest:()=>null};
assert.equal((()=>{const e=contextEvent(plain);contextHandler(e);return e.defaultPrevented;})(),true);
for(const target of [{isContentEditable:true}, {closest:selector=>selector==='input,textarea'?{type:'text'}:null}]){
 const event=contextEvent(target);contextHandler(event);assert.equal(event.defaultPrevented,false);
}
const alreadyHandled=contextEvent(plain,true);contextHandler(alreadyHandled);assert.equal(alreadyHandled.defaultPrevented,true);
const email={contains:node=>node==='email'};
const selectedEmail={closest:selector=>selector==='#body,#accountEmailText'?email:null};
contextSelection={isCollapsed:false,toString:()=> 'connected@example.com',anchorNode:'email',focusNode:'email'};
const copyEvent=contextEvent(selectedEmail);contextHandler(copyEvent);assert.equal(copyEvent.defaultPrevented,false);
contextSelection.focusNode='outside';
const mismatched=contextEvent(selectedEmail);contextHandler(mismatched);assert.equal(mismatched.defaultPrevented,true);
console.log('PASS Windows context menu suppression preserves editing, selected email and app handlers');
