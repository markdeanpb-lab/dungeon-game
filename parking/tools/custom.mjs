// Generates two simple CC0 props (wheelie bin, bollard) in the Kenney Car Kit style,
// coloured by sampling flat swatches of the Kenney Car Kit colormap.png atlas (8x4 cells of 64x128 px).
import { Document, NodeIO, TextureInfo } from '@gltf-transform/core';
import fs from 'node:fs';
const [colormapPath, outDir] = process.argv.slice(2);
const png = fs.readFileSync(colormapPath);
const cellUV = ([c, r]) => [(c * 64 + 16) / 512, (r * 128 + 64) / 512];   // centre of the flat (left) strip of a cell

function builder() {
  const groups = {}; // material -> {pos,nrm,uv,idx}
  const g = (mat) => (groups[mat] ||= { pos: [], nrm: [], uv: [], idx: [] });
  function tri(mat, cell, a, b, c, na, nb, nc) {
    const G = g(mat); const uv = cellUV(cell);
    // enforce outward winding: geometric normal must agree with the supplied (average) normal
    const e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]);
    const gn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const avg = [0, 1, 2].map(i => na[i] + nb[i] + nc[i]);
    if (gn[0] * avg[0] + gn[1] * avg[1] + gn[2] * avg[2] < 0) { [b, c] = [c, b]; [nb, nc] = [nc, nb]; }
    const base = G.pos.length / 3;
    for (const [p, n] of [[a, na], [b, nb], [c, nc]]) { G.pos.push(...p); G.nrm.push(...n); G.uv.push(...uv); }
    G.idx.push(base, base + 1, base + 2);
  }
  function quad(mat, cell, a, b, c, d) { // flat-shaded quad a-b-c-d
    const e1 = b.map((v, i) => v - a[i]), e2 = d.map((v, i) => v - a[i]);
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n); n = n.map(v => v / l);
    return n;
  }
  // frustum-like box: bottom rect (w0,d0) at y0, top rect (w1,d1) at y1, centred at (cx,cz)
  function tbox(mat, cell, cx, cz, y0, y1, w0, d0, w1, d1, dz1 = 0) {
    const B = [[-w0/2, y0, -d0/2], [w0/2, y0, -d0/2], [w0/2, y0, d0/2], [-w0/2, y0, d0/2]].map(([x, y, z]) => [x + cx, y, z + cz]);
    const T = [[-w1/2, y1, -d1/2], [w1/2, y1, -d1/2], [w1/2, y1, d1/2], [-w1/2, y1, d1/2]].map(([x, y, z]) => [x + cx, y, z + cz + dz1]);
    const ctr = [cx, (y0 + y1) / 2, cz];
    const faces = [[B[0], B[1], B[2], B[3]], [T[0], T[1], T[2], T[3]]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; faces.push([B[i], B[j], T[j], T[i]]); }
    for (const f of faces) {
      const e1 = f[1].map((v, i) => v - f[0][i]), e2 = f[2].map((v, i) => v - f[0][i]);
      let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      let l = Math.hypot(...n); n = n.map(v => v / l);
      const fc = [0, 1, 2].map(k => (f[0][k] + f[1][k] + f[2][k] + f[3][k]) / 4);
      if ((fc[0] - ctr[0]) * n[0] + (fc[1] - ctr[1]) * n[1] + (fc[2] - ctr[2]) * n[2] < 0) n = n.map(v => -v);
      tri(mat, cell, f[0], f[1], f[2], n, n, n); tri(mat, cell, f[0], f[2], f[3], n, n, n);
    }
  }
  // cylinder along axis ('x' or 'y'), smooth sides, flat caps
  function cyl(mat, cell, center, axis, r0, r1, h, segs, capCell = cell) {
    const P = (ang, t, r) => { const a = Math.cos(ang) * r, b = Math.sin(ang) * r, s = (t - 0.5) * h;
      return axis === 'y' ? [center[0] + a, center[1] + s, center[2] + b] : [center[0] + s, center[1] + a, center[2] + b]; };
    const N = (ang) => { const a = Math.cos(ang), b = Math.sin(ang); return axis === 'y' ? [a, 0, b] : [0, a, b]; };
    const ax = axis === 'y' ? [0, 1, 0] : [1, 0, 0];
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * 2 * Math.PI, a1 = ((i + 1) / segs) * 2 * Math.PI;
      tri(mat, cell, P(a0, 0, r0), P(a1, 0, r0), P(a1, 1, r1), N(a0), N(a1), N(a1));
      tri(mat, cell, P(a0, 0, r0), P(a1, 1, r1), P(a0, 1, r1), N(a0), N(a1), N(a0));
      const top = axis === 'y' ? [center[0], center[1] + h / 2, center[2]] : [center[0] + h / 2, center[1], center[2]];
      const bot = axis === 'y' ? [center[0], center[1] - h / 2, center[2]] : [center[0] - h / 2, center[1], center[2]];
      const nax = ax.map(v => -v);
      if (r1 > 0) tri(mat, capCell, top, P(a0, 1, r1), P(a1, 1, r1), ax, ax, ax);
      tri(mat, capCell, bot, P(a1, 0, r0), P(a0, 0, r0), nax, nax, nax);
    }
  }
  return { groups, tbox, cyl };
}

