// The native Tauri window API keeps the controls scoped to this window.
export function bindWindowChrome(appWindow, doc=document, report=console.error) {
 const minimize=doc.getElementById('desktopMinimize');
 const maximize=doc.getElementById('desktopMaximize');
 const close=doc.getElementById('desktopClose');
 if(!minimize||!maximize||!close)return;
 const glyph=maximize.querySelector('.maximize-glyph'),restore=maximize.querySelector('.restore-glyph');
 let readPending=false,readAgain=false;
 async function syncMaximized(){
  if(readPending){readAgain=true;return;}
  readPending=true;
  try{
   const active=await appWindow.isMaximized();
   maximize.setAttribute('aria-label',active?'Restore':'Maximize');
   maximize.title=active?'Restore':'Maximize';
   glyph.toggleAttribute('hidden',active);restore.toggleAttribute('hidden',!active);
  }catch(error){report(error);}
  finally{readPending=false;if(readAgain){readAgain=false;void syncMaximized();}}
 }
 minimize.addEventListener('click',()=>appWindow.minimize().catch(report));
 maximize.addEventListener('click',()=>appWindow.toggleMaximize().then(syncMaximized).catch(report));
 // Native close request triggers the existing Rust/JS save-before-close path.
 close.addEventListener('click',()=>appWindow.close().catch(report));
 let resizeTimer;
 appWindow.onResized(()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(syncMaximized,100);}).catch(report);
 void syncMaximized();
}
if(typeof window!=='undefined'&&window.__TAURI__?.window?.getCurrentWindow){
 bindWindowChrome(window.__TAURI__.window.getCurrentWindow(),document,error=>{
  window.dispatchEvent(new CustomEvent('notepad-desktop-error',{detail:String(error)}));
 });
}
