// Build optimised GLBs for the parking game from the downloaded Kenney kits.
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, weld, quantize, transformMesh, getBounds } from '@gltf-transform/functions';
import fs from 'node:fs';
const M = '/tmp/claude-0/s/283768562545/scratchpad/models/';
const CAR = M + 'arslan/Models/GLB format/', CITY = M + 'arslan/Models/City/', FAN = M + 'arslan/Models/Fantasy/',
      ROADS = M + 'ls_GelizonUX_neighborhood/assets/kenney/roads/', CUSTOM = M + 'custom/';
const OUT = process.argv[2];
export const CONFIG = [
  // vehicles: native Kenney Car Kit units, +Z forward. paint = atlas cell [col,row] of the body colour.
  { role: 'suv',          src: CAR + 'suv.glb',              paint: [3, 1] },
  { role: 'suv_luxury',   src: CAR + 'suv-luxury.glb',       paint: [4, 1] },
  { role: 'hatch',        src: CAR + 'hatchback-sports.glb', paint: [3, 1] },
  { role: 'sedan',        src: CAR + 'sedan.glb',            paint: [6, 1] },
  { role: 'sports',       src: CAR + 'sedan-sports.glb',     paint: [6, 1] },
  { role: 'van',          src: CAR + 'van.glb',              paint: [7, 1] },
  { role: 'delivery_van', src: CAR + 'delivery.glb',         paint: [3, 1] },
  { role: 'pickup',       src: CAR + 'truck.glb',            paint: [3, 1] },
  { role: 'taxi',         src: CAR + 'taxi.glb',             paint: [4, 1] },
  { role: 'police',       src: CAR + 'police.glb' },
  { role: 'bin_lorry',    src: CAR + 'garbage-truck.glb',    paint: [3, 1] },
  { role: 'ambulance',    src: CAR + 'ambulance.glb' },
  { role: 'fire_engine',  src: CAR + 'firetruck.glb' },
  // props: scaled into car-kit units, origin at bottom centre (except lamps: origin at pole base)
  { role: 'cone',         src: CAR + 'cone.glb',            prop: true, scale: 1 },
  { role: 'wheelie_bin',  src: CUSTOM + 'wheelie_bin.glb',  prop: true, scale: 1, paint: [4, 2] },
  { role: 'bollard',      src: CUSTOM + 'bollard.glb',      prop: true, scale: 1 },
  { role: 'lamp',         src: FAN + 'lantern.glb',         prop: true, scale: 2.0 },
  { role: 'lamp_modern',  src: ROADS + 'light-curved.glb',  prop: true, scale: 4.8, keepOrigin: true },
  { role: 'tree',         src: CITY + 'tree-large.glb',     prop: true, scale: 5.0 },
  { role: 'hedge',        src: FAN + 'hedge-large.glb',     prop: true, scale: 1.8 },
  { role: 'fence',        src: CITY + 'fence.glb',          prop: true, scale: 4.0 },
  { role: 'planter',      src: CITY + 'planter.glb',        prop: true, scale: 3.0 },
  { role: 'dumpster',     src: ROADS + 'dumpster.glb',      prop: true, scale: 5.0 },
];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const cellOf = (u, v) => [Math.floor(u * 8), Math.floor(v * 4)];

async function build(cfg) {
  const doc = await io.read(cfg.src);
  const root = doc.getRoot();
  // 1. strip things three.js doesn't need: tangents, identity KHR_texture_transform
  for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_texture_transform') ext.dispose();
  for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) if (p.getAttribute('TANGENT')) p.setAttribute('TANGENT', null);
  // 2. props: bake scale + recentre into the mesh (single-node props)
  if (cfg.prop && cfg.scale !== undefined) {
    const scene = root.listScenes()[0];
    const nodes = root.listNodes().filter(n => n.getMesh());
    for (const n of nodes) { // bake node transforms (props are flat hierarchies)
      const mat = n.getWorldMatrix(); transformMesh(n.getMesh(), mat); n.setTranslation([0,0,0]).setRotation([0,0,0,1]).setScale([1,1,1]);
      if (n.getParentNode && n.getParentNode()) { n.getParentNode().removeChild(n); scene.addChild(n); }
    }
    for (const n of root.listNodes()) if (!n.getMesh() && n.listChildren().length === 0) n.dispose();
    const b = getBounds(scene); const s = cfg.scale;
    const tx = cfg.keepOrigin ? 0 : -(b.min[0] + b.max[0]) / 2, tz = cfg.keepOrigin ? 0 : -(b.min[2] + b.max[2]) / 2, ty = -b.min[1];
    const m = [s,0,0,0, 0,s,0,0, 0,0,s,0, tx*s, ty*s, tz*s, 1];
    for (const mesh of root.listMeshes()) transformMesh(mesh, m);
    if (nodes.length === 1) nodes[0].setName(cfg.role);
  }
  // 3. vehicles: split body triangles that use the paint swatch into their own 'paint' material
  if (cfg.paint && !cfg.prop) {
    const base = root.listMaterials()[0];
    const paint = base.clone().setName('paint');
    for (const node of root.listNodes()) {
      const mesh = node.getMesh(); if (!mesh || /wheel/.test(node.getName())) continue;
      for (const prim of [...mesh.listPrimitives()]) {
        const uv = prim.getAttribute('TEXCOORD_0'), idx = prim.getIndices().getArray();
        const keep = [], move = [];
        for (let t = 0; t < idx.length; t += 3) {
          let cu = 0, cv = 0; for (let k = 0; k < 3; k++) { const e = uv.getElement(idx[t + k], []); cu += e[0] / 3; cv += e[1] / 3; }
          const [c, r] = cellOf(cu, cv);
          (c === cfg.paint[0] && r === cfg.paint[1] ? move : keep).push(idx[t], idx[t + 1], idx[t + 2]);
        }
        if (!move.length) continue;
        const IA = idx.constructor;
        prim.getIndices().setArray(new IA(keep));
        const np = prim.clone().setMaterial(paint);
        np.setIndices(prim.getIndices().clone().setArray(new IA(move)));
        mesh.addPrimitive(np);
        if (!keep.length) mesh.removePrimitive(prim);
      }
    }
  }
  root.listScenes()[0].setName(cfg.role);
  // 4. optimise: dedupe, prune, weld, quantize normals + UVs only (positions stay float so node pivots stay untouched)
  await doc.transform(dedup({ propertyTypes: [PropertyType.ACCESSOR, PropertyType.MESH, PropertyType.TEXTURE] }), prune({ keepLeaves: true }), weld(), quantize({ pattern: /^(NORMAL|TEXCOORD_0)$/, quantizeNormal: 8, quantizeTexcoord: 12 }));
  doc.createExtension(KHRMeshQuantization).setRequired(true); // gltf-transform 4.x forgets to declare it when only NORMAL is quantized
  // texture: embed (no uri)
  for (const t of root.listTextures()) t.setURI('');
  const bytes = await io.writeBinary(doc);
  fs.writeFileSync(`${OUT}/${cfg.role}.glb`, bytes);
  return bytes.byteLength;
}
if (OUT) {
  let total = 0;
  for (const cfg of CONFIG) { const n = await build(cfg); total += n; console.log(cfg.role.padEnd(14), n); }
  console.log('total', total);
}
