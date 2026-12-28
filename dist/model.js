import {validateLock,sealNote} from './lock.js';
export const uid=()=>crypto.randomUUID();
export const imageWidth=value=>Number.isInteger(value)&&value>=10&&value<=100?value:undefined;
export const normalizeFont=value=>['system','roboto','lora','dm-mono','google-sans','google-sans-code','jetbrains-mono','geist'].includes(value)?value:'system';
export const normalizeColor=value=>({amber:'default',blue:'ocean',green:'sage',purple:'lilac',rose:'ruby'}[value]||(['default','monochrome','paper','sage','ocean','lilac','ruby','cobalt','dynamic'].includes(value)?value:'default'));
export const normalizeZoom=value=>value!==null&&value!==undefined&&Number.isFinite(Number(value))?Math.min(125,Math.max(85,Math.round(Number(value)/5)*5)):100;
export const emptyState=()=>({schema:1,device:uid(),seq:0,records:{},prefs:{color:'default',mode:'system',expressive:false,zoom:100,amoled:false,density:'comfortable',font:'system',preview:'first-line',showNoteStats:true,provider:'none',google:'',dropbox:'',autoSync:true},lastSync:{}});
export const dominates=(a,b)=>Object.keys(b).every(k=>(a[k]||0)>=b[k]);
export function mergeHeads(a=[],b=[]){
 const byId=new Map();
 for(const v of [...a,...b]){
  const prior=byId.get(v.rev);
  // An authenticated conflict upgrade keeps the original revision identity.
  // An older device must never overwrite that encrypted revision with plaintext.
  if(prior?.value?.lock&&!v.value?.lock)continue;
  // An older client may reupload the same revision without its lock flag.
  // Never discard known protection solely because an optional field is absent.
  const locked=prior?.value?.locked===true||v.value?.locked===true?true:typeof v.value?.locked==='boolean'?v.value.locked:prior?.value?.locked;
  byId.set(v.rev,typeof locked==='boolean'?{...v,value:{...v.value,locked}}:v);
 }
 const all=[...byId.values()];
 for(let i=0;i<all.length;i++){
  const h=all[i];if(typeof h.value?.locked==='boolean')continue;
  const previous=all.filter(p=>p.rev!==h.rev&&typeof p.value?.locked==='boolean'&&dominates(h.clock,p.clock));
  const latest=previous.filter(p=>!previous.some(q=>q.rev!==p.rev&&dominates(q.clock,p.clock)&&!dominates(p.clock,q.clock)));
  if(latest.some(p=>p.value.locked===true))all[i]={...h,value:{...h.value,locked:true}};
 }
 return all.filter(v=>!all.some(other=>other.rev!==v.rev&&dominates(other.clock,v.clock)&&!dominates(v.clock,other.clock))).sort((a,b)=>b.updated-a.updated||a.rev.localeCompare(b.rev));
}
export function mergeRecords(local,remote){
 const out={...local};for(const [id,record] of Object.entries(remote)){
  const prev=out[id];if(prev&&prev.kind!==record.kind)throw Error('Record type mismatch');out[id]={kind:record.kind,heads:mergeHeads(prev?.heads,record.heads)};
 }return out;
}
export function edit(state,kind,id,value,parentRev=null){
 const existing=state.records[id];const parent=existing?.heads.find(v=>v.rev===parentRev);
 // A new edit follows its selected version; concurrent versions survive independently.
 const clock={...(parent?.clock||{})};state.seq=Math.max(state.seq,...(existing?.heads||[]).map(h=>h.clock[state.device]||0))+1;clock[state.device]=state.seq;
 const updated=Date.now(),created=kind==='note'?(parent?.created??(existing?undefined:updated)):undefined;
 const head={rev:uid(),clock,updated,...(created!==undefined?{created}:{}),value};
 state.records[id]={kind,heads:mergeHeads(existing?.heads,[head])};return head;
}
export function snapshot(state){return {schema:Object.values(state.records).some(r=>r.kind==='note'&&r.heads.some(h=>h.value.lock))?2:1,records:state.records}}
export function validateSnapshot(raw){
 if(!raw||![1,2].includes(raw.schema)||!raw.records||Array.isArray(raw.records)||typeof raw.records!=='object')throw Error('Invalid notes backup');
 const records={};const idPattern=/^[a-zA-Z0-9_-]{1,100}$/;
 for(const [id,r] of Object.entries(raw.records)){
  if(!idPattern.test(id)||['__proto__','constructor','prototype'].includes(id)||!['note','folder'].includes(r?.kind)||!Array.isArray(r.heads)||!r.heads.length)throw Error('Invalid record');
  const heads=r.heads.map(h=>{
   if(!h||!idPattern.test(h.rev)||!Number.isFinite(h.updated)||!h.clock||typeof h.clock!=='object'||Array.isArray(h.clock)||!h.value||typeof h.value!=='object')throw Error('Invalid revision');
   const clock={};for(const [k,n] of Object.entries(h.clock)){if(!idPattern.test(k)||['__proto__','constructor','prototype'].includes(k)||!Number.isSafeInteger(n)||n<1)throw Error('Invalid clock');clock[k]=n;}
   const v=h.value;
   if(r.kind==='folder'){
    if(typeof v.name!=='string'||v.name.length>80)throw Error('Invalid folder');return {rev:h.rev,updated:h.updated,clock,value:{name:v.name,deleted:!!v.deleted,...(typeof v.locked==='boolean'?{locked:v.locked}:{})}};
   }
   if(typeof v.title!=='string'||typeof v.body!=='string'||typeof v.folder!=='string'||(v.attachments!==undefined&&!Array.isArray(v.attachments)))throw Error('Invalid note');
   const lock=v.lock===undefined?null:validateLock(v.lock);
   if(lock&&raw.schema!==2)throw Error('Locked notes require a version 2 backup.');
   const attachments=(lock?[]:(v.attachments||[])).filter(a=>a&&typeof a.name==='string'&&typeof a.type==='string'&&typeof a.data==='string'&&/^data:(image\/(png|jpeg|gif|webp)|application\/(pdf|octet-stream));base64,[A-Za-z0-9+/=]+$/.test(a.data)&&a.data.startsWith('data:'+a.type+';base64,')&&a.data.length<12_000_000).map(a=>({id:idPattern.test(a.id||'')?a.id:uid(),name:a.name.slice(0,240),type:a.type,data:a.data,...(a.type.startsWith('image/')&&imageWidth(a.width)!==undefined?{width:a.width}:{})}));
   return {rev:h.rev,updated:h.updated,...(Number.isFinite(h.created)&&h.created>=0?{created:h.created}:{}),clock,value:{title:v.title,body:lock?'':v.body,folder:v.folder,pinned:!!v.pinned,deleted:!!v.deleted,trashed:!!v.trashed,attachments,...(lock?{lock}:{})}};
  });
  records[id]={kind:r.kind,heads:mergeHeads([],heads)};
 }
 return {schema:raw.schema,records};
}
// A lock on any *live* concurrent revision protects the whole note. Keep
// conflicting plaintext revisions in storage, but never expose them in lists,
// search, editors or note exports until a successful unlock can encrypt them.
export function noteIsProtected(state,id){
 const record=state?.records[id];
 return record?.kind==='note'&&record.heads.some(h=>!h.value.deleted&&!!h.value.lock);
}
export function pendingNoteProtection(state,id){
 const record=state?.records[id];
 return noteIsProtected(state,id)?record.heads.filter(h=>!h.value.deleted&&!h.value.lock):[];
}
export function hasPendingNoteProtection(state){
 return Object.keys(state.records).some(id=>pendingNoteProtection(state,id).length>0);
}
export function listVersions(state,kind){
 return Object.entries(state.records).filter(([,r])=>r.kind===kind).flatMap(([id,r])=>{
  const protectedNote=kind==='note'&&noteIsProtected(state,id);
  return r.heads.map((h,i)=>({id,...h,conflict:r.heads.length>1,version:i+1})).filter(h=>!protectedNote||h.value.lock||h.value.deleted);
 });
}
// A local draft typed while a remote lock is being received must survive
// even if its original revision was superseded. An independent branch clock
// keeps the recovery revision from causally replacing the protected revision.
export function preserveDraftConflict(state,id,parent,value){
 const h={rev:uid(),clock:{...parent.clock,[uid()]:1},updated:Date.now(),...(parent.created!==undefined?{created:parent.created}:{}),value};
 state.records=mergeRecords(state.records,{[id]:{kind:'note',heads:[h]}});
 return h;
}
// Preserve every concurrent edit, attachments, revision clock and timestamp.
// The upgrade is done only with an authenticated key, never with a guessed
// credential. Recheck after async encryption to avoid applying an old key.
export async function protectNoteConflicts(state,id,session){
 let changed=false;
 const authorized=()=>state.records[id]?.heads.some(h=>!h.value.deleted&&h.value.lock?.salt===session.salt);
 for(const head of pendingNoteProtection(state,id)){
  if(!authorized())break;
  const value=await sealNote(head.value,session);
  if(!authorized())break;
  const record=state.records[id];
  if(!record.heads.some(h=>h===head))continue;
  state.records[id]={...record,heads:record.heads.map(h=>h===head?{...h,value}:h)};
  changed=true;
 }
 return changed;
}

