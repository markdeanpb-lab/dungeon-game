// Wildlife: waterfowl on Verulamium Lake, gulls, jackdaws round the Abbey tower, red kites,
// market pigeons and (after dark) urban foxes.
import * as THREE from 'three';
import { U, patch } from './env.js';
import { rng, pointInPoly, polyCentroid, clamp } from './util.js';
import { mergeGeos } from './roads.js';

function tag(g, part) { const n = g.attributes.position.count; g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1)); return g; }
function mergeP(list) { const g = mergeGeos(list); const arr = []; for (const x of list) arr.push(...x.attributes.part.array); g.setAttribute('part', new THREE.Float32BufferAttribute(arr, 1)); return g; }
const B = (w, h, d, x, y, z, part, rz = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rz) g.rotateZ(rz); g.translate(x, y, z); return tag(g, part); };

// swimmer: facing +x. parts 0 body, 1 neck/head, 2 bill
function swimmerGeo() {
  return mergeP([B(0.5, 0.2, 0.26, 0, 0.08, 0, 0), B(0.2, 0.14, 0.2, -0.2, 0.14, 0, 0), B(0.07, 0.3, 0.07, 0.22, 0.28, 0, 1, -0.25), B(0.14, 0.09, 0.09, 0.28, 0.44, 0, 1), B(0.09, 0.035, 0.05, 0.38, 0.43, 0, 2)]);
}
// flier: wings are part 3 (left z<0) and 4 (right)
function flierGeo(span, body) {
  const wl = new THREE.PlaneGeometry(body * 0.7, span / 2, 1, 2); wl.rotateX(-Math.PI / 2); wl.translate(0, 0, -span / 4);
  const wr = new THREE.PlaneGeometry(body * 0.7, span / 2, 1, 2); wr.rotateX(-Math.PI / 2); wr.translate(0, 0, span / 4);
  const tail = new THREE.PlaneGeometry(body * 0.5, body * 0.35); tail.rotateX(-Math.PI / 2); tail.translate(-body * 0.6, 0, 0);
  return mergeP([B(body, body * 0.22, body * 0.22, 0, 0, 0, 0), B(body * 0.22, body * 0.2, body * 0.2, body * 0.55, 0.02, 0, 1), tag(wl, 3), tag(wr, 4), tag(tail, 0)]);
}
function foxGeo() {
  return mergeP([B(0.7, 0.26, 0.22, 0, 0.42, 0, 0), B(0.22, 0.2, 0.18, 0.42, 0.52, 0, 0), B(0.16, 0.08, 0.08, 0.58, 0.48, 0, 2), B(0.5, 0.12, 0.12, -0.55, 0.42, 0, 1, 0.5),
    B(0.06, 0.3, 0.06, 0.25, 0.15, -0.08, 2), B(0.06, 0.3, 0.06, 0.25, 0.15, 0.08, 2), B(0.06, 0.3, 0.06, -0.25, 0.15, -0.08, 2), B(0.06, 0.3, 0.06, -0.25, 0.15, 0.08, 2)]);
}

function animalMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.8, side: THREE.DoubleSide });
  patch(m, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float part; attribute vec3 aCa; attribute vec3 aCb; attribute vec2 aFl; varying vec3 vAC; uniform float uTime;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      if (part > 2.5) { float side = part < 3.5 ? -1.0 : 1.0; float a = sin(uTime * aFl.x + aFl.y) * 0.75 * step(0.01, aFl.x);
        float r = transformed.z; transformed.y += abs(r) * sin(a) ; transformed.z = r * cos(a); }
      vAC = part < 0.5 || part > 2.5 ? aCa : part < 1.5 ? aCb : vec3(0.85, 0.55, 0.1);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAC;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vAC;');
  });
  return m;
}

const SPECIES = {
  swan: { a: '#e8e6df', b: '#e8e6df', s: 1.9, n: 8 },
  goose: { a: '#6b5a48', b: '#151515', s: 1.5, n: 18 },
  mallard: { a: '#6e5d4a', b: '#1d4a2a', s: 0.95, n: 26 },
  coot: { a: '#1c1c1e', b: '#1c1c1e', s: 0.8, n: 10 },
  moorhen: { a: '#2a2a2e', b: '#2a2a2e', s: 0.7, n: 6 },
};

