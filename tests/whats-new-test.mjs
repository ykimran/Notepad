import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const s=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const source=s.slice(s.indexOf('let startupReady=false;'),s.indexOf('window.mementoUpdateStatus='));
let displayed=0,saved=0,rendered=[],foreground=true,otherDialog=false,version='0.11';
const dialog={open:false,showModal(){this.open=true;displayed++;}};
const nodes={'whatsNewDialog':dialog,'whatsNewVersion':{},'whatsNewButton':{}};
const ctx=vm.createContext({state:{prefs:{whatsNewVersion:'0.10'}},renderWhatsNew:v=>rendered.push(v),$:key=>nodes[key],nativeAvailable:()=>true,nativeConfig:()=>({version}),foreground:()=>foreground,persist:async()=>{saved++;},document:{querySelector:()=>otherDialog||dialog.open?{}:null,querySelectorAll:()=>[]},queueMicrotask});
vm.runInContext(source,ctx);
ctx.maybeShowWhatsNew();assert.equal(displayed,0);
vm.runInContext('startupReady=true',ctx);foreground=false;ctx.maybeShowWhatsNew();assert.equal(displayed,0);
foreground=true;otherDialog=true;ctx.maybeShowWhatsNew();assert.equal(displayed,0);
otherDialog=false;ctx.maybeShowWhatsNew();assert.equal(displayed,1);assert.equal(saved,1);assert.equal(ctx.state.prefs.whatsNewVersion,'0.11');dialog.open=false;ctx.maybeShowWhatsNew();assert.equal(displayed,1);
nodes.whatsNewButton.onclick();assert.equal(displayed,2);assert.equal(saved,1);dialog.open=false;version='0.12';ctx.maybeShowWhatsNew();assert.equal(displayed,3);assert.equal(ctx.state.prefs.whatsNewVersion,'0.12');
assert.deepEqual(rendered,['0.11','0.11','0.12']);
console.log('PASS update notes once per version, foreground and modal gating, manual reopen');

