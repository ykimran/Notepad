/* Render the actual generated desktop application, using a fake local Tauri store.
   Run with Playwright + Chromium (CHROMIUM_PATH or CHROMIUM_CHANNEL optional).
   No real notebook data, credentials, installer, or native services are used. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../frontend');
const version=JSON.parse(fs.readFileSync(path.join(__dirname,'../package.json'),'utf8')).version;
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
 const file=path.resolve(root,name);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',mime[path.extname(name)]||'application/octet-stream');
 res.end(fs.readFileSync(file));
});
(async()=>{
 let browser;
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,channel:process.env.CHROMIUM_CHANNEL||undefined,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1100,height:760},reducedMotion:'no-preference'});
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error('Browser error:',e.message);});
  await page.addInitScript(version=>{
   let store=JSON.stringify({schema:1,device:'test-device',seq:0,records:{},prefs:{accountChosen:true,whatsNewVersion:version,autoSync:false},lastSync:{}});
   window.__TAURI__={core:{invoke:async(name,args)=>{
    if(name==='desktop_info')return {version,portable:false,googleClientId:null};
    if(name==='desktop_read')return store;
    if(name==='desktop_write'){store=args.notebook;return null;}
    if(name==='desktop_check_updates')return null;
    if(name==='desktop_auth_present')return false;
    throw Error('Unexpected test native command: '+name);
   }}};
  },version);
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(()=>document.body.dataset.desktop==='true'&&document.querySelector('#main').style.getPropertyValue('--notes-width')!=='');
  await page.locator('#newNote').click();
  await page.locator('#title').fill('Sidebar layout test');
  const width=()=>page.locator('#desktopFoldersFrame').evaluate(node=>node.getBoundingClientRect().width);
  const expanded=await width();assert.ok(expanded>=165,'initial folder width');
  const start=await page.locator('#main').evaluate(e=>e.getBoundingClientRect().left);
  const layoutState=()=>page.evaluate(()=>{
   const main=document.querySelector('#main'),frame=document.querySelector('#desktopFoldersFrame'),toggle=document.querySelector('#hideFolders'),show=document.querySelector('#showFolders');
   const box=toggle.getBoundingClientRect(),style=getComputedStyle(main);
   return {view:main.dataset.view,body:document.body.dataset.desktop,viewport:innerWidth,wide:!matchMedia('(max-width:850px)').matches,classes:main.className,inline:main.style.cssText,grid:style.gridTemplateColumns,display:style.display,frameWidth:frame.getBoundingClientRect().width,frameInert:frame.inert,showHidden:show.hidden,hideDisabled:toggle.disabled,hit:document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.outerHTML.slice(0,150),events:window.layoutEvents};
  });
  await page.evaluate(()=>{window.layoutEvents=[];for(const name of ['pointerdown','pointerup','click'])document.addEventListener(name,e=>window.layoutEvents.push(name+':'+e.target.closest('button')?.id),true);});
  console.log('Real pointer click/timer regression check:',JSON.stringify(await layoutState()));
  await page.locator('#hideFolders').click();
  await page.waitForTimeout(400);
  console.log('After collapse:',JSON.stringify(await layoutState()));
  if(await width()>=.5){
   await page.evaluate(()=>document.querySelector('#hideFolders').click());
   await page.waitForTimeout(400);
   console.log('After diagnostic DOM click:',JSON.stringify(await layoutState()));
   throw Error('Pointer click did not collapse the sidebar');
  }
  await page.waitForFunction(()=>document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width<.5,{},{timeout:3000});
  assert.ok(await width()<.5);
  assert.ok(await page.locator('#showFolders').isVisible(),'reopen button visible in note list');
  assert.ok(Math.abs(await page.locator('#list').evaluate(e=>e.getBoundingClientRect().left)-start)<1,'notes pane reaches left edge');
  assert.equal(await page.locator('#desktopFoldersFrame').evaluate(e=>e.inert),true);
  assert.equal(await page.locator('#title').inputValue(),'Sidebar layout test','active note unchanged');
  await page.locator('#showFolders').click();
  await page.waitForFunction(expected=>Math.abs(document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width-expected)<1,expanded);
  assert.equal(await page.locator('#desktopFoldersFrame').evaluate(e=>e.inert),false);
  assert.equal(await page.locator('#showFolders').isVisible(),false);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#hideFolders').click();
  assert.ok(await width()<.5,'reduced motion collapses immediately');
  await page.locator('#showFolders').click();
  assert.ok(Math.abs(await width()-expanded)<1,'restores original width');
  // The responsive drawer must also have a working hide/show toggle at a small desktop width.
  await page.setViewportSize({width:720,height:760});
  await page.locator('#back').click();
  await page.locator('#foldersBack').click();
  await page.waitForFunction(()=>document.querySelector('#main').dataset.view==='folders');
  assert.ok(await page.locator('#hideFolders').isVisible());
  await page.locator('#hideFolders').click();
  await page.waitForFunction(()=>document.querySelector('#main').dataset.view==='list');
  assert.ok(await page.locator('#foldersBack').isVisible());
  assert.equal(await page.locator('#showFolders').isVisible(),false);
  await page.setViewportSize({width:1100,height:760});
  await page.locator('#hideFolders').click();
  await page.waitForFunction(()=>document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width<.5);
  await page.reload();
  await page.waitForFunction(()=>document.body.dataset.desktop==='true'&&document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width<.5);
  assert.ok(await page.locator('#showFolders').isVisible(),'collapsed preference restored across startup');
  await page.locator('#showFolders').click();
  assert.ok(Math.abs(await width()-expanded)<1);
  assert.deepEqual(errors,[]);
  console.log('PASS actual Windows frontend: collapse, notes-pane reflow, reopening, active note, reduced motion, narrow drawer, persisted state');
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
