// Trees (seasonal, wind-swayed, LOD'd), hedges.
import * as THREE from 'three';
import { U, patch, GLSL_NOISE } from './env.js';
import { rng, hash01, decodePts, resample, pointInPoly, obb, Grid } from './util.js';
import { mergeGeos } from './roads.js';

// species: name, evergreen, height range, crown shape (rx, ry ratio), bark colour, leaf colour
export const SPECIES = [
  { name: 'English oak', ever: 0, h: [13, 20], spread: 1.0, form: 'broad', bark: '#4a4238', leaf: '#3f5a26', autumn: '#6e4e22', depth: 4 },
  { name: 'Common lime', ever: 0, h: [16, 24], spread: 0.65, form: 'tall', bark: '#4b453d', leaf: '#4d6a2a', autumn: '#9a7426', depth: 4 },
  { name: 'Silver birch', ever: 0, h: [11, 17], spread: 0.45, form: 'slender', bark: '#b9b4aa', leaf: '#5a7530', autumn: '#b08a2e', depth: 3 },
  { name: 'Yew', ever: 1, h: [7, 13], spread: 0.8, form: 'cone', bark: '#5a3e2e', leaf: '#1f2e18', autumn: '#1f2e18', depth: 2 },
  { name: 'Weeping willow', ever: 0, h: [10, 14], spread: 1.1, form: 'weep', bark: '#5a5244', leaf: '#6f8a35', autumn: '#8f8a3a', depth: 3 },
  { name: 'Garden cherry', ever: 0, h: [5, 8], spread: 0.9, form: 'broad', bark: '#4f3a33', leaf: '#4e6a2c', autumn: '#a5442a', depth: 3 },
  { name: 'Leyland cypress', ever: 1, h: [8, 14], spread: 0.3, form: 'column', bark: '#4a3a30', leaf: '#243420', autumn: '#243420', depth: 1 },
  { name: 'London plane', ever: 0, h: [18, 26], spread: 0.8, form: 'broad', bark: '#8a8270', leaf: '#4f6b2c', autumn: '#7e5e2c', depth: 4 },
  { name: 'Horse chestnut', ever: 0, h: [14, 22], spread: 0.9, form: 'dome', bark: '#4b4038', leaf: '#3e5a25', autumn: '#7a4220', depth: 4 },
];

function cyl(r0, r1, a, b, sides = 5) {
  const g = new THREE.CylinderGeometry(r1, r0, 1, sides, 1, true);
  const d = new THREE.Vector3().subVectors(b, a); const L = d.length();
  g.scale(1, L, 1); g.translate(0, L / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q); g.translate(a.x, a.y, a.z);
  return g.toNonIndexed ? g : g;
}

