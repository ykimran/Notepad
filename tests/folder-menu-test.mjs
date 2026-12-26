import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const script=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const html=readFileSync(new URL('../dist/index.html',import.meta.url),'utf8');
const menuSource=script.slice(script.indexOf('function showListMenu(){'),script.indexOf('\nlet range=',script.indexOf('function showListMenu(){')));
let items,locked=false,native=true,current=null,called=[];const listMenu={};
const context=vm.createContext({folder:'folder-a',getFolder:()=>current,folderLocked:()=>locked,folderGrant:'folder-a',nativeAvailable:()=>native,window:{MementoNative:{authenticateFolder(){}}},$:id=>id==='listMenu'?listMenu:undefined,showMenu:(title,rows,icons,anchor)=>{assert.equal(title,'Folder options');assert.equal(icons,false);assert.equal(anchor,listMenu);items=rows;},toggleFolderLock:id=>called.push(id),renderList:()=>{},sort:'updated'});
vm.runInContext(menuSource,context);
const actionLabels=()=>Array.from(items,r=>r[0]);
const checkIcons=()=>{for(const row of items){assert.ok(row[3],row[0]);assert.ok(html.includes('id="i-'+row[3]+'"'),row[3]);}};
context.showListMenu();
assert.deepEqual(actionLabels(),['Sort by last edited','Sort by title']);checkIcons();
current={id:'folder-a',value:{name:'Work'},rev:'rev'};
context.showListMenu();
assert.deepEqual(actionLabels(),['Sort by last edited','Sort by title','Lock folder','Rename folder','Delete folder']);checkIcons();
items.find(r=>r[0]==='Lock folder')[1]();
assert.deepEqual(called,['folder-a']); // No browser confirmation before biometric action.
locked=true;context.showListMenu();checkIcons();assert.ok(actionLabels().includes('Remove folder lock'));assert.ok(actionLabels().includes('Trash in folder'));
native=false;context.showListMenu();assert.ok(!actionLabels().includes('Remove folder lock'));
assert.ok(script.includes("b.insertAdjacentHTML('afterbegin',icon(iconName))"));
console.log('PASS labeled folder-menu icons, sorting actions, no duplicate Settings and direct lock action');


assert.match(script,/menu\.classList\.toggle\('editor-action-menu',!icons&&\(anchor===\$\('editorMenu'\)\|\|anchor===\$\('listMenu'\)\)\)/);
const nativeSource=readFileSync(new URL('../android/app/src/nativePreview/java/com/memento/notes/MainActivity.kt',import.meta.url),'utf8');
assert.match(nativeSource,/val compactFolder=menu.title=="Folder options"&&!menu.icons/);
assert.match(nativeSource,/val anchored=\(menu.icons\|\|compactFolder\)&&top!=null/);
assert.match(nativeSource,/action\("menu","","",moreBounds\[0\]\?\.top\)/);
assert.match(nativeSource,/if\(!compactFolder\)\{\s*Row/);
console.log('PASS anchored compact folder menus on desktop/WebView and native Android wiring');

const css=readFileSync(new URL('../dist/style.css',import.meta.url),'utf8');
const desktop=readFileSync(new URL('../desktop/ui/desktop.css',import.meta.url),'utf8');
assert.match(css,/#menu\.editor-action-menu #menuSurface\{width:max-content;max-width:calc\(100% - 24px\)/);
assert.doesNotMatch(desktop,/#menu\.editor-action-menu #menuSurface\{[^}]*\bwidth:/);
assert.match(nativeSource,/surface\.widthIn\(max=\(w-32\.dp\)\.coerceAtLeast\(48\.dp\)\)\.width\(IntrinsicSize\.Max\)/);
console.log('PASS compact menus shrink to content and preserve viewport limits');
