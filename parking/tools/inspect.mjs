// Inspect GLB files: bounds, node tree, meshes, materials, textures.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import fs from 'node:fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const json = process.argv.includes('--json');
const files = process.argv.slice(2).filter(a => a !== '--json');
const out = [];
for (const f of files) {
  const doc = await io.read(f);
  const root = doc.getRoot();
  const scene = root.getDefaultScene() || root.listScenes()[0];
  const b = getBounds(scene);
  const nodes = [];
  const walk = (n, d) => {
    const m = n.getMesh();
    nodes.push({ name: n.getName(), depth: d, t: n.getTranslation().map(v => +v.toFixed(3)), r: n.getRotation().map(v=>+v.toFixed(3)), s: n.getScale().map(v=>+v.toFixed(3)),
      mesh: m ? m.getName() : null, prims: m ? m.listPrimitives().length : 0,
      mats: m ? [...new Set(m.listPrimitives().map(p => p.getMaterial()?.getName()))] : [] });
    n.listChildren().forEach(c => walk(c, d + 1));
  };
  scene.listChildren().forEach(n => walk(n, 0));
  const mats = root.listMaterials().map(m => ({ name: m.getName(), color: m.getBaseColorFactor().map(v => +v.toFixed(3)), tex: m.getBaseColorTexture()?.getURI() || (m.getBaseColorTexture() ? '(embedded)' : null) }));
  const textures = root.listTextures().map(t => ({ uri: t.getURI(), mime: t.getMimeType(), bytes: t.getImage()?.byteLength }));
  let verts = 0, tris = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const c = p.getAttribute('POSITION').getCount(); verts += c; tris += (p.getIndices() ? p.getIndices().getCount() : c) / 3; }
  const rec = { file: f, bytes: fs.statSync(f).size, min: b.min.map(v=>+v.toFixed(3)), max: b.max.map(v=>+v.toFixed(3)),
    size: b.max.map((v, i) => +(v - b.min[i]).toFixed(3)), nodes, mats, textures, verts, tris, extensionsUsed: root.listExtensionsUsed().map(e => e.extensionName) };
  out.push(rec);
  if (!json) {
    console.log(`\n== ${f} (${rec.bytes} B) size=${rec.size} min=${rec.min} max=${rec.max} verts=${verts} tris=${tris} ext=${rec.extensionsUsed}`);
    nodes.forEach(n => console.log('  '.repeat(n.depth + 1) + `${n.name} t=${n.t} r=${n.r} s=${n.s} mesh=${n.mesh} mats=${n.mats}`));
    console.log('  materials:', JSON.stringify(mats)); console.log('  textures:', JSON.stringify(textures));
  }
}
if (json) console.log(JSON.stringify(out, null, 1));
