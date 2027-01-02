import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const read=p=>fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
const workflow=read('.github/workflows/build-signed-release.yml').replace(/\r\n/g,'\n');
const android=read('android/app/src/main/java/com/memento/notes/AppUpdater.java');
const windows=read('desktop/src-tauri/src/updater.rs');
const permanent='https://github.com/ykimran/Notepad/releases/latest/download/updates.json';
for(const source of [android,windows]){
 assert.ok(source.includes(permanent),'same static manifest on both platforms');
 assert.ok(!source.includes('api.github.com'),'no REST API requests or redirects');
 assert.ok(source.includes('64_000'),'bounded metadata');
 assert.ok(source.includes('sha256:'),'required SHA256 digest');
 assert.ok(source.includes('Notepad/releases/download/'),'exact official asset URL');
}
assert.match(android,/!update\.digest\.equalsIgnoreCase\("sha256:"\+hex\(sha\.digest\(\)\)\)/);
assert.match(android,/retry\(\(\)->\{downloadOnce\(update,partial\);return null;\},[^;]*\);[\s\S]*?verify\(part,update\)/);
assert.match(android,/MAX_ATTEMPTS=3/);assert.match(android,/number>=MAX_ATTEMPTS/);assert.match(windows,/MAX_ATTEMPTS:u32=3/);assert.match(windows,/attempt==MAX_ATTEMPTS/);
assert.match(android,/installedSigners\.equals\(candidateSigners\)/);
assert.match(android,/code<=installedCode/);
assert.match(windows,/number<=current/);
assert.match(windows,/!sha256_valid\(&asset.digest\)/);
assert.match(windows,/verify\(path,update\)/);
assert.match(workflow,/gh release create "\$TAG"[^\n]*SHA256SUMS\.txt updates\.json/);
const script=workflow.match(/# BEGIN UPDATE MANIFEST GENERATOR[^\n]*\n\s*python3 - <<'PY'\n([\s\S]*?)\n\s*PY\n\s*# END UPDATE MANIFEST GENERATOR/)[1].split('\n').map(line=>line.slice(10)).join('\n');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'notepad-manifest-'));
try {
 const tag='v0.21.1',version=tag.slice(1);
 const request={tag,version_code:26,notes:'Release notes\nUnicode ✓'};
 fs.mkdirSync(path.join(dir,'release-input'));fs.writeFileSync(path.join(dir,'release-input','request.json'),JSON.stringify(request));
 const artifacts=new Map([[`Notepad-${tag}.apk`,'APK fixture'],[`Notepad-${version}-windows-x64-setup.exe`,'SETUP fixture'],[`Notepad-${version}-windows-x64-portable.exe`,'PORTABLE fixture']]);
 for(const [name,data] of artifacts)fs.writeFileSync(path.join(dir,name),data);
 const run=()=>spawnSync(process.platform==='win32'?'python':'python3',['-c',script],{cwd:dir,encoding:'utf8'});
 const result=run();assert.equal(result.status,0,result.stderr||result.error?.message);
 const manifest=JSON.parse(fs.readFileSync(path.join(dir,'updates.json'),'utf8'));
 assert.equal(manifest.schema,1);assert.equal(manifest.tag_name,tag);assert.equal(manifest.version_code,26);assert.equal(manifest.release_notes,request.notes);
 assert.deepEqual(manifest.assets.map(a=>a.name),[...artifacts.keys()]);
 for(const asset of manifest.assets) {
  const data=artifacts.get(asset.name);assert.equal(asset.size,Buffer.byteLength(data));assert.equal(asset.digest,'sha256:'+createHash('sha256').update(data).digest('hex'));
  assert.equal(asset.browser_download_url,'https://github.com/ykimran/Notepad/releases/download/'+tag+'/'+asset.name);
 }
 fs.unlinkSync(path.join(dir,[...artifacts.keys()][1]));assert.notEqual(run().status,0,'missing package blocks manifest generation');
} finally{fs.rmSync(dir,{recursive:true,force:true});}
console.log('PASS shared static manifest endpoint, mandatory checksum/signature checks, automatic release manifest built from final assets');
