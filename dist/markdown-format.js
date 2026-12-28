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
 const walker=doc.createTreeWalker(root,4),nodes=[];let node;
 while(node=walker.nextNode())if(!node.parentElement?.closest('pre,code,mark,a,[data-callout-title],[contenteditable=false]')&&node.data.includes('=='))nodes.push(node);
 for(const node of nodes){
  const source=node.data,regex=/(?<![=\\])==(?!=)([^\n]+?)==(?!=)/g;let match,pos=0,fragment=doc.createDocumentFragment();
  while(match=regex.exec(source)){
   if(!match[1].trim()||match[1].endsWith('='))continue;
   fragment.append(source.slice(pos,match.index));const mark=doc.createElement('mark');appendHighlightText(mark,match[1]);fragment.append(mark);pos=regex.lastIndex;
  }
  if(pos){fragment.append(source.slice(pos));node.replaceWith(fragment);}
 }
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
