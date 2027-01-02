import {readCalloutHeader,calloutHTML,validCalloutType,normalizeMarkdownDOM,appendHighlightText,typedHighlightRange,wrapHighlightRange,installMarkdownFormatting,festiveWhatsNew} from './markdown-format.js';
import {whatsNewForVersion,releaseHistoryThrough,releaseHeading} from './changelog.js';
import {continueChecklist} from './checklist.js';
import {createHistory} from './history.js';
import {createAccountNoteKey,createNoteKey,sealNote,openSealedNote,openWithRecoveryKey,isRecoveryKey,recoveryKeyFromPassword} from './lock.js';
import {localBackupList,localBackupWrite,localBackupRead,localBackupDelete,localBackupMarkMirror,backupSort,pruneBackups,backupPreview,restoreBackupRecords} from './backup-store.js';
import {createMarkdownArchive,createNoteMarkdownExport,readZip} from './backup.js';
import {uid,emptyState,normalizeFont,normalizeColor,normalizeZoom,edit,mergeRecords,snapshot,validateSnapshot,listVersions,imageWidth,cloudReceipt,receiptContains,receiptMatches,folderIsLocked,editFolder,migrateFolderLocks,noteIsProtected,hasPendingNoteProtection,protectNoteConflicts,preserveDraftConflict,resolvableHeads,resolveHeads,autoResolveNotes,pruneSyncHistory,rememberSyncBases} from './model.js';
import {authorize,connected,clearAuth,restoreAuth,handleRedirect,loadGoogle,cloudAccountEmail,cloudList,cloudRead,cloudWrite,cloudWriteRecovery,cloudBackupList,cloudBackupWrite,cloudBackupRead,cloudBackupDelete,isNoteSnapshot,recoveryName,redirectUri,nativeAvailable,nativeConfig,refreshNativeAuth,reauthorizationRequired,pendingDropboxCode,completeDropboxCode} from './cloud.js';
const $=id=>document.getElementById(id), icon=id=>id==='sidebar-show'?'<svg class="sidebar-glyph sidebar-show" aria-hidden="true"></svg>':'<svg aria-hidden="true"><use href="#i-'+id+'"/></svg>';
let db,state,folder='all',selected=null,draft=null,saveTimer,dirty=false,sort='updated',busy=false,syncTimer,installPrompt,toastTimer,entryCallback;
let queue=Promise.resolve(), storageError=false, unlocked=null, secureTail=Promise.resolve(true), navigating=false, pickingAttachment=false, pendingSecureEdits=0, cloudSessionEpoch=0, syncFailed=false;
const settings=$('settings'),menu=$('menu'),entry=$('entry'),editor=$('body'),history=createHistory();
function toast(msg,duration=4200){if(nativeListEligible()&&window.MementoNative.notebookToast){$('toast').hidden=true;window.MementoNative.notebookToast(String(msg));return;} $('toast').textContent=msg;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,duration);}
function confirmAction(title,message,action='Continue'){
 const d=$('confirmAction');if(d.open)return Promise.resolve(false);
 $('confirmActionCancel').hidden=false;$('confirmActionTitle').textContent=title;$('confirmActionMessage').textContent=message;$('confirmActionAccept').textContent=action;
 return new Promise(resolve=>{let accepted=false;
  d.addEventListener('close',()=>resolve(accepted),{once:true});
  $('confirmActionAccept').onclick=()=>{accepted=true;d.close();};
  $('confirmActionCancel').onclick=()=>d.close();d.showModal();$('confirmActionCancel').focus();
 });
}
let fingerprintClosing=false,fingerprintErrorTimer=0;
const fingerprintHint='Touch your fingerprint sensor';
window.mementoFingerprintDialog=(title,message,failed=false,devicePin=false)=>{
 const d=$('fingerprintDialog');
 if($('fingerprintPin'))$('fingerprintPin').hidden=!devicePin;
 if(!title){clearTimeout(fingerprintErrorTimer);d.classList.remove('fingerprint-failed');if(d.open){fingerprintClosing=true;d.close();}return;}
 if(nativeUnlockRequest?.canceled)return;
 $('fingerprintTitle').textContent=title;
 if(failed){clearTimeout(fingerprintErrorTimer);d.classList.add('fingerprint-failed');$('fingerprintMessage').textContent=message||'Fingerprint not recognized. Try again.';
  fingerprintErrorTimer=setTimeout(()=>{d.classList.remove('fingerprint-failed');$('fingerprintMessage').textContent=fingerprintHint;},1500);
 }else if(!d.classList.contains('fingerprint-failed'))$('fingerprintMessage').textContent=message||fingerprintHint;
 if(!d.open){fingerprintClosing=false;d.showModal();}
};
function cancelFingerprint(){if(nativeUnlockRequest)nativeUnlockRequest.canceled=true;window.MementoNative?.cancelFingerprintDialog?.();window.mementoFingerprintDialog(null,'');}
$('fingerprintDialog').addEventListener('close',()=>{if(!fingerprintClosing)cancelFingerprint();fingerprintClosing=false;});
$('fingerprintCancel').onclick=cancelFingerprint;
if($('fingerprintPin'))$('fingerprintPin').onclick=()=>window.MementoNative?.appLockUseDevicePin?.();
$('fingerprintDialog').addEventListener('cancel',e=>{e.preventDefault();cancelFingerprint();});
function putState(next){return new Promise((resolve,reject)=>{const tx=db.transaction('state','readwrite');tx.objectStore('state').put(next,'main');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});}
function openDb(){return new Promise((resolve,reject)=>{const req=indexedDB.open('memento-notes',1);req.onupgradeneeded=()=>req.result.createObjectStore('state');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function readDb(){return new Promise((resolve,reject)=>{const req=db.transaction('state').objectStore('state').get('main');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
// Serialize database writes, merging against the latest database state to protect independent windows.
function persist(){pruneSyncHistory(state);const current=structuredClone(state);queue=queue.catch(()=>{}).then(async()=>{try{const old=await readDb();if(old){current.records=mergeRecords(old.records,current.records);current.seq=Math.max(old.seq,current.seq);}pruneSyncHistory(current);await putState(current);state.records=mergeRecords(state.records,current.records);state.seq=Math.max(state.seq,current.seq);reconcileNoteProtection();storageError=false;syncUI();}catch(e){storageError=true;syncUI();toast('Could not save to device. Export a backup now.');throw e;}});return queue;}
function save(){persist().then(scheduleBackupCheck).catch(()=>{});scheduleSync();}
const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;};
function plain(html){const tmp=document.createElement('template');tmp.innerHTML=html;return tmp.content.textContent?.trim()||'';}
function sanitize(html){
 const t=document.createElement('template');t.innerHTML=String(html||'');
 for(const wrapper of t.content.querySelectorAll('div[data-note-table-scroll]'))wrapper.replaceWith(...wrapper.childNodes);
 for(const tail of t.content.querySelectorAll('span[data-markdown-tail]')){
  const first=tail.firstChild;if(first?.nodeType===3&&first.data.startsWith('\u200b'))first.data=first.data.slice(1);
  tail.replaceWith(...tail.childNodes);
 }
 const allow=new Set(['DIV','P','BR','B','STRONG','I','EM','U','S','STRIKE','H1','H2','H3','UL','OL','LI','TABLE','TBODY','THEAD','TR','TD','TH','SPAN','BLOCKQUOTE','INPUT','PRE','CODE','IMG','A','HR','MARK','DETAILS','SUMMARY']);
 for(const node of [...t.content.querySelectorAll('del')]){const strike=document.createElement('s');strike.append(...node.childNodes);node.replaceWith(strike);}
 for(const node of [...t.content.querySelectorAll('*')]){
  if(!allow.has(node.tagName)){if(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','SVG','MATH','LINK','META','FORM','VIDEO','AUDIO'].includes(node.tagName)){node.remove()}else node.replaceWith(...node.childNodes);continue;}
  const callout=node.getAttribute('data-callout'),fold=node.getAttribute('data-callout-fold'),calloutTitle=node.hasAttribute('data-callout-title'),customTitle=node.hasAttribute('data-callout-custom'),calloutBody=node.hasAttribute('data-callout-body');
  const checked=node.hasAttribute('checked'),src=node.getAttribute('src'),alt=node.getAttribute('alt'),style=node.getAttribute('style'),href=node.getAttribute('href'),embed=node.getAttribute('data-embed'),indent=node.getAttribute('data-indent'),width=imageWidth(Number(node.getAttribute('data-width')));
  for(const a of [...node.attributes])node.removeAttribute(a.name);
  if((node.tagName==='BLOCKQUOTE'||node.tagName==='DETAILS'&&['+','-'].includes(fold))&&validCalloutType(callout)){
   node.dataset.callout=callout;if(node.tagName==='DETAILS'&&['+','-'].includes(fold)){node.dataset.calloutFold=fold;if(fold==='+')node.setAttribute('open','');}
  }else if(node.tagName==='DETAILS'||node.tagName==='SUMMARY'&&!calloutTitle){node.replaceWith(...node.childNodes);continue;}
  if(calloutTitle&&['DIV','SUMMARY'].includes(node.tagName)&&validCalloutType(node.parentElement?.dataset.callout)){node.dataset.calloutTitle='';if(customTitle)node.dataset.calloutCustom='';if(node.tagName==='SUMMARY')node.contentEditable='false';}
  if(calloutBody&&node.tagName==='DIV'&&validCalloutType(node.parentElement?.dataset.callout))node.dataset.calloutBody='';
  if(node.tagName==='INPUT'){node.type='checkbox';if(checked)node.setAttribute('checked','');node.contentEditable='false';}
  if(['DIV','P','LI'].includes(node.tagName)&&/^[1-6]$/.test(indent||''))node.dataset.indent=indent;
  if(node.tagName==='A'){if(/^#note-[a-zA-Z0-9_-]{1,100}$/.test(href||'')){node.setAttribute('href',href);if(embed==='note')node.dataset.embed='note';}else if(safeExternalUrl(href))node.setAttribute('href',href);else{node.replaceWith(...node.childNodes);continue;}}
  if(node.tagName==='IMG'){if(/^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(src||'')){node.src=src;if(alt)node.alt=alt.slice(0,300);}else node.remove();}
  if(style){const allowed=style.split(';').map(s=>s.trim()).filter(s=>/^(font-weight\s*:\s*(bold|normal|[1-9]00)|font-style\s*:\s*(italic|normal)|text-decoration(?:-line)?\s*:\s*(none|underline|line-through|underline\s+line-through|line-through\s+underline)|background-color\s*:\s*(?:#ffe29a|rgb\(255,\s*226,\s*154\)|transparent))$/i.test(s));if(['TD','TH'].includes(node.tagName)){const align=style.split(';').map(s=>s.trim()).filter(s=>/^text-align\s*:\s*(left|center|right)$/i.test(s)).at(-1);if(align)allowed.push(align);}if(allowed.length)node.setAttribute('style',allowed.join(';'));}
  if(node.tagName==='IMG'&&width!==undefined){node.dataset.width=width;node.style.width=width+'%';node.style.height='auto';}
 }
 return t.innerHTML;
}
// Table scroll frames are presentation only; never write them into note content.
function refreshTableLayout(){
 const sel=getSelection(),anchor=sel?.anchorNode,focus=sel?.focusNode;
 const anchorOffset=sel?.anchorOffset,focusOffset=sel?.focusOffset;
 let movedSelection=false;
 const containsSelection=node=>node.contains(anchor)||node.contains(focus);
 for(const frame of editor.querySelectorAll('div[data-note-table-scroll]')){
  if(!frame.querySelector(':scope > table')){
   movedSelection||=containsSelection(frame);frame.replaceWith(...frame.childNodes);
  }
 }
 for(const table of editor.querySelectorAll('table')){
  if(table.parentElement?.hasAttribute('data-note-table-scroll'))continue;
  movedSelection||=containsSelection(table);
  const frame=el('div','note-table-scroll');frame.dataset.noteTableScroll='';
  table.before(frame);frame.append(table);
 }
 if(movedSelection&&anchor?.isConnected&&focus?.isConnected){
  try{sel.setBaseAndExtent(anchor,anchorOffset,focus,focusOffset);}catch{}
 }
}
function safeRecords(s){const checked=validateSnapshot(s);for(const r of Object.values(checked.records))if(r.kind==='note')for(const h of r.heads)h.value.body=sanitize(h.value.body);return checked.records;}
// Values in stored revision heads are immutable. Cache parsed previews without
// retaining obsolete revisions or decoding attachment data for plain-text search.
const presentationCache=new WeakMap();
// Preserve author-entered line breaks and block boundaries in the list excerpt.
function noteBodyText(html){
 const t=document.createElement('template');t.innerHTML=String(html||'');
 const blocks=new Set(['DIV','P','LI','H1','H2','H3','UL','OL','BLOCKQUOTE','PRE','TR','TABLE','HR']);
 let text='';
 function visit(n){
  if(n.nodeType===3){text+=n.nodeValue;return;}
  if(n.nodeType!==1&&n.nodeType!==11)return;
  if(n.nodeName==='BR'){text+='\n';return;}
  const block=blocks.has(n.nodeName);
  if(block&&text&&!text.endsWith('\n'))text+='\n';
  for(const child of n.childNodes)visit(child);
  if(block&&!text.endsWith('\n'))text+='\n';
 }
 visit(t.content);return text.trim();
}
function noteSummary(v){
 return state?.prefs?.preview==='none'?'':notePresentation(v).firstLine;
}
function notePresentation(v){
 let p=presentationCache.get(v);if(p)return p;
 const body=v.lock?'':noteBodyText(v.body),attachments=v.attachments||[];
 const hasImage=!v.lock&&(attachments.some(a=>a.type.startsWith('image/'))||/<img\b/i.test(v.body||''));
 const title=v.title.trim()||(v.lock?'Locked note':body.slice(0,60)||'New note');
 p={title,firstLine:v.lock?'Locked':body.split(/\r?\n/).find(line=>line.trim())?.trim().replace(/\s+/g,' ').slice(0,100)||attachments[0]?.name||'No additional text',
    search:body.length<=2048?[title,body,...(v.lock?[]:attachments.map(a=>a.name))].join(' ').toLowerCase():null,
    hasImage};
 presentationCache.set(v,p);return p;
}
function noteTitle(v){return notePresentation(v).title;}
function noteMatches(v,query){
 const p=notePresentation(v);
 if(p.search!==null)return p.search.includes(query);
 return [p.title,noteBodyText(v.body),...(v.attachments||[]).map(a=>a.name)].join(' ').toLowerCase().includes(query);
}
let folderGrant=null,folderTrash=null;
const folderLocked=id=>folderIsLocked(state,id);
const folderAccess=id=>!folderLocked(id)||folderGrant===id;
const visibleNotes=()=>allNotes().filter(n=>!folderLocked(n.value.folder)||(folderGrant===n.value.folder&&(folder===folderGrant||folderTrash===folderGrant)));
async function authenticateFolder(purpose='open'){if(!nativeAvailable()||!window.MementoNative.authenticateFolder){toast('Protected folder. Unlock it on an Android device.');return false;}const a=await nativeUnlock('authenticateFolder',purpose,'');if(a.status==='unavailable')toast('Set up a fingerprint in Android Settings first.');else if(a.status==='error')toast('Fingerprint authentication failed.');return a.status==='ok'&&document.visibilityState!=='hidden';}
function allFolders(){const map=new Map();for(const f of listVersions(state,'folder'))if((!f.value.deleted||folderLocked(f.id))&&!map.has(f.id))map.set(f.id,f);return [...map.values()].sort((a,b)=>a.value.name.localeCompare(b.value.name));}
function getFolder(id){return allFolders().find(f=>f.id===id);}
function folderName(id){return id==='all'?'All Notes':id==='trash'?'Trash':getFolder(id)?.value.name||'All Notes';}
function allNotes(){return listVersions(state,'note').filter(n=>!n.value.deleted);}
function listNoteRows(notes){
 const seen=new Set();return notes.filter(n=>{if(!resolvableHeads(state,n.id).length)return true;if(seen.has(n.id))return false;seen.add(n.id);return true;});
}
function conflictLabel(n){return n.conflict?(resolvableHeads(state,n.id).length?' · conflict':' · version '+n.version):'';}
function findHead(){if(!selected)return null;return listVersions(state,'note').find(n=>n.id===selected.id&&n.rev===selected.rev);}
function noteInFolder(n,id){const f=n.value.folder;if(id==='trash')return n.value.trashed&&(folderTrash?f===folderTrash&&folderAccess(f):!folderLocked(f));if(n.value.trashed)return false;if(folderLocked(f))return id===f&&folderGrant===f;return id==='all'||f===id;}
let nativePageTransition='',drawerCloseTimer=0;
function updateDrawerInert(){
 const main=$('main');
 const closing=main.classList.contains('drawer-closing');
 $('list').inert=smallScreen.matches&&(main.dataset.view==='folders'||closing);
 $('folders').inert=smallScreen.matches&&closing;
}
function clearDrawerClosing(){
 clearTimeout(drawerCloseTimer);drawerCloseTimer=0;$('main').classList.remove('drawer-closing');updateDrawerInert();
}
function finishDrawerClosing(){
 clearDrawerClosing();syncNativeAppearance();publishNativeList();
}
function view(v){
 const main=$('main'),previous=main.dataset.view,drawerReturn=previous==='folders'&&v==='list';
 if(v!==previous){rememberNotesScroll();clearDrawerClosing();}
 main.dataset.view=v;
 if(v==='list')restoreNotesScroll();
 if(drawerReturn&&smallScreen.matches&&!reducedMotion.matches){
  main.classList.add('drawer-closing');
  // A fallback completes the handoff if the animation is interrupted or disabled.
  drawerCloseTimer=setTimeout(finishDrawerClosing,440);
 }
 updateDrawerInert();
 if(v!==previous){
  nativePageTransition='';
  const order={folders:0,list:1,editor:2},direction=order[v]>order[previous]?'forward':'back';
  const pane=$(v);pane.classList.remove('page-forward','page-back');
  if(v==='folders')$('list').classList.remove('page-forward','page-back');
  // A drawer is an overlay, not a page navigation. The underlying notes never slide.
  if(!drawerReturn&&smallScreen.matches&&!reducedMotion.matches){if(v==='list'&&nativeListEligible()){nativePageTransition=direction;}else if(v!=='folders')pane.classList.add('page-'+direction);}
 }
 if(v!=='editor')setActiveCell(null);updateToolbarVisibility();syncNativeAppearance();publishNativeList();
}
$('folders').addEventListener('transitionend',e=>{if(e.target===$('folders')&&e.propertyName==='transform'&&$('main').classList.contains('drawer-closing'))finishDrawerClosing();});
for(const pane of document.querySelectorAll('main .pane'))pane.addEventListener('animationend',e=>{if(e.target===pane&&e.animationName.startsWith('page-enter-'))pane.classList.remove('page-forward','page-back');});
let foldersCollapsed=false;let lastFoldersKey='';
function renderFolders(){
 const nav=$('folderRows');let total=0,trash=0;const counts=new Map();
 for(const n of listNoteRows(allNotes())){if(folderLocked(n.value.folder))continue;if(n.value.trashed)trash++;else{total++;counts.set(n.value.folder,(counts.get(n.value.folder)||0)+1);}}
 // Don't replace live controls during unrelated autosaves or sync-status changes.
 const folders=allFolders();
 const key=JSON.stringify([folder,foldersCollapsed,total,trash,folders.map(f=>[f.id,f.value.name,folderLocked(f.id),counts.get(f.id)||0])]);
 if(key===lastFoldersKey&&nav.childElementCount)return;
 lastFoldersKey=key;const scrollTop=nav.scrollTop;nav.replaceChildren();
 const rowButton=row=>{const b=el('button','folder-row'+(folder===row.id?' active':''));b.innerHTML=icon(row.icon);b.append(el('span','folder-name',row.name),el('span','count',folderLocked(row.id)?'':String(row.id==='all'?total:row.id==='trash'?trash:counts.get(row.id)||0)));
  if(row.id==='all'||row.id==='trash')b.onclick=()=>chooseFolder(row.id);else bindRowHold(b,()=>chooseFolder(row.id),point=>showFolderMenu(row.id,b,point));if(document.body.dataset.desktop==='true'&&row.id!=='trash')bindFolderDrop(b,row.id==='all'?'':row.id);return b;};
 const library=el('div','folder-group library-group');library.append(rowButton({id:'all',name:'All Notes',icon:'notes'}));nav.append(library);
 const group=el('div','folder-group'),heading=el('button','folder-section-toggle');heading.type='button';heading.append(el('span','','Folders'));heading.insertAdjacentHTML('beforeend',icon('chevron'));heading.setAttribute('aria-expanded',String(!foldersCollapsed));heading.onclick=()=>{foldersCollapsed=!foldersCollapsed;renderFolders();};group.append(heading);
 if(!foldersCollapsed)for(const f of folders)group.append(rowButton({id:f.id,name:f.value.name,icon:folderLocked(f.id)?'lock':'folder'}));nav.append(group);
 const other=el('div','folder-group');other.append(el('div','group-label','Other'),rowButton({id:'trash',name:'Trash',icon:'trash'}));nav.append(other);nav.scrollTop=scrollTop;
}
function holdMenu(button,n){bindRowHold(button,()=>openNote(n),point=>showNoteMenu(n,button.closest('.note-row'),point));}
function bindRowHold(button,open,show){
 let timer=null,start=null,held=false;
 const cancel=()=>{clearTimeout(timer);timer=null;start=null;};
 button.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0)return;cancel();held=false;if(document.body.dataset.desktop==='true')return;start=[e.clientX,e.clientY];timer=setTimeout(()=>{held=true;cancel();show();},500);});
 button.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>10)cancel();});
 for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture','dragend'])button.addEventListener(event,cancel);
 button.addEventListener('dragstart',()=>{cancel();held=true;});
 button.addEventListener('contextmenu',e=>{e.preventDefault();cancel();held=true;if(!menu.open)show(document.body.dataset.desktop==='true'&&e.button===2?{x:e.clientX,y:e.clientY}:null);});
 button.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();show();}});
 button.onclick=e=>{if(held&&e.detail!==0){held=false;e.preventDefault();return;}held=false;open();};
}
// Accept only an in-app desktop note drag, never an external file or a forged note payload.
let desktopNoteDrag=null,desktopDropTarget=null;
const NOTE_DRAG_TYPE='application/x-notepad-note';
function clearFolderDropTarget(){
 desktopDropTarget?.classList.remove('note-drop-target');desktopDropTarget=null;
}
function finishNoteDrag(){
 clearFolderDropTarget();desktopNoteDrag?.row.classList.remove('note-dragging');desktopNoteDrag=null;
}
function bindNoteDrag(button,row,n){
 button.draggable=true;
 button.addEventListener('dragstart',e=>{
  if(navigating||selectionMode||folder==='trash'||!folderAccess(n.value.folder)||!e.dataTransfer){e.preventDefault();return;}
  finishNoteDrag();
  desktopNoteDrag={note:n,row,token:uid()};
  e.dataTransfer.effectAllowed='move';e.dataTransfer.setData(NOTE_DRAG_TYPE,desktopNoteDrag.token);
  if(typeof e.dataTransfer.setDragImage==='function'){
   const preview=el('div','note-drag-preview');preview.innerHTML=icon(n.value.lock?'lock':'notes');
   preview.append(el('span','',noteTitle(n.value)));document.body.append(preview);
   e.dataTransfer.setDragImage(preview,16,16);
   // Keep it rendered through the drag-image capture frame.
   setTimeout(()=>preview.remove(),0);
  }
  row.classList.add('note-dragging');
 });
 button.addEventListener('dragend',finishNoteDrag);
}
function canDropNote(event,destination){
 const drag=desktopNoteDrag;
 return !!(drag&&!navigating&&!selectionMode&&destination!==drag.note.value.folder&&(destination===''||getFolder(destination))&&
   folderAccess(drag.note.value.folder)&&event.dataTransfer?.types.includes(NOTE_DRAG_TYPE));
}
function bindFolderDrop(button,destination){
 button.addEventListener('dragover',e=>{
  if(!canDropNote(e,destination))return;
  e.preventDefault();e.dataTransfer.dropEffect='move';
  if(desktopDropTarget!==button){clearFolderDropTarget();desktopDropTarget=button;button.classList.add('note-drop-target');}
 });
 button.addEventListener('dragleave',e=>{
  if(desktopDropTarget===button&&!button.contains(e.relatedTarget))clearFolderDropTarget();
 });
 button.addEventListener('drop',e=>{
  e.preventDefault();
  if(!canDropNote(e,destination)||e.dataTransfer.getData(NOTE_DRAG_TYPE)!==desktopNoteDrag.token){finishNoteDrag();return;}
  const note=desktopNoteDrag.note;finishNoteDrag();
  void moveDraggedNote(note,destination);
 });
}
async function moveDraggedNote(note,destination){
 if(navigating||selectionMode||(destination!==''&&!getFolder(destination)))return;
 navigating=true;
 try{await patchTarget(note,{folder:destination},'Moved to '+folderName(destination));}
 catch(e){toast(e.message||'Could not move note.');}finally{navigating=false;}
}
document.addEventListener('dragover',e=>{if(document.body.dataset.desktop==='true'&&!e.defaultPrevented){
 e.preventDefault();if(e.dataTransfer)e.dataTransfer.dropEffect='none';
}});
document.addEventListener('drop',e=>{if(document.body.dataset.desktop==='true'){e.preventDefault();finishNoteDrag();}});
window.addEventListener('dragend',finishNoteDrag);
let lastRenderedList=[],renderFrame=0,selectionMode=false,lastListKey='';
const notesScrollPositions=new Map();
let renderedNotesScope='';
const notesScope=()=>JSON.stringify([folder,folderTrash||'', $('search').value.trim().toLowerCase()]);
function rememberNotesScroll(){
 const list=$('notes');if(!renderedNotesScope||!list.clientHeight||nativeListShown)return;
 notesScrollPositions.set(renderedNotesScope,list.scrollTop);
 if(notesScrollPositions.size>80)notesScrollPositions.delete(notesScrollPositions.keys().next().value);
}
function restoreNotesScroll(){
 const list=$('notes');if(list.clientHeight&&renderedNotesScope===notesScope())list.scrollTop=notesScrollPositions.get(renderedNotesScope)||0;
}
$('notes').addEventListener('scroll',rememberNotesScroll,{passive:true});
const selectionKeys=new Set(),selectionKey=n=>n.id+':'+n.rev;
let pendingPermanent=null;
function clearSelection(){selectionMode=false;selectionKeys.clear();}
function selectedNotes(){return lastRenderedList.filter(n=>selectionKeys.has(selectionKey(n))&&noteInFolder(n,folder));}
function beginSelection(){selectionMode=true;selectionKeys.clear();renderList();}
function toggleSelection(n){if(!selectionMode||!noteInFolder(n,folder))return;const k=selectionKey(n);if(selectionKeys.has(k))selectionKeys.delete(k);else selectionKeys.add(k);renderList();}
function toggleSelectAll(){const all=lastRenderedList.every(n=>selectionKeys.has(selectionKey(n)));selectionKeys.clear();if(!all)for(const n of lastRenderedList)selectionKeys.add(selectionKey(n));renderList();}
function trashContents(){return folder==='trash'?allNotes().filter(n=>noteInFolder(n,'trash')):[];}
function confirmPermanent(notes){
 if(!notes.length||folder!=='trash')return;
 pendingPermanent={scope:folderTrash,notes:notes.map(n=>({id:n.id,rev:n.rev}))};
 $('permanentDeleteText').textContent='Permanently delete '+notes.length+(notes.length===1?' note':' notes')+'? This cannot be undone.';
 $('permanentDeleteDialog').showModal();
}
$('permanentDeleteDialog').addEventListener('close',()=>{if(!$('permanentDeleteDialog').open)pendingPermanent=null;});
async function applyBulk(notes,patch,notice){
 if(navigating||!notes.length)return;
 navigating=true;
 try{
  const wasFolder=folder,wasScope=folderTrash;
  if(!await flushDraft())return;
  if(patch.folder&&folderLocked(patch.folder)&&!folderAccess(patch.folder)&&!await authenticateFolder())return;
  if(folder!==wasFolder||folderTrash!==wasScope)return;
  const targets=notes.map(ref=>lookup(ref)).filter(n=>n&&noteInFolder(n,folder)&&folderAccess(n.value.folder));
  if(!targets.length)return;
  const forget=[];
  for(const n of targets){
   let value={...n.value,...patch};
   if(patch.deleted){if(n.value.lock)forget.push([n.id,n.value.lock.salt]);value={...value,title:'',body:'',attachments:[],pinned:false};delete value.lock;}
   edit(state,'note',n.id,value,n.rev);
  }
  if(selected&&targets.some(n=>n.id===selected.id&&n.rev===selected.rev)){clearEditor();view('list');}
  await persist();
  for(const [id,salt] of forget)if(!allNotes().some(n=>n.id===id&&n.value.lock?.salt===salt))forgetNativeUnlock(id,salt);
  clearSelection();renderFolders();renderList();scheduleSync();toast(notice);
 }catch(e){toast(e.message||'Could not save changes.');}finally{navigating=false;}
}
$('confirmPermanentDelete').onclick=()=>{
 const pending=pendingPermanent;if(!pending)return;pendingPermanent=null;$('permanentDeleteDialog').close();
 if(folder!=='trash'||folderTrash!==pending.scope)return;
 return applyBulk(pending.notes,{deleted:true},'Notes permanently deleted');
};
function emptyTrash(){confirmPermanent(trashContents());}
function bulkDelete(){const notes=selectedNotes();if(folder==='trash')confirmPermanent(notes);else applyBulk(notes,{trashed:true},'Moved to Trash');}
function bulkRestore(){if(folder==='trash')applyBulk(selectedNotes(),{trashed:false},'Notes restored');}
function bulkMove(){if(folder==='trash')return;const notes=selectedNotes();if(!notes.length)return;showMenu('Move selected notes',[['All Notes',()=>applyBulk(notes,{folder:''},'Notes moved'),false,'notes'],...allFolders().map(f=>[f.value.name+(folderLocked(f.id)?' (locked)':''),()=>applyBulk(notes,{folder:f.id},'Notes moved'),false,folderLocked(f.id)?'lock':'folder'])],false,$('bulkMove'));}
function updateListControls(){
 const has=selectionKeys.size>0,trash=folder==='trash',count=selectionKeys.size;
 $('list').classList.toggle('trash-view',trash);$('list').classList.toggle('selecting-view',selectionMode);$('noteCount').hidden=selectionMode;
 $('selectionCount').hidden=!selectionMode;$('selectionCount').textContent=count+' selected';
 $('foldersBack').setAttribute('aria-label',selectionMode?'Cancel selection':'Show folders');$('foldersBack').innerHTML=icon(selectionMode?'close':'sidebar-show');
 $('selectNotes').hidden=selectionMode;$('selectNotes').disabled=!lastRenderedList.length;
 $('selectAllNotes').hidden=!selectionMode;$('selectAllNotes').disabled=!lastRenderedList.length;
 $('selectAllNotes').setAttribute('aria-label',lastRenderedList.length&&selectionKeys.size===lastRenderedList.length?'Deselect all notes':'Select all notes');
 $('bulkMove').hidden=!selectionMode||trash;$('bulkMove').disabled=!has;
 $('bulkRestore').hidden=!selectionMode||!trash;$('bulkRestore').disabled=!has;
 $('bulkDelete').hidden=!selectionMode;$('bulkDelete').disabled=!has;
 $('emptyTrash').hidden=selectionMode||!trash;$('emptyTrash').disabled=!trashContents().length;
 $('listMenu').hidden=selectionMode;$('newNote').hidden=selectionMode||trash;
}
$('selectNotes').onclick=beginSelection;$('selectAllNotes').onclick=toggleSelectAll;$('bulkMove').onclick=bulkMove;$('bulkRestore').onclick=bulkRestore;$('bulkDelete').onclick=bulkDelete;$('emptyTrash').onclick=emptyTrash;

const nativeListPreview=nativeAvailable()&&!!nativeConfig().nativeListPreview;
const androidHost=nativeAvailable();document.body.dataset.android=String(androidHost);
const smallScreen=matchMedia('(max-width:850px)');
let lastDrawerSwipeMode='',keyboardShown=false;
function drawerSwipeMode(){
 if(!androidHost||!state||!smallScreen.matches||selectionMode||keyboardShown||nativeMenuActions||document.querySelector('dialog[open]'))return 'off';
 const main=$('main');if(main.classList.contains('drawer-closing'))return 'off';
 return main.dataset.view==='list'?'open':main.dataset.view==='folders'?'close':'off';
}
function syncDrawerGesture(){
 if(!androidHost||!window.MementoNative.setDrawerSwipeMode)return;
 const mode=drawerSwipeMode();if(mode===lastDrawerSwipeMode)return;
 lastDrawerSwipeMode=mode;window.MementoNative.setDrawerSwipeMode(mode);
}
window.mementoDrawerSwipe=direction=>{
 if(navigating||direction!==drawerSwipeMode())return;
 if(direction==='open')void leaveEditor('folders');
 else if(direction==='close')view('list');
};
let nativeListShown=false,nativeListFrame=0,nativeListPayload='',nativeMenuActions=null,nativeMenuSerial=0,nativeMenuAnchor=null;
function nativeListEligible(){
 return nativeListPreview&&state&&smallScreen.matches&&$('main').dataset.view==='list'&&!$('main').classList.contains('drawer-closing')&&!document.querySelector('dialog[open]');
}
// Leave the native list mounted under the WebView's transparent drawer/scrim.
function nativeDrawerOverlay(){
 const main=$('main');
 return nativeListShown&&state&&smallScreen.matches&&(main.dataset.view==='folders'||main.classList.contains('drawer-closing'));
}
function hideNativeList(){
 delete document.body.dataset.nativeDrawer;
 nativePageTransition='';
 if(nativeListFrame){cancelAnimationFrame(nativeListFrame);nativeListFrame=0;}
 nativeMenuActions=null;nativeListPayload='';
 if(nativeListShown){nativeListShown=false;window.MementoNative.hideNativeList();}
}
function publishNativeList(){
 syncDrawerGesture();
 if(!nativeListPreview)return;
 const drawer=nativeDrawerOverlay();
 if(!nativeListEligible()&&!drawer){hideNativeList();return;}
 if(drawer)document.body.dataset.nativeDrawer='true';
 if(!nativeListFrame)nativeListFrame=requestAnimationFrame(()=>{
  nativeListFrame=0;
  const underDrawer=!!nativeDrawerOverlay();
  if(!nativeListEligible()&&!underDrawer){hideNativeList();return;}
  try{
   const styles=getComputedStyle(document.body),palette={};
   for(const k of ['bg','panel','paper','ink','muted','line','accent','tint','on-tint','danger'])palette[k]=styles.getPropertyValue('--'+k).trim();
   const rows=lastRenderedList.map(n=>({id:n.id,rev:n.rev,title:noteTitle(n.value)+(conflictLabel(n)),summary:noteSummary(n.value),pinned:!!n.value.pinned,locked:!!n.value.lock,hasImage:notePresentation(n.value).hasImage,chosen:selectionKeys.has(selectionKey(n))}));
   const data={underDrawer,refreshing:typeof pullSyncRunning!=='undefined'&&pullSyncRunning,updateVersion:!selectionMode&&!$('updateBanner').hidden?pendingUpdateVersion:'',font:normalizeFont(state.prefs?.font),zoom:normalizeZoom(state.prefs?.zoom)/100,density:state.prefs?.density||'comfortable',scrollScope:JSON.stringify([folder,folderTrash||'']),folder,heading:folderName(folder),search:$('search').value,rows,palette,selecting:selectionMode,selectionCount:selectionKeys.size,hasTrash:trashContents().length>0};
   const payload=JSON.stringify(data),transition=nativePageTransition;nativePageTransition='';
   if(payload.length>1_900_000){hideNativeList();return;}
   if(!nativeListShown||payload!==nativeListPayload||transition){window.MementoNative.nativeList(JSON.stringify({...data,transition}));nativeListShown=true;nativeListPayload=payload;}
  }catch{hideNativeList();}
 });
}
if(nativeAvailable()){
 const observer=new MutationObserver(()=>{syncNativeAppearance();publishNativeList();});
 for(const d of document.querySelectorAll('dialog'))observer.observe(d,{attributes:true,attributeFilter:d===menu?['open','class']:['open']});
 smallScreen.addEventListener('change',()=>{if(!smallScreen.matches)clearDrawerClosing();updateDrawerInert();syncNativeAppearance();publishNativeList();});
}
function dismissNativeMenu(){
 if(!nativeMenuActions)return false;
 nativeMenuActions=null;window.MementoNative.dismissNativeMenu();syncDrawerGesture();return true;
}
window.mementoNativeMenuAction=(token,index)=>{
 const pending=nativeMenuActions;
 if(!pending||pending.token!==token)return;
 nativeMenuActions=null;syncDrawerGesture();
 if(Number.isInteger(index)&&pending.items[index]&&$('main').dataset.view==='list'&&!document.querySelector('dialog[open]'))Promise.resolve().then(pending.items[index][1]).catch(e=>toast(e.message||'Action failed.'));
};
window.mementoNativeListAction=(action,id,rev,anchorTop)=>{
 if(!nativeListPreview||$('main').dataset.view!=='list'||document.querySelector('dialog[open]')||nativeMenuActions)return;
 if(action==='update'){acceptUpdateOffer();return;}if(action==='dismissUpdate'){dismissUpdateOffer();return;}
 if(action==='syncPull'){if(!selectionMode&&!navigating&&state)void runPullSync();return;}
 if(action==='search'){$('search').value=id;queueListRender();return;}
 if(action==='folders'){if(selectionMode){clearSelection();renderList();}else leaveEditor('folders');return;}
 if(action==='select'){beginSelection();return;}if(action==='selectAll'){toggleSelectAll();return;}if(action==='emptyTrash'){emptyTrash();return;}if(action==='bulkMove'){nativeMenuAnchor={id:'',rev:'',top:Number.isFinite(anchorTop)?anchorTop:null};try{bulkMove();}finally{nativeMenuAnchor=null;}return;}if(action==='bulkRestore'){bulkRestore();return;}if(action==='bulkDelete'){bulkDelete();return;}
 if(action==='menu'){
  if(nativeListShown&&window.MementoNative.showNativeMenu){nativeMenuAnchor={id:'',rev:'',top:Number.isFinite(anchorTop)?anchorTop:null};try{showListMenu();}finally{nativeMenuAnchor=null;}}
  else showListMenu();return;
 }
 if(action==='create'){if(folder!=='trash')createNote();return;}
 const n=lastRenderedList.find(n=>n.id===id&&n.rev===rev);
 if(n&&(action==='open'||action==='actions')&&selectionMode){toggleSelection(n);return;}
 if(n&&action==='open')openNote(n);
 if(n&&action==='actions'){
  if(nativeListShown&&window.MementoNative.showNativeMenu){nativeMenuAnchor={id:n.id,rev:n.rev,top:Number.isFinite(anchorTop)?anchorTop:null};try{showNoteMenu(n);}finally{nativeMenuAnchor=null;}}
  else{const row=document.getElementById('note-'+n.id+'-'+n.rev);if(row){if(Number.isFinite(anchorTop))$('notes').scrollTop+=row.getBoundingClientRect().top-anchorTop/(window.devicePixelRatio||1);else row.scrollIntoView({block:'nearest'});}showNoteMenu(n,row);}
 }
};
function queueListRender(){if(!renderFrame)renderFrame=requestAnimationFrame(()=>{renderFrame=0;renderList()});}
function renderList(){
 if(renderFrame){cancelAnimationFrame(renderFrame);renderFrame=0;}
 $('heading').textContent=folderName(folder);$('newNote').disabled=folder==='trash';
 const search=$('search').value.trim().toLowerCase();
 // Android list rows need only image-presence metadata; no renderer switch for images.
 const folderNotes=allNotes().filter(n=>noteInFolder(n,folder));
 let ns=search?folderNotes.filter(n=>noteMatches(n.value,search)):folderNotes;if(!selectionMode)ns=listNoteRows(ns);
 ns.sort((a,b)=>sort==='title'?noteTitle(a.value).localeCompare(noteTitle(b.value)):b.updated-a.updated);lastRenderedList=ns;
 const visibleKeys=new Set(ns.map(selectionKey));for(const key of selectionKeys)if(!visibleKeys.has(key))selectionKeys.delete(key);updateListControls();
 $('noteCount').textContent=ns.length+(ns.length===1?' note':' notes');const list=$('notes'),key=JSON.stringify([folder,search,selectionMode,state.prefs.preview==='none',selected?.id,selected?.rev,ns.map(n=>[n.id,n.rev,n.conflict,!!n.value.lock,selectionKeys.has(selectionKey(n))])]);
 if(key===lastListKey){publishNativeList();return;}rememberNotesScroll();lastListKey=key;renderedNotesScope=notesScope();list.replaceChildren();
 const groups=folder==='trash'?[['Trash',ns]]:[['Pinned',ns.filter(n=>n.value.pinned)],['Notes',ns.filter(n=>!n.value.pinned)]];
 for(const [name,arr] of groups){
  if(!arr.length)continue;const g=el('div','note-group');g.append(el('h3','',name));
  for(const n of arr){
   const chosen=selectionMode&&selectionKeys.has(selectionKey(n));const row=el('div','note-row'+(selected?.id===n.id&&selected.rev===n.rev?' active':'')+(chosen?' bulk-selected':'')),b=el('button','note-open'),w=el('div','summary'),v=n.value;
   if(selectionMode){b.setAttribute('aria-pressed',String(chosen));b.innerHTML=icon(chosen?'check':'square');}
   if(v.pinned)b.insertAdjacentHTML('beforeend',icon('pin'));if(v.lock)b.insertAdjacentHTML('beforeend',icon('lock'));
   const summary=noteSummary(v);
   w.append(el('strong','',noteTitle(v)+(conflictLabel(n))));if(summary)w.append(el('small','',summary));else row.classList.add('title-only');b.append(w);
   if(notePresentation(v).hasImage){const marker=el('span','note-image-indicator');marker.setAttribute('role','img');marker.setAttribute('aria-label','Contains image');marker.innerHTML=icon('image');b.append(marker);}
   if(selectionMode)b.onclick=()=>toggleSelection(n);else{holdMenu(b,n);if(document.body.dataset.desktop==='true'&&!v.trashed)bindNoteDrag(b,row,n);}
   row.id='note-'+n.id+'-'+n.rev;row.append(b);g.append(row);
  }list.append(g);
 }
 if(!ns.length){const empty=el('div','empty-list');empty.innerHTML=icon('notes');empty.append(el('div','',search?'No matching notes':folder==='trash'?'No deleted notes':'No notes yet'));list.append(empty);}
 restoreNotesScroll();publishNativeList();
}
function attachmentButton(name,iconName,action,danger=false){
 const b=el('button','attachment-action'+(danger?' danger':''));b.type='button';b.innerHTML=icon(iconName);
 b.setAttribute('aria-label',name);b.onclick=action;return b;
}
function removeAttachment(id){
 if(!draft||draft.trashed)return;rememberEdit();draft.attachments=draft.attachments.filter(x=>x.id!==id);
 dirty=true;commitDraft();renderAttachments();
}
const photoViewer=$('photoViewer'),previewPhoto=$('previewPhoto'),photoStage=$('photoStage'),photoFrame=$('photoFrame');
// Preview-only transform: do not resize the image's layout box or persist the zoom.
function bindPhotoZoom(stage,img,dialog){
 const pointers=new Map();let scale=1,x=0,y=0,gesture=null,lastTap=null,zoomAnimation=null;
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
 function paint(){
  const maxX=Math.max(0,(img.offsetWidth*scale-stage.clientWidth)/2),maxY=Math.max(0,(img.offsetHeight*scale-stage.clientHeight)/2);
  x=clamp(x,-maxX,maxX);y=clamp(y,-maxY,maxY);
  img.style.setProperty('--photo-x',x+'px');img.style.setProperty('--photo-y',y+'px');img.style.setProperty('--photo-zoom',String(scale));
  stage.classList.toggle('zoomed',scale>1);stage.classList.toggle('panning',scale>1&&!!gesture?.moved&&pointers.size>0);
 }
 function stopZoom(){zoomAnimation?.cancel();zoomAnimation=null;}
 function reset(){
  stopZoom();for(const id of [...pointers.keys()])if(stage.hasPointerCapture?.(id))stage.releasePointerCapture(id);
  pointers.clear();gesture=null;lastTap=null;scale=1;x=0;y=0;paint();
 }
 function zoom(next,from,to=from){
  const value=clamp(next,1,5),rect=stage.getBoundingClientRect(),z=stage.currentCSSZoom||1,cx=(rect.left+rect.width/2)/z,cy=(rect.top+rect.height/2)/z,ratio=value/scale;
  x=to.x-cx-(from.x-cx-x)*ratio;y=to.y-cy-(from.y-cy-y)*ratio;scale=value;paint();
 }
 function toggle(point){
  const from=typeof getComputedStyle==='function'?getComputedStyle(img).transform:null;
  stopZoom();zoom(scale>1.01?1:2.5,point);
  if(from&&img.animate&&!(typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches)){
   const to=getComputedStyle(img).transform;
   const animation=img.animate([{transform:from},{transform:to}],{duration:210,easing:'cubic-bezier(.2,.75,.25,1)'});
   zoomAnimation=animation;animation.finished.catch(()=>{}).then(()=>{if(zoomAnimation===animation)zoomAnimation=null;});
  }
 }
 const point=e=>({x:e.clientX/(stage.currentCSSZoom||1),y:e.clientY/(stage.currentCSSZoom||1)});
 const midpoint=pts=>({x:(pts[0].x+pts[1].x)/2,y:(pts[0].y+pts[1].y)/2});
 const distance=pts=>Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y);
 dialog.addEventListener('wheel',e=>{
  if(!dialog.open||!e.deltaY||dialog.classList?.contains('photo-closing'))return;
  e.preventDefault();stopZoom();lastTap=null;const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1);
  zoom(scale*Math.exp(-delta*.0025),point(e));
 },{passive:false});
 stage.addEventListener('pointerdown',e=>{
  if(e.button!==0||pointers.has(e.pointerId)||pointers.size>=2||dialog.classList?.contains('photo-closing'))return;
  e.preventDefault();stopZoom();const p=point(e);
  if(!pointers.size)gesture={start:p,id:e.pointerId,moved:false,multiple:false,outside:e.target===stage,time:typeof performance!=='undefined'?performance.now():Date.now()};
  else{gesture.multiple=true;lastTap=null;}
  pointers.set(e.pointerId,p);
  try{stage.setPointerCapture(e.pointerId);}catch{}paint();
 });
 stage.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  e.preventDefault();const before=[...pointers.values()],old=pointers.get(e.pointerId),next=point(e);
  if(gesture&&Math.hypot(next.x-gesture.start.x,next.y-gesture.start.y)>7)gesture.moved=true;
  pointers.set(e.pointerId,next);const after=[...pointers.values()];
  if(after.length===2){const d=distance(before);if(d>0)zoom(scale*distance(after)/d,midpoint(before),midpoint(after));}
  else if(scale>1&&gesture?.moved){x+=next.x-old.x;y+=next.y-old.y;paint();}
 });
 const end=e=>{
  if(!pointers.delete(e.pointerId))return;
  if(stage.hasPointerCapture?.(e.pointerId))stage.releasePointerCapture(e.pointerId);
  if(!pointers.size){
   const g=gesture;gesture=null;const now=typeof performance!=='undefined'?performance.now():Date.now(),p=point(e);
   const tap=e.type==='pointerup'&&g&&!g.moved&&!g.multiple&&now-g.time<450&&Math.hypot(p.x-g.start.x,p.y-g.start.y)<9;
   if(tap&&g.outside&&scale===1){lastTap=null;closePhoto();}
   else if(tap&&e.pointerType==='mouse'){lastTap=null;toggle(p);}
   else if(tap&&e.pointerType==='touch'){
    if(lastTap&&now-lastTap.time<350&&Math.hypot(p.x-lastTap.x,p.y-lastTap.y)<32){lastTap=null;toggle(p);}
    else lastTap={...p,time:now};
   }else lastTap=null;
  }
  paint();
 };
 for(const type of ['pointerup','pointercancel','lostpointercapture'])stage.addEventListener(type,end);
 stage.addEventListener('dragstart',e=>e.preventDefault());
 img.addEventListener('load',paint);
 if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(dialog.open)paint();}).observe(stage);
 return {reset};
}
const photoZoom=bindPhotoZoom(photoStage,previewPhoto,photoViewer),photoTint=$('photoTint');
let photoOrigin=null,photoAnimations=[],photoClosing=false,photoSequence=0;
function photoTransform(){
 const source=photoOrigin?.isConnected?photoOrigin.getBoundingClientRect():null,target=photoFrame.getBoundingClientRect();
 if(!source?.width||!source.height||!target.width||!target.height)return null;
 const z=photoFrame.currentCSSZoom||1,x=(source.left+source.width/2-target.left-target.width/2)/z,y=(source.top+source.height/2-target.top-target.height/2)/z;
 const sx=source.width/target.width,sy=source.height/target.height;
 const radius=parseFloat(getComputedStyle(photoOrigin).borderTopLeftRadius)||0;
 return {transform:'translate('+x+'px,'+y+'px) scale('+sx+','+sy+')',borderRadius:(radius/sx)+'px / '+(radius/sy)+'px'};
}
function stopPhotoAnimations(){for(const a of photoAnimations)a.cancel();photoAnimations=[];}
function revealPhotoOrigin(){photoOrigin?.classList.remove('photo-preview-origin');photoOrigin=null;}
function animatePhoto(open){
 const sequence=++photoSequence,wasAnimating=photoAnimations.length>0;
 // Capture the actual in-flight values first, so reversing opening is seamless.
 const oldStage=getComputedStyle(photoFrame),oldTransform=oldStage.transform,oldRadius=oldStage.borderRadius,
  oldOpacity=Number(oldStage.opacity),oldTint=Number(getComputedStyle(photoTint).opacity),oldImage=getComputedStyle(previewPhoto).transform;
 stopPhotoAnimations();
 const destination=photoTransform(),settled={transform:'none',borderRadius:'9px',opacity:1};
 if(!open)photoZoom.reset();
 if(reducedMotion.matches||!photoFrame.animate){
  photoTint.style.opacity=open?'1':'0';return Promise.resolve(sequence);
 }
 const origin=destination?{...destination,opacity:1}:{...settled,opacity:0};
 const start=open?origin:wasAnimating?{transform:oldTransform,borderRadius:oldRadius,opacity:oldOpacity}:settled;
 const finish=open?settled:origin;
 const duration=open?240:200,options={duration,easing:'cubic-bezier(.16,1,.3,1)',fill:'both'};
 if(destination&&photoOrigin)photoOrigin.classList.add('photo-preview-origin');
 // A real viewport-sized tint shares the same WAAPI document timeline. No
 // discrete dialog/backdrop transition can outlive or precede the image.
 const flight=photoFrame.animate([start,finish],options);
 const tint=photoTint.animate([{opacity:open?0:oldTint},{opacity:open?1:0}],options);
 photoAnimations=[flight,tint];
 if(!open&&oldImage!=='none')photoAnimations.push(previewPhoto.animate([{transform:oldImage},{transform:'none'}],options));
 if(androidHost&&window.MementoNative.setAppLockStyle){const accent=styles.getPropertyValue('--accent').trim(),font=document.body.dataset.font,key=accent+':'+font;if(window.notepadAppLockStyle!==key){window.notepadAppLockStyle=key;window.MementoNative.setAppLockStyle(accent,font);}}
 if(androidHost&&window.MementoNative.setSystemBarScrim)scheduleNativeBarScrim();
 return Promise.all(photoAnimations.map(a=>a.finished.catch(()=>{}))).then(()=>{
  if(sequence===photoSequence&&open){photoTint.style.opacity='1';stopPhotoAnimations();}
  return sequence;
 });
}
function closePhoto(){
 if(!photoViewer.open||photoClosing)return;
 photoClosing=true;photoViewer.classList.add('photo-closing');
 animatePhoto(false).then(sequence=>{
  if(sequence!==photoSequence||!photoViewer.open)return;
  // Keep the exact terminal transform until the modal leaves the top layer.
  // Restore the real inline image in the same rendering frame.
  revealPhotoOrigin();photoViewer.close();stopPhotoAnimations();
 });
}
photoViewer.addEventListener('cancel',e=>{e.preventDefault();closePhoto();});
photoViewer.addEventListener('close',()=>{++photoSequence;stopPhotoAnimations();revealPhotoOrigin();photoClosing=false;photoViewer.classList.remove('photo-closing');photoZoom.reset();photoTint.style.opacity='0';previewPhoto.removeAttribute('src');previewPhoto.alt='';});
function showPhoto(a,origin=null){
 photoZoom.reset();hideInlineResize();revealPhotoOrigin();photoOrigin=origin;previewPhoto.src=a.data;previewPhoto.alt=a.name;
 photoTint.style.opacity='0';
 if(!photoViewer.open)photoViewer.showModal();
 if(previewPhoto.complete&&previewPhoto.naturalWidth)animatePhoto(true);
 else previewPhoto.addEventListener('load',()=>{if(photoViewer.open&&!photoClosing)animatePhoto(true);},{once:true});
}
// Preview a proportional resize during the gesture; commit one undoable, persisted edit on release.
function bindResizeHandle(handle,target,container,storedWidth,preview,commit){
 let drag=null,frame=0;
 const paint=()=>{frame=0;if(drag&&drag.moved&&drag.painted!==drag.value){drag.painted=drag.value;preview(drag.value);}};
 const clear=cancel=>{if(!drag)return;const d=drag;if(frame){cancelAnimationFrame(frame);frame=0;}if(!cancel&&d.moved)paint();drag=null;if(cancel||!d.moved)preview(d.original);else if(d.value!==d.original)commit(d.value);};

 handle.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0||!draft||draft.trashed)return;
  const img=target(),host=container();if(!img||!host)return;
  const rect=img.getBoundingClientRect(),available=host.clientWidth*(img.currentCSSZoom||1);if(!rect.width||!available)return;
  e.preventDefault();e.stopPropagation();
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,width:rect.width,ratio:rect.height/rect.width,available,original:storedWidth(),value:storedWidth(),moved:false};
  handle.setPointerCapture(e.pointerId);
 });
 handle.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;e.preventDefault();
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;if(!drag.moved&&Math.hypot(dx,dy)<3)return;
  drag.moved=true;const change=(dx+dy*drag.ratio)/(1+drag.ratio*drag.ratio);
  drag.value=Math.max(10,Math.min(100,Math.round((drag.width+change)/drag.available*100)));
  if(!frame&&drag.painted!==drag.value)frame=requestAnimationFrame(paint);
 });
 handle.addEventListener('pointerup',e=>{if(drag?.id===e.pointerId){e.preventDefault();clear(false);}});
 handle.addEventListener('pointercancel',()=>clear(true));
 handle.addEventListener('lostpointercapture',()=>clear(true));
 handle.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});
 handle.addEventListener('keydown',e=>{
  const delta=['ArrowRight','ArrowDown'].includes(e.key)?5:['ArrowLeft','ArrowUp'].includes(e.key)?-5:0;if(!delta||!draft||draft.trashed)return;
  const img=target(),host=container();if(!img||!host||!host.clientWidth)return;
  e.preventDefault();const before=storedWidth()??Math.round(img.getBoundingClientRect().width/(host.clientWidth*(img.currentCSSZoom||1))*100),next=Math.max(10,Math.min(100,before+delta));
  preview(next);commit(next);
 });
}
function resizeButton(){const b=el('button','image-resize-handle');b.type='button';b.setAttribute('aria-label','Resize image. Drag the corner or use arrow keys.');b.innerHTML=icon('resize-image');return b;}
let inlineResizeImage=null;
const inlineResizeHandle=resizeButton();inlineResizeHandle.classList.add('inline-resize-handle');inlineResizeHandle.hidden=true;document.body.append(inlineResizeHandle);
function hideInlineResize(){inlineResizeImage=null;inlineResizeHandle.hidden=true;}
function positionInlineResize(){
 const img=inlineResizeImage;if(!img||!editor.contains(img)||!draft||draft.trashed){hideInlineResize();return;}
 const r=img.getBoundingClientRect(),clip=$('editing').getBoundingClientRect();
 const visible=r.width&&r.height&&r.right>=clip.left&&r.left<=clip.right&&r.bottom>=clip.top&&r.top<=clip.bottom;
 inlineResizeHandle.hidden=!visible;
 if(visible){const z=inlineResizeHandle.currentCSSZoom||1;inlineResizeHandle.style.left=(Math.max(clip.left,Math.min(r.right,clip.right)-34*z)/z)+'px';inlineResizeHandle.style.top=(Math.max(clip.top,Math.min(r.bottom,clip.bottom)-34*z)/z)+'px';}
}
function previewInlineResize(width){
 const img=inlineResizeImage;if(!img||!editor.contains(img))return;
 if(width===undefined){img.style.removeProperty('width');img.style.removeProperty('height');delete img.dataset.width;}
 else{img.dataset.width=width;img.style.width=width+'%';img.style.height='auto';}
 if(!resizeHandleFrame)resizeHandleFrame=requestAnimationFrame(()=>{resizeHandleFrame=0;positionInlineResize();});
}
bindResizeHandle(inlineResizeHandle,()=>inlineResizeImage,()=>inlineResizeImage?.parentElement||editor,()=>imageWidth(Number(inlineResizeImage?.dataset.width)),previewInlineResize,()=>{readDraft();commitDraft();});
editor.addEventListener('click',e=>{if(draft&&!draft.trashed&&e.target instanceof HTMLImageElement){inlineResizeImage=e.target;positionInlineResize();}else hideInlineResize();});
$('noteScroll').addEventListener('scroll',positionInlineResize,{passive:true,capture:true});
let resizeHandleFrame=0;window.addEventListener('resize',()=>{if(inlineResizeImage&&!resizeHandleFrame)resizeHandleFrame=requestAnimationFrame(()=>{resizeHandleFrame=0;positionInlineResize();});});
editor.addEventListener('input',hideInlineResize);
$('title').addEventListener('focus',hideInlineResize);
document.addEventListener('pointerdown',e=>{if(inlineResizeImage&&e.target!==inlineResizeImage&&!inlineResizeHandle.contains(e.target))hideInlineResize();});
function insertEditableImage(data,name,insertion=null,width){
 if(!draft||draft.trashed)return null;
 const img=el('img');img.src=data;img.alt=name||'Image';if(width!==undefined){img.dataset.width=width;img.style.width=width+'%';}
 const r=insertion&&editor.contains(insertion.commonAncestorContainer)?insertion.cloneRange():document.createRange();
 if(!insertion||!editor.contains(insertion.commonAncestorContainer)){r.selectNodeContents(editor);r.collapse(false);}
 // Use a collapsed cursor, retain any selected text, and provide a normal text line.
 r.collapse(false);const line=el('div');line.append(img);const after=el('div');after.append(el('br'));
 const block=(r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement)?.closest('p,div,h1,h2,h3');
 if(block&&block!==editor&&editor.contains(block)&&!block.closest('table,li,[data-callout]')){
  const tail=document.createRange();tail.selectNodeContents(block);tail.setStart(r.startContainer,r.startOffset);const trailing=tail.extractContents();
  if(trailing.childNodes.length){after.replaceChildren(trailing);if(!after.textContent.trim()&&!after.querySelector('br,img,input,hr,table,details'))after.append(el('br'));}
  block.after(line,after);
 }else if(r.startContainer===editor){r.insertNode(after);after.before(line);}
 else{r.insertNode(img);const br=el('br');img.after(br);if(!br.nextSibling||br.nextSibling.nodeType===3&&!br.nextSibling.data)br.after(el('br'));const caret=document.createRange();caret.setStartAfter(br);caret.collapse(true);editor.onfocus=null;editor.focus();getSelection().removeAllRanges();getSelection().addRange(caret);range=caret.cloneRange();readDraft();return caret;}
 editor.onfocus=null;focusAt(after);after.scrollIntoView({block:"nearest"});readDraft();return getSelection().getRangeAt(0).cloneRange();
}
function renderAttachments(){
 const out=$('attachments');out.replaceChildren();$('editing').classList.toggle('has-photos',!!draft?.attachments.some(a=>a.type.startsWith('image/')));
 if(!draft)return;
 for(const a of draft.attachments){
  if(a.type.startsWith('image/')){
   const figure=el('figure','photo-attachment'),frame=el('div','photo-frame'),show=el('button','photo-open'),img=el('img');
   show.type='button';show.setAttribute('aria-label','View photo '+a.name);img.src=a.data;img.alt=a.name;img.loading='lazy';img.decoding='async';
   show.append(img);show.onclick=()=>showPhoto(a,img);frame.append(show);figure.append(frame);
   const preview=width=>{frame.classList.toggle('resized-image',width!==undefined);frame.style.width=width===undefined?'':width+'%';};
   preview(imageWidth(a.width));
   if(!draft.trashed){
    const handle=resizeButton(),noteId=selected?.id;frame.append(handle);
    bindResizeHandle(handle,()=>img,()=>out,()=>imageWidth(draft?.attachments.find(x=>x.id===a.id)?.width),preview,width=>{
     if(!draft||draft.trashed||selected?.id!==noteId)return;const current=draft.attachments.find(x=>x.id===a.id);if(!current||current.width===width)return;
     rememberEdit();draft.attachments=draft.attachments.map(x=>x.id===a.id?{...x,width}:x);dirty=true;commitDraft();
    });
   }
   const controls=el('div','photo-controls');
   controls.append(attachmentButton('Save photo','download',()=>downloadData(a.data,a.name)));
   if(!draft.trashed){controls.append(attachmentButton('Move photo into note','image',()=>{if(!draft||draft.trashed)return;insertEditableImage(a.data,a.name,null,imageWidth(a.width));removeAttachment(a.id);}),attachmentButton('Remove photo','trash',()=>removeAttachment(a.id),true));}
   figure.append(controls);out.append(figure);
  }else{
   const card=el('div','attachment-card');card.innerHTML=icon('attachment');card.append(el('span','',a.name));
   const dl=el('button','','Open');dl.onclick=()=>downloadData(a.data,a.name);card.append(dl);
   if(!draft.trashed){const b=el('button','','Remove');b.onclick=()=>removeAttachment(a.id);card.append(b);}out.append(card);
  }
 }
}
function downloadData(data,name){if(nativeAvailable()&&data.startsWith('data:')){try{const comma=data.indexOf(','),mime=data.slice(5,data.indexOf(';')),binary=atob(data.slice(comma+1)),bytes=Uint8Array.from(binary,c=>c.charCodeAt(0));downloadBlob(new Blob([bytes],{type:mime}),name);}catch{toast('Could not save attachment');}return;}const a=el('a');a.href=data;a.download=name;document.body.append(a);a.click();a.remove();}
// Pull down only from the beginning of the note; native scrolling stays intact.
const dateViewport=$('editing'),noteScroll=$('noteScroll'),dateReveal=$('noteDates');
let dateGesture=null,dateDistance=0;
function canPullDates(){return document.body.dataset.desktop!=='true'&&!dateViewport.hidden&&!dateReveal.hidden&&!dateViewport.classList.contains('keyboard-open')&&!document.querySelector('dialog[open]');}
function atNoteTop(){return noteScroll.scrollTop<=2;}
function setDatePull(distance){
 dateViewport.classList.remove('retracting-dates');
 const limit=dateReveal.offsetHeight+10;
 dateDistance=Math.min(limit/.56,Math.max(0,distance));
 const offset=Math.min(limit,dateDistance*.56);
 dateViewport.style.setProperty('--date-pull',offset+'px');
 if(offset)hideInlineResize();
}
function resetDatePull(animate=false){
 dateGesture=null;dateDistance=0;
 dateViewport.classList.toggle('retracting-dates',animate);
 dateViewport.style.setProperty('--date-pull','0px');
}
noteScroll.addEventListener('touchstart',e=>{
 resetDatePull();
 if(!canPullDates()||e.touches.length!==1||e.target.closest('button,input,a,.image-resize-handle'))return;
 const t=e.touches[0];dateGesture={id:t.identifier,x:t.clientX,y:t.clientY,lastY:t.clientY,vertical:false,atTop:atNoteTop()};
},{passive:true});
noteScroll.addEventListener('touchmove',e=>{
 const g=dateGesture;if(!g)return;
 if(!canPullDates()||e.touches.length!==1||window.getSelection()?.isCollapsed===false){resetDatePull(true);return;}
 const t=e.touches[0];if(t.identifier!==g.id){resetDatePull(true);return;}
 const dy=t.clientY-g.lastY;g.lastY=t.clientY;
 if(!g.vertical){
  const x=Math.abs(t.clientX-g.x),y=Math.abs(t.clientY-g.y);
  if(x>8&&x>y){resetDatePull();return;}
  if(y<8)return;g.vertical=true;
 }
 const top=atNoteTop();
 if(dateDistance>0||top&&g.atTop&&dy>0)setDatePull(top?dateDistance+dy:0);
 g.atTop=top;
},{passive:true});
for(const event of ['touchend','touchcancel'])noteScroll.addEventListener(event,()=>resetDatePull(true),{passive:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden)resetDatePull();});
// Count visible body text only, not markup, title, or attached files.
function countNoteText(text){
 let words=0,characters=0,inWord=false;
 for(const char of text){
  characters++;
  if(/\s/u.test(char))inWord=false;
  else if(!inWord){words++;inWord=true;}
 }
 return {words,characters};
}
function updateNoteStats(){
 const mode=noteStatsMode(),visible=mode!=='hidden';
 $('wordCount').hidden=mode==='characters';$('characterCount').hidden=mode==='words';
 $('noteStats').hidden=!visible;
 if(!visible)return;
 const text=editor.innerText||'';
 const {words,characters}=countNoteText(text==='\n'&&!editor.textContent?'':text);
 $('wordCount').textContent=words.toLocaleString()+(words===1?' word':' words');
 $('characterCount').textContent=characters.toLocaleString()+(characters===1?' character':' characters');
}
function noteStatsMode(){return state?.prefs?.noteStatsMode|| (state?.prefs?.showNoteStats===false?'hidden':'both');}
let cursorPositions=new Map();try{cursorPositions=new Map(JSON.parse(localStorage.getItem('notepad.cursor-positions.v1')||'[]'));}catch{}
function saveCursorPosition(){
 if(!selected||!draft||draft.trashed)return;
 const sel=getSelection();if(!sel?.rangeCount||!editor.contains(sel.anchorNode))return;
 try{const r=document.createRange();r.selectNodeContents(editor);r.setEnd(sel.anchorNode,sel.anchorOffset);cursorPositions.set(selected.id,{offset:r.toString().length,scroll:$('noteScroll').scrollTop,revision:selected.rev});if(cursorPositions.size>300)cursorPositions.delete(cursorPositions.keys().next().value);localStorage.setItem('notepad.cursor-positions.v1',JSON.stringify([...cursorPositions]));}catch{}
}
function restoreCursorPosition(id){
 const mode=state?.prefs?.cursorMode||'last',saved=cursorPositions.get(id),offset=mode==='beginning'?0:mode==='end'?Infinity:saved?.offset??0;
 try{const r=document.createRange(),walk=document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);let node,left=offset,placed=false;
 while((node=walk.nextNode())){if(left<=node.length){r.setStart(node,left);r.collapse(true);placed=true;break;}left-=node.length;}
 if(!placed){r.selectNodeContents(editor);r.collapse(false);}range=r.cloneRange();
 // Set the selection when the editor receives focus, never force the mobile keyboard open.
 if(mode==='last'&&saved)$('noteScroll').scrollTop=saved.scroll;else if(mode==='end')$('noteScroll').scrollTop=$('noteScroll').scrollHeight;
 editor.onfocus=()=>{if(!range||!editor.contains(range.startContainer))return;const selection=getSelection();selection.removeAllRanges();selection.addRange(range);editor.onfocus=null;};
 }catch{}
}
function dismissEditorOverlays(){
 hideLinkQuickOpen();dismissNativeMenu();
 menuEpoch++;if(menu.open){menu.close();menu.classList.remove('menu-ready','closing');}
 for(const id of ['toolPrompt','confirmAction','entry','conflictDialog']){const d=$(id);if(d?.open)d.close();}
 if(photoViewer.open){++photoSequence;stopPhotoAnimations();photoViewer.close();photoTint.style.opacity='0';}
 hideInlineResize();$('toolbarTip').hidden=true;clearTimeout(toolbarTipTimer);
 getSelection()?.removeAllRanges();range=null;setActiveCell(null);
}
function clearEditor(){
 hideLinkQuickOpen();saveCursorPosition();editor.onfocus=null;
 resetDatePull();hideInlineResize();closePhoto();history.clear();updateHistoryButtons();
 selected=null;draft=null;unlocked=null;dirty=false;clearTimeout(saveTimer);setActiveCell(null);range=null;
 $('title').value='';editor.replaceChildren();$('attachments').replaceChildren();$('date').textContent='';$('createdDate').textContent='';$('editorModifiedDate').textContent='';$('editorModified').hidden=true;$('wordCount').textContent='0 words';$('characterCount').textContent='0 characters';$('noteDates').hidden=true;$('createdDateRow').hidden=true;$('noteScroll').scrollTop=0;updateEditorSync();
 $('editing').hidden=true;$('tools').hidden=true;$('emptyEditor').hidden=false;$('editorMenu').disabled=true;$('done').disabled=true;
}
function reconcileNoteProtection(){
 if(!state)return;
 if($('conflictDialog').open&&!resolvableHeads(state,$('conflictDialog').dataset.noteId).length)$('conflictDialog').close();
 const target=selected;
 if(target&&draft&&!draft.lock&&noteIsProtected(state,target.id)){
  // The plaintext revision remains recoverable in the model. Wipe rendered
  // contents and clipboard-free UI state before yielding to storage or network.
  if(dirty){
   // Save the pending edit as a retained concurrent revision, not as a child
   // of the remote lock. The original selected revision may already be gone.
   preserveDraftConflict(state,target.id,target,structuredClone(draft));
   dirty=false;save();
  }
  if($('toolPrompt')?.open)$('toolPrompt').close();
  dismissNativeMenu();if(menu.open)void closeMenu();
  clearEditor();view('list');toast('This note was locked on another device. Reopen to unlock it.');
  renderFolders();renderList();
 }
 if(selected)refreshEmbeds();
}
function updateDate(time,created){
 const format=t=>new Date(t).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
 const modified=$('date');modified.textContent=format(time);modified.dateTime=new Date(time).toISOString();
 const headerDate=$('editorModifiedDate');headerDate.textContent=modified.textContent;headerDate.dateTime=modified.dateTime;$('editorModified').title='Modified '+modified.textContent;$('editorModified').hidden=false;
 if(created!==undefined){
  const c=$('createdDate');c.textContent=format(created);c.dateTime=new Date(created).toISOString();$('createdDateRow').hidden=false;
 }else $('createdDateRow').hidden=true;
 $('noteDates').hidden=false;
}