function write(name, groups, matsDef) {
  const doc = new Document(); const buf = doc.createBuffer();
  const tex = doc.createTexture('colormap').setImage(new Uint8Array(png)).setMimeType('image/png');
  const mats = {};
  for (const m of Object.keys(groups)) {
    mats[m] = doc.createMaterial(m).setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(1);
    mats[m].getBaseColorTextureInfo().setMinFilter(TextureInfo.MinFilter.LINEAR_MIPMAP_LINEAR).setMagFilter(TextureInfo.MagFilter.LINEAR);
  }
  const mesh = doc.createMesh(name);
  for (const [m, G] of Object.entries(groups)) {
    const prim = doc.createPrimitive().setMaterial(mats[m])
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(G.pos)).setBuffer(buf))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(G.nrm)).setBuffer(buf))
      .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(G.uv)).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint16Array(G.idx)).setBuffer(buf));
    mesh.addPrimitive(prim);
  }
  const node = doc.createNode(name).setMesh(mesh);
  doc.createScene(name).addChild(node);
  return new NodeIO().writeBinary(doc).then(b => fs.writeFileSync(`${outDir}/${name}.glb`, b));
}

const CHARCOAL = [4, 2], BLACK = [2, 2], WHITE = [6, 2], GREY = [3, 2];
// --- Wheelie bin (UK 240 L style). +Z = front (opening side of lid), wheels + hinge at the back (-Z). Units match the Kenney Car Kit cars.
{
  const b = builder();
  b.tbox('paint', CHARCOAL, 0, 0.0, 0.07, 0.80, 0.44, 0.50, 0.52, 0.60);            // tapered body
  b.tbox('paint', CHARCOAL, 0, 0.0, 0.74, 0.80, 0.55, 0.63, 0.55, 0.63);            // top rim
  b.tbox('paint', CHARCOAL, 0, 0.015, 0.80, 0.86, 0.57, 0.66, 0.55, 0.64);          // lid
  b.tbox('paint', CHARCOAL, 0, 0.345, 0.82, 0.85, 0.20, 0.04, 0.20, 0.04);          // front lid grip
  b.tbox('paint', CHARCOAL, 0, -0.335, 0.72, 0.80, 0.50, 0.07, 0.50, 0.07);         // rear handle bar
  b.tbox('colormap', BLACK, 0, -0.27, 0.06, 0.12, 0.36, 0.06, 0.36, 0.06);          // axle housing
  b.cyl('colormap', BLACK, [0.215, 0.09, -0.27], 'x', 0.09, 0.09, 0.07, 12, GREY);  // wheels (grey hubs)
  b.cyl('colormap', BLACK, [-0.215, 0.09, -0.27], 'x', 0.09, 0.09, 0.07, 12, GREY);
  b.tbox('colormap', BLACK, 0, 0.18, 0.0, 0.07, 0.30, 0.10, 0.30, 0.10);            // front foot
  await write('wheelie_bin', b.groups);
}
// --- Bollard: black octagonal post with white reflective band. Round, no forward.
{
  const b = builder();
  b.cyl('colormap', CHARCOAL, [0, 0.025, 0], 'y', 0.12, 0.11, 0.05, 8);             // base collar
  b.cyl('colormap', CHARCOAL, [0, 0.33, 0], 'y', 0.09, 0.085, 0.56, 8);             // post
  b.cyl('colormap', WHITE, [0, 0.52, 0], 'y', 0.092, 0.092, 0.06, 8);               // reflective band
  b.cyl('colormap', CHARCOAL, [0, 0.645, 0], 'y', 0.085, 0.05, 0.07, 8);            // cap
  b.cyl('colormap', CHARCOAL, [0, 0.685, 0], 'y', 0.05, 0.0, 0.03, 8);              // cap point
  await write('bollard', b.groups);
}
console.log('ok');
