import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {crc32,readZip,zip} from '../dist/backup.js';
import {importMarkdownVault} from '../dist/markdown-import.js';
import {validateSnapshot} from '../dist/model.js';
const entries=[
 {name:'Projects/First.md',data:'# Heading\n- [x] Done\n- [ ] Next\n\n**Bold** ~~strike~~ [[Second]] ![[pic.png]]\n\n[PDF](../doc.pdf)\n\n<script>alert(1)</script>'},
 {name:'Projects/Nested/Second.md',data:'| A | B |\n|---|---|\n| 1 | 2 |'},
 {name:'Projects/pic.png',data:Uint8Array.of(1,2,3)},
 {name:'doc.pdf',data:Uint8Array.of(4,5,6)},
 {name:'.obsidian/config.json',data:'{}'},
];
function compressedZip(entries){
 const parts=[],central=[];let offset=0,centralSize=0;
 for(const {name,data} of entries){
  const n=Buffer.from(name),b=Buffer.from(data),packed=deflateRawSync(b),local=Buffer.alloc(30),c=Buffer.alloc(46),crc=crc32(b);
  local.writeUInt32LE(0x04034b50,0);local.writeUInt16LE(20,4);local.writeUInt16LE(0x800,6);local.writeUInt16LE(8,8);local.writeUInt32LE(crc,14);local.writeUInt32LE(packed.length,18);local.writeUInt32LE(b.length,22);local.writeUInt16LE(n.length,26);
  c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(0x800,8);c.writeUInt16LE(8,10);c.writeUInt32LE(crc,16);c.writeUInt32LE(packed.length,20);c.writeUInt32LE(b.length,24);c.writeUInt16LE(n.length,28);c.writeUInt32LE(offset,42);
  parts.push(local,n,packed);central.push(c,n);offset+=30+n.length+packed.length;centralSize+=46+n.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
 return new Blob([...parts,...central,end],{type:'application/zip'});
}
for(const blob of [zip(entries),compressedZip([{name:'Projects/',data:''},...entries])]){
 const parsed=importMarkdownVault(await readZip(blob));
 assert.equal(parsed.noteCount,2);assert.equal(parsed.skipped,0);
 const {records}=validateSnapshot(parsed);
 const notes=Object.values(records).filter(r=>r.kind==='note').map(r=>r.heads[0].value);
 const first=notes.find(n=>n.title==='First'),second=notes.find(n=>n.title==='Second');
 assert.match(first.body,/<strong>Bold<\/strong>/);assert.match(first.body,/<s>strike<\/s>/);assert.match(first.body,/type="checkbox"/);assert.match(first.body,/#note-[a-f0-9-]+/);
 assert.match(first.body,/&lt;script&gt;/);assert.equal(first.attachments.length,2);assert.match(second.body,/<table>/);
 assert.equal(Object.values(records).filter(r=>r.kind==='folder').length,2);
}
await assert.rejects(readZip(compressedZip([{name:'../danger.md',data:'x'}])));
console.log('PASS standard stored/deflate Markdown ZIP, links, tasks, tables, attachments, nested folders and escaped HTML');
