import assert from 'node:assert/strict';
import {createNoteMarkdownExport,readZip} from '../dist/backup.js';
// Minimal DOM fixture for exercising the actual conversion and ZIP writer
// without a browser. The rendered Windows test checks a real HTML template.
const text=s=>({nodeType:3,textContent:s});
function el(tag,children=[],attrs={}){
 const node={nodeType:1,tagName:tag,childNodes:children,children:children.filter(n=>n.nodeType===1),dataset:{},
 getAttribute:k=>attrs[k]??null,hasAttribute:k=>Object.hasOwn(attrs,k),querySelector:()=>null,
 querySelectorAll:tag=>children.flatMap(c=>[...(c.tagName===tag.toUpperCase()?[c]:[]),...(c.querySelectorAll?.(tag)||[])])};
 node.textContent=children.map(c=>c.textContent).join('');return node;
}
let nodes=[];
globalThis.document={createTreeWalker:()=>({nextNode:()=>null}),createElement:()=>({content:{childNodes:nodes,querySelectorAll:()=>[]}})};
const root={title:'Project',body:'markup',attachments:[]};
nodes=[el('P',[el('STRONG',[text('Bold')]),text(' '),el('EM',[text('italic')])]),el('UL',[el('LI',[text('Item')])]),el('TABLE',[el('TR',[el('TH',[text('Name')]),el('TH',[text('Value')])]),el('TR',[el('TD',[text('A')]),el('TD',[text('B')])])])];
const plain=createNoteMarkdownExport(root,'Project');
assert.equal(plain.name,'Project.md');assert.equal(plain.blob.type,'text/markdown');
const md=await plain.blob.text();
assert.match(md,/^# Project\n\n\*\*Bold\*\* \*italic\*/);
assert.match(md,/- Item/);assert.match(md,/\| Name \| Value \|\n\| --- \| --- \|\n\| A \| B \|/);
const png='data:image/png;base64,AQID';
nodes=[el('P',[text('Before image')]),el('IMG',[],{src:png}),el('P',[text('After image')])];
const attachments=[
 {name:'image-1.PNG',type:'image/png',data:png},
 {name:'data sheet (v1).pdf',type:'application/pdf',data:'data:application/pdf;base64,BAUG'}
];
const packed=createNoteMarkdownExport({...root,attachments},'Project / test');
assert.equal(packed.name,'Project _ test.zip');assert.equal(packed.blob.type,'application/zip');
const files=await readZip(packed.blob);
const zippedMd=new TextDecoder().decode(files.get('Project _ test.md'));
assert.match(zippedMd,/Before image\n+!\[image-1.png\]\(attachments\/image-1.png\)\n+After image/);
assert.match(zippedMd,/!\[image-1-2.PNG\]\(attachments\/image-1-2.PNG\)/);
assert.match(zippedMd,/\[data sheet \(v1\).pdf\]\(attachments\/data%20sheet%20%28v1%29.pdf\)/);
assert.deepEqual([...files.get('attachments/image-1.png')],[1,2,3]);
assert.deepEqual([...files.get('attachments/image-1-2.PNG')],[1,2,3]);
assert.deepEqual([...files.get('attachments/data sheet (v1).pdf')],[4,5,6]);
assert.throws(()=>createNoteMarkdownExport({...root,lock:{}},'Private'),/protection/);
nodes=[el('IMG',[],{src:'https://example.com/image.png'})];
assert.throws(()=>createNoteMarkdownExport(root,'Invalid'),/embedded image/);
console.log('PASS Markdown formatting, single-file export, linked ZIP assets and duplicate filenames, protected and invalid exports');
