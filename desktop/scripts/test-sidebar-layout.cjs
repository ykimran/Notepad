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
   let store=localStorage.getItem('test-notebook')||JSON.stringify({schema:1,device:'test-device',seq:0,records:{},prefs:{accountChosen:true,whatsNewVersion:version,autoSync:false},lastSync:{}});
   const keys=new Map();window.testNoteConsent=true;window.testNotePrompts=[];
   window.__TAURI__={core:{invoke:async(name,args)=>{
    if(name==='desktop_save_file'){window.testSavedFile=args;return true;}
    if(name==='desktop_note_has')return keys.has(args.id+':'+args.salt);
    if(name==='desktop_note_forget'){keys.delete(args.id+':'+args.salt);return null;}
    if(name==='desktop_note_auth'){
     const key=args.id+':'+args.salt;window.testNotePrompts.push(args.method);
     if(!window.testNoteConsent)return {status:'cancel'};
     if(args.method==='enroll'){keys.set(key,args.secret);return {status:'ok'};}
     return keys.has(key)?{status:'ok',secret:keys.get(key)}:{status:'missing'};
    }
    if(name==='desktop_info')return {version,portable:false,googleClientId:null};
    if(name==='desktop_read')return store;
    if(name==='desktop_write'){store=args.notebook;localStorage.setItem('test-notebook',store);return null;}
    if(name==='desktop_check_updates')return null;
    if(name==='desktop_auth_present')return false;
    throw Error('Unexpected test native command: '+name);
   }}};
  },version);
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(()=>document.body.dataset.desktop==='true'&&document.querySelector('#main').style.getPropertyValue('--notes-width')!=='');
  await page.locator('#listMenu').click();
  await page.locator('#menu.context-menu.editor-action-menu').waitFor({state:'visible'});
  assert.deepEqual(await page.locator('#menuItems button').allTextContents(),['Sort by last edited','Sort by title']);
  assert.equal(await page.locator('#menu .dialog-head button').isVisible(),false,'compact folder popup has no Close button');
  await page.waitForTimeout(180);
  const placement=await page.evaluate(()=>{const a=document.querySelector('#listMenu').getBoundingClientRect(),m=document.querySelector('#menuSurface').getBoundingClientRect();return {gap:m.top-a.bottom,right:m.right-a.right,width:m.width};});
  assert.ok(placement.gap>=0&&placement.gap<=12,'folder popup appears below the menu button');
  assert.ok(Math.abs(placement.right)<2&&placement.width<=200,'folder popup uses compact editor menu dimensions');
  const contentGap=await page.evaluate(()=>{const right=document.querySelector('#menuSurface').getBoundingClientRect().right;return right-Math.max(...[...document.querySelectorAll('#menuItems button')].map(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getBoundingClientRect().right;}));});
  assert.ok(contentGap<27,'compact folder menu fits its longest label');
  await page.locator('#menuItems button').filter({hasText:'Sort by last edited'}).click();
  await page.locator('#menu').waitFor({state:'hidden'});
  await page.locator('#desktopRefresh').click();
  assert.match(await page.locator('#toast').textContent(),/Connect your cloud account/,'Windows Sync button gives disconnected feedback');
  await page.locator('#newNote').click();
  await page.locator('#title').fill('Sidebar layout test');
  // Load compact and wide tables through the actual input/save pipeline.
  const tableHTML=n=>'<table><tbody><tr>'+Array.from({length:n},(_,i)=>'<th>Controller '+i+'</th>').join('')+'</tr><tr>'+Array.from({length:n},(_,i)=>'<td>Feature '+i+'</td>').join('')+'</tr></tbody></table>';
  const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAABklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';
  await page.evaluate(()=>{window.originalFolderRow=document.querySelector('#folderRows .folder-row');});
  await page.locator('#body').evaluate((node,html)=>{node.innerHTML=html;node.dispatchEvent(new InputEvent('input',{bubbles:true}));},tableHTML(2)+tableHTML(9)+'<img src="'+image+'">');
  await page.waitForSelector('#notes .note-image-indicator');
  await page.waitForFunction(()=>localStorage.getItem('test-notebook')?.includes('Controller 8'));
  assert.ok(!(await page.evaluate(()=>localStorage.getItem('test-notebook'))).includes('data-note-table-scroll'),'scroll frame never persisted');
  assert.equal(await page.locator('#notes img').count(),0,'list has image indicator, not thumbnails');
  assert.ok(await page.evaluate(()=>window.originalFolderRow.isConnected),'autosave does not detach unchanged folder buttons');
  async function verifyTables(){
   const layout=await page.locator('#body').evaluate(node=>{
    const [small,wide]=node.querySelectorAll('.note-table-scroll'),outer=document.querySelector('#noteScroll');
    wide.scrollLeft=wide.scrollWidth;
    return {smallWidth:small.clientWidth,smallScroll:small.scrollWidth,wideWidth:wide.clientWidth,wideScroll:wide.scrollWidth,scrolled:wide.scrollLeft,outerScroll:outer.scrollWidth,outerWidth:outer.clientWidth,minCell:Math.min(...[...wide.querySelectorAll('td,th')].map(c=>c.getBoundingClientRect().width))};
   });
   console.log('Table layout:',JSON.stringify(layout));
   assert.ok(layout.smallScroll<=layout.smallWidth+1,'compact table fits');
   assert.ok(layout.wideScroll>layout.wideWidth+40,'wide table scrolls horizontally');
   assert.ok(layout.minCell>=65,'columns are readable, not squeezed into single-letter strips');
   assert.ok(layout.scrolled>0,'last columns accessible');
   assert.ok(layout.outerScroll<=layout.outerWidth+1,'note viewport stays vertically scrollable');
  }
  await verifyTables();
  await page.locator('#body .note-table-scroll').nth(1).evaluate(el=>el.scrollLeft=0);
  // Table actions belong directly below main formatting, above the document.
  await page.locator('#title').click();
  const tableGeometry=()=>page.evaluate(()=>{
   const rect=s=>document.querySelector(s).getBoundingClientRect();
   return {title:rect('#title').top,table:rect('#body table').top,cell:rect('#body td').top,
    cellLeft:rect('#body td').left,cellWidth:rect('#body td').width,
    scroll:document.querySelector('#noteScroll').scrollTop,editingBottom:rect('#editing').bottom,
    toolsTop:rect('#tableTools').top,toolsBottom:rect('#tableTools').bottom,formatBottom:rect('#tools').bottom,editingTop:rect('#editing').top,hidden:document.querySelector('#tableTools').hidden};
  });
  const original=await tableGeometry();assert.equal(original.hidden,true);
  await page.locator('#body td').first().click();
  await page.locator('#tableTools').waitFor({state:'visible'});
  await page.waitForTimeout(200);
  const settled=await tableGeometry();
  for(const key of ['cellLeft','cellWidth'])assert.ok(Math.abs(settled[key]-original[key])<1,'table selection keeps '+key+' stable');
  assert.ok(settled.toolsTop>=settled.formatBottom-.5&&settled.toolsBottom<=settled.editingTop+.5,'table actions are below formatting and above the document');
  assert.equal(await page.locator('#body td.table-active').count(),1);
  await page.locator('#body td').nth(1).click();
  assert.ok(await page.locator('#body td').nth(1).evaluate(cell=>cell.classList.contains('table-active')));
  assert.equal(await page.locator('#body td.table-active').count(),1);
  await page.locator('#title').click();
  await page.locator('#tableTools').waitFor({state:'hidden'});
  await page.waitForTimeout(200);
  const deselected=await tableGeometry();
  for(const key of ['title','table','cell','cellLeft','cellWidth','scroll'])
   assert.ok(Math.abs(deselected[key]-original[key])<1,'deselection keeps '+key+' stable');
  console.log('PASS table actions directly below formatting and stable cell switching');

  // Scrollbars sit closer to the pane edges; row content retains its inset.
  const gutters=await page.evaluate(()=>['folderRows','notes'].map(id=>{
   const viewport=document.getElementById(id),pane=viewport.closest('.pane'),style=getComputedStyle(viewport);
   return {gap:pane.getBoundingClientRect().right-viewport.getBoundingClientRect().right,padding:parseFloat(style.paddingRight)};
  }));
  for(const gutter of gutters){assert.ok(gutter.gap>=4&&gutter.gap<=7,'scrollbar near edge but clear of divider');assert.equal(gutter.padding,7,'row inset preserved');}
  // The scroll indicator timer used to throw Illegal invocation as well.
  await page.locator('#notes').evaluate(node=>node.dispatchEvent(new Event('scroll')));
  assert.ok(await page.locator('#notes').evaluate(node=>node.classList.contains('scroll-active')));
  await page.waitForFunction(()=>!document.querySelector('#notes').classList.contains('scroll-active'));
  // The word counter is only a corner overlay; it must not consume a full footer row.
  const statsLayout=()=>page.locator('#editing').evaluate(editing=>{
   const scroll=editing.querySelector('#noteScroll'),stats=editing.querySelector('#noteStats'),content=editing.querySelector('#noteContent');
   return {position:getComputedStyle(stats).position,scrollBottom:scroll.getBoundingClientRect().bottom,editorBottom:editing.getBoundingClientRect().bottom,statsWidth:stats.getBoundingClientRect().width,editorWidth:editing.getBoundingClientRect().width,paddingBottom:parseFloat(getComputedStyle(content).paddingBottom)};
  });
  const stats=await statsLayout();
  assert.equal(stats.position,'absolute','counter floats instead of reserving a footer');
  assert.ok(Math.abs(stats.scrollBottom-stats.editorBottom)<1,'notes scroll to bottom edge');
  assert.ok(stats.statsWidth<stats.editorWidth,'counter occupies only a corner');
  assert.ok(stats.paddingBottom>=30,'final line can scroll clear of badge');
  await page.locator('#noteStats').evaluate(e=>e.hidden=true);
  const noStats=await statsLayout();
  assert.ok(Math.abs(noStats.scrollBottom-stats.scrollBottom)<1,'hiding the badge does not change the scroll viewport');
  assert.ok(noStats.paddingBottom<stats.paddingBottom,'extra end padding removed when count hidden');
  await page.locator('#noteStats').evaluate(e=>e.hidden=false);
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
  await page.waitForTimeout(460);
  console.log('After collapse:',JSON.stringify(await layoutState()));
  if(await width()>=.5){
   await page.evaluate(()=>document.querySelector('#hideFolders').click());
   await page.waitForTimeout(460);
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
  // Rapid transitions and loss of window focus must not leave the pane inert.
  await page.evaluate(()=>{
   const hide=document.querySelector('#hideFolders'),show=document.querySelector('#showFolders');
   for(let i=0;i<4;i++){hide.click();show.click();}
   window.dispatchEvent(new Event('blur'));
  });
  await page.waitForFunction(()=>!document.querySelector('#desktopFoldersFrame').inert&&!document.querySelector('#main').classList.contains('folders-transitioning'));
  assert.ok(Math.abs(await width()-expanded)<1);
  const divider=await page.locator('#foldersDivider').boundingBox();
  await page.mouse.move(divider.x+divider.width/2,divider.y+60);
  await page.mouse.down();await page.mouse.move(divider.x+divider.width/2+8,divider.y+60);
  assert.ok(await page.locator('body').evaluate(e=>e.classList.contains('resizing-panes')));
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await page.mouse.up();
  assert.ok(!await page.locator('body').evaluate(e=>e.classList.contains('resizing-panes')),'interrupted drag resets');
  await page.locator('#foldersDivider').dblclick();
  await page.waitForFunction(expected=>Math.abs(document.querySelector('#desktopFoldersFrame').getBoundingClientRect().width-expected)<1,expanded);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('#hideFolders').click();
  assert.ok(await width()<.5,'reduced motion collapses immediately');
  await page.locator('#showFolders').click();
  assert.ok(Math.abs(await width()-expanded)<1,'restores original width');
  // The responsive drawer must also have a working hide/show toggle at a small desktop width.
  await page.setViewportSize({width:720,height:760});
  await page.locator('#back').click();
  await page.locator('#notes .note-row').first().click();
  await verifyTables();
  await page.setViewportSize({width:390,height:780});
  await verifyTables();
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
  await page.locator('#notes .note-row').first().click();
  await verifyTables();
  // DOM-level context policy in the actual desktop app; native commands are
  // exercised separately by Rust menu-policy tests.
  const contextAllowed=async selector=>page.locator(selector).first().evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,button:2})));
  assert.equal(await contextAllowed('#title'),true,'title editing menu allowed');
  assert.equal(await contextAllowed('#body'),true,'note editing menu allowed');
  assert.equal(await contextAllowed('#search'),true,'search editing menu allowed');
  assert.equal(await contextAllowed('#editorModified'),false,'no browser menu over note metadata');
  assert.equal(await contextAllowed('#notes'),false,'no browser menu over list backdrop');
  const heldNote=page.locator('#notes .note-open').first();
  const heldBox=await heldNote.boundingBox();
  await page.mouse.move(heldBox.x+heldBox.width/2,heldBox.y+heldBox.height/2);
  await page.mouse.down();await page.waitForTimeout(650);
  assert.equal(await page.locator('#menu').evaluate(e=>e.open),false,'left-click hold never opens Windows note actions');
  await page.mouse.up();
  await heldNote.click({button:'right'});
  await page.locator('#menu').waitFor({state:'visible'});
  assert.ok(await page.locator('#menu').evaluate(e=>e.classList.contains('editor-action-menu')));
  assert.match(await page.locator('#menuSurface').evaluate(e=>e.style.transformOrigin),/px/);
  await page.keyboard.press('Escape');
  await page.locator('#menu').waitFor({state:'hidden'});
  // All settings sections and the standalone settings dialogs must behave as UI, not document content.
  await page.locator('#settingsBtn').click();
  const settingsLabels=await page.locator('#settingsTitle,#settingsMenu button span,#settings [data-settings] h3,#settings .settings-description,#settings .font-preview,#settings .settings-changelog h4,#account h2,#account .muted,#toolbarConfig h2,#toolbarConfig h3,#toolbarConfig .muted,#whatsNewDialog h2,#whatsNewVersion').evaluateAll(elements=>elements.map(el=>[el.textContent.trim(),getComputedStyle(el).userSelect]));
  assert.ok(settingsLabels.length>=20,'all settings categories and secondary dialogs covered');
  for(const [label,selection] of settingsLabels)assert.equal(selection,'none',label);
  assert.equal(await page.locator('#clientKey').evaluate(el=>getComputedStyle(el).userSelect),'text','settings text fields remain editable');
  assert.notEqual(await page.locator('#title').evaluate(el=>getComputedStyle(el).userSelect),'none','note titles remain selectable');
  assert.notEqual(await page.locator('#body').evaluate(el=>getComputedStyle(el).userSelect),'none','note content remains selectable');
  // Change the actual setting and ensure note previews disappear immediately.
  await page.locator('#settingsMenu [data-page="appearance"]').click();
  await page.locator('#notePreview + .settings-dropdown').click();await page.locator('#menuItems').getByRole('button',{name:'None',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#notes .note-row')?.classList.contains('title-only'));
  assert.equal(await page.locator('#notes .note-row small').count(),0);
  await page.locator('#notePreview + .settings-dropdown').click();await page.locator('#menuItems').getByRole('button',{name:'First line',exact:true}).click();
  await page.waitForSelector('#notes .note-row small');
  await page.locator('#settings .settings-back').click();
  await page.locator('#settings .settings-back').click();
  // Real pointer drag-and-drop must move the existing note, preserving its data.
  await page.locator('#folderAdd').click();
  await page.locator('#entryInput').fill('Drop destination');
  await page.locator('#entryForm button[type=submit]').click();
  const destination=page.locator('#folderRows .folder-row').filter({hasText:'Drop destination'});
  await destination.waitFor();
  await page.locator('#folderRows .folder-row').filter({hasText:'All Notes'}).click();
  await page.locator('#notes .note-open').first().dragTo(destination);
  await page.waitForFunction(()=>{
   const entries=Object.entries(JSON.parse(localStorage.getItem('test-notebook')).records);
   const target=entries.find(([,r])=>r.kind==='folder'&&r.heads[0].value.name==='Drop destination');
   return target&&entries.some(([,r])=>r.kind==='note'&&r.heads[0].value.folder===target[0]&&r.heads[0].value.body.includes('Controller 8'));
  });
  await destination.click();
  const allNotes=page.locator('#folderRows .folder-row').filter({hasText:'All Notes'});
  await page.locator('#notes .note-open').first().dragTo(allNotes);
  await page.waitForFunction(()=>{
   const records=Object.values(JSON.parse(localStorage.getItem('test-notebook')).records);
   return records.some(r=>r.kind==='note'&&r.heads[0].value.folder===''&&r.heads[0].value.body.includes('Controller 8'));
  });
  await allNotes.click();
  await page.locator('#notes .note-open').first().dragTo(destination);
  await page.waitForFunction(()=>{
   const records=Object.entries(JSON.parse(localStorage.getItem('test-notebook')).records);
   const target=records.find(([,r])=>r.kind==='folder'&&r.heads[0].value.name==='Drop destination');
   return target&&records.some(([,r])=>r.kind==='note'&&r.heads[0].value.folder===target[0]&&r.heads[0].value.body.includes('Controller 8'));
  });
  await destination.click();
  await page.locator('#notes .note-row').first().click();
  // Right-click note list actions stay compact, while editor actions are labeled.
  await page.locator('#notes .note-open').first().click({button:'right'});
  assert.deepEqual(await page.locator('#menuItems button').allTextContents(),['Pin note','Move note','Lock note','Delete note']);
  assert.ok(await page.locator('#menu').evaluate(e=>e.classList.contains('editor-action-menu')));
  await page.keyboard.press('Escape');
  await page.locator('#menu').waitFor({state:'hidden'});
  await page.locator('#editorMenu').click();
  assert.deepEqual(await page.locator('#menuItems button').allTextContents(),['Pin note','Move note','Lock note','Duplicate note','Save (.md)','Delete note']);
  assert.equal(await page.locator('#menuItems').evaluate(e=>getComputedStyle(e).flexDirection),'column');
  await page.getByRole('button',{name:'Save (.md)',exact:true}).click();
  await page.waitForFunction(()=>!!window.testSavedFile);
  const exported=await page.evaluate(async()=>{
   const {readZip,createNoteMarkdownExport}=await import('/backup.js');
   const saved=window.testSavedFile;
   const bytes=Uint8Array.from(atob(saved.data),c=>c.charCodeAt(0));
   const files=await readZip(new Blob([bytes]));
   const plain=createNoteMarkdownExport({body:'<p><strong>Bold</strong></p>',attachments:[]},'Plain test');
   return {name:saved.name,markdown:new TextDecoder().decode(files.get('Sidebar layout test.md')),image:[...files.get('attachments/image-1.png')].slice(0,8),plainName:plain.name,plainText:await plain.blob.text()};
  });
  assert.equal(exported.name,'Sidebar layout test.zip');
  assert.match(exported.markdown,/Controller 8/);
  assert.match(exported.markdown,/!\[image-1.png\]\(attachments\/image-1.png\)/);
  assert.deepEqual(exported.image,[137,80,78,71,13,10,26,10]);
  assert.equal(exported.plainName,'Plain test.md');
  assert.equal(exported.plainText,'# Plain test\n\n**Bold**\n');
  await page.locator('#editorMenu').click();
  await page.getByRole('button',{name:'Lock note',exact:true}).click();
  await page.waitForFunction(()=>{
   const note=Object.values(JSON.parse(localStorage.getItem('test-notebook')).records).find(r=>r.kind==='note').heads[0].value;
   return note.lock?.account&&note.body===''&&document.querySelector('#editing').hidden;
  });
  assert.ok(!(await page.evaluate(()=>localStorage.getItem('test-notebook'))).includes('Controller 8'),'locked content is encrypted at rest');
  await page.evaluate(()=>window.testNoteConsent=false);
  await page.locator('#notes .note-row').first().click();
  await page.waitForFunction(()=>window.testNotePrompts.includes('unlock'));
  assert.ok(await page.locator('#editing').evaluate(e=>e.hidden),'canceled Windows Hello keeps the editor locked');
  await page.evaluate(()=>window.testNoteConsent=true);
  await page.locator('#notes .note-row').first().click();
  await page.waitForSelector('#body .note-table-scroll');
  await verifyTables();
  await page.evaluate(()=>window.notepadNativeFocusChanged(false));
  await page.waitForFunction(()=>document.querySelector('#editing').hidden);
  assert.deepEqual(await page.evaluate(()=>window.testNotePrompts),['enroll','unlock','unlock']);
  console.log('PASS note preview None, desktop drag-and-drop, encrypted note lock, canceled unlock, successful unlock, focus relock (mock Windows Hello)');
  assert.deepEqual(errors,[]);
  console.log('PASS actual Windows frontend: collapse, notes-pane reflow, reopening, active note, reduced motion, narrow drawer, persisted state');
  // A separate local-only mock exercises the actual connected-account UI.
  const account=await browser.newPage({viewport:{width:1100,height:760}}),accountErrors=[];
  account.on('pageerror',e=>accountErrors.push(e.message));
  await account.addInitScript(version=>{
   let store=JSON.stringify({schema:1,device:'account-test',seq:0,records:{},prefs:{provider:'google',google:'test-client',accountChosen:true,whatsNewVersion:version,autoSync:false},lastSync:{}});
   window.__TAURI__={core:{invoke:async(name,args)=>{
    if(name==='desktop_info')return {version,portable:false,googleClientId:'test-client'};
    if(name==='desktop_read')return store;
    if(name==='desktop_write'){store=args.notebook;return null;}
    if(name==='desktop_check_updates')return null;
    if(name==='desktop_auth_present')return true;
    if(name==='desktop_refresh_auth')return {token:'mock-drive-token',expiresIn:3600,stored:true};
    if(name==='desktop_clear_auth')return null;
    throw Error('Unexpected account-test command: '+name);
   }}};
  },version);
  let emailRequests=0;
  await account.route('https://www.googleapis.com/drive/v3/about?*',async route=>{
   const headers={'access-control-allow-origin':'*','access-control-allow-headers':'authorization','access-control-allow-methods':'GET, OPTIONS'};
   if(route.request().method()==='OPTIONS')return route.fulfill({status:204,headers});
   assert.equal(route.request().headers().authorization,'Bearer mock-drive-token');
   emailRequests++;
   await route.fulfill({status:emailRequests===1?503:200,headers,contentType:'application/json',body:JSON.stringify(emailRequests===1?{}:{user:{emailAddress:'connected@example.com'}})});
  });
  await account.goto('http://127.0.0.1:'+server.address().port);
  await account.waitForLoadState('networkidle');
  await account.locator('#settingsBtn').click();
  await account.locator('#settingsMenu [data-page="account"]').click();
  await account.locator('#accountEmailRetry').waitFor({state:'visible'});
  await account.locator('#accountEmailRetry').click();
  await account.waitForFunction(()=>document.querySelector('#accountEmail').textContent==='connected@example.com');
  assert.ok(await account.locator('#accountEmail').isVisible());
  assert.equal(await account.locator('#accountLabel').innerText(),'Google Drive');
  assert.equal(await account.locator('#accountConnection').innerText(),'Connected');
  const syncRect=await account.locator('#syncNow').boundingBox(),disconnectRect=await account.locator('#disconnect').boundingBox();
  assert.equal(syncRect.x,disconnectRect.x);assert.equal(syncRect.width,disconnectRect.width);assert.ok(syncRect.y<disconnectRect.y);
  assert.ok(await account.locator('#accountEmailCheck').isVisible());
  for(const selector of ['#settingsTitle','#accountLabel','#syncStatus','label:has(#autoSync)','#disconnect']){
   assert.equal(await account.locator(selector).evaluate(el=>getComputedStyle(el).userSelect),'none',selector);
  }
  assert.equal(await account.locator('#accountEmailText').evaluate(el=>getComputedStyle(el).userSelect),'text');
  assert.equal(await account.locator('#clientKey').evaluate(el=>getComputedStyle(el).userSelect),'text');
  assert.equal(emailRequests,2,'one failed request and one successful retry');
  await account.reload();
  await account.waitForLoadState('networkidle');
  await account.locator('#settingsBtn').click();
  await account.locator('#settingsMenu [data-page="account"]').click();
  await account.waitForFunction(()=>document.querySelector('#accountEmail').textContent==='connected@example.com');
  assert.ok(await account.locator('#accountEmail').isVisible());
  assert.equal(emailRequests,2,'app restart reuses cached account email');
  await account.locator('#disconnect').click();
  await account.waitForFunction(()=>document.querySelector('#accountEmail').hidden&&document.querySelector('#accountEmail').textContent==='');
  assert.equal(await account.evaluate(()=>localStorage.getItem('notepad.google.email.v1')),null,'disconnect clears saved email');
  assert.deepEqual(accountErrors,[]);
  console.log('PASS actual Account & sync UI: restored Google authorization, visible address, retry, disconnect');

 }finally{await browser?.close();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

