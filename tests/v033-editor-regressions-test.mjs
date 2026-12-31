import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Marked} from '../dist/marked.esm.js';
import {installMarkdownFormatting} from '../dist/markdown-format.js';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const m=installMarkdownFormatting(new Marked({gfm:true,breaks:true}));
for(const x of ['==**Bold**==','==*Italic*==','==***Both***==','**==Bold==**','==**Function:** Description==']){
 const html=m.parse(x);assert.match(html,/<mark>/);assert.doesNotMatch(html,/==/);
}
assert.match(m.parse('`==code==`'),/<code>==code==/);
const app=read('dist/app.js'),css=read('dist/style.css'),pin=read('android/app/src/main/java/com/memento/notes/AppPin.java'),lock=read('android/app/src/main/java/com/memento/notes/AppLock.java');
assert.match(app,/typedHighlightRange\(editor,node,sel.anchorOffset\)/);
assert.match(app,/function dismissEditorOverlays\(\)/);
assert.match(app,/menuEpoch\+\+/);
assert.match(app,/e.ctrlKey\)\{followEditorLink/);
assert.match(app,/calloutPresetItems\(\(type,label\)=>changeCalloutType/);
assert.match(css,/#body :is\(blockquote,details\)\[data-callout="danger"\]/);
assert.match(pin,/PBKDF2WithHmacSHA256/);assert.match(pin,/AndroidKeyStore/);assert.match(pin,/pinFailures/);assert.match(lock,/setText\("Use PIN"\)/);
console.log('PASS nested Markdown, protected overlays, callout presets, link click path and native PIN source guards');
