import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const script=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const start=script.indexOf('async function connectProvider(){');
const end=script.indexOf("$('connect').onclick=connectProvider;",start);
assert.ok(start>=0&&end>start);
const source=script.slice(start,end);

for(const {provider,config,key,fail} of [
 {provider:'google',config:{},key:'native-google'},
 {provider:'dropbox',config:{dropboxKey:'test-app'},key:'test-app'},
 {provider:'dropbox',config:{},key:'custom-key'},
 {provider:'google',config:{},key:'native-google',fail:true},
]){
 const calls=[];
 const nodes={clientKey:{value:'custom-key'},syncAdvanced:{open:false}};
 const context=vm.createContext({
  state:{prefs:{provider}}, $:id=>nodes[id],
  nativeAvailable:()=>true,nativeConfig:()=>config,
  confirm:()=>{throw Error('Unwanted application confirmation');},
  resetCloudReceipts:()=>calls.push('reset'),
  persist:async()=>calls.push('persist'),
  authorize:async(p,k)=>{assert.equal(p,provider);assert.equal(k,key);calls.push('authorize');if(fail)throw Error('Authorization cancelled');},
  syncUI:message=>calls.push(message||'ui'),
  sync:async()=>calls.push('sync'),
  toast:message=>calls.push('toast: '+message)
 });
 vm.runInContext(source,context);
 await context.connectProvider();
 assert.equal(context.state.prefs[provider],key);
 assert.deepEqual(calls,fail?['reset','persist','authorize','Authorization cancelled','toast: Authorization cancelled']:['reset','persist','authorize','ui','sync']);
}
console.log('PASS cloud connection proceeds directly to provider authorization; cancellation never syncs');
