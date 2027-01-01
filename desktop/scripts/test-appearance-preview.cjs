const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const version=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../package.json'),'utf8')).version;
const roots={android:path.resolve(__dirname,'../../dist'),windows:path.resolve(__dirname,'../frontend')};
const MIME={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.ttf':'font/ttf'};
const server=http.createServer((req,res)=>{
 const [platform,...parts]=new URL(req.url,'http://localhost').pathname.split('/').filter(Boolean),root=roots[platform];
 if(!root){res.writeHead(404);return res.end();}
 const f=path.resolve(root,parts.join('/')||'index.html');
 if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',MIME[path.extname(f)]||'application/octet-stream');res.end(fs.readFileSync(f));
});
(async()=>{let browser;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,channel:process.env.CHROMIUM_CHANNEL||undefined,args:['--no-sandbox']});
 for(const platform of ['android','windows']){
  const mobile=platform==='android',page=await browser.newPage({viewport:mobile?{width:390,height:780}:{width:1150,height:780},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce'}),errors=[];
  await page.clock.setFixedTime(new Date(2027,0,15,12));
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(({mobile,version})=>{
   if(mobile){let location={id:'',label:''},pickCount=0;window.bugReports=0;window.MementoNative={reportBug(){window.bugReports++;},getBackupLocation:()=>JSON.stringify(location),chooseBackupLocation(){if(++pickCount>1)location={id:'test-folder',label:'Internal storage/Test'};queueMicrotask(()=>window.mementoBackupLocationChanged(location));},beginExport:()=> 'test-backup',appendExport:()=>true,finishBackupExport:()=>true,removeBackupCopy:()=>true,configuration:()=>JSON.stringify({version,packageName:'com.memento.notes',imeInsets:true,systemDark:false}),setAppearance(){},setSystemBarScrim(){},setDrawerSwipeMode(){},checkForUpdates(){}};return;}
   window.bugReports=0;let location={id:'',label:''},pickCount=0;let store=JSON.stringify({schema:1,device:'test-device',seq:0,records:{},prefs:{accountChosen:true,whatsNewVersion:version,autoSync:false},lastSync:{}});
   window.__TAURI__={core:{invoke:async(name,args)=>{
    if(name==='desktop_report_bug'){window.bugReports++;return null;}
    if(name==='desktop_info')return {version,portable:false,googleClientId:null};
    if(name==='desktop_read')return store;
    if(name==='desktop_write'){store=args.notebook;return null;}
    if(name==='desktop_check_updates')return null;
    if(name==='desktop_auth_present')return false;
    if(name==='desktop_backup_location')return location;
    if(name==='desktop_choose_backup_location'){if(++pickCount>1)location={id:'C:/Test',label:'C:/Test'};return location;}
    if(name==='desktop_write_backup_copy'||name==='desktop_remove_backup_copy')return null;
    throw Error('Unexpected test command '+name);
   }}};
  },{mobile,version});
  await page.goto('http://127.0.0.1:'+server.address().port+'/'+platform+'/');
  if(mobile){await page.locator('#localAccount').click();await page.locator('#foldersBack').click();}
  await page.locator('#settingsBtn').click();await page.locator('#settingsMenu [data-page=appearance]').click();
  const select=async(id,label)=>{
   await page.locator('#'+id+' .settings-dropdown').click();
   const chosen=page.locator('#menuItems button.settings-option[aria-pressed=true]');
   assert.equal(await chosen.count(),1,'exactly one selected settings row');
   assert.equal(await page.locator('#menuItems svg').count(),0,'no check icon or indented text');
   assert.ok(await chosen.evaluate(e=>getComputedStyle(e).backgroundColor!=='rgba(0, 0, 0, 0)'));
   await page.locator('#menuItems').getByRole('button',{name:label,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('#menu').open);
  };
  assert.equal(await page.locator('#font option').count(),5);
  assert.equal(await page.locator('.palette-preview-surface').count(),0);
  assert.equal(await page.locator('.palette-label-row .palette-preview-accent').textContent(),'Accent');
  assert.equal(await page.locator('#resetZoom svg use').getAttribute('href'),'#i-rotate-ccw');
  assert.equal(await page.locator('#resetZoom').isDisabled(),true);
  const segments=page.locator('#modeChoices');assert.equal(await segments.locator('button').count(),3);
  const sizes=await segments.locator('button').evaluateAll(bs=>bs.map(b=>b.getBoundingClientRect().width));assert.ok(Math.max(...sizes)-Math.min(...sizes)<2,'equal theme segments');
  await segments.getByRole('button',{name:'Dark',exact:true}).click();assert.equal(await segments.locator('[aria-pressed=true]').innerText(),'Dark');
  await segments.getByRole('button',{name:'Light',exact:true}).click();assert.equal(await segments.locator('[aria-pressed=true]').innerText(),'Light');
  await select('colorChoices','Ruby');
  assert.equal(await page.locator('body').getAttribute('data-color'),'ruby');
  const color=key=>page.evaluate(key=>getComputedStyle(document.body).getPropertyValue('--'+key).trim(),key);
  assert.equal(await color('tint'),'#ffc0c9');
  const trigger=page.locator('#colorChoices .settings-dropdown'),before=await trigger.boundingBox();
  assert.equal(await trigger.evaluate(e=>getComputedStyle(e).paddingRight),'16px');
  await page.locator('#expressiveToggle').check();assert.equal(await color('tint'),'#ffa5b8');assert.deepEqual(await trigger.boundingBox(),before);
  await page.locator('#expressiveToggle').uncheck();await select('colorChoices','Lilac');assert.equal(await color('tint'),'#c8b9ff');
  const slider=page.locator('#appZoom');
  await slider.evaluate(e=>{e.value='125';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.equal(await page.locator('#zoomValue').textContent(),'125%');
  const rect=await page.locator('#main').boundingBox();assert.ok(rect.y+rect.height<=781,'zoom must not clip layout');
  await select('colorChoices','Cobalt');assert.equal(await color('tint'),'#dce2ff');
  await page.locator('#resetZoom').click();assert.equal(await page.locator('#zoomValue').textContent(),'100%');
  // New Year snow is static, only shown for the current What’s New popup.
  await page.locator('#settings .settings-back:visible').click();await page.locator('#settingsMenu [data-page=about]').click();
  await page.locator('#whatsNewButton').click();await page.locator('#whatsNewDialog').waitFor({state:'visible'});assert.equal(await page.locator('#newYearGreeting').isVisible(),false);
  assert.equal(await page.locator('#whatsNewDialog').getAttribute('class').then(x=>x.includes('new-year-edition')),true);
  assert.equal(await page.locator('#whatsNewDialog').evaluate(e=>getComputedStyle(e,'::before').animationName),'none');
  await page.locator('#whatsNewDialog [data-close]').click();
  await page.evaluate(()=>window.mementoUpdateStatus('Downloading · 45%',true));
  assert.equal(await page.locator('#updateProgress').getAttribute('aria-valuenow'),'45');
  assert.equal(await page.locator('#updateProgressFill').getAttribute('width'),'144');
  await page.locator('#settings .settings-back:visible').click();
  await page.locator('#settingsMenu [data-page=editing]').click();
  const toolOrder=selector=>page.locator(selector+' button').evaluateAll(items=>items.map(b=>b.querySelector('use')?.getAttribute('href')));
  assert.deepEqual(await toolOrder('#previewToolScroll'),await toolOrder('#toolScroll'));
  assert.deepEqual(await toolOrder('#toolbarPreview .history-actions'),await toolOrder('#tools .history-actions'));
  await page.locator('#configureToolbarSettings').scrollIntoViewIfNeeded();
  const editingScroll=await page.locator('#configureToolbarSettings').evaluate(e=>e.closest('.settings-content').scrollTop);
  await page.locator('#configureToolbarSettings').click();
  if(mobile)assert.equal(await page.locator('#settings').evaluate(e=>e.open&&e.dataset.page==='editing'),true);
  await page.locator('#enabledTools [data-tool=bold]').getByRole('button',{name:'Remove Bold'}).click();
  await page.locator('#toolbarConfig [data-close]').click();
  await page.locator('#configureToolbarSettings').waitFor({state:'visible'});
  if(mobile){assert.equal(await page.locator('#configureToolbarSettings').evaluate(e=>e.closest('.settings-content').scrollTop),editingScroll);await page.locator('#configureToolbarSettings').click();await page.evaluate(()=>window.mementoBack());assert.equal(await page.locator('#toolbarConfig').evaluate(e=>e.open),false);assert.equal(await page.locator('#settings').evaluate(e=>e.open&&e.dataset.page==='editing'),true);}
  assert.deepEqual(await toolOrder('#previewToolScroll'),await toolOrder('#toolScroll'));
  assert.equal(await page.locator('#previewToolScroll [data-tool=bold]').count(),0);
  await page.locator('#markdownToggle').uncheck();
  await page.locator('#listContinueToggle').uncheck();
  await page.locator('#noteStatsMode + .settings-dropdown').click();
  await page.locator('#menuItems').getByRole('button',{name:'Words',exact:true}).click();
  await page.waitForFunction(()=>!document.querySelector('#menu').open);
  assert.equal(await page.locator('#noteStatsMode').inputValue(),'words');
  await page.locator('#settings .settings-back:visible').click();
  await page.locator('#settingsMenu [data-page=backup]').click();
  assert.equal(await page.locator('#backupLocationLabel').innerText(),'No folder selected');
  await page.locator('#autoBackupLocal').click();
  await page.waitForFunction(()=>!document.querySelector('#autoBackupLocal').checked&&!document.querySelector('#autoBackupLocal').disabled);
  await page.locator('#backupNowLocal').click();
  await page.waitForFunction(()=>document.querySelector('#backupLocationLabel').textContent!=='No folder selected');
  assert.equal(await page.locator('#chooseBackupLocation span').innerText(),'Change folder');
  await page.waitForFunction(()=>!document.querySelector('#lastBackupLocal').textContent.includes('Never'));
  await page.locator('#manageBackupLocal').click();
  await page.locator('#backupEntries .backup-row').first().waitFor();
  assert.equal(await page.locator('#backupEntries .backup-row').count(),1);
  await page.locator('#backupEntries .backup-row button').click();
  await page.locator('#menuItems').getByRole('button',{name:'Delete',exact:true}).click();
  await page.locator('#confirmActionCancel').click();
  assert.equal(await page.locator('#backupEntries .backup-row').count(),1);
  await page.locator('#backupEntries .backup-row button').click();
  await page.locator('#menuItems').getByRole('button',{name:'Delete',exact:true}).click();
  await page.locator('#confirmActionAccept').click();
  await page.locator('#backupEntries .backup-row').waitFor({state:'detached'});
  await page.locator('#backupTabCloud').click();
  await page.waitForFunction(()=>document.querySelector('#backupSummary').textContent.includes('Connect Google Drive'));
  await page.locator('#backupManager [data-close]').click();
  assert.equal(await page.locator('#backupFrequencyCloud').count(),0);
  assert.ok((await page.locator('#backupCloudPolicy').textContent()).includes('latest 7'));
  await page.locator('#settings .settings-back:visible').click();
  await page.locator('#settingsMenu [data-page=about]').click();
  assert.equal(await page.locator('.about-card #aboutVersion').innerText(),'Version '+version);
  assert.equal(await page.locator('.about-links #bugReport').getAttribute('href'),'mailto:notepad.support@gmail.com');await page.locator('#bugReport').click();assert.equal(await page.evaluate(()=>window.bugReports),1);
  assert.equal(await page.locator('.about-card #checkUpdate').count(),1);
  assert.equal(await page.locator('.about-card #whatsNewButton').count(),1);
  assert.equal(await page.locator('.about-card #updateProgress').count(),1);
  assert.equal(await page.locator('#settingsMenu [data-page=updates]').count(),0);

  assert.equal(await page.locator('#changelogEntries .changelog-release').count(),1);
  assert.equal(await page.locator('#olderChangelog').getAttribute('aria-hidden'),'true');
  await page.locator('#toggleChangelog').click();
  assert.equal(await page.locator('#olderChangelog').getAttribute('aria-hidden'),'false');
  assert.ok(await page.locator('#olderChangelogEntries .changelog-release').count()>1);
  await page.locator('#toggleChangelog').click();
  assert.equal(await page.locator('#olderChangelog').getAttribute('aria-hidden'),'true');
  assert.deepEqual(errors,[]);
  await page.close();console.log('PASS '+platform+' palette migration, expressive colors only, dropdown padding/position, global zoom, static New Year snow, progress, live toolbar preview, editing controls, backup creation, tabs and custom confirmation');
 }
} catch(e){console.error(e);process.exitCode=1;}finally{await browser?.close();server.close();}})();
