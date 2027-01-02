import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const context=vm.createContext({
 androidHost:true,navigating:false,state:{},resolvableHeads:()=>[],folderAccess:()=>true,unlocked:null,selected:null,
 $:id=>id==='editorMenu'?editorMenu:undefined,showMenu:(title,items,icons)=>{result={labels:Array.from(items,x=>x[0]),icons};},folderLocked:()=>false
});
const editorMenu={},note={id:'n',rev:'r',value:{title:'Example',body:'Text',pinned:false,folder:''}};
let result;
vm.runInContext(app.slice(app.indexOf('function showNoteMenu('),app.indexOf('function showListMenu()')),context);
context.showNoteMenu(note,{});
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Delete note'],icons:false});
context.showNoteMenu(note,editorMenu);
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Duplicate note','Save (.md)','Delete note'],icons:false});
context.androidHost=false;context.showNoteMenu(note,{});
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Delete note'],icons:false});
context.showNoteMenu(note,editorMenu);
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Duplicate note','Save (.md)','Delete note'],icons:false});
context.androidHost=true; context.showNoteMenu({...note,value:{...note.value,lock:{}}},editorMenu);
assert.deepEqual(result,{labels:['Pin note','Move note','Unlock note','Delete note'],icons:false});
console.log('PASS matching Android and Windows list/editor actions; protected notes cannot export');
const main={dataset:{view:'list'},classList:{contains:s=>main.classes.includes(s)},classes:[]};
const settings={open:false,opacity:1},toolbar={open:false,opacity:1},drawer={opacity:1};
const menu={open:true,classList:{contains:s=>menu.classes.includes(s)},classes:[],opacity:1};
const dialog={open:true,opacity:1};
const calls=[],frames=new Map();let handle=0,now=0;
const dom=vm.createContext({
 androidHost:true,smallScreen:{matches:true},$:id=>({main,toolbarConfig:toolbar,drawerScrim:drawer}[id]),settings,menu,
 document:{querySelectorAll:()=>dom.dialogs},dialogs:[],
 getComputedStyle:(element,pseudo)=>{if(!pseudo&&element!==drawer)return {overlay:element.overlay||'none'};return {opacity:String(element.opacity)}},
 performance:{now:()=>now},requestAnimationFrame:fn=>{frames.set(++handle,fn);return handle},
 window:{MementoNative:{setSystemBarScrim:(...args)=>{assert.equal(args.length,1);calls.push(args[0]);}}}
});
vm.runInContext(app.slice(app.indexOf("let lastAppearance=''"),app.indexOf('function syncNativeAppearance(')),dom);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);
assert.equal(dom.nativeBarScrim(false,false),0);
main.dataset.view='folders';near(dom.nativeBarScrim(false,false),0x88/255);
drawer.opacity=.45;near(dom.nativeBarScrim(false,false),0x88/255*.45);
assert.equal(dom.nativeBarScrim(true,false),0);
main.dataset.view='list';main.classes=['drawer-closing'];drawer.opacity=.6;near(dom.nativeBarScrim(false,false),0x88/255*.6);
drawer.opacity=0;assert.equal(dom.nativeBarScrim(false,false),0);
main.classes=[];dom.dialogs=[menu];menu.classes=['context-menu'];menu.opacity=1;
near(dom.nativeBarScrim(false,false),0x55/255);
menu.classes.push('closing');menu.opacity=.5;near(dom.nativeBarScrim(false,false),0x55/255*.5);
menu.opacity=0;assert.equal(dom.nativeBarScrim(false,false),0);
dom.dialogs=[settings];settings.open=true;assert.equal(dom.nativeBarScrim(true,false),0);
dom.dialogs.push(dialog);dialog.opacity=.75;near(dom.nativeBarScrim(true,false),0x70/255*.75);
dialog.open=false;dialog.overlay='auto';near(dom.nativeBarScrim(true,false),0x70/255*.75);dialog.overlay='none';assert.equal(dom.nativeBarScrim(true,false),0);
// Simulate actual painted frames; dismissal must fade from the current alpha,
// never start a delayed second animation or go dark after closing.
settings.open=false;dom.dialogs=[];main.dataset.view='folders';drawer.opacity=0;
const tick=t=>{now=t;const work=[...frames.values()];frames.clear();work.forEach(fn=>fn(now));};
dom.scheduleNativeBarScrim();dom.scheduleNativeBarScrim();assert.equal(frames.size,1);
tick(0);assert.deepEqual(calls,[]);
drawer.opacity=.4;tick(50);near(calls.at(-1),0x88/255*.4);
drawer.opacity=1;tick(250);near(calls.at(-1),0x88/255);
tick(470);assert.equal(frames.size,0);
main.dataset.view='list';main.classes=['drawer-closing'];drawer.opacity=1;
dom.scheduleNativeBarScrim();tick(470);assert.equal(calls.length,2);
drawer.opacity=.42;tick(550);near(calls.at(-1),0x88/255*.42);
drawer.opacity=0;tick(850);assert.equal(calls.at(-1),0);
main.classes=[];dom.scheduleNativeBarScrim();tick(1400);assert.equal(calls.length,4);assert.equal(frames.size,0);
const native=fs.readFileSync(new URL('../android/app/src/nativePreview/java/com/memento/notes/MainActivity.kt',import.meta.url),'utf8');
assert.match(native,/val scrimOpacity=\.32f\*scrimProgress\.value\s+SideEffect\{onScrim\(scrimOpacity\)\}/);
assert.match(native,/Color\.Black\.copy\(alpha=scrimOpacity\)/);
assert.match(native,/coroutineScope\{[\s\S]*launch\{progress\.animateTo[\s\S]*launch\{scrimProgress\.animateTo[\s\S]*if\(index!=null\)finish\(index\)/);
const host=fs.readFileSync(new URL('../android/app/src/main/java/com/memento/notes/NotesHostActivity.java',import.meta.url),'utf8');
assert.match(host,/setSystemBarScrim\(float opacity\)/);
assert.doesNotMatch(host,/animateSystemBarScrim|systemBarAnimation/);
console.log('PASS system bars sample actual drawer/modal fade frames, and native menus use the same composed scrim opacity');