async function leaveEditor(target='list',message=''){
 saveCursorPosition();
 if(navigating)return;navigating=true;
 try{if(!await flushDraft())return;clearEditor();if(target==='folders'){clearSelection();if(folderGrant){hideNativeList();folderGrant=null;folderTrash=null;folder='all';$('search').value='';}renderFolders();}view(target);renderList();if(message)toast(message);}finally{navigating=false;}
}
async function chooseFolder(id,trashScope=null){if(navigating)return;navigating=true;try{if(!await flushDraft())return;const target=trashScope||id;if(folderLocked(target)&&folderGrant!==target&&!await authenticateFolder())return;clearSelection();folderGrant=folderLocked(target)?target:null;folderTrash=trashScope;folder=id;$('search').value='';clearEditor();renderFolders();renderList();view('list');}finally{navigating=false;}}
async function toggleFolderLock(id){
 const before=getFolder(id),locked=folderLocked(id);if(!before||!await flushDraft()||!await authenticateFolder(locked?'remove':'lock'))return;
 const f=getFolder(id);if(!f||locked!==folderLocked(id)){toast('Folder changed. Try again.');return;}const next=!locked;
 if(next)hideNativeList();
 editFolder(state,id,{...f.value,locked:next});
 if(Array.isArray(state.prefs.lockedFolders))state.prefs.lockedFolders=state.prefs.lockedFolders.filter(x=>x!==id);
 if(next&&(folder===id||folderTrash===id||draft?.folder===id)){clearEditor();folder='all';folderTrash=null;$('search').value='';view('folders');}
 if(folderGrant===id)folderGrant=null;
 renderFolders();renderList();await persist();scheduleSync();toast(next?'Folder locked':'Folder unlocked');
}
async function folderPermission(id){return !folderLocked(id)||folderGrant===id||await authenticateFolder();}
async function renameFolder(id){
 if(!await folderPermission(id))return;const f=getFolder(id);if(!f)return;
 openEntry('Rename folder',f.value.name,name=>{const current=getFolder(id);if(!current)return;if(allFolders().some(x=>x.id!==id&&x.value.name.toLowerCase()===name.toLowerCase()))throw Error('That name is already in use.');editFolder(state,id,{...current.value,name,deleted:false,locked:folderLocked(id)});save();renderFolders();renderList();});
}
async function deleteFolder(id){
 if(!await folderPermission(id)||!await flushDraft())return;const f=getFolder(id);if(!f||!await confirmAction("Delete folder?","Its notes will move to All Notes.","Delete"))return;
 editFolder(state,id,{...f.value,deleted:true,locked:false});
 if(Array.isArray(state.prefs.lockedFolders))state.prefs.lockedFolders=state.prefs.lockedFolders.filter(x=>x!==id);
 save();await chooseFolder('all');
}
function showFolderMenu(id,anchor,point=null){
 const f=getFolder(id);if(!f)return;const locked=folderLocked(id);
 const items=[['New note',async()=>{await chooseFolder(id);if(folder===id&&folderAccess(id))await createNote();},false,'plus'],
 ['Rename folder',()=>renameFolder(id),false,'pencil']];
 if(nativeAvailable()&&window.MementoNative.authenticateFolder)items.push([locked?'Unlock folder':'Lock folder',()=>toggleFolderLock(id),false,locked?'unlock':'lock']);
 items.push(['Delete folder',()=>deleteFolder(id),true,'trash']);showMenu('Folder options',items,true,anchor,point);
}
function relockFolder(){
 if(!folderGrant)return false;
 hideNativeList();clearSelection();folderGrant=null;folderTrash=null;folder='all';$('search').value='';dismissEditorOverlays();
 if(menu.open)menu.close();
 if($('permanentDeleteDialog')?.open)$('permanentDeleteDialog').close();
 if($('toolPrompt')?.open)$('toolPrompt').close();
 $('editing').hidden=true;view('folders');renderFolders();renderList();
 // Seal or save the active note before dropping editor state.
 flushDraft().then(ok=>{if(ok&&!folderGrant){clearEditor();renderList();}}).catch(()=>{});
 return true;
}
// Only merge structurally independent, aligned top-level blocks. Whole
// tables/images/formatting are atomic blocks; ambiguous insertions stay manual.
function mergeBodyBlocks(base,a,b){
 const split=html=>{const t=document.createElement('template');t.innerHTML=html;return [...t.content.childNodes].map(n=>{const d=document.createElement('div');d.append(n.cloneNode(true));return d.innerHTML;});};
 const x=split(base),y=split(a),z=split(b);
 if(x.length!==y.length||x.length!==z.length)return null;
 const out=[];
 for(let i=0;i<x.length;i++){if(y[i]===z[i]||z[i]===x[i])out.push(y[i]);else if(y[i]===x[i])out.push(z[i]);else return null;}
 return sanitize(out.join(''));
}
function updateConflictNotice(id,conflicting){
 const canResolve=resolvableHeads(state,id).length>0,recovery=state.conflictRecovery?.[id];
 $('conflict').hidden=!conflicting&&!recovery;
 $('conflictText').textContent=conflicting?'Another device edited this note too. Both versions are safe.':'Original versions are available on this device.';
 $('resolveConflict').hidden=!canResolve;$('restoreConflict').hidden=!recovery;
}
$('resolveConflict').onclick=()=>{if(selected)void openConflict(selected.id);};
$('restoreConflict').onclick=async()=>{
 const id=selected?.id;if(!id||!await flushDraft())return;pruneSyncHistory(state);
 const originals=state.conflictRecovery?.[id];if(!originals?.length||!await confirmAction("Restore originals?","The resolved note will stay unchanged.","Restore"))return;
 for(const h of originals)edit(state,'note',uid(),structuredClone(h.value));
 delete state.conflictRecovery[id];await persist();renderFolders();renderList();updateConflictNotice(id,false);scheduleSync();toast('Original versions restored.');
};
function openConflict(id){
 const hs=resolvableHeads(state,id);if(!hs.length)return;
 const dialog=$('conflictDialog'),versions=$('conflictVersions'),manual=$('conflictManual'),manualTitle=$('conflictManualTitle'),manualBody=$('conflictManualBody');
 versions.replaceChildren();manual.hidden=true;manualBody.replaceChildren();
 for(const [i,h] of hs.entries()){
  const label=el('label','conflict-version'),radio=el('input');radio.type='radio';radio.name='conflictVersion';radio.value=String(i);radio.checked=i===0;radio.onchange=()=>{manual.hidden=true;manualBody.replaceChildren();};
  const summary=el('div');summary.append(el('strong','',noteTitle(h.value)),el('small','',new Date(h.updated).toLocaleString()+' · '+(h.clock[state.device]?'Includes edits from this device':'Other device')),el('p','',noteBodyText(h.value.body)||'Empty note'),el('small','',(h.value.attachments||[]).length+' attachment(s)'));
  label.append(radio,summary);versions.append(label);
 }
 const checked=()=>Number(versions.querySelector('input:checked')?.value||0);
 $('conflictEdit').onclick=()=>{const h=hs[checked()];manualTitle.value=h.value.title;manualBody.innerHTML=sanitize(h.value.body);manual.hidden=false;manualBody.focus();};
 $('conflictConfirm').onclick=()=>finish('choose');$('conflictBoth').onclick=()=>finish('both');
 let resolving=false;
 async function finish(mode){
  if(resolving)return;resolving=true;if(!await flushDraft()){resolving=false;return;}
  const head=hs[checked()],value=structuredClone(head.value);
  if(!manual.hidden&&mode==='choose'){value.title=manualTitle.value;value.body=sanitize(manualBody.innerHTML);}
  try{
   const next=resolveHeads(state,id,hs,value);
   if(mode==='both')for(const h of hs)if(h.rev!==head.rev)edit(state,'note',uid(),structuredClone(h.value));
   await persist();dialog.close();renderFolders();renderList();showEditor({id,...next,conflict:false},next.value);scheduleSync();toast('Conflict resolved.');
  }catch(e){dialog.close();toast(e.message);}
 }
 dialog.addEventListener('close',()=>{manualBody.replaceChildren();versions.replaceChildren();},{once:true});
 dialog.dataset.noteId=id;dialog.showModal();
}
// Keep a real editable line after a final image, including imported notes
// with nested formatting, a bare image, or trailing whitespace.
function ensureImageTail(){
 let last=editor.lastElementChild;if(!last)return null;
 while(last?.matches('br'))last=last.previousElementSibling;if(!last)return null;
 if(last.matches('div,p')&&!last.textContent.trim()&&!last.querySelector('img,input,table,hr,details,blockquote')&&last.querySelector('br'))return last;
 const trailing=Array.from(editor.childNodes).slice(Array.from(editor.childNodes).indexOf(last)+1);
 if(trailing.some(n=>n.textContent.trim()))return null;
 let node=last;
 while(node&&!node.matches('img')){
  if(node.matches('table,ul,ol,li,pre,[data-callout]'))return null;
  node=[...node.childNodes].reverse().find(n=>n.nodeType===1&&!n.matches('br')||n.nodeType===3&&n.data.trim());
  if(!node||node.nodeType!==1)return null;
 }
 if(!node?.matches('img'))return null;
 const line=el('div');line.append(el('br'));editor.append(line);return line;
}
function focusImageTail(){
 if(!draft||draft.trashed||!editor.querySelector('img'))return false;
 const line=ensureImageTail();if(!line)return false;
 editor.onfocus=null;focusAt(line);line.scrollIntoView({block:'nearest'});return true;
}
// The empty space beneath a photo used to be outside the contenteditable.
// A tap there must place the real caret after the photo, not just dismiss it.
$('noteContent').addEventListener('click',e=>{
 if(!draft||draft.trashed||e.target.closest('img,button,a,input,table,#attachments,#title'))return;
 const img=[...editor.querySelectorAll('img')].at(-1);
 if(!img||e.clientY<img.getBoundingClientRect().bottom)return;
 const tail=editor.lastElementChild;
 if(e.target===$('noteContent')||e.target===editor||e.target===tail&&tail.matches('div,p')&&!tail.textContent.trim()&&!tail.querySelector('img'))
  focusImageTail();
});
function showEditor(n,value,session=null){
 clearEditor();selected={id:n.id,rev:n.rev,clock:n.clock,created:n.created};draft=structuredClone(value);unlocked=session;dirty=false;
 $('editing').hidden=false;$('emptyEditor').hidden=true;$('tools').hidden=draft.trashed;$('editorMenu').disabled=false;$('done').disabled=false;
 $('title').value=draft.title;$('title').disabled=draft.trashed;editor.innerHTML=sanitize(draft.body);normalizeMarkdownDOM(editor);normalizeLinkDOM(editor);if(!draft.trashed)ensureImageTail();editor.contentEditable=String(!draft.trashed);refreshTableLayout();refreshEmbeds();updateToolbarVisibility();
 for(const checkbox of editor.querySelectorAll('input[type=checkbox]'))checkbox.disabled=draft.trashed;
 updateDate(n.updated,n.created);updateConflictNotice(n.id,n.conflict);updateEditorSync();
 renderAttachments();updateHistoryButtons();updateToolbarActive();renderList();view('editor');$('noteScroll').scrollTop=0;updateNoteStats();restoreCursorPosition(n.id);
}
const lookup=n=>allNotes().find(x=>x.id===n.id&&x.rev===n.rev);
async function refreshTarget(n){
 const ref=selected?.id===n.id&&selected.rev===n.rev?selected:n;
 if(!await flushDraft())return null;
 const current=lookup(ref);if(current&&!folderAccess(current.value.folder))return null;if(!current)toast('Note changed. Open the latest version and try again.');return current||null;
}
// Android biometrics authenticate the portable encrypted note key.
const nativeNoteLock=()=>nativeAvailable()&&typeof window.MementoNative.enrollNoteUnlock==='function'&&typeof window.MementoNative.unlockNote==='function';
let nativeUnlockRequest=null;
window.mementoNoteUnlockResult=result=>{
 if(!nativeUnlockRequest||result?.request!==nativeUnlockRequest.id)return;
 const {resolve,canceled}=nativeUnlockRequest;nativeUnlockRequest=null;window.mementoFingerprintDialog(null,'');resolve(canceled?{status:'cancel'}:result);
};
function nativeUnlock(method,id,salt,secret){
 return new Promise(resolve=>{
  if(nativeUnlockRequest){resolve({status:'cancel'});return;}
  const request=uid();nativeUnlockRequest={id:request,resolve};
  try{
   if(method==='unlockNote'&&!window.MementoNative.hasNativeNotePrompt?.()&&window.MementoNative.canPreviewCustomFingerprint?.())window.mementoFingerprintDialog('Unlock note','Preparing fingerprint…');
   if(secret===undefined)window.MementoNative[method](request,id,salt);else window.MementoNative[method](request,id,salt,secret);
  }catch{nativeUnlockRequest=null;window.mementoFingerprintDialog(null,'');resolve({status:'error'});}
 });
}
function forgetNativeUnlock(id,salt){if(nativeNoteLock())try{window.MementoNative.forgetNoteUnlock(id,salt);}catch{}}
const nativeAccountRecovery=()=>nativeNoteLock()&&typeof window.MementoNative.noteRecoveryForSync==='function';
async function rememberLegacyRecovery(note,password){
 if(!nativeAccountRecovery()||window.MementoNative.hasNoteRecovery(note.id,note.value.lock.salt))return;
 try{
  const token=await recoveryKeyFromPassword(password,note.value.lock.salt);
  if(window.MementoNative.cacheNoteRecovery(note.id,note.value.lock.salt,token))scheduleSync();
 }catch{} // Original password remains valid if the recovery cache is unavailable.
}
async function accountRecovery(note){
 const p=state.prefs.provider,key=state.prefs[p],salt=note.value.lock.salt,epoch=cloudSessionEpoch;
 const current=()=>recoveryScopeMatches(p,key,epoch),ready=()=>current()&&connected(p)&&foreground();
 if(p==='none')return {status:'missing'};
 if(!connected(p)&&hasStoredAuth(p))try{await refreshNativeAuth(p,key);}catch{return {status:current()?'error':'cancel'};}
 if(!current()||!foreground())return {status:'cancel'};
 if(!connected(p))return {status:'missing'};
 const name=recoveryName(salt);
 async function authenticate(data){
  if(!ready())return {status:'cancel'};
  if(data?.v!==1||data.salt!==salt||!isRecoveryKey(data.key))return {status:'missing'};
  let opened;try{opened=await openWithRecoveryKey(note.value,data.key);}catch{return {status:'missing'};}
  if(!ready())return {status:'cancel'};
  if(nativeNoteLock()){
   // Account recovery never bypasses the device biometric/Hello enrollment.
   const result=await nativeUnlock('enrollNoteUnlock',note.id,salt,data.key);
   if(!current()){if(result.status==='ok')forgetNativeUnlock(note.id,salt);return {status:'cancel'};}
   if(result.status!=='ok')return {status:result.status==='cancel'?'cancel':result.status==='unavailable'?'unavailable':'auth-error'};
  }
  return {status:'ok',opened};
 }
 // Consume any one-shot foreground prefetch for this exact salt, then reuse
 // recent sync metadata. Only relist when the directory is missing or stale.
 const warm=preparedRecoveries.get(name);
 if(warm){preparedRecoveries.delete(name);clearTimeout(warm.timer);
  if(warm.epoch===epoch&&warm.provider===p&&warm.key===key){
   const outcome=await authenticate(await warm.promise);
   if(outcome.status!=='missing')return outcome;
  }
 }
 const directory=recoveryDirectory;
 const cached=directory?.epoch===epoch&&directory.provider===p&&directory.key===key&&Date.now()-directory.time<90000;
 for(let attempt=0;attempt<(cached?2:1);attempt++){
  if(!ready())return {status:'cancel'};
  const files=(cached&&attempt===0?directory.files:await cloudList(p,true)).filter(f=>f.name===name);
  let readError=null;
  for(const file of files){
   if(!ready())return {status:'cancel'};
   let data;try{data=await cloudRead(p,file);}catch(e){readError=e;continue;}
   const outcome=await authenticate(data);
   if(outcome.status!=='missing')return outcome;
  }
  if(readError&&(!cached||attempt>0))throw readError;
 }
 return {status:'missing'};
}
// Keep only a brief, one-shot RAM prefetch for newly synced locks. Never persist
// unauthenticated recovery keys, decrypted notes or passwords. Account changes
// and backgrounding discard the pending entries; ordinary native unlocks remain offline.
let recoveryDirectory=null;
const preparedRecoveries=new Map();
function recoveryScopeMatches(provider,key,epoch){
 return cloudSessionEpoch===epoch&&state.prefs.provider===provider&&state.prefs[provider]===key;
}
function clearPreparedRecoveries(){
 for(const entry of preparedRecoveries.values())clearTimeout(entry.timer);
 preparedRecoveries.clear();
}
async function localUnlockAvailable(note){
 return nativeNoteLock()&&window.MementoNative.hasNoteUnlock(note.id,note.value.lock.salt);
}
async function prepareSyncedRecovery(provider,key,epoch,files,notes){
 if(!recoveryScopeMatches(provider,key,epoch)||!foreground())return;
 recoveryDirectory={provider,key,epoch,time:Date.now(),files:files.filter(f=>!isNoteSnapshot(f))};
 for(const note of notes.slice(0,8)){
  if(!recoveryScopeMatches(provider,key,epoch)||!foreground()||preparedRecoveries.size>=4)return;
  const salt=note.value.lock.salt,name=recoveryName(salt),file=recoveryDirectory.files.find(f=>f.name===name);
  if(!file||preparedRecoveries.has(name)||await localUnlockAvailable(note))continue;
  if(!recoveryScopeMatches(provider,key,epoch)||!foreground()||preparedRecoveries.size>=4)return;
  const entry={provider,key,epoch,promise:null,timer:null};
  entry.promise=cloudRead(provider,file).then(data=>recoveryScopeMatches(provider,key,epoch)&&foreground()&&data?.v===1&&data.salt===salt&&isRecoveryKey(data.key)?data:null).catch(()=>null);
  entry.timer=setTimeout(()=>{if(preparedRecoveries.get(name)===entry)preparedRecoveries.delete(name);},30000);
  preparedRecoveries.set(name,entry);
 }
}
async function decryptAuthenticated(note,auth){
 if(auth.status!=='ok'||typeof auth.secret!=='string')return null;
 const opened=isRecoveryKey(auth.secret)?await openWithRecoveryKey(note.value,auth.secret):await openSealedNote(note.value,auth.secret);
 if(!isRecoveryKey(auth.secret))rememberLegacyRecovery(note,auth.secret);
 return opened;
}
async function openLockedNote(note){
 const salt=note.value.lock.salt,local=await localUnlockAvailable(note);
 let legacy=false;
 if(local){
  const auth=await nativeUnlock('unlockNote',note.id,salt);
  if(auth.status==='ok'){try{return await decryptAuthenticated(note,auth);}catch{toast('Could not decrypt note.');return null;}}
  if(auth.status==='cancel')return null;
  if(auth.status==='unavailable'){toast('Set up a fingerprint in Android Settings first.');return null;}
  if(auth.status==='error'){toast('Fingerprint authentication failed. Try again.');return null;}
  legacy=auth.status==='legacy';
 }
 let recovery;
 try{recovery=await accountRecovery(note);}catch{recovery={status:'error'};}
 if(recovery.status==='ok')return recovery.opened;
 if(recovery.status==='cancel')return null;
 if(recovery.status==='unavailable'){toast('Set up a fingerprint in Android Settings first.');return null;}
 // A failed biometric enrollment is not a missing cloud account.
 if(recovery.status==='auth-error'){toast('Fingerprint authentication failed. Try again.');return null;}
 if(legacy&&nativeNoteLock()&&typeof window.MementoNative.migrateLegacyNoteUnlock==='function'){
  if(!await confirmAction("Migrate old note lock?","Use the previous PIN once to migrate to fingerprint.","Continue"))return null;
  const migrated=await nativeUnlock('migrateLegacyNoteUnlock',note.id,salt);
  if(migrated.status==='ok'){try{return await decryptAuthenticated(note,migrated);}catch{toast('Could not decrypt note.');}}
  return null;
 }
 if(note.value.lock.account){toast(recovery.status==='error'?'Could not retrieve the note recovery key. Check your connection and try again.':'Connect and sync the cloud account used to back up this note.');return null;}
 // Older encrypted backups retain their original password for migration only.
 const result=await askPassword(false,async password=>({opened:await openSealedNote(note.value,password),password}));
 if(!result)return null;
 if(nativeNoteLock()&&document.visibilityState!=='hidden'){
  const token=await recoveryKeyFromPassword(result.password,salt);
  const auth=await nativeUnlock('enrollNoteUnlock',note.id,salt,token);
  if(auth.status!=='ok'){if(auth.status==='unavailable')toast('Set up a fingerprint in Android Settings first.');return null;}
  scheduleSync();
 }
 return result.opened;
}
async function openNote(n){
 if(navigating)return;navigating=true;
 try{
  const current=await refreshTarget(n);if(!current)return;
  if(resolvableHeads(state,current.id).length){openConflict(current.id);return;}
  if(folderLocked(current.value.folder)&&!(folderGrant===current.value.folder&&(folder===folderGrant||folderTrash===folderGrant))){toast('Open the locked folder first.');return;}
  if(current.value.lock){
   if(unlocked&&selected?.id===current.id&&selected.rev===current.rev){view('editor');return;}
   clearEditor();view('list');renderList();
   const result=await openLockedNote(current);
   if(!result||document.visibilityState==='hidden'||!folderAccess(current.value.folder))return;
   if(!lookup(current)){toast('Note changed. Please reopen it.');return;}
   if(await protectNoteConflicts(state,current.id,result.session)){
    await persist();scheduleSync();renderFolders();renderList();
   }
   if(!lookup(current)||document.visibilityState==='hidden'||!folderAccess(current.value.folder))return;
   // Enforce the same attachment and markup validation used for imported notes.
   const validated=validateSnapshot({schema:1,records:{[current.id]:{kind:'note',heads:[{...current,value:{...result.value,lock:undefined}}]}}}).records[current.id].heads[0].value;
   showEditor(current,{...validated,lock:current.value.lock},result.session);
  }else showEditor(current,current.value);
  scheduleSync();
 }catch(e){toast(e.message||'Could not open note.');}finally{navigating=false;}
}
async function createNote(){
 if(folder==='trash'||navigating||!folderAccess(folder))return;navigating=true;
 try{if(!await flushDraft())return;const id=uid(),v={title:'',body:'',folder:folder==='all'?'':folder,pinned:false,deleted:false,trashed:false,attachments:[]};
 const h=edit(state,'note',id,v);save();renderFolders();showEditor({id,...h,conflict:false},v);$('title').focus();}finally{navigating=false;}
}
function editSnapshot(){return {title:draft.title,body:draft.body,attachments:[...draft.attachments]};}
function updateHistoryButtons(){$('undo').disabled=!history.canUndo;$('redo').disabled=!history.canRedo;}
function rememberEdit(group=null){if(!draft||draft.trashed)return;history.capture(editSnapshot(),group);updateHistoryButtons();}
function queueEdit(){dirty=true;updateEditorSync();clearTimeout(saveTimer);saveTimer=setTimeout(commitDraft,350);}
function readDraft(event){
 if(!draft||draft.trashed)return;
 refreshTableLayout();const title=$('title').value,body=sanitize(editor.innerHTML);
 if(title===draft.title&&body===draft.body)return;
 const type=event?.inputType||'',group=/^(insertText|insertCompositionText|deleteContentBackward|deleteContentForward)$/.test(type)?(event.target===editor?'body:':'title:')+type:null;
 const bodyChanged=body!==draft.body;rememberEdit(group);draft.title=title;draft.body=body;if(bodyChanged)updateNoteStats();queueEdit();
}
function applyHistory(direction){
 if(!draft||draft.trashed)return;
 const next=history[direction](editSnapshot());if(!next)return;
 const attachmentsChanged=next.attachments.length!==draft.attachments.length||next.attachments.some((a,i)=>a.id!==draft.attachments[i]?.id||a.width!==draft.attachments[i]?.width);
 const titleChanged=next.title!==draft.title,bodyChanged=next.body!==draft.body;
 draft.title=next.title;draft.body=next.body;draft.attachments=[...next.attachments];
 if(titleChanged)$('title').value=next.title;
 if(bodyChanged){hideInlineResize();range=null;setActiveCell(null);editor.innerHTML=next.body;ensureImageTail();refreshTableLayout();refreshEmbeds();if(document.activeElement===editor)focusAt(editor,true);}
 if(bodyChanged)updateNoteStats();if(attachmentsChanged)renderAttachments();updateHistoryButtons();updateToolbarActive();queueEdit();
}
function commitDraft(){
 clearTimeout(saveTimer);
 if(!dirty||!draft||!selected)return secureTail;
 const target=selected,value=structuredClone(draft),session=unlocked;dirty=false;
 if(!value.lock){
  const h=edit(state,'note',target.id,value,target.rev);target.rev=h.rev;target.clock=h.clock;target.created=h.created;updateDate(h.updated,h.created);updateEditorSync();save();renderFolders();renderList();return Promise.resolve(true);
 }
 if(!session){dirty=true;updateEditorSync();toast('Unlock this note before editing.');return Promise.resolve(false);}
 // Each write captures its own draft and uses the latest saved revision as its parent.
 pendingSecureEdits++;updateEditorSync();
 secureTail=secureTail.then(async()=>{
  try{
   const sealed=await sealNote(value,session);
   const h=edit(state,'note',target.id,sealed,target.rev);target.rev=h.rev;target.clock=h.clock;target.created=h.created;
   await persist();scheduleSync();
   if(selected===target)updateDate(h.updated,h.created);
   renderFolders();renderList();return true;
  }catch(e){if(selected===target){dirty=true;}toast('Could not save encrypted note.');return false;}finally{pendingSecureEdits--;updateEditorSync();}
 });
 return secureTail;
}
async function flushDraft(){do{if(!await commitDraft())return false;}while(dirty);return true;}
async function patchTarget(n,patch,notice=''){
 const current=await refreshTarget(n);if(!current||!folderAccess(current.value.folder))return;
 if(patch.folder&&(!getFolder(patch.folder)||getFolder(patch.folder).value.deleted))return;
 if(patch.folder&&folderLocked(patch.folder)&&!folderAccess(patch.folder)&&!await authenticateFolder())return;
 if(patch.folder&&(!getFolder(patch.folder)||getFolder(patch.folder).value.deleted||!lookup(current)||!folderAccess(current.value.folder)))return;
 const isSelected=selected?.id===current.id&&selected.rev===current.rev;
 let v={...current.value,...patch};
 if(patch.deleted){if(current.value.lock)forgetNativeUnlock(current.id,current.value.lock.salt);v={...v,title:'',body:'',attachments:[],pinned:false};delete v.lock;}
 const h=edit(state,'note',current.id,v,current.rev);
 if(isSelected){
  if(patch.deleted||patch.trashed||patch.trashed===false||patch.folder!==undefined){clearEditor();view('list');}
  else if(draft){selected.rev=h.rev;selected.clock=h.clock;selected.created=h.created;Object.assign(draft,patch);updateDate(h.updated,h.created);updateEditorSync();}
 }
 renderFolders();renderList();await persist();scheduleSync();if(notice)toast(notice);
}
function askPassword(create,operation){
 const dialog=$('passwordDialog'),form=$('passwordForm'),password=$('notePassword'),confirmation=$('confirmPassword'),error=$('passwordError'),submit=$('passwordSubmit'),cancel=$('passwordCancel');
 $('passwordTitle').textContent=create?'Lock note':'Unlock note';
 $('passwordHint').textContent=create?'Use a password of at least 8 characters. The title stays visible. Forgotten passwords cannot be recovered. Earlier backups may contain unencrypted copies.':'Enter the recovery code or original password for this note.';
 $('confirmPasswordLabel').hidden=!create;confirmation.required=create;password.value='';confirmation.value='';password.autocomplete=create?'new-password':'current-password';confirmation.autocomplete='new-password';error.textContent='';submit.textContent=create?'Lock note':'Unlock';submit.disabled=false;cancel.disabled=false;
 let finished=false;
 return new Promise(resolve=>{
  const finish=value=>{if(finished)return;finished=true;password.value='';confirmation.value='';form.onsubmit=null;dialog.oncancel=null;dialog.onclose=null;if(dialog.open)dialog.close();resolve(value);};
  dialog.onclose=()=>finish(null);dialog.oncancel=e=>{if(submit.disabled)e.preventDefault();};cancel.onclick=()=>finish(null);
  form.onsubmit=async e=>{
   e.preventDefault();if(submit.disabled)return;
   const pass=password.value;if(create&&(pass.length<8||pass!==confirmation.value)){error.textContent=pass.length<8?'Use at least 8 characters.':'Passwords do not match.';return;}
   error.textContent='';submit.disabled=true;cancel.disabled=true;
   try{const result=await operation(pass);finish(result);}catch(err){error.textContent=err.message||'Could not process password.';submit.disabled=false;cancel.disabled=false;password.select();}
  };
  dialog.showModal();password.focus();
 });
}
async function lockTarget(n){
 if(navigating)return;navigating=true;
 try{
  const current=await refreshTarget(n);if(!current||current.value.lock||current.value.trashed)return;
  let sealed;
  if(nativeNoteLock()){
   if(!nativeAccountRecovery())throw Error('Update the Android app to use account recovery.');
   const {token,session}=await createAccountNoteKey();
   sealed=await sealNote(current.value,session);
   const auth=await nativeUnlock('enrollNoteUnlock',current.id,sealed.lock.salt,token);
   if(auth.status!=='ok'||document.visibilityState==='hidden'){
    forgetNativeUnlock(current.id,sealed.lock.salt);
    if(auth.status==='unavailable')toast('Set up a fingerprint in Android Settings first.');else if(auth.status==='error')toast('Could not set fingerprint lock.');
    return;
   }
  }else sealed=await askPassword(true,async password=>sealNote(current.value,await createNoteKey(password)));
  if(!sealed)return;
  if(!lookup(current)){forgetNativeUnlock(current.id,sealed.lock.salt);toast('Note changed. Try again.');return;}
  edit(state,'note',current.id,sealed,current.rev);
  if(selected?.id===current.id&&selected.rev===current.rev){clearEditor();view('list');}
  await persist();scheduleSync();renderFolders();renderList();toast(nativeNoteLock()?'Note locked. Sync to enable cloud recovery.':'Note locked');
 }catch(e){toast('Could not lock note: '+e.message);}finally{navigating=false;}
}
async function removePassword(n){
 if(navigating||!unlocked||!draft?.lock)return;navigating=true;
 try{
  const current=await refreshTarget(n);if(!current||selected?.id!==current.id||selected.rev!==current.rev||!unlocked)return;
  if(!await confirmAction("Remove protection?","The note contents will be saved without encryption.","Remove"))return;
  if(!foreground()||!unlocked||!draft?.lock||selected?.id!==current.id||selected?.rev!==current.rev||!lookup(current))return;
  const value=structuredClone(draft);delete value.lock;const h=edit(state,'note',current.id,value,current.rev);
  selected.rev=h.rev;selected.clock=h.clock;selected.created=h.created;draft=value;unlocked=null;await persist();forgetNativeUnlock(current.id,current.value.lock.salt);scheduleSync();updateDate(h.updated,h.created);updateEditorSync();renderList();toast('Lock removed');
 }catch(e){toast('Could not remove password: '+e.message);}finally{navigating=false;}
}
function openEntry(title,initial,callback){$('entryTitle').textContent=title;$('entryInput').value=initial;$('entryError').textContent='';entryCallback=callback;entry.showModal();$('entryInput').focus();}
function makeFolder(){openEntry('New folder','',name=>{if(allFolders().some(f=>f.value.name.toLowerCase()===name.toLowerCase()))throw Error('A folder with that name already exists.');const id=uid();edit(state,'folder',id,{name,deleted:false});save();renderFolders();chooseFolder(id);});}
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let menuClosing=null,menuTipTimer=0,menuOutsidePointer=null,menuFocusRow=null,menuEpoch=0;
function clearMenuFocus(){menuFocusRow?.classList.remove('context-focused');menuFocusRow=null;}
function menuLabel(label){
 const tip=$('menuTip');clearTimeout(menuTipTimer);tip.textContent=label;tip.hidden=false;
 menuTipTimer=setTimeout(()=>{tip.hidden=true;tip.textContent='';},1600);
}
function clearMenuTip(){clearTimeout(menuTipTimer);$('menuTip').hidden=true;$('menuTip').textContent='';}
function closeMenu(){
 if(menuClosing)return menuClosing;
 if(!menu.open)return Promise.resolve();
 clearMenuTip();menuOutsidePointer=null;
 if(reducedMotion.matches){menu.close();menu.classList.remove('menu-ready');return Promise.resolve();}
 menu.classList.add('closing');
 menuClosing=new Promise(resolve=>setTimeout(()=>{
  menu.close();menu.classList.remove('closing','menu-ready');menuClosing=null;resolve();
 },180));return menuClosing;
}
function bindIconHold(button,label,action){
 let timer=0,start=null,held=false;
 const cancel=()=>{clearTimeout(timer);timer=0;start=null;};
 const announce=()=>{held=true;cancel();menuLabel(label);};
 button.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button!==0)return;cancel();held=false;start=[e.clientX,e.clientY];timer=setTimeout(announce,450);});
 button.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>10)cancel();});
 for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture','dragend'])button.addEventListener(event,cancel);
 button.addEventListener('dragstart',()=>{cancel();held=true;});
 button.addEventListener('contextmenu',e=>{e.preventDefault();if(menu.open&&!menuClosing)announce();});
 button.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();menuLabel(label);}});
 button.onclick=e=>{if(held&&e.detail!==0){held=false;e.preventDefault();return;}held=false;action();};
}
function showMenu(title,items,icons=false,anchor=null,point=null){
 if(menuClosing||menu.open||nativeMenuActions)return;
 if(nativeListShown&&nativeListEligible()&&window.MementoNative.showNativeMenu){
  const token=++nativeMenuSerial;nativeMenuActions={token,items};syncDrawerGesture();
  window.MementoNative.showNativeMenu(JSON.stringify({token,title,icons,anchor:nativeMenuAnchor,items:items.map(([label,fn,danger,iconName])=>({label,danger:!!danger,icon:iconName||''}))}));
  return;
 }
 menu.classList.remove('menu-ready','closing');
 clearMenuTip();$('menuTitle').textContent=title;menu.classList.toggle('icon-menu',icons);
 menu.classList.toggle('editor-action-menu',!icons&&!!(anchor||point));
 const surface=$('menuSurface');clearMenuFocus();surface.style.cssText='';
 const rect=anchor?.getBoundingClientRect();const anchored=!!(point||rect&&rect.width&&rect.height);menu.classList.toggle('context-menu',anchored);
 const m=$('menuItems');m.replaceChildren();
 for(const [label,fn,danger,iconName,settingSelected] of items){
  const b=el('button',danger?'danger':'',icons?undefined:label);b.type='button';
  if(typeof settingSelected==='boolean'){b.classList.add('settings-option');b.setAttribute('aria-pressed',String(settingSelected));}
  const action=()=>{if(menuClosing||!menu.open)return;const epoch=menuEpoch;closeMenu().then(()=>{if(epoch===menuEpoch)return fn();}).catch(e=>toast(e.message||'Action failed.'));};
  if(icons){b.innerHTML=icon(iconName);b.setAttribute('aria-label',label);bindIconHold(b,label,action);}else{if(iconName){b.classList.add('labeled-menu-action');b.insertAdjacentHTML('afterbegin',icon(iconName));}b.onclick=action;}
  m.append(b);
 }
 if(anchored){surface.style.visibility='hidden';if(anchor?.classList.contains('note-row')||anchor?.classList.contains('folder-row')){menuFocusRow=anchor;anchor.classList.add('context-focused');}}
 menu.showModal();
 if(anchored){
  menuPlacement={rect,point};
  positionMenu();
  surface.style.visibility='';
 }
 menu.classList.add('menu-ready');
}
let menuPlacement=null;
function positionMenu(){
 if(!menuPlacement)return;
 const {rect,point}=menuPlacement,surface=$('menuSurface'),z=surface.currentCSSZoom||1,width=window.innerWidth,height=window.innerHeight,w=surface.offsetWidth*z,h=surface.offsetHeight*z,pad=12*z,gap=(point?2:8)*z;
 const ax=point?.x??(rect.left+rect.width/2),ay=point?.y??rect.bottom;
 const below=ay+gap+h+pad<=height;
 const top=below?ay+gap:(point?.y??rect.top)-gap-h;
 const left=point?point.x:rect.right-w;
 const clamp=(v,max)=>Math.max(pad,Math.min(v,Math.max(pad,max-pad)));
 const x=clamp(left,width-w),y=clamp(top,height-h);
 surface.style.left=x/z+'px';surface.style.top=y/z+'px';
 // The pivot is the nearest point on the surface to the trigger, even after clamping.
 surface.style.transformOrigin=Math.max(0,Math.min(w,ax-x))/z+'px '+(below?0:h/z)+'px';
 surface.style.setProperty('--menu-offset-y',below?'-8px':'8px');
 surface.classList.toggle('tip-above',y+h+48>height);
}
function outsideMenu(e){
 if(menu.classList.contains('context-menu'))return !e.target.closest('#menuSurface');
 const r=menu.getBoundingClientRect();return e.target===menu&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom);
}
// Close on the backdrop's completed tap, not on pointer-down (avoids click-through).
menu.addEventListener('pointerdown',e=>{menuOutsidePointer=outsideMenu(e)?e.pointerId:null;});
menu.addEventListener('pointercancel',()=>{menuOutsidePointer=null;});
menu.addEventListener('click',e=>{
 if(menuOutsidePointer!==null&&outsideMenu(e)){e.preventDefault();e.stopPropagation();closeMenu();}
 menuOutsidePointer=null;
});
menu.addEventListener('cancel',e=>{e.preventDefault();closeMenu();});
menu.addEventListener('close',()=>{clearMenuTip();menuOutsidePointer=null;if(!menu.open){clearMenuFocus();menuPlacement=null;}});
window.addEventListener('resize',()=>{if(menu.open&&menu.classList.contains('context-menu')&&!menuClosing)positionMenu();});
function showNoteMenu(n=findHead(),anchor=null,point=null){
 if(!n||navigating||!folderAccess(n.value.folder))return;if(resolvableHeads(state,n.id).length){void openConflict(n.id);return;}const v=n.value;
 const fromEditor=anchor===$('editorMenu'),icons=false,extraActions=fromEditor;
 const isUnlocked=!!(unlocked&&selected?.id===n.id&&selected?.rev===n.rev);
 if(v.trashed){showMenu('Note options',[['Restore note',()=>patchTarget(n,{trashed:false},'Note restored'),false,'restore'],['Delete permanently',()=>confirmPermanent([n]),true,'trash']],icons,anchor,point);return;}
 const items=[
  [v.pinned?'Unpin note':'Pin note',()=>patchTarget(n,{pinned:!v.pinned}),false,v.pinned?'pin-off':'pin'],
  ['Move note',()=>showMenu('Move note',[['All Notes',()=>patchTarget(n,{folder:''},'Note moved')],...allFolders().map(f=>[f.value.name+(folderLocked(f.id)?' (locked)':''),()=>patchTarget(n,{folder:f.id},'Note moved')])],false,anchor,point),false,'move'],
  [v.lock?(isUnlocked?'Lock now':'Unlock note'):'Lock note',()=>v.lock?(isUnlocked?leaveEditor('list','Note locked'):openNote(n)):lockTarget(n),false,v.lock&&!isUnlocked?'unlock':'lock'],
 ];
 if(isUnlocked)items.push(['Remove lock',()=>removePassword(n),false,'unlock']);
 if(extraActions&&!v.lock)items.push(['Duplicate note',async()=>{const current=await refreshTarget(n);if(!current)return;const id=uid(),copy={...structuredClone(current.value),title:noteTitle(current.value)+' (copy)'};const h=edit(state,'note',id,copy);save();renderFolders();renderList();if(!copy.lock)openNote({id,...h,conflict:false});else toast('Locked copy created');},false,'copy']);
 // Never export decrypted protected contents through the ordinary Markdown action.
 if(extraActions&&!v.lock)items.push(['Save (.md)',async()=>{const current=await refreshTarget(n);if(!current||current.value.lock)return;const {blob,name}=createNoteMarkdownExport(current.value,noteTitle(current.value));await downloadBlob(blob,name);},false,'download']);
 items.push(['Delete note',()=>patchTarget(n,{trashed:true},'Moved to Trash'),true,'trash']);
 showMenu('Note options',items,icons,anchor,point);
}
function showListMenu(){
 const f=getFolder(folder),items=[
  ['Sort by last edited',()=>{sort='updated';renderList();},false,'clock'],
  ['Sort by title',()=>{sort='title';renderList();},false,'arrow-down-a-z']
 ];
 if(f){
  const locked=folderLocked(f.id);
  if(nativeAvailable()&&window.MementoNative.authenticateFolder)items.push([locked?'Remove folder lock':'Lock folder',()=>toggleFolderLock(f.id),false,locked?'unlock':'lock']);
  if(locked&&folderGrant===f.id)items.push(['Trash in folder',()=>chooseFolder('trash',f.id),false,'restore']);
  items.push(
   ['Rename folder',()=>renameFolder(f.id),false,'pencil'],
   ['Delete folder',()=>deleteFolder(f.id),true,'trash']
  );
 }
 showMenu('Folder options',items,false,$('listMenu'));
}
let range=null, activeCell=null;
function cellFrom(node){const cell=(node?.nodeType===1?node:node?.parentElement)?.closest('td,th');return cell&&editor.contains(cell)?cell:null;}
const cellAlignmentButtons=[['cellAlignLeft','left'],['cellAlignCenter','center'],['cellAlignRight','right']];
function syncCellAlignment(){
 const alignment=activeCell?(activeCell.style.textAlign||(activeCell.tagName==='TH'?'center':'left')):'';
 for(const [id,value] of cellAlignmentButtons){const b=$(id),on=alignment===value;if(b.getAttribute('aria-pressed')!==String(on)){b.classList.toggle('format-active',on);b.setAttribute('aria-pressed',String(on));}}
}
function setActiveCell(cell){
 const next=draft&&!draft.trashed&&cell&&editor.contains(cell)?cell:null;
 if(activeCell!==next){activeCell?.classList.remove('table-active');activeCell=next;activeCell?.classList.add('table-active');syncCellAlignment();}
 const tools=$('tableTools'),hidden=!next;
 if(tools.hidden!==hidden)tools.hidden=hidden;
}
function currentCell(){return draft&&!draft.trashed&&activeCell&&editor.contains(activeCell)?activeCell:null;}
function alignTableCell(alignment,cell=currentCell()){
 if(!draft||draft.trashed||!cell||!editor.contains(cell)||!['left','center','right'].includes(alignment))return false;
 if(cell.style.textAlign!==alignment){cell.style.textAlign=alignment;readDraft();commitDraft();}
 setActiveCell(cell);syncCellAlignment();return true;
}
for(const [id,alignment] of cellAlignmentButtons){const b=$(id);wireTool(b,b.getAttribute('aria-label'),()=>alignTableCell(alignment));}
editor.addEventListener('keydown',e=>{
 if(e.defaultPrevented||e.isComposing||e.altKey||e.shiftKey||!(e.ctrlKey||e.metaKey))return;
 const alignment={l:'left',e:'center',r:'right'}[e.key.toLowerCase()],cell=cellFrom(getSelection()?.anchorNode);
 if(alignment&&cell&&alignTableCell(alignment,cell))e.preventDefault();
});
function focusAt(node,end=false){editor.focus();const r=document.createRange();r.selectNodeContents(node);r.collapse(!end);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);range=r.cloneRange();setActiveCell(cellFrom(node));}
function captureEditorSelection(){
 const sel=getSelection();
 if(sel?.rangeCount&&editor.contains(sel.anchorNode)&&editor.contains(sel.focusNode)){
  range=sel.getRangeAt(0).cloneRange();const cell=cellFrom(sel.anchorNode);clearTimeout(cellClearTimer);cellClearTimer=0;
  if(androidHost&&!cell&&activeCell){cellClearTimer=setTimeout(()=>{cellClearTimer=0;const current=getSelection();if(editor.contains(current?.anchorNode)&&!cellFrom(current.anchorNode))setActiveCell(null);},160);}else setActiveCell(cell);return true;
 }
 return false;
}
// WebView emits intermediate selectionchange events during a tap (sometimes
// briefly outside the clicked cell). Coalesce them and let the completed
// pointer gesture own the cell context, so the toolbar never hides/reappears.
let editorPointer=null,editorSelectionFrame=0,cellClearTimer=0;
function queueEditorSelection(){
 if(editorPointer!==null||editorSelectionFrame)return;
 editorSelectionFrame=requestAnimationFrame(()=>{
  editorSelectionFrame=0;
  if(editorPointer!==null)return;
  captureEditorSelection();updateToolbarActive();
 });
}
editor.addEventListener('pointerdown',e=>{editor.onfocus=null;markdownUndo=null;if(e.isPrimary&&e.button===0){editorPointer=e.pointerId;if(androidHost&&cellFrom(e.target))setActiveCell(cellFrom(e.target));if(editorSelectionFrame){cancelAnimationFrame(editorSelectionFrame);editorSelectionFrame=0;}}});
function endEditorPointer(e){if(editorPointer===e.pointerId){editorPointer=null;queueEditorSelection();}}
document.addEventListener('pointerup',endEditorPointer);
document.addEventListener('pointercancel',endEditorPointer);
document.addEventListener('selectionchange',queueEditorSelection);
editor.addEventListener('click',e=>{editorPointer=null;clearTimeout(cellClearTimer);cellClearTimer=0;setActiveCell(cellFrom(e.target));queueEditorSelection();});
$('title').addEventListener('focus',()=>{editorPointer=null;if(editorSelectionFrame){cancelAnimationFrame(editorSelectionFrame);editorSelectionFrame=0;}range=null;setActiveCell(null);updateToolbarActive();});
async function changeTable(action,cell=currentCell()){
 if(!cell||!editor.contains(cell)||!draft||draft.trashed)return;
 const table=cell.closest('table'),row=cell.closest('tr'),ri=row.rowIndex,ci=cell.cellIndex,rows=[...table.rows],width=Math.max(...rows.map(r=>r.cells.length));
 let next=cell;
 const emptyCell=c=>{c.append(document.createElement('br'));return c;};
 if(action==='rowAbove'||action==='rowBelow'){
  const r=table.insertRow(ri+(action==='rowBelow'?1:0));for(let i=0;i<width;i++)emptyCell(r.insertCell());next=r.cells[Math.min(ci,width-1)];
 }else if(action==='columnLeft'||action==='columnRight'){
  const i=ci+(action==='columnRight'?1:0);for(const r of rows){while(r.cells.length<i)emptyCell(r.insertCell());const c=emptyCell(r.insertCell(i));if(r===row)next=c;}
 }else if(action==='deleteRow'){
  if(rows.length===1)return changeTable('deleteTable',cell);
  if(!await confirmAction("Delete row?","This row and its contents will be removed.","Delete"))return;if(!editor.contains(cell)||!draft||draft.trashed)return;
  table.deleteRow(ri);const r=table.rows[Math.min(ri,table.rows.length-1)];next=r.cells[Math.min(ci,r.cells.length-1)]||emptyCell(r.insertCell());
 }else if(action==='deleteColumn'){
  if(width===1)return changeTable('deleteTable',cell);
  if(!await confirmAction("Delete column?","This column and its contents will be removed.","Delete"))return;if(!editor.contains(cell)||!draft||draft.trashed)return;
  for(const r of rows){if(r.cells.length>ci)r.deleteCell(ci);if(!r.cells.length)emptyCell(r.insertCell());}next=row.cells[Math.min(ci,row.cells.length-1)];
 }else if(action==='deleteTable'){
  if(!await confirmAction("Delete table?","This entire table and its contents will be removed.","Delete"))return;if(!editor.contains(cell)||!draft||draft.trashed)return;
  const after=el('div');after.append(el('br'));const frame=table.parentElement;if(frame?.hasAttribute('data-note-table-scroll')&&frame.childNodes.length===1)frame.replaceWith(after);else table.replaceWith(after);next=after;
 }else return;
 focusAt(next);readDraft();commitDraft();
}
function tableMenu(cell=currentCell()){
 if(!cell)return;
 showMenu('Table options',[
  ['Delete row',()=>changeTable('deleteRow',cell),true],['Delete column',()=>changeTable('deleteColumn',cell),true],
  ['Delete table',()=>changeTable('deleteTable',cell),true]
 ],false,$('tableMore'));
}
const tableInsertButtons=[['rowAddAbove','rowAbove'],['rowAdd','rowBelow'],['columnAddLeft','columnLeft'],['columnAdd','columnRight']];
for(const [id,action] of tableInsertButtons){const b=$(id);wireTool(b,b.getAttribute('aria-label'),()=>changeTable(action));}
wireTool($('tableMore'),'More table actions',()=>tableMenu());

