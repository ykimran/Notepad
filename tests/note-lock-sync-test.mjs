import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {emptyState,edit,mergeRecords,snapshot,validateSnapshot,listVersions,noteIsProtected,pendingNoteProtection,hasPendingNoteProtection,protectNoteConflicts,preserveDraftConflict} from '../dist/model.js';
import {createAccountNoteKey,sealNote,openWithRecoveryKey} from '../dist/lock.js';
import {createMarkdownArchive,readZip,snapshotFromZip} from '../dist/backup.js';

const base={title:'Title',body:'<b>Original</b>',folder:'',attachments:[],pinned:false,trashed:false,deleted:false};
const sync=(a,b)=>{a.records=mergeRecords(a.records,validateSnapshot(snapshot(b)).records);};
const windows=emptyState(),android=emptyState(),id='note';
const original=edit(windows,'note',id,base);
sync(android,windows);
const {token,session}=await createAccountNoteKey();
const locked=edit(windows,'note',id,await sealNote(base,session),original.rev);
sync(android,windows);
assert.equal(noteIsProtected(android,id),true);
assert.equal(listVersions(android,'note').length,1);
assert.equal(listVersions(android,'note')[0].value.body,'');
assert.equal(listVersions(android,'note')[0].value.lock.salt,locked.value.lock.salt);
assert.equal((await openWithRecoveryKey(listVersions(android,'note')[0].value,token)).value.body,base.body);
assert.equal(snapshot(android).schema,2);
assert.equal(hasPendingNoteProtection(android),false);
const open=await openWithRecoveryKey(locked.value,token);
const removed={...open.value};delete removed.lock;
edit(android,'note',id,removed,locked.rev);
sync(windows,android);
assert.equal(noteIsProtected(windows,id),false);
assert.equal(listVersions(windows,'note')[0].value.body,base.body);
console.log('PASS lock and explicit unlock sync in both directions, local viewing does not remove protection');

// Both devices start from one revision, edit offline independently, then merge.
const a=emptyState(),b=emptyState();
const start=edit(a,'note',id,base);sync(b,a);
const attachment={id:'file',name:'notes.pdf',type:'application/pdf',data:'data:application/pdf;base64,QUJD'};
const offlineValue={...base,body:'<b><i>Offline edit</i></b>',attachments:[attachment]};
const offline=edit(b,'note',id,offlineValue,start.rev);
const lockedHead=edit(a,'note',id,await sealNote(base,session),start.rev);
const stale=structuredClone(b.records);
sync(b,a);sync(a,b);
for(const state of [a,b]){
 assert.equal(state.records[id].heads.length,2,'both revisions retained');
 assert.equal(pendingNoteProtection(state,id).length,1);
 assert.equal(listVersions(state,'note').length,1,'plaintext conflict not visible in editor/list/search');
 assert.equal(listVersions(state,'note')[0].value.lock.salt,session.salt);
 assert.throws(()=>createMarkdownArchive(state,snapshot,listVersions,v=>v.title),/Unlock conflicting/);
 const backup=validateSnapshot(snapshot(state));assert.equal(backup.records[id].heads.length,2,'emergency JSON preserves both revisions');
 assert.equal(backup.records[id].heads.find(h=>h.rev===offline.rev).value.body,offlineValue.body);
}
const wrong=(await createAccountNoteKey()).session;
assert.equal(await protectNoteConflicts(b,id,wrong),false,'not allowed without the right authenticated key');
assert.equal(await protectNoteConflicts(b,id,session),true);
assert.equal(hasPendingNoteProtection(b),false);
assert.equal(listVersions(b,'note').length,2);
const upgraded=b.records[id].heads.find(h=>h.rev===offline.rev);
assert.deepEqual(upgraded.clock,offline.clock);
assert.equal(upgraded.updated,offline.updated);
assert.equal(upgraded.created,offline.created);
assert.deepEqual((await openWithRecoveryKey(upgraded.value,token)).value.attachments,[attachment]);
assert.equal((await openWithRecoveryKey(upgraded.value,token)).value.body,offlineValue.body);
assert(!JSON.stringify(snapshot(b)).includes('Offline edit'));
for(const merged of [mergeRecords(stale,b.records),mergeRecords(b.records,stale)]){
 assert.equal(merged[id].heads.find(h=>h.rev===offline.rev).value.body,'');
 assert.ok(merged[id].heads.find(h=>h.rev===offline.rev).value.lock);
}
sync(a,b);
assert.equal(hasPendingNoteProtection(a),false);
const zip=createMarkdownArchive(a,snapshot,listVersions,v=>v.title);
const restored=await snapshotFromZip(zip);
assert.equal(restored.records[id].heads.length,2);
assert.equal((await openWithRecoveryKey(restored.records[id].heads.find(h=>h.rev===offline.rev).value,token)).value.body,offlineValue.body);
assert(!JSON.stringify([...await readZip(zip)].map(([p,d])=>[p,new TextDecoder().decode(d)])).includes('Offline edit'));
console.log('PASS concurrent edits, formatting, attachments, clocks and timestamps preserved; stale plaintext cannot overwrite encrypted upgrade; backup restore');

// A sync result can supersede the selected revision while its local draft is
// still being typed. Preserve it on an independent branch before closing UI.
const c=emptyState();c.records=structuredClone(a.records);
const draftValue={...base,body:'Unsaved local draft',attachments:[attachment]};
const draftHead=preserveDraftConflict(c,id,start,draftValue);
assert.equal(c.records[id].heads.length,3);
assert.equal(listVersions(c,'note').length,2);
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const state=emptyState();state.records={note:{kind:'note',heads:[lockedHead]}};
const events=[];
const ctx=vm.createContext({state,selected:{id,rev:start.rev,clock:start.clock,created:start.created},draft:draftValue,dirty:true,noteIsProtected,preserveDraftConflict,structuredClone,
 $:()=>({open:false}),menu:{open:false},dismissNativeMenu:()=>events.push('menu'),clearEditor:()=>{events.push('clear');ctx.selected=null;ctx.draft=null;},view:v=>events.push(v),toast:()=>{},renderFolders:()=>{},renderList:()=>{},refreshEmbeds:()=>{},save:()=>events.push('save')});
vm.runInContext(app.slice(app.indexOf('function reconcileNoteProtection(){'),app.indexOf('function updateDate(time,created)')),ctx);
ctx.reconcileNoteProtection();
assert.deepEqual(events,['save','menu','clear','list']);
assert.equal(ctx.selected,null);assert.equal(ctx.draft,null);
assert.equal(ctx.state.records[id].heads.length,2);
const recovered=pendingNoteProtection(ctx.state,id)[0];
assert.deepEqual(recovered.value,draftValue);
await protectNoteConflicts(ctx.state,id,session);
assert.equal((await openWithRecoveryKey(ctx.state.records[id].heads.find(h=>h.rev===recovered.rev).value,token)).value.body,draftValue.body);
assert.ok(app.indexOf('migrateFolderLocks(state);reconcileNoteProtection();')<app.indexOf('if(current&&selected===current)'));
console.log('PASS remote lock clears open plaintext editor and retains unsaved local draft without replacing remote lock');
