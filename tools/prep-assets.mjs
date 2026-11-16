// Copies the fighter models from assets-src (the downloaded CC0 Quaternius packs) into public/assets,
// shrinking textures to 1024 px JPEG so the shipped game stays small. Run: node tools/prep-assets.mjs
import fs from 'fs'; import path from 'path'; import { execFileSync } from 'child_process';
const SRC = 'assets-src', OUT = 'public/assets';
const B = `${SRC}/base/Universal Base Characters[Standard]`, O = `${SRC}/outfits/Modular Character Outfits - Fantasy[Standard]/Exports/glTF (Godot-Unreal)`;
const done = new Map();
function tex(srcFile, size = 1024) {                 // -> new file name (jpg), converted once
  if (!fs.existsSync(srcFile)) srcFile = srcFile.replace(/_png(?=\.png$)/, '');      // some glTFs name a file that ships without the _png suffix
  const name = path.basename(srcFile).replace(/_png(?=\.png$)/, '').replace(/\.png$/i, '.jpg');
  if (!done.has(name)) {
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', String(size), srcFile, '--out', `${OUT}/chars/${name}`], { stdio: 'ignore' });
    done.set(name, fs.statSync(`${OUT}/chars/${name}`).size);
  }
  return name;
}
function model(srcGltf, outName, texSize) {
  const dir = path.dirname(srcGltf), g = JSON.parse(fs.readFileSync(srcGltf, 'utf8'));
  for (const b of g.buffers) { const n = outName + '.bin'; fs.copyFileSync(path.join(dir, decodeURIComponent(b.uri)), `${OUT}/chars/${n}`); b.uri = n; }
  for (const im of g.images || []) { const f = path.join(dir, decodeURIComponent(im.uri)); im.uri = tex(f, /Eye/.test(f) ? 256 : texSize); delete im.mimeType; }
  fs.writeFileSync(`${OUT}/chars/${outName}.gltf`, JSON.stringify(g));
  return g;
}
fs.mkdirSync(`${OUT}/chars`, { recursive: true });
model(`${B}/Base Characters/Godot - UE/Superhero_Male_FullBody.gltf`, 'body_m', 1024);
model(`${B}/Base Characters/Godot - UE/Superhero_Female_FullBody.gltf`, 'body_f', 1024);
for (const [f, n] of [['Male_Ranger', 'ranger_m'], ['Female_Ranger', 'ranger_f'], ['Male_Peasant', 'peasant_m'], ['Female_Peasant', 'peasant_f']]) model(`${O}/Outfits/${f}.gltf`, n, 1024);
const H = `${B}/Hairstyles/Rigged to Head Bone/glTF (Godot -Unreal)`;
for (const f of fs.readdirSync(H).filter((x) => x.endsWith('.gltf'))) model(`${H}/${f}`, f.replace('.gltf', '').toLowerCase(), 512);
fs.copyFileSync(`${SRC}/ual1/Universal Animation Library[Standard]/Unreal-Godot/UAL1_Standard.glb`, `${OUT}/anim1.glb`);
fs.copyFileSync(`${SRC}/ual2/Universal Animation Library 2[Standard]/Unreal-Godot/UAL2_Standard.glb`, `${OUT}/anim2.glb`);
fs.writeFileSync(`${OUT}/CREDITS.txt`, 'Fighter models, hair, outfits and animations: Quaternius (quaternius.com), CC0 1.0 Universal.\nUniversal Base Characters, Modular Character Outfits - Fantasy, Universal Animation Library 1 and 2 (Standard editions).\nTextures were resized for this project.\n');
let total = 0; for (const f of fs.readdirSync(`${OUT}/chars`)) total += fs.statSync(`${OUT}/chars/${f}`).size;
console.log('chars', (total / 1e6).toFixed(1), 'MB;', fs.readdirSync(`${OUT}/chars`).length, 'files; textures:', [...done].map(([k, v]) => k + ' ' + (v / 1e3 | 0) + 'k').join(', '));
