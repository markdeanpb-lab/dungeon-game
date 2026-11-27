// Hero landmarks fitted to their real footprints: the Cathedral & Abbey Church of St Alban,
// the 15th-century Clock Tower (with a working dial), and towers/spires for parish churches.
import * as THREE from 'three';
import { Buf, face, normalOf, M, R, W } from './buildings.js';
import { obb, hash01, clamp } from './util.js';
import { U, patch } from './env.js';

const C3 = (h) => new THREE.Color(h);

function frameOf(ob, eastward = true) {
  let ax = ob.ux, az = ob.uz;
  if (eastward && ax < 0) { ax = -ax; az = -az; }
  return { cx: ob.cx, cz: ob.cz, ax, az, bx: -az, bz: ax };
}
const P = (F, a, b, y) => [F.cx + F.ax * a + F.bx * b, y, F.cz + F.az * a + F.bz * b];

// wall quad between two ground points, outward away from (ox,oz)
function wall(buf, p1, p2, y0, y1, ox, oz, id, surf, mat, C, K, base) {
  const dx = p2[0] - p1[0], dz = p2[2] - p1[2], L = Math.hypot(dx, dz) || 1;
  let nx = dz / L, nz = -dx / L;
  const mx = (p1[0] + p2[0]) / 2, mz = (p1[2] + p2[2]) / 2;
  if (nx * (mx - ox) + nz * (mz - oz) < 0) { nx = -nx; nz = -nz; }
  const B = [id, surf, L, mat + 0.41];
  face(buf, [[p1[0], y0, p1[2]], [p2[0], y0, p2[2]], [p2[0], y1, p2[2]], [p1[0], y1, p1[2]]], [nx, 0, nz],
    (p) => [Math.hypot(p[0] - p1[0], p[2] - p1[2]), p[1] - base], B, C, K);
}
function prism(buf, F, a0, a1, b0, b1, y0, y1, opt) {
  const c = P(F, (a0 + a1) / 2, (b0 + b1) / 2, 0);
  const q = [P(F, a0, b0, 0), P(F, a1, b0, 0), P(F, a1, b1, 0), P(F, a0, b1, 0)];
  for (let i = 0; i < 4; i++) {
    if (opt.skip && opt.skip[i]) continue;
    wall(buf, q[i], q[(i + 1) % 4], y0, y1, c[0], c[2], opt.id, opt.surf ?? 0, opt.mat, opt.C, opt.K, opt.base);
  }
  if (opt.cap) face(buf, q.map((p) => [p[0], y1, p[2]]), [0, 1, 0], (p) => [p[0], p[2]], [opt.id, 2, 0, R.lead + 0.3], opt.C, opt.capK || C3('#7c8288'));
}
// gabled roof over a box; along: 'a' ridge parallel to a-axis
function gable(buf, F, a0, a1, b0, b1, yE, pitch, along, opt) {
  const t = Math.tan(pitch * Math.PI / 180), o = opt.over ?? 0.4;
  let q1, q2, gab = [];
  if (along === 'a') {
    const hb = (b1 - b0) / 2, bm = (b0 + b1) / 2, yR = yE + hb * t;
    for (const s of [1, -1]) {
      const q = [P(F, a0, bm + s * (hb + o), yE - o * t), P(F, a1, bm + s * (hb + o), yE - o * t), P(F, a1, bm, yR), P(F, a0, bm, yR)];
      const n = normalOf(q[0], q[1], q[2]); face(buf, q, n[1] < 0 ? n.map((v) => -v) : n, (p) => { const rx = p[0] - F.cx, rz = p[2] - F.cz; return [rx * F.ax + rz * F.az, Math.abs(rx * F.bx + rz * F.bz - bm) * 1.4]; }, [opt.id, 1, 0, opt.roof + 0.3], opt.C, opt.roofK);
    }
    for (const [aa, s] of [[a0, -1], [a1, 1]]) if (!(opt.noGable && opt.noGable[s > 0 ? 1 : 0])) gab.push([P(F, aa, b0, yE), P(F, aa, b1, yE), P(F, aa, bm, yR), [F.ax * s, 0, F.az * s]]);
  } else {
    const ha = (a1 - a0) / 2, am = (a0 + a1) / 2, yR = yE + ha * t;
    for (const s of [1, -1]) {
      const q = [P(F, am + s * (ha + o), b0, yE - o * t), P(F, am + s * (ha + o), b1, yE - o * t), P(F, am, b1, yR), P(F, am, b0, yR)];
      const n = normalOf(q[0], q[1], q[2]); face(buf, q, n[1] < 0 ? n.map((v) => -v) : n, (p) => { const rx = p[0] - F.cx, rz = p[2] - F.cz; return [rx * F.bx + rz * F.bz, Math.abs(rx * F.ax + rz * F.az - am) * 1.4]; }, [opt.id, 1, 0, opt.roof + 0.3], opt.C, opt.roofK);
    }
    for (const [bb, s] of [[b0, -1], [b1, 1]]) if (!(opt.noGable && opt.noGable[s > 0 ? 1 : 0])) gab.push([P(F, a0, bb, yE), P(F, a1, bb, yE), P(F, am, bb, yR), [F.bx * s, 0, F.bz * s]]);
  }
  for (const g of gab) face(buf, [g[0], g[1], g[2]], g[3], (p) => [Math.hypot(p[0] - g[0][0], p[2] - g[0][2]), p[1] - opt.base], [opt.id, 4, 1, opt.mat + 0.41], opt.C, opt.K);
}
function crenellate(buf, F, a0, a1, b0, b1, y, opt, step = 1.4) {
  const sides = [[a0, b0, a1, b0], [a1, b0, a1, b1], [a1, b1, a0, b1], [a0, b1, a0, b0]];
  for (const [xa, xb, ya, yb] of sides) {
    const L = Math.hypot(ya - xa, yb - xb); const n = Math.max(2, Math.floor(L / step));
    for (let i = 0; i <= n; i += 2) {
      const t = i / n; const a = xa + (ya - xa) * t, b = xb + (yb - xb) * t;
      const p = P(F, a, b, 0);
      boxW(buf, p[0], y, p[2], 0.7, 0.9, 0.7, Math.atan2(F.az, F.ax), opt);
    }
  }
  // parapet wall
  prism(buf, F, a0, a1, b0, b1, y - 0.9, y, { ...opt, cap: false });
}
function boxW(buf, x, y, z, sx, sy, sz, ang, opt) {
  const F = { cx: x, cz: z, ax: Math.cos(ang), az: Math.sin(ang), bx: -Math.sin(ang), bz: Math.cos(ang) };
  prism(buf, F, -sx / 2, sx / 2, -sz / 2, sz / 2, y, y + sy, { ...opt, cap: true, capK: opt.K });
}

