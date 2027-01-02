import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const app=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const source=app.slice(app.indexOf('function resetCloudReceipts(){'),app.indexOf('function renderCloudBadge'));
const cache=new Map(),localStorage={getItem:k=>cache.get(k)||null,setItem:(k,v)=>cache.set(k,v),removeItem:k=>cache.delete(k)};
const nodes={accountEmail:{},accountEmailText:{},accountEmailCheck:{attrs:new Set(['hidden']),toggleAttribute(name,on){if(on)this.attrs.add(name);else this.attrs.delete(name);},hasAttribute(name){return this.attrs.has(name);}},accountEmailRetry:{}};
let loggedIn=true,stored=true,fail=true,wait=null,calls=0,reconnect=false;
const createContext=()=>{
 const ctx=vm.createContext({$:id=>nodes[id],localStorage,state:{prefs:{provider:'google',google:'key'},lastSync:{}},cloudSessionEpoch:0,syncFailed:false,reauthorizationRequired:()=>reconnect,connected:()=>loggedIn,hasStoredAuth:()=>stored,settings:{open:false},settingsPage:'',busy:true,foreground:()=>true,navigator:{onLine:true},refreshNativeAuth:async()=>{loggedIn=true;return true;},cloudAccountEmail:async()=>{calls++;if(wait)return wait;if(fail)throw Error('Network');return 'example@gmail.com';}});
 vm.runInContext('let snapshotCache=new Map(),snapshotCacheEpoch=-1,recoveryDirectory=null;function clearPreparedRecoveries(){}'+source,ctx);
 return ctx;
};
let ctx=createContext();
const tick=()=>new Promise(resolve=>setImmediate(resolve));
ctx.updateGoogleAccountEmail();await tick();
assert.equal(calls,1,'lookup proactively runs even during sync and outside settings');
assert.equal(nodes.accountEmail.hidden,false);
assert.match(nodes.accountEmailText.textContent,/Could not/);assert.equal(nodes.accountEmailCheck.hasAttribute('hidden'),true);
assert.equal(nodes.accountEmailRetry.hidden,false);
fail=false;nodes.accountEmailRetry.onclick();await tick();
assert.equal(nodes.accountEmailText.textContent,'example@gmail.com');assert.equal(nodes.accountEmailCheck.hasAttribute('hidden'),false);
assert.equal(nodes.accountEmailRetry.hidden,true);
assert.equal(calls,2);assert.equal(cache.size,1);
ctx.updateGoogleAccountEmail(true);ctx.updateGoogleAccountEmail();await tick();
assert.equal(calls,2,'settings and sync reuse successful lookup');
// A cold start can temporarily lack an access token and the saved credential flag.
loggedIn=stored=false;ctx=createContext();ctx.updateGoogleAccountEmail();
assert.equal(nodes.accountEmail.hidden,true);assert.equal(cache.size,1);
stored=true;ctx.busy=false;ctx.settings.open=true;ctx.settingsPage='account';
ctx.navigator.onLine=false;ctx.updateGoogleAccountEmail(true);await tick();
assert.equal(nodes.accountEmailText.textContent,'example@gmail.com','cached email visible offline after restart');
assert.equal(calls,2);
ctx.navigator.onLine=true;loggedIn=true;ctx.updateGoogleAccountEmail(true);await tick();
assert.equal(nodes.accountEmailCheck.hasAttribute('hidden'),false,'cached connected account keeps its checkmark');
assert.equal(calls,2,'token renewal and app restart do not look up email again');
// Disconnect and reconnect with same OAuth client ID must not retain old account data.
ctx.resetCloudReceipts();loggedIn=stored=false;ctx.updateGoogleAccountEmail();
assert.equal(cache.size,0);assert.equal(nodes.accountEmail.hidden,true);assert.equal(nodes.accountEmailText.textContent,'');assert.equal(nodes.accountEmailCheck.hasAttribute('hidden'),true);
let resolveEmail;wait=new Promise(resolve=>resolveEmail=resolve);
loggedIn=stored=true;ctx.updateGoogleAccountEmail();await tick();assert.equal(calls,3);
ctx.resetCloudReceipts();loggedIn=stored=false;ctx.updateGoogleAccountEmail();resolveEmail('old@gmail.com');await tick();
assert.equal(nodes.accountEmailText.textContent,'');assert.equal(nodes.accountEmail.hidden,true);assert.equal(nodes.accountEmailCheck.hasAttribute('hidden'),true);assert.equal(cache.size,0,'stale response cannot repopulate cache');
wait=null;stored=true;ctx.updateGoogleAccountEmail(true);await tick();
assert.equal(nodes.accountEmailText.textContent,'example@gmail.com','restores stored account without reconnect');assert.equal(calls,4);
reconnect=true;ctx.updateGoogleAccountEmail();assert.equal(cache.size,0);assert.equal(nodes.accountEmail.hidden,true);assert.equal(nodes.accountEmailCheck.hasAttribute('hidden'),true);
console.log('PASS account email lookup, local cache across restarts, no redundant calls, retry, disconnect and stale-response protection');

const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
assert.match(html,/<svg id="accountEmailCheck" class="sync-ok"[^>]*hidden><circle cx="12" cy="12" r="11"\/><path d="m7 12 3\.5 3\.5 6\.5-7"\/><\/svg><span id="accountEmailText">/);
assert.match(css,/\.cloud-status \.sync-ok,#accountEmail \.sync-ok\{[^}]*fill:#228343/);
console.log('PASS shared green checkmark only for known connected email');

const settingsSelectionRule=css.match(/([^{}]+)\{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none\}/g).find(rule=>rule.includes('#settings,#settings *'));
assert.ok(settingsSelectionRule,'settings selection rule exists');
for(const id of ['settings','account','toolbarConfig','whatsNewDialog']){
 assert.ok(settingsSelectionRule.includes('#'+id+',#'+id+' *'),id+' and descendants have selection disabled');
 assert.ok(html.includes('id="'+id+'"'),id+' is present');
}
assert.match(css,/:is\(#settings,#account,#toolbarConfig,#whatsNewDialog\) :is\(input:not\(\[type=checkbox\]\):not\(\[type=radio\]\),textarea,\[contenteditable=true\]\)/);
assert.match(css,/#settings #accountEmailCheck:not\(\[hidden\]\) \+ #accountEmailText\{-webkit-user-select:text;user-select:text/);
assert.match(app,/accountConnection'\)\.textContent=[^;]*linked\?'Connected'/);
console.log('PASS settings text selection scope, known email exception and Connected capitalization');
