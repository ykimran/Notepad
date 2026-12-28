import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {normalizeFont,normalizeZoom} from '../dist/model.js';
const s=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8'),html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8'),css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
assert.match(html,/<header class="topbar">[^\n]*id="hideFolders"[^\n]*id="syncMini"[^\n]*id="settingsBtn"/);
assert.match(html,/<div class="pane-heading"><h1>Folders<\/h1><button id="folderAdd"/);
assert.match(html,/id="foldersBack"[^>]+aria-label="Show folders"/);
assert.match(css,/body\[data-android=true\] \.folder-row\{min-height:44px;padding-block:10px\}/);
assert.ok(!html.includes('bottom-status'));
assert.ok(!css.includes('nav-appear'));
assert.ok(!css.includes('max-height 130ms'));
const source=s.slice(s.indexOf('let nativeListShown='),s.indexOf('window.mementoNativeListAction='));
let open=false,frame=0,posted=0,hidden=0,dismissed=0,pending=new Map(),calls=[];
const classes=new Set();
const nodes={main:{dataset:{view:'list'},classList:{contains:c=>classes.has(c)}},search:{value:''},updateBanner:{hidden:true}};
const native={nativeList(p){posted++;calls.push(JSON.parse(p));},hideNativeList(){hidden++;},dismissNativeMenu(){dismissed++;}};
const ctx=vm.createContext({syncDrawerGesture(){},nativeListPreview:true,nativeAvailable:()=>false,smallScreen:{matches:true},state:{},normalizeFont,normalizeZoom,$:id=>nodes[id],document:{body:{dataset:{}},querySelector:()=>open?{}:null},lastRenderedList:[],noteTitle:v=>v.title,conflictLabel:()=>'',noteSummary:v=>v.summary,notePresentation:v=>({hasImage:!!v.hasImage}),selectionKey:n=>n.id+':'+n.rev,nativePageTransition:'forward',window:{MementoNative:native},requestAnimationFrame:f=>{pending.set(++frame,f);return frame;},cancelAnimationFrame:i=>pending.delete(i),getComputedStyle:()=>({getPropertyValue:()=> '#ffffff'}),folder:'all',folderTrash:null,folderName:()=> 'All Notes',selectionMode:false,selectionKeys:new Set(),trashContents:()=>[]});
vm.runInContext(source,ctx);
const tick=()=>{const work=[...pending.values()];pending.clear();work.forEach(f=>f());};
ctx.publishNativeList();ctx.publishNativeList();assert.equal(pending.size,1);tick();assert.equal(posted,1);assert.equal(calls[0].transition,'forward');
ctx.publishNativeList();tick();assert.equal(posted,1);
open=true;ctx.publishNativeList();ctx.publishNativeList();assert.equal(hidden,1);
open=false;ctx.publishNativeList();tick();assert.equal(posted,2);assert.equal(calls[1].transition,'');
nodes.main.dataset.view='folders';ctx.publishNativeList();tick();assert.equal(hidden,1);assert.equal(posted,3);assert.equal(calls[2].underDrawer,true);assert.equal(ctx.nativeListEligible(),false);assert.equal(ctx.document.body.dataset.nativeDrawer,'true');
nodes.main.dataset.view='list';classes.add('drawer-closing');ctx.publishNativeList();tick();assert.equal(posted,3);assert.equal(hidden,1);
classes.delete('drawer-closing');ctx.publishNativeList();tick();assert.equal(posted,4);assert.equal(calls[3].transition,'');assert.equal(calls[3].underDrawer,false);assert.equal(hidden,1);
// Image-bearing notes now remain in the native renderer, without image bytes.
const imageNote={id:'image-note',rev:'one',value:{title:'With image',summary:'A note',hasImage:true,attachments:[{data:'not rendered'}]}};
ctx.lastRenderedList=[imageNote];ctx.publishNativeList();tick();
assert.equal(posted,5);assert.equal(hidden,1);assert.equal(ctx.nativeListEligible(),true);
assert.equal(calls[4].rows[0].hasImage,true);assert.doesNotMatch(JSON.stringify(calls[4]),/not rendered|attachments|thumbnail/);
nodes.search.value='no matching note';ctx.lastRenderedList=[];ctx.publishNativeList();tick();
assert.equal(posted,6);assert.equal(hidden,1);assert.equal(ctx.nativeListEligible(),true);
nodes.search.value='';ctx.lastRenderedList=[imageNote];ctx.publishNativeList();tick();
assert.equal(posted,7);assert.equal(hidden,1);
nodes.main.dataset.view='editor';ctx.publishNativeList();assert.equal(hidden,2);assert.equal(ctx.document.body.dataset.nativeDrawer,undefined);
console.log('PASS drawer opens and closes above the same native list; no renderer reset or duplicate native list');

