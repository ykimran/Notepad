// Desktop-only adapter. No Android bridge impersonation and no unrestricted filesystem API.
const invoke = window.__TAURI__.core.invoke;

// Disable browser chrome menus on app surfaces, without stopping Notepad's own
// note-row and toolbar context handlers. The WebView2 host filters text commands.
export function bindContextMenus(doc){
 doc.addEventListener('contextmenu',event=>{
  if(event.defaultPrevented)return;
  const target=event.target;
  const field=target?.closest?.('input,textarea');
  const textField=field&&(!field.type||['text','search','password','email','url','tel','number','textarea'].includes(field.type));
  const selection=doc.getSelection?.();
  const selected=selection&&!selection.isCollapsed&&selection.toString().length>0;
  const copyable=target?.closest?.('#body,#accountEmailText');
  if(target?.isContentEditable||textField||(copyable&&selected&&copyable.contains(selection.anchorNode)&&copyable.contains(selection.focusNode)))return;
  event.preventDefault();
 });
}

// A scroll event works for wheels, touchpads, keyboard navigation and scrollbar dragging.
export function bindScrollIndicators(doc,timers={setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)}){
 const pending=new WeakMap();
 doc.addEventListener('scroll',event=>{
  const node=event.target===doc?doc.scrollingElement:event.target;
  if(!node?.classList||node.id==='toolScroll')return;
  node.classList.add('scroll-active');
  if(pending.has(node))timers.clearTimeout(pending.get(node));
  pending.set(node,timers.setTimeout(()=>{node.classList.remove('scroll-active');pending.delete(node);},750));
 },{capture:true,passive:true});
}

// A vertical mouse wheel over the editor toolbar pans the tool strip horizontally.
export function bindToolbarWheel(doc){
 const toolbar=doc.getElementById('tools'),strip=doc.getElementById('toolScroll');
 if(!toolbar||!strip)return;
 toolbar.addEventListener('wheel',event=>{
  if(event.ctrlKey||event.defaultPrevented||strip.scrollWidth<=strip.clientWidth)return;
  // Preserve native horizontal trackpad input and avoid doubling diagonal motion.
  const delta=Math.abs(event.deltaX)>Math.abs(event.deltaY)?event.deltaX:event.deltaY;
  if(!Number.isFinite(delta)||delta===0)return;
  const scale=event.deltaMode===1?16:event.deltaMode===2?strip.clientWidth:1;
  event.preventDefault();
  strip.scrollLeft+=delta*scale;
 },{passive:false});
}

