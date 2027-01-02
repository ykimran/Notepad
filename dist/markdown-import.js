import {Marked} from './marked.esm.js';
import {installMarkdownFormatting} from './markdown-format.js';
import {emptyState,edit,uid} from './model.js';
const decoder=new TextDecoder();
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const base=s=>s.split('/').pop();
const isNote=s=>/\.(md|markdown)$/i.test(s);
const typeFor=s=>({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',pdf:'application/pdf'}[s.split('.').pop().toLowerCase()]||'application/octet-stream');
function dataUri(bytes,type){let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return 'data:'+type+';base64,'+btoa(binary);}
function normalize(dir,href){
 const parts=dir?dir.split('/'):[];for(const p of href.split('/')){if(!p||p==='.')continue;if(p==='..'){if(!parts.length)return null;parts.pop();}else parts.push(p);}return parts.join('/');
}
export function importMarkdownVault(entries){
 const files=new Map([...entries].filter(([p])=>!p.split('/').some(v=>v.startsWith('.')||v==='__MACOSX')));
 const notes=new Map([...files.keys()].filter(isNote).map(path=>[path,uid()]));
 if(!notes.size)throw Error('No Markdown notes were found in this ZIP.');
 const byLower=new Map(),byName=new Map();
 for(const p of files.keys()){
  const key=p.toLowerCase(),name=base(key);
  byLower.set(key,byLower.has(key)?null:p);byName.set(name,byName.has(name)?null:p);
 }
 const resolve=(current,target)=>{
  let href=target.split('#')[0].split('?')[0];try{href=decodeURIComponent(href);}catch{}
  if(!href||/^[a-z][a-z0-9+.-]*:|^\/\//i.test(href))return null;
  const dir=current.split('/').slice(0,-1).join('/');
  for(const alternative of [href,href+'.md',href+'.markdown']){
   for(const candidate of [normalize(dir,alternative),normalize('',alternative)]){
    if(candidate&&files.has(candidate))return candidate;
    const match=candidate&&byLower.get(candidate.toLowerCase());if(match)return match;
   }
   const match=byName.get(base(alternative).toLowerCase());if(match)return match;
  }return null;
 };
 const state=emptyState(),folders=new Map(),used=new Set(),cached=new Map(),skipped=new Set();
 const folderFor=path=>{
  const name=path.split('/').slice(0,-1).join(' / ');if(!name)return '';
  if(!folders.has(name)){const id=uid();folders.set(name,id);edit(state,'folder',id,{name:name.slice(0,80),deleted:false});}return folders.get(name);
 };
 const fileFor=path=>{
  if(cached.has(path))return cached.get(path);
  const bytes=files.get(path);if(!bytes?.length||bytes.length>8_000_000){skipped.add(path);return null;}
  const name=base(path),type=typeFor(name),attachment={id:uid(),name,type,data:dataUri(bytes,type)};cached.set(path,attachment);return attachment;
 };
 let totalAttachmentBytes=0;
 const addFile=(path,attachments)=>{
  if(attachments.has(path))return true;
  used.add(path);const a=fileFor(path);if(!a)return false;
  if(totalAttachmentBytes+a.data.length>240_000_000)throw Error('Imported attachments exceed the available import size. Split the archive.');
  totalAttachmentBytes+=a.data.length;attachments.set(path,a);return true;
 };
 const addNote=(id,title,body,folder,attachments)=>edit(state,'note',id,{title,body,folder,pinned:false,trashed:false,deleted:false,attachments:[...attachments.values()]});
 for(const [path,id] of notes){
  const attachments=new Map();
  const render=(href,label,embed=false)=>{
   const target=resolve(path,href);
   if(target&&notes.has(target))return '<a href="#note-'+notes.get(target)+'"'+(embed?' data-embed="note"':'')+'>'+label+'</a>';
   if(target){addFile(target,attachments);return '<span>'+label+'</span>';}
   try{const u=new URL(href);if(u.protocol==='https:'&&u.hostname&&!u.username&&!u.password)return '<a href="'+escape(u.href)+'">'+label+'</a>';}catch{}
   return '<span>'+label+'</span>';
  };
  const marked=installMarkdownFormatting(new Marked({gfm:true,breaks:true}));
  marked.use({renderer:{
   html(token){return escape(token.raw||token.text);},
   heading(token){const depth=Math.min(3,token.depth);return '<h'+depth+'>'+this.parser.parseInline(token.tokens)+'</h'+depth+'>';},
   link(token){return render(token.href,this.parser.parseInline(token.tokens));},
   image(token){return render(token.href,escape(token.text||base(token.href)),true);},
   del(token){return '<s>'+this.parser.parseInline(token.tokens)+'</s>';}
  },extensions:[{name:'wikilink',level:'inline',start(src){const m=/!?\[\[/.exec(src);return m?.index;},tokenizer(src){const m=/^(!?)\[\[([^\]\n]+)\]\]/.exec(src);if(!m)return;const [href,...aliases]=m[2].split('|');return {type:'wikilink',raw:m[0],href,label:aliases.join('|')&&!/^\d+(x\d+)?$/.test(aliases.join('|'))?aliases.join('|'):href,embed:!!m[1]};},renderer(token){return render(token.href,escape(token.label),token.embed);}}]});
  const bytes=files.get(path);if(bytes.length>4_000_000)throw Error('Markdown note exceeds 4 MB: '+base(path));
  const body=marked.parse(decoder.decode(bytes));
  addNote(id,base(path).replace(/\.(md|markdown)$/i,''),body,folderFor(path),attachments);
 }
 // Preserve unreferenced visible attachments in dedicated notes, rather than silently losing files.
 const remaining=new Map();
 for(const p of files.keys())if(!notes.has(p)&&!used.has(p)){
  const folder=folderFor(p);if(!remaining.has(folder))remaining.set(folder,new Map());
  addFile(p,remaining.get(folder));
 }
 for(const [folder,attachments] of remaining)if(attachments.size)addNote(uid(),'Imported attachments','',folder,attachments);
 return {schema:1,records:state.records,noteCount:notes.size,skipped:skipped.size};
}
