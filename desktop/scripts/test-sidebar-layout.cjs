/* Optional rendered-layout regression. Generate frontend first; run with Playwright and a Chromium/Edge browser.
   CHROMIUM_PATH can point to a system browser executable. No native runtime or notebook data is required. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../frontend');
const server=http.createServer((req,res)=>{
 const name=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
 const file=path.join(root,name);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',({'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png'})[path.extname(name)]||'application/octet-stream');
 if(name==='index.html'){
  // Exercise the actual generated layout and adapter without loading the native application.
  return res.end(fs.readFileSync(file,'utf8').replace(/<script\b[^>]*src="\.\/(?:app|window-chrome)\.js"[^>]*><\/script>/g,''));
 }
 res.end(fs.readFileSync(file));
});
(async()=>{
 let browser;
 try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  const page=await browser.newPage({viewport:{width:1100,height:760},reducedMotion:'no-preference'});
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.evaluate(async()=>{
   window.__TAURI__={core:{invoke:async name=>{if(name==='desktop_info')return {version:'test',portable:false};throw Error(name);}}};
   const {desktop}=await import('./desktop.js');await desktop.init();
  });
  const width=()=>page.locator('#desktopFoldersFrame').evaluate(node=>node.getBoundingClientRect().width);
  const expanded=await width();assert.ok(expanded>=165);
  const start=await page.locator('#main').evaluate(e=>e.getBoundingClientRect().left);
  await page.locator('#hideFolders').click();
  await page.waitForFunction(()=>document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width===0);
  assert.equal(await width(),0);
  assert.ok(Math.abs(await page.locator('#list').evaluate(e=>e.getBoundingClientRect().left)-start)<1);
  assert.equal(await page.locator('#desktopFoldersFrame').evaluate(e=>e.inert),true);
  await page.locator('#showFolders').click();
  await page.waitForFunction(expected=>Math.abs(document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width-expected)<1,expanded);
  assert.equal(await page.locator('#desktopFoldersFrame').evaluate(e=>e.inert),false);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#hideFolders').click();
  assert.equal(await width(),0);
  await page.locator('#showFolders').click();
  assert.equal(await width(),expanded);
  console.log('PASS rendered Windows sidebar collapses to zero, reflows the notes pane, restores width and respects reduced motion');
 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
