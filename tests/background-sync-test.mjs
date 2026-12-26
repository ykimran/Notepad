import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const src=app.slice(app.indexOf('async function sync(){'),app.indexOf('let importingShare=false;'));
function scenario(){
 let active=true, connected=true, resolveList;
 const status=[],writes=[],toasts=[];
 const ctx=vm.createContext({
  state:{prefs:{provider:'google',google:'account',autoSync:true},records:{},lastSync:{},device:'test'},
  busy:false,syncFailed:false,cloudSessionEpoch:0,navigator:{onLine:true},foreground:()=>active,
  connected:()=>connected,hasStoredAuth:()=>false,reauthorizationRequired:()=>false,flushDraft:async()=>true,
  queue:Promise.resolve(),cloudList:()=>new Promise(r=>{resolveList=r;}),isNoteSnapshot:()=>true,
  cloudRead:async()=>({}),safeRecords:()=>({}),mergeRecords:(a,b)=>({...a,...b}),
  selected:null,folderGrant:null,folderTrash:null,folder:'all',draft:null,folderAccess:()=>true,
  structuredClone,mergeBodyBlocks(){},pruneSyncHistory(){},autoResolveNotes(){},rememberSyncBases(){},migrateFolderLocks(){},reconcileNoteProtection(){},renderFolders(){},renderList(){},persist:async()=>{},
  nativeAccountRecovery:()=>false,snapshot:s=>({records:s.records}),cloudReceipt:()=>({ok:true}),
  cloudWrite:async(p,device,data)=>writes.push({p,device,data}),
  syncUI:msg=>status.push(msg),toast:msg=>toasts.push(msg),schedulePoll(){},
 });
 vm.runInContext(src,ctx);
 return {ctx,status,writes,toasts,background(){active=false;},foreground(){active=true;},list(){resolveList([]);},ready:()=>new Promise(r=>setImmediate(r)),disconnect(){ctx.cloudSessionEpoch++;connected=false;}};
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
assert.match(app,/if\(!state\?\.prefs\.autoSync\|\|!foreground\(\)/);
assert.doesNotMatch(app,/Sync paused while app is in background/);
console.log('PASS active sync finishes after backgrounding; new work remains foreground-only and stale accounts cannot upload');
