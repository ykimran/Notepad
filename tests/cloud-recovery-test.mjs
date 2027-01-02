import assert from 'node:assert/strict';
import {createAccountNoteKey} from '../dist/lock.js';
const calls=[];
let saved={provider:'google',key:'native-google',token:'test',expires:Date.now()+1000000};
globalThis.window={};
globalThis.sessionStorage={getItem:()=>JSON.stringify(saved),setItem:()=>{},removeItem:()=>{}};
globalThis.fetch=async(url,init)=>{
 calls.push({url,init});
 if(url.startsWith('https://www.googleapis.com/drive/v3/files?')){
  return new Response(JSON.stringify({files:[{id:'notes',name:'memento-v1-device.json'},{id:'key',name:'memento-recovery-v1-AAAAAAAAAAAAAAAAAAAAAA.json'}]}));
 }
 return new Response('{}');
};
const {cloudList,cloudWriteRecovery,recoveryName,isNoteSnapshot}=await import('../dist/cloud.js');
const salt='AAAAAAAAAAAAAAAAAAAAAA==',name=recoveryName(salt);
assert.equal(name,'memento-recovery-v1-AAAAAAAAAAAAAAAAAAAAAA.json');
const {token}=await createAccountNoteKey();
const files=await cloudList('google',true);
assert.equal(files.filter(isNoteSnapshot).length,1);
assert.equal(files.length,2);
assert.match(new URL(calls[0].url).searchParams.get('q'),/memento-recovery-v1/);
await cloudWriteRecovery('google',salt,token,files);
assert.equal(calls.at(-1).init.method,'PATCH');
assert(calls.at(-1).url.includes('/key?uploadType=media'));
assert.deepEqual(JSON.parse(calls.at(-1).init.body),{v:1,salt,key:token});
await cloudWriteRecovery('google',salt,token,[]);
assert.equal(calls.at(-1).init.method,'POST');
assert(calls.at(-1).init.body.includes(name));
assert.throws(()=>recoveryName('bad'));
await assert.rejects(()=>cloudWriteRecovery('google',salt,'1234',files));
console.log('PASS account recovery filenames, separation from snapshots, Google upload/update');
saved={...saved,provider:'dropbox'};
const dropbox=await import('../dist/cloud.js?dropbox');
await dropbox.cloudWriteRecovery('dropbox',salt,token,[]);
assert.equal(calls.at(-1).url,'https://content.dropboxapi.com/2/files/upload');
assert.equal(JSON.parse(calls.at(-1).init.headers['Dropbox-API-Arg']).path,'/'+name);
assert.deepEqual(JSON.parse(calls.at(-1).init.body),{v:1,salt,key:token});
console.log('PASS Dropbox account recovery upload');