function makeTemplate(sp, seed) {
  const R = rng(seed);
  const wood = [], blobs = [];
  const H = 1; // unit height, scaled per instance
  const trunkH = sp.form === 'column' ? 0.08 : sp.form === 'cone' ? 0.15 : sp.form === 'slender' ? 0.35 : 0.32;
  const up = new THREE.Vector3(0, 1, 0);
  const branch = (p, dir, len, r, depth) => {
    const end = p.clone().addScaledVector(dir, len);
    wood.push(cyl(r, r * 0.6, p, end, depth < 2 ? 7 : 4));
    if (depth >= sp.depth) { blobs.push([end, len * (sp.form === 'weep' ? 1.1 : 0.9)]); return; }
    const n = depth === 0 ? (sp.form === 'slender' ? 4 : 3 + R.int(0, 2)) : 2 + R.int(0, 1);
    for (let i = 0; i < n; i++) {
      const t = depth === 0 ? 0.55 + R() * 0.45 : 0.6 + R() * 0.4;
      const s = p.clone().addScaledVector(dir, len * t);
      const ax = new THREE.Vector3(R() - 0.5, 0, R() - 0.5).normalize();
      let ang = sp.form === 'broad' || sp.form === 'dome' ? 0.6 + R() * 0.5 : sp.form === 'tall' ? 0.35 + R() * 0.35 : 0.3 + R() * 0.3;
      if (sp.form === 'weep' && depth >= 1) ang = 1.6 + R() * 0.5;
      const nd = dir.clone().applyAxisAngle(ax, ang).normalize();
      if (sp.form !== 'weep') nd.y = Math.max(nd.y, depth > 1 ? -0.1 : 0.15);
      nd.normalize();
      branch(s, nd, len * (0.62 + R() * 0.15), r * 0.55, depth + 1);
    }
  };
  if (sp.form === 'column' || sp.form === 'cone') {
    wood.push(cyl(0.025, 0.006, new THREE.Vector3(), new THREE.Vector3(0, 0.95, 0), 5));
    const n = sp.form === 'column' ? 9 : 7;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const y = 0.12 + t * 0.78;
      const rr = (sp.form === 'column' ? 0.16 : 0.32) * (1 - t * 0.8) + 0.04;
      blobs.push([new THREE.Vector3((R() - 0.5) * 0.04, y, (R() - 0.5) * 0.04), rr]);
    }
  } else {
    branch(new THREE.Vector3(0, 0, 0), up.clone(), trunkH + 0.1, 0.022, 0);
    // extra crown filling
    const cr = blobs.length;
    for (let i = 0; i < cr / 2; i++) { const b = blobs[R.int(0, cr - 1)]; blobs.push([b[0].clone().lerp(new THREE.Vector3(0, b[0].y * 0.9, 0), 0.35), b[1] * 0.9]); }
  }
  // normalise to unit height
  let maxY = 0; for (const b of blobs) maxY = Math.max(maxY, b[0].y + b[1] * 0.5);
  const sc = 1 / maxY;
  const woodG = mergeGeos(wood.map((g) => { g.scale(sc, sc, sc); return g; }));
  const leafGs = blobs.map(([c, r]) => {
    const g = new THREE.IcosahedronGeometry(r * sc * 0.75, sp.form === 'column' || sp.form === 'cone' ? 1 : 0);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) { const k = 0.8 + R() * 0.35; pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k * 0.85, pos.getZ(i) * k); }
    g.translate(c.x * sc, c.y * sc, c.z * sc);
    const br = R(); const bn = g.attributes.position.count; g.setAttribute("color", new THREE.Float32BufferAttribute(new Array(bn * 3).fill(br), 3));
    return g;
  });
  const leafG = mergeGeos(leafGs.map((g) => { g.computeVertexNormals(); return g; }));
  { const c = leafG.getAttribute('color'); const b = new Float32Array(c.count); for (let i = 0; i < c.count; i++) b[i] = c.getX(i); leafG.deleteAttribute('color'); leafG.setAttribute('aBlob', new THREE.Float32BufferAttribute(b, 1)); }
  // crown normals point away from crown centre for soft volumetric shading
  const pos = leafG.attributes.position, nor = leafG.attributes.normal;
  let cy = 0; for (let i = 0; i < pos.count; i++) cy += pos.getY(i); cy /= pos.count;
  for (let i = 0; i < pos.count; i++) { const v = new THREE.Vector3(pos.getX(i), (pos.getY(i) - cy) * 0.8, pos.getZ(i)).normalize(); const n = new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)); n.lerp(v, 0.6).normalize(); nor.setXYZ(i, n.x, n.y, n.z); }
  return { wood: woodG, leaf: leafG };
}

function farTemplate(sp) {
  const ry = sp.form === 'column' ? 0.42 : sp.form === 'cone' ? 0.45 : 0.36;
  const rx = sp.form === 'column' ? 0.12 : sp.form === 'cone' ? 0.25 : sp.form === 'slender' ? 0.2 : sp.form === 'tall' ? 0.25 : 0.36;
  const g = new THREE.IcosahedronGeometry(1, 0);
  g.scale(rx, ry, rx); g.translate(0, 1 - ry, 0);
  g.setAttribute('aBlob', new THREE.Float32BufferAttribute(new Array(g.attributes.position.count).fill(0.5), 1));
  const t = new THREE.CylinderGeometry(0.012, 0.025, 0.5, 4, 1, true); t.translate(0, 0.25, 0);
  return { leaf: g, wood: t };
}