const paneDefaults=[225,300],paneMin=[165,220],editorMin=320,paneKey='notepad.desktop.paneWidths';
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
// Use the same viewport media query as the shared drawer, including fractional DPI widths.
export const wideSidebar=main=>typeof globalThis.matchMedia==='function'?!globalThis.matchMedia('(max-width:850px)').matches:main.clientWidth>850;
export function fitPaneWidths(width,preferred,collapsed=false){
 const available=Math.max(paneMin[0]+paneMin[1],width-editorMin);
 const desired=paneMin.map((min,i)=>Math.max(min,Math.round(Number(preferred[i])||paneDefaults[i])));
 if(collapsed)return [desired[0],clamp(desired[1],paneMin[1],Math.max(paneMin[1],width-editorMin))];
 const extra=desired[0]+desired[1]-paneMin[0]-paneMin[1];
 if(desired[0]+desired[1]<=available)return desired;
 const left=Math.round(paneMin[0]+(desired[0]-paneMin[0])*(available-paneMin[0]-paneMin[1])/extra);
 return [left,available-left];
}
export function resizePaneWidth(width,current,index,value,collapsed=false){
 const next=[...current];
 if(collapsed&&index===0)return next;
 next[index]=clamp(Math.round(value),paneMin[index],Math.max(paneMin[index],width-editorMin-(collapsed?0:current[1-index])));
 return next;
}
export function bindFolderToggle(doc,storage=globalThis.localStorage,timers={setTimeout:(fn,ms)=>setTimeout(fn,ms),clearTimeout:id=>clearTimeout(id)}){
 const main=doc.getElementById('main'),hide=doc.getElementById('hideFolders'),show=doc.getElementById('showFolders'),frame=doc.getElementById('desktopFoldersFrame');
 if(!main||!hide||!show)return;
 const key='notepad.desktop.foldersCollapsed';
 let animationTimer=null,collapsed=false;
 const clearAnimation=()=>{if(animationTimer!==null)timers.clearTimeout(animationTimer);animationTimer=null;main.classList.remove('folders-transitioning');};
 const gate=()=>{
  const wide=wideSidebar(main);
  if(!wide)clearAnimation();
  if(frame)frame.inert=wide&&collapsed;
  show.hidden=!wide||!collapsed;
  main.style.setProperty('--folder-track',wide&&collapsed?'0px':'var(--folders-width,225px)');
 };
 const set=(next,focus=false)=>{
  collapsed=next;
  if(focus){
   main.classList.add('folders-transitioning');
   if(animationTimer!==null)timers.clearTimeout(animationTimer);
   animationTimer=timers.setTimeout(()=>{main.classList.remove('folders-transitioning');animationTimer=null;},440);
  }
  main.classList.toggle('folders-collapsed',collapsed);
  hide.setAttribute('aria-expanded',String(!collapsed));show.setAttribute('aria-expanded',String(!collapsed));
  gate();
  try{storage?.setItem(key,String(collapsed));}catch{}
  main.dispatchEvent(new Event('notepad-folders-toggle'));
  if(focus)(collapsed?show:hide).focus({preventScroll:true});
 };
 let saved=false;try{saved=storage?.getItem(key)==='true';}catch{}
 set(saved);
 hide.addEventListener('click',()=>{if(!wideSidebar(main)){doc.getElementById('drawerScrim')?.click();return;}set(true,true);});
 show.addEventListener('click',()=>set(false,true));
 if(frame)new ResizeObserver(gate).observe(main);
 doc.defaultView?.addEventListener('blur',()=>{clearAnimation();gate();});
 doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden){clearAnimation();gate();}});
}
// Keep registered actions and the Settings reference in one source of truth.
export const keyboardShortcuts=[
 {action:'newNote',label:'New note',keys:['Ctrl + N','Shift + N'],key:'n',ctrl:true},
 {action:'newFolder',label:'New folder',keys:['Ctrl + Shift + N'],key:'n',ctrl:true,shift:true},
 {action:'search',label:'Search notes',keys:['Ctrl + F'],key:'f',ctrl:true},
 {action:'save',label:'Save note',keys:['Ctrl + S'],key:'s',ctrl:true},
 {action:'settings',label:'Open Settings',keys:['Ctrl + ,'],key:',',ctrl:true},
 {action:'sidebar',label:'Show or hide folders',keys:['Ctrl + Shift + B'],key:'b',ctrl:true,shift:true},
 {label:'Bold',keys:['Ctrl + B']},
 {label:'Italic',keys:['Ctrl + I']},
 {label:'Underline',keys:['Ctrl + U']},
 {label:'Undo editing',keys:['Ctrl + Z']},
 {label:'Redo editing',keys:['Ctrl + Y','Ctrl + Shift + Z']},
 {label:'Align table cell left',keys:['Ctrl + L']},
 {label:'Align table cell center',keys:['Ctrl + E']},
 {label:'Align table cell right',keys:['Ctrl + R']}
];
export function desktopShortcut(event){
 if(event.defaultPrevented||event.repeat||event.isComposing||event.altKey)return null;
 const ctrl=!!(event.ctrlKey||event.metaKey),shift=!!event.shiftKey,key=event.key.toLowerCase();
 const textEntry=event.target?.isContentEditable||event.target?.closest?.('input,textarea,select,[role="textbox"],[contenteditable="true"]');
 // Never intercept an uppercase N typed into a search field or note.
 if(!ctrl&&shift&&key==='n'&&!textEntry)return 'newNote';
 if(!ctrl)return null;
 return keyboardShortcuts.find(s=>s.action&&s.key===key&&!!s.shift===shift)?.action||null;
}
export function bindDesktopShortcuts(doc,actions,canRun){
 const list=doc.getElementById('desktopShortcutList');
 if(list){
  list.replaceChildren(...keyboardShortcuts.map(({label,keys})=>{
   const row=doc.createElement('div'),name=doc.createElement('dt'),bindings=doc.createElement('dd');
   name.textContent=label;
   for(const key of keys){const kbd=doc.createElement('kbd');kbd.textContent=key;bindings.append(kbd);}
   row.append(name,bindings);return row;
  }));
 }
 doc.addEventListener('keydown',e=>{
  if(!canRun())return;
  const action=desktopShortcut(e);
  if(!action||!actions[action])return;
  e.preventDefault();actions[action]();
 });
}
// Consume the Back mouse side button in Settings and photo previews. No forward history.
export function bindSettingsMouseBack(doc,onBack){
 let consumed=null;
 doc.addEventListener('pointerdown',e=>{
  if(e.button!==3&&e.button!==4)return;
  consumed=null;
  if(!doc.getElementById('settings')?.open&&!doc.getElementById('photoViewer')?.open)return;
  consumed=e.button;e.preventDefault();e.stopPropagation();
  if(e.button===3)onBack();
 },{capture:true});
 for(const type of ['pointerup','auxclick'])doc.addEventListener(type,e=>{
  if(e.button===consumed){e.preventDefault();e.stopPropagation();if(type==='auxclick')consumed=null;}
 },{capture:true});
}
export function bindPaneResize(doc){
 const main=doc.getElementById('main'),handles=['foldersDivider','notesDivider'].map(id=>doc.getElementById(id));
 if(!main||handles.some(h=>!h))return;
 let preferred=[...paneDefaults],active=null,current=[...paneDefaults];
 const collapsed=()=>main.classList?.contains('folders-collapsed')||false;
 try{
  const saved=JSON.parse(localStorage.getItem(paneKey)||'null');
  if(Array.isArray(saved)&&saved.length===2&&saved.every(v=>Number.isFinite(v)&&v>0))preferred=saved;
 }catch{}
 const apply=()=>{
  if(!wideSidebar(main))return;
  current=fitPaneWidths(main.clientWidth,preferred,collapsed());
  main.style.setProperty('--folders-width',current[0]+'px');
  main.style.setProperty('--notes-width',current[1]+'px');
  handles.forEach((h,i)=>{
   h.setAttribute('aria-valuemin',paneMin[i]);
   h.setAttribute('aria-valuemax',Math.max(paneMin[i],main.clientWidth-editorMin-(collapsed()?0:current[1-i])));
   h.setAttribute('aria-valuenow',current[i]);
   h.setAttribute('aria-valuetext',current[i]+' pixels');
  });
 };
 const save=()=>{try{localStorage.setItem(paneKey,JSON.stringify(preferred));}catch{}};
 const change=(i,value)=>{preferred=resizePaneWidth(main.clientWidth,current,i,value,collapsed());apply();};
 // Pointer capture can be interrupted by a modal, focus loss, or collapsing the pane.
 const endDrag=(release=false)=>{
  if(!active)return;
  const {index,id}=active;active=null;const handle=handles[index];
  handle.classList.remove('dragging');doc.body.classList.remove('resizing-panes');
  if(release&&handle.hasPointerCapture?.(id)){try{handle.releasePointerCapture(id);}catch{}}
  save();
 };
 doc.defaultView?.addEventListener('blur',()=>endDrag(true));
 doc.addEventListener?.('visibilitychange',()=>{if(doc.hidden)endDrag(true);});

 handles.forEach((handle,i)=>{
  const finish=e=>{
   if(!active||active.id!==e.pointerId||active.index!==i)return;
   endDrag();
  };
  handle.addEventListener('pointerdown',e=>{
   if(!e.isPrimary||e.button!==0||!wideSidebar(main))return;
   e.preventDefault();handle.focus({preventScroll:true});
   endDrag(true);
   try{handle.setPointerCapture(e.pointerId);}catch{return;}
   active={id:e.pointerId,index:i,x:e.clientX,width:current[i]};
   handle.classList.add('dragging');doc.body.classList.add('resizing-panes');
  });
  handle.addEventListener('pointermove',e=>{if(active?.id===e.pointerId&&active.index===i)change(i,active.width+e.clientX-active.x);});
  for(const type of ['pointerup','pointercancel','lostpointercapture'])handle.addEventListener(type,finish);
  handle.addEventListener('dblclick',()=>{change(i,paneDefaults[i]);save();});
  handle.addEventListener('keydown',e=>{
   if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;
   e.preventDefault();
   change(i,e.key==='Home'?paneDefaults[i]:e.key==='End'?main.clientWidth:current[i]+(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?32:8));save();
  });
 });
 main.addEventListener?.('notepad-folders-toggle',()=>{endDrag(true);apply();});
 new ResizeObserver(()=>{if(!wideSidebar(main))endDrag(true);apply();}).observe(main);
 apply();
}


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
 info:{version:'0.21.0',portable:false,googleClientId:null},
 googleClientKey(configured=''){return String(configured||'').trim()||this.info.googleClientId||'';},
 isBundledGoogle(clientId){return !!this.info.googleClientId&&clientId===this.info.googleClientId;},
 async init(){this.info=await call('desktop_info');document.body.dataset.desktop='true';document.body.dataset.portable=String(this.info.portable);bindContextMenus(document);bindScrollIndicators(document);bindToolbarWheel(document);bindFolderToggle(document);bindPaneResize(document);const name=document.getElementById?.('desktopWindowName');if(name)name.textContent=this.info.portable?'Notepad (Portable)':'Notepad';},
 async read(){const data=await call('desktop_read');return data===null?null:JSON.parse(data);},
 write(notebook){return call('desktop_write',{notebook:JSON.stringify(notebook)});},
 open(url){return call('desktop_open_url',{url});},
 reportBug(){return call('desktop_report_bug');},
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
 bindSettingsBack(callback){bindSettingsMouseBack(document,callback);},
 bindShortcuts(actions,canRun){bindDesktopShortcuts(document,actions,canRun);},
 authenticateFolder(purpose){return call('desktop_authenticate_folder',{purpose});},
 hasNoteUnlock(id,salt){return call('desktop_note_has',{id,salt});},
 authenticateNote(method,id,salt,secret=null){return call('desktop_note_auth',{method,id,salt,secret});},
 forgetNoteUnlock(id,salt){return call('desktop_note_forget',{id,salt});},
 syncNoteRecovery(provider,id,salt,accessToken){return call('desktop_note_sync_recovery',{provider,id,salt,accessToken});},
 finishClose(){return call('desktop_finish_close');},
 checkUpdates(){return call('desktop_check_updates');},
 downloadUpdate(version,onProgress){
  const channel=new window.__TAURI__.core.Channel();
  channel.onmessage=onProgress;
  return call('desktop_download_update',{version,onProgress:channel});
 },
 installUpdate(){return call('desktop_install_update');}
};
