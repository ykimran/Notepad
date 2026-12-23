import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const app=fs.readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const context=vm.createContext({
 androidHost:true,navigating:false,folderAccess:()=>true,unlocked:null,selected:null,
 $:id=>id==='editorMenu'?editorMenu:undefined,showMenu:(title,items,icons)=>{result={labels:Array.from(items,x=>x[0]),icons};},folderLocked:()=>false
});
const editorMenu={},note={id:'n',rev:'r',value:{title:'Example',body:'Text',pinned:false,folder:''}};
let result;
vm.runInContext(app.slice(app.indexOf('function showNoteMenu('),app.indexOf('function showListMenu()')),context);
context.showNoteMenu(note,{});
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Delete note'],icons:true});
context.showNoteMenu(note,editorMenu);
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Duplicate note','Save (.txt)','Delete note'],icons:false});
context.androidHost=false;context.showNoteMenu(note,{});
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Delete note'],icons:true});
context.showNoteMenu(note,editorMenu);
assert.deepEqual(result,{labels:['Pin note','Move note','Lock note','Duplicate note','Save (.txt)','Delete note'],icons:false});
context.androidHost=true; context.showNoteMenu({...note,value:{...note.value,lock:{}}},editorMenu);
assert.deepEqual(result,{labels:['Pin note','Move note','Unlock note','Delete note'],icons:false});
console.log('PASS matching Android and Windows list/editor actions; protected notes cannot export');
const main={dataset:{view:'list'},classList:{contains:()=>false}},settings={open:false},toolbar={open:false};
const menu={classList:{contains:s=>menu.classes.includes(s)},classes:[]};
const dialog={};
const dom=vm.createContext({smallScreen:{matches:true},$:id=>({main,toolbarConfig:toolbar}[id]),settings,menu,document:{querySelectorAll:()=>dom.dialogs},dialogs:[]});
vm.runInContext(app.slice(app.indexOf('function nativeBarScrim('),app.indexOf('function syncNativeAppearance(')),dom);
assert.equal(dom.nativeBarScrim(false,false),0);
main.dataset.view='folders';assert.equal(dom.nativeBarScrim(false,false),0x88/255);
assert.equal(dom.nativeBarScrim(true,false),0);
main.dataset.view='list';dom.dialogs=[menu];menu.classes=['context-menu'];
assert.ok(Math.abs(dom.nativeBarScrim(false,false)-0x55/255)<1e-8);
menu.classes.push('closing');assert.equal(dom.nativeBarScrim(false,false),0);
dom.dialogs=[settings];settings.open=true;assert.equal(dom.nativeBarScrim(true,false),0);
dom.dialogs.push(dialog);assert.ok(Math.abs(dom.nativeBarScrim(true,false)-0x70/255)<1e-8);
console.log('PASS status bar scrim matches drawer, modal, closing context menu and fullscreen settings');
