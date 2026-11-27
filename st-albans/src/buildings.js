// Procedural buildings from real OSM footprints.
import * as THREE from 'three';
import { U, patch, GLSL_NOISE } from './env.js';
import { decodePts, obb, polyArea, polyCentroid, hash01, rng, Grid, pointInPoly, clamp, GArr } from './util.js';

// wall material ids
export const M = { brick: 1, render: 2, flint: 3, timber: 4, stone: 5, glass: 6, concrete: 7, pebbledash: 8, tilehung: 9, darkbrick: 10 };
// roof material ids
export const R = { clay: 1, slate: 2, conc: 3, lead: 4, thatch: 5, felt: 6 };
// window styles
export const W = { sash: 0, office: 1, shop: 2, church: 3, industrial: 4, none: 5, modern: 6, cottage: 7 };

const PAL = {
  red: ['#8b4a36', '#93503a', '#7f4434', '#9a5a43', '#874c3b', '#8f4f3e'],
  stock: ['#b39a72', '#a88f68', '#bfa57c', '#9c8762', '#ab946c'],
  white: ['#e8e4da', '#efe9dc', '#e2dccd', '#f1eee6', '#e6e1d4'],
  pastel: ['#e9d8b8', '#d9c7a8', '#e7cfc4', '#cdd6d1', '#efe2c2', '#d8c09a', '#e4d2d6', '#d2dcc4', '#c9d3d8'],
  dash: ['#d8d0bf', '#cfc6b3', '#e0d9c9', '#c9c0ad'],
  buff: ['#c2a47a', '#b99a6e', '#c8ab86', '#ad9372'],
  dark: ['#6e3b2e', '#74402f', '#6a3a2c'],
  conc: ['#a9a59c', '#b8b3a8', '#9e9a92', '#8f9396'],
  clay: ['#6e3e2e', '#7a4433', '#633629', '#7f5040', '#6a3c2c', '#735041', '#5e3a2e'],
  slate: ['#3f4248', '#474b52', '#3a3d42', '#43464b', '#4d4f52'],
  concTile: ['#5a4a42', '#4e4e4e', '#5d5148', '#55504a', '#463f3b', '#5f5d5a'],
  fascia: ['#1d3b2a', '#2a2a2a', '#5b1e22', '#1f3550', '#3a3f44', '#6b5a2a', '#244a4a', '#4a2a4a', '#e8e4da'],
};
const col = (hex) => new THREE.Color(hex);

export class Buf {
  constructor() { this.p = new GArr(); this.n = new GArr(); this.uv = new GArr(); this.b = new GArr(); this.c = new GArr(); this.col = new GArr(); this.i = new GArr(Uint32Array); this.v = 0; }
  v4(x, y, z, nx, ny, nz, u, v, B, C, K) {
    this.p.p3(x, y, z); this.n.p3(nx, ny, nz); this.uv.p2(u, v);
    this.b.p4(B[0], B[1], B[2], B[3]); this.c.p4(C[0], C[1], C[2], C[3]); this.col.p3(K.r, K.g, K.b);
    return this.v++;
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.out(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.out(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.out(), 2));
    g.setAttribute('aB', new THREE.BufferAttribute(this.b.out(), 4));
    g.setAttribute('aC', new THREE.BufferAttribute(this.c.out(), 4));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.out(), 3));
    const ii = this.i.out();
    g.setIndex(new THREE.BufferAttribute(this.v > 65535 ? ii : Uint16Array.from(ii), 1));
    this.p = this.n = this.uv = this.b = this.c = this.col = this.i = null;
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// triangle with desired outward hint (flip if needed)
export function triOut(buf, ia, ib, ic, hx, hy, hz) {
  const P = buf.p.a;
  const ax = P[ia * 3], ay = P[ia * 3 + 1], az = P[ia * 3 + 2];
  const ux = P[ib * 3] - ax, uy = P[ib * 3 + 1] - ay, uz = P[ib * 3 + 2] - az;
  const vx = P[ic * 3] - ax, vy = P[ic * 3 + 1] - ay, vz = P[ic * 3 + 2] - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * hx + ny * hy + nz * hz >= 0) buf.i.push(ia, ib, ic); else buf.i.push(ia, ic, ib);
}
// planar polygon face (convex fan or triangulated), all verts share normal
export function face(buf, pts3, n, uvf, B, C, K) {
  const base = buf.v;
  for (const p of pts3) { const [u, v] = uvf(p); buf.v4(p[0], p[1], p[2], n[0], n[1], n[2], u, v, B, C, K); }
  if (pts3.length === 3) triOut(buf, base, base + 1, base + 2, n[0], n[1], n[2]);
  else if (pts3.length === 4) { triOut(buf, base, base + 1, base + 2, n[0], n[1], n[2]); triOut(buf, base, base + 2, base + 3, n[0], n[1], n[2]); }
  else {
    const tris = THREE.ShapeUtils.triangulateShape(pts3.map((p) => new THREE.Vector2(p[0], p[2])), []);
    for (const t of tris) triOut(buf, base + t[0], base + t[1], base + t[2], n[0], n[1], n[2]);
  }
}
export function normalOf(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const L = Math.hypot(nx, ny, nz) || 1;
  return [nx / L, ny / L, nz / L];
}

// inward offset polygon (CCW, area>0). returns null if invalid
export function insetPoly(p, d) {
  const n = p.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n];
    let e1x = b[0] - a[0], e1z = b[1] - a[1]; const l1 = Math.hypot(e1x, e1z) || 1; e1x /= l1; e1z /= l1;
    let e2x = c[0] - b[0], e2z = c[1] - b[1]; const l2 = Math.hypot(e2x, e2z) || 1; e2x /= l2; e2z /= l2;
    // inward normals for CCW: (-dz, dx)
    const n1x = -e1z, n1z = e1x, n2x = -e2z, n2z = e2x;
    let bx = n1x + n2x, bz = n1z + n2z; const bl = Math.hypot(bx, bz);
    if (bl < 1e-6) { bx = n1x; bz = n1z; } else { bx /= bl; bz /= bl; }
    const cos = bx * n1x + bz * n1z;
    const k = d / Math.max(cos, 0.25);
    out.push([b[0] + bx * k, b[1] + bz * k]);
  }
  if (polyArea(out) <= 0) return null;
  for (let i = 0; i < n; i++) {
    const a = p[i], b = p[(i + 1) % n], c = out[i], e = out[(i + 1) % n];
    if ((b[0] - a[0]) * (e[0] - c[0]) + (b[1] - a[1]) * (e[1] - c[1]) <= 0) return null;
  }
  return out;
}