const appearance=s.slice(s.indexOf("let lastAppearance=''"),s.indexOf('function applyTheme()'));
const appearanceCalls=[],meta={},theme={bg:'#f5f6f3',panel:'#fcfcfa',paper:'#fff'};
const a=vm.createContext({state:{},androidHost:true,$:id=>id==='main'?nodes.main:{open:false},smallScreen:{matches:true},settings:{open:false},document:{body:{dataset:{font:"system"},classList:{contains:()=>false}},querySelector:()=>meta},getComputedStyle:()=>({getPropertyValue:key=>theme[key.slice(2)]}),nativeAvailable:()=>true,window:{MementoNative:{setAppearance:(...args)=>appearanceCalls.push(args)}}});
vm.runInContext(appearance,a);
for(const page of ['folders','list','editor','editor','folders']){nodes.main.dataset.view=page;a.syncNativeAppearance();}
assert.deepEqual(appearanceCalls.map(c=>c[0]),['#fcfcfa','#fff','#fcfcfa']);
console.log('PASS header sync, single navigation animation, coalesced list updates, modal hiding, matching screen colors');


// Exercise the actual navigation function in both rendering paths.
const motion=s.slice(s.indexOf("let nativePageTransition=''"),s.indexOf("let foldersCollapsed=false;"));
const pane=()=>{const names=new Set(),listeners={};return {names,listeners,addEventListener:(n,f)=>(listeners[n]??=[]).push(f),classList:{add:(...c)=>c.forEach(x=>names.add(x)),remove:(...c)=>c.forEach(x=>names.delete(x)),contains:c=>names.has(c)}};};
const views={main:{...pane(),dataset:{view:'list'}},list:pane(),folders:pane(),editor:pane()};
const timers=new Map();let timer=0,nativeEligible=true;
const m=vm.createContext({$:id=>views[id],smallScreen:{matches:true},reducedMotion:{matches:false},nativeListEligible:()=>nativeEligible,setActiveCell(){},updateToolbarVisibility(){},syncNativeAppearance(){},publishNativeList(){},rememberNotesScroll(){},restoreNotesScroll(){},setTimeout:f=>{timers.set(++timer,f);return timer;},clearTimeout:id=>timers.delete(id),document:{querySelectorAll:()=>[views.list,views.folders,views.editor]}});
vm.runInContext(motion,m);
const transition=()=>vm.runInContext('nativePageTransition',m);
m.view('folders');assert.equal(views.list.inert,true);
m.view('list');assert.equal(views.main.names.has('drawer-closing'),true);assert.equal(views.list.inert,true);assert.equal(transition(),'');assert.equal(views.list.names.size,0);
views.folders.listeners.transitionend.forEach(fn=>fn({target:views.folders,propertyName:'transform'}));assert.equal(views.main.names.size,0);assert.equal(views.list.inert,false);assert.equal(timers.size,0);
nativeEligible=false;m.view('folders');m.view('list');assert.equal(views.list.names.size,0);
const fallback=[...timers.values()][0];fallback();assert.equal(views.main.names.size,0);
m.view('editor');assert.equal(views.editor.names.has('page-forward'),true);
m.view('list');assert.equal(views.list.names.has('page-back'),true);
m.view('folders');assert.equal(views.list.names.size,0);
m.view('list');m.view('folders');assert.equal(timers.size,0);assert.equal(views.main.names.size,0);assert.equal(views.list.inert,true);
m.reducedMotion.matches=true;m.view('list');assert.equal(views.list.inert,false);assert.equal(views.main.names.size,0);
assert.match(css,/main\[data-view=list\] #folders\{transform:translateX\(-100%\)/);
console.log('PASS reversed drawer close, stationary notes, native handoff, rapid reopen, and reduced motion');

// Android system back exits the main note list and closes, rather than opens, the drawer.
let exits=[],selection=false,closedDialog=false;
const backNodes={main:{dataset:{view:'list'}}};
const back=vm.createContext({window:{},$:id=>backNodes[id],dismissNativeMenu:()=>false,document:{querySelectorAll:()=>[]},mobileKeyboard:false,keyboardShown:false,leaveEditor:v=>exits.push(v),view:v=>exits.push(v),get selectionMode(){return selection},clearSelection:()=>{selection=false},renderList:()=>{},menu:{},photoViewer:{},settings:{}});
vm.runInContext(s.slice(s.indexOf('window.mementoBack='),s.lastIndexOf('init();')),back);
assert.equal(back.window.mementoBack(),false);assert.deepEqual(exits,[]);
selection=true;assert.equal(back.window.mementoBack(),true);assert.equal(selection,false);
backNodes.main.dataset.view='folders';assert.equal(back.window.mementoBack(),true);assert.deepEqual(exits,['list']);
backNodes.main.dataset.view='editor';assert.equal(back.window.mementoBack(),true);assert.deepEqual(exits,['list','list']);
assert.match(html,/id="foldersBack"[^>]+aria-label="Show folders"><svg class="sidebar-glyph sidebar-show"/);
console.log('PASS Android Back exits notes, dismisses drawer, cancels selection and leaves editor');

assert.match(css,/#drawerScrim\{transition:opacity var\(--motion-page\) var\(--motion-soft\)\}/);
assert.match(css,/#menu\[open\]::backdrop\{animation:backdrop-in var\(--motion-popup\) var\(--motion-soft\) both\}/);
const nativeSource=readFileSync(new URL('../android/app/src/nativePreview/java/com/memento/notes/MainActivity.kt',import.meta.url),'utf8');
assert.match(nativeSource,/Color\.Black\.copy\(alpha=scrimOpacity\)/);
assert.match(nativeSource,/progress\.animateTo\(target,tween\(if\(index==null\)220 else 180/);
assert.match(nativeSource,/scrimProgress\.animateTo\(target,tween\(if\(index==null\)220 else 180/);
assert.match(s,/id==='trash'\?'Trash'/);
assert.match(s,/Moved to Trash/);
assert.match(nativeSource,/"Trash" to model.rows/);
console.log('PASS Android drawer scrim, dialog and native-menu fades; Trash label on both renderers');

assert.match(nativeSource,/if\(row.hasImage&&!row.locked\)NotebookIcon\("image"/);
assert.match(nativeSource,/if\(model.compact\)48\.dp else 60\.dp/);
assert.match(css,/body\[data-android=true\] \.note-row\{min-height:60px;margin-bottom:2px\}/);
console.log('PASS lightweight Android image indicator, native search stability and tighter row spacing');

assert.match(html,/id="hideFolders"[^>]*><svg class="sidebar-glyph sidebar-hide"/);
assert.match(css,/svg\.sidebar-hide\{--sidebar-icon:url\("\.\/sidebar-hide\.png"\)\}/);
assert.match(css,/svg\.sidebar-show\{--sidebar-icon:url\("\.\/sidebar-show\.png"\)\}/);
assert.match(nativeSource,/"sidebar"->R\.drawable\.sidebar_show/);
const showIcon=readFileSync(new URL('../dist/sidebar-show.png',import.meta.url));
assert.deepEqual(showIcon,readFileSync(new URL('../android/app/src/main/res/drawable-nodpi/sidebar_show.png',import.meta.url)));
assert.notDeepEqual(showIcon,readFileSync(new URL('../dist/sidebar-hide.png',import.meta.url)));
console.log('PASS distinct user-supplied state icons and matching native Android asset');

const host=readFileSync(new URL('../android/app/src/main/java/com/memento/notes/NotesHostActivity.java',import.meta.url),'utf8');
assert.match(host,/ALLOWED_ASSETS=.*"sidebar-hide.png","sidebar-show.png"/);
assert.match(host,/web.setBackgroundColor\(BuildConfig.NATIVE_LIST_PREVIEW\?Color.TRANSPARENT:color\)/);
assert.match(nativeSource,/web.bringToFront\(\);web.requestFocus\(\)/);
assert.match(nativeSource,/else target.bringToFront\(\)/);
assert.match(nativeSource,/val rowHeight=if\(row.summary.isEmpty\(\)\)/);
assert.match(nativeSource,/heightIn\(min=rowHeight\)/);
assert.match(nativeSource,/if\(row.summary.isNotEmpty\(\)\)Label\(row.summary/);
assert.match(nativeSource,/Modifier.size\(if\(model.selecting\)28.dp else 22.dp\)/);
assert.match(css,/body\[data-android=true\]\[data-native-drawer=true\] #list\{visibility:hidden\}/);
assert.match(s,/if\(folderGrant\)\{hideNativeList\(\);folderGrant=null/);
console.log('PASS native overlay ordering, transparent WebView, hidden duplicate list, icon allowlist and row sizes');

// A single theme tint, not a dark ripple layered over the highlighted row.
assert.match(nativeSource,/val pressed by interaction.collectIsPressedAsState\(\)/);
assert.match(nativeSource,/val highlighted=pressed\|\|/);
assert.match(nativeSource,/background\(if\(highlighted\)model.tint else Color.Transparent\)/);
assert.match(nativeSource,/combinedClickable\(interactionSource=interaction,indication=null,onClick=/);
console.log('PASS note hold uses only the themed highlight, no overlaid ripple');
