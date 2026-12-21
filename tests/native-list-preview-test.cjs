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
  await page.locator('#menu [data-close]').click();
  await page.evaluate(r=>window.mementoNativeListAction('open',r.id,r.rev),row);
  await page.locator('#title').waitFor({state:'visible'});
  assert.equal(await page.locator('#title').inputValue(),'Native preview test');
  await page.locator('#done').click();
  await page.waitForFunction(()=>document.querySelector('#main').dataset.view==='list');
  await page.reload();
  await page.waitForFunction(()=>window.previewLists.at(-1)?.rows.some(r=>r.title==='Native preview test'));
  assert.deepEqual(errors,[]);
  console.log('PASS original editor, cached search, native preview actions, modal fallback and persisted note');
 } finally{if(browser)await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