function canopyMaterial(far) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, side: THREE.DoubleSide });
  const common = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 aTree; attribute float aBlob; varying float vBlob; varying vec4 vTree; varying vec3 vLP; varying vec3 vWPt; uniform float uTime; uniform vec2 uWind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vTree = aTree; vLP = position; vBlob = aBlob;
      float sway = (0.02 + length(uWind) * 0.006) * position.y;
      transformed.x += sin(uTime * 1.3 + aTree.x * 30.0 + position.y * 2.0) * sway;
      transformed.z += cos(uTime * 1.1 + aTree.x * 17.0) * sway * 0.7;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
      vWPt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vTree; varying float vBlob; varying vec3 vLP; varying vec3 vWPt; uniform float uLeaf; uniform float uAutumn; uniform float uSnow; uniform float uFrost;
      uniform vec3 uLeafC[9]; uniform vec3 uAutC[9]; uniform vec3 uBarkC[9];
      ${GLSL_NOISE}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float ever = mod(floor(vTree.z + 0.5), 2.0);
      int sp = int(floor((vTree.z + 0.5) / 2.0));
      float leaf = ever > 0.5 ? 1.0 : clamp(uLeaf + (vTree.y - 0.5) * 0.35, 0.0, 1.0);
      float n = vnoise(vWPt.xz * 2.7 + vWPt.y * 1.9) * 0.45 + vnoise(vWPt.xz * 7.0 - vWPt.y * 5.0) * 0.3 + vnoise(vWPt.xz * 9.0 + vWPt.y * 8.0) * 0.25;
      float leafOn = ever > 0.5 ? 1.0 : step(fract(vBlob * 7.13 + vTree.x * 3.7${far ? ' + floor(vWPt.y * 0.7) * 0.37' : ''}), leaf);
      float isLeaf = 0.0;
      if (leafOn > 0.5) { if (n > (ever > 0.5 ? 0.6 : ${far ? '0.6' : '0.5'})) discard; isLeaf = 1.0; }
      else { ${far ? "if (n > 0.5) discard;" : 'discard;'} }`);
  };
  patch(m, (sh) => {
    common(sh);
    sh.uniforms.uLeafC = { value: SPECIES.map((s) => new THREE.Color(s.leaf)) };
    sh.uniforms.uAutC = { value: SPECIES.map((s) => new THREE.Color(s.autumn)) };
    sh.uniforms.uBarkC = { value: SPECIES.map((s) => new THREE.Color(s.bark).multiplyScalar(0.8)) };
    sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      vec3 lc = uLeafC[sp];
      float aut = ever > 0.5 ? 0.0 : clamp(uAutumn + (vTree.x - 0.5) * 0.5, 0.0, 1.0);
      lc = mix(lc, uAutC[sp] * (0.8 + 0.4 * vTree.x), aut);
      lc *= 0.7 + 0.5 * vnoise(vWPt.xz * 5.0 + vWPt.y * 3.0) * (0.75 + 0.25 * vnoise(vWPt.xz * 11.0 + vWPt.y * 9.0));
      vec3 tc = mix(vec3(0.15, 0.125, 0.12), uBarkC[sp], 0.18) * (0.8 + 0.35 * n);
      vec3 cc = isLeaf > 0.5 ? lc : tc;
      // inner crown darkening
      cc *= 0.55 + 0.55 * clamp(vLP.y * 1.2, 0.0, 1.0);
      cc = mix(cc, vec3(0.9, 0.92, 0.95), uSnow * 0.7 * smoothstep(0.3, 0.9, vLP.y));
      cc = mix(cc, vec3(0.7, 0.74, 0.78), uFrost * 0.3);
      diffuseColor.rgb = cc;`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>`);
  });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  patch(depth, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTree; attribute float aBlob; varying float vBlob; varying vec4 vTree; varying vec3 vLP; varying vec3 vWPt; uniform float uTime; uniform vec2 uWind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTree = aTree; vLP = position; vBlob = aBlob;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPt = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vTree; varying float vBlob; varying vec3 vLP; varying vec3 vWPt; uniform float uLeaf; ${GLSL_NOISE}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      float ever = mod(floor(vTree.z + 0.5), 2.0);
      float leaf = ever > 0.5 ? 1.0 : clamp(uLeaf + (vTree.y - 0.5) * 0.35, 0.0, 1.0);
      float n = vnoise(vWPt.xz * 2.7 + vWPt.y * 1.9) * 0.45 + vnoise(vWPt.xz * 7.0 - vWPt.y * 5.0) * 0.3 + vnoise(vWPt.xz * 9.0 + vWPt.y * 8.0) * 0.25;
      float leafOn = ever > 0.5 ? 1.0 : step(fract(vBlob * 7.13 + vTree.x * 3.7${far ? ' + floor(vWPt.y * 0.7) * 0.37' : ''}), leaf);
      if (leafOn > 0.5) { if (n > ${far ? '0.6' : '0.5'}) discard; } else { ${far ? 'if (n > 0.38) discard;' : 'discard;'} }`);
  });
  return { m, depth };
}

function barkMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
  patch(m, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aTree; varying vec4 vTree; uniform float uTime; uniform vec2 uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vTree = aTree;
      float sway = (0.02 + length(uWind) * 0.006) * max(position.y - 0.3, 0.0);
      transformed.x += sin(uTime * 1.3 + aTree.x * 30.0 + position.y * 2.0) * sway;
      transformed.z += cos(uTime * 1.1 + aTree.x * 17.0) * sway * 0.7;`);
    sh.uniforms.uBarkC = { value: SPECIES.map((s) => new THREE.Color(s.bark)) };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vTree; uniform vec3 uBarkC[9]; uniform float uWet;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      int sp = int(floor((vTree.z + 0.5) / 2.0));
      diffuseColor.rgb = uBarkC[sp] * (0.8 + 0.3 * vTree.x) * (1.0 - uWet * 0.35);`);
  });
  return m;
}

export class Vegetation {
  constructor(world, landcover, net, buildings, water) {
    this.world = world; this.lc = landcover; this.net = net; this.B = buildings; this.water = water;
    this.trees = []; // {x,z,y,sp,h,seed}
  }

  place() {
    const w = this.world, R = rng(777);
    const mctx = this.lc.mask.getContext('2d');
    const mw = this.lc.mask.width, mh = this.lc.mask.height;
    const md = mctx.getImageData(0, 0, mw, mh).data;
    const sx = mw / (w.maxX - w.minX), sz = mh / (w.maxZ - w.minZ);
    const free = (x, z) => {
      const px = Math.floor((x - w.minX) * sx), pz = Math.floor((z - w.minZ) * sz);
      if (px < 0 || pz < 0 || px >= mw || pz >= mh) return false;
      const i = (pz * mw + px) * 4; return md[i + 1] < 100 && md[i + 2] < 100;
    };
    const near = new Grid(6);
    const thin = this.thin || 0;
    const add = (x, z, sp, minGap = 3.5) => {
      if (!w.inBounds(x, z, 5)) return;
      if (thin && R() < thin) return;
      for (const t of near.query(x, z, minGap)) if ((t.x - x) ** 2 + (t.z - z) ** 2 < minGap * minGap) return;
      const S = SPECIES[sp]; const k = R();
      const t = { x, z, y: w.heightAt(x, z) - 0.2, sp, h: S.h[0] + (S.h[1] - S.h[0]) * k, seed: R() };
      this.trees.push(t); near.add(x, z, t);
    };
    const pick = (weights) => { let s = 0; for (const v of weights) s += v; let r = R() * s; for (let i = 0; i < weights.length; i++) { r -= weights[i]; if (r <= 0) return i; } return 0; };
    // OSM-mapped individual trees
    for (const t of w.D.trees) add(t[0] / 10, t[1] / 10, t[2] ? 3 : pick([4, 3, 2, 0, 0, 1, 0, 2, 2]), 2);
    for (const row of w.D.treeRows) { const pts = resample(decodePts(row), 8); for (const p of pts) add(p[0], p[1], pick([3, 4, 1, 0, 0, 0, 0, 2, 1]), 4); }
    // waterside willows
    for (const r of this.water.rivers) {
      const pts = resample(r.pts, 22);
      for (let i = 1; i < pts.length; i++) {
        if (R() > 0.45) continue;
        const dx = pts[i][0] - pts[i - 1][0], dz = pts[i][1] - pts[i - 1][1], L = Math.hypot(dx, dz) || 1;
        const s = R() < 0.5 ? 1 : -1; const off = r.w / 2 + 3 + R() * 4;
        const x = pts[i][0] + dz / L * off * s, z = pts[i][1] - dx / L * off * s;
        if (free(x, z)) add(x, z, R() < 0.5 ? 4 : pick([3, 2, 2, 0, 0, 0, 0, 0, 1]), 6);
      }
    }
    for (const l of this.water.lakes) {
      const pts = resample(l.pts.concat([l.pts[0]]), 18);
      const c = l.pts.reduce((a, p) => [a[0] + p[0] / l.pts.length, a[1] + p[1] / l.pts.length], [0, 0]);
      for (const p of pts) { if (R() > 0.4) continue; const dx = p[0] - c[0], dz = p[1] - c[1], L = Math.hypot(dx, dz) || 1; const x = p[0] + dx / L * (4 + R() * 5), z = p[1] + dz / L * (4 + R() * 5); if (free(x, z)) add(x, z, R() < 0.6 ? 4 : 0, 7); }
    }
    // area scatter
    for (const a of this.lc.areas) {
      let spacing, prob, weights, gap = 3.5;
      switch (a.k) {
        case 'wood': spacing = 7; prob = 0.9; weights = [5, 2, 2, 1, 0, 0, 0, 1, 2]; gap = 4; break;
        case 'scrub': spacing = 9; prob = 0.6; weights = [1, 0, 3, 1, 0, 2, 0, 0, 0]; break;
        case 'park': spacing = 26; prob = 0.5; weights = [4, 3, 1, 1, 0, 0, 0, 3, 3]; gap = 9; break;
        case 'grass': case 'religious': spacing = 24; prob = 0.4; weights = [3, 3, 1, 2, 0, 1, 0, 1, 1]; gap = 8; break;
        case 'cemetery': spacing = 15; prob = 0.6; weights = [1, 1, 0, 6, 0, 0, 1, 0, 0]; break;
        case 'residential': spacing = 13; prob = 0.42; weights = [2, 1.5, 2, 0.5, 0, 3.5, 2, 0.4, 0.5]; gap = 4; break;
        case 'school': spacing = 30; prob = 0.4; weights = [3, 2, 2, 1, 0, 1, 0, 1, 1]; gap = 8; break;
        case 'meadow': case 'wetland': spacing = 40; prob = 0.25; weights = [4, 0, 1, 0, 2, 0, 0, 0, 1]; gap = 10; break;
        case 'golf': spacing = 30; prob = 0.4; weights = [3, 1, 3, 2, 0, 0, 0, 0, 1]; break;
        case 'farmland': spacing = 60; prob = 0.12; weights = [6, 0, 0, 0, 0, 0, 0, 0, 1]; gap = 12; break;
        case 'allotments': spacing = 30; prob = 0.15; weights = [0, 0, 1, 0, 0, 4, 1, 0, 0]; break;
        default: continue;
      }
      const ob = obb(a.pts);
      const nu = Math.ceil(ob.hl * 2 / spacing), nv = Math.ceil(ob.hw * 2 / spacing);
      if (nu * nv > 40000) continue;
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        if (R() > prob) continue;
        const u = -ob.hl + (i + R()) * spacing, v = -ob.hw + (j + R()) * spacing;
        const x = ob.cx + u * ob.ux - v * ob.uz, z = ob.cz + u * ob.uz + v * ob.ux;
        if (!pointInPoly(x, z, a.pts)) continue;
        let inHole = false; for (const h of a.holes) if (pointInPoly(x, z, h)) { inHole = true; break; }
        if (inHole || !free(x, z)) continue;
        add(x, z, pick(weights), gap);
      }
    }
    // open countryside edge: field-boundary oaks along hedges
    for (const b of this.world.D.barriers) {
      if (b[0] !== 1) continue;
      const pts = resample(decodePts(b[2]), 16);
      for (const p of pts) if (R() < 0.2 && free(p[0], p[1])) add(p[0], p[1], pick([6, 1, 1, 0, 0, 1, 0, 0, 1]), 6);
    }
    return this.trees.length;
  }

  build(scene) {
    const tmplN = 2;
    this.near = []; this.far = [];
    const leafMat = canopyMaterial(false), farMat = canopyMaterial(true), bark = barkMaterial();
    this.groups = [];
    // per species: N templates near; one far template
    const bySp = SPECIES.map(() => []);
    for (const t of this.trees) bySp[t.sp].push(t);
    this.dummy = new THREE.Object3D();
    for (let s = 0; s < SPECIES.length; s++) {
      const list = bySp[s]; if (!list.length) continue;
      const templ = [];
      for (let k = 0; k < tmplN; k++) templ.push(makeTemplate(SPECIES[s], s * 100 + k + 1));
      const ft = farTemplate(SPECIES[s]);
      const grp = { sp: s, list, near: [], far: null };
      for (let k = 0; k < tmplN; k++) {
        const cap = Math.min(list.length, this.nearCap || 1800);
        const wood = new THREE.InstancedMesh(templ[k].wood, bark, cap);
        const leaf = new THREE.InstancedMesh(templ[k].leaf, leafMat.m, cap);
        leaf.customDepthMaterial = leafMat.depth;
        for (const m of [wood, leaf]) { m.castShadow = true; m.receiveShadow = true; m.count = 0; m.frustumCulled = false; scene.add(m); m.name = 'trees'; }
        const attr = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
        wood.geometry.setAttribute('aTree', attr); leaf.geometry.setAttribute('aTree', attr);
        grp.near.push({ wood, leaf, attr, cap });
      }
      const fl = new THREE.InstancedMesh(ft.leaf, farMat.m, list.length);
      fl.customDepthMaterial = farMat.depth;
      const fw = new THREE.InstancedMesh(ft.wood, bark, list.length);
      const fattr = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4);
      fl.geometry.setAttribute('aTree', fattr); fw.geometry.setAttribute('aTree', fattr);
      for (const m of [fl, fw]) { m.castShadow = true; m.receiveShadow = false; m.frustumCulled = false; m.count = 0; scene.add(m); m.name = 'trees'; }
      grp.far = { leaf: fl, wood: fw, attr: fattr };
      this.groups.push(grp);
    }
    this.lastCam = new THREE.Vector3(1e9, 0, 0);
    this.hedges(scene, this.frontage || []);
  }

  setInst(mesh, i, t) {
    const d = this.dummy;
    d.position.set(t.x, t.y, t.z);
    d.rotation.set(0, t.seed * 6.283, 0);
    const spread = SPECIES[t.sp].spread;
    d.scale.set(t.h * (0.85 + t.seed * 0.3) * (spread > 0.5 ? 1 : 1), t.h, t.h * (0.85 + (1 - t.seed) * 0.3));
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  }

  update(cam, force) {
    if (!force && cam.position.distanceToSquared(this.lastCam) < 30 * 30) return;
    this.lastCam.copy(cam.position);
    const cx = cam.position.x, cz = cam.position.z;
    const R2 = Math.max(220, Math.min(420, (cam.position.y - this.world.heightAt(cam.position.x, cam.position.z)) * 1.4)) ** 2;
    for (const g of this.groups) {
      const nearCounts = g.near.map(() => 0); let fc = 0;
      for (const t of g.list) {
        const d2 = (t.x - cx) ** 2 + (t.z - cz) ** 2;
        const ever = SPECIES[t.sp].ever;
        const tz = t.sp * 2 + ever;
        if (d2 < R2) {
          const k = t.seed < 0.5 ? 0 : 1; const slot = g.near[k];
          if (nearCounts[k] < slot.cap) {
            const i = nearCounts[k]++;
            this.setInst(slot.wood, i, t); slot.leaf.setMatrixAt(i, this.dummy.matrix);
            slot.attr.setXYZW(i, t.seed, (t.seed * 7.3) % 1, tz, 0);
            continue;
          }
        }
        this.setInst(g.far.leaf, fc, t); g.far.wood.setMatrixAt(fc, this.dummy.matrix);
        g.far.attr.setXYZW(fc, t.seed, (t.seed * 7.3) % 1, tz, 0);
        fc++;
      }
      g.near.forEach((s, k) => { s.wood.count = s.leaf.count = nearCounts[k]; s.wood.instanceMatrix.needsUpdate = s.leaf.instanceMatrix.needsUpdate = true; s.attr.needsUpdate = true; });
      g.far.leaf.count = g.far.wood.count = fc; g.far.leaf.instanceMatrix.needsUpdate = g.far.wood.instanceMatrix.needsUpdate = true; g.far.attr.needsUpdate = true;
    }
  }

  hedges(scene, frontage = []) { this.frontage = frontage; this.barrierMesh(scene, true); this.barrierMesh(scene, false); this.brickWalls(scene); }
  brickWalls(scene) {
    const walls = this.frontage.filter((f) => f.k === 4); if (!walls.length) return;
    const pos = [], nor = [], idx = []; const w = this.world;
    for (const f of walls) {
      for (let i = 0; i < f.pts.length - 1; i++) {
        const a = f.pts[i], c = f.pts[i + 1]; const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.2) continue;
        const nx = dz / L * 0.12, nz = -dx / L * 0.12; const ya = w.heightAt(a[0], a[1]) - 0.2, yc = w.heightAt(c[0], c[1]) - 0.2;
        const b = pos.length / 3;
        for (const s of [1, -1]) { pos.push(a[0] + nx * s, ya, a[1] + nz * s, c[0] + nx * s, yc, c[1] + nz * s, c[0] + nx * s, yc + f.h, c[1] + nz * s, a[0] + nx * s, ya + f.h, a[1] + nz * s); for (let k = 0; k < 4; k++) nor.push(nx * s * 8, 0, nz * s * 8); }
        pos.push(a[0] + nx, ya + f.h, a[1] + nz, c[0] + nx, yc + f.h, c[1] + nz, c[0] - nx, yc + f.h, c[1] - nz, a[0] - nx, ya + f.h, a[1] - nz); for (let k = 0; k < 4; k++) nor.push(0, 1, 0);
        idx.push(b, b + 3, b + 1, b + 1, b + 3, b + 2, b + 4, b + 5, b + 7, b + 5, b + 6, b + 7, b + 8, b + 11, b + 9, b + 9, b + 11, b + 10);
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ color: 0x7e4535, roughness: 0.9 });
    patch(m, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPw2;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPw2 = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWPw2; uniform float uSnow; ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float row = floor(vWPw2.y / 0.075); float bx = (vWPw2.x + vWPw2.z) / 0.225 + mod(row, 2.0) * 0.5;
        diffuseColor.rgb *= 0.8 + 0.35 * h21(vec2(floor(bx), row));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92), uSnow * step(0.9, vNormal.y));`);
    });
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'gardenwalls'; scene.add(mesh);
  }
  barrierMesh(scene, hedge) {
    const pos = [], nor = [], idx = [];
    const w = this.world;
    const list = w.D.barriers.map((b) => ({ k: b[0], h: b[1] / 10, pts: decodePts(b[2]) })).concat(hedge ? this.frontage.filter((f) => f.k === 1) : []);
    for (const b of list) {
      const k = b.k; if (k === 2 || k === 4) continue;
      if ((k === 1) !== hedge) continue;
      const pts = resample(b.pts, 3);
      const h = b.h ? b.h : k === 1 ? 1.7 : k === 3 ? 2.6 : 1.5, wd = k === 1 ? (b.h && b.h < 1.9 ? 0.8 : 1.1) : k === 3 ? 2.2 : 0.35;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], c = pts[i + 1]; const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz) || 1;
        const nx = dz / L * wd / 2, nz = -dx / L * wd / 2;
        const ya = w.heightAt(a[0], a[1]) - 0.3, yc = w.heightAt(c[0], c[1]) - 0.3;
        const jit = k === 1 ? (hash01(i * 13 + Math.round(b.pts[0][0] * 10)) - 0.5) * 0.3 : 0;
        const v = [
          [a[0] + nx, ya, a[1] + nz], [c[0] + nx, yc, c[1] + nz], [c[0] + nx * 0.7, yc + h + jit, c[1] + nz * 0.7], [a[0] + nx * 0.7, ya + h, a[1] + nz * 0.7],
          [a[0] - nx, ya, a[1] - nz], [c[0] - nx, yc, c[1] - nz], [c[0] - nx * 0.7, yc + h + jit, c[1] - nz * 0.7], [a[0] - nx * 0.7, ya + h, a[1] - nz * 0.7],
        ];
        const base = pos.length / 3;
        for (const p of v) pos.push(p[0], p[1], p[2]);
        const N = [[nx, 0.3, nz], [nx, 0.3, nz], [nx, 1, nz], [nx, 1, nz], [-nx, 0.3, -nz], [-nx, 0.3, -nz], [-nx, 1, -nz], [-nx, 1, -nz]];
        for (const n of N) { const l = Math.hypot(...n) || 1; nor.push(n[0] / l, n[1] / l, n[2] / l); }
        idx.push(base, base + 3, base + 1, base + 1, base + 3, base + 2, base + 4, base + 5, base + 7, base + 5, base + 6, base + 7, base + 3, base + 7, base + 2, base + 2, base + 7, base + 6);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    const m = new THREE.MeshStandardMaterial({ color: 0x2f3d20, roughness: 0.95 });
    patch(m, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPh;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPh = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWPh; uniform float uSnow; ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float n = vnoise(vWPh.xz * 3.0 + vWPh.y * 4.0) * 0.6 + vnoise(vWPh.xz * 11.0) * 0.4;
        ${hedge ? 'diffuseColor.rgb = mix(vec3(0.12, 0.16, 0.07), vec3(0.24, 0.28, 0.13), n);' : 'vec2 g = vec2(dot(vWPh.xz, vec2(0.7071)) / 0.16, vWPh.y / 0.14); float fn = h21(floor(g)); diffuseColor.rgb = mix(vec3(0.5, 0.48, 0.44), mix(vec3(0.13), vec3(0.4, 0.4, 0.42), fn), smoothstep(0.5, 0.25, length(fract(g) - 0.5)));'}
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9), uSnow * 0.6);`);
    });
    const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = hedge ? 'hedges' : 'walls';
    scene.add(mesh);
  }
}