export function cloudHeadKeys(records){
 return Object.entries(records).flatMap(([id,r])=>r.heads.map(h=>id+':'+h.rev));
}
export function cloudReceipt(records,key){return {key,heads:cloudHeadKeys(records)};}
export function receiptContains(receipt,key,note){
 return !!(receipt?.key===key&&Array.isArray(receipt.heads)&&note&&receipt.heads.includes(note.id+':'+note.rev));
}
export function receiptMatches(receipt,key,records){
 if(receipt?.key!==key||!Array.isArray(receipt.heads))return false;
 const keys=new Set(receipt.heads),current=cloudHeadKeys(records);
 return keys.size===current.length&&current.every(k=>keys.has(k));
}


// Explicit folder changes join every observed head. Concurrent unseen lock
// changes fail closed; legacy local flags migrate without exposing the folder.
export function folderIsLocked(state,id){
 return !!(state?.records[id]?.kind==='folder'&&state.records[id].heads.some(h=>h.value.locked===true))||
   (Array.isArray(state?.prefs?.lockedFolders)&&state.prefs.lockedFolders.includes(id));
}
export function editFolder(state,id,value){
 const existing=state.records[id],clock={};
 for(const h of existing?.heads||[])for(const [device,sequence] of Object.entries(h.clock))clock[device]=Math.max(clock[device]||0,sequence);
 state.seq=Math.max(state.seq,clock[state.device]||0)+1;clock[state.device]=state.seq;
 const h={rev:uid(),clock,updated:Date.now(),value};
 state.records[id]={kind:'folder',heads:[h]};return h;
}
export function migrateFolderLocks(state){
 if(!Array.isArray(state.prefs.lockedFolders))return false;
 const remaining=[];let changed=false;
 for(const id of new Set(state.prefs.lockedFolders)){
  const r=state.records[id];if(r?.kind!=='folder'||!r.heads.length){remaining.push(id);continue;}
  if(!r.heads.some(h=>h.value.locked===true))editFolder(state,id,{...r.heads[0].value,locked:true});
  changed=true;
 }
 state.prefs.lockedFolders=remaining;return changed;
}