export class Buildings {
  constructor(world, landcover) {
    this.world = world;
    const D = world.D, bt = world.enums.btype;
    this.list = [];
    const lcGrid = new Grid(100);
    for (const a of landcover.areas) {
      if (!['residential', 'retail', 'commercial', 'industrial', 'school', 'hospital', 'religious'].includes(a.k)) continue;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of a.pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      lcGrid.addBox(x0, z0, x1, z1, a);
    }
    const luAt = (x, z) => { for (const a of lcGrid.at(x, z)) if (pointInPoly(x, z, a.pts)) return a.k; return null; };
    for (let i = 0; i < D.buildings.length; i++) {
      const r = D.buildings[i];
      let pts = decodePts(r[10]);
      if (polyArea(pts) < 0) pts = pts.reverse();
      const c = polyCentroid(pts);
      const b = {
        id: i, type: bt[r[0]], lv: r[1] / 10, h: r[2] / 10, roofTag: world.enums.roof[r[3]], matTag: r[4], heritage: !!r[5],
        name: world.s(r[6]), addr: world.s(r[7]), poi: world.s(r[8]), year: r[9], pts, area: polyArea(pts), cx: c[0], cz: c[1],
        lu: luAt(c[0], c[1]), occ: 0, residents: 0, jobs: 0, cat: 'other',
      };
      this.list.push(b);
    }
    this.grid = new Grid(40);
    for (const b of this.list) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of b.pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      b.bb = [x0, z0, x1, z1];
      this.grid.addBox(x0, z0, x1, z1, b);
    }
    const ct = this.list.find((b) => b.name === 'The Clock Tower');
    this.clock = ct ? [ct.cx, ct.cz] : [0, 0];
    this.classify();
    this.partyWalls();
  }

  at(x, z) {
    for (const b of this.grid.at(x, z)) if (x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && pointInPoly(x, z, b.pts)) return b;
    return null;
  }

  classify() {
    const [kx, kz] = this.clock;
    for (const b of this.list) {
      const t = b.type, A = b.area, p = b.poi || '';
      const dC = Math.hypot(b.cx - kx, b.cz - kz);
      b.dCentre = dC;
      const hsh = hash01(b.id * 31 + 7);
      b.seed = hsh;
      let cat = 'other';
      if (b.name === 'St Albans Cathedral') cat = 'cathedral';
      else if (b.name === 'The Clock Tower') cat = 'clocktower';
      else if (t === 'church' || t === 'cathedral' || p.includes('place_of_worship')) cat = 'church';
      else if (t === 'garage' || t === 'shed' || (t === 'yes' && A < 22)) cat = 'shed';
      else if (p.includes('pub') || p.includes('bar') || t === 'pub') cat = 'pub';
      else if (p.includes('restaurant') || p.includes('cafe') || p.includes('fast_food')) cat = 'food';
      else if (t === 'school' || p.includes('school') || p.includes('college') || p.includes('kindergarten') || b.lu === 'school') cat = A > 120 ? 'school' : 'house';
      else if (t === 'hospital' || b.lu === 'hospital') cat = 'office';
      else if (t === 'train_station') cat = 'station';
      else if (t === 'retail' || p.startsWith('shop')) cat = A > 1400 ? 'bigshop' : 'shop';
      else if (t === 'office' || t === 'commercial' || p.startsWith('office')) cat = 'office';
      else if (t === 'industrial' || t === 'warehouse') cat = 'industrial';
      else if (t === 'civic' || p.includes('townhall') || p.includes('museum') || p.includes('library') || p.includes('police')) cat = 'civic';
      else if (t === 'hotel' || p.includes('hotel')) cat = 'hotel';
      else if (t === 'apartments' || t === 'residential') cat = 'flats';
      else if (['house', 'semidetached_house', 'detached', 'terrace', 'bungalow'].includes(t)) cat = 'house';
      else if (t === 'yes' || t === 'other') {
        if (b.lu === 'retail' || (b.lu === 'commercial' && dC < 900)) cat = A > 1400 ? 'bigshop' : 'shop';
        else if (b.lu === 'commercial') cat = 'office';
        else if (b.lu === 'industrial') cat = 'industrial';
        else if (dC < 380 && A < 700) cat = hsh < 0.6 ? 'shop' : 'office';
        else if (A < 260) cat = 'house';
        else if (A < 900) cat = b.lu === 'residential' ? 'flats' : 'office';
        else cat = 'industrial';
      }
      b.cat = cat;
      // levels
      let lv = b.lv;
      if (!lv) {
        if (cat === 'house') lv = t === 'bungalow' ? 1 : (dC < 900 && hsh < 0.18 ? 3 : 2);
        else if (cat === 'flats') lv = A > 700 ? 4 + (hsh < 0.3 ? 1 : 0) : 3 + (hsh < 0.25 ? 1 : 0);
        else if (cat === 'shop') lv = dC < 600 ? 2 + Math.floor(hsh * 2.2) : 2;
        else if (cat === 'bigshop') lv = 1.6;
        else if (cat === 'office') lv = A > 1500 ? 4 : 2 + Math.floor(hsh * 2.5);
        else if (cat === 'school') lv = A > 1500 ? 2 : 1 + (hsh < 0.5 ? 1 : 0);
        else if (cat === 'industrial') lv = 2.4;
        else if (cat === 'shed') lv = 0.85;
        else if (cat === 'pub' || cat === 'food') lv = 2 + (hsh < 0.3 ? 1 : 0);
        else if (cat === 'civic' || cat === 'hotel') lv = 3;
        else if (cat === 'station') lv = 2;
        else if (cat === 'church') lv = 3.5;
        else lv = 2;
      }
      b.levels = lv;
      b.floorH = cat === 'house' || cat === 'flats' ? 2.75 : cat === 'industrial' ? 3.5 : cat === 'shed' ? 2.6 : 3.3;
      b.oldTown = dC < 650 && b.cx < 260;
      b.victorian = !b.oldTown && dC < 1500 && (t === 'terrace' || (cat === 'house' && b.cx > 150 && b.cx < 1500 && b.cz < 900 && b.cz > -900 && A < 90));
    }
  }

  partyWalls() {
    // flag footprint edges shared with a neighbouring building
    const g = new Grid(20);
    const segs = [];
    for (const b of this.list) {
      b.party = new Array(b.pts.length).fill(false);
      for (let i = 0; i < b.pts.length; i++) {
        const a = b.pts[i], c = b.pts[(i + 1) % b.pts.length];
        const s = { b, i, a, c };
        segs.push(s);
        g.addBox(Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1]), s);
      }
    }
    for (const s of segs) {
      const dx = s.c[0] - s.a[0], dz = s.c[1] - s.a[1], L = Math.hypot(dx, dz);
      if (L < 1.2) continue;
      const mx = (s.a[0] + s.c[0]) / 2, mz = (s.a[1] + s.c[1]) / 2;
      for (const o of g.query(mx, mz, 1)) {
        if (o.b === s.b) continue;
        const ox = o.c[0] - o.a[0], oz = o.c[1] - o.a[1], OL = Math.hypot(ox, oz);
        if (OL < 1) continue;
        const cos = Math.abs((dx * ox + dz * oz) / (L * OL));
        if (cos < 0.97) continue;
        // distance from midpoint to other segment
        const t = clamp(((mx - o.a[0]) * ox + (mz - o.a[1]) * oz) / (OL * OL), 0, 1);
        const d = Math.hypot(mx - (o.a[0] + ox * t), mz - (o.a[1] + oz * t));
        if (d < 0.6 && t > 0.02 && t < 0.98) { s.b.party[s.i] = true; break; }
      }
    }
  }

  style(b) {
    const r = rng(b.id * 7919 + 13);
    let mat, wall, roofMat, roofCol, win = W.sash, roof = 'flat', pitch = 38;
    const cat = b.cat, t = b.type;
    if (b.oldTown || b.heritage) {
      const k = r.weighted(['pastel', 'red', 'timber', 'white', 'stock'], [36, 32, b.heritage ? 16 : 7, 12, 8]);
      if (k === 'timber') { mat = M.timber; wall = col(r.pick(PAL.white)); }
      else if (k === 'pastel') { mat = M.render; wall = col(r.pick(PAL.pastel)); }
      else if (k === 'white') { mat = M.render; wall = col(r.pick(PAL.white)); }
      else if (k === 'stock') { mat = M.brick; wall = col(r.pick(PAL.stock)); }
      else { mat = M.brick; wall = col(r.pick(PAL.red)); }
      roofMat = r.chance(0.72) ? R.clay : R.slate;
      win = W.sash; roof = 'gable'; pitch = 44 + r() * 8;
      if (b.area > 450 && cat !== 'church') { roof = r.chance(0.5) ? 'flat' : 'hip'; }
    } else if (cat === 'house') {
      if (b.victorian || t === 'terrace') {
        const k = r.weighted(['red', 'stock', 'render', 'dark'], [55, 22, 15, 8]);
        mat = k === 'render' ? M.render : M.brick; wall = col(k === 'render' ? r.pick(PAL.white) : PAL[k === 'dark' ? 'dark' : k][r.int(0, PAL[k === 'dark' ? 'dark' : k].length - 1)]);
        roofMat = r.chance(0.8) ? R.slate : R.clay; roof = 'gable'; pitch = 33 + r() * 6;
      } else if (t === 'semidetached_house') {
        const k = r.weighted(['dash', 'render', 'red', 'tile', 'buff'], [34, 22, 28, 8, 8]);
        mat = k === 'dash' ? M.pebbledash : k === 'render' ? M.render : k === 'tile' ? M.tilehung : M.brick;
        wall = col(k === 'dash' ? r.pick(PAL.dash) : k === 'render' ? r.pick(PAL.white) : k === 'buff' ? r.pick(PAL.buff) : r.pick(PAL.red));
        roofMat = r.chance(0.55) ? R.clay : R.conc; roof = r.chance(0.66) ? 'hip' : 'gable'; pitch = 38 + r() * 7;
      } else if (t === 'bungalow') {
        mat = r.chance(0.5) ? M.brick : M.render; wall = col(mat === M.brick ? r.pick(PAL.red) : r.pick(PAL.white));
        roofMat = R.conc; roof = 'hip'; pitch = 30;
      } else {
        const k = r.weighted(['red', 'render', 'buff', 'tile', 'timber', 'dash'], [38, 24, 12, 9, 7, 10]);
        mat = { red: M.brick, render: M.render, buff: M.brick, tile: M.tilehung, timber: M.timber, dash: M.pebbledash }[k];
        wall = col(k === 'render' || k === 'timber' ? r.pick(PAL.white) : k === 'buff' ? r.pick(PAL.buff) : k === 'dash' ? r.pick(PAL.dash) : r.pick(PAL.red));
        roofMat = r.chance(0.5) ? R.clay : r.chance(0.55) ? R.conc : R.slate;
        roof = r.chance(0.5) ? 'hip' : 'gable'; pitch = 36 + r() * 10;
      }
      win = W.sash;
    } else if (cat === 'flats') {
      const k = r.weighted(['buff', 'red', 'render', 'stock'], [35, 30, 25, 10]);
      mat = k === 'render' ? M.render : M.brick; wall = col(k === 'render' ? r.pick(PAL.white) : r.pick(PAL[k]));
      roofMat = r.chance(0.6) ? R.conc : R.slate; roof = b.area < 500 || r.chance(0.45) ? 'hip' : 'flat'; pitch = 30 + r() * 8; win = W.modern;
    } else if (cat === 'shop' || cat === 'pub' || cat === 'food' || cat === 'hotel') {
      const k = r.weighted(['red', 'pastel', 'white', 'stock', 'buff'], [34, 22, 20, 12, 12]);
      mat = k === 'red' || k === 'stock' || k === 'buff' ? M.brick : M.render; wall = col(r.pick(PAL[k]));
      roofMat = r.chance(0.6) ? R.clay : R.slate; roof = b.area < 380 ? (r.chance(0.7) ? 'gable' : 'hip') : 'flat'; pitch = 40 + r() * 8; win = W.shop;
      if (cat === 'pub' && r.chance(0.3)) { mat = M.timber; wall = col(r.pick(PAL.white)); }
    } else if (cat === 'bigshop' || cat === 'industrial') {
      mat = cat === 'bigshop' && r.chance(0.5) ? M.brick : M.concrete; wall = col(mat === M.brick ? r.pick(PAL.buff) : r.pick(PAL.conc));
      roofMat = R.felt; roof = 'flat'; win = cat === 'bigshop' ? W.shop : W.industrial;
    } else if (cat === 'office' || cat === 'civic' || cat === 'station') {
      const k = r.weighted(['buff', 'red', 'glass', 'render', 'conc'], [26, 26, 16, 18, 14]);
      mat = { buff: M.brick, red: M.brick, glass: M.glass, render: M.render, conc: M.concrete }[k];
      wall = col(k === 'glass' ? '#5d6e7a' : k === 'render' ? r.pick(PAL.white) : k === 'conc' ? r.pick(PAL.conc) : r.pick(PAL[k]));
      roofMat = R.felt; roof = b.area < 300 ? 'hip' : 'flat'; win = W.office; pitch = 32;
      if (cat === 'civic') { mat = M.stone; wall = col('#d8ccb0'); }
    } else if (cat === 'school') {
      mat = M.brick; wall = col(r.pick(r.chance(0.5) ? PAL.buff : PAL.red)); roofMat = r.chance(0.5) ? R.felt : R.clay;
      roof = roofMat === R.felt ? 'flat' : 'gable'; pitch = 30; win = W.office;
    } else if (cat === 'church') {
      mat = r.chance(0.55) ? M.flint : r.chance(0.5) ? M.stone : M.brick; wall = col(mat === M.flint ? '#6f6b63' : mat === M.stone ? '#bdb29a' : r.pick(PAL.red));
      roofMat = r.chance(0.6) ? R.slate : R.clay; roof = 'gable'; pitch = 50; win = W.church;
    } else if (cat === 'shed') {
      mat = r.chance(0.5) ? M.brick : M.concrete; wall = col(mat === M.brick ? r.pick(PAL.red) : '#7a6b55');
      roofMat = R.felt; roof = r.chance(0.3) ? 'gable' : 'flat'; pitch = 25; win = W.none;
    } else {
      mat = M.brick; wall = col(r.pick(PAL.red)); roofMat = R.clay; roof = b.area < 300 ? 'gable' : 'flat'; win = W.sash;
    }
    if (b.matTag === 2) { mat = M.stone; wall = col('#c8bc9f'); }
    if (b.matTag === 4) { mat = M.flint; wall = col('#6f6b63'); }
    if (b.matTag === 1 && mat !== M.brick) { mat = M.brick; wall = col(r.pick(PAL.red)); }
    if (b.roofTag === 'flat') roof = 'flat';
    else if (b.roofTag === 'gabled') roof = 'gable';
    else if (b.roofTag === 'hipped' || b.roofTag === 'pyramidal') roof = 'hip';
    if (roof === 'flat' && roofMat !== R.felt && roofMat !== R.lead) { roofMat = R.felt; }
    roofCol = roofMat === R.clay ? col(r.pick(PAL.clay)) : roofMat === R.slate ? col(r.pick(PAL.slate)) : roofMat === R.conc ? col(r.pick(PAL.concTile)) : roofMat === R.lead ? col('#7c8288') : col(r.pick(['#4b4b4d', '#55534f', '#5e5c57', '#46484b']));
    const fascia = col(r.pick(PAL.fascia));
    return { mat, wall, roofMat, roofCol, win, roof, pitch, fascia, door: r.int(0, 5), r };
  }

  // ------------------------------------------------------------------ geometry
  build(skip) {
    const w = this.world;
    const CH = 320;
    const chunks = new Map();
    const getBuf = (x, z) => { const k = Math.floor(x / CH) + ',' + Math.floor(z / CH); let b = chunks.get(k); if (!b) chunks.set(k, b = new Buf()); return b; };
    this.chimneys = [];
    for (const b of this.list) {
      if (skip && skip(b)) continue;
      const buf = getBuf(b.cx, b.cz);
      try { this.buildOne(b, buf); } catch (err) { /* skip malformed */ }
    }
    const meshes = [];
    const mat = this.mat = this.material();
    for (const [, buf] of chunks) {
      if (!buf.v) continue;
      const m = new THREE.Mesh(buf.build(), mat);
      m.castShadow = true; m.receiveShadow = true; m.name = 'buildings';
      meshes.push(m);
    }
    return meshes;
  }

  buildOne(b, buf) {
    const w = this.world, st = this.style(b);
    b.style = st;
    // shrink each footprint by a few (building-specific) centimetres so walls shared with neighbours
    // or duplicated in OSM never end up exactly coplanar (z-fighting)
    const ob0 = obb(b.pts);
    const eps = 0.03 + hash01(b.id * 97 + 5) * 0.05;
    const kk = 1 - eps / Math.max(1.5, ob0.hw);
    const pts = b.pts.map((p) => [b.cx + (p[0] - b.cx) * kk, b.cz + (p[1] - b.cz) * kk]), n = pts.length;
    let hmin = 1e9, hsum = 0, hmax = -1e9;
    for (const p of pts) { const h = w.heightAt(p[0], p[1]); hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); hsum += h; }
    const ground = Math.max(hsum / n, hmin);
    const base = hmin - 0.6;
    let wallH = b.levels * b.floorH + (b.cat === 'shed' ? 0 : 0.35);
    let roofKind = st.roof;
    const ob = obb(pts);
    const rect = b.area / (ob.area || 1);
    if (b.h > 0) wallH = roofKind === 'flat' ? b.h : Math.max(2.5, b.h * 0.72);
    if (b.cat === 'church') wallH = Math.max(wallH, 7 + Math.min(6, Math.sqrt(b.area) * 0.25));
    const eaves = ground + wallH;
    b.ground = ground; b.top = eaves; b.base = base;
    const gfo = ground - base;
    const id = b.id;
    const seed = st.r();
    const flatParapet = roofKind === 'flat' && (b.cat !== 'house' && b.cat !== 'shed') ? 0.6 : 0;
    const wallTop = eaves + flatParapet;
    const winStyle = st.win;
    const C = [b.floorH, wallH + gfo, winStyle, gfo];
    // walls
    for (let i = 0; i < n; i++) {
      const a = pts[i], c = pts[(i + 1) % n];
      const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      const nx = dz / L, nz = -dx / L;
      const party = b.party[i];
      const surf = party ? 5 : (b.cat === 'shop' || b.cat === 'pub' || b.cat === 'food') && this.facesStreet(a, c, nx, nz) ? 6 : 0;
      const B = [id, surf, L, st.mat + seed * 0.98];
      const k = buf.v;
      buf.v4(a[0], base, a[1], nx, 0, nz, 0, 0, B, C, st.wall);
      buf.v4(c[0], base, c[1], nx, 0, nz, L, 0, B, C, st.wall);
      buf.v4(a[0], wallTop, a[1], nx, 0, nz, 0, wallTop - base, B, C, st.wall);
      buf.v4(c[0], wallTop, c[1], nx, 0, nz, L, wallTop - base, B, C, st.wall);
      buf.i.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    // roof
    const pitchT = Math.tan(st.pitch * Math.PI / 180);
    const roofB = (surf) => [id, surf, 0, st.roofMat + seed * 0.98];
    if (roofKind !== 'flat' && rect > 0.83 && n <= 12 && ob.hw > 1.2) {
      this.obbRoof(b, buf, ob, eaves, pitchT, roofKind, st, roofB, C, base);
    } else if (roofKind !== 'flat' && b.area < 1400) {
      let d = Math.min(3.2, ob.hw * 0.9), inset = null;
      for (let k = 0; k < 4 && !inset; k++) { inset = insetPoly(pts, d); if (!inset) d *= 0.6; }
      if (inset && d > 0.6) {
        const top = eaves + d * pitchT;
        const over = insetPoly(pts, -0.3) || pts;
        const ye = eaves - 0.3 * pitchT;
        for (let i = 0; i < n; i++) {
          const a = over[i], c = over[(i + 1) % n], qa = inset[i], qc = inset[(i + 1) % n];
          const P = [[a[0], ye, a[1]], [c[0], ye, c[1]], [qc[0], top, qc[1]], [qa[0], top, qa[1]]];
          const nn = normalOf(P[0], P[1], P[2]);
          const nrm = nn[1] < 0 ? [-nn[0], -nn[1], -nn[2]] : nn;
          const ex = c[0] - a[0], ez = c[1] - a[1], EL = Math.hypot(ex, ez) || 1;
          face(buf, P, nrm, (p) => [((p[0] - a[0]) * ex + (p[2] - a[1]) * ez) / EL, Math.hypot(p[0] - a[0], p[2] - a[1]) * 0 + (p[1] - ye) / Math.max(0.3, nrm[1] > 0 ? Math.sqrt(1 - nrm[1] * nrm[1]) : 1) * nrm[1] * 0 + (p[1] - ye) * Math.sqrt(1 + 1 / (pitchT * pitchT))], roofB(1), C, st.roofCol);
          // soffit underside
        }
        face(buf, inset.map((p) => [p[0], top, p[1]]), [0, 1, 0], (p) => [p[0], p[2]], roofB(1), C, st.roofCol);
      } else roofKind = 'flat';
    } else roofKind = 'flat';
    if (roofKind === 'flat') {
      if (st.roofMat !== R.felt && st.roofMat !== R.lead) { st.roofMat = R.felt; st.roofCol = col('#4f4f50'); }
      const capY = eaves + 0.02;
      const inner = flatParapet ? insetPoly(pts, 0.3) : null;
      const capPts = inner || pts;
      face(buf, capPts.map((p) => [p[0], capY, p[1]]), [0, 1, 0], (p) => [p[0], p[2]], roofB(2), C, st.roofCol);
      if (inner) {
        // parapet top ring + inner faces
        for (let i = 0; i < n; i++) {
          const a = pts[i], c = pts[(i + 1) % n], qa = inner[i], qc = inner[(i + 1) % n];
          face(buf, [[a[0], wallTop, a[1]], [c[0], wallTop, c[1]], [qc[0], wallTop, qc[1]], [qa[0], wallTop, qa[1]]], [0, 1, 0], (p) => [p[0], p[2]], [id, 3, 0, M.stone + 0.5], C, st.wall);
          const dx = qc[0] - qa[0], dz = qc[1] - qa[1], L = Math.hypot(dx, dz) || 1;
          face(buf, [[qa[0], capY, qa[1]], [qc[0], capY, qc[1]], [qc[0], wallTop, qc[1]], [qa[0], wallTop, qa[1]]], [-dz / L, 0, dx / L], (p) => [0, p[1]], [id, 3, 0, st.mat + 0.5], C, st.wall);
        }
      }
      // rooftop plant on commercial
      if (b.area > 250 && b.cat !== 'house') {
        const r = st.r; const k = Math.min(5, Math.floor(b.area / 300));
        for (let j = 0; j < k; j++) {
          const u = (r() - 0.5) * ob.hl * 1.2, v = (r() - 0.5) * ob.hw * 1.2;
          const x = ob.cx + u * ob.ux - v * ob.uz, z = ob.cz + u * ob.uz + v * ob.ux;
          if (!pointInPoly(x, z, capPts) || !pointInPoly(x + 1.5 * ob.ux, z + 1.5 * ob.uz, capPts) || !pointInPoly(x - 1.5 * ob.ux, z - 1.5 * ob.uz, capPts)) continue;
          this.box(buf, x, capY, z, 1 + r() * 2, 0.8 + r() * 1.2, 1 + r() * 2, Math.atan2(ob.uz, ob.ux), [id, 3, 0, M.concrete + 0.3], C, col('#8e9294'));
        }
      }
    }
  }

  facesStreet(a, c, nx, nz) {
    // crude: assume shopfront if wall faces away from building interior toward open space (no building within 6m)
    const mx = (a[0] + c[0]) / 2 + nx * 4, mz = (a[1] + c[1]) / 2 + nz * 4;
    return !this.at(mx, mz) && Math.hypot(c[0] - a[0], c[1] - a[1]) > 3;
  }

  box(buf, x, y, z, sx, sy, sz, ang, B, C, K) {
    const cs = Math.cos(ang), sn = Math.sin(ang);
    const P = (u, h, v) => [x + u * cs - v * sn, y + h, z + u * sn + v * cs];
    const hx = sx / 2, hz = sz / 2;
    const c = [P(-hx, 0, -hz), P(hx, 0, -hz), P(hx, 0, hz), P(-hx, 0, hz)];
    const t = [P(-hx, sy, -hz), P(hx, sy, -hz), P(hx, sy, hz), P(-hx, sy, hz)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const n = normalOf(c[i], c[j], t[j]);
      const nrm = (n[0] * ((c[i][0] + c[j][0]) / 2 - x) + n[2] * ((c[i][2] + c[j][2]) / 2 - z)) < 0 ? [-n[0], -n[1], -n[2]] : n;
      face(buf, [c[i], c[j], t[j], t[i]], nrm, (p) => [Math.hypot(p[0] - c[i][0], p[2] - c[i][2]), p[1] - y], B, C, K);
    }
    face(buf, t, [0, 1, 0], (p) => [p[0], p[2]], B, C, K);
  }

  obbRoof(b, buf, ob, eaves, pitchT, kind, st, roofB, C, base) {
    // decide ridge direction using party walls
    const pts = b.pts, n = pts.length;
    const sidesParty = { u: [false, false], v: [false, false] };
    for (let i = 0; i < n; i++) {
      if (!b.party[i]) continue;
      const a = pts[i], c = pts[(i + 1) % n];
      const dx = c[0] - a[0], dz = c[1] - a[1], L = Math.hypot(dx, dz);
      const nx = dz / L, nz = -dx / L;
      const du = nx * ob.ux + nz * ob.uz, dv = -nx * ob.uz + nz * ob.ux;
      if (Math.abs(du) > 0.8) sidesParty.u[du > 0 ? 1 : 0] = true;
      if (Math.abs(dv) > 0.8) sidesParty.v[dv > 0 ? 1 : 0] = true;
    }
    let ax = ob.ux, az = ob.uz, A = ob.hl, Bh = ob.hw, ends = sidesParty.u;
    if ((sidesParty.v[0] || sidesParty.v[1]) && !(sidesParty.u[0] || sidesParty.u[1])) {
      // ridge runs across the long axis (terraced house): rotate frame
      ax = -ob.uz; az = ob.ux; A = ob.hw; Bh = ob.hl; ends = sidesParty.v;
    }
    const bx = -az, bz = ax; // across
    const o = 0.32;
    const rh = Math.min(Bh * pitchT, 9);
    const yE = eaves - o * pitchT, yR = eaves + rh;
    const P = (a, bb, y) => [ob.cx + ax * a + bx * bb, y, ob.cz + az * a + bz * bb];
    const hipLen = Math.min(Bh, A);
    const endType = [0, 1].map((k) => (ends[k] ? 'party' : kind === 'hip' ? 'hip' : 'gable'));
    const ea = [-(A + (endType[0] === 'party' ? 0 : 0.18)), A + (endType[1] === 'party' ? 0 : 0.18)];
    const ra = [endType[0] === 'hip' ? -A + hipLen : ea[0], endType[1] === 'hip' ? A - hipLen : ea[1]];
    if (ra[0] > ra[1]) { const m = (ra[0] + ra[1]) / 2; ra[0] = ra[1] = m; }
    const slopeLen = Math.hypot(Bh + o, rh + o * pitchT);
    const uvSlope = (p) => {
      const rx = p[0] - ob.cx, rz = p[2] - ob.cz;
      const aa = rx * ax + rz * az, bb = rx * bx + rz * bz;
      return [aa, (1 - Math.abs(bb) / (Bh + o)) * slopeLen];
    };
    for (const s of [1, -1]) {
      const q = [P(ea[0] - (endType[0] === 'hip' ? o : 0), s * (Bh + o), yE), P(ea[1] + (endType[1] === 'hip' ? o : 0), s * (Bh + o), yE), P(ra[1], 0, yR), P(ra[0], 0, yR)];
      const nn = normalOf(q[0], q[1], q[2]); const nrm = nn[1] < 0 ? [-nn[0], -nn[1], -nn[2]] : nn;
      face(buf, q, nrm, uvSlope, roofB(1), C, st.roofCol);
    }
    for (const k of [0, 1]) {
      const sg = k ? 1 : -1;
      if (endType[k] === 'hip') {
        const q = [P(ea[k] + sg * o, -(Bh + o), yE), P(ea[k] + sg * o, Bh + o, yE), P(ra[k], 0, yR)];
        const nn = normalOf(q[0], q[1], q[2]); const nrm = nn[1] < 0 ? [-nn[0], -nn[1], -nn[2]] : nn;
        face(buf, q, nrm, (p) => { const rx = p[0] - ob.cx, rz = p[2] - ob.cz; return [rx * bx + rz * bz, (A + o - Math.abs(rx * ax + rz * az)) * 1.3]; }, roofB(1), C, st.roofCol);
      } else {
        // gable triangle wall
        const a0 = sg * A;
        const q = [P(a0, -Bh, eaves), P(a0, Bh, eaves), P(a0, 0, yR)];
        const B = [b.id, endType[k] === 'party' ? 5 : 4, 2 * Bh, st.mat + 0.37];
        face(buf, q, [ax * sg, 0, az * sg], (p) => { const rx = p[0] - ob.cx, rz = p[2] - ob.cz; return [rx * bx + rz * bz + Bh, p[1] - base]; }, B, C, st.wall);
        // barge board overhang
        if (endType[k] === 'gable') {
          const q2 = [P(ea[k], -(Bh + o), yE), P(ea[k], Bh + o, yE), P(ea[k], 0, yR)];
          // underside not needed; thin verge drawn by slopes already
        }
      }
    }
    // chimney stacks
    if (b.cat === 'house' || b.cat === 'pub' || b.cat === 'shop' || b.oldTown) {
      const r = st.r;
      const spots = [];
      for (const k of [0, 1]) if (endType[k] === 'party') spots.push(k ? A - 0.1 : -A + 0.1);
      if (!spots.length && r() < 0.8) spots.push((r() < 0.5 ? -1 : 1) * (endType[0] === 'hip' ? A * 0.35 : A - 0.5));
      for (const a of spots) {
        const c = P(a, (r() - 0.5) * 0.4, 0);
        const hgt = yR + 0.9 + r() * 0.5;
        const by = eaves + Math.max(0, rh * 0.4);
        this.box(buf, c[0], by, c[2], 0.65, hgt - by, 1.1, Math.atan2(az, ax), [b.id, 3, 0, M.brick + 0.4], C, st.mat === M.brick ? st.wall : col('#8b4a36'));
        this.chimneys.push([c[0], hgt, c[2], Math.atan2(az, ax)]);
      }
    }
  }

  material() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
    patch(mat, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        attribute vec4 aB; attribute vec4 aC; varying vec4 vB; varying vec4 vC; varying vec2 vBuv; varying vec3 vWPB; varying vec3 vNW; varying vec4 vLit;
        uniform sampler2D uBData; uniform float uBDataW;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
        vB = aB; vC = aC; vBuv = uv;
        { int bi = int(aB.x + 0.5); ivec2 tc = ivec2(bi % int(uBDataW), bi / int(uBDataW)); vLit = texelFetch(uBData, tc, 0); }`)
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPB = (modelMatrix * vec4(transformed,1.0)).xyz; vNW = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vB; varying vec4 vC; varying vec2 vBuv; varying vec3 vWPB; varying vec3 vNW; varying vec4 vLit;
        uniform float uTime; uniform float uWet; uniform float uSnow; uniform float uFrost; uniform float uNight; uniform float uXmas; uniform float uSimMin;
        ${GLSL_NOISE}
        float hb(float a, float b, float c){ a = floor(a + 0.5); vec3 p = vec3(mod(a, 512.0), floor(a / 512.0) + b * 7.0, c * 3.0 + b * 0.13);
          p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
        `)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float surf = floor(vB.y + 0.5);
        float matId = floor(vB.w + 0.001);
        float seed = fract(vB.w);
        float u = vBuv.x, v = vBuv.y;
        vec3 base = diffuseColor.rgb;
        vec3 c = base;
        float rough = 0.88;
        float metal = 0.0;
        vec3 emis = vec3(0.0);
        float isRoof = (surf > 0.5 && surf < 2.5) ? 1.0 : 0.0;
        float pxs = max(length(fwidth(vBuv)), 1e-4);
        float detail = 1.0 - smoothstep(0.025, 0.09, pxs);
        if (surf > 0.5 && surf < 1.5) {
          // pitched roof tiles / slates
          float rows = matId == 2.0 ? 0.26 : 0.19;
          float colw = matId == 2.0 ? 0.32 : 0.26;
          float row = floor(v / rows);
          float cx = (u + mod(row, 2.0) * colw * 0.5) / colw;
          float tv = fract(v / rows), tu = fract(cx);
          float tileN = h21(vec2(floor(cx), row) + seed * 31.0);
          float tdet = 1.0 - smoothstep(0.03, 0.12, pxs);
          c = base * mix(0.95, (0.82 + 0.3 * tileN) * mix(0.65, 1.0, smoothstep(0.0, 0.18, tv)) * mix(0.8, 1.0, smoothstep(0.0, 0.06, tu) * smoothstep(1.0, 0.94, tu)), tdet);
          c *= 0.88 + 0.2 * vnoise(vWPB.xz * 0.35 + seed * 5.0);
          // lichen on clay tiles
          float moss = smoothstep(0.62, 0.9, fbm2(vWPB.xz * 2.1 + seed * 10.0)) * (matId == 1.0 ? 0.3 : 0.1);
          c = mix(c, vec3(0.3, 0.3, 0.2), moss);
          if (matId == 4.0) { c = base * (0.9 + 0.15 * vnoise(vec2(u * 2.0, v * 0.3))); c *= mix(0.85, 1.0, step(0.05, fract(u / 0.6))); rough = 0.5; metal = 0.3; }
          rough = matId == 2.0 ? 0.55 : 0.8;
        } else if (surf > 1.5 && surf < 2.5) {
          c = base * (0.75 + 0.4 * fbm2(vWPB.xz * 0.6)) ;
          c *= 0.9 + 0.2 * vnoise(vWPB.xz * 5.0);
          rough = 0.95;
        } else {
          // ---------- walls ----------
          float wallU = u, wallV = v;
          if (matId == 1.0 || matId == 10.0 || (matId == 8.0 && v - vC.w < vC.x) || (matId == 9.0 && v - vC.w < vC.x)) {
            // stretcher bond brick
            float bh = 0.075, bw = 0.225;
            float row = floor(wallV / bh);
            float bx = (wallU + mod(row, 2.0) * bw * 0.5) / bw;
            float fu = fract(bx), fv = fract(wallV / bh);
            float bn = h21(vec2(floor(bx), row) + seed * 17.0);
            vec3 bc = base * (0.78 + 0.38 * bn);
            bc = mix(bc, bc * vec3(0.75, 0.7, 0.7), step(0.93, bn));
            float mortar = 1.0 - smoothstep(0.0, 0.07, fu) * smoothstep(1.0, 0.93, fu) * smoothstep(0.0, 0.12, fv) * smoothstep(1.0, 0.88, fv);
            bc = mix(bc, vec3(0.55, 0.53, 0.5), mortar * 0.75);
            c = mix(base * 0.97 + vec3(0.03), bc, detail);
          } else if (matId == 8.0) {
            c = base * (0.85 + 0.25 * vnoise(vec2(wallU, wallV) * 22.0) + 0.1 * vnoise(vec2(wallU, wallV) * 70.0));
          } else if (matId == 9.0) {
            float row = floor(wallV / 0.11); float cx = (wallU + mod(row, 2.0) * 0.08) / 0.165;
            c = vec3(0.46, 0.22, 0.15) * (0.8 + 0.35 * h21(vec2(floor(cx), row))) * mix(0.7, 1.0, smoothstep(0.0, 0.2, fract(wallV / 0.11)));
          } else if (matId == 3.0) {
            // knapped flint with stone dressings
            vec2 g = vec2(wallU, wallV) / 0.14;
            vec2 gi = floor(g); float fn = h21(gi + seed);
            vec2 f = fract(g) - 0.5;
            float stone = smoothstep(0.5, 0.3, length(f) + fn * 0.1);
            c = mix(vec3(0.62, 0.6, 0.55), mix(vec3(0.12, 0.12, 0.13), vec3(0.42, 0.42, 0.44), fn), stone);
            float quoin = step(min(wallU, vB.z - wallU), 0.45);
            c = mix(c, vec3(0.72, 0.68, 0.58) * (0.9 + 0.15 * h21(vec2(floor(wallV / 0.3), quoin))), quoin);
          } else if (matId == 5.0) {
            vec2 g = vec2((wallU + mod(floor(wallV / 0.32), 2.0) * 0.3) / 0.6, wallV / 0.32);
            c = base * (0.86 + 0.2 * h21(floor(g) + seed));
            c *= mix(0.82, 1.0, smoothstep(0.0, 0.04, fract(g.x)) * smoothstep(0.0, 0.06, fract(g.y)));
          } else if (matId == 6.0) {
            float mul = step(0.94, fract(wallU / 1.5)) + step(0.92, fract(wallV / vC.x));
            c = mix(vec3(0.16, 0.2, 0.24), vec3(0.55, 0.57, 0.6), clamp(mul, 0.0, 1.0));
            rough = 0.12; metal = 0.4;
          } else if (matId == 7.0) {
            c = base * (0.88 + 0.15 * vnoise(vec2(wallU, wallV) * 0.8));
            c *= mix(0.8, 1.0, step(0.03, fract(wallU / 3.0)) * step(0.03, fract(wallV / 1.2)));
          } else if (matId == 4.0) {
            // timber framing (black & white)
            c = base * (0.92 + 0.12 * vnoise(vec2(wallU, wallV) * 3.0));
            float fh = vC.x; float lv = wallV - vC.w;
            float post = step(abs(fract(wallU / 1.1 + 0.5) - 0.5) * 1.1, 0.09);
            float rail = step(abs(fract(lv / fh + 0.5) - 0.5) * fh, 0.1) + step(abs(fract(lv / fh) - 0.5) * fh, 0.06);
            float brace = step(abs(fract((wallU + lv * (mod(floor(wallU / 1.1), 2.0) * 2.0 - 1.0)) / 1.1) - 0.5) * 1.1, 0.05) * step(0.5, fract(lv / fh));
            float beam = clamp(post + rail + brace, 0.0, 1.0) * step(0.4, lv);
            c = mix(c, vec3(0.06, 0.05, 0.045), beam);
          } else {
            // render: smooth with grime
            c = base * (0.93 + 0.08 * vnoise(vec2(wallU, wallV) * 1.3));
          }
          // ground grime & damp, under-eave staining
          float lvH = wallV - vC.w;
          c *= mix(0.72, 1.0, smoothstep(-0.3, 0.6, lvH));
          c *= 1.0 - 0.08 * smoothstep(0.65, 0.9, fbm2(vec2(wallU * 0.4, wallV * 0.15) + seed * 9.0));
          // ---------- windows ----------
          float style = vC.z;
          float fh = vC.x;
          float topV = vC.y;
          float segLen = vB.z;
          if (surf < 0.5 || surf > 5.5) {
            if (style < 4.5 || style > 5.5) {
              float S = style > 0.5 && style < 1.5 ? 1.7 : style > 2.5 && style < 3.5 ? 3.6 : style > 5.5 && style < 6.5 ? 2.6 : 2.7;
              float ww = style > 0.5 && style < 1.5 ? 1.35 : style > 2.5 && style < 3.5 ? 1.1 : 1.0;
              float wh = style > 2.5 && style < 3.5 ? fh * 0.75 : style > 0.5 && style < 1.5 ? fh * 0.55 : 1.35;
              float sill = style > 2.5 && style < 3.5 ? 1.6 : style > 0.5 && style < 1.5 ? fh * 0.28 : 0.85;
              float ncol = floor(segLen / S);
              if (ncol < 1.0 && segLen > 1.8) ncol = 1.0;
              float off = (segLen - ncol * S) * 0.5;
              float ci = floor((wallU - off) / S);
              float wx = (wallU - off) - ci * S - S * 0.5;
              float fl = floor(lvH / fh);
              float wy = lvH - fl * fh;
              bool inCol = ci >= 0.0 && ci < ncol && lvH > 0.0 && wallV < topV - 0.3;
              bool shopFloor = surf > 5.5 && fl < 0.5;
              float glass = 0.0, frame = 0.0, door = 0.0, fascia = 0.0;
              if (inCol) {
                if (shopFloor) {
                  float hwid = S * 0.5 - 0.18;
                  if (abs(wx) < hwid && wy > 0.35 && wy < fh - 0.75) glass = 1.0;
                  if (abs(wx) < hwid + 0.1 && wy > 0.25 && wy < fh - 0.65 && glass < 0.5) frame = 1.0;
                  if (wy > fh - 0.65 && wy < fh - 0.1) fascia = 1.0;
                } else {
                  float dCol = mod(floor(seed * 7.0), max(ncol, 1.0));
                  bool isDoor = fl < 0.5 && style < 0.5 && abs(ci - dCol) < 0.5 && segLen > 3.0;
                  if (isDoor) {
                    if (abs(wx) < 0.48 && wy < 2.05) door = 1.0;
                    if (abs(wx) < 0.6 && wy < 2.15 && door < 0.5) frame = 1.0;
                    if (abs(wx) < 0.4 && wy > 1.75 && wy < 2.0) { glass = 1.0; door = 0.0; }
                  } else {
                    float gw = ww * 0.5, gy0 = sill, gy1 = sill + wh;
                    if (style > 2.5 && style < 3.5) { // lancet arch
                      float ay = wy - (gy1 - gw);
                      if (abs(wx) < gw && wy > gy0 && (ay < 0.0 || length(vec2(abs(wx) + gw * 0.6, ay)) < gw * 1.6)) glass = 1.0;
                    } else if (abs(wx) < gw && wy > gy0 && wy < gy1) glass = 1.0;
                    if (glass < 0.5 && abs(wx) < gw + 0.08 && wy > gy0 - 0.1 && wy < gy1 + 0.08) frame = 1.0;
                    // glazing bars: sash (horizontal meeting rail + vertical bars on heritage)
                    if (glass > 0.5 && style < 0.5) {
                      float mid = gy0 + wh * 0.5;
                      if (abs(wy - mid) < 0.035) { glass = 0.0; frame = 1.0; }
                      if (seed > 0.55 && (abs(wx) < 0.02 || abs(abs(wx) - gw * 0.5) < 0.015)) { glass = 0.0; frame = 1.0; }
                    }
                    if (glass > 0.5 && style > 0.5 && style < 1.5 && abs(fract(wallU / 1.7 + 0.5) - 0.5) < 0.01) { glass = 0.0; frame = 1.0; }
                  }
                }
              }
              float wid = hb(vB.x, ci + floor(wallU / 97.0) * 17.0, fl + surf * 3.0);
              if (frame > 0.5) { c = style < 0.5 || style > 6.5 ? vec3(0.82, 0.82, 0.8) : vec3(0.18, 0.19, 0.2); }
              if (fascia > 0.5) { c = vec3(fract(seed * 13.0) * 0.4 + 0.05, fract(seed * 7.0) * 0.3 + 0.05, fract(seed * 3.0) * 0.35 + 0.08); emis += c * vLit.g * 0.6; }
              if (door > 0.5) {
                float dc = hb(vB.x, 3.0, 1.0);
                c = dc < 0.2 ? vec3(0.32, 0.03, 0.03) : dc < 0.4 ? vec3(0.03, 0.08, 0.2) : dc < 0.6 ? vec3(0.04, 0.16, 0.08) : dc < 0.8 ? vec3(0.02) : vec3(0.75, 0.73, 0.68);
                rough = 0.35;
              }
              if (glass > 0.5) {
                vec3 room = vec3(0.025, 0.028, 0.032);
                float lit = 0.0; vec3 lc = vec3(1.0, 0.72, 0.42);
                if (shopFloor) { lit = vLit.g; lc = vec3(1.0, 0.9, 0.75) * 0.75; room = vec3(0.12, 0.11, 0.1); }
                else {
                  float l = vLit.r;
                  lit = step(wid, l);
                  if (style > 0.5 && style < 1.5) lc = vec3(0.85, 0.92, 1.0) * 0.7;
                  else lc = mix(vec3(1.0, 0.66, 0.36), vec3(1.0, 0.8, 0.55), fract(wid * 7.0));
                  // TV flicker
                  if (fract(wid * 13.0) < vLit.b) lc = mix(lc, vec3(0.45, 0.6, 1.0) * (0.6 + 0.4 * sin(uTime * 7.0 + wid * 50.0) * sin(uTime * 3.1 + wid * 20.0)), 0.6);
                  // curtains: partial glow
                  float cur = step(0.5, fract(wid * 3.7));
                  lit *= mix(1.0, 0.45 + 0.55 * smoothstep(0.0, 0.25, abs(wx)), cur);
                }
                c = room;
                rough = 0.05; metal = 0.0;
                emis += lc * lit * (shopFloor ? 1.0 : style > 0.5 && style < 1.5 ? 1.1 : 1.9);
                // christmas fairy lights in windows
                if (uXmas > 0.5 && !shopFloor && fract(wid * 29.0) < 0.18 * vLit.a && uNight > 0.3) {
                  vec2 q = vec2(wx, wy) * 9.0; vec2 qi = floor(q);
                  float bulb = smoothstep(0.35, 0.0, length(fract(q) - 0.5)) * step(abs(wy - (sill + wh * 0.93)), 0.06);
                  bulb += smoothstep(0.35, 0.0, length(fract(q) - 0.5)) * step(abs(abs(wx) - ww * 0.47), 0.06);
                  float hue = h21(qi);
                  vec3 bc = hue < 0.33 ? vec3(1.0, 0.2, 0.15) : hue < 0.66 ? vec3(0.2, 1.0, 0.3) : vec3(1.0, 0.75, 0.2);
                  emis += bc * bulb * (0.6 + 0.4 * sin(uTime * 3.0 + hue * 20.0)) * 3.0;
                }
              }
            }
          }
        }
        // weather on surfaces
        float up = vNW.y;
        c *= 1.0 - uWet * (isRoof > 0.5 ? 0.25 : 0.12);
        rough *= mix(1.0, isRoof > 0.5 ? 0.35 : 0.75, uWet);
        float snowAmt = uSnow * smoothstep(0.35, 0.7, up) * (0.8 + 0.2 * vnoise(vWPB.xz * 3.0));
        c = mix(c, vec3(0.92, 0.94, 0.97), snowAmt);
        c = mix(c, vec3(0.75, 0.78, 0.82), uFrost * smoothstep(0.5, 0.9, up) * isRoof * 0.6);
        diffuseColor.rgb = c;
        `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = metal;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += emis * smoothstep(0.0, 0.6, uNight + 0.15) ;');
    });
    return mat;
  }
}