function fmt(command,arg){if(!restoreEditorSelection())return;document.execCommand(command,false,arg);if(command==='insertHTML')ensureImageTail();if(command==='insertHTML'||command==='insertText')normalizeLinkDOM(editor);readDraft();captureEditorSelection();updateToolbarActive();}
editor.addEventListener('paste',e=>{
 e.preventDefault();const html=e.clipboardData.getData('text/html'),text=e.clipboardData.getData('text/plain');
 const special=/(?:^|\n)\s*>\s*\[![a-z][a-z0-9-]*\]/i.test(text)||(!html&&/==(?!=)[^\n]+?==/.test(text));
 if(special){
  if(!restoreEditorSelection())return;
  const current=draft,saved=getSelection().getRangeAt(0).cloneRange();
  import('./marked.esm.js').then(({Marked})=>{
   if(draft!==current||!editor.contains(saved.commonAncestorContainer))return;
   const parser=installMarkdownFormatting(new Marked({gfm:true,breaks:true}));parser.use({renderer:{html(token){return escapeText(token.raw||token.text);}}});
   range=saved;fmt('insertHTML',sanitize(parser.parse(text)));
  }).catch(()=>{if(draft===current){range=saved;fmt('insertText',text);}});
 }else if(html){
  const tmp=document.createElement('template');tmp.innerHTML=sanitize(html);normalizeMarkdownDOM(tmp.content);fmt('insertHTML',sanitize(tmp.innerHTML));
 }else fmt('insertText',text);
});
editor.addEventListener('click',e=>{const title=e.target.closest?.('summary[data-callout-title]');if(title&&editor.contains(title)&&title.parentElement.matches('details[data-callout]')){e.preventDefault();title.parentElement.open=!title.parentElement.open;}});
editor.addEventListener('drop',e=>e.preventDefault());
function checklistEnter(){if(state?.prefs?.continueLists===false)return false;if(!draft||draft.trashed||!continueChecklist(editor,getSelection()))return false;const sel=getSelection();if(sel?.rangeCount)range=sel.getRangeAt(0).cloneRange();readDraft();return true;}
function stopListContinuation(){
 if(state?.prefs?.continueLists!==false||!draft||draft.trashed)return false;
 const sel=getSelection();if(!sel?.isCollapsed||!editor.contains(sel.anchorNode))return false;
 const node=sel.anchorNode.nodeType===Node.TEXT_NODE?sel.anchorNode.parentElement:sel.anchorNode;
 const li=node.closest('li'),list=li?.parentElement;if(!li||!list||!['UL','OL'].includes(list.tagName))return false;
 // Only intercept the end of a list item; mid-item Enter uses native editing to retain content.
 const tail=document.createRange();tail.selectNodeContents(li);try{tail.setStart(sel.anchorNode,sel.anchorOffset);}catch{return false;}
 if(tail.toString().trim()||tail.cloneContents().querySelector('img,input,table'))return false;
 const p=el('div');p.append(el('br'));const following=list.cloneNode(false);
 while(li.nextSibling)following.append(li.nextSibling);
 list.after(p);if(following.childNodes.length)p.after(following);focusAt(p);readDraft();return true;
}
let softEnter=false,markdownUndo=null,pendingMarkdownEnter=null;
const markdownBlocks='div,p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,ul,ol,table,hr,[data-note-table-scroll]';
const markdownAtomic='input,img,video,audio,iframe,object,embed,svg,button,a,code,pre,[contenteditable="false"]';
const markdownText=text=>text.replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ');
function markdownContext(){
 const sel=getSelection();if(!sel?.rangeCount||!sel.isCollapsed||!editor.contains(sel.anchorNode))return null;
 const node=sel.anchorNode,element=node.nodeType===1?node:node.parentElement;
 if(element.closest('pre,code,table,a,li,[contenteditable="false"]'))return null;
 const block=element.closest(markdownBlocks)||editor;
 if(!editor.contains(block))return null;
 const caret=sel.getRangeAt(0),begin=[block,0],end=[block,block.childNodes.length];
 let start=begin,finish=end,beforeEnd=begin,afterStart=end;
 // A visual wrap is not a new Markdown line. Only explicit line breaks
 // and existing block boundaries split the logical line around the caret.
 function visit(parent){
  for(let i=0;i<parent.childNodes.length;i++){
   const child=parent.childNodes[i];if(child.nodeType!==1)continue;
   const br=child.tagName==='BR';
   if(br||child.matches(markdownBlocks)){
    const left=[parent,i],right=[parent,i+1];
    if(caret.comparePoint(...right)<=0){start=right;beforeEnd=br?left:right;}
    else if(caret.comparePoint(...left)>=0){finish=left;afterStart=br?right:left;return true;}
    else return true;
   }else if(visit(child))return true;
  }return false;
 }
 visit(block);
 const between=(from,to)=>{const r=document.createRange();r.setStart(...from);r.setEnd(...to);return r;};
 const left=between(start,[node,sel.anchorOffset]),right=between([node,sel.anchorOffset],finish);
 // Rich inline wrappers and zero-width caret placeholders are harmless;
 // real widgets, links and existing checklist controls must never be lost.
 if(left.cloneContents().querySelector(markdownAtomic)||right.cloneContents().querySelector(markdownAtomic))return null;
 return {node,offset:sel.anchorOffset,block,prefix:markdownText(left.toString()),suffix:markdownText(right.toString()),
  before:()=>between(begin,beforeEnd).cloneContents(),after:()=>between(afterStart,end).cloneContents()};
}
function typedHighlight(){
 if(state?.prefs?.markdownShortcuts===false)return false;
 if(!draft||draft.trashed)return false;
 const sel=getSelection(),node=sel?.anchorNode;if(!sel?.isCollapsed||node?.nodeType!==3||!editor.contains(node)||node.parentElement.closest('pre,code,mark,a,[data-callout-title],[contenteditable=false]'))return false;
 const r=typedHighlightRange(editor,node,sel.anchorOffset);if(!r)return false;
 return markdownSave({node,offset:sel.anchorOffset},()=>{
  const mark=wrapHighlightRange(r);
  // A real caret boundary outside the mark; sanitize removes only the placeholder.
  const tail=el('span');tail.dataset.markdownTail='';tail.textContent='\u200b';mark.after(tail);markdownCaret(tail.firstChild,1);
 });
}
function typedCallout(ctx){
 if(!ctx||ctx.suffix!==''||ctx.block.closest?.('[data-callout-title]'))return null;
 const quote=ctx.block.closest?.('blockquote:not([data-callout])');
 if(!quote&&!/^\s*>\s*/.test(ctx.prefix))return null;
 if(quote&&quote.textContent.trim()!==ctx.prefix.trim()&&quote.firstElementChild!==ctx.block)return null;
 const header=readCalloutHeader(ctx.prefix.replace(/^\s*>\s*/,''));return header?{header,quote}:null;
}
function exitCallout(){
 const sel=getSelection(),node=sel?.anchorNode,element=node?.nodeType===1?node:node?.parentElement;
 const body=element?.closest('[data-callout-body]');if(!body||!sel.isCollapsed)return false;
 const block=element.closest('div,p');if(!block||block===body||block.parentElement!==body||block!==body.lastElementChild||block.textContent.trim()||block.querySelector('img,input,table'))return false;
 const callout=body.parentElement,after=el('div');after.append(el('br'));
 return markdownSave({node,offset:sel.anchorOffset},()=>{block.remove();callout.after(after);markdownCaret(after,0);});
}
function markdownKind(ctx,mode){
 if(!ctx||ctx.suffix!=='')return null;
 if(mode==='enter')return ctx.prefix==='---'?'hr':typedCallout(ctx)?'callout':null;
 return ctx.prefix==='- '?'ul':ctx.prefix==='1. '?'ol':null;
}
function markdownPath(node){const path=[];while(node&&node!==editor){path.unshift([...node.parentNode.childNodes].indexOf(node));node=node.parentNode;}return path;}
function markdownCaret(node,offset){const r=document.createRange();r.setStart(node,offset);r.collapse(true);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);range=r.cloneRange();}
function markdownSave(ctx,change){
 // Capture the actual literal text as a distinct undo state, even during fast typing.
 readDraft();history.boundary();
 const before={path:markdownPath(ctx.node),offset:ctx.offset};
 change();readDraft();history.boundary();
 markdownUndo={...before,body:draft.body};
 updateToolbarActive();return true;
}
function markdownTransform(mode){
 if(state?.prefs?.markdownShortcuts===false)return false;
 if(!draft||draft.trashed)return false;
 if(mode==='enter'&&exitCallout())return true;
 const ctx=markdownContext(),kind=markdownKind(ctx,mode);if(!kind)return false;
 if(kind==='callout')return markdownSave(ctx,()=>{
  const {header,quote}=typedCallout(ctx),tmp=document.createElement('template');tmp.innerHTML=calloutHTML(header);
  const callout=tmp.content.firstElementChild,body=callout.querySelector('[data-callout-body]'),target=body.firstElementChild;
  if(callout.tagName==='DETAILS')callout.open=true;
  if(quote){const after=ctx.after();if(after.childNodes.length)body.append(after);const following=ctx.block!==quote&&ctx.block.parentElement===quote?[...quote.childNodes].slice([...quote.childNodes].indexOf(ctx.block)+1):[];if(following.length)body.append(...following);quote.replaceWith(callout);}
  else if(ctx.block===editor){const before=ctx.before(),after=ctx.after();editor.replaceChildren(before,callout,after);}
  else{const before=ctx.before(),after=ctx.after(),parts=[];for(const frag of [before])if(frag.childNodes.length){const wrapper=ctx.block.cloneNode(false);wrapper.append(frag);parts.push(wrapper);}parts.push(callout);if(after.childNodes.length){const wrapper=ctx.block.cloneNode(false);wrapper.append(after);parts.push(wrapper);}ctx.block.replaceWith(...parts);}
  markdownCaret(target,0);
 });
 return markdownSave(ctx,()=>{
  const {block}=ctx,before=ctx.before(),after=ctx.after(),parts=[];
  const preserve=fragment=>{
   if(!fragment.textContent&&!fragment.querySelector('br,'+markdownBlocks+','+markdownAtomic))return;
   if(block===editor)parts.push(fragment);
   else{const wrapper=block.cloneNode(false);wrapper.append(fragment);parts.push(wrapper);}
  };
  preserve(before);
  const container=el(kind),target=el(kind==='hr'?'div':'li');target.append(el('br'));
  parts.push(container);
  if(kind==='hr')parts.push(target);else container.append(target);
  preserve(after);
  if(block===editor)editor.replaceChildren(...parts);else block.replaceWith(...parts);
  markdownCaret(target,0);
 });
}
function undoMarkdownShortcut(){
 if(!markdownUndo||draft?.body!==markdownUndo.body)return false;
 const saved=markdownUndo;markdownUndo=null;applyHistory('undo');
 let node=editor;for(const i of saved.path){node=node.childNodes[i];if(!node)break;}
 if(node)try{markdownCaret(node,saved.offset);}catch{}
 return true;
}
editor.addEventListener('keydown',e=>{
 if(e.isComposing||e.defaultPrevented)return;
 if(draft&&!draft.trashed&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){
  const command={b:'bold',i:'italic',u:'underline'}[e.key.toLowerCase()];
  if(command){e.preventDefault();markdownUndo=null;fmt(command);return;}
 }
 if(e.key==='Backspace'&&undoMarkdownShortcut()){e.preventDefault();return;}
 if(e.key==='Enter'){softEnter=e.shiftKey;markdownUndo=null;if(!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&(markdownTransform('enter')||checklistEnter()||stopListContinuation()))e.preventDefault();}
 else if(e.key!=='Shift'&&e.key!=='Backspace')markdownUndo=null;
});
editor.addEventListener('keyup',e=>{if(e.key==='Enter'||e.key==='Shift')softEnter=false;});
editor.addEventListener('blur',()=>{softEnter=false;markdownUndo=null;pendingMarkdownEnter=null;});
const markdownEnterTypes=['insertParagraph','insertLineBreak'];
editor.addEventListener('beforeinput',e=>{
 pendingMarkdownEnter=null;if(e.isComposing)return;
 if(e.inputType?.startsWith('insert')&&e.inputType!=='insertFromPaste'){
  const sel=getSelection(),node=sel?.anchorNode;
  if(sel?.isCollapsed&&node?.nodeType===1&&editor.contains(node)){
   const before=node.childNodes[sel.anchorOffset-1];
   if(before?.nodeType===1&&before.matches('img')&&before===Array.from(editor.querySelectorAll('img')).at(-1)){
    const tail=ensureImageTail();if(tail){editor.onfocus=null;focusAt(tail);}
   }
  }
 }
 if(e.cancelable&&e.inputType==='deleteContentBackward'&&undoMarkdownShortcut()){e.preventDefault();return;}
 markdownUndo=null;
 if(softEnter||!markdownEnterTypes.includes(e.inputType))return;
 if(e.cancelable){if(markdownTransform('enter')||checklistEnter()||stopListContinuation())e.preventDefault();}
 else if(draft&&!draft.trashed){
  const ctx=markdownContext();
  // Some IMEs cannot cancel Enter. Remember the exact pre-Enter markup,
  // then apply the same divider transformation on its matching input event.
  if(state?.prefs?.markdownShortcuts!==false&&markdownKind(ctx,'enter'))pendingMarkdownEnter={draft,html:editor.innerHTML,path:markdownPath(ctx.node),offset:ctx.offset};
 }
});
editor.addEventListener('compositionend',()=>{if(!typedHighlight()&&!markdownTransform('text'))readDraft();});
editor.addEventListener('input',e=>{
 const pending=pendingMarkdownEnter;pendingMarkdownEnter=null;
 if(pending&&pending.draft===draft&&markdownEnterTypes.includes(e.inputType)){
  editor.innerHTML=pending.html;let node=editor;for(const i of pending.path)node=node.childNodes[i];
  markdownCaret(node,pending.offset);if(markdownTransform('enter'))return;
 }
 if(!e.isComposing&&['insertText','insertCompositionText','insertReplacementText'].includes(e.inputType)&&(!e.data||e.data.endsWith('='))&&typedHighlight())return;
 if(!e.isComposing&&['insertText','insertCompositionText','insertReplacementText'].includes(e.inputType)&&(!e.data||/[ \u00a0]$/.test(e.data))&&markdownTransform('text'))return;
 if(!e.isComposing&&(markdownEnterTypes.includes(e.inputType)||/[\s\u00a0]$/.test(e.data||''))){
  const n=getSelection()?.anchorNode,block=(n?.nodeType===1?n:n?.parentElement)?.closest('div,p,li,h1,h2,h3,td,th');
  const root=block&&block!==editor&&editor.contains(block)?block:n;
  if(root&&editor.contains(root))normalizeLinkDOM(root);
  if(markdownEnterTypes.includes(e.inputType)&&block?.previousSibling&&editor.contains(block.previousSibling))normalizeLinkDOM(block.previousSibling);
 }
 markdownUndo=null;readDraft(e);
});editor.addEventListener('input',updateToolbarActive);$('title').addEventListener('input',readDraft);editor.addEventListener('change',e=>{if(e.target.type==='checkbox'){e.target.toggleAttribute('checked',e.target.checked);readDraft();commitDraft();}});
function showFormatting(){showMenu('Text formatting',[['Body',()=>fmt('formatBlock','div')],['Heading',()=>fmt('formatBlock','h2')],['Subheading',()=>fmt('formatBlock','h3')],['Bold',()=>fmt('bold')],['Italic',()=>fmt('italic')],['Underline',()=>fmt('underline')],['Strikethrough',()=>fmt('strikeThrough')],['Bulleted list',()=>fmt('insertUnorderedList')],['Numbered list',()=>fmt('insertOrderedList')]]);}
function insertChecklist(){
 const old=new Set(editor.querySelectorAll('input[type=checkbox]'));
 fmt('insertHTML','<div><input type="checkbox" contenteditable="false">&nbsp;</div><div><br></div>');
 const checkbox=[...editor.querySelectorAll('input[type=checkbox]')].find(c=>!old.has(c));
 if(checkbox){editor.focus();const r=document.createRange(),next=checkbox.nextSibling;if(next?.nodeType===3&&next.textContent.startsWith('\u00a0'))r.setStart(next,1);else r.setStartAfter(checkbox);r.collapse(true);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);range=r.cloneRange();}
};
function insertTable(){
 const cell=currentCell();if(cell){tableMenu(cell);return;}
 const old=new Set(editor.querySelectorAll('table'));
 fmt('insertHTML','<table><tbody><tr><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td></tr></tbody></table><div><br></div>');
 const table=[...editor.querySelectorAll('table')].find(t=>!old.has(t));if(table?.rows[0]?.cells[0])focusAt(table.rows[0].cells[0]);
};
/* Compact keyboard-only mobile toolbar; configuration is local to this device. */
const TOOL_KEY='notepad.editing-tools.v1';
const TOOL_DEFS=[
 ['bold','Bold','bold'],['italic','Italic','italic'],['underline','Underline','underline'],['strike','Strikethrough','strike'],
 ['heading','Heading','heading'],['highlight','Highlight','highlight'],['bullets','Bulleted list','bullets'],['numbered','Numbered list','numbered'],
 ['check','Checklist','check'],['quote','Blockquote','quote'],['callout','Callout','callout'],['code','Code block','code'],['internal','Internal link','internal'],['link','External link','link'],
 ['table','Table','table'],['tag','Tag','tag'],['embed','Embed note','embed'],['image','Insert image','image'],['attach','Attach file','attachment'],
 ['indent','Indent','indent'],['outdent','Outdent','outdent'],['divider','Horizontal divider','divider']
];
const toolDefs=new Map(TOOL_DEFS.map(t=>[t[0],t]));
const defaultTools=TOOL_DEFS.map(t=>t[0]);
let toolbarOrder=defaultTools.slice();
try{const saved=JSON.parse(localStorage.getItem(TOOL_KEY));if(Array.isArray(saved)){toolbarOrder=[...new Set(saved.filter(id=>toolDefs.has(id)))];if(!localStorage.getItem('notepad.callout-tool-added')&&!toolbarOrder.includes('callout')){const at=toolbarOrder.indexOf('quote');toolbarOrder.splice(at<0?toolbarOrder.length:at+1,0,'callout');localStorage.setItem(TOOL_KEY,JSON.stringify(toolbarOrder));}localStorage.setItem('notepad.callout-tool-added','1');}}catch{}
const mobileKeyboard=(nativeAvailable()&&!!nativeConfig().packageName)||matchMedia('(pointer:coarse) and (max-width:850px)').matches;
const reliableIme=!!nativeConfig().imeInsets;
let viewportBaseline=0,toolbarTipTimer=0,activeToolFrame=0,toolPressRange=null;
// Native IME visibility follows actual inset animation progress, not target
// insets. Both toolbars use this single state immediately, without timers.
const measuredViewport=()=>Math.min(window.innerHeight,window.visualViewport?.height||window.innerHeight);
let viewportWidth=window.innerWidth,photoViewportHeight=window.innerHeight,viewportFrame=0;
function setPhotoHeightLimit(){if(androidHost)document.body.style.setProperty('--photo-height-limit',Math.round(photoViewportHeight*.66)+'px');}
function updateToolbarVisibility(){
 const modal=!!document.querySelector('dialog[open]');
 const on=!!(draft&&!draft.trashed&&$('main').dataset.view==='editor'&&(!mobileKeyboard||keyboardShown));
 $('tools').classList.toggle('keyboard-visible',on);
 $('tools').classList.toggle('keyboard-only',mobileKeyboard);$('tools').inert=modal||mobileKeyboard&&!on;
 $('editing').classList.toggle('keyboard-open',mobileKeyboard&&keyboardShown);
 $('editing').classList.toggle('toolbar-ready',on);
 if(mobileKeyboard&&keyboardShown&&dateDistance)resetDatePull();
 if(!on||modal)$('toolbarTip').hidden=true;
 syncDrawerGesture();
}
function keyboardViewport(){
 const h=measuredViewport(),widthChanged=Math.abs(window.innerWidth-viewportWidth)>40;
 if(widthChanged){viewportWidth=window.innerWidth;viewportBaseline=h;photoViewportHeight=h;}
 viewportBaseline=Math.max(viewportBaseline,h);
 const before=keyboardShown;
 if(!reliableIme)keyboardShown=viewportBaseline-h>(keyboardShown?12:48);
 // Keep photo size fixed during IME animation; update the baseline only
 // when the full viewport is restored or the device rotates.
 if(!keyboardShown&&h>=photoViewportHeight){photoViewportHeight=h;setPhotoHeightLimit();}
 else if(widthChanged)setPhotoHeightLimit();
 if(before!==keyboardShown||widthChanged||!reliableIme)updateToolbarVisibility();
}
window.mementoKeyboardChanged=visible=>{const next=!!visible;if(next!==keyboardShown){keyboardShown=next;updateToolbarVisibility();}};
function queueKeyboardViewport(){if(!viewportFrame)viewportFrame=requestAnimationFrame(()=>{viewportFrame=0;keyboardViewport();});}
window.addEventListener('resize',queueKeyboardViewport);
window.visualViewport?.addEventListener('resize',queueKeyboardViewport);
const toolDialogsObserver=new MutationObserver(updateToolbarVisibility);
for(const dialog of document.querySelectorAll('dialog'))toolDialogsObserver.observe(dialog,{attributes:true,attributeFilter:['open']});
function tooltip(label,anchor=$('tools')){
 const tip=$('toolbarTip');tip.textContent=label;tip.hidden=false;
 const r=anchor.getBoundingClientRect();tip.style.bottom='auto';tip.style.top=Math.max(4,r.top-tip.offsetHeight-7)+'px';tip.style.left=Math.max(tip.offsetWidth/2+4,Math.min(window.innerWidth-tip.offsetWidth/2-4,r.left+r.width/2))+'px';
 clearTimeout(toolbarTipTimer);toolbarTipTimer=setTimeout(()=>tip.hidden=true,1200);
}
function wireTool(button,label,action){
 let timer=0,start=null,held=false,pressedRange=null,hoverTimer=0;
 const cancel=()=>{clearTimeout(timer);timer=0;start=null;};
 const tooltipAnchor=()=>button;
 const desktopHover=()=>document.body.dataset.desktop==='true';
 const clearHover=()=>{clearTimeout(hoverTimer);$('toolbarTip').hidden=true;};
 button.addEventListener('pointerenter',e=>{if(desktopHover()&&e.pointerType==='mouse'){clearHover();hoverTimer=setTimeout(()=>{if(button.matches(':hover')&&!document.querySelector('dialog[open]'))tooltip(label,button);},450);}});
 button.addEventListener('pointerleave',clearHover);button.addEventListener('focusout',clearHover);
 button.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;cancel();held=false;start=[e.clientX,e.clientY];
  pressedRange=captureEditorSelection()?range.cloneRange():null;
  // Retain the editor's selection and IME while allowing horizontal touch panning.
  e.preventDefault();clearHover();if(!desktopHover())timer=setTimeout(()=>{held=true;cancel();tooltip(label,tooltipAnchor());},450);
 });
 button.addEventListener('pointermove',e=>{if(start&&Math.hypot(e.clientX-start[0],e.clientY-start[1])>8)cancel();});
 for(const event of ['pointerup','pointercancel','pointerleave','lostpointercapture','dragend'])button.addEventListener(event,cancel);
 button.addEventListener('pointercancel',()=>{pressedRange=null;});
 button.addEventListener('dragstart',()=>{cancel();held=true;pressedRange=null;});
 button.addEventListener('contextmenu',e=>{e.preventDefault();cancel();if(!desktopHover()){held=true;tooltip(label,tooltipAnchor());}});
 button.addEventListener('mousedown',e=>e.preventDefault());
 button.onclick=e=>{clearHover();if(held&&e.detail!==0){held=false;pressedRange=null;return;}held=false;$('toolbarTip').hidden=true;toolPressRange=e.detail===0?null:pressedRange;pressedRange=null;try{action();}finally{toolPressRange=null;}updateToolbarActive();};
}
function renderToolbar(){
 const strip=$('toolScroll'),scroll=strip.scrollLeft;strip.replaceChildren();
 for(const id of toolbarOrder){
  const [,label,iconName]=toolDefs.get(id),b=el('button','editor-tool');
  b.type='button';b.id=id;b.dataset.tool=id;b.innerHTML=icon(iconName);b.setAttribute('aria-label',label);
  wireTool(b,label,()=>runTool(id));strip.append(b);
 }
 const wrench=el('button','editor-tool');wrench.type='button';wrench.id='toolbarWrench';wrench.innerHTML=icon('wrench');wrench.setAttribute('aria-label','Customize editing toolbar');wireTool(wrench,'Customize toolbar',openToolbarConfig);strip.append(wrench);strip.scrollLeft=scroll;updateToolbarActive();renderToolbarPreview();
}
function bindToolbarWheel(strip){
 strip.addEventListener('wheel',e=>{if(e.ctrlKey||e.metaKey||strip.scrollWidth<=strip.clientWidth)return;if(Math.abs(e.deltaX)>Math.abs(e.deltaY))return;
 const amount=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?strip.clientWidth:1);
 if(amount){e.preventDefault();strip.scrollLeft+=amount;}},{passive:false});
}
for(const id of ['toolScroll','previewToolScroll'])bindToolbarWheel($(id));
function renderToolbarPreview(){
 const target=$('previewToolScroll'),position=target.scrollLeft;target.replaceChildren();
 const copy=(b)=>{const c=b.cloneNode(true);c.removeAttribute('id');c.removeAttribute('title');c.removeAttribute('aria-pressed');c.classList.remove('format-active');c.tabIndex=-1;c.setAttribute('aria-disabled','true');return c;};
 for(const b of $('toolScroll').children)target.append(copy(b));
 const historyPreview=$('toolbarPreview').querySelector('.history-actions');historyPreview.replaceChildren(...[...$('tools').querySelector('.history-actions').children].map(copy));target.scrollLeft=position;
}
function saveToolbar(){try{localStorage.setItem(TOOL_KEY,JSON.stringify(toolbarOrder));}catch{toast('Toolbar preference could not be saved.');}renderToolbar();}
function moveTool(id,to){const from=toolbarOrder.indexOf(id);if(from<0||from===to||to<0||to>=toolbarOrder.length)return;toolbarOrder.splice(from,1);toolbarOrder.splice(to,0,id);saveToolbar();renderToolbarConfig();}
let dragTool=null;
function renderToolbarConfig(){
 const enabled=$('enabledTools'),available=$('availableTools');enabled.replaceChildren();available.replaceChildren();
 for(const id of toolbarOrder){
  const [,label,iconName]=toolDefs.get(id),row=el('div','tool-config-row');row.dataset.tool=id;
  const glyph=el('span','tool-config-icon');glyph.innerHTML=icon(iconName);
  const title=el('span','tool-config-label',label),remove=el('button','icon-btn'),handle=el('button','icon-btn tool-drag');
  remove.type=handle.type='button';remove.innerHTML=icon('close');remove.setAttribute('aria-label','Remove '+label);remove.onclick=()=>{toolbarOrder=toolbarOrder.filter(x=>x!==id);saveToolbar();renderToolbarConfig();};
  handle.innerHTML=icon('handle');handle.setAttribute('aria-label','Reorder '+label+' (use up and down arrows)');
  handle.addEventListener('keydown',e=>{if(!['ArrowUp','ArrowDown'].includes(e.key))return;e.preventDefault();moveTool(id,toolbarOrder.indexOf(id)+(e.key==='ArrowUp'?-1:1));enabled.querySelector('[data-tool="'+id+'"] .tool-drag')?.focus();});
  handle.addEventListener('pointerdown',e=>{if(e.button!==0)return;e.preventDefault();dragTool={id,pointer:e.pointerId,row,handle,to:toolbarOrder.indexOf(id)};handle.setPointerCapture(e.pointerId);row.classList.add('dragging');});
  handle.addEventListener('pointermove',e=>{
   if(dragTool?.pointer!==e.pointerId)return;
   const list=$('toolbarConfigBody'),bounds=list.getBoundingClientRect();
   if(e.clientY<bounds.top+45)list.scrollTop-=18;else if(e.clientY>bounds.bottom-45)list.scrollTop+=18;
   const rows=[...enabled.children],others=rows.filter(x=>x!==row);
   for(const item of rows)item.classList.remove('drop-before','drop-after');
   const next=others.find(x=>e.clientY<x.getBoundingClientRect().top+x.getBoundingClientRect().height/2);
   dragTool.to=next?others.indexOf(next):others.length;
   if(next)next.classList.add('drop-before');else others.at(-1)?.classList.add('drop-after');
  });
  const finish=(commit)=>{if(!dragTool)return;const to=dragTool.to;dragTool=null;row.classList.remove('dragging');for(const item of enabled.children)item.classList.remove('drop-before','drop-after');if(commit)moveTool(id,to);};
  handle.addEventListener('pointerup',()=>finish(true));handle.addEventListener('pointercancel',()=>finish(false));handle.addEventListener('lostpointercapture',()=>finish(false));
  row.append(glyph,title,remove,handle);enabled.append(row);
 }
 for(const [id,label,iconName] of TOOL_DEFS.filter(t=>!toolbarOrder.includes(t[0]))){
  const row=el('button','tool-config-row add-tool');row.type='button';const glyph=el('span','tool-config-icon');glyph.innerHTML=icon(iconName);const plus=el('span','tool-config-icon');plus.innerHTML=icon('plus');row.append(glyph,el('span','tool-config-label',label),plus);row.onclick=()=>{toolbarOrder.push(id);saveToolbar();renderToolbarConfig();};available.append(row);
 }
 if(!available.children.length)available.append(el('p','muted','All tools are enabled.'));
}
let toolbarFromSettings=false;
function openToolbarConfig(){toolbarFromSettings=settings.open&&settingsPage==='editing';const d=$('toolbarConfig');d.classList.toggle('nested-settings-toolbar',androidHost&&toolbarFromSettings);if(settings.open&&!androidHost)settings.close();document.activeElement?.blur();renderToolbarConfig();d.showModal();}
$('configureToolbarSettings').onclick=openToolbarConfig;
$('toolbarConfig').addEventListener('close',()=>{if(toolbarFromSettings){toolbarFromSettings=false;if(androidHost&&settings.open){renderToolbarPreview();$('configureToolbarSettings').focus({preventScroll:true});}else{showSettings();openSettingsPage('editing');}}});
$('resetToolbar').onclick=()=>{toolbarOrder=defaultTools.slice();saveToolbar();renderToolbarConfig();};
function restoreEditorSelection(){
 if(!draft||draft.trashed)return false;
 // Resetting a live collapsed selection clears the browser's pending typing
 // marks (e.g. tapping Bold and then Italic before typing).
 const touchRange=toolPressRange&&!toolPressRange.collapsed&&editor.contains(toolPressRange.commonAncestorContainer)?toolPressRange:null;
 if(document.activeElement===editor&&captureEditorSelection()&&(!touchRange||range.compareBoundaryPoints(Range.START_TO_START,touchRange)===0&&range.compareBoundaryPoints(Range.END_TO_END,touchRange)===0))return true;
 // Some mobile WebViews collapse a selected range between pointerdown and
 // the toolbar click. Restore the selection captured before focus changed.
 const saved=(touchRange||range)?.cloneRange();editor.focus();const sel=getSelection();
 if(saved&&editor.contains(saved.commonAncestorContainer)){sel.removeAllRanges();sel.addRange(saved);}
 else{const r=document.createRange();r.selectNodeContents(editor);r.collapse(false);sel.removeAllRanges();sel.addRange(r);}
 captureEditorSelection();return true;
}
function activeNode(){const sel=getSelection(),n=sel?.anchorNode;return n&&(n.nodeType===1?n:n.parentElement);}
function activeBlock(){const n=activeNode();return n&&editor.contains(n)?n.closest('div,p,li,h1,h2,h3,blockquote,pre'):null;}
function commandOn(cmd){try{return document.queryCommandState(cmd)}catch{return false;}}
function isHighlight(){try{return /255,\s*226,\s*154|#ffe29a/i.test(document.queryCommandValue('hiliteColor'));}catch{return false;}}
function updateToolbarActive(){
 if(activeToolFrame||$('tools').hidden||editorPointer!==null)return;activeToolFrame=requestAnimationFrame(()=>{
  activeToolFrame=0;if(editorPointer!==null)return;const n=activeNode(),inside=!!draft&&!draft.trashed&&document.activeElement===editor&&n&&editor.contains(n);
  const states=inside?{bold:commandOn('bold'),italic:commandOn('italic'),underline:commandOn('underline'),strike:commandOn('strikeThrough'),heading:!!n.closest('h1,h2,h3'),highlight:isHighlight(),bullets:commandOn('insertUnorderedList'),numbered:commandOn('insertOrderedList'),check:!!activeBlock()?.querySelector(':scope > input[type=checkbox]'),quote:!!n.closest('blockquote'),code:!!n.closest('pre'),table:!!n.closest('td,th') }:{};
  for(const b of $('toolScroll').querySelectorAll('[data-tool]')){if(['bold','italic','underline','strike','heading','highlight','bullets','numbered','check','quote','code','table'].includes(b.dataset.tool)){const on=!!states[b.dataset.tool];if(b.getAttribute('aria-pressed')!==String(on)){b.classList.toggle('format-active',on);b.setAttribute('aria-pressed',String(on));}}}
 });
}
function changeIndent(delta){
 if(!restoreEditorSelection())return;let b=activeBlock();if(!b||b===editor){fmt('formatBlock','div');b=activeBlock();}
 if(!b||b===editor)return;
 if(b.tagName==='LI'&&!b.querySelector(':scope > input[type=checkbox]')){fmt(delta>0?'indent':'outdent');return;}
 const level=Math.max(0,Math.min(6,Number(b.dataset.indent||0)+delta));
 if(level)b.dataset.indent=String(level);else delete b.dataset.indent;readDraft();
}
// Linkify visible text only: no code, existing links, titles, or non-editable widgets.
function normalizeLinkDOM(root){
 const doc=root.ownerDocument,sel=doc.getSelection(),walker=doc.createTreeWalker(root,4),nodes=[];let node=root.nodeType===3?root:walker.nextNode();
 for(;node;node=walker.nextNode())if(/https:\/\//i.test(node.data)&&!node.parentElement?.closest('a,code,pre,[data-callout-title],[contenteditable=false]'))nodes.push(node);
 for(const n of nodes){
  const source=n.data,fragment=doc.createDocumentFragment(),pieces=[];let pos=0;
  const text=(value,start)=>{if(!value)return;const t=doc.createTextNode(value);fragment.append(t);pieces.push({node:t,start,end:start+value.length});};
  for(const match of source.matchAll(/https:\/\/[^\s<>"']+/gi)){
   let url=match[0].replace(/[.,;:!?]+$/,'');
   while(url.endsWith(')')&&(url.match(/\)/g)||[]).length>(url.match(/\(/g)||[]).length)url=url.slice(0,-1);
   if(!safeExternalUrl(url))continue;
   text(source.slice(pos,match.index),pos);
   const anchor=doc.createElement('a');anchor.setAttribute('href',url);const t=doc.createTextNode(url);anchor.append(t);fragment.append(anchor);pieces.push({node:t,start:match.index,end:match.index+url.length});pos=match.index+url.length;
  }
  if(!pos)continue;text(source.slice(pos),pos);
  const anchorOffset=sel?.anchorNode===n?sel.anchorOffset:null,focusOffset=sel?.focusNode===n?sel.focusOffset:null,otherAnchor=sel?.anchorNode,otherFocus=sel?.focusNode,oldAnchor=sel?.anchorOffset,oldFocus=sel?.focusOffset;
  n.replaceWith(fragment);
  const locate=o=>{const part=pieces.find(x=>o>=x.start&&o<x.end)||pieces.at(-1);return [part.node,Math.max(0,Math.min(part.node.length,o-part.start))];};
  if(anchorOffset!==null||focusOffset!==null){try{sel.setBaseAndExtent(...(anchorOffset===null?[otherAnchor,oldAnchor]:locate(anchorOffset)),...(focusOffset===null?[otherFocus,oldFocus]:locate(focusOffset)));}catch{}}
 }
}
function safeExternalUrl(raw){try{const u=new URL(raw);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}}
function refreshEmbeds(){
 for(const a of editor.querySelectorAll('a[data-embed="note"]')){
  const id=a.getAttribute('href')?.slice(6),note=visibleNotes().find(n=>n.id===id&&!n.value.trashed);
  a.dataset.notePreview=!note?'Note unavailable':note.value.lock?'Locked note':plain(note.value.body).replace(/\s+/g,' ').slice(0,180)||'No additional text';
 }
}
const escapeText=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let promptTool=null,promptNoteId=null,promptSelectedText='',promptLinkTarget=null;
function openToolPrompt(kind){
 if(!restoreEditorSelection())return;promptLinkTarget=null;$('toolPromptForm').querySelector('[type=submit]').textContent='Insert';promptNoteId=selected?.id;promptSelectedText=getSelection()?.toString()||'';promptTool=kind;
 const noteMode=kind==='internal'||kind==='embed',tag=kind==='tag';
 $('toolPromptTitle').textContent=tag?'Insert tag':kind==='embed'?'Embed note':kind==='internal'?'Link a note':'Insert link';
 $('toolValueLabel').hidden=noteMode;$('toolNoteLabel').hidden=!noteMode;$('toolLabelRow').hidden=tag||kind==='embed';
 $('toolValueName').textContent=tag?'Tag':'HTTPS URL';$('toolValue').value='';$('toolLabel').value=promptSelectedText.slice(0,240);$('toolPromptError').textContent='';
 const options=$('toolNote');options.replaceChildren();
 if(noteMode)for(const n of visibleNotes().filter(n=>!n.value.trashed&&n.id!==selected?.id)){const op=el('option','',noteTitle(n.value));op.value=n.id;options.append(op);}
 if(noteMode&&!options.options.length){toast('Create another note first.');return;}
 $('toolPrompt').showModal();(noteMode?options:$('toolValue')).focus();
}
$('toolPrompt').addEventListener('close',()=>{if(!$('toolPrompt').open){$('toolValue').value='';$('toolLabel').value='';$('toolNote').replaceChildren();promptSelectedText='';promptNoteId=null;promptTool=null;promptLinkTarget=null;}});
$('toolPromptForm').onsubmit=e=>{
 e.preventDefault();if(!draft||selected?.id!==promptNoteId){$('toolPrompt').close();return;}
 const kind=promptTool,noteMode=kind==='internal'||kind==='embed',raw=$('toolValue').value.trim();
 if(promptLinkTarget){
  const target=promptLinkTarget;if(!editor.contains(target)||draft.trashed){$('toolPrompt').close();return;}
  const href=noteMode?'#note-'+$('toolNote').value:raw;
  if(!noteMode&&!safeExternalUrl(href)){$('toolPromptError').textContent='Enter a valid https:// address.';return;}
  if(noteMode&&!visibleNotes().some(n=>n.id===$('toolNote').value&&!n.value.trashed))return;
  const label=$('toolLabel').value.trim()||(noteMode?noteTitle(visibleNotes().find(n=>n.id===$('toolNote').value).value):href);
  target.setAttribute('href',href);if(target.textContent!==label)target.textContent=label;promptLinkTarget=null;
  $('toolPrompt').close();focusAt(target,true);readDraft();refreshEmbeds();return;
 }
 let html='',text='';
 if(kind==='tag'){const tag=raw.replace(/^#+/,'').replace(/\s+/g,'-');if(!tag||!/^[\p{L}\p{N}_/-]+$/u.test(tag)){ $('toolPromptError').textContent='Enter a tag using letters, numbers or hyphens.';return;}text='#'+tag+' ';}
 else if(noteMode){const note=visibleNotes().find(n=>n.id===$('toolNote').value&&!n.value.trashed);if(!note)return;const label=kind==='embed'?noteTitle(note.value):$('toolLabel').value.trim()||noteTitle(note.value);html='<a href="#note-'+escapeText(note.id)+'"'+(kind==='embed'?' data-embed="note"':'')+'>'+escapeText(label)+'</a>'+(kind==='embed'?'<div><br></div>':'&nbsp;');}
 else{if(!safeExternalUrl(raw)){$('toolPromptError').textContent='Enter a valid https:// address.';return;}html='<a href="'+escapeText(raw)+'">'+escapeText($('toolLabel').value.trim()||raw)+'</a>&nbsp;';}
 $('toolPrompt').close();if(html){fmt('insertHTML',html);refreshEmbeds();}else fmt('insertText',text);
};
const linkQuickOpen=el('div','link-quick-open'),openLinkAction=el('button','','Open'),editLinkAction=el('button','','Edit');
openLinkAction.type=editLinkAction.type='button';linkQuickOpen.append(openLinkAction,editLinkAction);linkQuickOpen.hidden=true;document.body.append(linkQuickOpen);
let activeEditorLink=null,linkPositionFrame=0;
function hideLinkQuickOpen(){linkQuickOpen.hidden=true;linkQuickOpen.style.visibility='';activeEditorLink=null;if(linkPositionFrame){cancelAnimationFrame(linkPositionFrame);linkPositionFrame=0;}}
function queueLinkPosition(){if(activeEditorLink&&!linkPositionFrame)linkPositionFrame=requestAnimationFrame(()=>{linkPositionFrame=0;if(activeEditorLink)positionLinkQuickOpen(activeEditorLink);});}
function followEditorLink(a){
 if(!a||!editor.contains(a)||!draft||$('editing').hidden)return;const href=a.getAttribute('href');hideLinkQuickOpen();
 if(href.startsWith('#note-')){const n=visibleNotes().find(n=>n.id===href.slice(6)&&!n.value.trashed);if(n)openNote(n);else toast('Linked note is unavailable.');}
 else if(safeExternalUrl(href)){if(nativeAvailable()&&window.MementoNative.openNoteLink)window.MementoNative.openNoteLink(href);else window.open(href,'_blank','noopener,noreferrer');}
}
function positionLinkQuickOpen(a){
 if(!editor.contains(a)||!draft||$('editing').hidden){hideLinkQuickOpen();return;}
 const r=a.getBoundingClientRect(),popup=linkQuickOpen.getBoundingClientRect(),z=appZoom(),viewport=window.visualViewport;
 const clip=$('noteScroll').getBoundingClientRect(),left=Math.max(4,(viewport?.offsetLeft||0)+4,clip.left+4);
 const right=Math.min(window.innerWidth,(viewport?.offsetLeft||0)+(viewport?.width||window.innerWidth),clip.right)-4;
 const top=Math.max(4,(viewport?.offsetTop||0)+4,clip.top+4);
 const bottom=Math.min(window.innerHeight,(viewport?.offsetTop||0)+(viewport?.height||window.innerHeight),clip.bottom)-4;
 // IME animation can temporarily move a link outside the visible editor.
 // Keep the anchor and restore the popup as soon as the link is visible again.
 const visible=r.bottom>top&&r.top<bottom&&r.right>left&&r.left<right&&bottom-top>=popup.height;
 linkQuickOpen.style.visibility=visible?'':'hidden';
 if(!visible)return;
 linkQuickOpen.style.left=Math.max(left,Math.min(right-popup.width,r.left))/z+'px';
 linkQuickOpen.style.top=Math.max(top,Math.min(bottom-popup.height,r.top-popup.height-5>=top?r.top-popup.height-5:r.bottom+5))/z+'px';
}
linkQuickOpen.addEventListener('pointerdown',e=>e.preventDefault());
openLinkAction.onclick=()=>followEditorLink(activeEditorLink);
editLinkAction.onclick=()=>{
 const a=activeEditorLink;if(!a||!editor.contains(a)||!draft||draft.trashed)return;
 const href=a.getAttribute('href'),kind=href.startsWith('#note-')?'internal':'link';
 hideLinkQuickOpen();openToolPrompt(kind);if(!$('toolPrompt').open)return;
 promptLinkTarget=a;$('toolPromptTitle').textContent='Edit link';
 $('toolPromptForm').querySelector('[type=submit]').textContent='Save';
 if(kind==='internal')$('toolNote').value=href.slice(6);else $('toolValue').value=href;
 $('toolLabel').value=a.textContent;
};
editor.addEventListener('click',e=>{
 const a=e.target.closest('a[href]');if(!a||!editor.contains(a)){hideLinkQuickOpen();return;}
 // Capture before other editor listeners can re-render or detach the anchor.
 // Never let a contenteditable link navigate via the WebView's default action.
 e.preventDefault();
 if(e.target instanceof HTMLImageElement&&!draft?.trashed)return;
 e.stopPropagation();
 if(document.body.dataset.desktop==='true'&&e.ctrlKey){followEditorLink(a);return;}
 // Native contenteditable pointer handling normally places the cursor. On
 // engines that do not, explicitly position it inside the clicked link.
 if(!draft?.trashed&&(document.activeElement!==editor||!(a.contains(getSelection()?.anchorNode)))){editor.focus();const r=document.caretRangeFromPoint?.(e.clientX,e.clientY);if(r&&a.contains(r.startContainer)){getSelection().removeAllRanges();getSelection().addRange(r);}else focusAt(a,true);captureEditorSelection();}
 captureEditorSelection();queueEditorSelection();activeEditorLink=a;editLinkAction.hidden=!!draft?.trashed;linkQuickOpen.hidden=false;linkQuickOpen.style.visibility='';positionLinkQuickOpen(a);queueLinkPosition();
},true);
editor.addEventListener('auxclick',e=>{if(e.target.closest?.('a[href]'))e.preventDefault();},true);
document.addEventListener('pointerdown',e=>{if(!linkQuickOpen.contains(e.target)&&!e.target.closest?.('#body a[href]'))hideLinkQuickOpen();});
$('noteScroll').addEventListener('scroll',queueLinkPosition,{passive:true});
window.addEventListener('resize',queueLinkPosition);
window.visualViewport?.addEventListener('resize',queueLinkPosition);
window.visualViewport?.addEventListener('scroll',queueLinkPosition);
if(typeof ResizeObserver==='function')new ResizeObserver(queueLinkPosition).observe($('noteScroll'));
editor.addEventListener('input',hideLinkQuickOpen);
const calloutPresetIcons={note:'pencil',info:'info',tip:'lightbulb',todo:'check',success:'circle-check',question:'circle-help',warning:'triangle-alert',danger:'flame',example:'bullets',quote:'quote'};
function calloutPresetItems(action){return ['Note','Info','Tip','Todo','Success','Question','Warning','Danger','Example','Quote'].map(label=>[label,()=>action(label.toLowerCase(),label),false,calloutPresetIcons[label.toLowerCase()]]);}
function changeCalloutType(block,type,label){
 if(!draft||draft.trashed||!editor.contains(block))return;
 const title=block.querySelector(':scope > [data-callout-title]'),previous=block.dataset.callout;
 if(!title)return;block.dataset.callout=type;
 title.textContent=label;title.removeAttribute('data-callout-custom');
 readDraft();captureEditorSelection();
}
editor.addEventListener('click',e=>{
 const title=e.target.closest?.('[data-callout-title]');if(!title||draft?.trashed)return;const r=title.getBoundingClientRect();
 if(e.clientX<r.left||e.clientX>r.left+28*appZoom())return;
 e.preventDefault();e.stopImmediatePropagation();captureEditorSelection();
 showMenu('Callout',calloutPresetItems((type,label)=>changeCalloutType(title.parentElement,type,label)),false,title,{x:r.left,y:r.bottom});
},true);

function insertCalloutPreset(type){
 if(!restoreEditorSelection())return;
 const sel=getSelection(),active=activeNode();
 if(active?.closest('[data-callout]')){toast('Place the cursor outside an existing callout.');return;}
 const fragment=sel?.rangeCount&&!sel.isCollapsed?sel.getRangeAt(0).cloneContents():null;
 const container=document.createElement('div');if(fragment)container.append(fragment);
 const existing=new Set(editor.querySelectorAll('[data-callout]'));
 fmt('insertHTML',calloutHTML(readCalloutHeader('[!'+type+']'),container.innerHTML)+'<div><br></div>');
 const inserted=[...editor.querySelectorAll('[data-callout]')].find(x=>!existing.has(x));
 if(inserted){const body=inserted.querySelector('[data-callout-body]'),r=document.createRange();r.selectNodeContents(body);r.collapse(false);sel.removeAllRanges();sel.addRange(r);captureEditorSelection();}
}
function runTool(id){
 if(!draft||draft.trashed)return;
 const command={bold:'bold',italic:'italic',underline:'underline',strike:'strikeThrough',bullets:'insertUnorderedList',numbered:'insertOrderedList',divider:'insertHorizontalRule'}[id];
 if(command){fmt(command);return;}
 switch(id){
 case 'heading':showMenu('Heading',[['Body text',()=>fmt('formatBlock','div')],['Heading 1',()=>fmt('formatBlock','h1')],['Heading 2',()=>fmt('formatBlock','h2')],['Heading 3',()=>fmt('formatBlock','h3')]],false,$('heading'));break;
 case 'highlight':if(restoreEditorSelection())fmt('hiliteColor',isHighlight()?'transparent':'#ffe29a');break;
 case 'callout':if(restoreEditorSelection())showMenu('Callout',calloutPresetItems(insertCalloutPreset),false,$('callout'));break;
 case 'quote':if(restoreEditorSelection())fmt('formatBlock',activeNode()?.closest('blockquote')?'div':'blockquote');break;
 case 'code':if(restoreEditorSelection())fmt('formatBlock',activeNode()?.closest('pre')?'div':'pre');break;
 case 'check':insertChecklist();break;
 case 'table':insertTable();break;
 case 'internal':case 'link':case 'tag':case 'embed':openToolPrompt(id);break;
 case 'image':pickAttachments(true);break;
 case 'attach':pickAttachments(false);break;
 case 'indent':changeIndent(1);break;
 case 'outdent':changeIndent(-1);break;
 }
}
renderToolbar();keyboardViewport();
wireTool($('undo'),'Undo',()=>applyHistory('undo'));wireTool($('redo'),'Redo',()=>applyHistory('redo'));

for(const field of [editor,$('title')]){
 field.addEventListener('beforeinput',e=>{if(e.cancelable&&['historyUndo','historyRedo'].includes(e.inputType)){e.preventDefault();applyHistory(e.inputType==='historyUndo'?'undo':'redo');}});
 field.addEventListener('keydown',e=>{if(!e.defaultPrevented&&!e.isComposing&&!e.altKey&&(e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();applyHistory(e.key.toLowerCase()==='y'||e.shiftKey?'redo':'undo');}});
 field.addEventListener('blur',()=>history.boundary());
}

for(const b of document.querySelectorAll('#tools button,#tableTools button'))b.addEventListener('mousedown',e=>e.preventDefault());
let inlineImagePick=false,imagePickRange=null;
function pickAttachments(imagesOnly=false){inlineImagePick=imagesOnly;imagePickRange=imagesOnly&&restoreEditorSelection()?getSelection().getRangeAt(0).cloneRange():null;pickingAttachment=true;$('attachment').accept=imagesOnly?'image/png,image/jpeg,image/webp,image/gif':'*/*';$('attachment').click();}$('attachment').addEventListener('cancel',()=>{pickingAttachment=false;inlineImagePick=false;imagePickRange=null;});
$('attachment').onchange=async()=>{pickingAttachment=false;const inline=inlineImagePick;inlineImagePick=false;let insertion=imagePickRange;imagePickRange=null;const files=[...$('attachment').files];$('attachment').value='';const target=selected?.id;if(!target)return;for(const f of files){if(f.size>8_000_000){toast('Choose a file under 8 MB.');continue;}const type=['image/png','image/jpeg','image/gif','image/webp','application/pdf'].includes(f.type)?f.type:'application/octet-stream';const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(type===f.type?f:new Blob([f],{type}));}).catch(()=>null);if(data&&selected?.id===target&&draft&&!draft.trashed){if(inline&&type.startsWith('image/')){insertion=insertEditableImage(data,f.name,insertion);continue;}rememberEdit();draft.attachments.push({id:uid(),name:f.name,type,data});dirty=true;commitDraft();renderAttachments();}}};
$('drawerScrim').onclick=()=>view('list');$('hideFolders').onclick=()=>{if(document.body.dataset.desktop!=='true')view('list');};$('folderAdd').onclick=makeFolder;$('settingsBtn').onclick=async e=>{if(androidHost&&e.detail>0)$('settingsBtn').blur();if(await flushDraft())showSettings();};$('foldersBack').onclick=()=>{if(selectionMode){clearSelection();renderList();}else leaveEditor('folders');};$('back').onclick=()=>leaveEditor('list');$('done').onclick=()=>leaveEditor('list','Note saved');$('newNote').onclick=createNote;$('editorMenu').onclick=()=>showNoteMenu(findHead(),$('editorMenu'));$('listMenu').onclick=showListMenu;$('search').oninput=queueListRender;
$('entryForm').onsubmit=e=>{e.preventDefault();const s=$('entryInput').value.trim();if(!s)return;try{entryCallback(s);entry.close();}catch(err){$('entryError').textContent=err.message;}};
// Keep the modal open until a complete outside click; dragging from inside is not dismissal.
function bindDialogBackdrop(dialog,dismiss){
 let pointer=null;
 const outside=e=>{
  const r=dialog.getBoundingClientRect();
  return e.target===dialog&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom);
 };
 dialog.addEventListener('pointerdown',e=>{if(e.isPrimary)pointer=e.button===0&&outside(e)?e.pointerId:null;});
 dialog.addEventListener('pointerup',e=>{if(e.pointerId===pointer&&!outside(e))pointer=null;});
 dialog.addEventListener('pointercancel',e=>{if(e.pointerId===pointer)pointer=null;});
 dialog.addEventListener('close',()=>{pointer=null;});
 dialog.addEventListener('click',e=>{
  const dismissBackdrop=dialog.open&&pointer!==null&&outside(e)&&e.button===0;
  pointer=null;
  if(dismissBackdrop){e.preventDefault();e.stopPropagation();dismiss();}
 });
}
function dismissDialogBackdrop(dialog){
 if(dialog===photoViewer){closePhoto();return;}
 if(dialog.id==='whatsNewDialog'){closeWhatsNew();return;}
 // Honor a password operation's existing cancellation guard and cleanup.
 if(!dialog.dispatchEvent(new Event('cancel',{cancelable:true})))return;
 // Settings' Escape handler navigates back; an outside click closes the whole popup.
 dialog.close();
}
document.querySelectorAll('dialog:not(#menu)').forEach(dialog=>bindDialogBackdrop(dialog,()=>{
 if(dialog===settings){dialog.close();return;}
 dismissDialogBackdrop(dialog);
}));
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{const d=b.closest('dialog');if(d===menu)closeMenu();else if(d===photoViewer)closePhoto();else if(d.id==='whatsNewDialog')closeWhatsNew();else if(d===settings&&settingsPage!=='')openSettingsPage('');else d.close();});
let lastAppearance='',lastBarScrim=0,barScrimFrame=0,barScrimUntil=0;
function scrimOpacity(element,pseudo){
 const opacity=parseFloat(getComputedStyle(element,pseudo).opacity);
 return Number.isFinite(opacity)?Math.max(0,Math.min(1,opacity)):1;
}
function nativeBarScrim(fullSettings,fullToolbar){
 // Read the actual CSS animation opacity, including its closing frames.
 // A second independent animation on Android cannot stay in step with it.
 const main=$('main'),drawer=smallScreen.matches&&(main.dataset.view==='folders'||main.classList.contains('drawer-closing'));
 let amount=!fullSettings&&!fullToolbar&&drawer?0x88/255*scrimOpacity($('drawerScrim')):0;
 for(const dialog of document.querySelectorAll('dialog')){
  if(!dialog.open&&getComputedStyle(dialog).overlay!=='auto')continue;
  if((dialog===settings&&(androidHost||fullSettings))||(fullToolbar&&dialog===$('toolbarConfig')))continue;
  const opacity=(dialog===menu&&menu.classList.contains('context-menu')?0x55/255:0x70/255)*(dialog.id==='photoViewer'?scrimOpacity($('photoTint')):scrimOpacity(dialog,'::backdrop'));
  amount=1-(1-amount)*(1-opacity);
 }
 return amount;
}
function sampleNativeBarScrim(now){
 barScrimFrame=0;
 const amount=nativeBarScrim((androidHost||smallScreen.matches)&&settings.open,smallScreen.matches&&$('toolbarConfig').open);
 if(amount!==lastBarScrim){lastBarScrim=amount;window.MementoNative.setSystemBarScrim(amount);}
 // Only sample during UI transitions (drawer and page motion: 400 ms).
 // Reset the deadline when a transition is interrupted or a new one starts.
 if(now<barScrimUntil)barScrimFrame=requestAnimationFrame(sampleNativeBarScrim);
}
function scheduleNativeBarScrim(){
 barScrimUntil=performance.now()+460;
 if(!barScrimFrame)barScrimFrame=requestAnimationFrame(sampleNativeBarScrim);
}
function syncNativeAppearance(){
 if(!state||!document.body.dataset?.font)return;
 const page=$('main').dataset.view,styles=getComputedStyle(document.body),dark=document.body.classList.contains('dark');
 const fullSettings=(androidHost||smallScreen.matches)&&settings.open,fullToolbar=smallScreen.matches&&$('toolbarConfig').open;
 const key=fullToolbar?'paper':fullSettings?'bg':!smallScreen.matches?'bg':page==='list'||(androidHost&&page==='folders')?'panel':page==='editor'?'paper':'bg';
 const bg=styles.getPropertyValue('--'+key).trim(),next=bg+':'+dark;
 if(next!==lastAppearance){lastAppearance=next;document.querySelector('meta[name=theme-color]').content=bg;
  if(nativeAvailable()&&window.MementoNative.setAppearance)window.MementoNative.setAppearance(bg,dark);
 }
 if(androidHost&&window.MementoNative.setAppLockStyle){const accent=styles.getPropertyValue('--accent').trim(),font=document.body.dataset.font,key=accent+':'+font;if(window.notepadAppLockStyle!==key){window.notepadAppLockStyle=key;window.MementoNative.setAppLockStyle(accent,font);}}
 if(androidHost&&window.MementoNative.setSystemBarScrim)scheduleNativeBarScrim();
}
function expressiveDynamic(hex,dark){
 if(!/^#[0-9a-f]{6}$/i.test(hex))return hex;
 const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)),mean=rgb.reduce((a,b)=>a+b,0)/3;
 return '#'+rgb.map(v=>Math.max(0,Math.min(255,Math.round(mean+(v-mean)*1.35+(dark?10:-8)))).toString(16).padStart(2,'0')).join('');
}
let nativeSystemDark;
const appZoom=()=>normalizeZoom(state?.prefs?.zoom)/100;
function applyZoom(){
 const value=normalizeZoom(state.prefs.zoom);
 state.prefs.zoom=value;
 const scale=value/100;
 document.documentElement.style.zoom=String(scale);
 document.documentElement.style.setProperty('--app-zoom',String(scale));
 $('appZoom').value=String(value);$('zoomValue').textContent=value+'%';
 $('resetZoom').disabled=value===100;$('zoomPreview').style.fontSize='16px';
 publishNativeList();
}
function updateThemeSegmentContrast(){
 const hex=getComputedStyle(document.body).getPropertyValue('--accent').trim();
 if(!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex))return;
 const full=hex.length===4?hex.slice(1).split('').map(x=>x+x).join(''):hex.slice(1);
 const rgb=[0,2,4].map(i=>parseInt(full.slice(i,i+2),16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const luminance=.2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
 document.body.style.setProperty('--theme-on-accent',luminance>.179?'#000':'#fff');
 document.body.style.setProperty('--theme-press-tint',luminance>.179?'#fff':'#000');
}
function applyTheme(){
 if(state.prefs.mode==='amoled'){state.prefs.mode='dark';state.prefs.amoled=true;}
 document.body.dataset.font=state.prefs.font=normalizeFont(state.prefs.font);
 state.prefs.color=normalizeColor(state.prefs.color);
 document.body.dataset.expressive=String(state.prefs.expressive===true);
 $('expressiveToggle').checked=state.prefs.expressive===true;
 applyZoom();
 document.body.dataset.density=state.prefs.density||'comfortable';document.body.dataset.color=state.prefs.color;const native=nativeConfig(),mode=state.prefs.mode;
 const dark=mode==='dark'||mode==='system'&&(nativeSystemDark??native.systemDark??matchMedia('(prefers-color-scheme: dark)').matches);
 if(nativeAvailable()&&state.prefs.color==='dynamic'){const palette=dark?native.darkPalette:native.lightPalette;for(const [k,v] of Object.entries(palette||{}))document.body.style.setProperty('--'+k,k==='accent'&&state.prefs.expressive?expressiveDynamic(v,dark):v);}
 else for(const k of ['accent','tint','on-tint'])document.body.style.removeProperty('--'+k);
 document.body.classList.toggle('dark',dark);document.body.classList.toggle('amoled',dark&&state.prefs.amoled===true);
 updateThemeSegmentContrast();
 $('amoledOption').hidden=!dark;$('amoledToggle').checked=state.prefs.amoled===true;
 if(nativeAvailable())window.MementoNative?.cacheStartupAppearance?.(mode,state.prefs.amoled===true);
 syncNativeAppearance();publishNativeList();
}
window.mementoSystemThemeChanged=dark=>{nativeSystemDark=!!dark;if(state?.prefs.mode==='system')applyTheme();};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>{if(state?.prefs.mode==='system'&&nativeSystemDark===undefined)applyTheme();});
// Local bundled release notes: shown once per installed version, no network or background task.
function renderReleaseNotes(list,release){
 const notes=release?.notes?.length?release.notes:['No release notes were published.'];
 list.replaceChildren(...notes.map(note=>el('li','',note)));
}
function closeWhatsNew(){
 const d=$('whatsNewDialog');if(!d.open||d.classList.contains('whats-new-closing'))return;
 if(reducedMotion.matches||!d.animate){d.close();return;}
 d.classList.add('whats-new-closing');
 const anim=d.animate([{opacity:1,transform:'none'},{opacity:0,transform:'translateY(8px) scale(.985)'}],{duration:210,easing:'cubic-bezier(.2,.75,.2,1)',fill:'forwards'});
 anim.finished.catch(()=>{}).then(()=>{if(d.open)d.close();anim.cancel();d.classList.remove('whats-new-closing');});
}
$('whatsNewDialog').addEventListener('cancel',e=>{e.preventDefault();closeWhatsNew();});
function renderWhatsNew(version){
 const festive=festiveWhatsNew();$('whatsNewDialog').classList.toggle('new-year-edition',festive);$('newYearGreeting').hidden=true;
 $('whatsNewList').replaceChildren(...whatsNewForVersion(version).map(({icon:iconName,title,description})=>{
  const item=el('li'),copy=el('span');
  item.innerHTML=icon(iconName);copy.append(el('strong','',title),el('small','',description));item.append(copy);
  return item;
 }));
}
let renderedChangelogVersion='';
function setOlderChangelog(expanded){
 const older=$('olderChangelog'),button=$('toggleChangelog');older.classList.toggle('expanded',expanded);
 older.inert=!expanded;older.setAttribute('aria-hidden',String(!expanded));button.setAttribute('aria-expanded',String(expanded));button.querySelector('span').textContent=expanded?'See less':'See more';
}
$('toggleChangelog').onclick=()=>setOlderChangelog($('toggleChangelog').getAttribute('aria-expanded')!=='true');
function renderChangelog(){
 const version=installedVersion();if(renderedChangelogVersion===version)return;
 const entries=releaseHistoryThrough(version);
 const articles=entries.map(release=>{
  const article=el('article','changelog-release'),heading=el('h5','',releaseHeading(release)),date=el('time','muted',new Date(release.date+'T12:00:00Z').toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})),list=el('ul');
  date.dateTime=release.date;renderReleaseNotes(list,release);article.append(heading,date,list);return article;
 });
 $('changelogEntries').replaceChildren(...articles.slice(0,1));
 $('olderChangelogEntries').replaceChildren(...articles.slice(1));
 $('toggleChangelog').hidden=articles.length<2;setOlderChangelog(false);
 renderedChangelogVersion=version;
}
let startupReady=false;
function installedVersion(){return nativeConfig().version||'0.37.0';}
function showWhatsNew(){
 if(!state||$('whatsNewDialog').open)return;
 $('whatsNewVersion').textContent='Version '+installedVersion();renderWhatsNew(installedVersion());$('whatsNewDialog').showModal();
 if(state.prefs.whatsNewVersion!==installedVersion()){state.prefs.whatsNewVersion=installedVersion();persist().catch(()=>{});}
}
function maybeShowWhatsNew(){
 if(!startupReady||!nativeAvailable()||!state||!foreground()||document.querySelector('dialog[open]'))return;
 if(state.prefs.whatsNewVersion!==installedVersion())showWhatsNew();
}
$('whatsNewButton').onclick=showWhatsNew;
for(const d of document.querySelectorAll('dialog:not(#whatsNewDialog)'))d.addEventListener('close',()=>queueMicrotask(maybeShowWhatsNew));
window.mementoUpdateStatus=(message,busy)=>{
 const bar=$('updateProgress'),match=String(message).match(/\s*[·]\s*(\d{1,3})%$/),downloading=!!busy&&/^(Downloading|Retrying download|Verifying|Saving and installing)/i.test(message);
 bar.hidden=!downloading;
 if(downloading){
  const progress=match?Math.min(100,Number(match[1])):/^(Verifying|Saving and installing)/i.test(message)?100:Number(bar.getAttribute('aria-valuenow')||0);
  const end=320*progress/100,start=progress===0?0:Math.min(320,end+7);
  $('updateProgressFill').setAttribute('width',String(end));$('updateTrackStart').setAttribute('x',String(start));
  bar.style.setProperty('--download-end',end+'px');bar.style.setProperty('--download-track-start',start+'px');bar.setAttribute('aria-valuenow',String(progress));
 }else{bar.removeAttribute('aria-valuenow');bar.style.setProperty('--download-end','0px');bar.style.setProperty('--download-track-start','0px');}
 $('updateStatus').textContent=message;
 $('checkUpdate').disabled=!!busy;
};
// A launch check only fetches release metadata. Download requires the Update action.
let updateCheckStarted=false,pendingUpdateVersion='',updateOfferTimer=0,updateFadeTimer=0,updateDragging=false;
const updateBanner=$('updateBanner');
function resetOfferMotion(){
 clearTimeout(updateFadeTimer);updateFadeTimer=0;updateDragging=false;updateBanner.classList.remove('dismissing','dragging');
 updateBanner.style.removeProperty('--offer-x');
}
function maybeOfferUpdate(){
 const visible=!!pendingUpdateVersion&&foreground()&&!document.querySelector('dialog[open]');
 if(!visible){clearTimeout(updateOfferTimer);updateOfferTimer=0;resetOfferMotion();updateBanner.hidden=true;}
 else{
  updateBanner.hidden=false;$('updateBannerVersion').textContent='Version '+pendingUpdateVersion;
  if(!updateOfferTimer&&!updateFadeTimer&&!updateDragging)updateOfferTimer=setTimeout(()=>{updateOfferTimer=0;fadeUpdateOffer();},3000);
 }
 publishNativeList();
}
window.mementoUpdateAvailable=version=>{
 if(typeof version!=='string'||!/^\d{1,5}(?:\.\d{1,5}){1,3}$/.test(version))return;
 pendingUpdateVersion=version;maybeOfferUpdate();
};
function dismissUpdateOffer(){pendingUpdateVersion='';maybeOfferUpdate();}
function fadeUpdateOffer(direction=0){
 if(!pendingUpdateVersion)return;
 clearTimeout(updateOfferTimer);updateOfferTimer=0;
 if(nativeListEligible()||reducedMotion.matches){dismissUpdateOffer();return;}
 updateBanner.classList.remove('dragging');updateBanner.classList.add('dismissing');
 if(direction)updateBanner.style.setProperty('--offer-x',direction*window.innerWidth+'px');
 updateFadeTimer=setTimeout(dismissUpdateOffer,220);
}
async function acceptUpdateOffer(){
 if(!pendingUpdateVersion||!await flushDraft())return;
 dismissUpdateOffer();showSettings();openSettingsPage('about');$('checkUpdate').click();
}
$('updateBannerAction').onclick=acceptUpdateOffer;
$('dismissUpdateBanner').onclick=()=>fadeUpdateOffer();
if(androidHost){
 let gesture=null,suppressClick=false;
 updateBanner.addEventListener('pointerdown',e=>{if(e.pointerType!=='touch'||!e.isPrimary||updateFadeTimer)return;gesture={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0};suppressClick=false;clearTimeout(updateOfferTimer);updateOfferTimer=0;updateDragging=true;});
 updateBanner.addEventListener('pointermove',e=>{if(!gesture||e.pointerId!==gesture.id)return;const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;if(!suppressClick&&Math.abs(dx)>12&&Math.abs(dx)>Math.abs(dy)){suppressClick=true;updateBanner.setPointerCapture(e.pointerId);updateBanner.classList.add('dragging');}if(suppressClick){gesture.dx=dx;updateBanner.style.setProperty('--offer-x',dx+'px');}});
 const end=(e,cancel=false)=>{if(!gesture||gesture.id!==e.pointerId)return;const dx=gesture.dx;gesture=null;updateDragging=false;
  if(!cancel&&Math.abs(dx)>Math.min(100,updateBanner.offsetWidth*.3)){fadeUpdateOffer(Math.sign(dx));return;}
  updateBanner.classList.remove('dragging');updateBanner.style.removeProperty('--offer-x');maybeOfferUpdate();
 };
 updateBanner.addEventListener('pointerup',end);updateBanner.addEventListener('pointercancel',e=>end(e,true));
 updateBanner.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopImmediatePropagation();suppressClick=false;}},true);
}
for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>queueMicrotask(maybeOfferUpdate));
function startAutomaticUpdateCheck(){
 if(updateCheckStarted||!startupReady||!foreground()||!nativeAvailable()||typeof window.MementoNative.checkUpdateAvailability!=='function')return;
 updateCheckStarted=true;
 try{window.MementoNative.checkUpdateAvailability();}catch{}
}

