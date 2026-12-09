#!/usr/bin/env node
// Zero-dependency GLB inspector: node inspect-glb.mjs file.glb [...] [--json]
// Prints scene bounds (from POSITION accessor min/max through the node TRS hierarchy), node names, materials, textures.
import fs from 'node:fs';
export function readGLB(file) {
  const b = fs.readFileSync(file);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(file + ': not a GLB');
  const len = b.readUInt32LE(12); return { json: JSON.parse(b.subarray(20, 20 + len).toString('utf8')), bytes: b.length };
}
const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
function trs(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], [tx, ty, tz] = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0,
          2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
          2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, tx, ty, tz, 1];
}
export function inspect(file) {
  const { json: g, bytes } = readGLB(file);
  const scene = g.scenes[g.scene ?? 0];
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const nodes = []; let tris = 0;
  const walk = (i, parentM, depth, parentName) => {
    const n = g.nodes[i]; const M = mul(parentM, trs(n));
    const rec = { name: n.name, parent: parentName, depth, translation: n.translation || [0, 0, 0] };
    if (n.mesh !== undefined) {
      const mesh = g.meshes[n.mesh]; rec.mesh = mesh.name; rec.materials = [];
      for (const p of mesh.primitives) {
        const a = g.accessors[p.attributes.POSITION];
        tris += (p.indices !== undefined ? g.accessors[p.indices].count : a.count) / 3;
        if (p.material !== undefined) rec.materials.push(g.materials[p.material].name);
        for (let c = 0; c < 8; c++) { const v = [c & 1 ? a.max[0] : a.min[0], c & 2 ? a.max[1] : a.min[1], c & 4 ? a.max[2] : a.min[2]];
          for (let k = 0; k < 3; k++) { const w = M[k] * v[0] + M[4 + k] * v[1] + M[8 + k] * v[2] + M[12 + k]; min[k] = Math.min(min[k], w); max[k] = Math.max(max[k], w); } }
      }
    }
    nodes.push(rec); (n.children || []).forEach(c => walk(c, M, depth + 1, n.name));
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  scene.nodes.forEach(i => walk(i, I, 0, null));
  const r3 = v => v.map(x => Math.round(x * 1000) / 1000 + 0);
  return {
    file, bytes, min: r3(min), max: r3(max), size: r3(max.map((v, k) => v - min[k])), triangles: tris, nodes,
    materials: (g.materials || []).map(m => ({ name: m.name, baseColorFactor: m.pbrMetallicRoughness?.baseColorFactor || [1, 1, 1, 1],
      texture: m.pbrMetallicRoughness?.baseColorTexture ? (g.images[g.textures[m.pbrMetallicRoughness.baseColorTexture.index].source].uri || 'embedded') : null })),
    images: (g.images || []).map(im => ({ uri: im.uri || null, embedded: im.bufferView !== undefined, mimeType: im.mimeType })),
    extensionsUsed: g.extensionsUsed || [], extensionsRequired: g.extensionsRequired || [],
  };
}
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const args = process.argv.slice(2), asJson = args.includes('--json');
  const res = args.filter(a => a !== '--json').map(inspect);
  if (asJson) console.log(JSON.stringify(res, null, 1));
  else for (const r of res) {
    console.log(`\n${r.file}  ${r.bytes} B  tris=${r.triangles}  size=${r.size.join(' x ')}  min=${r.min}  max=${r.max}  ext=${r.extensionsUsed}`);
    for (const n of r.nodes) console.log('  ' + '  '.repeat(n.depth) + `${n.name}  t=${n.translation}${n.mesh ? '  mats=' + n.materials : ''}`);
    console.log('  materials:', r.materials.map(m => `${m.name}(${m.texture})`).join(', '));
  }
}
