import assert from 'node:assert/strict';
const stored=new Map();
globalThis.sessionStorage={getItem:k=>stored.get(k)||null,setItem:(k,v)=>stored.set(k,v),removeItem:k=>stored.delete(k)};
let requests=[],pending=[],calls=[],mode='recover';
globalThis.window={MementoNative:{configuration:()=>JSON.stringify({google:true,dropboxKey:'dropbox-key'}),authorizeSession:(provider,interactive,requestId,staleToken)=>pending.push({provider,interactive,requestId,staleToken}),disconnect:()=>{}}};
const {refreshNativeAuth,connected,cloudList,clearAuth,reauthorizationRequired}=await import('../dist/cloud.js');
const resolve=(p,token)=>window.mementoNativeAuth({requestId:p.requestId,token,expiresIn:3600});
const first=refreshNativeAuth('google','native-google'),second=refreshNativeAuth('google','native-google');
assert.equal(pending.length,1);resolve(pending.shift(),'old');await Promise.all([first,second]);assert(connected('google'));
globalThis.fetch=async(url,init)=>{calls.push(init.headers.Authorization);return new Response(JSON.stringify({files:[]}),{status:mode==='reject'||init.headers.Authorization==='Bearer old'?401:200});};
let read=cloudList('google');await new Promise(r=>setTimeout(r,0));assert.equal(pending[0].staleToken,'old');assert.equal(pending[0].interactive,false);resolve(pending.shift(),'new');await read;assert.deepEqual(calls,['Bearer old','Bearer new']);
mode='reject';read=cloudList('google');const rejected=assert.rejects(read,/Reconnect/);await new Promise(r=>setTimeout(r,0));resolve(pending.shift(),'another');await rejected;assert(reauthorizationRequired());assert(!connected('google'));
let p=refreshNativeAuth('google','native-google'),cancelled=assert.rejects(p,/account changed/),old=pending.shift();clearAuth();await cancelled;let next=refreshNativeAuth('dropbox','dropbox-key');let fresh=pending.shift();resolve(old,'stale');assert(!connected('google'));resolve(fresh,'dropbox');await next;assert(connected('dropbox'));
clearAuth();p=refreshNativeAuth('google','native-google');let transient=assert.rejects(p,/offline/);window.mementoNativeAuth({requestId:pending.shift().requestId,error:'offline',reconnect:false});await transient;assert(!reauthorizationRequired());
console.log('PASS silent renewal, single retry, concurrent renewal coalescing, disconnect isolation, transient failure');
clearAuth();
globalThis.location={origin:'https://appassets.androidplatform.net',pathname:'/'};
let authUrl='',persisted=null;
window.MementoNative.openExternal=url=>authUrl=url;
window.MementoNative.storeDropboxAuthorization=(...args)=>{persisted=args;return true};
const cloud=await import('../dist/cloud.js');
await assert.rejects(cloud.authorize('dropbox','custom-key'),/authorization code/);
assert.equal(new URL(authUrl).searchParams.get('token_access_type'),'offline');
globalThis.fetch=async()=>new Response(JSON.stringify({access_token:'db-access',refresh_token:'db-refresh',expires_in:14400}));
await cloud.completeDropboxCode('test-code');
assert.deepEqual(persisted,['custom-key','db-access','db-refresh',14400]);
assert(connected('dropbox'));assert.equal(stored.has('memento-pkce'),false);
assert(!JSON.stringify([...stored.values()]).includes('db-refresh'));
console.log('PASS custom Dropbox offline consent and secure native persistence');


// Drive account email is read from the actual bearer-token account, never stored.
clearAuth();
const signIn=refreshNativeAuth('google','native-google');resolve(pending.shift(),'email-token');await signIn;
globalThis.fetch=async(url,init)=>{
 assert.equal(url,'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
 assert.equal(init.headers.Authorization,'Bearer email-token');
 return new Response(JSON.stringify({user:{emailAddress:'example@example.com'}}));
};
assert.equal(await cloud.cloudAccountEmail(),'example@example.com');
assert.ok(!JSON.stringify([...stored.values()]).includes('example@example.com'));
let resolveEmail;
globalThis.fetch=()=>new Promise(resolve=>{resolveEmail=resolve});
const staleEmail=cloud.cloudAccountEmail(),staleRejected=assert.rejects(staleEmail,/account changed/i);
clearAuth();resolveEmail(new Response(JSON.stringify({user:{emailAddress:'old@example.com'}})));await staleRejected;
assert.equal(await cloud.cloudAccountEmail(),'');
console.log('PASS actual Drive account address; disconnected account response cannot leak');
