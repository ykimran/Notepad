// Obsidian-compatible source markers, stored as editable semantic HTML.
// No remote assets or additional rendering framework.
export const calloutTypes={
 note:'note',abstract:'abstract',summary:'abstract',tldr:'abstract',info:'info',todo:'todo',
 tip:'tip',hint:'tip',important:'tip',success:'success',check:'success',done:'success',
 question:'question',help:'question',faq:'question',warning:'warning',caution:'warning',attention:'warning',
 failure:'failure',fail:'failure',missing:'failure',danger:'danger',error:'danger',
 bug:'bug',example:'example',quote:'quote',cite:'quote'
};
export const validCalloutType=type=>typeof type==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(type);
export const defaultCalloutTitle=type=>type[0].toUpperCase()+type.slice(1).replace(/-/g,' ');
export const escapeHTML=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function readCalloutHeader(line){
 const m=/^\s*\[!([a-z][a-z0-9-]{0,39})\]([+-])?(?:[ \t]+(.*?))?\s*$/i.exec(line);
 if(!m)return null;
 const type=m[1].toLowerCase(),custom=!!m[3]?.trim();
 return {type,fold:m[2]||'',title:custom?m[3].trim():defaultCalloutTitle(type),custom};
}
export function calloutHTML(header,body=''){
 const {type,fold,title,custom}=header,tag=fold?'details':'blockquote',heading=fold?'summary':'div';
 return '<'+tag+' data-callout="'+type+'"'+(fold?' data-callout-fold="'+fold+'"'+(fold==='+'?' open':''):'')+'><'+heading+' data-callout-title=""'+(fold?' contenteditable="false"':'')+(custom?' data-callout-custom=""':'')+'>'+escapeHTML(title)+'</'+heading+'><div data-callout-body="">'+(body||'<div><br></div>')+'</div></'+tag+'>';
}
export function installMarkdownFormatting(marked){
 marked.use({renderer:{
  blockquote(token){
   const lines=token.text.split('\n'),header=readCalloutHeader(lines[0]);
   if(!header)return false;
   return calloutHTML(header,marked.parse(lines.slice(1).join('\n')));
  }
 },extensions:[{
  name:'highlight',level:'inline',
  start(src){return /==(?!=)/.exec(src)?.index;},
  tokenizer(src){const m=/^==(?!=)([^\n]+?)==(?!=)/.exec(src);if(!m||!m[1].trim()||m[1].startsWith('=')||m[1].endsWith('='))return;return {type:'highlight',raw:m[0],tokens:this.lexer.inlineTokens(m[1])};},
  renderer(token){return '<mark>'+this.parser.parseInline(token.tokens)+'</mark>';}
 }]});
 return marked;
}
// Upgrade legacy plain blockquotes and literal highlight text without touching code
// or replacing existing formatted child nodes. Only marker ranges are removed.
export function normalizeMarkdownDOM(root){
 const doc=root.ownerDocument||document;
 for(const quote of [...root.querySelectorAll('blockquote:not([data-callout])')]){
  const first=quote.firstElementChild,host=first&&['P','DIV'].includes(first.tagName)&&!quote.firstChild?.textContent?.trim()?first:(first===quote.firstChild&&['P','DIV'].includes(first?.tagName)?first:quote);
  let line='',last=null,br=null;
  for(const node of host.childNodes){
   if(node.nodeType===1&&node.tagName==='BR'){br=node;break;}
   if(node.nodeType===1&&/^(DIV|P|UL|OL|BLOCKQUOTE|DETAILS|TABLE|PRE|HR)$/.test(node.tagName))break;
   line+=node.textContent||'';last=node;
  }
  const header=readCalloutHeader(line);if(!header||!last)continue;
  const tmp=doc.createElement('template');tmp.innerHTML=calloutHTML(header,'<div><br></div>');
  const callout=tmp.content.firstElementChild,body=callout.querySelector('[data-callout-body]');
  const r=doc.createRange();r.setStart(host,0);r.setEndAfter(br||last);r.deleteContents();
  if(host!==quote&&!host.textContent.trim()&&!host.querySelector('img,input,br,table,blockquote,details'))host.remove();
  body.replaceChildren(...quote.childNodes);if(!body.childNodes.length)body.innerHTML='<div><br></div>';
  quote.replaceWith(callout);
 }
 for(const run of highlightRuns(root))convertHighlightRun(run);

}
// Adjacent text nodes can be separated by bold/italic/underline DOM nodes. Build
// logical inline runs, never crossing block, line-break, link, code or widget boundaries.
const highlightBoundary=/^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|DETAILS|SUMMARY|TABLE|TR|TD|TH|BR|HR)$/;
const highlightExcluded='pre,code,mark,a,[data-callout-title],[contenteditable="false"],img,input,svg';
export function highlightRuns(root){
 const runs=[];let current=[];
 const flush=()=>{if(current.length)runs.push(current);current=[];};
 const visit=node=>{
  if(node.nodeType===3){if(node.data)current.push(node);return;}
  if(node.nodeType!==1&&node.nodeType!==11)return;
  if(node.nodeType===1&&node.matches(highlightExcluded)){flush();return;}
  const boundary=node.nodeType===1&&highlightBoundary.test(node.tagName);
  if(boundary)flush();
  for(const child of node.childNodes)visit(child);
  if(boundary)flush();
 };
 visit(root);flush();return runs;
}
function positionAt(nodes,position,end=false){
 for(let i=0;i<nodes.length;i++){const n=nodes[i];if(position<n.length||(position===n.length&&(end||i===nodes.length-1)))return [n,position];position-=n.length;}
 return [nodes.at(-1),nodes.at(-1).length];
}
function stripEdge(fragment,count,fromEnd=false){
 const walker=fragment.ownerDocument.createTreeWalker(fragment,4),nodes=[];let node;
 while(node=walker.nextNode())nodes.push(node);if(fromEnd)nodes.reverse();
 for(const n of nodes){const len=Math.min(count,n.length);n.deleteData(fromEnd?n.length-len:0,len);count-=len;if(!count)break;}
}
export function wrapHighlightRange(range){
 const doc=range.startContainer.ownerDocument,mark=doc.createElement('mark');
 const fragment=range.extractContents();stripEdge(fragment,2);stripEdge(fragment,2,true);
 // Literal emphasis is accepted when typed/pasted in one text node; extracted
 // rich formatting is otherwise preserved as-is.
 if(fragment.childNodes.length===1&&fragment.firstChild.nodeType===3)appendHighlightText(mark,fragment.textContent);
 else mark.append(fragment);
 range.insertNode(mark);return mark;
}
function convertHighlightRun(nodes){
 const source=nodes.map(n=>n.data).join(''),matches=[...source.matchAll(/(?<![=\\])==(?!=)([^\n]+?)==(?!=)/g)].filter(m=>m[1].trim()&&!m[1].endsWith('='));
 // Re-resolve offsets in the original nodes from right to left, so previous
 // matches are unaffected by splitting later nodes.
 for(const match of matches.reverse()){
  const a=positionAt(nodes,match.index),b=positionAt(nodes,match.index+match[0].length,true);
  if(!a[0].isConnected&&!a[0].parentNode||!b[0].isConnected&&!b[0].parentNode)continue;
  const r=a[0].ownerDocument.createRange();try{r.setStart(...a);r.setEnd(...b);wrapHighlightRange(r);}catch{}
 }
}
export function typedHighlightRange(root,node,offset){
 const run=highlightRuns(root).find(nodes=>nodes.includes(node));if(!run)return null;
 let prefix='',end=offset;
 for(const n of run){if(n===node){prefix+=n.data.slice(0,offset);break;}prefix+=n.data;end+=n.length;}
 const match=/(?<![=\\])==(?!=)((?:(?!==)[^\n])+?)==$/.exec(prefix);
 if(!match||!match[1].trim()||match[1].endsWith('='))return null;
 const r=node.ownerDocument.createRange();r.setStart(...positionAt(run,end-match[0].length));r.setEnd(node,offset);return r;
}
// Inline shortcut follows existing bold/italic DOM formatting and also accepts
// simple literal Markdown emphasis inside the two delimiters.
export function appendHighlightText(mark,text){
 const doc=mark.ownerDocument,pattern=/\*\*\*([^*\n]+)\*\*\*|\*\*([^*\n]+)\*\*|\*([^*\n]+)\*|__([^_\n]+)__|_([^_\n]+)_/g;
 let match,pos=0;
 while(match=pattern.exec(text)){mark.append(text.slice(pos,match.index));const bold=!!(match[1]||match[2]||match[4]),italic=!!(match[1]||match[3]||match[5]),node=doc.createElement(bold?'strong':'em');if(bold&&italic){const em=doc.createElement('em');em.textContent=match[1];node.append(em);}else node.textContent=match.slice(1).find(Boolean);mark.append(node);pos=pattern.lastIndex;}
 mark.append(text.slice(pos));
}
export function festiveWhatsNew(date=new Date()){
 const day=date.getFullYear()*10000+(date.getMonth()+1)*100+date.getDate();
 return day>=20261228&&day<=20270131;
}