class InstSet {
  constructor(scene, geo, mat, n) {
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    for (const [k, s] of [['aCa', 3], ['aCb', 3], ['aFl', 2]]) { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * s), s); geo.setAttribute(k, a); this[k] = a; }
    this.mesh.frustumCulled = false; this.mesh.castShadow = true; this.mesh.count = 0; scene.add(this.mesh); this.mesh.name = 'wildlife';
    this.o = new THREE.Object3D(); this.n = 0;
  }
  begin() { this.n = 0; }
  add(x, y, z, yaw, pitch, roll, s, ca, cb, flap, ph) {
    const o = this.o; o.position.set(x, y, z); o.rotation.set(roll, yaw, pitch, 'YXZ'); o.scale.setScalar(s); o.updateMatrix();
    this.mesh.setMatrixAt(this.n, o.matrix);
    this.aCa.setXYZ(this.n, ca.r, ca.g, ca.b); this.aCb.setXYZ(this.n, cb.r, cb.g, cb.b); this.aFl.setXY(this.n, flap, ph);
    this.n++;
  }
  end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; this.aCa.needsUpdate = this.aCb.needsUpdate = this.aFl.needsUpdate = true; }
}

export class Wildlife {
  constructor(app) {
    this.app = app; const scene = app.scene; const R = this.R = rng(321);
    const mat = animalMat();
    this.sw = new InstSet(scene, swimmerGeo(), mat, 120);
    this.fl = new InstSet(scene, flierGeo(1, 0.35), mat, 260);
    this.fx = new InstSet(scene, foxGeo(), mat, 40);
    this.birds = [];
    const lake = app.water.lakes.find((l) => /Verulamium/.test(l.name || '')) || app.water.lakes.sort((a, b) => b.pts.length - a.pts.length)[0];
    this.lake = lake;
    if (lake) {
      const c = polyCentroid(lake.pts);
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of lake.pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      this.lb = [x0, z0, x1, z1];
      for (const [k, sp] of Object.entries(SPECIES)) for (let i = 0; i < sp.n; i++) {
        const p = this.randInLake(); if (!p) continue;
        const onBank = k === 'goose' && R() < 0.4;
        this.birds.push({ k, x: p[0], z: p[1], yaw: R() * 6.28, tx: p[0], tz: p[1], v: 0, sp, bank: onBank, flock: Math.floor(R() * 4), t: R() * 10, ca: new THREE.Color(sp.a), cb: new THREE.Color(sp.b) });
      }
      // geese grazing on the grass beside the lake
      for (const b of this.birds) if (b.bank) { const q = this.bankPoint(); if (q) { b.x = q[0]; b.z = q[1]; b.tx = q[0]; b.tz = q[1]; } }
    }
    // fliers: gulls over the lake, jackdaws round the cathedral tower, red kites over the town, pigeons in Market Place
    this.fliers = [];
    const cath = app.landmarks.info.cathedral, ct = app.landmarks.info.clock;
    if (lake) for (let i = 0; i < 14; i++) this.fliers.push({ k: 'gull', cx: (this.lb[0] + this.lb[2]) / 2, cz: (this.lb[1] + this.lb[3]) / 2, r: 30 + R() * 70, h: 8 + R() * 20, w: 0.12 + R() * 0.1, ph: R() * 6.28, s: 1.05, ca: new THREE.Color('#e9ecee'), cb: new THREE.Color('#f2f2f2'), flap: 7 });
    if (cath) for (let i = 0; i < 26; i++) this.fliers.push({ k: 'jackdaw', cx: cath.x, cz: cath.z, base: cath.top, r: 12 + R() * 30, h: R() * 18 - 6, w: (0.25 + R() * 0.25) * (R() < 0.5 ? 1 : -1), ph: R() * 6.28, s: 0.75, ca: new THREE.Color('#141416'), cb: new THREE.Color('#3a3a3e'), flap: 13 });
    for (let i = 0; i < 4; i++) this.fliers.push({ k: 'kite', cx: (R() - 0.3) * 1600, cz: (R() - 0.5) * 1600, r: 60 + R() * 90, h: 90 + R() * 80, w: 0.05 + R() * 0.03, ph: R() * 6.28, s: 1.65, ca: new THREE.Color('#7a3a1e'), cb: new THREE.Color('#b0a89a'), flap: 0, drift: [R() - 0.5, R() - 0.5] });
    // pigeons
    this.pigeons = [];
    const mk = app.sim.marketNodes;
    const spots = [...(ct ? [[ct.x + 6, ct.z + 3]] : []), ...mk.slice(0, 6).map((n) => [n.x + 5, n.z + 2])];
    for (const s of spots) for (let i = 0; i < 9; i++) this.pigeons.push({ hx: s[0] + (R() - 0.5) * 6, hz: s[1] + (R() - 0.5) * 6, x: 0, z: 0, y: 0, air: 0, t: R() * 20, yaw: R() * 6.28 });
    for (const p of this.pigeons) { p.x = p.hx; p.z = p.hz; }
    // foxes
    this.foxes = [];
    this.foxCol = new THREE.Color('#b4501e'); this.foxCol2 = new THREE.Color('#e9e2d6');
  }
  randInLake() {
    const l = this.lake, R = this.R;
    for (let k = 0; k < 40; k++) {
      const x = this.lb[0] + R() * (this.lb[2] - this.lb[0]), z = this.lb[1] + R() * (this.lb[3] - this.lb[1]);
      if (!pointInPoly(x, z, l.pts)) continue;
      if (l.holes.some((h) => h.length > 2 && pointInPoly(x, z, h))) continue;
      // keep off the very edge
      let ok = true; for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if (!pointInPoly(x + dx, z + dz, l.pts)) { ok = false; break; }
      if (ok) return [x, z];
    }
    return null;
  }
  bankPoint() {
    const l = this.lake, R = this.R;
    for (let k = 0; k < 30; k++) {
      const p = l.pts[Math.floor(R() * l.pts.length)]; const c = polyCentroid(l.pts);
      const dx = p[0] - c[0], dz = p[1] - c[1], L = Math.hypot(dx, dz) || 1; const d = 4 + R() * 14;
      const x = p[0] + dx / L * d, z = p[1] + dz / L * d;
      if (!pointInPoly(x, z, l.pts) && !this.app.buildings.at(x, z)) return [x, z];
    }
    return null;
  }

