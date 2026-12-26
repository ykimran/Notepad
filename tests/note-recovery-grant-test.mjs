import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createAccountNoteKey,sealNote,openWithRecoveryKey,isRecoveryKey} from '../dist/lock.js';
const source=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const start=source.indexOf('async function accountRecovery(note){'),end=source.indexOf('async function decryptAuthenticated',start);
const {session,token}=await createAccountNoteKey();
const value=await sealNote({title:'Title',body:'<p>Encrypted shared note</p>',attachments:[]},session);
const note={id:'shared-note',value};
const context={
 state:{prefs:{provider:'google',google:'client-id'}},cloudSessionEpoch:0,
 connected:()=>true,hasStoredAuth:()=>true,foreground:()=>true,
 cloudList:async()=>[{name:'recovery'}],cloudRead:async()=>({v:1,salt:value.lock.salt,key:token}),recoveryName:()=> 'recovery',
 openWithRecoveryKey,isRecoveryKey,nativeNoteLock:()=>true,
 nativeUnlock:async(method,id,salt,key)=>{
  assert.equal(method,'enrollNoteUnlock');assert.equal(id,note.id);assert.equal(salt,value.lock.salt);assert.equal(key,token);
  return {status:'ok'};
 },
 forgetNativeUnlock:()=>{context.forgot=true;},
};
vm.createContext(context);vm.runInContext(source.slice(start,end),context);
assert.equal((await context.accountRecovery(note)).value.body,'<p>Encrypted shared note</p>');
context.nativeUnlock=async()=>({status:'cancel'});
assert.equal(await context.accountRecovery(note),null,'device authentication is required before showing recovered content');
context.nativeUnlock=async()=>{context.cloudSessionEpoch++;return {status:'ok'};};
assert.equal(await context.accountRecovery(note),null,'switching accounts mid-authentication invalidates recovery');
assert.equal(context.forgot,true,'stale recovered key is not retained');
console.log('PASS portable note recovery: shared encryption, native authentication gate, account-switch guard');