export function slicePoly(pts, F, t) {
  let mn = 1e9, mx = -1e9;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    const ap = (p[0] - F.cx) * F.ax + (p[1] - F.cz) * F.az, aq = (q[0] - F.cx) * F.ax + (q[1] - F.cz) * F.az;
    if ((ap - t) * (aq - t) > 0 || ap === aq) continue;
    const s = (t - ap) / (aq - ap);
    const bp = (p[0] - F.cx) * F.bx + (p[1] - F.cz) * F.bz, bq = (q[0] - F.cx) * F.bx + (q[1] - F.cz) * F.bz;
    const b = bp + (bq - bp) * s;
    mn = Math.min(mn, b); mx = Math.max(mx, b);
  }
  return mn < mx ? [mn, mx] : null;
}

export class Landmarks {
  constructor(world, buildings) { this.world = world; this.B = buildings; this.dyn = []; }

  build(material) {
    const buf = new Buf(); const w = this.world;
    this.info = {};
    for (const b of this.B.list) {
      if (b.cat === 'cathedral') this.cathedral(buf, b);
      else if (b.cat === 'clocktower') this.clockTower(buf, b);
      else if (b.cat === 'church' && b.area > 140) this.churchTower(buf, b);
    }
    const mesh = new THREE.Mesh(buf.build(), material);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.name = 'landmarks';
    return [mesh, ...this.dyn.map((d) => d.obj)];
  }

  groundOf(pts) {
    let mn = 1e9, s = 0;
    for (const p of pts) { const h = this.world.heightAt(p[0], p[1]); mn = Math.min(mn, h); s += h; }
    return { base: mn - 0.6, ground: Math.max(mn, s / pts.length - 0.5) };
  }