// Only ordinary, live notes in one folder are eligible for the unified resolver.
// Lock/delete/move conflicts remain independently visible and fail closed.
export function resolvableHeads(state,id){
 const r=state.records[id],hs=r?.heads||[];
 return r?.kind==='note'&&hs.length>1&&hs.every(h=>!h.value.lock&&!h.value.deleted&&!h.value.trashed&&h.value.folder===hs[0].value.folder)&&!folderIsLocked(state,hs[0].value.folder)?hs:[];
}
const equalValue=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const conflict=Symbol('conflict');
function mergeField(base,a,b){
 if(equalValue(a,b))return a;
 if(equalValue(a,base))return b;
 if(equalValue(b,base))return a;
 return conflict;
}
export function mergeNoteValues(base,a,b,mergeBody){
 if(equalValue(a,b))return structuredClone(a);
 if(!base||[base,a,b].some(v=>v.lock||v.deleted||v.trashed))return null;
 const result={};
 for(const key of new Set([...Object.keys(base),...Object.keys(a),...Object.keys(b)])){
  let value=mergeField(base[key],a[key],b[key]);
  if(value===conflict&&key==='body')value=mergeBody(base.body,a.body,b.body)??conflict;
  if(value===conflict)return null;
  if(value!==undefined)result[key]=structuredClone(value);
 }
 return result;
}
// A resolution explicitly observes every competing revision. An unseen edit
// from another device remains concurrent and can never be silently discarded.
export function resolveHeads(state,id,heads,value){
 const current=resolvableHeads(state,id);
 if(!current.length||current.length!==heads.length||current.some(h=>!heads.some(p=>p.rev===h.rev)))throw Error('Note changed. Reopen the conflict.');
 const clock={};
 for(const h of current)for(const [device,sequence] of Object.entries(h.clock))clock[device]=Math.max(clock[device]||0,sequence);
 state.seq=Math.max(state.seq,clock[state.device]||0)+1;clock[state.device]=state.seq;
 const created=current.map(h=>h.created).filter(Number.isFinite);
 const head={rev:uid(),clock,updated:Date.now(),...(created.length?{created:Math.min(...created)}:{}),value:structuredClone(value)};
 // Device-local recovery, not uploaded or included in ordinary backups.
 state.conflictRecovery??={};state.conflictRecovery[id]=structuredClone(current);
 state.records[id]={kind:'note',heads:[head]};return head;
}
export function autoResolveNotes(state,mergeBody,skipId){
 let count=0;
 for(const id of Object.keys(state.records)){
  if(id===skipId)continue;
  const hs=resolvableHeads(state,id);
  if(hs.length!==2)continue;
  const common=state.syncBases?.[id];
  const base=common&&hs.every(h=>dominates(h.clock,common.clock))?common.value:null;
  const value=mergeNoteValues(base,hs[0].value,hs[1].value,mergeBody);
  if(value){resolveHeads(state,id,hs,value);count++;}
 }
 return count;
}
function safeHistory(state,id){
 const r=state.records[id];
 return r?.kind==='note'&&r.heads.every(h=>!h.value.lock&&!h.value.deleted&&!h.value.trashed&&!folderIsLocked(state,h.value.folder));
}
export function pruneSyncHistory(state){
 for(const store of [state.syncBases,state.conflictRecovery])if(store)for(const id of Object.keys(store))if(!safeHistory(state,id)||[store[id]].flat().some(h=>h.value?.lock||folderIsLocked(state,h.value?.folder)))delete store[id];
}
export function rememberSyncBases(state,records){
 state.syncBases??={};
 for(const [id,r] of Object.entries(records)){
  if(!safeHistory(state,id)){delete state.syncBases[id];continue;}
  if(r.kind==='note'&&r.heads.length===1&&!r.heads[0].value.lock&&!r.heads[0].value.deleted&&!r.heads[0].value.trashed&&!folderIsLocked(state,r.heads[0].value.folder))state.syncBases[id]=structuredClone(r.heads[0]);
 }
 pruneSyncHistory(state);
}
