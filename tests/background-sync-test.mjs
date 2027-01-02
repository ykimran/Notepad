import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const src=app.slice(app.indexOf('let snapshotCache=new Map()'),app.indexOf('let importingShare=false;'));
function scenario(){
 let active=true, connected=true, resolveList;
 const status=[],writes=[],toasts=[],reads=[];
 const ctx=vm.createContext({
  state:{prefs:{provider:'google',google:'account',autoSync:true},records:{},lastSync:{},device:'test'},
  busy:false,exportBusy:false,backupBusy:false,backupRestoring:false,syncFailed:false,cloudSessionEpoch:0,navigator:{onLine:true},foreground:()=>active,
  connected:()=>connected,hasStoredAuth:()=>false,reauthorizationRequired:()=>false,flushDraft:async()=>true,
  queue:Promise.resolve(),cloudList:()=>new Promise(r=>{resolveList=r;}),isNoteSnapshot:()=>true,
  cloudRead:async(p,file)=>{reads.push(file.id);return {records:file.records||{}};},safeRecords:data=>data.records,mergeRecords:(a,b)=>({...a,...b}),
  selected:null,folderGrant:null,folderTrash:null,folder:'all',draft:null,folderAccess:()=>true,
  structuredClone,crypto:globalThis.crypto,TextEncoder,Uint8Array,mergeBodyBlocks(){},pruneSyncHistory(){},autoResolveNotes(){},rememberSyncBases(){},migrateFolderLocks(){},reconcileNoteProtection(){},renderFolders(){},renderList(){},persist:async()=>{},
  nativeAccountRecovery:()=>false,snapshot:s=>({records:s.records}),cloudReceipt:()=>({ok:true}),
  cloudWrite:async(p,device,data)=>writes.push({p,device,data}),
  syncUI:msg=>status.push(msg),toast:msg=>toasts.push(msg),schedulePoll(){},scheduleBackupCheck(){},
 });
 vm.runInContext(src,ctx);
 return {ctx,status,writes,toasts,reads,background(){active=false;},foreground(){active=true;},list(files=[]){resolveList(files);},ready:()=>new Promise(r=>setImmediate(r)),disconnect(){ctx.cloudSessionEpoch++;connected=false;}};
}
let a=scenario();
let pending=a.ctx.sync();await a.ready();assert.equal(a.ctx.busy,true);
a.background();a.list();await pending;
assert.equal(a.writes.length,1,'inflight transaction writes after switching apps');
assert.equal(a.status.at(-1),'Synced successfully.');assert.ok(a.ctx.state.lastSync.google);
assert.equal(a.ctx.busy,false);assert.equal(a.ctx.syncFailed,false);assert.deepEqual(a.toasts,[]);
await a.ctx.sync();assert.equal(a.writes.length,1,'no new automatic sync starts while backgrounded');
a=scenario();pending=a.ctx.sync();await a.ready();a.background();a.disconnect();a.list();await pending;
assert.equal(a.writes.length,0,'account change still cancels an inflight transaction');
assert.equal(a.ctx.syncFailed,false);assert.equal(a.status.at(-1),undefined,'no stale error on a new account');
assert.match(app,/if\(pollTimer\|\|!state\?\.prefs\.autoSync\|\|!foreground\(\)/);
assert.match(app,/if\(!state\|\|!foreground\(\)\|\|!canSync\(\)\|\|\(!state\.prefs\.autoSync&&!interruptedAndroidSync\(\)\)\)/);
assert.doesNotMatch(app,/Sync paused while app is in background/);
console.log('PASS active sync finishes after backgrounding; new work remains foreground-only and stale accounts cannot upload');

// Unchanged metadata avoids downloads and an exact own snapshot avoids writes.
a=scenario();const own={id:'own',name:'memento-v1-test.json',revision:'2',records:{}};const other={id:'remote',name:'memento-v1-other.json',revision:'4',records:{}};
pending=a.ctx.sync();await a.ready();a.list([own,other]);await pending;assert.equal(a.reads.length,2);assert.equal(a.writes.length,0);
pending=a.ctx.sync();await a.ready();a.list([own,other]);await pending;assert.equal(a.reads.length,2,'unchanged snapshots are reused');assert.equal(a.writes.length,0);
pending=a.ctx.sync();await a.ready();a.list([own,{...other,revision:'5',records:{newNote:{}}}]);await pending;assert.equal(a.reads.length,3);assert.equal(a.writes.length,1,'changed remote data is merged and uploaded');
pending=a.ctx.sync();await a.ready();a.list([{...own,revision:'3',records:{newNote:{}}},{...other,revision:'5',records:{newNote:{}}}]);await pending;assert.equal(a.reads.length,4,'own uploaded file is revalidated');
a.ctx.cloudSessionEpoch++;pending=a.ctx.sync();await a.ready();a.list([own,other]);await pending;assert.equal(a.reads.length,6,'session changes invalidate cache');
console.log('PASS revision-sensitive snapshot reuse, unchanged-upload skip and account isolation');
