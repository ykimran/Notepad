import {validCalloutType,defaultCalloutTitle,normalizeMarkdownDOM} from './markdown-format.js';
// Standard ZIP writer and bounded stored/deflate reader. UTF-8 file names.
const encoder=new TextEncoder(),decoder=new TextDecoder();
const crcTable=Uint32Array.from({length:256},(_,i)=>{let x=i;for(let j=0;j<8;j++)x=x&1?0xedb88320^(x>>>1):x>>>1;return x>>>0});
export function crc32(bytes){let crc=0xffffffff;for(const b of bytes)crc=crcTable[(crc^b)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
const header=n=>{const bytes=new Uint8Array(n);return {bytes,d:new DataView(bytes.buffer)}};
const u16=(d,o,v)=>d.setUint16(o,v,true),u32=(d,o,v)=>d.setUint32(o,v,true);
const safePath=name=>typeof name==='string'&&name.length>0&&!name.startsWith('/')&&!name.includes('\\')&&!name.split('/').some(p=>p===''||p==='..'||p==='.')&&!/[\u0000-\u001f]/.test(name);
export function zip(entries){
 if(entries.length>65534)throw Error('Too many files for one backup.');
 const parts=[],directory=[],names=new Set();let offset=0,centralSize=0;
 for(const {name,data} of entries){
  if(!safePath(name)||names.has(name))throw Error('Invalid or duplicate backup path: '+name);
  names.add(name);const n=encoder.encode(name),b=typeof data==='string'?encoder.encode(data):data;
  if(n.length>65535||offset+b.length>250_000_000)throw Error('Backup exceeds 250 MB.');
  const crc=crc32(b),l=header(30),c=header(46),flags=0x800;
  u32(l.d,0,0x04034b50);u16(l.d,4,20);u16(l.d,6,flags);u16(l.d,12,0x21);u32(l.d,14,crc);u32(l.d,18,b.length);u32(l.d,22,b.length);u16(l.d,26,n.length);
  u32(c.d,0,0x02014b50);u16(c.d,4,20);u16(c.d,6,20);u16(c.d,8,flags);u16(c.d,14,0x21);u32(c.d,16,crc);u32(c.d,20,b.length);u32(c.d,24,b.length);u16(c.d,28,n.length);u32(c.d,42,offset);
  parts.push(l.bytes,n,b);directory.push(c.bytes,n);offset+=30+n.length+b.length;centralSize+=46+n.length;
 }
 const end=header(22);u32(end.d,0,0x06054b50);u16(end.d,8,entries.length);u16(end.d,10,entries.length);u32(end.d,12,centralSize);u32(end.d,16,offset);
 return new Blob([...parts,...directory,end.bytes],{type:'application/zip'});
}
async function inflateEntry(packed,length){
 if(typeof DecompressionStream!=='function')throw Error('Update Android System WebView to import compressed ZIP files.');
 let stream;
 try{stream=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}
 catch{throw Error('Compressed ZIP files require an updated Android System WebView.');}
 const reader=stream.getReader(),out=new Uint8Array(length);let offset=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;if(offset+value.length>length)throw Error('ZIP entry exceeds its declared size.');out.set(value,offset);offset+=value.length;}
  if(offset!==length)throw Error('Truncated compressed ZIP entry.');
  return out;
 }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
export async function readZip(file){
 if(file.size>250_000_000)throw Error('ZIP exceeds 250 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer()),v=new DataView(bytes.buffer),g16=o=>v.getUint16(o,true),g32=o=>v.getUint32(o,true);
 let pos=bytes.length-22;while(pos>=Math.max(0,bytes.length-65557)&&(g32(pos)!==0x06054b50||pos+22+g16(pos+20)!==bytes.length))pos--;
 if(pos<Math.max(0,bytes.length-65557)||g16(pos+4)||g16(pos+6)||g16(pos+8)!==g16(pos+10))throw Error('Unsupported or damaged ZIP.');
 const count=g16(pos+10),size=g32(pos+12),start=g32(pos+16);if(start+size!==pos||count===65535)throw Error('Invalid or ZIP64 directory.');
 let p=start,total=0;const files=new Map(),paths=new Set();
 for(let i=0;i<count;i++){
  if(p+46>pos||g32(p)!==0x02014b50)throw Error('Invalid ZIP entry.');
  const flag=g16(p+8),method=g16(p+10),crc=g32(p+16),packed=g32(p+20),length=g32(p+24),n=g16(p+28),extra=g16(p+30),comment=g16(p+32),o=g32(p+42);
  if(flag&1||![0,8].includes(method)||(method===0&&packed!==length)||p+46+n+extra+comment>pos||o+30>start||g32(o)!==0x04034b50||g16(o+8)!==method)throw Error('Unsupported encrypted or damaged ZIP entry.');
  const name=decoder.decode(bytes.subarray(p+46,p+46+n)),directory=name.endsWith('/'),path=directory?name.slice(0,-1):name;
  if(!safePath(path)||/^[A-Za-z]:/.test(path)||paths.has(name))throw Error('Invalid or duplicate ZIP path.');paths.add(name);
  const localNameLength=g16(o+26),begin=o+30+localNameLength+g16(o+28);
  if(begin+packed>start||decoder.decode(bytes.subarray(o+30,o+30+localNameLength))!==name)throw Error('Truncated or invalid ZIP entry.');
  total+=length;if(total>250_000_000||length>250_000_000)throw Error('Expanded ZIP exceeds 250 MB.');
  p+=46+n+extra+comment;
  if(directory){if(length!==0)throw Error('Invalid ZIP directory entry.');continue;}
  const compressed=bytes.subarray(begin,begin+packed);
  const data=method===0?compressed:await inflateEntry(compressed,length);
  if(crc32(data)!==crc)throw Error('Backup checksum mismatch.');
  files.set(name,data);
 }
 if(p!==pos)throw Error('Invalid ZIP size.');return files;
}
export const safeName=(s,fallback='Untitled')=>(String(s||'').normalize('NFKC').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').trim().replace(/^[. ]+|[. ]+$/g,'').slice(0,90)||fallback).replace(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i,'_$1');
const escapeMd=s=>s.replace(/[\\`*_[\]<>]/g,'\\$&');
export function htmlToMarkdown(html,onImage=null){
 const t=document.createElement('template');t.innerHTML=html;normalizeMarkdownDOM(t.content);
 const walk=(n,depth=0)=>{if(n.nodeType===3)return escapeMd(n.textContent||'');if(n.nodeType!==1)return '';
  const tag=n.tagName,inside=()=>[...n.childNodes].map(c=>walk(c,depth)).join('');
  if(tag==='BR')return '\n';
  if(tag==='HR')return '\n\n---\n\n';
  if(tag==='PRE')return '\n\n```\n'+(n.textContent||'')+'\n```\n\n';
  if(tag==='A'){const href=n.getAttribute('href')||'';return (n.hasAttribute('data-embed')?'!':'')+'['+inside()+']('+href.replace(/\)/g,'%29')+')';}
  if(tag==='MARK')return '=='+inside()+'==';
  if(tag==='SPAN'&&/background-color\s*:\s*(?:#ffe29a|rgb\(255,\s*226,\s*154\))/i.test(n.getAttribute('style')||''))return '=='+inside()+'==';
  if(tag==='INPUT')return n.hasAttribute('checked')?'[x] ':'[ ] ';
  if(tag==='STRONG'||tag==='B')return '**'+inside()+'**';
  if(tag==='EM'||tag==='I')return '*'+inside()+'*';
  if(tag==='S'||tag==='STRIKE')return '~~'+inside()+'~~';
  if(tag==='H1'||tag==='H2'||tag==='H3')return '\n\n'+'#'.repeat(+tag[1])+' '+inside().trim()+'\n\n';
  if((tag==='BLOCKQUOTE'||tag==='DETAILS')&&validCalloutType(n.dataset.callout)){
   const header=n.querySelector(':scope > [data-callout-title]'),body=n.querySelector(':scope > [data-callout-body]');
   const type=n.dataset.callout,fold=['+','-'].includes(n.dataset.calloutFold)?n.dataset.calloutFold:'',title=header?.textContent?.trim()||defaultCalloutTitle(type);
   const marker='[!'+type.toUpperCase()+']'+fold+(header?.hasAttribute('data-callout-custom')||title!==defaultCalloutTitle(type)?' '+title.replace(/[\r\n]+/g,' '):'');
   const contents=(body?[...body.childNodes].map(c=>walk(c,depth)).join(''):inside()).trim();
   return '\n\n'+[marker,...(contents?contents.split('\n'):[])].map(s=>'> '+s).join('\n')+'\n\n';
  }
  if(tag==='BLOCKQUOTE')return '\n'+inside().trim().split('\n').map(s=>'> '+s).join('\n')+'\n';
  if(tag==='UL'||tag==='OL')return '\n'+[...n.children].map((li,i)=>'  '.repeat(depth)+(tag==='OL'?(i+1)+'. ':'- ')+[...li.childNodes].map(c=>walk(c,depth+1)).join('').trim()).join('\n')+'\n';
  if(tag==='TABLE'){const rows=[...n.querySelectorAll('tr')].map(r=>[...r.children].map(c=>[...c.childNodes].map(x=>walk(x,depth)).join('').trim().replace(/\|/g,'\\|').replace(/\n/g,' ')));if(!rows.length)return '';const width=Math.max(...rows.map(r=>r.length));const row=r=>'| '+Array.from({length:width},(_,i)=>r[i]||'').join(' | ')+' |';return '\n\n'+row(rows[0])+'\n'+row(Array(width).fill('---'))+'\n'+rows.slice(1).map(row).join('\n')+'\n\n';}
  if(tag==='IMG')return onImage?onImage(n.getAttribute('src')||'',n.getAttribute('alt')||''):'[Embedded image in full backup]';
  if(tag==='DIV'||tag==='P'){const s=inside();return '\n'+(n.querySelector(':scope > input[type=checkbox]')?'  '.repeat(Math.min(6,Number(n.dataset.indent)||0))+'- ':'')+s+'\n';}
  return inside();
 };
 return [...t.content.childNodes].map(n=>walk(n)).join('').replace(/\n{3,}/g,'\n\n').trim();
}
function decodeData(s){const data=atob(s.slice(s.indexOf(',')+1));return Uint8Array.from(data,c=>c.charCodeAt(0));}
// A portable individual note: ordinary Markdown, or a ZIP containing that
// Markdown and every linked local asset. Never export an encrypted note here.
export function createNoteMarkdownExport(value,title){
 if(value.lock)throw Error('Unlock protection must be removed before exporting this note.');
 const entries=[],used=new Set(),stem=safeName(title);
 const extensions={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp','application/pdf':'pdf','application/octet-stream':'bin'};
 let inlineImage=0;
 function asset(data,mime,name){
  if(!Object.hasOwn(extensions,mime)||typeof data!=='string'||!data.startsWith('data:'+mime+';base64,')||!/^data:[^;,]+;base64,[A-Za-z0-9+/]+={0,2}$/.test(data))
   throw Error('An attachment could not be exported.');
  name=safeName(name,'attachment.'+extensions[mime]);
  if(!/\.[a-zA-Z0-9]{1,12}$/.test(name))name+='.'+extensions[mime];
  const dot=name.lastIndexOf('.'),base=name.slice(0,dot),ext=name.slice(dot);
  let filename=name,i=1;
  // ZIP contents must also be safe on case-insensitive Windows filesystems.
  while(used.has(filename.toLowerCase()))filename=base+'-'+(++i)+ext;
  used.add(filename.toLowerCase());
  const path='attachments/'+filename;
  entries.push({name:path,data:decodeData(data)});
  const link=path.split('/').map(part=>encodeURIComponent(part).replace(/[()]/g,c=>'%'+c.charCodeAt(0).toString(16))).join('/');
  return {link,filename};
 }
 const image=(src,alt)=>{
  const mime=/^data:(image\/(?:png|jpeg|gif|webp));base64,/.exec(src)?.[1];
  if(!mime)throw Error('An embedded image could not be exported.');
  const file=asset(src,mime,'image-'+(++inlineImage)+'.'+extensions[mime]);
  return '!['+escapeMd(alt||file.filename)+']('+file.link+')';
 };
 let md='# '+escapeMd(String(title).replace(/[\r\n]+/g,' '))+'\n\n'+htmlToMarkdown(value.body||'',image);
 for(const attachment of value.attachments||[]){
  const file=asset(attachment.data,attachment.type,attachment.name);
  md+='\n\n'+(attachment.type.startsWith('image/')?'!':'')+'['+escapeMd(file.filename)+']('+file.link+')';
 }
 md=md.trim()+'\n';
 if(!entries.length)return {name:stem+'.md',blob:new Blob([md],{type:'text/markdown'})};
 return {name:stem+'.zip',blob:zip([{name:stem+'.md',data:md},...entries])};
}
export function createMarkdownArchive(state,snapshot,listVersions,noteTitle){
 if(Object.values(state.records).some(r=>r.kind==='note'&&r.heads.some(h=>!h.value.deleted&&h.value.lock)&&r.heads.some(h=>!h.value.deleted&&!h.value.lock)))throw Error('Unlock conflicting locked notes before exporting Markdown.');
 const entries=[{name:'memento-backup.json',data:JSON.stringify(snapshot(state))},{name:'README.txt',data:'Notepad backup\nIndividual Markdown notes and attachments are portable. Import the ZIP in Notepad to restore original formatting, folders and revision history. If a note remains encrypted, its Markdown file is a placeholder and its encrypted contents remain in the JSON restore file. Portable exports prepared by Notepad contain decrypted note bodies and should be kept private.\n'}];
 const folders=new Map(),used=new Set();
 for(const f of listVersions(state,'folder'))if(!f.value.deleted&&!folders.has(f.id))folders.set(f.id,safeName(f.value.name)+'--'+f.id.slice(0,8));
 for(const n of listVersions(state,'note')){
  const v=n.value;if(v.deleted)continue;const dir=v.trashed?'Recently Deleted':folders.get(v.folder)||'All Notes';
  const stem=safeName(noteTitle(v))+'--'+n.id.slice(0,8)+(n.conflict?'--'+n.rev.slice(0,8):'');let path=dir+'/'+stem+'.md',i=1;while(used.has(path))path=dir+'/'+stem+'-'+(++i)+'.md';used.add(path);
  if(v.lock){entries.push({name:path,data:'# '+escapeMd(noteTitle(v).replace(/\n/g,' '))+'\n\nLocked note. Import this backup into Notepad and unlock it with its password.\n'});continue;}
  let imageIndex=0;
  let md='# '+escapeMd(noteTitle(v).replace(/\n/g,' '))+'\n\n'+htmlToMarkdown(v.body,(data,alt)=>{
   const mime=/^data:image\/(png|jpeg|gif|webp);base64,/.exec(data)?.[1];
   if(!mime)return '[Embedded image in full backup]';
   const relative='attachments/'+n.id+'-'+n.rev+'-inline-'+(++imageIndex)+'.'+(mime==='jpeg'?'jpg':mime);
   entries.push({name:dir+'/'+relative,data:decodeData(data)});return '!['+escapeMd(alt||'Image')+']('+relative.split('/').map(encodeURIComponent).join('/')+')';
  });
  for(const a of v.attachments||[]){const name=safeName(a.name,'attachment'),relative='attachments/'+n.id.slice(0,8)+'-'+a.id.slice(0,8)+'-'+name,absolute=dir+'/'+relative;if(!used.has(absolute)){entries.push({name:absolute,data:decodeData(a.data)});used.add(absolute);}md+='\n\n'+(a.type.startsWith('image/')?'!':'')+'['+escapeMd(name)+']('+relative.split('/').map(encodeURIComponent).join('/')+')';}
  entries.push({name:path,data:md.trim()+'\n'});
 }
 return zip(entries);
}
export async function snapshotFromZip(file){const entries=await readZip(file),data=entries.get('memento-backup.json');if(!data)throw Error('This ZIP does not contain a Memento backup.');return JSON.parse(decoder.decode(data));}

