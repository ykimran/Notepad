import assert from 'node:assert/strict';
import {emptyState,edit,mergeRecords,rememberSyncBases,autoResolveNotes,resolveHeads,resolvableHeads,pruneSyncHistory,snapshot,editFolder} from '../dist/model.js';
const value={title:'Original',body:'first\nsecond',folder:'',pinned:false,deleted:false,trashed:false,attachments:[]};
function setup(a,b){
 const local=emptyState();edit(local,'note','n',value);rememberSyncBases(local,local.records);
 const remote=structuredClone(local);remote.device='remote';const base=local.records.n.heads[0].rev;
 edit(local,'note','n',{...value,...a},base);edit(remote,'note','n',{...value,...b},base);
 local.records=mergeRecords(local.records,remote.records);return local;
}
const merge=(b,a,c)=>{const x=b.split('\n'),y=a.split('\n'),z=c.split('\n');if(x.length!==y.length||x.length!==z.length)return null;const out=x.map((v,i)=>y[i]===z[i]||z[i]===v?y[i]:y[i]===v?z[i]:null);return out.includes(null)?null:out.join('\n')};
let s=setup({title:'Changed'},{body:'second version'});
const old=structuredClone(s.records);
assert.equal(autoResolveNotes(s,merge),1);assert.equal(s.records.n.heads.length,1);assert.equal(s.records.n.heads[0].value.title,'Changed');assert.equal(s.records.n.heads[0].value.body,'second version');
assert.equal(s.conflictRecovery.n.length,2);assert.equal(mergeRecords(s.records,old).n.heads.length,1);assert.equal(snapshot(s).conflictRecovery,undefined);
s=setup({body:'FIRST\nsecond'},{body:'first\nSECOND'});assert.equal(autoResolveNotes(s,merge),1);assert.equal(s.records.n.heads[0].value.body,'FIRST\nSECOND');
s=setup({body:'A'},{body:'B'});assert.equal(autoResolveNotes(s,merge),0);const hs=resolvableHeads(s,'n');assert.equal(hs.length,2);resolveHeads(s,'n',hs,hs[0].value);assert.equal(s.records.n.heads.length,1);assert.throws(()=>resolveHeads(s,'n',hs,hs[1].value),/changed/);
s=setup({body:'A'},{body:'A'});delete s.syncBases;assert.equal(autoResolveNotes(s,merge),1);
s=setup({title:'A'},{title:'B'});delete s.syncBases;assert.equal(autoResolveNotes(s,merge),0);
s=setup({trashed:true},{body:'New'});assert.equal(autoResolveNotes(s,merge),0);assert.equal(resolvableHeads(s,'n').length,0);
s=setup({folder:'f'},{body:'New'});assert.equal(autoResolveNotes(s,merge),0);
s=setup({title:'Changed'},{body:'New'});assert.equal(autoResolveNotes(s,merge,'n'),0);assert.equal(autoResolveNotes(s,merge),1);
edit(s,'note','n',{...s.records.n.heads[0].value,lock:{}},s.records.n.heads[0].rev);pruneSyncHistory(s);assert.equal(s.conflictRecovery.n,undefined);assert.equal(s.syncBases.n,undefined);
console.log('PASS independent fields and blocks, identical edits, ambiguous edits, causal resolution, recovery and lock/deletion guards');
