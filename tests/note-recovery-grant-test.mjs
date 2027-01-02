import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createAccountNoteKey,sealNote,openWithRecoveryKey,isRecoveryKey} from '../dist/lock.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const start=source.indexOf('async function accountRecovery(note){'),end=source.indexOf('async function openNote(n){',start);
const {session,token}=await createAccountNoteKey();
const value=await sealNote({title:'Title',body:'<p>Encrypted shared note</p>',attachments:[]},session);
const note={id:'shared-note',value},file={name:'recovery'},toasts=[];
let reads=0,lists=0;
const context={
 state:{prefs:{provider:'google',google:'client-id'}},cloudSessionEpoch:0,
 connected:()=>true,hasStoredAuth:()=>true,foreground:()=>true,
 cloudList:async()=>{lists++;return [file];},cloudRead:async()=>{reads++;return {v:1,salt:value.lock.salt,key:token};},recoveryName:()=> 'recovery',
 openWithRecoveryKey,isRecoveryKey,nativeNoteLock:()=>true,isNoteSnapshot:()=>false,
 window:{MementoNative:{hasNoteUnlock:()=>false}},setTimeout,clearTimeout,
 toast:message=>toasts.push(message),
 nativeUnlock:async(method,id,salt,key)=>{
  assert.equal(method,'enrollNoteUnlock');assert.equal(id,note.id);assert.equal(salt,value.lock.salt);assert.equal(key,token);
  return {status:'ok'};
 },
 forgetNativeUnlock:()=>{context.forgot=true;},
};
vm.createContext(context);vm.runInContext(source.slice(start,end),context);
assert.equal((await context.accountRecovery(note)).opened.value.body,'<p>Encrypted shared note</p>');
assert.equal(lists,1);assert.equal(reads,1);
await context.prepareSyncedRecovery('google','client-id',0,[file],[note]);
assert.equal(reads,2,'newly synced account recovery key was prepared');
assert.equal((await context.openLockedNote(note)).value.body,'<p>Encrypted shared note</p>');
assert.equal(lists,1,'recent sync directory avoids relisting cloud account');
assert.equal(reads,2,'one-shot foreground prefetch avoids a second download');
context.nativeUnlock=async()=>({status:'cancel'});
assert.equal(await context.openLockedNote(note),null,'device authentication is required before showing recovered content');
assert.deepEqual(toasts,[],'normal biometric or Windows Hello cancel emits no warning');
context.nativeUnlock=async()=>({status:'unavailable'});
assert.equal(await context.openLockedNote(note),null);
assert.match(toasts.pop(),/Set up a fingerprint/);
context.nativeUnlock=async()=>({status:'error'});
assert.equal(await context.openLockedNote(note),null);
assert.match(toasts.pop(),/authentication failed/);
context.nativeUnlock=async()=>{context.cloudSessionEpoch++;return {status:'ok'};};
assert.equal(await context.openLockedNote(note),null,'switching accounts mid-authentication invalidates recovery');
assert.equal(context.forgot,true,'stale recovered key is not retained');
assert.deepEqual(toasts,[]);
await context.prepareSyncedRecovery('google','client-id',1,[file],[note]);
const readsBefore=reads;context.clearPreparedRecoveries();
context.nativeUnlock=async()=>({status:'cancel'});
await context.openLockedNote(note);assert.equal(reads,readsBefore+1,'clearing foreground prefetch prevents reusing pending keys');
context.cloudList=async()=>[];context.cloudSessionEpoch++;assert.equal(await context.openLockedNote(note),null);
assert.match(toasts.pop(),/Connect and sync the cloud account/);
console.log('PASS portable note recovery, prefetch reuse, native authentication gate, cancellation, error distinction, account-switch guard and cleanup');
