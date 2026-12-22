import {validateLock} from './lock.js';
export const uid=()=>crypto.randomUUID();
export const imageWidth=value=>Number.isInteger(value)&&value>=10&&value<=100?value:undefined;
export const emptyState=()=>({schema:1,device:uid(),seq:0,records:{},prefs:{color:'amber',mode:'system',amoled:false,provider:'none',google:'',dropbox:'',autoSync:true},lastSync:{}});
export const dominates=(a,b)=>Object.keys(b).every(k=>(a[k]||0)>=b[k]);
export function mergeHeads(a=[],b=[]){
 const byId=new Map([...a,...b].map(v=>[v.rev,v]));
 const all=[...byId.values()];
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
    if(typeof v.name!=='string'||v.name.length>80)throw Error('Invalid folder');return {rev:h.rev,updated:h.updated,clock,value:{name:v.name,deleted:!!v.deleted}};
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
export function listVersions(state,kind){
 return Object.entries(state.records).filter(([,r])=>r.kind===kind).flatMap(([id,r])=>r.heads.map((h,i)=>({id,...h,conflict:r.heads.length>1,version:i+1})));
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
