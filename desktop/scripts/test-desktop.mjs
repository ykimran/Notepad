import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
globalThis.document={body:{dataset:{}}};
let db=null;
let saved=false;
let commands=[];
globalThis.window={__TAURI__:{core:{invoke:async(name,args={})=>{
 commands.push([name,args]);
 if(name==='desktop_info')return {version:'0.1.0',portable:true};
 if(name==='desktop_read')return db;
 if(name==='desktop_write'){db=args.notebook;return;}
 if(name==='desktop_save_file'){saved=true;return true}
 if(name==='desktop_auth_present')return true;
 if(name==='desktop_google_auth')return {token:'test-token',expiresIn:3600,stored:true};
 if(name==='desktop_clear_auth')return;
 throw Error('Unexpected command '+name);
}}},dispatchEvent(){}};
const {desktop}=await import('../frontend/desktop.js');
await desktop.init();assert.equal(document.body.dataset.portable,'true');assert.equal(await desktop.read(),null);
await desktop.write({schema:1,device:'test',prefs:{},records:{id:{kind:'note'}}});
assert.equal((await desktop.read()).records.id.kind,'note');
await desktop.saveBlob(new Blob(['notepad']),'backup.txt');assert.equal(saved,true);
let result=await desktop.google('test-id','test-secret','v','c','s');assert.equal(result.token,'test-token');
assert.equal(desktop.hasStoredAuth('google','test-id'),true);desktop.clearAuth();assert.equal(desktop.hasStoredAuth('google','test-id'),false);
const app=readFileSync(new URL('../frontend/app.js',import.meta.url),'utf8');
assert.match(app,/function readDb\(\)\{return desktop.read\(\);\}/);
assert.match(app,/Fingerprint-protected note\. Unlock it on Android/);
assert.match(app,/window\.notepadPrepareClose=async/);
assert.doesNotMatch(app,/navigator\.serviceWorker\.register/);
console.log('PASS desktop SQLite bridge, save dialog bridge, credential state, close and protected-note safeguards');
