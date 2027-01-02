import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const app=read('dist/app.js'),desktop=read('desktop/ui/desktop.css');
let writes=0,hidden=true;const tools={get hidden(){return hidden},set hidden(v){hidden=v;writes++}};
function cell(){return {adds:0,removes:0,classList:{add(){this.cell.adds++},remove(){this.cell.removes++}}};}
const a=cell(),b=cell();a.classList.cell=a;b.classList.cell=b;
const ctx=vm.createContext({draft:{trashed:false},editor:{contains:c=>[a,b].includes(c)},$:id=>tools,syncCellAlignment(){}});
vm.runInContext('let activeCell=null;'+app.slice(app.indexOf('function setActiveCell('),app.indexOf('function currentCell(')),ctx);
ctx.setActiveCell(a);assert.equal(a.adds,1);assert.equal(hidden,false);assert.equal(writes,1);
ctx.setActiveCell(a);assert.equal(a.adds,1);assert.equal(writes,1);
ctx.setActiveCell(b);assert.equal(a.removes,1);assert.equal(b.adds,1);assert.equal(writes,1);
ctx.setActiveCell(null);assert.equal(b.removes,1);assert.equal(hidden,true);assert.equal(writes,2);
ctx.setActiveCell(null);assert.equal(writes,2);
ctx.setActiveCell(a);ctx.draft.trashed=true;ctx.setActiveCell(a);assert.equal(a.removes,2);assert.equal(hidden,true);
assert.match(desktop,/body\[data-desktop=true\] #tableTools\{order:2;/);
assert.match(desktop,/body\[data-desktop=true\] #emptyEditor,body\[data-desktop=true\] #editing\{order:3\}/);
assert.match(desktop,/body\[data-desktop=true\] #noteScroll\{[^}]*scrollbar-gutter:stable/);
console.log('PASS table selection is idempotent, invalid cells clear and desktop table controls precede the editor');

ctx.draft.trashed=false;a.style={textAlign:''};b.style={textAlign:''};let saved=0,readCount=0;
ctx.readDraft=()=>readCount++;ctx.commitDraft=()=>saved++;ctx.currentCell=()=>a;
vm.runInContext(app.slice(app.indexOf('function alignTableCell('),app.indexOf('for(const [id,alignment] of cellAlignmentButtons)')),ctx);
assert.equal(ctx.alignTableCell('center',a),true);assert.equal(a.style.textAlign,'center');assert.equal(b.style.textAlign,'');assert.equal(saved,1);assert.equal(readCount,1);
ctx.alignTableCell('center',a);assert.equal(saved,1,'same alignment does not save again');
ctx.alignTableCell('right',a);assert.equal(a.style.textAlign,'right');ctx.alignTableCell('left',a);assert.equal(a.style.textAlign,'left');assert.equal(saved,3);
assert.equal(ctx.alignTableCell('justify',a),false);assert.equal(saved,3);ctx.draft.trashed=true;assert.equal(ctx.alignTableCell('center',a),false);
assert.match(app,/const alignment=\{l:'left',e:'center',r:'right'\}/);
assert.match(app,/if\(\['TD','TH'\]\.includes\(node.tagName\)\)\{const align=style.split/);
const html=read('dist/index.html');for(const id of ['cellAlignLeft','cellAlignCenter','cellAlignRight'])assert.match(html,new RegExp('id="'+id+'"[^>]*aria-pressed="false"'));
console.log('PASS cell-only alignment, idempotent save, shortcuts and accessible controls');

const insertBar=html.slice(html.indexOf('<div id="tableTools"'),html.indexOf('<footer id="tools"'));
for(const [id,label] of [['rowAddAbove','Add row above'],['rowAdd','Add row below'],['columnAddLeft','Add column left'],['columnAdd','Add column right']]){
 assert.ok(insertBar.includes('id="'+id+'" type="button" aria-label="'+label+'" title="'+label+'"'));assert.match(insertBar,new RegExp('id="'+id+'"[^>]*><svg'));
}
const menu=app.slice(app.indexOf('function tableMenu('),app.indexOf('const tableInsertButtons='));
assert.doesNotMatch(menu,/Add row|Add column/);for(const label of ['Delete row','Delete column','Delete table'])assert.ok(menu.includes(label));
assert.match(app,/\['rowAddAbove','rowAbove'\],\['rowAdd','rowBelow'\],\['columnAddLeft','columnLeft'\],\['columnAdd','columnRight'\]/);
assert.match(app,/tooltip\(label,tooltipAnchor\(\)\)/);assert.match(app,/const tooltipAnchor=\(\)=>button/);assert.match(app,/button\.addEventListener\('pointerenter'/);
console.log('PASS direct insert icons, accessibility labels, shared long-press tooltip and delete-only table menu');