$('checkUpdate').onclick=()=>{if(!nativeAvailable()||typeof window.MementoNative.checkForUpdates!=='function')return;dismissUpdateOffer();window.mementoUpdateStatus('Checking for updates…',true);try{window.MementoNative.checkForUpdates();}catch{window.mementoUpdateStatus('Could not check for updates.',false);}};
// Keep the existing settings inputs as canonical selects and change handlers; reuse the existing origin-aware
// menu, with a single visible trigger and no native OS selection dialog.
const settingsDropdowns=new Map();
function renderThemeSegments(){
 const selected=$('mode').value,group=$('modeChoices');
 group.dataset.selected=selected;
 for(const button of group.querySelectorAll('[data-mode]'))button.setAttribute('aria-pressed',String(button.dataset.mode===selected));
}
$('modeChoices').addEventListener('click',e=>{
 const button=e.target.closest('[data-mode]');if(!button)return;
 if($('mode').value===button.dataset.mode)return;
 $('mode').value=button.dataset.mode;$('mode').dispatchEvent(new Event('change',{bubbles:true}));
});
function renderSettingsChoices(){
 renderThemeSegments();
 for(const select of settings.querySelectorAll('select')){
  if(select.id==='mode')continue;
  let trigger=settingsDropdowns.get(select);
  if(!trigger){
   const groupId={color:'colorChoices',appLockDelay:'lockChoices'}[select.id];
   const group=groupId?$(groupId):null;
   trigger=el('button','settings-dropdown');trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');
   const label=select.getAttribute('aria-label')||select.closest('label')?.firstChild?.textContent?.trim()||select.id;
   trigger.setAttribute('aria-label',label);
   trigger.append(el('span','dropdown-value'));trigger.insertAdjacentHTML('beforeend',icon('chevron'));
   select.hidden=true;if(group){group.replaceChildren(trigger);}else select.after(trigger);
   settingsDropdowns.set(select,trigger);
   trigger.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    if(select.disabled)return;
    const available=[...select.options].filter(o=>!o.hidden&&!o.disabled);
    showMenu(label,available.map(option=>[option.textContent,()=>{
     select.value=option.value;select.dispatchEvent(new Event('change',{bubbles:true}));renderSettingsChoices();trigger.focus({preventScroll:true});
    },false,'',option.value===select.value]),false,trigger);
   };
   select.addEventListener('change',renderSettingsChoices);
  }
  trigger.querySelector('.dropdown-value').textContent=select.selectedOptions[0]?.textContent||'Choose';
  trigger.disabled=select.disabled;trigger.setAttribute('aria-label',(select.getAttribute('aria-label')||select.closest('label')?.firstChild?.textContent?.trim()||select.id)+': '+trigger.querySelector('.dropdown-value').textContent);
 }
}
$('developerWebsite').onclick=e=>{if(nativeAvailable()&&window.MementoNative.openNoteLink){e.preventDefault();window.MementoNative.openNoteLink('https://ykimran.github.io');}};
let settingsPage='',settingsHome=null,settingsDetail=null,settingsPageTimer=0;
const settingsContent=settings.querySelector('.settings-content');
const settingsBack=settings.querySelector('.settings-back');
if(androidHost){
 const header=settings.querySelector('.settings-header'),homeHeader=header.cloneNode(true);
 homeHeader.querySelector('h2').id='settingsHomeTitle';
 const back=homeHeader.querySelector('button');back.classList.add('settings-home-back');settingsBack.classList.remove('settings-back');settingsBack.classList.add('settings-detail-back');
 back.removeAttribute('data-close');back.onclick=()=>settings.close();settingsBack.removeAttribute('autofocus');
 const homeContent=el('div','settings-content');homeContent.append($('settingsMenu'));
 settingsHome=el('div','settings-page settings-home-page');settingsHome.append(homeHeader,homeContent);
 settingsDetail=el('div','settings-page settings-detail-page');settingsDetail.append(header,settingsContent);settingsDetail.inert=true;
 settings.append(settingsHome,settingsDetail);settings.setAttribute('aria-labelledby','settingsHomeTitle');settings.dataset.detailOpen='false';
}
function openSettingsPage(page){
 const previous=settingsPage,morph=!settingsHome&&settings.open&&previous!==page&&document.body.dataset.desktop==='true'&&!reducedMotion.matches,oldHeight=morph?settings.getBoundingClientRect().height:0;settingsPage=page;
 clearTimeout(settingsPageTimer);settingsPageTimer=0;
 const title=page?$('settingsMenu').querySelector('[data-page="'+page+'"]').textContent.trim():'Settings';
 for(const row of $('settingsMenu').children){const section=settings.querySelector('[data-settings="'+row.dataset.page+'"]');row.hidden=!!section?.hidden;}
 if(settingsHome){
  settingsHome.inert=!!page;settingsDetail.inert=!page;settings.dataset.detailOpen=String(!!page);
  settingsBack.classList.toggle('settings-back',!!page);settingsHome.querySelector('.settings-home-back').classList.toggle('settings-back',!page);
  settings.setAttribute('aria-labelledby',page?'settingsTitle':'settingsHomeTitle');
  if(page||!previous||!settings.open||reducedMotion.matches){
   settings.dataset.page=page;$('settingsTitle').textContent=title;settingsContent.scrollTop=0;
  }else{
   // Preserve the outgoing content until its reverse slide finishes.
   settingsPageTimer=setTimeout(()=>{settingsPageTimer=0;if(!settingsPage){settings.dataset.page='';$('settingsTitle').textContent='Settings';settingsContent.scrollTop=0;}},440);
  }
  if(settings.open&&page)settingsBack.focus({preventScroll:true});
  else if(settings.open&&previous)settingsHome.querySelector('.settings-home-back').focus({preventScroll:true});
 }else{
  settings.dataset.page=page;$('settingsTitle').textContent=title;$('settingsMenu').hidden=!!page;settingsContent.scrollTop=0;
 }
 if(page==='about'){renderChangelog();setOlderChangelog(false);}
 if(page==='account')updateGoogleAccountEmail(true);
 if(page==='backup'){refreshBackupSettings();void ensureLocalBackupLocation(false);}
 if(page==='editing')renderToolbarPreview();
 if(morph){
  settings.getAnimations().filter(a=>a.id==='settings-morph').forEach(a=>a.cancel());
  const target=settings.getBoundingClientRect().height,zoom=appZoom();
  if(Math.abs(target-oldHeight)>1){const a=settings.animate([{height:oldHeight/zoom+'px'},{height:target/zoom+'px'}],{duration:300,easing:'cubic-bezier(.2,.75,.2,1)'});a.id='settings-morph';}
  settingsContent.animate([{opacity:.35},{opacity:1}],{duration:260,easing:'ease-out'});
 }
}
settings.addEventListener('close',()=>{if(!settings.open&&settingsHome){clearTimeout(settingsPageTimer);settingsPageTimer=0;if(androidHost&&document.activeElement===$('settingsBtn')&&!$('settingsBtn').matches(':focus-visible'))$('settingsBtn').blur();}});
$('settingsMenu').onclick=e=>{const b=e.target.closest('[data-page]');if(b){if(androidHost)b.blur();openSettingsPage(b.dataset.page);}};
settings.addEventListener('cancel',e=>{if(settingsPage){e.preventDefault();openSettingsPage('');}});
$('notePreview').onchange=()=>{state.prefs.preview=$('notePreview').value==='none'?'none':'first-line';save();renderList();};
$('noteStatsMode').onchange=()=>{state.prefs.noteStatsMode=$('noteStatsMode').value;state.prefs.showNoteStats=state.prefs.noteStatsMode!=='hidden';updateNoteStats();save();};
$('markdownToggle').onchange=()=>{state.prefs.markdownShortcuts=$('markdownToggle').checked;save();};
$('listContinueToggle').onchange=()=>{state.prefs.continueLists=$('listContinueToggle').checked;save();};
$('cursorMode').onchange=()=>{state.prefs.cursorMode=$('cursorMode').value;save();};
$('expressiveToggle').onchange=()=>{state.prefs.expressive=$('expressiveToggle').checked;applyTheme();save();};
$('appZoom').oninput=()=>{$('resetZoom').disabled=Number($('appZoom').value)===100;$('zoomValue').textContent=$('appZoom').value+'%';$('zoomPreview').style.fontSize=(16*Number($('appZoom').value)/100)+'px';};
$('appZoom').onchange=()=>{state.prefs.zoom=normalizeZoom(Number($('appZoom').value));applyZoom();save();};
$('resetZoom').onclick=()=>{state.prefs.zoom=100;applyZoom();save();};
$('font').onchange=()=>{state.prefs.font=normalizeFont($('font').value);applyTheme();save();};
$('density').onchange=()=>{state.prefs.density=$('density').value;document.body.dataset.density=state.prefs.density;save();renderList();};
for(const id of ['notepadWebsite','privacyWebsite','sourceWebsite'])$(id).onclick=e=>{if(nativeAvailable()&&window.MementoNative.openNoteLink){e.preventDefault();window.MementoNative.openNoteLink(e.currentTarget.href);}};
$('bugReport').onclick=e=>{
 if(nativeAvailable()&&window.MementoNative.reportBug){e.preventDefault();window.MementoNative.reportBug();return;}
 e.currentTarget.href='mailto:notepad.support@gmail.com?subject='+encodeURIComponent('Notepad – Bug report')+'&body='+encodeURIComponent('Version: '+installedVersion()+'\nPlatform: Web\n\nDescribe the issue:\n');
};
function showSettings(){$('aboutVersion').textContent='Version '+(nativeConfig().version||'0.37.0');if(nativeAvailable()&&typeof window.MementoNative.appLockEnabled==='function'){$('appLockSettings').hidden=false;$('fingerprintPreference').hidden=$('biometricExperiments').hidden=typeof window.MementoNative.customFingerprintEnabled!=='function';if(!$('biometricExperiments').hidden){$('customFingerprintToggle').value=window.MementoNative.customFingerprintEnabled()?'custom':'system';$('biometricPrewarmToggle').checked=window.MementoNative.biometricPrewarmEnabled();}$('appLockToggle').checked=window.MementoNative.appLockEnabled();$('appLockTiming').hidden=!$('appLockToggle').checked;$('appLockDelay').value=window.MementoNative.appLockDelay?.()||'immediate';}if(nativeAvailable()&&typeof window.MementoNative.checkForUpdates==='function'){$('checkUpdate').hidden=false;}if(nativeConfig().lightPalette)$('dynamicOption').hidden=false;if(nativeAvailable()){$('install').hidden=true;$('installHint').hidden=true;}const p=state.prefs;$('noteStatsMode').value=noteStatsMode();$('markdownToggle').checked=p.markdownShortcuts!==false;$('listContinueToggle').checked=p.continueLists!==false;$('cursorMode').value=p.cursorMode||'last';refreshBackupSettings();$('notePreview').value=p.preview==='none'?'none':'first-line';$('font').value=normalizeFont(p.font);$('density').value=p.density||'comfortable';$('color').value=p.color;$('mode').value=p.mode;$('provider').querySelector('option[value=dropbox]').disabled=p.provider!=='dropbox';$('provider').value=p.provider;$('autoSync').checked=p.autoSync;updateCloudPanel();renderSettingsChoices();if(!settings.open){$('syncAdvanced').open=false;settingsContent.scrollTop=0;if(settingsHome){openSettingsPage('');settingsHome.querySelector('.settings-content').scrollTop=0;settings.showModal();}else{settings.showModal();openSettingsPage('');}}}
window.mementoAppLockStatus=(enabled,message)=>{$('appLockToggle').checked=!!enabled;$('appLockToggle').disabled=false;$('appLockTiming').hidden=!enabled;$('appLockDelay').disabled=false;$('appLockDelay').value=window.MementoNative.appLockDelay?.()||'immediate';$('appLockStatus').textContent=message||'Require device authentication when opening Notepad.';renderSettingsChoices();};
$('customFingerprintToggle').onchange=()=>window.MementoNative?.setCustomFingerprint?.($('customFingerprintToggle').value==='custom');
$('biometricPrewarmToggle').onchange=()=>window.MementoNative?.setBiometricPrewarm?.($('biometricPrewarmToggle').checked);
$('appLockToggle').onchange=()=>{if(!nativeAvailable()||!window.MementoNative.setAppLock)return;$('appLockToggle').disabled=true;window.MementoNative.setAppLock($('appLockToggle').checked);};
$('appLockDelay').onchange=()=>{if(!nativeAvailable()||!window.MementoNative.setAppLockDelay)return;$('appLockDelay').disabled=true;window.MementoNative.setAppLockDelay($('appLockDelay').value);};
$('color').onchange=()=>{state.prefs.color=$('color').value;applyTheme();save();renderSettingsChoices();};$('mode').onchange=()=>{state.prefs.mode=$('mode').value;applyTheme();save();renderSettingsChoices();};
$('amoledToggle').onchange=()=>{state.prefs.amoled=$('amoledToggle').checked;applyTheme();save();};
$('provider').onchange=()=>{clearAuth();resetCloudReceipts();state.prefs.provider=$('provider').value;$('provider').querySelector('option[value=dropbox]').disabled=state.prefs.provider!=='dropbox';save();updateCloudPanel();};
$('clientKey').onchange=()=>{const p=state.prefs.provider;if(p==='none')return;clearAuth();resetCloudReceipts();state.prefs[p]=$('clientKey').value.trim();save();syncUI();};
$('autoSync').onchange=()=>{state.prefs.autoSync=$('autoSync').checked;save();};
function updateCloudPanel(){const p=state.prefs.provider;const cfg=nativeConfig();const nativeReady=nativeAvailable()&&(p==='google'&&cfg.google!==false||p==='dropbox'&&cfg.dropboxKey);$('syncAdvanced').hidden=p==='none'||!!nativeReady;$('keyLabel').hidden=!!nativeReady;$('cloudConfig').hidden=p==='none';$('cloudAdvanced').hidden=p==='none';if(p==='none'){syncUI();return;}$('keyLabel').firstChild.textContent=p==='google'?'Google OAuth client ID':'Dropbox app key';$('clientKey').value=state.prefs[p]||'';const setup=$('cloudSetup');setup.replaceChildren();if(nativeReady){setup.append(el('p','muted',p==='google'?'Use your Android Google account. Drive permission must be granted.':'Use your Dropbox account.'));if(p==='google'){const d=el('details');d.append(el('summary','','One-time developer registration'),el('p','','In Google Cloud, enable Drive API, configure consent and publish the app, or add your email as a test user while testing. Create an Android OAuth client using:'));d.append(el('p','','Package: '+(cfg.packageName||'com.memento.notes')),el('p','','SHA-1: '+(cfg.sha1||'Read the signing certificate fingerprint from the APK.')));const a=el('a','','Google Cloud Console');a.href='https://console.cloud.google.com/apis/credentials';a.target='_blank';a.rel='noopener noreferrer';a.onclick=e=>{e.preventDefault();window.MementoNative.openExternal(a.href);};d.append(a);setup.append(d);}syncUI();return;}if(nativeAvailable()&&p==='google'){setup.append(el('p','muted','Google Drive authorization is not available in this build.'));syncUI();return;}const details=el('details');details.append(el('summary','','One-time account setup'));const p1=el('p','',p==='google'?'Create a Web application OAuth client in Google Cloud Console, enable Drive API, and add your own account as a test user if required. Add this authorized JavaScript origin:':'Create a Scoped access app with App folder access in Dropbox App Console. Enable files.content.read, files.content.write and files.metadata.read. Registration details:');const link=el('a','',p==='google'?'Google Cloud Console':'Dropbox App Console');link.href=p==='google'?'https://console.cloud.google.com/apis/credentials':'https://www.dropbox.com/developers/apps';link.target='_blank';link.rel='noopener noreferrer';if(nativeAvailable())link.onclick=e=>{e.preventDefault();window.MementoNative.openExternal(link.href);};const address=el('p','',p==='google'?location.origin:nativeAvailable()?'Native fallback: no redirect URI is needed.':redirectUri());details.append(p1,address,link,el('p','','Paste the app ID/key above (not a secret), then connect. Use the same app ID and account on your other devices.'));setup.append(details);if(p==='google'&&!nativeAvailable())loadGoogle().catch(()=>{});syncUI();}
function resetCloudReceipts(){
 if(!state)return;try{localStorage.removeItem(interruptedSyncKey);}catch{}cloudSessionEpoch++;recoveryDirectory=null;clearPreparedRecoveries();snapshotCache.clear();snapshotCacheEpoch=-1;clearGoogleEmailCache();state.prefs.cloudReceipts={};state.lastSync={};state.syncBases={};syncFailed=false;if(state.prefs.backups?.cloud)setBackupPrefs('cloud',{enabled:false,last:0,checked:0,digest:''});
}
// Device-local account metadata; stays out of notes, backups and cloud snapshots.
const GOOGLE_EMAIL_CACHE='notepad.google.email.v1';
let googleEmailLookup=null;
function clearGoogleEmailCache(){
 googleEmailLookup=null;
 try{localStorage.removeItem(GOOGLE_EMAIL_CACHE);}catch{}
}
function readGoogleEmailCache(key){
 try{
  const entry=JSON.parse(localStorage.getItem(GOOGLE_EMAIL_CACHE)||'null');
  if(entry?.key===key&&typeof entry.email==='string'&&entry.email.length<=320&&entry.email.includes('@'))return entry.email;
  if(entry)localStorage.removeItem(GOOGLE_EMAIL_CACHE);
 }catch{}
 return '';
}
function saveGoogleEmailCache(key,email){
 try{localStorage.setItem(GOOGLE_EMAIL_CACHE,JSON.stringify({key,email}));}catch{}
}
function updateGoogleAccountEmail(force=false){
 const label=$('accountEmail'),text=$('accountEmailText'),check=$('accountEmailCheck'),retry=$('accountEmailRetry');
 if(!state||state.prefs.provider!=='google'||reauthorizationRequired()||!(connected('google')||hasStoredAuth('google'))){
  // On desktop, credential restoration is asynchronous; don't erase the cache merely
  // because the stored authorization hasn't been restored yet.
  if(state&&(state.prefs.provider!=='google'||reauthorizationRequired()))clearGoogleEmailCache();
  else googleEmailLookup=null;
  text.textContent='';check.toggleAttribute('hidden',true);label.hidden=true;retry.hidden=true;return;
 }
 const key=state.prefs.google,epoch=cloudSessionEpoch;
 if(!googleEmailLookup||googleEmailLookup.key!==key||googleEmailLookup.epoch!==epoch)googleEmailLookup={key,epoch,email:readGoogleEmailCache(key),pending:false,lastAttempt:0,failed:false};
 const lookup=googleEmailLookup,visible=settings.open&&settingsPage==='account';
 const render=()=>{
  label.hidden=false;
  check.toggleAttribute('hidden',!lookup.email);
  text.textContent=lookup.email||(lookup.pending?'Finding connected account…':!navigator.onLine?'Account email unavailable offline':lookup.failed?'Could not retrieve account email.':'Finding connected account…');
  retry.hidden=!!lookup.email||lookup.pending||!lookup.failed||!navigator.onLine;
 };
 render();
 if(lookup.email||lookup.pending||!foreground()||!navigator.onLine||(!connected('google')&&(!visible||busy))||(!force&&Date.now()-lookup.lastAttempt<15000))return;
 lookup.pending=true;lookup.failed=false;lookup.lastAttempt=Date.now();render();
 const current=()=>lookup===googleEmailLookup&&epoch===cloudSessionEpoch&&state.prefs.provider==='google'&&state.prefs.google===key&&!reauthorizationRequired();
 void (async()=>{
  try{
   if(!connected('google'))await refreshNativeAuth('google',key);
   if(!current())return;
   const email=await cloudAccountEmail();
   if(!current())return;
   lookup.email=email;
   lookup.failed=!email;
   if(email)saveGoogleEmailCache(key,email);
  }catch{lookup.failed=true;}finally{
   lookup.pending=false;
   if(current())render();
   else if(lookup===googleEmailLookup){text.textContent='';check.toggleAttribute('hidden',true);label.hidden=true;retry.hidden=true;}
  }
 })();
}
$('accountEmailRetry').onclick=()=>updateGoogleAccountEmail(true);
function renderCloudBadge(badge,text,value,success=false){
 const b=$(badge),t=$(text);if(t.textContent!==value)t.textContent=value;
 b.hidden=!value;b.querySelector('.sync-ok').toggleAttribute('hidden',!success);
}
function syncBadgeState(confirmed,p,available){
 if(storageError)return ['Save failed',false];
 if(p==='none')return ['',false];
 if(syncFailed)return ['Sync failed',false];
 if(confirmed)return ['Synced',true];
 if(busy)return ['Syncing…',false];
 if(!available)return ['Cloud disconnected',false];
 return ['Sync pending',false];
}
function updateEditorSync(){
 if(!state||!selected){renderCloudBadge('editorSyncBadge','saveState','');return;}
 const p=state.prefs.provider,available=connected(p)||hasStoredAuth(p),receipt=state.prefs.cloudReceipts?.[p];
 const confirmed=available&&!dirty&&!pendingSecureEdits&&receiptContains(receipt,state.prefs[p],selected);
 const [value,success]=syncBadgeState(confirmed,p,available);
 renderCloudBadge('editorSyncBadge','saveState',value,success);
}
function updateFolderSync(){
 const p=state.prefs.provider,available=connected(p)||hasStoredAuth(p),receipt=state.prefs.cloudReceipts?.[p];
 const [value,success]=syncBadgeState(available&&!dirty&&!pendingSecureEdits&&receiptMatches(receipt,state.prefs[p],state.records),p,available);
 renderCloudBadge('folderSyncBadge','syncMini',value,success);
}
function syncUI(message){if(!state)return;const p=state.prefs.provider,ok=connected(p),saved=hasStoredAuth(p),reconnect=reauthorizationRequired(),linked=ok||saved&&!reconnect;$('dropboxCode').hidden=p!=='dropbox'||!pendingDropboxCode()||ok;$('connect').hidden=p==='none'||linked;$('connect').textContent=saved?'Reconnect':'Connect';$('disconnect').hidden=!ok&&!saved;$('syncNow').hidden=!ok&&!saved;$('syncNow').disabled=busy;$('accountBtn').hidden=ok||saved;$('syncStatus').textContent=message||(busy?'Syncing…':p==='none'?'Local storage only':linked?'Connected'+(state.lastSync[p]?' · last sync '+new Date(state.lastSync[p]).toLocaleString():' · ready to sync'):saved?'Reconnect to restore cloud access.':'Not connected. Your notes are still on this device.');$('accountLabel').textContent=p==='none'?'Local account':p==='google'?'Google Drive':'Dropbox';$('accountConnection').textContent=p==='none'?'Notes stay on this device.':linked?'Connected':saved?'Reconnect required':'Not connected';updateGoogleAccountEmail();updateEditorSync();updateFolderSync();updateDesktopRefresh();if(startupReady)scheduleBackupCheck();}
async function connectProvider(){const p=state.prefs.provider,cfg=nativeConfig(),key=nativeAvailable()&&p==='google'?'native-google':nativeAvailable()&&p==='dropbox'&&cfg.dropboxKey?cfg.dropboxKey:$('clientKey').value.trim();if(!key){$('syncAdvanced').hidden=false;$('syncAdvanced').open=true;toast('Complete the account setup below.');return;}try{resetCloudReceipts();state.prefs[p]=key;const saving=persist();if(p==='dropbox')await saving;await authorize(p,key);await saving;syncUI();await sync();}catch(e){syncUI(e.message);toast(e.message);}}
$('connect').onclick=connectProvider;
$('accountBtn').onclick=()=>{settings.close();$('account').showModal();};
$('localAccount').onclick=()=>{clearAuth();resetCloudReceipts();state.prefs.provider='none';state.prefs.accountChosen=true;save();$('account').close();syncUI();toast('Local account ready');};
for(const [id,p] of [['googleAccount','google']])$(id).onclick=()=>{clearAuth();resetCloudReceipts();state.prefs.provider=p;state.prefs.accountChosen=true;save();$('account').close();showSettings();openSettingsPage('account');const c=nativeConfig();if(nativeAvailable()&&(p==='google'&&c.google!==false||p==='dropbox'&&c.dropboxKey)||state.prefs[p])connectProvider();};
$('dropboxCode').onclick=async()=>{const code=prompt('Paste the authorization code shown by Dropbox');if(!code)return;try{await completeDropboxCode(code);syncUI();await sync();}catch(e){toast(e.message);}};
$('disconnect').onclick=()=>{clearAuth();resetCloudReceipts();cancelSyncTimers();persist().catch(()=>{});syncUI();toast('Cloud sync disconnected. Local notes remain.');};$('syncNow').onclick=()=>sync();
let nativeForeground=!(nativeAvailable()&&typeof window.MementoNative.appLocked==="function"&&window.MementoNative.appLocked()),pollTimer=null;
function foreground(){return nativeForeground&&document.visibilityState==='visible';}
function hasStoredAuth(p){
 try{return nativeAvailable()&&p!=='none'&&!!state?.prefs[p]&&!!window.MementoNative.hasStoredAuthorization?.(p)}catch{return false;}
}
function canSync(){const p=state?.prefs.provider;return !!p&&p!=='none'&&!reauthorizationRequired()&&(connected(p)||hasStoredAuth(p));}
function cancelSyncTimers(){clearTimeout(syncTimer);clearTimeout(pollTimer);syncTimer=null;pollTimer=null;}
function schedulePoll(){
 if(pollTimer||!state?.prefs.autoSync||!foreground()||!canSync())return;
 pollTimer=setTimeout(async()=>{pollTimer=null;try{if(foreground()&&state?.prefs.autoSync)await sync();}finally{schedulePoll();}},45_000);
}
function scheduleSync(){
 clearTimeout(syncTimer);syncTimer=null;
 if(!state||!foreground()||!canSync()||(!state.prefs.autoSync&&!interruptedAndroidSync())){cancelSyncTimers();return;}
 syncTimer=setTimeout(()=>{syncTimer=null;if(foreground()&&(state?.prefs.autoSync||interruptedAndroidSync()))sync();},2500);schedulePoll();
}
// Start only at the top of the Android list; preserve the current folder,
 // scroll position and search query. Automatic and manual calls share busy.