  cathedral(buf, b) {
    const ob = obb(b.pts), F = frameOf(ob, true), id = b.id;
    const { base, ground: g } = this.groundOf(b.pts);
    b.base = base; b.top = g + 21;
    // width profile along the building to find the crossing & transepts
    const prof = [];
    for (let t = -ob.hl + 1; t < ob.hl - 1; t += 1) { const s = slicePoly(b.pts, F, t); if (s) prof.push([t, s[0], s[1]]); }
    const widths = prof.map((p) => p[2] - p[1]).sort((x, y) => x - y);
    const med = widths[Math.floor(widths.length * 0.5)] || 20;
    let best = null;
    let run = null;
    for (const p of prof) {
      if (p[2] - p[1] > med * 1.45) { if (!run) run = { t0: p[0], t1: p[0], b0: p[1], b1: p[2] }; run.t1 = p[0]; run.b0 = Math.min(run.b0, p[1]); run.b1 = Math.max(run.b1, p[2]); }
      else if (run) { if (!best || run.t1 - run.t0 > best.t1 - best.t0) best = run; run = null; }
    }
    if (run && (!best || run.t1 - run.t0 > best.t1 - best.t0)) best = run;
    const aW = -ob.hl, aE = ob.hl;
    const cw = clamp(med * 0.3, 5.5, 8);
    const tc = best ? (best.t0 + best.t1) / 2 : aW + (aE - aW) * 0.53;
    const tb0 = best ? best.b0 : -cw * 3.2, tb1 = best ? best.b1 : cw * 3.2;
    const bc = best ? 0 : 0;
    const flint = C3('#7b766b'), stone = C3('#c4b9a2'), roman = C3('#9c5c45'), lead = C3('#80868c');
    const Cw = [10, 60, W.church, g - base];
    const o = { id, mat: M.flint, C: Cw, K: flint, base, roof: R.lead, roofK: lead };
    // 1. aisles & chapels: the real footprint, 11m
    const pts = b.pts, n = pts.length;
    for (let i = 0; i < n; i++) {
      const p1 = [pts[i][0], 0, pts[i][1]], p2 = [pts[(i + 1) % n][0], 0, pts[(i + 1) % n][1]];
      wall(buf, p1, p2, base, g + 11, ob.cx, ob.cz, id, 0, M.flint, Cw, flint, base);
    }
    face(buf, pts.map((p) => [p[0], g + 11, p[1]]), [0, 1, 0], (p) => [p[0], p[2]], [id, 2, 0, R.lead + 0.3], Cw, lead);
    const nH = 20.5;
    // 2. nave (west of crossing) — Norman & Early English, longest medieval nave in England
    prism(buf, F, aW + 0.3, tc - cw, -cw, cw, g + 10, g + nH, { ...o, skip: [false, true, false, false] });
    gable(buf, F, aW + 0.3, tc - cw, -cw, cw, g + nH, 42, 'a', { ...o, noGable: [false, true] });
    // west front turrets
    for (const s of [-1, 1]) { const p = P(F, aW + 1.2, s * (cw + 0.6), 0); boxW(buf, p[0], g, p[2], 2.6, nH + 7, 2.6, Math.atan2(F.az, F.ax), { ...o, mat: M.stone, K: stone }); }
    // 3. transepts
    prism(buf, F, tc - cw, tc + cw, tb0 + 0.3, tb1 - 0.3, g + 10, g + nH, { ...o, skip: [true, false, true, false] });
    gable(buf, F, tc - cw, tc + cw, tb0 + 0.3, tb1 - 0.3, g + nH, 45, 'b', o);
    // 4. presbytery / choir
    const aP = tc + cw + (aE - tc - cw) * 0.5;
    prism(buf, F, tc + cw, aP, -cw, cw, g + 10, g + nH, { ...o, skip: [false, false, false, true] });
    gable(buf, F, tc + cw, aP, -cw, cw, g + nH, 42, 'a', { ...o, noGable: [true, false] });
    // 5. retrochoir + Lady Chapel
    prism(buf, F, aP, aE - 0.5, -cw * 0.85, cw * 0.85, g + 6, g + 13.5, o);
    gable(buf, F, aP, aE - 0.5, -cw * 0.85, cw * 0.85, g + 13.5, 40, 'a', o);
    // 6. the great Norman crossing tower, built of Roman brick salvaged from Verulamium
    const th = cw + 0.8, tTop = g + 44.5;
    const Ct = [9.5, tTop - base + 2, W.church, g - base];
    const ot = { id, mat: M.brick, C: Ct, K: roman, base, roof: R.lead, roofK: lead };
    prism(buf, F, tc - th, tc + th, -th, th, g + nH - 2, tTop - 1, { ...ot, cap: true });
    // pilaster strips / stage string courses
    for (const y of [g + 27, g + 36]) prism(buf, F, tc - th - 0.15, tc + th + 0.15, -th - 0.15, th + 0.15, y, y + 0.35, { ...ot, mat: M.stone, K: stone, cap: true, capK: stone });
    crenellate(buf, F, tc - th, tc + th, -th, th, tTop, { ...ot, mat: M.brick, K: roman }, 1.3);
    for (const sa of [-1, 1]) for (const sb of [-1, 1]) { const p = P(F, tc + sa * (th - 0.6), sb * (th - 0.6), 0); boxW(buf, p[0], tTop - 1, p[2], 1.8, 3.6, 1.8, Math.atan2(F.az, F.ax), ot); }
    // low lead pyramid + flagpole
    const cpk = P(F, tc, 0, tTop + 2.4);
    const c4 = [P(F, tc - th + 0.8, -th + 0.8, tTop - 0.9), P(F, tc + th - 0.8, -th + 0.8, tTop - 0.9), P(F, tc + th - 0.8, th - 0.8, tTop - 0.9), P(F, tc - th + 0.8, th - 0.8, tTop - 0.9)];
    for (let i = 0; i < 4; i++) { const q = [c4[i], c4[(i + 1) % 4], cpk]; const nn = normalOf(q[0], q[1], q[2]); face(buf, q, nn[1] < 0 ? nn.map((v) => -v) : nn, (p) => [p[0], p[2]], [id, 1, 0, R.lead + 0.3], Ct, lead); }
    this.flag(cpk[0], cpk[1], cpk[2]);
    this.info.cathedral = { x: P(F, tc, 0, 0)[0], z: P(F, tc, 0, 0)[2], top: tTop, F, tc, aW, aE };
  }

