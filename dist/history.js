// Per-open-note undo/redo. Snapshots share immutable attachment objects; nothing is persisted.
export function createHistory({limit=32,budget=24_000_000,groupMs=500}={}){
 const past=[],future=[];let lastGroup=null,lastTime=0;
 const boundary=()=>{lastGroup=null;lastTime=0;};
 function trim(){
  // Measure each retained attachment once. Keep at least the latest undo for a large attachment.
  const size=()=>{const images=new Set();let n=0;for(const s of [...past,...future]){
   n+=s.title.length+s.body.length;for(const a of s.attachments)if(!images.has(a.data)){images.add(a.data);n+=a.data.length;}
  }return n;};
  while(past.length>limit)past.shift();
  while(future.length>limit)future.shift();
  while(past.length+future.length>1&&size()>budget){
   if(past.length>1||!future.length)past.shift();else future.shift();
  }
 }
 return {
  capture(before,group=null,now=Date.now()){
   future.length=0;
   if(!group||group!==lastGroup||now-lastTime>groupMs||!past.length)past.push(before);
   lastGroup=group;lastTime=now;trim();
  },
  undo(current){if(!past.length)return null;boundary();const target=past.pop();future.push(current);trim();return target;},
  redo(current){if(!future.length)return null;boundary();const target=future.pop();past.push(current);trim();return target;},
  clear(){past.length=future.length=0;boundary();},
  boundary,
  get canUndo(){return !!past.length;},
  get canRedo(){return !!future.length;}
 };
}