  update(dt, simDt) {
    const app = this.app, R = this.R, w = app.world, t = app.realT;
    const sdt = Math.min(simDt, 2);
    const night = U.uNight.value;
    // waterfowl
    this.sw.begin();
    if (this.lake) {
      const lvl = this.lake.lvl;
      for (const b of this.birds) {
        b.t -= sdt;
        if (b.t <= 0) {
          b.t = 4 + R() * 20;
          if (b.bank) { const q = this.bankPoint(); if (q && Math.hypot(q[0] - b.x, q[1] - b.z) < 40) { b.tx = q[0]; b.tz = q[1]; } }
          else { const q = R() < 0.6 ? [b.x + (R() - 0.5) * 18, b.z + (R() - 0.5) * 18] : this.randInLake(); if (q && pointInPoly(q[0], q[1], this.lake.pts) && !this.lake.holes.some((h) => h.length > 2 && pointInPoly(q[0], q[1], h))) { b.tx = q[0]; b.tz = q[1]; } }
        }
        const dx = b.tx - b.x, dz = b.tz - b.z, d = Math.hypot(dx, dz);
        const sp = (b.bank ? 0.25 : 0.35) * (b.k === 'swan' ? 1.2 : 1);
        if (d > 0.3) { b.x += dx / d * sp * sdt; b.z += dz / d * sp * sdt; const yaw = Math.atan2(-dz, dx); let dy = yaw - b.yaw; while (dy > Math.PI) dy -= 6.283; while (dy < -Math.PI) dy += 6.283; b.yaw += dy * Math.min(1, sdt * 2); }
        const y = b.bank ? w.heightAt(b.x, b.z) + 0.05 : lvl - 0.04 + Math.sin(t * 1.3 + b.x) * 0.015;
        const peck = b.bank && d < 0.3 ? Math.max(0, Math.sin(t * 2 + b.x)) * 0.6 : 0;
        this.sw.add(b.x, y, b.z, b.yaw, -peck, 0, b.sp.s * (b.k === 'goose' && b.bank ? 1.05 : 1), b.ca, b.cb, 0, 0);
      }
    }
    this.sw.end();
    // fliers
    this.fl.begin();
    const dayish = 1 - night;
    for (const f of this.fliers) {
      if (f.k === 'jackdaw' && night > 0.7) continue;
      if (f.k === 'kite' && night > 0.3) continue;
      f.ph += f.w * dt * (f.k === 'kite' ? 1 : 1.2);
      if (f.drift) { f.cx += f.drift[0] * dt * 0.8; f.cz += f.drift[1] * dt * 0.8; if (Math.abs(f.cx) > 1800 || Math.abs(f.cz) > 1500) { f.drift[0] *= -1; f.drift[1] *= -1; } }
      const wob = Math.sin(f.ph * 2.3) * f.r * 0.15;
      const x = f.cx + Math.cos(f.ph) * (f.r + wob), z = f.cz + Math.sin(f.ph) * (f.r + wob);
      const gy = f.base !== undefined ? f.base + f.h + Math.sin(f.ph * 1.7) * 4 : w.heightAt(f.cx, f.cz) + f.h + Math.sin(f.ph * 0.7) * 3;
      const yaw = Math.atan2(-Math.cos(f.ph) * Math.sign(f.w), -Math.sin(f.ph) * Math.sign(f.w)) + 0;
      const bank = f.k === 'kite' ? 0.35 * Math.sign(f.w) : 0.25 * Math.sign(f.w);
      const glide = f.k === 'gull' && Math.sin(f.ph * 3) > 0.3 ? 0 : f.flap;
      this.fl.add(x, gy, z, yaw, 0, bank, f.s, f.ca, f.cb, glide, f.ph * 5);
    }
    // pigeons: peck about; scatter when people come close
    const peds = app.sim.peds;
    for (const p of this.pigeons) {
      p.t -= sdt;
      if (p.air > 0) {
        p.air -= dt; const k = p.air;
        p.x += Math.cos(p.yaw) * 4 * dt; p.z -= Math.sin(p.yaw) * 4 * dt; p.y = Math.sin(clamp(k / 3, 0, 1) * Math.PI) * 5;
        if (p.air <= 0) { p.x = p.hx + (R() - 0.5) * 5; p.z = p.hz + (R() - 0.5) * 5; p.y = 0; }
      } else if (p.t <= 0) {
        p.t = 1 + R() * 4; p.yaw += (R() - 0.5) * 2; p.x += Math.cos(p.yaw) * 0.3; p.z -= Math.sin(p.yaw) * 0.3;
        if (Math.hypot(p.x - p.hx, p.z - p.hz) > 5) p.yaw = Math.atan2(-(p.hz - p.z), p.hx - p.x);
        for (let i = 0; i < 40 && i < peds.length; i++) {
          const a = peds[(i * 37 + Math.floor(t * 10)) % peds.length];
          if (a.alive && Math.abs(a.x - p.x) < 2.5 && Math.abs(a.z - p.z) < 2.5) { p.air = 3; p.yaw = R() * 6.28; break; }
        }
      }
      if (night > 0.7) continue;
      const gy = w.heightAt(p.x, p.z) + 0.12 + p.y;
      this.fl.add(p.x, gy, p.z, p.yaw, p.air > 0 ? 0 : Math.max(0, Math.sin(t * 6 + p.hx)) * 0.4, 0, 0.55, new THREE.Color('#6d717a'), new THREE.Color('#4b5560'), p.air > 0 ? 16 : 0, p.hx);
    }
    this.fl.end();
    // foxes after dark, trotting along quiet streets
    this.fx.begin();
    if (night > 0.6) {
      while (this.foxes.length < 18) {
        const cand = app.net.nodes[Math.floor(R() * app.net.nodes.length)];
        if (!cand.fadj.length || app.net.footComp[cand.i] !== app.net.mainFoot) continue;
        this.foxes.push({ n: cand, path: null, pi: 0, s: 0, x: cand.x, z: cand.z, yaw: 0, life: 200 + R() * 400 });
      }
    } else this.foxes.length = 0;
    const o = [0, 0, 0, 0];
    for (const f of this.foxes) {
      f.life -= sdt;
      if (!f.path || f.pi >= f.path.length) {
        const nb = f.n.fadj[Math.floor(R() * f.n.fadj.length)];
        f.path = [{ e: nb.e, dir: nb.dir }]; f.pi = 0; f.s = 0; f.n = app.net.nodes[nb.to];
      }
      const seg = f.path[f.pi]; f.s += 2.2 * sdt;
      if (f.s > seg.e.len) { f.pi++; continue; }
      app.net.posOn(seg.e, seg.dir, f.s, o);
      const off = seg.e.car ? seg.e.width / 2 + 0.6 : 0.3;
      f.x = o[0] + o[3] * off; f.z = o[1] - o[2] * off; f.yaw = Math.atan2(-o[3], o[2]);
      this.fx.add(f.x, w.heightAt(f.x, f.z) + 0.1, f.z, f.yaw, 0, 0, 1, this.foxCol, this.foxCol2, 0, 0);
    }
    this.foxes = this.foxes.filter((f) => f.life > 0);
    this.fx.end();
  }
}