  clockTower(buf, b) {
    const ob = obb(b.pts), F = frameOf(ob, false), id = b.id;
    const { base, ground: g } = this.groundOf(b.pts);
    const ha = Math.max(ob.hl, 2.6), hb = Math.max(ob.hw, 2.6);
    const top = g + 19.5;
    b.base = base; b.top = top;
    const flint = C3('#77726a'), stone = C3('#c9bea6'), lead = C3('#80868c');
    const C = [4.6, top - base, W.church, g - base];
    const o = { id, mat: M.flint, C, K: flint, base, roof: R.lead, roofK: lead };
    prism(buf, F, -ha, ha, -hb, hb, base, top - 0.9, { ...o, cap: true });
    for (const y of [g + 5, g + 10, g + 14.6]) prism(buf, F, -ha - 0.12, ha + 0.12, -hb - 0.12, hb + 0.12, y, y + 0.3, { ...o, mat: M.stone, K: stone, cap: true, capK: stone });
    crenellate(buf, F, -ha, ha, -hb, hb, top, { ...o, mat: M.stone, K: stone }, 1.1);
    // octagonal-ish stair turret at a corner, rising above the battlements
    const tp = P(F, ha - 0.6, hb - 0.6, 0);
    boxW(buf, tp[0], g, tp[2], 2.2, top + 3.2 - g, 2.2, Math.atan2(F.az, F.ax) + Math.PI / 4, { ...o, mat: M.flint });
    crenellate(buf, { cx: tp[0], cz: tp[2], ax: Math.cos(0.785 + Math.atan2(F.az, F.ax)), az: Math.sin(0.785 + Math.atan2(F.az, F.ax)), bx: -Math.sin(0.785 + Math.atan2(F.az, F.ax)), bz: Math.cos(0.785 + Math.atan2(F.az, F.ax)) }, -1.15, 1.15, -1.15, 1.15, top + 4.0, { ...o, mat: M.stone, K: stone }, 0.8);
    // clock dials on two faces
    for (const s of [-1, 1]) {
      const c = P(F, 0, s * (hb + 0.06), g + 12.6);
      this.clockDial(c, [F.bx * s, 0, F.bz * s], 1.15);
    }
    this.info.clock = { x: ob.cx, z: ob.cz, top };
  }

