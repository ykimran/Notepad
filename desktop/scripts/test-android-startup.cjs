/* Real Chromium regression with the Android bridge mocked and a pre-existing DB.
 * The native window/compositor still requires an emulator or physical phone. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../../dist');
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.ttf':'font/ttf','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1);
 if(name==='seed.html'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Seed test</title>');}
 const file=path.resolve(root,name||'index.html');
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');
 res.end(fs.readFileSync(file));
});
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,channel:process.env.CHROMIUM_CHANNEL||undefined,args:['--no-sandbox']});
 for(const cfg of [
  {mode:'dark',amoled:false,systemDark:false,dark:true,bg:'#222c22',font:'lora',expectedFont:'google-sans'},
  {mode:'dark',amoled:true,systemDark:false,dark:true,bg:'#000',font:'roboto',expectedFont:'google-sans'},
  {mode:'light',amoled:false,systemDark:true,dark:false,bg:'#f5f8f2',font:'jetbrains-mono',expectedFont:'google-sans'},
  {mode:'system',amoled:false,systemDark:true,dark:true,bg:'#222c22',font:'geist',expectedFont:'google-sans'},
  {mode:'system',amoled:false,systemDark:false,dark:false,bg:'#f5f8f2',font:'google-sans',expectedFont:'google-sans'}
 ]){
  const context=await browser.newContext({viewport:{width:390,height:780},isMobile:true,hasTouch:true,colorScheme:cfg.systemDark?'dark':'light'});
  await context.addInitScript(cfg=>{
   window.calls=[];window.frames=[];
   window.MementoNative={configuration:()=>JSON.stringify({version:'0.21.1',systemDark:cfg.systemDark,imeInsets:true}),
    setAppearance:(bg,dark)=>calls.push({bg,dark}),setSystemBarScrim(){},setDrawerSwipeMode(){},cacheStartupAppearance:(mode,amoled)=>calls.push({mode,amoled}),
    startupReady:()=>calls.push({ready:true,count:document.querySelector('#noteCount').textContent,rows:document.querySelectorAll('#notes .note-row').length,font:document.body.dataset.font})};
   if(location.pathname!=='/seed.html'){
    const get=IDBObjectStore.prototype.get;IDBObjectStore.prototype.get=function(...args){
     const req=get.apply(this,args),proxy={};req.onsuccess=()=>setTimeout(()=>{proxy.result=req.result;proxy.onsuccess?.();},450);
     req.onerror=()=>{proxy.error=req.error;proxy.onerror?.();};return proxy;
    };
    const sample=()=>{const main=document.querySelector('#main');if(main&&getComputedStyle(main).visibility!=='hidden')frames.push({count:document.querySelector('#noteCount').textContent,dark:document.body.classList.contains('dark'),font:document.body.dataset.font,color:document.body.dataset.color});if(frames.length<90)requestAnimationFrame(sample);};requestAnimationFrame(sample);
   }
  },cfg);
  const seed=await context.newPage();await seed.goto(origin+'/seed.html');
  await seed.evaluate(async cfg=>{
   const {emptyState,edit}=await import('/model.js');
   const state=emptyState();Object.assign(state.prefs,{mode:cfg.mode,amoled:cfg.amoled,color:'green',font:cfg.font,density:'compact',accountChosen:true,whatsNewVersion:'0.21.1'});
   for(let i=0;i<133;i++)edit(state,'note','note-'+i,{title:'Cold note '+i,body:'Text',folder:'',pinned:false,deleted:false,trashed:false,attachments:[]});
   await new Promise((resolve,reject)=>{const req=indexedDB.open('memento-notes',1);req.onupgradeneeded=()=>req.result.createObjectStore('state');req.onsuccess=()=>{const tx=req.result.transaction('state','readwrite');tx.objectStore('state').put(state,'main');tx.oncomplete=()=>{req.result.close();resolve();};tx.onerror=reject;};req.onerror=reject;});
  },cfg);await seed.close();
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.documentElement.classList.contains('startup-pending')&&getComputedStyle(document.querySelector('main')).visibility==='hidden');
  assert.equal(await page.locator('#noteCount').textContent(),'');
  await page.waitForFunction(()=>window.calls.some(c=>c.ready));
  assert.deepEqual(await page.evaluate(()=>calls.find(c=>c.ready)),{ready:true,count:'133 notes',rows:133,font:cfg.expectedFont});
  assert.equal(await page.locator('body').getAttribute('data-color'),'sage');
  assert.equal(await page.locator('body').getAttribute('data-density'),'compact');
  assert.deepEqual(await page.evaluate(()=>calls.filter(c=>'bg' in c)),[{bg:cfg.bg,dark:cfg.dark}]);
  const before=await page.locator('#notes').boundingBox();await page.locator('#foldersBack').tap();
  await page.waitForFunction(()=>document.querySelector('#main').dataset.view==='folders');
  await page.waitForTimeout(300);
  const after=await page.locator('#notes').boundingBox();assert.deepEqual(after,before,'first drawer opening does not shift note list');
  if(cfg.mode==='dark'&&!cfg.amoled){
   await page.locator('#settingsBtn').tap();
   await page.waitForFunction(()=>document.querySelector('#settings').open);
   const settingsMotion=await page.locator('#settings').evaluate(e=>({duration:getComputedStyle(e).transitionDuration,easing:getComputedStyle(e).transitionTimingFunction,backdrop:getComputedStyle(e,'::backdrop').backgroundColor}));
   assert.match(settingsMotion.duration,/0\.4s/);assert.match(settingsMotion.easing,/cubic-bezier\(0\.16, 1, 0\.3, 1\)/);
   assert.equal(settingsMotion.backdrop,'rgba(0, 0, 0, 0)');
   await page.waitForFunction(()=>Math.abs(document.querySelector('#settings').getBoundingClientRect().left)<1);
   await page.locator('#settingsMenu [data-page="about"]').tap();
   await page.waitForFunction(()=>document.querySelector('#settings').dataset.detailOpen==='true');
   assert.equal(await page.locator('#settings .settings-home-page').evaluate(e=>e.inert),true);
   await page.waitForFunction(()=>Math.abs(document.querySelector('.settings-detail-page').getBoundingClientRect().left)<1);
   assert.equal(await page.locator('#developerWebsite').getAttribute('href'),'https://ykimran.github.io/');
   assert.equal(await page.locator('#notepadWebsite').getAttribute('href'),'https://ykimran.github.io/notepad/');
   await page.locator('#settings .settings-back').tap();
   await page.waitForFunction(()=>document.querySelector('#settings').dataset.detailOpen==='false'&&document.querySelector('.settings-detail-page').getBoundingClientRect().left>innerWidth-1);
   await page.locator('#settings .settings-back').tap();
   await page.waitForFunction(()=>!document.querySelector('#settings').open&&getComputedStyle(document.querySelector('#settings')).display==='none');
   assert.equal(await page.locator('#main').getAttribute('data-view'),'folders','Settings reveals the original folder drawer');
   assert.equal(await page.locator('#settingsBtn').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)','Settings gear no longer retains the touch highlight');
   console.log('PASS Android horizontal Settings entry, subpage stack, back animation and About links');
  }

  await page.touchscreen.tap(380,400);await page.waitForFunction(()=>document.querySelector('#main').dataset.view==='list'&&!document.querySelector('#main').classList.contains('drawer-closing'));
  const frames=await page.evaluate(()=>window.frames);assert.ok(frames.length);
  for(const frame of frames)assert.deepEqual(frame,{count:'133 notes',dark:cfg.dark,font:cfg.expectedFont,color:'sage'});
  // Verify progress uses an accessible bar and visible percentages.
  await page.evaluate(()=>window.mementoUpdateStatus('Downloading v0.21.2 · 40%',true));
  assert.equal(await page.locator('#updateProgress').getAttribute('aria-valuenow'),'40');
  assert.equal(await page.locator('#updateProgressFill').getAttribute('width'),'128');
  assert.equal(await page.locator('#updateTrackStart').getAttribute('x'),'135');
  assert.match(await page.locator('#updateStatus').textContent(),/40%/);
  await page.evaluate(()=>window.mementoUpdateStatus('Update verified.',false));assert.equal(await page.locator('#updateProgress').getAttribute('hidden'),'');
  assert.deepEqual(errors,[]);await context.close();
  console.log('PASS cold frontend startup: '+JSON.stringify(cfg));
 }
}finally{await browser?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