let pullSyncGesture=null,pullSyncRunning=false;
const pullSyncThreshold=76,pullSyncList=$('notes'),pullSyncIndicator=$('syncPull');
function showPullSync(distance,running=false){
 if(androidHost&&!nativeListPreview){
  const offset=distance>0?Math.min(distance,pullSyncThreshold*1.5)*.65:running?48:0;
  pullSyncList.classList.toggle('retracting-sync',distance===0);
  pullSyncList.style.setProperty('--sync-pull',offset+'px');
 }
 pullSyncIndicator.hidden=!running&&distance<12;
 pullSyncIndicator.classList.toggle('syncing',running);
 pullSyncIndicator.style.setProperty('--pull-turn',Math.min(1,distance/pullSyncThreshold)*300+'deg');
 $('syncPullLabel').textContent=running?'Syncing…':distance>=pullSyncThreshold?'Release to sync':'Pull to sync';
}
function canPullSync(){
 return androidHost&&!nativeListPreview&&!!state&&$('main').dataset.view==='list'&&!selectionMode&&!navigating&&!document.querySelector('dialog[open]')&&!pullSyncRunning;
}
pullSyncList.addEventListener('touchstart',e=>{
 if(!canPullSync()||e.touches.length!==1||pullSyncList.scrollTop>2)return;
 const t=e.touches[0];pullSyncGesture={id:t.identifier,x:t.clientX,y:t.clientY,distance:0};
},{passive:true});
pullSyncList.addEventListener('touchmove',e=>{
 const g=pullSyncGesture;if(!g)return;
 const t=e.touches[0];if(!canPullSync()||e.touches.length!==1||t.identifier!==g.id||pullSyncList.scrollTop>2||Math.abs(t.clientX-g.x)>Math.abs(t.clientY-g.y)+8){pullSyncGesture=null;showPullSync(0);return;}
 g.distance=Math.max(0,t.clientY-g.y);showPullSync(g.distance);
},{passive:true});
function updateDesktopRefresh(){
 const button=$('desktopRefresh');if(!button)return;
 const running=busy||pullSyncRunning;button.disabled=running;button.classList.toggle('syncing',running);button.setAttribute('aria-busy',String(running));
}
const desktopRefreshButton=$('desktopRefresh');if(desktopRefreshButton)desktopRefreshButton.onclick=()=>{if(state)void runPullSync(false);};
async function runPullSync(showIndicator=true){
 if(pullSyncRunning||busy){showPullSync(0);toast('Sync is already running.');return;}
 if(!navigator.onLine){showPullSync(0);toast('Offline. Your local notes are safe.');return;}
 if(!canSync()){showPullSync(0);toast('Connect your cloud account in Settings to sync.');return;}
 const p=state.prefs.provider,previous=state.lastSync[p];
 pullSyncRunning=true;if(showIndicator){showPullSync(0,true);toast('Syncing…',2000);}updateDesktopRefresh();publishNativeList();
 try{await sync();if(state.prefs.provider===p&&state.lastSync[p]!==previous&&!syncFailed)toast('Synced successfully.');}
 finally{pullSyncRunning=false;showPullSync(0);updateDesktopRefresh();publishNativeList();}
}
pullSyncList.addEventListener('touchend',()=>{const g=pullSyncGesture;pullSyncGesture=null;if(g&&g.distance>=pullSyncThreshold&&canPullSync())void runPullSync();else if(!pullSyncRunning)showPullSync(0);},{passive:true});
pullSyncList.addEventListener('touchcancel',()=>{pullSyncGesture=null;if(!pullSyncRunning)showPullSync(0);},{passive:true});
let snapshotCache=new Map(),snapshotCacheEpoch=-1;
const interruptedSyncKey='notepad.interrupted-sync.v1';
function androidSyncTransfer(p,key,active,keep=false){
 if(typeof window==='undefined'||!window.MementoNative?.setSyncTransferActive)return;
 try{
  if(active)localStorage.setItem(interruptedSyncKey,JSON.stringify([p,key]));
  else if(!keep&&localStorage.getItem(interruptedSyncKey)===JSON.stringify([p,key]))localStorage.removeItem(interruptedSyncKey);
 }catch{}
 try{window.MementoNative.setSyncTransferActive(active);}catch{}
}
function interruptedAndroidSync(){
 try{return typeof window!=='undefined'&&!!window.MementoNative?.setSyncTransferActive&&localStorage.getItem(interruptedSyncKey)===JSON.stringify([state.prefs.provider,state.prefs[state.prefs.provider]]);}catch{return false;}
}
async function snapshotDigest(value){
 const bytes=new TextEncoder().encode(JSON.stringify(value));
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function fetchSyncSnapshots(p,files,accountEpoch,verify,device){
 if(snapshotCacheEpoch!==accountEpoch){snapshotCache.clear();snapshotCacheEpoch=accountEpoch;}
 const next=new Map(),all=files.filter(isNoteSnapshot),results=[];
 for(let at=0;at<all.length;){
  verify();
  // Large snapshots are read individually to limit peak memory on Android.
  const group=[all[at++]];let bytes=group[0].size||Infinity;
  while(group.length<3&&at<all.length&&bytes+(all[at].size||Infinity)<=12_000_000){bytes+=all[at].size;group.push(all[at++]);}
  const batch=await Promise.allSettled(group.map(async file=>{
   const cached=snapshotCache.get(file.id);
   // The revision was already merged and saved by a completed sync. Keep
   // metadata only, never additional in-memory copies of note contents.
   if(file.revision&&cached?.revision===file.revision&&cached.name===file.name)return {file,...cached};
   const raw=await cloudRead(p,file);verify();
   const records=safeRecords(raw),digest=file.name==='memento-v1-'+device+'.json'?await snapshotDigest(raw.records):null;
   return {file,name:file.name,revision:file.revision,records,digest};
  }));
  verify();
  for(const result of batch){
   if(result.status==='rejected')throw result.reason;
   const item=result.value;results.push(item);
   if(item.revision)next.set(item.file.id,{name:item.name,revision:item.revision,digest:item.digest});
  }
 }
 return {results,next};
}
async function sync(){
 // Only start new work in the foreground; once started, finish the same account's
 // transaction even when the user switches apps. Account/session checks remain.
 if(!state||busy||backupBusy||backupRestoring||exportBusy||!navigator.onLine||!foreground())return;
 const p=state.prefs.provider,key=state.prefs[p],accountEpoch=cloudSessionEpoch;
 if(p==='none')return;busy=true;syncFailed=false;syncUI();
 androidSyncTransfer(p,key,true);
 try{
  if(!connected(p)&&hasStoredAuth(p))await refreshNativeAuth(p,key);
  if(!connected(p))return;
  const verify=()=>{if(accountEpoch!==cloudSessionEpoch||state.prefs.provider!==p||state.prefs[p]!==key||reauthorizationRequired())throw Error('Cloud account changed. Sync canceled.');};
  verify();if(!await flushDraft())throw Error('Note could not be saved.');await queue;verify();
  const files=await cloudList(p,true);let remote={};
  const observed=await fetchSyncSnapshots(p,files,accountEpoch,verify,state.device),incoming=observed.results;
  for(const item of incoming){verify();if(item.records)remote=mergeRecords(remote,item.records);}
  verify();if(!await flushDraft())throw Error('Note could not be saved.');
  const previousLocks=nativeAccountRecovery()?new Set(allNotes().filter(n=>n.value.lock?.account).map(n=>n.id+':'+n.value.lock.salt)):null;
  const current=selected,grant=folderGrant,grantHeads=grant?JSON.stringify(state.records[grant]?.heads.map(h=>h.rev)):null;
  state.records=mergeRecords(state.records,remote);migrateFolderLocks(state);pruneSyncHistory(state);autoResolveNotes(state,mergeBodyBlocks,selected?.id);reconcileNoteProtection();
  if(previousLocks&&foreground())void prepareSyncedRecovery(p,key,accountEpoch,files,allNotes().filter(n=>n.value.lock?.account&&!previousLocks.has(n.id+':'+n.value.lock.salt))).catch(()=>{});
  if(grant&&grantHeads!==JSON.stringify(state.records[grant]?.heads.map(h=>h.rev)))folderGrant=null;
  if(!folderAccess(folder)||!folderAccess(folderTrash)||!folderAccess(draft?.folder)){clearEditor();folder='all';folderTrash=null;folderGrant=null;clearSelection();$('search').value='';view('list');}
  renderFolders();renderList();
  await persist();
  if(current&&selected===current){const head=findHead();if(head){updateConflictNotice(head.id,head.conflict);}else if(!dirty){clearEditor();view('list');toast('Note updated on another device. Reopen to see the latest.');}}
  renderFolders();renderList();verify();
  // Recovery keys are separate account-scoped files, never embedded in note snapshots/exports.
  if(nativeAccountRecovery()){
   const known=new Set(files.map(f=>f.name));
   for(const n of allNotes()){
    if(!n.value.lock)continue;verify();const salt=n.value.lock.salt,name=recoveryName(salt);
    if(known.has(name)||!window.MementoNative.hasNoteRecovery(n.id,salt))continue;
    const token=window.MementoNative.noteRecoveryForSync(n.id,salt);
    if(!isRecoveryKey(token))throw Error('Could not read a local recovery key.');
    await cloudWriteRecovery(p,salt,token,files);known.add(name);
   }
  }
  verify();const data=structuredClone(snapshot(state)),receipt=cloudReceipt(data.records,key);const own=incoming.find(item=>item.file.name==='memento-v1-'+state.device+'.json');
  if(!own||own.digest!==await snapshotDigest(data.records)){verify();await cloudWrite(p,state.device,data,files);if(own)observed.next.delete(own.file.id);}
  verify();state.prefs.cloudReceipts={...state.prefs.cloudReceipts,[p]:receipt};state.lastSync[p]=Date.now();rememberSyncBases(state,data.records);await persist();verify();snapshotCache=observed.next;busy=false;syncUI('Synced successfully.');
 }catch(e){busy=false;syncFailed=accountEpoch===cloudSessionEpoch;if(syncFailed){syncUI('Sync failed: '+e.message);if(foreground())toast('Sync failed. Your local notes are safe.');}else syncUI();}
 finally{androidSyncTransfer(p,key,false,syncFailed&&!foreground()&&accountEpoch===cloudSessionEpoch);if(busy){busy=false;syncUI();}schedulePoll();scheduleBackupCheck();}
}
let importingShare=false;
async function importPendingShare(){
 if(importingShare||!startupReady||!state||!foreground()||navigating||document.querySelector('dialog[open]')||!nativeAvailable()||!window.MementoNative.peekShare)return;
 let data;try{data=JSON.parse(window.MementoNative.peekShare()||'null');}catch{return;}if(!data)return;
 importingShare=true;navigating=true;
 try{
  if(!await flushDraft()||!foreground())return;
  const id=data.id;if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id))return;
  if(!state.records[id]){
   const body=el('div');body.textContent=String(data.text||'');
   const v={title:'',body:body.innerHTML.replace(/\r?\n/g,'<br>'),folder:'',pinned:false,deleted:false,trashed:false,attachments:data.attachment?[data.attachment]:[]};
   const validated=validateSnapshot({schema:1,records:{[id]:{kind:'note',heads:[{rev:uid(),updated:Date.now(),clock:{[state.device]:1},value:v}]}}}).records[id].heads[0].value;
   edit(state,'note',id,validated);
  }
  await persist();window.MementoNative.acknowledgeShare(id);scheduleSync();
  if(!foreground())return;
  clearSelection();folder='all';folderGrant=null;folderTrash=null;$('search').value='';clearEditor();renderFolders();renderList();
  const n=listVersions(state,'note').find(n=>n.id===id);if(n)showEditor(n,n.value);
  toast('Shared content saved');
 }catch(e){toast('Could not save shared content. Try again.');}
 finally{importingShare=false;navigating=false;}
}
window.mementoShareReady=()=>importPendingShare();
for(const d of document.querySelectorAll('dialog'))d.addEventListener('close',()=>queueMicrotask(importPendingShare));
window.mementoForeground=active=>{nativeForeground=!!active;if(!active){clearPreparedRecoveries();dismissNativeMenu();cancelSyncTimers();if(state&&!pickingAttachment&&!nativeUnlockRequest){if(!relockFolder()&&unlocked&&!navigating){dismissEditorOverlays();$('editing').hidden=true;void leaveEditor('list');}}}else if(state){updateGoogleAccountEmail();scheduleSync();maybeShowWhatsNew();maybeOfferUpdate();startAutomaticUpdateCheck();importPendingShare();scheduleBackupCheck();}};
window.addEventListener('online',()=>{if(state){syncUI();scheduleSync();scheduleBackupCheck();}});
window.addEventListener('offline',()=>{if(state)syncUI();});
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState==='hidden'){
  clearPreparedRecoveries();
  if(!pickingAttachment&&relockFolder()){cancelSyncTimers();return;}
  closePhoto();
  cancelSyncTimers();
  if(unlocked&&!pickingAttachment&&!navigating){dismissEditorOverlays();$('editing').hidden=true;leaveEditor('list').then(()=>{if(selected&&unlocked&&document.visibilityState==='visible')$('editing').hidden=false;});}else commitDraft();
 }else{if(selected&&unlocked)$('editing').hidden=false;pickingAttachment=false;scheduleSync();maybeShowWhatsNew();scheduleBackupCheck();}
});
async function authorizeFolderExport(){return !allFolders().some(f=>folderLocked(f.id))&&!(state.prefs.lockedFolders||[]).length||await authenticateFolder('export');}
async function downloadBlob(blob,name){if(nativeAvailable()){try{const id=window.MementoNative.beginExport(name,blob.type||'application/octet-stream');if(!id)throw Error('Cannot create temporary file');for(let o=0;o<blob.size;o+=196608){const arr=new Uint8Array(await blob.slice(o,o+196608).arrayBuffer());let binary='';for(let i=0;i<arr.length;i+=8192)binary+=String.fromCharCode(...arr.subarray(i,i+8192));if(!window.MementoNative.appendExport(id,btoa(binary)))throw Error('Cannot write backup');}window.MementoNative.finishExport(id);toast('Choose where to save your file');}catch(e){toast('Export failed: '+e.message);}return;}const url=URL.createObjectURL(blob);downloadData(url,name);setTimeout(()=>URL.revokeObjectURL(url),10000);}
// Export a separate plaintext snapshot only after explicit consent and successful authentication.
let exportBusy=false;
async function preparePortableExport(){
 if(!await flushDraft())return null;await queue;
 if(hasPendingNoteProtection(state))throw Error('Unlock conflicting protected notes before exporting.');
 if(!await confirmAction('Export unencrypted notes?','This file includes note contents and attachments, including decrypted encrypted notes. Anyone with access to the file can read them. Keep it private.','Export'))return null;
 if(!await authorizeFolderExport())return null;
 const copy={records:structuredClone(state.records)};
 for(const [id,record] of Object.entries(copy.records)){
  if(record.kind!=='note')continue;
  for(const head of record.heads){
   if(!head.value.lock)continue;
   if(head.value.deleted){delete head.value.lock;continue;}
   const opened=await openLockedNote({id,rev:head.rev,value:head.value});
   if(!opened||!foreground())return null;
   head.value=opened.value;delete head.value.lock;
  }
 }
 return foreground()?copy:null;
}
async function exportPortable(markdown){
 if(exportBusy||backupBusy||backupRestoring||navigating||busy){toast('Please wait for the current operation to finish.');return;}
 exportBusy=true;navigating=true;
 try{
  const copy=await preparePortableExport();if(!copy)return;
  const date=new Date().toISOString().slice(0,10);
  const blob=markdown?createMarkdownArchive(copy,snapshot,listVersions,noteTitle):new Blob([JSON.stringify(snapshot(copy))],{type:'application/json'});
  await downloadBlob(blob,markdown?'memento-markdown-'+date+'.zip':'memento-backup-'+date+'.json');
 }catch(e){toast('Export failed: '+e.message);}
 finally{exportBusy=false;navigating=false;scheduleSync();}
}
$('exportZip').onclick=()=>exportPortable(true);
$('export').onclick=()=>exportPortable(false);
function showExportInfo(zip){
 const d=$('confirmAction');if(d.open)return;
 $('confirmActionTitle').textContent=zip?'Markdown archive (.zip)':'Notepad backup (.json)';
 const msg=$('confirmActionMessage');msg.replaceChildren();
 const heading=label=>msg.append(el('strong','export-info-heading',label));
 const list=items=>{const ul=el('ul','export-info-list');for(const item of items)ul.append(el('li','',item));msg.append(ul);};
 heading("What's included");
 list(zip?['Markdown notes organized by folder','Images and attachments','Notepad JSON restore file']:['Notes, full formatting, folders','Images, attachments, dates and pinned notes','Trash and revision metadata']);
 heading(zip?'Compatible apps':'Restore & migration');
 list(zip?['Obsidian — extract and open as a vault','Joplin / Notion — import Markdown','Standard Notes — conversion may be needed']:['Notepad — Import or merge notes','Other apps — conversion usually required']);
 msg.append(el('div','export-info-warning','Privacy: locked notes are decrypted only after authentication. Keep exported files private. Formatting and metadata support varies by app.'));
 $('confirmActionCancel').hidden=true;$('confirmActionAccept').textContent='Done';
 $('confirmActionAccept').onclick=()=>d.close();d.showModal();$('confirmActionAccept').focus();
}
$('exportInfo').onclick=()=>showExportInfo(false);
$('exportZipInfo').onclick=()=>showExportInfo(true);
$('import').onclick=()=>$('importFile').click();
$('importFile').onchange=async()=>{
 const f=$('importFile').files[0];$('importFile').value='';if(!f)return;
 try{
  const isZip=f.name.toLowerCase().endsWith('.zip');if(!isZip&&f.size>60_000_000)throw Error('Backup exceeds 60 MB');
  let raw,markdownImport=false;
  if(isZip){const entries=await readZip(f);if(entries.has('memento-backup.json'))raw=JSON.parse(new TextDecoder().decode(entries.get('memento-backup.json')));else{const {importMarkdownVault}=await import('./markdown-import.js');raw=importMarkdownVault(entries);markdownImport=true;}}
  else raw=JSON.parse(await f.text());
  if(raw.schema!==1&&raw.schema!==2){
   if(!Array.isArray(raw.notes)||!Array.isArray(raw.folders))throw Error('Unsupported backup');
   const temp=emptyState(),folders=new Map();for(const name of raw.folders){if(typeof name!=='string')continue;const id=uid();folders.set(name,id);edit(temp,'folder',id,{name:name.slice(0,80),deleted:false});}
   for(const n of raw.notes){if(typeof n.title!=='string'||typeof n.body!=='string')throw Error('Invalid legacy backup');edit(temp,'note',uid(),{title:n.title,body:sanitize(n.body),folder:folders.get(n.folder)||'',pinned:!!n.pinned,trashed:!!n.deleted,deleted:false,attachments:[]});}raw=snapshot(temp);
  }
  await confirmRestore(raw,!markdownImport);
 }catch(e){toast('Import failed: '+e.message);}
};
// Automatic backups are opt-in, due on foreground/startup, and never install a background service.
let backupLocation={id:'',label:''};
let backupBusy=false,backupRestoring=false,backupTab='local',backupListGeneration=0,backupCheckTimer=0,backupRetryAt=0;
const backupKinds=['local','cloud'],backupCap=k=>k[0].toUpperCase()+k.slice(1);
function backupPrefs(kind){
 const defaults={enabled:false,days:1,keep:5,last:0};
 const prefs={...defaults,...state?.prefs?.backups?.[kind]};return kind==='cloud'?{...prefs,days:1,keep:7}:prefs;
}
function backupDueBase(kind){const p=backupPrefs(kind);return kind==='cloud'?Math.max(p.last,p.checked||0):p.last;}
function setBackupPrefs(kind,values){
 state.prefs.backups={...state.prefs.backups,[kind]:{...backupPrefs(kind),...values}};
}
function backupGoogleLinked(){return state?.prefs.provider==='google'&&!reauthorizationRequired()&&(connected('google')||hasStoredAuth('google'));}
async function backupGoogleReady(){
 if(!backupGoogleLinked())throw Error('Connect Google Drive in Account & sync first.');
 if(!connected('google'))await refreshNativeAuth('google',state.prefs.google);
 if(!connected('google'))throw Error('Reconnect Google Drive in Account & sync.');
}
function backupLocationSupported(){return typeof window.MementoNative?.chooseBackupLocation==='function'||document.body.dataset.desktop==='true';}
let backupPickerPending=null;
function renderBackupLocation(){
 $('backupLocationActions').hidden=!backupLocationSupported();
 $('backupLocationLabel').textContent=backupLocation.id?backupLocation.label:'No folder selected';
 $('chooseBackupLocation').querySelector('span').textContent=backupLocation.id?'Change folder':'Choose folder';
 $('chooseBackupLocation').disabled=backupBusy||backupRestoring||!!backupPickerPending;
}
window.mementoBackupLocationChanged=location=>{
 backupLocation=location||{id:'',label:''};
 const done=backupPickerPending;backupPickerPending=null;renderBackupLocation();
 if(done)done(!!backupLocation.id);
};
async function readBackupLocation(){
 try{
  if(typeof window.MementoNative?.getBackupLocation==='function')backupLocation=JSON.parse(window.MementoNative.getBackupLocation());
  else if(document.body.dataset.desktop==='true')backupLocation=await window.__TAURI__.core.invoke('desktop_backup_location');
 }catch{backupLocation={id:'',label:''};}
 renderBackupLocation();return backupLocation;
}
async function chooseBackupFolder(){
 if(!backupLocationSupported()||backupPickerPending)return false;
 try{
  if(window.MementoNative?.chooseBackupLocation){
   return await new Promise(resolve=>{backupPickerPending=resolve;renderBackupLocation();window.MementoNative.chooseBackupLocation();});
  }
  if(document.body.dataset.desktop==='true'){window.mementoBackupLocationChanged(await window.__TAURI__.core.invoke('desktop_choose_backup_location'));return !!backupLocation.id;}
 }catch(e){backupPickerPending=null;renderBackupLocation();toast('Could not choose folder: '+e.message);}
 return false;
}
$('chooseBackupLocation').onclick=async()=>{await chooseBackupFolder();refreshBackupSettings();};
async function ensureLocalBackupLocation(manual=false){
 if((await readBackupLocation()).id)return true;
 if(manual&&await chooseBackupFolder())return true;
 if(backupPrefs('local').enabled){setBackupPrefs('local',{enabled:false});await persist();}
 refreshBackupSettings();return false;
}
async function mirrorBackup(item,raw){
 const location=await readBackupLocation();if(!location?.id)throw Error('No accessible backup folder selected.');
 const data=new Blob([JSON.stringify(raw)],{type:'application/json'});
 if(window.MementoNative?.finishBackupExport){
  const bridge=window.MementoNative,id=bridge.beginExport(item.name,'application/json');if(!id)throw Error('Could not prepare backup file.');
  for(let o=0;o<data.size;o+=196608){const arr=new Uint8Array(await data.slice(o,o+196608).arrayBuffer());let str='';for(let i=0;i<arr.length;i+=8192)str+=String.fromCharCode(...arr.subarray(i,i+8192));if(!bridge.appendExport(id,btoa(str)))throw Error('Could not write backup file.');}
  if(!bridge.finishBackupExport(id,location.id))throw Error('Could not save backup to the selected folder.');
 }else if(document.body.dataset.desktop==='true'){
  const bytes=new Uint8Array(await data.arrayBuffer());let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  await window.__TAURI__.core.invoke('desktop_write_backup_copy',{name:item.name,location:location.id,data:btoa(binary)});
 }
 await localBackupMarkMirror(item.id,location.id);
}
function refreshBackupSettings(){
 if(!state)return;
 const linked=backupGoogleLinked();$('backupCloudStatus').textContent=linked?'Google Drive · Connected':'Google Drive · Not connected';
 for(const kind of backupKinds){
  const k=backupCap(kind),p=backupPrefs(kind),allowed=kind==='local'?backupLocationSupported():linked;
  $('autoBackup'+k).checked=!!p.enabled;$('autoBackup'+k).disabled=!allowed;
  if(kind==='local'){$('backupOptions'+k).hidden=!p.enabled;$('backupFrequency'+k).value=String(p.days);$('backupRetention'+k).value=String(p.keep);$('backupFrequency'+k).disabled=$('backupRetention'+k).disabled=!allowed;}
  $('backupNow'+k).disabled=!allowed||backupBusy;
  $('lastBackup'+k).textContent='Last backup: '+(p.last?new Date(p.last).toLocaleString():'Never');
 }
 if(settings.open)renderSettingsChoices();renderBackupLocation();
}
async function listBackups(kind){if(kind==='local')return localBackupList();await backupGoogleReady();return backupSort(await cloudBackupList());}
async function removeBackup(kind,id){
 if(kind==='local'){
  const item=(await localBackupList()).find(x=>x.id===id),location=await readBackupLocation();
  if(item?.mirror&&item.mirror===location?.id){
   if(window.MementoNative?.removeBackupCopy&&!window.MementoNative.removeBackupCopy(item.name,item.mirror))throw Error('Could not remove the external backup copy.');
   if(document.body.dataset.desktop==='true')await window.__TAURI__.core.invoke('desktop_remove_backup_copy',{name:item.name,location:item.mirror});
  }
  return localBackupDelete(id);
 }
 await backupGoogleReady();return cloudBackupDelete(id);
}
async function readBackup(kind,id){if(kind==='local')return localBackupRead(id);await backupGoogleReady();return cloudBackupRead(id);}
async function makeBackup(kind,manual=false){
 if(backupBusy||backupRestoring||busy||exportBusy||!state){if(manual)toast('Please wait for the current operation to finish.');return false;}
 if(!manual&&(!foreground()||!backupPrefs(kind).enabled||Date.now()-backupDueBase(kind)<backupPrefs(kind).days*86400000))return false;
 if(kind==='cloud'&&!backupGoogleLinked())return false;
 if(!Object.keys(state.records).length&&!manual)return false;
 backupBusy=true;refreshBackupSettings();
 try{
  if(kind==='local'&&!await ensureLocalBackupLocation(false))return false;
  if(!await flushDraft())throw Error('Save your note before backing up.');
  await queue;
  if(hasPendingNoteProtection(state))throw Error('Unlock conflicting protected notes before creating a backup.');
  const raw=structuredClone(snapshot(state)),p=backupPrefs(kind),epoch=cloudSessionEpoch;
  // Include the actual records, not only revision IDs: protection can be strengthened on the same revision.
  const digest=kind==='cloud'?await snapshotDigest({schema:raw.schema,records:Object.fromEntries(Object.keys(raw.records).sort().map(id=>[id,raw.records[id]]))}):'';
  if(kind==='cloud'&&(epoch!==cloudSessionEpoch||!backupGoogleLinked()))return false;
  if(kind==='cloud'&&!manual&&p.digest===digest){setBackupPrefs(kind,{checked:Date.now()});await persist();return false;}
  let mirrorError=false;
  if(kind==='local'){const item=await localBackupWrite(raw);try{await mirrorBackup(item,raw);}catch(e){mirrorError=true;setBackupPrefs('local',{enabled:false});await persist();if(foreground())toast('Automatic backup paused. Recovery copy saved in Notepad, but the chosen folder could not be written.');return false;}}
  else{await backupGoogleReady();if(epoch!==cloudSessionEpoch)throw Error('Cloud account changed.');await cloudBackupWrite(raw);if(epoch!==cloudSessionEpoch)throw Error('Cloud account changed.');}
  setBackupPrefs(kind,{last:Date.now(),...(kind==='cloud'?{digest}:{})});await persist();
  // Prune only after a new snapshot has been written successfully.
  try{const items=await listBackups(kind);if(kind==='cloud'&&epoch!==cloudSessionEpoch)throw Error('Cloud account changed.');await pruneBackups(items,id=>{if(kind==='cloud'&&epoch!==cloudSessionEpoch)throw Error('Cloud account changed.');return removeBackup(kind,id);},p.keep);}catch(e){if(manual)toast('Backup saved, but old backups could not be removed.');return true;}
  if(manual&&!mirrorError)toast('Backup saved.');return true;
 }catch(e){if(manual)toast('Backup failed: '+e.message);return false;}
 finally{backupBusy=false;refreshBackupSettings();scheduleSync();}
}
function scheduleBackupCheck(){
 if(backupCheckTimer||!state||!foreground())return;
 const enabled=backupKinds.filter(k=>backupPrefs(k).enabled&&(k==='local'||backupGoogleLinked()));
 if(!enabled.length)return;
 const now=Date.now(),due=Math.min(...enabled.map(k=>backupDueBase(k)+backupPrefs(k).days*86400000));
 backupCheckTimer=setTimeout(async()=>{backupCheckTimer=0;if(!foreground())return;
  backupRetryAt=Date.now()+60_000;for(const kind of backupKinds)await makeBackup(kind);scheduleBackupCheck();
 },Math.max(6000,backupRetryAt-now,due-now));
}
for(const kind of backupKinds){
 const k=backupCap(kind);
 $('autoBackup'+k).onchange=async()=>{const enabled=$('autoBackup'+k).checked;if(kind==='local'&&enabled){$('autoBackupLocal').checked=false;$('autoBackupLocal').disabled=true;const ok=await ensureLocalBackupLocation(true);if(!ok){refreshBackupSettings();return;}}setBackupPrefs(kind,{enabled});save();refreshBackupSettings();clearTimeout(backupCheckTimer);backupCheckTimer=0;scheduleBackupCheck();};
 if(kind==='local'){$('backupFrequency'+k).onchange=()=>{setBackupPrefs(kind,{days:Number($('backupFrequency'+k).value)});save();clearTimeout(backupCheckTimer);backupCheckTimer=0;scheduleBackupCheck();};$('backupRetention'+k).onchange=()=>{setBackupPrefs(kind,{keep:Number($('backupRetention'+k).value)});save();};}
 $('backupNow'+k).onclick=async()=>{if(kind==='local'&&!await ensureLocalBackupLocation(true))return;await makeBackup(kind,true);};
 $('manageBackup'+k).onclick=()=>openBackupManager(kind);
}
const backupManager=$('backupManager');
function backupSize(bytes){return bytes>=1_000_000?(bytes/1_000_000).toFixed(1)+' MB':Math.max(1,Math.round(bytes/1000))+' KB';}
function backupAge(time){const hours=Math.max(0,Math.floor((Date.now()-time)/3600000));return hours<1?'Just now':hours<24?hours+' h ago':Math.floor(hours/24)+' d ago';}
function openBackupManager(kind){
 backupTab=kind;if(!backupManager.open)backupManager.showModal();void renderBackupManager();
}
$('backupTabLocal').onclick=()=>openBackupManager('local');$('backupTabCloud').onclick=()=>openBackupManager('cloud');
$('backupRestoreFile').onclick=()=>$('importFile').click();
backupManager.addEventListener('close',()=>{backupListGeneration++;});
async function renderBackupManager(){
 const kind=backupTab,generation=++backupListGeneration,entries=$('backupEntries'),summary=$('backupSummary');
 $('backupTabLocal').setAttribute('aria-selected',String(kind==='local'));$('backupTabCloud').setAttribute('aria-selected',String(kind==='cloud'));
 entries.replaceChildren();summary.textContent='Loading backups…';
 try{
  const items=await listBackups(kind);if(generation!==backupListGeneration||!backupManager.open)return;
  summary.textContent=items.length+' backup'+(items.length===1?'':'s')+(items.length?' · '+backupSize(items.reduce((n,i)=>n+i.size,0)):'');
  if(!items.length){entries.append(el('p','muted','No backups yet.'));return;}
  for(const [i,item] of items.entries()){
   const row=el('div','backup-row'),glyph=el('span');glyph.innerHTML=icon('clock');const text=el('div');
   text.append(el('strong','',new Date(item.created).toLocaleString()),el('small','',backupAge(item.created)+' · '+backupSize(item.size)+(i===0?' · Newest':'')));
   const more=el('button','icon-btn');more.type='button';more.innerHTML=icon('more');more.setAttribute('aria-label','Backup actions');
   more.onclick=()=>showMenu('Backup actions',[
    ['Restore',()=>withBackup(kind,item,raw=>confirmRestore(raw))],
    ['Export',()=>withBackup(kind,item,async raw=>{if(!await authorizeFolderExport())return;const records=safeRecords(raw);if(Object.entries(records).some(([id,r])=>noteIsProtected(state,id)&&r.heads.some(h=>!h.value.deleted&&!h.value.lock)))throw Error('This backup includes an older unencrypted copy of a protected note.');await downloadBlob(new Blob([JSON.stringify(raw)],{type:'application/json'}),item.name);})],
    ['Details',()=>confirmAction('Backup details',new Date(item.created).toLocaleString()+' · '+backupSize(item.size)+' · '+(kind==='cloud'?'Google Drive':'On this device'),'Done')],
    ['Delete',async()=>{if(await confirmAction('Delete backup?','This recovery copy will be permanently deleted. Your current notes are unaffected.','Delete'))try{await removeBackup(kind,item.id);await renderBackupManager();}catch(e){toast(e.message);}},true]
   ],false,more);
   row.append(glyph,text,more);entries.append(row);
  }
 }catch(e){if(generation===backupListGeneration)summary.textContent=e.message||'Could not load backups.';}
}
async function withBackup(kind,item,action){try{await action(await readBackup(kind,item.id));}catch(e){toast(e.message||'Could not read backup.');}}
function restoreChoice(preview,allowReplace){
 const dialog=$('restoreChoices');if(dialog.open)return Promise.resolve('');
 $('restoreSummary').textContent=preview.added+' missing notes · '+preview.duplicates+' duplicates · '+preview.updated+' existing notes with different versions';
 $('restoreReplace').hidden=!allowReplace;
 return new Promise(resolve=>{let choice='';dialog.addEventListener('close',()=>resolve(choice),{once:true});
 $('restoreMerge').onclick=()=>{choice='merge';dialog.close();};
 $('restoreReplace').onclick=()=>{choice='replace';dialog.close();};$('restoreCancel').onclick=()=>dialog.close();dialog.showModal();});
}
async function confirmRestore(raw,allowReplace=true){
 const records=safeRecords(raw),mode=await restoreChoice(backupPreview(state.records,records),allowReplace);if(!mode)return;
 if(mode==='replace'&&!await confirmAction('Replace all notes?','This replaces the current notebook with this backup. Changes can synchronize to other devices. A safety copy will be kept on this device.','Replace'))return;
 if(busy||backupBusy||backupRestoring||navigating){toast('Please wait for the current operation to finish.');return;}
 backupRestoring=true;navigating=true;
 try{
  if(!await authorizeFolderExport()||!await flushDraft())return;
  await queue;if(!foreground())return;
  const restored=restoreBackupRecords(state,records,mode);
  if(mode==='replace')await localBackupWrite(snapshot(state));
  state.records=restored.records;state.seq=restored.seq;migrateFolderLocks(state);folderGrant=null;clearEditor();await persist();
  if(backupManager.open)backupManager.close();if(settings.open)settings.close();
  folder='all';folderTrash=null;clearSelection();$('search').value='';renderFolders();renderList();view('list');toast(mode==='replace'?'Backup restored.':'Backup merged.');
 }finally{backupRestoring=false;navigating=false;scheduleSync();}
}
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;}else{toast('Use your browser menu to install Notepad.');}};
// Uncover the notebook only once both the stored appearance and note list are
// committed to the DOM. Font loading is local and bounded so a broken font
// cannot make startup hang. Cloud authorization/sync is deliberately not awaited.
async function revealNotebook(){
 if(document.fonts?.ready)await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,700))]);
 document.documentElement.classList.remove('startup-pending');
 if(nativeAvailable())window.MementoNative?.startupReady?.();
}
$('startupRetry').onclick=()=>location.reload();
async function init(){try{db=await openDb();state=await readDb();if(!state){state=emptyState();state.prefs.whatsNewVersion=installedVersion();if(nativeConfig().lightPalette)state.prefs.color='dynamic';await putState(state);}state.prefs={...emptyState().prefs,...state.prefs};state.prefs.preview=state.prefs.preview==='none'?'none':'first-line';if(migrateFolderLocks(state))await persist();applyTheme();renderFolders();renderList();clearEditor();view('list');await revealNotebook();restoreAuth(state.prefs.provider,state.prefs[state.prefs.provider]);syncUI();if(navigator.storage?.persist)navigator.storage.persist().catch(()=>{});if(!nativeAvailable()&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{console.warn('Offline installation unavailable');});try{if(await handleRedirect()){showSettings();openSettingsPage('account');syncUI();await sync();}else scheduleSync();if(!state.prefs.accountChosen&&Object.keys(state.records).length===0){$('account').showModal();}}catch(e){showSettings();openSettingsPage('account');syncUI(e.message);toast(e.message);}startupReady=true;scheduleBackupCheck();maybeShowWhatsNew();maybeOfferUpdate();startAutomaticUpdateCheck();importPendingShare();scheduleBackupCheck();}catch(e){if(document.documentElement.classList.contains('startup-pending')){ $('startupError').hidden=false;if(nativeAvailable())window.MementoNative?.startupReady?.(); }else toast('Local storage unavailable. Please allow browser storage and reload.');document.querySelectorAll('main button').forEach(b=>b.disabled=true);}}
window.mementoBack=()=>{if(dismissNativeMenu())return true;for(const id of ["fingerprintDialog","confirmAction","restoreChoices"]){if($(id)?.open){if(id==="fingerprintDialog")cancelFingerprint();else $(id).close();return true;}}if(menu.open&&$("backupManager")?.open){closeMenu();return true;}if($("toolbarConfig")?.open&&!menu.open){$("toolbarConfig").close();return true;}for(const d of [...document.querySelectorAll('dialog[open]')].reverse()){if(d===menu)closeMenu();else if(d===photoViewer)closePhoto();else if(d.id==='whatsNewDialog')closeWhatsNew();else if(d===settings&&settingsPage)openSettingsPage('');else d.close();return true;}const v=$('main').dataset.view;if(v==='editor'&&mobileKeyboard&&keyboardShown){document.activeElement?.blur();return true;}if(v==='editor'){leaveEditor('list');return true;}if(v==='list'){if(selectionMode){clearSelection();renderList();return true;}return false;}if(v==='folders'){view('list');return true;}return false;};
init();

