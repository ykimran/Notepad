/* Browser regression against both actual frontends, using disposable stores.
 * Windows native IO and Android IME visibility are mocked, not credentials. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const roots={windows:path.resolve(__dirname,'../frontend'),android:path.resolve(__dirname,'../../dist')};
const version=JSON.parse(fs.readFileSync(path.join(__dirname,'../package.json'),'utf8')).version;
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.ttf':'font/ttf','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const [,platform,...parts]=new URL(req.url,'http://localhost').pathname.split('/');
 const root=roots[platform],file=root&&path.resolve(root,parts.join('/')||'index.html');
 if(!root||!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
 res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
 res.end(fs.readFileSync(file));
});
async function exercise(browser,platform){
 const mobile=platform==='android',context=await browser.newContext({viewport:mobile?{width:390,height:780}:{width:1200,height:800},reducedMotion:'reduce',hasTouch:mobile,isMobile:mobile});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.setDefaultTimeout(10000);
 try{
  await page.addInitScript(({mobile,version})=>{
   window.testOpenedLinks=[];
   if(mobile){window.MementoNative={openNoteLink:url=>window.testOpenedLinks.push(url),configuration:()=>JSON.stringify({version,packageName:'com.memento.notes',imeInsets:true}),setAppearance(){},setSystemBarScrim(){},setDrawerSwipeMode(){}};return;}
   let store=localStorage.getItem('editor-test-notebook')||JSON.stringify({schema:1,device:'format-test',seq:0,records:{},prefs:{accountChosen:true,whatsNewVersion:version,autoSync:false},lastSync:{}});
   window.__TAURI__={core:{invoke:async(name,args)=>{
    if(name==='desktop_open_url'){window.testOpenedLinks.push(args.url);return null;}
    if(name==='desktop_info')return {version,portable:false,googleClientId:null};
    if(name==='desktop_read')return store;
    if(name==='desktop_write'){store=args.notebook;localStorage.setItem('editor-test-notebook',store);return null;}
    if(name==='desktop_check_updates')return null;
    if(name==='desktop_auth_present')return false;
    throw Error('Unexpected test command '+name);
   }}};
  },{mobile,version});
  await page.goto('http://127.0.0.1:'+server.address().port+'/'+platform+'/');
  if(mobile){
   await page.locator('#account').waitFor({state:'visible'});
   assert.equal(await page.locator('#dropboxAccount').isDisabled(),true);
   assert.match(await page.locator('#dropboxAccount').innerText(),/Coming soon/);
   await page.locator('#localAccount').click();
  }else await page.waitForFunction(()=>document.body.dataset.desktop==='true');
  await page.locator('#newNote').click();
  await page.locator('#title').fill('Formatting regression');
  await page.locator('#editorMenu').click();
  await page.locator('#menu.context-menu.editor-action-menu').waitFor({state:'visible'});
  const menuGap=await page.evaluate(()=>{const right=document.querySelector('#menuSurface').getBoundingClientRect().right;return right-Math.max(...[...document.querySelectorAll('#menuItems button')].map(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getBoundingClientRect().right;}));});
  assert.ok(menuGap<30,'editor popup fits longest action label without wasted width');
  await page.keyboard.press('Escape');await page.locator('#menu').waitFor({state:'hidden'});

  if(mobile){
   const visible=()=>page.locator('#tools').evaluate(e=>e.classList.contains('keyboard-visible'));
   assert.equal(await visible(),false);
   await page.evaluate(()=>window.mementoKeyboardChanged(true));
   assert.equal(await visible(),true,'show on the native inset signal without a timer');
   await page.evaluate(()=>window.mementoKeyboardChanged(false));
   assert.equal(await visible(),false,'hide on the native inset signal without a timer');
   await page.evaluate(()=>window.mementoKeyboardChanged(true));
   assert.equal(await visible(),true);
  }
  const body=page.locator('#body');
  const setBody=async html=>body.evaluate((e,html)=>{e.focus();e.innerHTML=html;e.dispatchEvent(new InputEvent('input',{bubbles:true}));const r=document.createRange();r.selectNodeContents(e);r.collapse(false);getSelection().removeAllRanges();getSelection().addRange(r);},html);
  const select=async(text,start=0,end=text.length)=>body.evaluate((e,{text,start,end})=>{
   e.focus();const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let node;
   while(node=walker.nextNode())if(node.data.includes(text)){
    const offset=node.data.indexOf(text),r=document.createRange();r.setStart(node,offset+start);r.setEnd(node,offset+end);getSelection().removeAllRanges();getSelection().addRange(r);return;
   }throw Error('Text missing: '+text);
  },{text,start,end});
  const press=async id=>mobile?page.locator('#tools #'+id).tap():page.locator('#tools #'+id).click();
  const active=async(id,on)=>page.waitForFunction(({id,on})=>document.getElementById(id)?.getAttribute('aria-pressed')===String(on),{id,on});
  const marks=async text=>body.evaluate((e,text)=>{
   const walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let n;
   while(n=walker.nextNode())if(n.data.includes(text)){
    const style=getComputedStyle(n.parentElement),decorations=[];
    for(let p=n.parentElement;p&&p!==e;p=p.parentElement)decorations.push(getComputedStyle(p).textDecorationLine);
    return {bold:Number(style.fontWeight)>=600,italic:style.fontStyle==='italic',underline:decorations.some(d=>d.includes('underline')),strike:decorations.some(d=>d.includes('line-through'))};
   }return null;
  },text);
  await setBody('<div>Alpha Beta</div>');await select('Alpha');
  await active('bold',false);await page.locator('#bold').hover();
  assert.equal(await page.locator('#bold').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)','inactive hover remains transparent');
  for(const id of ['bold','italic','underline','strike']){await press(id);await active(id,true);}
  assert.deepEqual(await marks('Alpha'),{bold:true,italic:true,underline:true,strike:true});
  await press('bold');await active('bold',false);
  assert.deepEqual(await marks('Alpha'),{bold:false,italic:true,underline:true,strike:true});
  await select('Beta',1,1);await active('italic',false);await active('underline',false);await active('strike',false);
  await setBody('<div>Start </div>');await select('Start ',6,6);
  await press('bold');await active('bold',true);await press('italic');await active('italic',true);
  await page.keyboard.insertText('Typed combo');
  assert.deepEqual(await marks('Typed combo'),{bold:true,italic:true,underline:false,strike:false});
  // Paste combined styles and semantic strikethrough; undo/redo retains markup.
  await setBody('<div>Paste here </div>');await select('Paste here ',11,11);
  await body.evaluate(e=>{
   const data=new DataTransfer();data.setData('text/html','<span style="font-weight:bold;font-style:italic;text-decoration-line:underline line-through">Pasted marks</span><del>Deleted text</del>');
   e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
  });
  await page.waitForFunction(()=>document.querySelector('#body').textContent.includes('Pasted marks'));
  assert.deepEqual(await marks('Pasted marks'),{bold:true,italic:true,underline:true,strike:true});
  assert.equal((await marks('Deleted text')).strike,true);
  await press('undo');assert.ok(!(await body.innerText()).includes('Pasted marks'));
  await press('redo');assert.deepEqual(await marks('Pasted marks'),{bold:true,italic:true,underline:true,strike:true});
  // Save and reopen through the actual store to catch sanitization regressions.
  await page.locator('#done').click();
  await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  if(mobile)await page.evaluate(()=>window.mementoKeyboardChanged(true));
  assert.deepEqual(await marks('Pasted marks'),{bold:true,italic:true,underline:true,strike:true});
  assert.equal((await marks('Deleted text')).strike,true);
  // Table alignment controls preserve caret, apply to the selected cell, and survive sanitization.
  await setBody('<table><tbody><tr><td>Align me</td><td>Other cell</td></tr></tbody></table>');
  await select('Align me',3,3);
  await page.locator('#tableTools').waitFor({state:'visible'});
  if(mobile){
   const tableVisible=()=>page.locator('#tableTools').isVisible();
   await page.evaluate(()=>window.mementoKeyboardChanged(false));assert.equal(await tableVisible(),false);
   await page.evaluate(()=>window.mementoKeyboardChanged(true));assert.equal(await tableVisible(),true);
  }
  const first=body.locator('td').first(),other=body.locator('td').nth(1);
  const switches=await body.evaluate(async e=>{
   const [a,b]=e.querySelectorAll('td'),tools=document.querySelector('#tableTools'),mutations=[];
   const observer=new MutationObserver(records=>mutations.push(...records.map(r=>r.oldValue)));
   observer.observe(tools,{attributes:true,attributeFilter:['hidden'],attributeOldValue:true});
   const caret=node=>{const r=document.createRange();r.selectNodeContents(node);r.collapse(true);getSelection().removeAllRanges();getSelection().addRange(r);document.dispatchEvent(new Event('selectionchange'));};
   const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   b.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,pointerId:19,isPrimary:true,button:0}));
   caret(e);await frame(); // old/intermediate selection must not hide table actions
   caret(b);document.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:19,isPrimary:true,button:0}));
   b.dispatchEvent(new MouseEvent('click',{bubbles:true}));await frame();
   const selected=b.classList.contains('table-active');observer.disconnect();caret(a);await frame();
   return {mutations,selected};
  });
  assert.deepEqual(switches,{mutations:[],selected:true},'cell-to-cell pointer events never hide and re-show the formatting controls');
  await select('Align me',3,3);

  await page.locator('#cellAlignCenter').click();
  assert.equal(await first.evaluate(e=>e.style.textAlign),'center');
  assert.equal(await page.locator('#cellAlignCenter').getAttribute('aria-pressed'),'true');
  if(!mobile)await page.keyboard.press('Control+r');else await page.locator('#cellAlignRight').tap();
  assert.equal(await first.evaluate(e=>e.style.textAlign),'right');
  if(!mobile)await page.keyboard.press('Control+l');else await page.locator('#cellAlignLeft').tap();
  assert.equal(await first.evaluate(e=>e.style.textAlign),'left');assert.equal(await other.evaluate(e=>e.style.textAlign),'');
  if(!mobile){await page.keyboard.press('Control+e');assert.equal(await first.evaluate(e=>e.style.textAlign),'center');}
  else await page.locator('#cellAlignCenter').tap();
  await page.locator('#done').click();
  await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  assert.equal(await body.locator('td').first().evaluate(e=>e.style.textAlign),'center','alignment persists after save/reopen');
  if(mobile)await page.evaluate(()=>window.mementoKeyboardChanged(true));
  // Each insert icon works directly, without opening the overflow menu.
  const tablePress=async id=>mobile?page.locator('#'+id).tap():page.locator('#'+id).click();
  const originalCell=body.locator('td').filter({hasText:'Align me'});
  const position=()=>originalCell.evaluate(cell=>({row:cell.parentElement.rowIndex,col:cell.cellIndex,rows:cell.closest('table').rows.length,cols:cell.parentElement.cells.length}));
  await select('Align me');await tablePress('rowAddAbove');
  assert.deepEqual(await position(),{row:1,col:0,rows:2,cols:2});
  await select('Align me');await tablePress('rowAdd');
  assert.deepEqual(await position(),{row:1,col:0,rows:3,cols:2});
  await select('Align me');await tablePress('columnAddLeft');
  assert.deepEqual(await position(),{row:1,col:1,rows:3,cols:3});
  await select('Align me');await tablePress('columnAdd');
  assert.deepEqual(await position(),{row:1,col:1,rows:3,cols:4});
  await select('Align me');await tablePress('tableMore');
  assert.deepEqual(await page.locator('#menuItems button').allTextContents(),['Delete row','Delete column','Delete table']);
  await page.keyboard.press('Escape');
  await page.locator('#menu').waitFor({state:'hidden'});
  await setBody('<div>List item</div>');await select('List item');await press('bullets');
  await page.waitForSelector('#body ul li');await active('bullets',true);
  await press('numbered');await page.waitForSelector('#body ol li');await active('numbered',true);
  await setBody('<div>Indent me</div>');await select('Indent me');await press('indent');
  await page.waitForSelector('#body [data-indent="1"]');await press('outdent');
  assert.equal(await body.locator('[data-indent]').count(),0);
  await setBody('<div>Heading text</div>');await select('Heading text');await press('heading');
  await page.getByRole('button',{name:'Heading 2',exact:true}).click();
  await page.waitForSelector('#body h2');
  // Existing live Markdown shortcuts remain intact.
  const type=async text=>{await page.keyboard.insertText(text);};
  await setBody('');await type('- ');await page.waitForSelector('#body ul li');await type('One');await page.keyboard.press('Enter');await type('Two');
  assert.equal(await body.locator('ul li').count(),2);
  await page.keyboard.press('Enter');await page.keyboard.press('Enter');await type('Outside');
  assert.equal(await body.locator('ul li').count(),2);
  await setBody('');await type('1. ');await page.waitForSelector('#body ol li');
  await setBody('');await type('---');await page.keyboard.press('Enter');await page.waitForSelector('#body hr');
  await page.keyboard.press('Backspace');assert.equal((await body.innerText()).trim(),'---');
  // Preserve neighboring text and actual checklist state through rich and
  // explicit-break line boundaries; the first attempt must work.
  await setBody('<div><input type="checkbox" contenteditable="false" checked>Completed</div><div><s><span>---</span></s></div><div>After</div>');
  await select('---',3,3);await page.keyboard.press('Enter');
  assert.equal(await body.locator('hr').count(),1);assert.equal(await body.locator('input').isChecked(),true);
  assert.ok((await body.innerText()).includes('Completed'));assert.ok((await body.innerText()).includes('After'));
  await setBody('<div>Previous<br><b>-</b><br>Next</div>');await select('-',1,1);await type(' ');
  assert.equal(await body.locator('ul li').count(),1);assert.match(await body.innerText(),/Previous/);assert.match(await body.innerText(),/Next/);
  await setBody('<div>Previous</div><span>1.</span>');await select('1.',2,2);await type(' ');
  assert.equal(await body.locator('ol li').count(),1);assert.match(await body.innerText(),/Previous/);
  await setBody('<div>Previous<br><span>\u200b---</span></div>');await select('---',3,3);
  await body.evaluate(e=>{e.dispatchEvent(new InputEvent('beforeinput',{bubbles:true,cancelable:false,inputType:'insertParagraph'}));const p=document.createElement('div');p.append(document.createElement('br'));e.append(p);e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertParagraph'}));});
  assert.equal(await body.locator('hr').count(),1);assert.match(await body.innerText(),/Previous/);
  await setBody('<div><b>-</b></div>');await select('-',1,1);
  await body.evaluate(e=>{const sel=getSelection(),n=sel.anchorNode;n.data+='\u00a0';sel.collapse(n,n.length);e.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertCompositionText',isComposing:true,data:' '}));e.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:' '}));});
  assert.equal(await body.locator('ul li').count(),1);
  for(const literal of ['# ','## ','### ','> ','* ','**bold**','*italic*','~~strike~~','`inline`','[ ] ']){
   await setBody('');await type(literal);
   assert.equal(await body.locator('h1,h2,h3,blockquote,ul,ol,input,strong,b,em,i,s,code').count(),0,literal+' stays literal');
   assert.equal((await body.innerText()).replace(/\u00a0/g,' '),literal);
  }
  await setBody('<pre>code </pre>');await select('code ',5,5);await type('**literal**');
  assert.equal(await body.locator('strong').count(),0);
  await setBody('<pre>---</pre>');await select('---',3,3);await page.keyboard.press('Enter');assert.equal(await body.locator('hr').count(),0);
  await setBody('<div>Text -</div>');await select('Text -',6,6);await type(' ');assert.equal(await body.locator('ul').count(),0);
  await setBody('<div>- suffix</div>');await select('- suffix',1,1);await type(' ');assert.equal(await body.locator('ul').count(),0);
  await setBody('');await type('- ');await type('[ ] ');assert.equal(await body.locator('input').count(),0);
  // Preset picker inserts an editable semantic callout without custom types.
  await setBody('');await press('callout');
  assert.equal(await page.locator('#menuItems button').count(),10);
  await page.locator('#menuItems').getByRole('button',{name:'Warning',exact:true}).click();
  await page.waitForSelector('#body blockquote[data-callout=warning]');
  assert.equal(await body.locator('[data-callout-title]').innerText(),'Warning');
  await type('Preset body');assert.match(await body.locator('[data-callout-body]').innerText(),/Preset body/);
  const previousBody=await body.locator('[data-callout-body]').innerText();
  const warningColor=await body.locator('[data-callout-title]').evaluate(e=>getComputedStyle(e).color);
  await body.locator('[data-callout-title]').click({position:{x:9,y:10}});
  assert.equal(await page.locator('#menuItems button svg').count(),10);
  await page.locator('#menuItems').getByRole('button',{name:'Danger',exact:true}).click();
  await page.waitForSelector('#body [data-callout=danger]');
  assert.equal(await body.locator('[data-callout-title]').innerText(),'Danger');
  assert.equal(await body.locator('[data-callout-body]').innerText(),previousBody);
  assert.notEqual(await body.locator('[data-callout-title]').evaluate(e=>getComputedStyle(e).color),warningColor);
  const richHighlight=await page.evaluate(async()=>{const el=document.createElement('div');el.innerHTML='<p>==<b><i>Title</i></b>==</p><p>==<b>Function:</b> description==</p><pre>==code==</pre>';(await import('./markdown-format.js')).normalizeMarkdownDOM(el);return {markup:el.innerHTML,marks:[...el.querySelectorAll('mark')].map(n=>n.textContent)}});
  assert.deepEqual(richHighlight.marks,['Title','Function: description']);
  assert.match(richHighlight.markup,/<mark><b><i>Title<\/i><\/b><\/mark>/);
  await setBody('<div>https://example.com/path </div>');await type(' ');
  await page.waitForSelector('#body a[href="https://example.com/path"]');
  await body.locator('a').click();assert.equal(await page.locator('.link-quick-open').isVisible(),true);
  assert.deepEqual(await page.evaluate(()=>window.testOpenedLinks),[],'normal click never opens browser');
  assert.equal(await body.locator('a').evaluate(a=>a.contains(getSelection().anchorNode)),true,'cursor stays in link');
  if(mobile){
   await page.evaluate(()=>window.mementoKeyboardChanged(true));
   await page.setViewportSize({width:390,height:500});
   await page.locator('.link-quick-open').waitFor({state:'visible'});
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
   assert.equal(await page.locator('.link-quick-open').isVisible(),true,'popup survives IME and resize');
   await page.setViewportSize({width:390,height:780});
   await page.evaluate(()=>window.mementoKeyboardChanged(false));
  }
  await page.locator('.link-quick-open').getByRole('button',{name:'Open',exact:true}).click();
  await page.waitForFunction(()=>window.testOpenedLinks.length===1);
  assert.deepEqual(await page.evaluate(()=>window.testOpenedLinks),['https://example.com/path']);
  assert.equal(await page.locator('.link-quick-open').isVisible(),false);
  if(!mobile){
   await body.locator('a').click({modifiers:['Control']});
   await page.waitForFunction(()=>window.testOpenedLinks.length===2);
   assert.equal(await page.locator('.link-quick-open').isVisible(),false);
  }
  await body.locator('a').click();
  await page.locator('.link-quick-open').getByRole('button',{name:'Edit'}).click();await page.locator('#toolPrompt').waitFor({state:'visible'});
  assert.equal(await page.locator('#toolValue').inputValue(),'https://example.com/path');
  await page.locator('#toolLabel').fill('Example link');await page.locator('#toolPromptForm').getByRole('button',{name:'Save'}).click();
  assert.equal(await body.locator('a').count(),1);assert.equal(await body.locator('a').innerText(),'Example link');
  await page.locator('#title').click();assert.equal(await page.locator('.link-quick-open').isVisible(),false);
  // Live Markdown highlight and callout conversion; ordinary quote/code untouched.
  await setBody('');await type('==**Important**==');await page.waitForSelector('#body mark strong');
  assert.equal(await body.locator('mark').innerText(),'Important');
  await type(' next');assert.equal(await body.locator('mark').innerText(),'Important');
  await setBody('');await type('> [!CAUTION] Electrical safety');await page.keyboard.press('Enter');
  await page.waitForSelector('#body blockquote[data-callout=caution]');
  assert.equal(await body.locator('[data-callout-title]').innerText(),'Electrical safety');
  await type('Never press B');assert.match(await body.locator('[data-callout-body]').innerText(),/Never press B/);
  const md=await body.evaluate(async e=>(await import('./backup.js')).htmlToMarkdown(e.innerHTML));
  assert.match(md,/> \[!CAUTION\] Electrical safety/);assert.match(md,/> Never press B/);
  await setBody('');await body.evaluate(e=>{
   const clip=new DataTransfer();clip.setData('text/plain','> [!TIP]- Collapsible\n> ==Helpful==\n>\n> - Item');
   e.dispatchEvent(new ClipboardEvent('paste',{clipboardData:clip,bubbles:true,cancelable:true}));
  });
  await page.waitForSelector('#body details[data-callout=tip]');
  assert.equal(await body.locator('details').evaluate(e=>e.open),false);
  await body.locator('summary').click();assert.equal(await body.locator('details').evaluate(e=>e.open),true);
  assert.equal(await body.locator('mark').innerText(),'Helpful');
  await page.locator('#done').click();await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  if(mobile)await page.evaluate(()=>window.mementoKeyboardChanged(true));
  assert.equal(await body.locator('details').evaluate(e=>e.open),false,'default collapsed state survives save');
  // Rich text keyboard accelerators use the same editing and history path.
  await setBody('<div>Keyboard marks</div>');await select('Keyboard marks');
  for(const key of ['b','i','u'])await page.keyboard.press('Control+'+key);
  assert.deepEqual(await marks('Keyboard marks'),{bold:true,italic:true,underline:true,strike:false});
  await page.keyboard.press('Control+z');assert.equal((await marks('Keyboard marks')).underline,false);
  await page.keyboard.press('Control+y');assert.equal((await marks('Keyboard marks')).underline,true);
  await setBody('<div>Stable checkbox</div>');await select('Stable checkbox',0,0);await press('check');
  const checkbox=body.locator('input[type=checkbox]').first(),beforeCheck=await checkbox.boundingBox();
  await checkbox.click();assert.equal(await checkbox.isChecked(),true);
  const afterCheck=await checkbox.boundingBox();
  for(const key of ['x','y','width','height'])assert.ok(Math.abs(beforeCheck[key]-afterCheck[key])<.5,'checkbox layout does not shift: '+key);
  await checkbox.click();assert.equal(await checkbox.isChecked(),false);
  await setBody('<div>Task</div>');await select('Task',4,4);await press('check');
  await page.waitForSelector('#body input[type=checkbox]');
  await page.keyboard.insertText('First task');await page.keyboard.press('Enter');
  assert.ok(await body.locator('input[type=checkbox]').count()>=2,'Enter continues checklist');
  await page.locator('#done').click();
  await page.reload();
  await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  assert.ok((await body.innerText()).includes('First task'),'restart retains checklist note');
  assert.ok(await body.locator('input[type=checkbox]').count()>=2);
  // Open a real attached image, then zoom/pan without changing saved attachment dimensions.
  const photoData=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=300;c.height=220;const ctx=c.getContext('2d');ctx.fillStyle='#245';ctx.fillRect(0,0,300,220);ctx.fillStyle='#fb8';ctx.fillRect(45,35,130,100);return c.toDataURL('image/png').split(',')[1];});
  // Inline image: test the real file picker, click below the photo (not within
  // the narrow generated paragraph), type and save/reopen. Also cover older
  // wrapped images ending in whitespace and a top-level BR.
  await setBody('<div>Before image</div>');await select('Before image',12,12);
  if(mobile)await page.evaluate(()=>window.mementoKeyboardChanged(true));
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),press('image')]);
  assert.match(await chooser.element().getAttribute('accept'),/^image\//,'toolbar opens the inline image chooser');
  await chooser.setFiles({name:'inline.png',mimeType:'image/png',buffer:Buffer.from(photoData,'base64')});
  try{await body.locator('img').waitFor();}catch(error){throw Error('Inline image picker did not insert: '+JSON.stringify({errors,body:await body.innerText(),attachments:await page.locator('#attachments .photo-open').count()}),{cause:error});}
  const followsImage=async text=>body.evaluate((e,text)=>{const image=e.querySelector('img'),walker=document.createTreeWalker(e,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode())if(node.data.includes(text))return !!(image?.compareDocumentPosition(node)&Node.DOCUMENT_POSITION_FOLLOWING);return false;},text);
  await page.waitForFunction(()=>document.querySelector('#body img').naturalWidth===300);
  await page.keyboard.insertText('After insertion');
  assert.ok(await followsImage('After insertion'),'can type immediately after the inserted image');
  await page.locator('#done').click();
  await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  assert.ok(await followsImage('After insertion'),'text after photo survives reload');
  await setBody('<div><strong><img src="data:image/png;base64,'+photoData+'"></strong> </div><br>');
  await page.locator('#done').click();
  await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  await page.waitForFunction(()=>document.querySelector('#body img').naturalWidth===300);
  const imageBox=await body.locator('img').boundingBox(),contentBox=await page.locator('#noteContent').boundingBox(),scrollBox=await page.locator('#noteScroll').boundingBox();
  const point={x:contentBox.x+8,y:Math.min(scrollBox.y+scrollBox.height-4,imageBox.y+imageBox.height+35)};
  assert.ok(point.y>imageBox.y+imageBox.height,'space below inline image is visible');
  if(mobile)await page.touchscreen.tap(point.x,point.y);else await page.mouse.click(point.x,point.y);
  await page.keyboard.insertText('Below old image');
  assert.ok(await followsImage('Below old image'),'tap below legacy photo gives editable caret');
  assert.equal(await body.locator('img').count(),1,'legacy image is preserved');
  await page.locator('#done').click();
  await page.locator('#notes .note-open').filter({hasText:'Formatting regression'}).click();
  assert.ok(await followsImage('Below old image'),'legacy photo text saved');
  console.log('PASS '+platform+' inline image insertion, blank-area caret, older markup and save/reopen');
  await page.locator('#attachment').setInputFiles({name:'preview-zoom.png',mimeType:'image/png',buffer:Buffer.from(photoData,'base64')});
  await page.locator('.photo-open').click();
  await page.locator('#photoViewer').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#previewPhoto').naturalWidth===300);
  const stage=page.locator('#photoStage'),box=await stage.boundingBox(),cx=box.x+box.width/2,cy=box.y+box.height/2;
  if(mobile){
   const session=await context.newCDPSession(page),d=Math.min(40,box.width/5);
   await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:cx-d,y:cy,id:1},{x:cx+d,y:cy,id:2}]});
   await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:cx-d*1.8,y:cy,id:1},{x:cx+d*1.8,y:cy,id:2}]});
   await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await session.detach();
  }else{
   await page.mouse.move(cx,cy);await page.mouse.wheel(0,-360);
  }
  const photoScale=()=>page.locator('#previewPhoto').evaluate(e=>Number(e.style.getPropertyValue('--photo-zoom')));
  await page.waitForFunction(()=>Number(document.querySelector('#previewPhoto').style.getPropertyValue('--photo-zoom'))>1.2);
  assert.ok(await photoScale()>1.2);
  assert.ok(box.width>=await page.evaluate(()=>innerWidth)-2,'the pan viewport covers the app width');
  assert.ok(box.height>=await page.evaluate(()=>innerHeight)-2,'the pan viewport covers the app height');
  const fitted=await page.locator('#photoFrame').boundingBox();assert.ok(fitted.width<box.width,'fit frame is smaller than the panning viewport');
  assert.ok((await page.locator('#previewPhoto').boundingBox()).width>fitted.width,'zoom expands outside fit frame');
  if(!mobile){await page.mouse.wheel(0,-1000);await page.waitForFunction(()=>Number(document.querySelector('#previewPhoto').style.getPropertyValue('--photo-zoom'))===5);await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+25,cy+15);await page.mouse.up();assert.ok(await page.locator('#previewPhoto').evaluate(e=>parseFloat(e.style.getPropertyValue('--photo-x'))>0));}
  await page.keyboard.press('Escape');await page.locator('#photoViewer').waitFor({state:'hidden'});
  await page.locator('.photo-open').click();await page.locator('#photoViewer').waitFor({state:'visible'});
  assert.equal(await photoScale(),1,'reopening resets preview zoom');
  if(mobile){await stage.tap();await stage.tap();}else await stage.click();
  await page.waitForFunction(()=>Number(document.querySelector('#previewPhoto').style.getPropertyValue('--photo-zoom'))>1.2);
  if(mobile){await stage.tap();await stage.tap();}else await stage.click();
  await page.waitForFunction(()=>Number(document.querySelector('#previewPhoto').style.getPropertyValue('--photo-zoom'))===1);
  await page.keyboard.press('Escape');await page.locator('#photoViewer').waitFor({state:'hidden'});
  await page.locator('.photo-open').click();await page.locator('#photoViewer').waitFor({state:'visible'});
  // A blank-space tap still dismisses the full viewport at fit zoom.
  if(mobile)await stage.tap({position:{x:5,y:5}});else await stage.click({position:{x:5,y:5}});
  await page.locator('#photoViewer').waitFor({state:'hidden'});
  // Sample the actual animation one millisecond before the atomic handoff.
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.photo-open').click();await page.waitForFunction(()=>document.querySelector('#photoTint').style.opacity==='1');
  const end=await page.evaluate(()=>{
   window.mementoBack();
   const stage=document.querySelector('#photoFrame'),tint=document.querySelector('#photoTint'),source=document.querySelector('.photo-open img');
   const animations=[...stage.getAnimations(),...tint.getAnimations()];
   for(const a of animations){a.pause();a.currentTime=Number(a.effect.getTiming().duration)-1;}
   const r=stage.getBoundingClientRect(),o=source.getBoundingClientRect(),opacity=Number(getComputedStyle(tint).opacity);
   const result={maxError:Math.max(...['left','top','width','height'].map(k=>Math.abs(r[k]-o[k]))),opacity};
   for(const a of animations)a.finish();
   return result;
  });
  assert.ok(end.maxError<1.5,JSON.stringify(end));assert.ok(end.opacity<.01,JSON.stringify(end));
  await page.locator('#photoViewer').waitFor({state:'hidden'});
  assert.equal(await page.locator('.photo-open img').evaluate(e=>getComputedStyle(e).visibility),'visible');
  console.log('PASS '+platform+' photo preview zoom, pan/reset, exact end geometry and synchronized tint');
  await page.locator('#done').click();
  if(mobile)await page.locator('#foldersBack').click();
  await page.locator('#settingsBtn').click();
  await page.locator('#settingsMenu [data-page=about]').click();
  await page.locator('#whatsNewButton').click();
  await page.locator('#whatsNewDialog').waitFor({state:'visible'});
  const modalRect=await page.locator('#whatsNewDialog').boundingBox();
  if(modalRect.x>1){await page.mouse.click(modalRect.x/2,modalRect.y+Math.min(20,modalRect.height/2));}
  else await page.keyboard.press('Escape');
  await page.locator('#whatsNewDialog').waitFor({state:'hidden'});
  await page.locator('#settings .settings-back:visible').click();
  await page.locator('#settingsMenu [data-page=editing]').click();
  assert.equal(await page.locator('#toolbarPreview').isVisible(),true);
  assert.deepEqual(errors,[]);

  console.log('PASS '+platform+' real browser: clear toolbar states, combined marks, cursor changes, typing, rich paste, undo/redo, reopen, lists, indent, headings, checklists and restart');
 }catch(error){if(errors.length)console.error('Page errors:',errors);throw error;}finally{await context.close();}
}
(async()=>{let browser;try{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined,channel:process.env.CHROMIUM_CHANNEL||undefined,args:['--no-sandbox']});
 for(const platform of ['windows','android'])await exercise(browser,platform);
}finally{await browser?.close();server.close();}})().catch(e=>{console.error(e);process.exitCode=1;});

