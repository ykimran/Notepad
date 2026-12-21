/* Optional desktop browser integration test: npm install playwright, set CHROMIUM_PATH if needed. */
const {chromium}=require('playwright');
const http=require('http'),fs=require('fs'),path=require('path'),assert=require('node:assert/strict');
const base=path.resolve(__dirname,'../dist');
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
 const file=path.join(base,name);
 if(!file.startsWith(base+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.webmanifest':'application/manifest+json'};
 res.setHeader('Content-Type',mime[path.extname(file)]||'application/octet-stream');res.end(fs.readFileSync(file));
});
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:412,height:892},serviceWorkers:'block'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>{
   window.previewLists=[];window.previewHidden=0;
   window.MementoNative={configuration:()=>JSON.stringify({nativeListPreview:true,google:true}),setAppearance:()=>{},
    nativeList:x=>window.previewLists.push(JSON.parse(x)),hideNativeList:()=>window.previewHidden++,
    hasStoredAuthorization:()=>false,disconnect:()=>{}};
  });
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#localAccount').click();
  await page.evaluate(()=>window.mementoNativeListAction('create','',''));
  await page.locator('#title').fill('Native preview test');
  await page.locator('#body').fill('Search needle');
  await page.locator('#done').click();
  await page.waitForFunction(()=>window.previewLists.at(-1)?.rows.some(r=>r.title==='Native preview test'));
  let row=await page.evaluate(()=>window.previewLists.at(-1).rows[0]);
  assert.match(row.summary,/Search needle/);
  await page.evaluate(()=>window.mementoNativeListAction('search','missing phrase',''));
  await page.waitForFunction(()=>window.previewLists.at(-1)?.rows.length===0);
  await page.evaluate(()=>window.mementoNativeListAction('search','needle',''));
  await page.waitForFunction(()=>window.previewLists.at(-1)?.rows.length===1);
  await page.evaluate(r=>window.mementoNativeListAction('actions',r.id,r.rev),row);
  await page.locator('#menu[open]').waitFor();
  const menu=page.locator('#menu');
  assert.equal(await menu.locator('#menuItems button').count(),6);
  assert.equal(await menu.evaluate(m=>m.classList.contains('context-menu')),true);
  assert.equal(await menu.locator('#menuPreview .note-row').count(),1);
  const anchored=await menu.locator('#menuSurface').boundingBox(),selected=await menu.locator('#menuPreview').boundingBox();
  assert(anchored.y>=selected.y+selected.height-12||anchored.y+anchored.height<=selected.y+12);
  assert.equal(await menu.locator('#menuItems button').first().innerText(),'');
  assert.equal(await menu.locator('#menuItems button').first().getAttribute('aria-label'),'Pin note');
  const box=await menu.locator('#menuItems button').first().boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await page.waitForTimeout(550);assert.equal(await menu.locator('#menuTip').innerText(),'Pin note');
  await page.mouse.up();assert.equal(await menu.evaluate(m=>m.open),true);
  await page.mouse.click(10,10);await page.waitForFunction(()=>!document.querySelector('#menu').open);
  assert.equal(await page.evaluate(()=>window.previewLists.at(-1).rows[0].pinned),false);
  await page.evaluate(r=>window.mementoNativeListAction('open',r.id,r.rev),row);
  await page.locator('#title').waitFor({state:'visible'});
  assert.equal(await page.locator('#title').inputValue(),'Native preview test');
  await page.locator('#body').fill('');
  await page.locator('#check').click();
  await page.keyboard.type('First item');await page.keyboard.press('Enter');await page.keyboard.type('Second item');
  assert.equal(await page.locator('#body input[type=checkbox]').count(),2);
  await page.keyboard.press('Enter');assert.equal(await page.locator('#body input[type=checkbox]').count(),3);
  await page.keyboard.press('Enter');assert.equal(await page.locator('#body input[type=checkbox]').count(),2);
  await page.keyboard.type('Plain paragraph');assert.equal(await page.locator('#body input[type=checkbox]').count(),2);
  await page.locator('#body').fill('Search needle');
  await page.locator('#body').fill('Edited body');
  await page.locator('#undo').click();assert.equal(await page.locator('#body').innerText(),'Search needle');
  await page.locator('#redo').click();assert.equal(await page.locator('#body').innerText(),'Edited body');
  await page.locator('#attachment').setInputFiles(path.join(base,'icon-192.png'));
  await page.locator('.photo-attachment img').waitFor();
  assert.equal(await page.locator('.attachment-card').count(),0);
  await page.locator('.photo-open').click();await page.locator('#photoViewer[open]').waitFor();
  await page.locator('#photoViewer [data-close]').click();
  await page.getByRole('button',{name:'Remove photo'}).click();assert.equal(await page.locator('.photo-attachment').count(),0);
  await page.locator('#undo').click();await page.locator('.photo-attachment img').waitFor();
  await page.locator('#redo').click();assert.equal(await page.locator('.photo-attachment').count(),0);
  await page.locator('#undo').click();await page.locator('.photo-attachment img').waitFor();
  await page.locator('#undo').click();assert.equal(await page.locator('.photo-attachment').count(),0);
  await page.locator('#body').fill('Search needle');
  await page.locator('#done').click();
  await page.waitForFunction(()=>document.querySelector('#main').dataset.view==='list');
  await page.reload();
  await page.waitForFunction(()=>window.previewLists.at(-1)?.rows.some(r=>r.title==='Native preview test'));
  assert.deepEqual(errors,[]);
  console.log('PASS original editor, cached search, native preview actions, modal fallback and persisted note');
 } finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
