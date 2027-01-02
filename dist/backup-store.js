// Snapshots use their own IndexedDB database and never modify the live sync files.
import {uid,noteIsProtected,hasPendingNoteProtection} from './model.js';
const limit=60_000_000;
let dbPromise;
function database(){
 if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{
  const request=indexedDB.open('notepad-recovery-snapshots',1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('snapshots',{keyPath:'id'});request.result.createObjectStore('payloads',{keyPath:'id'});};
  request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
 }).catch(e=>{dbPromise=null;throw e;});
 return dbPromise;
}
async function transaction(mode,action,store='snapshots'){
 const db=await database();return new Promise((resolve,reject)=>{
  const tx=db.transaction(store,mode);let result;
  const request=action(tx.objectStore(store));request.onsuccess=()=>{result=request.result;};
  tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
export const backupSort=items=>items.sort((a,b)=>b.created-a.created||b.id.localeCompare(a.id));
export async function localBackupList(){return backupSort(await transaction('readonly',s=>s.getAll()));}
async function updateBackupPair(action){
 const db=await database();return new Promise((resolve,reject)=>{
  const tx=db.transaction(['snapshots','payloads'],'readwrite');
  action(tx.objectStore('snapshots'),tx.objectStore('payloads'));
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
export async function localBackupWrite(raw){
 const body=JSON.stringify(raw),size=new TextEncoder().encode(body).byteLength;if(size>limit)throw Error('Backup exceeds 60 MB.');
 const id=uid(),created=Date.now(),name='notepad-backup-'+new Date(created).toISOString().replace(/[:.]/g,'-')+'-'+id+'.json',meta={id,name,created,size};
 await updateBackupPair((m,p)=>{m.add(meta);p.add({id,body});});return meta;
}
export async function localBackupRead(id){const item=await transaction('readonly',s=>s.get(id),'payloads');if(!item)throw Error('Backup not found.');return JSON.parse(item.body);}
export async function localBackupMarkMirror(id,mirror){
 const item=await transaction('readonly',s=>s.get(id));if(item)await transaction('readwrite',s=>s.put({...item,mirror}));
}
export async function localBackupDelete(id){await updateBackupPair((m,p)=>{m.delete(id);p.delete(id);});}
export async function pruneBackups(list,remove,keep){
 for(const item of backupSort(list).slice(Math.max(1,keep)))await remove(item.id);
}
const live=r=>r?.heads.some(h=>!h.value.deleted&&!h.value.trashed);
function folderKey(records,id){
 if(!id)return '';
 const value=records[id]?.kind==='folder'?records[id].heads.find(h=>!h.value.deleted)?.value:null;
 return value?value.name.toLowerCase()+'|'+String(!!value.locked):'id:'+id;
}
function duplicateIndex(records){
 const map=new Map();
 for(const r of Object.values(records))if(r.kind==='note')for(const h of r.heads){
  const v=h.value;if(v.deleted||v.trashed||v.lock)continue;
  const key=JSON.stringify([v.title,v.body,folderKey(records,v.folder)]);
  const bucket=map.get(key)||[];bucket.push(v);map.set(key,bucket);
 }
 return map;
}
function isDuplicate(index,records,record){
 return record.kind==='note'&&record.heads.filter(h=>!h.value.deleted&&!h.value.trashed).every(({value:v})=>{
  if(v.lock)return false;
  const others=index.get(JSON.stringify([v.title,v.body,folderKey(records,v.folder)]))||[];
  return others.some(o=>{
   const a=v.attachments||[],b=o.attachments||[];
   return a.length===b.length&&a.every((att,i)=>att.name===b[i].name&&att.type===b[i].type&&att.data===b[i].data);
  });
 });
}
export function backupPreview(current,incoming){
 let added=0,duplicates=0,updated=0;const index=duplicateIndex(current);
 for(const [id,r] of Object.entries(incoming)){
  if(r.kind!=='note'||!live(r))continue;const old=current[id];
  if(!old&&isDuplicate(index,incoming,r))duplicates++;else if(!live(old))added++;else if(r.heads.every(h=>old.heads.some(o=>o.rev===h.rev)))duplicates++;else updated++;
 }
 return {added,duplicates,updated};
}
// For restoration, keep revision IDs and encryption salts when merging; a deleted
// record must get a fresh causal revision to survive normal sync reconciliation.
// Replace writes fresh clocks that dominate the original and snapshot versions,
// including tombstones for records absent in the backup. Never silently downgrade protection.
export function restoreBackupRecords(state,incoming,mode='merge'){
 if(!['merge','replace'].includes(mode))throw Error('Invalid restoration mode.');
 if(hasPendingNoteProtection(state)||hasPendingNoteProtection({records:incoming}))throw Error('Unlock conflicting protected notes before restoring a backup.');
 const current=state.records,result={...current};let seq=state.seq;const index=mode==='merge'?duplicateIndex(current):null;
 const make=(record,old,kind)=>{
  if(old&&old.kind!==kind)throw Error('Record type mismatch.');
  const clock={};
  for(const v of [...(old?.heads||[]),...(record?.heads||[])])for(const [k,n] of Object.entries(v.clock))clock[k]=Math.max(clock[k]||0,n);
  seq=Math.max(seq,clock[state.device]||0)+1;clock[state.device]=seq;
  if(!record){const head=old.heads[0];return {kind,heads:[{...head,rev:uid(),clock,updated:Date.now(),value:{...head.value,deleted:true}}]};}
  // Use independent clocks for genuinely conflicting versions rather than silently dropping one.
  return {kind,heads:record.heads.map((head,i)=>({ ...head,rev:uid(),clock:{...clock,...(record.heads.length>1?{[uid()]:1}:{})},updated:Date.now(),value:structuredClone(head.value)}))};
 };
 const ids=mode==='replace'?new Set([...Object.keys(current),...Object.keys(incoming)]):Object.keys(incoming);
 for(const id of ids){
  const old=current[id],next=incoming[id];
  if(old&&next&&old.kind!==next.kind)throw Error('Record type mismatch.');
  if(next&&noteIsProtected(state,id)&&next.heads.some(h=>!h.value.deleted&&!h.value.lock)){
   if(mode==='replace')throw Error('A backup contains an older unencrypted copy of a protected note. Remove protection explicitly before replacing it.');
   continue;
  }
  if(mode==='replace')result[id]=make(next,old,next?.kind||old.kind);
  else if(!old){if(live(next)&&!isDuplicate(index,incoming,next))result[id]=next;}
  else if(!live(old)&&live(next))result[id]=make(next,old,next.kind);
  // Existing live entries remain untouched on merge (including exact duplicates).
 }
 return {records:result,seq};
}
