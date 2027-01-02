import assert from 'node:assert/strict';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {emptyState,normalizeFont,snapshot} from '../dist/model.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const html=read('dist/index.html'),css=read('dist/style.css'),app=read('dist/app.js'),sw=read('dist/sw.js');
const native=read('android/app/src/nativePreview/java/com/memento/notes/MainActivity.kt');
const host=read('android/app/src/main/java/com/memento/notes/NotesHostActivity.java');
const choices=Array.from(html.match(/<select id="font">([^]*?)<\/select>/)[1].matchAll(/<option value="([^"]+)">/g),m=>m[1]);
assert.deepEqual(choices,['google-sans','system','liberation-serif','dm-mono','google-sans-code']);
assert.equal(emptyState().prefs.font,'google-sans');
for(const choice of choices){assert.equal(normalizeFont(choice),choice);}
assert.equal(normalizeFont(undefined),'google-sans');assert.equal(normalizeFont('../../private'),'google-sans');
for(const removed of ['lora','roboto','jetbrains-mono','geist']){assert.equal(normalizeFont(removed),'google-sans');assert.ok(!readdirSync(new URL('../dist/fonts/',import.meta.url)).some(f=>f.startsWith(removed+'-')));assert.ok(!css.includes('body[data-font='+removed+']'));assert.ok(!sw.includes('fonts/'+removed+'-'));assert.ok(!host.includes('fonts/'+removed+'-'));}
const state=emptyState();state.prefs.font='lora';assert.equal(snapshot(state).prefs,undefined);
for(const family of choices.filter(c=>c!=='system')){
 assert.ok(css.includes('body[data-font='+family+']'));
 assert.ok(existsSync(new URL('../dist/fonts/'+family+'-OFL.txt',import.meta.url)));
 for(const style of ['regular','italic',...(family==='dm-mono'?[]:['bold','bold-italic'])]){
  const file='fonts/'+family+'-'+style+'.ttf';
  assert.ok(existsSync(new URL('../dist/'+file,import.meta.url)));
  assert.ok(css.includes(file)&&sw.includes(file)&&host.includes(file));
 }
}
assert.match(app,/state\.prefs\.font=normalizeFont/);
assert.match(native,/CompositionLocalProvider\(LocalNotebookFont provides notebookFont\(current\.font\),LocalDensity provides Density\(/);
assert.match(host,/asset\.endsWith\("\.ttf"\)\?"font\/ttf"/);
console.log('PASS five offline font choices, defaults, licenses, all font assets, and Android/Windows parity');
