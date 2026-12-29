import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {emptyState} from '../dist/model.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=read('dist/app.js'),css=read('dist/style.css'),html=read('dist/index.html');
const text=nodeValue=>({nodeType:3,nodeValue});
const tag=(nodeName,...childNodes)=>({nodeType:1,nodeName,childNodes});
const content={nodeType:11,childNodes:[tag('DIV',text('Promotional SMS : *7#')),tag('DIV',tag('B',text('Grameenphone')),text(' ×121×1101#')),tag('DIV',text('Banglalink'))]};
const prefs=emptyState().prefs;
const preview=vm.createContext({state:{prefs},document:{createElement:()=>({content})}});
vm.runInContext(app.slice(app.indexOf('const presentationCache='),app.indexOf('let folderGrant=')),preview);
const v={title:'BTRC',body:'example',attachments:[]};
assert.equal(prefs.preview,'first-line');
assert.equal(preview.noteSummary(v),'Promotional SMS : *7#');
prefs.preview='excerpt';assert.equal(preview.noteSummary(v),'Promotional SMS : *7#','removed option migrates to first line');
prefs.preview='none';assert.equal(preview.noteSummary(v),'');assert.equal(preview.noteSummary({...v,lock:{}}),'');
assert.equal(preview.noteMatches(v,'banglalink'),true,'hidden previews do not restrict search');
prefs.preview='first-line';
assert.equal(preview.noteSummary({...v,lock:{}}),'Locked');
const image={name:'photo.png',type:'image/png',data:'data:image/png;base64,AAA'};
assert.equal(preview.notePresentation({...v,attachments:[image]}).hasImage,true);
assert.equal(preview.notePresentation({...v,body:'<p>Picture</p><img src="data:image/png;base64,AAA">'}).hasImage,true);
assert.equal(preview.notePresentation({...v,attachments:[image],lock:{}}).hasImage,false);
assert.equal(preview.notePresentation(v).hasImage,false);
assert.match(app,/note-image-indicator.*icon\('image'\)/);
assert.doesNotMatch(app,/note-thumbnail/);

assert.match(css,/\.cloud-status\{user-select:none/);
assert.match(css,/#photoViewer\{width:calc\(100vw/);
assert.match(html,/<dialog id="photoViewer"[^>]*><div id="photoStage"><div id="photoFrame"><img id="previewPhoto"/);
assert.doesNotMatch(html,/photo-viewer-bar/);
assert.match(html,/<select id="notePreview"><option value="first-line">First line<\/option><option value="none">None<\/option><\/select>/);
assert.doesNotMatch(html,/Full excerpt/);
assert.match(app,/if\(summary\)w.append\(el\('small','',summary\)\)/);
assert.match(app,/JSON.stringify\(\[folder,search,selectionMode,state.prefs.preview==='none'/);
const nodes=Object.fromEntries(['updateBanner','updateBannerVersion','updateBannerAction','dismissUpdateBanner','checkUpdate'].map(k=>[k,{}]));
let dialog=false,foreground=true,checks=0,save=true,opens=0,pressed=0;
let timerId=0;const timers=new Map();
nodes.updateBanner.classList={remove(){},add(){}};
nodes.updateBanner.style={removeProperty(){},setProperty(){}};

nodes.checkUpdate.click=()=>pressed++;
const context=vm.createContext({
 $:id=>nodes[id],androidHost:false,nativeListEligible:()=>false,reducedMotion:{matches:false},setTimeout:(f,ms)=>{timers.set(++timerId,{f,ms});return timerId;},clearTimeout:id=>timers.delete(id),startupReady:true,foreground:()=>foreground,document:{querySelector:()=>dialog?{}:null,querySelectorAll:()=>[]},
 window:{MementoNative:{checkUpdateAvailability(){checks++;}}},nativeAvailable:()=>true,publishNativeList(){},
 flushDraft:async()=>save,showSettings:()=>opens++,openSettingsPage:p=>assert.equal(p,'updates'),queueMicrotask
});
vm.runInContext(app.slice(app.indexOf('let updateCheckStarted='),app.indexOf("$('checkUpdate').onclick=")),context);
context.startAutomaticUpdateCheck();context.startAutomaticUpdateCheck();assert.equal(checks,1);
dialog=true;context.window.mementoUpdateAvailable('0.21.0');assert.equal(nodes.updateBanner.hidden,true);
dialog=false;context.maybeOfferUpdate();assert.equal(nodes.updateBanner.hidden,false);
assert.equal(nodes.updateBannerVersion.textContent,'Version 0.21.0');
save=false;await context.acceptUpdateOffer();assert.equal(pressed,0);assert.equal(nodes.updateBanner.hidden,false);
save=true;await context.acceptUpdateOffer();assert.equal(pressed,1);assert.equal(opens,1);assert.equal(nodes.updateBanner.hidden,true);
context.window.mementoUpdateAvailable('0.22.0');context.dismissUpdateOffer();assert.equal(nodes.updateBanner.hidden,true);
context.window.mementoUpdateAvailable('<invalid>');assert.equal(nodes.updateBanner.hidden,true);
context.window.mementoUpdateAvailable('0.24.0');
const auto=[...timers.values()].find(t=>t.ms===3000);assert.ok(auto);auto.f();
const fade=[...timers.values()].find(t=>t.ms===220);assert.ok(fade);fade.f();assert.equal(nodes.updateBanner.hidden,true);
const java=read('android/app/src/main/java/com/memento/notes/AppUpdater.java');
assert.match(java,/void checkAvailability\(\)/);assert.match(java,/if\(manualRequested\)\{manualRequested=false;check\(\);\}/);
assert.match(read('android/app/src/nativePreview/java/com/memento/notes/MainActivity.kt'),/action\("update","","",null\)/);
console.log('PASS first-line and title-only toggle, photo sizing, non-selectable status and launch update banner');
