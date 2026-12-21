import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../dist/app.js',import.meta.url),'utf8');
const part=source.slice(source.indexOf('let lastRenderedList=[]'),source.indexOf('const nativeListPreview='));
const nodes=new Map(),element=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,open:false,addEventListener(){},setAttribute(){},showModal(){this.open=true;},close(){this.open=false;}});return nodes.get(id);};
const note=(id,folder,trashed)=>({id,rev:id+'rev',value:{title:id,folder,trashed,pinned:false,body:'content',attachments:[]}});
const records=[note('deleted1','work',true),note('deleted2','work',true),note('active','work',false),note('private','locked',true)];
let edits=[],persisted=0;
const ctx=vm.createContext({$:element,folder:'trash',folderTrash:null,allNotes:()=>records.filter(n=>!n.value.deleted),noteInFolder:(n,id)=>id==='trash'?n.value.trashed&&n.value.folder!=='locked':!n.value.trashed,
 lookup:ref=>records.find(n=>n.id===ref.id&&n.rev===ref.rev&&!n.value.deleted),folderAccess:id=>id!=='locked',folderLocked:id=>id==='locked',
 state:{},navigating:false,selected:null,flushDraft:async()=>true,edit:(st,kind,id,v,rev)=>{edits.push({id,value:v});Object.assign(records.find(n=>n.id===id&&n.rev===rev).value,v);},
 persist:async()=>persisted++,renderFolders(){},renderList(){},scheduleSync(){},toast(){},forgetNativeUnlock(){},icon:id=>id});
vm.runInContext(part,ctx);
assert.equal(vm.runInContext('trashContents().length',ctx),2);
ctx.emptyTrash();assert.equal(element('permanentDeleteDialog').open,true);assert.equal(edits.length,0);assert.match(element('permanentDeleteText').textContent,/2 notes/);
await element('confirmPermanentDelete').onclick();assert.deepEqual(edits.map(e=>e.id),['deleted1','deleted2']);assert.ok(edits.every(e=>e.value.deleted&&e.value.body===''));assert.equal(persisted,1);
assert.equal(records.find(r=>r.id==='active').value.deleted,undefined);assert.equal(records.find(r=>r.id==='private').value.deleted,undefined);
ctx.folder='all';ctx.beginSelection();vm.runInContext('lastRenderedList=[allNotes().find(n=>n.id==="active")];toggleSelectAll()',ctx);assert.equal(vm.runInContext('selectionKeys.size',ctx),1);ctx.toggleSelectAll();assert.equal(vm.runInContext('selectionKeys.size',ctx),0);
console.log('PASS multi-select, select all, scoped empty-trash confirmation and one bulk save');