  churchTower(buf, b) {
    const ob = obb(b.pts), id = b.id;
    let F = frameOf(ob, true);
    const { base, ground: g } = this.groundOf(b.pts);
    const r = hash01(b.id * 13 + 1);
    const s = clamp(ob.hw * 0.75, 2.6, 4.2);
    const aT = -ob.hl + s; // west end
    const h = clamp(14 + Math.sqrt(b.area) * 0.35, 16, 28);
    const flint = b.style?.wall || C3('#77726a');
    const C = [6, h + 10, W.church, g - base];
    const o = { id, mat: b.style?.mat || M.flint, C, K: flint, base, roof: R.lead, roofK: C3('#80868c') };
    prism(buf, F, aT - s, aT + s, -s, s, base, g + h, { ...o, cap: true });
    if (r < 0.45) {
      // Hertfordshire spike: slender lead needle spire on the tower
      const pk = P(F, aT, 0, g + h + s * 2.6);
      const c4 = [P(F, aT - s * 0.55, -s * 0.55, g + h), P(F, aT + s * 0.55, -s * 0.55, g + h), P(F, aT + s * 0.55, s * 0.55, g + h), P(F, aT - s * 0.55, s * 0.55, g + h)];
      for (let i = 0; i < 4; i++) { const q = [c4[i], c4[(i + 1) % 4], pk]; const nn = normalOf(q[0], q[1], q[2]); face(buf, q, nn[1] < 0 ? nn.map((v) => -v) : nn, (p) => [p[0], p[2]], [id, 1, 0, R.lead + 0.3], C, C3('#80868c')); }
    }
    crenellate(buf, F, aT - s, aT + s, -s, s, g + h + 0.9, { ...o }, 1.1);
  }

  clockDial(c, n, r) {
    const g = new THREE.Group();
    const dial = new THREE.Mesh(new THREE.CircleGeometry(r, 40), patch(new THREE.MeshStandardMaterial({ color: 0x1c2430, roughness: 0.6, emissive: 0x000000 })));
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.98, r * 1.08, 40), patch(new THREE.MeshStandardMaterial({ color: 0xc9a54a, metalness: 0.9, roughness: 0.3 })));
    ring.position.z = 0.01;
    g.add(dial, ring);
    const tickM = patch(new THREE.MeshStandardMaterial({ color: 0xd8b85a, metalness: 0.9, roughness: 0.35 }));
    for (let i = 0; i < 12; i++) { const t = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 0.22), tickM); const a = i / 12 * Math.PI * 2; t.position.set(Math.sin(a) * r * 0.82, Math.cos(a) * r * 0.82, 0.02); t.rotation.z = -a; g.add(t); }
    const handM = patch(new THREE.MeshStandardMaterial({ color: 0xe0c060, metalness: 0.9, roughness: 0.3 }));
    const hh = new THREE.Mesh(new THREE.PlaneGeometry(0.09, r * 0.55), handM); hh.geometry.translate(0, r * 0.25, 0); hh.position.z = 0.03;
    const mh = new THREE.Mesh(new THREE.PlaneGeometry(0.06, r * 0.82), handM); mh.geometry.translate(0, r * 0.38, 0); mh.position.z = 0.04;
    g.add(hh, mh);
    g.position.set(c[0], c[1], c[2]);
    g.lookAt(c[0] + n[0], c[1], c[2] + n[2]);
    this.dyn.push({ obj: g, update: (min) => { hh.rotation.z = -((min / 60) % 12) / 12 * Math.PI * 2; mh.rotation.z = -(min % 60) / 60 * Math.PI * 2; dial.material.emissive.setRGB(0.25, 0.22, 0.15).multiplyScalar(U.uNight.value * 0.7); } });
  }

  flag(x, y, z) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 7, 6), patch(new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.5 })));
    pole.position.set(x, y + 3.5, z);
    // flag of St Alban: gold saltire on blue
    const fg = new THREE.PlaneGeometry(3.2, 2, 16, 6); fg.translate(1.6, 0, 0);
    const fm = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, color: 0xffffff });
    patch(fm, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind; varying vec2 vFuv;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFuv = uv; float wv = length(uWind);
        float k = position.x / 3.2;
        transformed.z += sin(position.x * 2.2 - uTime * (4.0 + wv)) * 0.35 * k;
        transformed.y += sin(position.x * 1.3 - uTime * 3.0) * 0.12 * k - k * k * max(0.0, 3.0 - wv) * 0.4;`);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vFuv;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 q = vFuv - 0.5; q.x *= 1.6;
        float s = min(abs(q.x - q.y), abs(q.x + q.y));
        diffuseColor.rgb = s < 0.11 ? vec3(0.85, 0.62, 0.05) : vec3(0.02, 0.07, 0.3);`);
    });
    const fl = new THREE.Mesh(fg, fm); fl.position.set(x, y + 6.0, z);
    const grp = new THREE.Group(); grp.add(pole, fl);
    this.dyn.push({ obj: grp, update: () => { const w = U.uWind.value; fl.rotation.y = Math.atan2(w.y, -w.x) * 0 + Math.atan2(-w.y, w.x); } });
  }

  update(simMin) { for (const d of this.dyn) d.update(simMin); }
}
