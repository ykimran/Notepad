// Password-based encryption for the contents of individual notes.
// The public title and organizational metadata are deliberately not encrypted.
const encoder=new TextEncoder(),decoder=new TextDecoder();
const ITERATIONS=600_000;
const context=encoder.encode('Notepad locked note v1');
const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s);};
const unb64=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
const isBase64=s=>typeof s==='string'&&s.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(s);
export function validateLock(lock){
 if(!lock||lock.v!==1||!isBase64(lock.salt)||lock.salt.length!==24||!isBase64(lock.iv)||lock.iv.length!==16||!isBase64(lock.data)||lock.data.length<24||lock.data.length>80_000_000)throw Error('Invalid encrypted note');
 if(unb64(lock.salt).length!==16||unb64(lock.iv).length!==12)throw Error('Invalid encrypted note');
 return {v:1,salt:lock.salt,iv:lock.iv,data:lock.data};
}
export async function deriveNoteKey(password,salt){
 if(!globalThis.crypto?.subtle)throw Error('Note locking requires a secure browser or Android app.');
 if(typeof password!=='string'||password.length>512)throw Error('Invalid password.');
 const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',salt:unb64(salt),iterations:ITERATIONS,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
// A portable, high-entropy recovery password; never use a four-digit PIN as the cloud key.
export function createRecoveryCode(){return Array.from(crypto.getRandomValues(new Uint8Array(24)),b=>b.toString(16).padStart(2,"0")).join("");}
export async function createNoteKey(password){
 if(typeof password!=='string'||password.length<8||password.length>512)throw Error('Use a password of at least 8 characters.');
 const salt=b64(crypto.getRandomValues(new Uint8Array(16)));
 return {salt,key:await deriveNoteKey(password,salt)};
}
export async function sealNote(value,session){
 const iv=crypto.getRandomValues(new Uint8Array(12));
 const payload=encoder.encode(JSON.stringify({body:value.body,attachments:value.attachments||[]}));
 const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context},session.key,payload));
 const lock=validateLock({v:1,salt:session.salt,iv:b64(iv),data:b64(encrypted)});
 return {...value,body:'',attachments:[],lock};
}
export async function openSealedNote(value,password){
 const lock=validateLock(value.lock),key=await deriveNoteKey(password,lock.salt);
 let payload;
 try{payload=JSON.parse(decoder.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(lock.iv),additionalData:context},key,unb64(lock.data))));}
 catch{throw Error('Incorrect password or damaged note.');}
 if(typeof payload?.body!=='string'||!Array.isArray(payload.attachments))throw Error('Invalid decrypted note.');
 return {session:{key,salt:lock.salt},value:{...value,body:payload.body,attachments:payload.attachments}};
}
