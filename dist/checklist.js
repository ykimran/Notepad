// Continue actual checkbox rows, including checklists created by older versions.
// Return false for ordinary paragraphs, cross-row selections or unsupported caret locations.
export function continueChecklist(editor,selection){
 if(!selection?.rangeCount)return false;
 const doc=editor.ownerDocument,r=selection.getRangeAt(0);
 const parent=n=>n?.nodeType===1?n:n?.parentElement;
 function item(n){
  for(let node=parent(n);node&&node!==editor&&editor.contains(node);node=node.parentElement){
   if(['DIV','P','LI'].includes(node.tagName)&&node.querySelector(':scope > input[type=checkbox]'))return node;
  }
  return null;
 }
 const row=item(r.startContainer);
 if(!row||item(r.endContainer)!==row)return false;
 const checkbox=row.querySelector(':scope > input[type=checkbox]');
 const caret=doc.createRange(),position=(target,offset)=>{caret.setStart(target,offset);caret.collapse(true);selection.removeAllRanges();selection.addRange(caret);};
 // Do not split the checkbox itself; normal text selections begin after it.
 const start=doc.createRange();start.setStartAfter(checkbox);start.collapse(true);
 if(r.compareBoundaryPoints(0,start)<0){if(!r.collapsed)return false;r.setStartAfter(checkbox);r.collapse(true);}
 if(!r.collapsed)r.deleteContents();
 const empty=!row.textContent.replace(/[\s\u200b\ufeff]/g,'')&&!row.querySelector('img,table,ul,ol');
 if(empty){row.replaceChildren(doc.createElement('br'));position(row,0);return true;}
 const tail=doc.createRange();tail.selectNodeContents(row);tail.setStart(r.startContainer,r.startOffset);
 const contents=tail.extractContents();
 const next=doc.createElement(row.tagName==='LI'?'li':'div'),box=doc.createElement('input'),gap=doc.createTextNode('\u00a0');
 if(row.dataset.indent)next.dataset.indent=row.dataset.indent;box.type='checkbox';box.contentEditable='false';next.append(box,gap,contents);row.after(next);position(gap,1);return true;
}
