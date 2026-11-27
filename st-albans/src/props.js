// Street furniture: LED street lamps & light pools, traffic signals, zebra crossings with Belisha beacons,
// pillar boxes, K6 telephone kiosks, benches, bus stops, the charter market, Christmas lights.
import * as THREE from 'three';
import { U, patch, GLSL_NOISE } from './env.js';
import { mergeGeos } from './roads.js';
import { hash01, rng, resample, clamp } from './util.js';

function inst(scene, geo, mat, list, place, opts = {}) {
  if (!list.length) return null;
  const m = new THREE.InstancedMesh(geo, mat, list.length);
  const o = new THREE.Object3D();
  list.forEach((it, i) => { place(o, it, i); o.updateMatrix(); m.setMatrixAt(i, o.matrix); });
  m.castShadow = opts.shadow ?? true; m.receiveShadow = true; m.name = opts.name || 'props';
  m.frustumCulled = false;
  scene.add(m);
  return m;
}
const std = (c, r = 0.6, mtl = 0.2, extra = {}) => patch(new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: mtl, ...extra }));

export class Props {
  constructor(app) { this.app = app; this.dyn = []; }

  build() {
    const app = this.app, scene = app.scene, w = app.world;
    // ---------- street lamps
    const lamps = app.roadB.lamps;
    this.lamps = lamps;
    const pole = new THREE.CylinderGeometry(0.06, 0.09, 1, 6); pole.translate(0, 0.5, 0);
    const lampPole = inst(scene, pole, std(0x4a4f52, 0.5, 0.6), lamps, (o, l) => { o.position.set(l.x, l.y, l.z); o.scale.set(1, l.big ? 8 : 6, 1); o.rotation.set(0, 0, 0); }, { name: 'lamps' });
    const head = new THREE.BoxGeometry(0.7, 0.12, 0.28); head.translate(0.35, 0, 0);
    const headMat = new THREE.MeshStandardMaterial({ color: 0x55595c, roughness: 0.4, metalness: 0.5 });
    patch(headMat, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLy;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLy = position.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uNight; varying float vLy;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.92, 0.8) * (vLy < -0.05 ? 5.0 : 0.3) * smoothstep(0.3, 0.6, uNight);');
    });
    inst(scene, head, headMat, lamps, (o, l) => { o.position.set(l.x, l.y + (l.big ? 8 : 6), l.z); o.rotation.set(0, Math.atan2(-l.dz, l.dx), 0); o.scale.set(1, 1, 1); }, { name: 'lamps', shadow: false });
    // light pools on the ground
    const pool = new THREE.PlaneGeometry(1, 1); pool.rotateX(-Math.PI / 2);
    const poolMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      uniforms: { uNight: U.uNight, uWet: U.uWet, uCol: { value: new THREE.Color(1.0, 0.86, 0.68) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float uNight; uniform float uWet; uniform vec3 uCol;
        void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 3.0) * smoothstep(0.3, 0.7, uNight) * (0.13 + uWet * 0.12);
          if (a < 0.003) discard; gl_FragColor = vec4(uCol * a, 1.0); }`,
    });
    this.pools = inst(scene, pool, poolMat, lamps, (o, l) => { const s = l.big ? 18 : 14; const ox = l.dx * 0.5, oz = l.dz * 0.5; o.position.set(l.x + ox * 0.35, w.heightAt(l.x + ox * 0.35, l.z + oz * 0.35) + 0.25, l.z + oz * 0.35); o.scale.set(s, 1, s); o.rotation.set(0, 0, 0); }, { name: 'lightpools', shadow: false });
    if (this.pools) { this.pools.renderOrder = 3; this.pools.receiveShadow = false; }

    // ---------- traffic signals
    const heads = [];
    for (const sig of app.traffic.signals) {
      const N = sig.N;
      for (const o of N.inn) {
        if (!o.e.car) continue;
        const e = o.e, p = e.pts, n = p.length;
        const a = o.dir === 0 ? p[Math.max(0, n - 2)] : p[Math.min(1, n - 1)], b = o.dir === 0 ? p[n - 1] : p[0];
        const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
        const back = Math.min(N.maxHW + 2, e.len * 0.5);
        const off = e.width / 2 + 0.6;
        const x = N.x - dx / L * back + (dz / L) * off, z = N.z - dz / L * back - (dx / L) * off;
        heads.push({ x, z, y: w.heightAt(x, z) + 0.15, yaw: Math.atan2(dz, -dx), sig, g: sig.pelican ? 0 : (sig.groups.get(e.id * 2 + o.dir) ?? 0) });
      }
    }
    this.heads = heads;
    const sp = new THREE.CylinderGeometry(0.07, 0.07, 3.3, 6); sp.translate(0, 1.65, 0);
    inst(scene, sp, std(0x2b2d2f, 0.5, 0.4), heads, (o, h) => { o.position.set(h.x, h.y, h.z); o.rotation.set(0, 0, 0); }, { name: 'signals' });
    const hb = new THREE.BoxGeometry(0.28, 0.95, 0.3); hb.translate(0, 2.75, 0);
    inst(scene, hb, std(0x151617, 0.6, 0.2), heads, (o, h) => { o.position.set(h.x, h.y, h.z); o.rotation.set(0, h.yaw, 0); }, { name: 'signals' });
    // lamp aspects: 3 per head, colour updated per frame
    const asp = new THREE.SphereGeometry(0.09, 8, 6);
    const aspMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.aspects = new THREE.InstancedMesh(asp, aspMat, Math.max(1, heads.length * 3));
    const o3 = new THREE.Object3D();
    heads.forEach((h, i) => {
      for (let k = 0; k < 3; k++) {
        const fx = Math.cos(h.yaw) * 0.16, fz = -Math.sin(h.yaw) * 0.16;
        o3.position.set(h.x + fx, h.y + 3.05 - k * 0.3, h.z + fz); o3.updateMatrix(); this.aspects.setMatrixAt(i * 3 + k, o3.matrix);
        this.aspects.setColorAt(i * 3 + k, new THREE.Color(0x111111));
      }
    });
    this.aspects.count = heads.length * 3; this.aspects.frustumCulled = false; scene.add(this.aspects);

    // ---------- zebra crossings: stripes + Belisha beacons
    const zebras = app.traffic.crossings.filter((c) => c.zebra);
    const stripes = [], beacons = [];
    for (const c of zebras) {
      const e = c.e; const o = [0, 0, 0, 0]; app.net.posOn(e, 0, c.along, o);
      const ox = o[3], oz = -o[2];
      const yaw = Math.atan2(-o[3], o[2]);
      const n = Math.floor(e.width / 1.0);
      for (let k = 0; k < n; k++) { const t = -e.width / 2 + 0.5 + k * 1.0; stripes.push({ x: o[0] + ox * t, z: o[1] + oz * t, yaw }); }
      for (const s of [1, -1]) { const x = o[0] + ox * (e.width / 2 + 0.5) * s, z = o[1] + oz * (e.width / 2 + 0.5) * s; beacons.push({ x, z, y: w.heightAt(x, z) + 0.15, c }); }
    }
    const sg = new THREE.PlaneGeometry(0.5, 3.0); sg.rotateX(-Math.PI / 2);
    inst(scene, sg, std(0xdedede, 0.7, 0, { polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -10 }), stripes, (o, s) => { o.position.set(s.x, w.heightAt(s.x, s.z) + 0.1, s.z); o.rotation.set(0, s.yaw + Math.PI / 2, 0); }, { name: 'zebra', shadow: false });
    const bp = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8); bp.translate(0, 1.3, 0);
    const bpMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    patch(bpMat, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vYb;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvYb = position.y;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vYb;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mod(floor(vYb / 0.3), 2.0) < 0.5 ? vec3(0.02) : vec3(0.85);');
    });
    inst(scene, bp, bpMat, beacons, (o, b) => { o.position.set(b.x, b.y, b.z); }, { name: 'beacons' });
    const globe = new THREE.SphereGeometry(0.19, 12, 8); globe.translate(0, 2.75, 0);
    const gMat = new THREE.MeshStandardMaterial({ color: 0xffa21a, roughness: 0.3, emissive: 0xff8a00, emissiveIntensity: 1 });
    patch(gMat, (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= step(0.5, fract(uTime * 0.75)) * 3.0 + 0.05;'); });
    inst(scene, globe, gMat, beacons, (o, b) => { o.position.set(b.x, b.y, b.z); }, { name: 'beacons', shadow: false });

    // ---------- POIs: pillar boxes, phone kiosks, benches
    const pois = w.D.pois.map((p) => ({ x: p[0] / 10, z: p[1] / 10, kind: w.s(p[2]), name: w.s(p[3]), b: p[4] }));
    const postboxes = pois.filter((p) => p.kind === 'amenity:post_box');
    const pb = mergeGeos([(() => { const g = new THREE.CylinderGeometry(0.26, 0.26, 1.35, 12); g.translate(0, 0.68, 0); return g; })(), (() => { const g = new THREE.SphereGeometry(0.28, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, 0.4, 1); g.translate(0, 1.36, 0); return g; })()]);
    inst(scene, pb, std(0xb3121a, 0.35, 0.1), postboxes, (o, p) => { o.position.set(p.x, w.heightAt(p.x, p.z), p.z); }, { name: 'postboxes' });
    const phones = pois.filter((p) => p.kind === 'amenity:telephone');
    const kiosk = mergeGeos([(() => { const g = new THREE.BoxGeometry(0.92, 2.4, 0.92); g.translate(0, 1.2, 0); return g; })(), (() => { const g = new THREE.CylinderGeometry(0.1, 0.66, 0.22, 4); g.rotateY(Math.PI / 4); g.translate(0, 2.51, 0); return g; })()]);
    inst(scene, kiosk, std(0xa50f16, 0.35, 0.1), phones, (o, p) => { o.position.set(p.x, w.heightAt(p.x, p.z), p.z); o.rotation.set(0, hash01(p.x * 13) * 6, 0); }, { name: 'kiosks' });
    const benches = pois.filter((p) => p.kind === 'amenity:bench' || p.kind === 'leisure:picnic_table');
    const bench = mergeGeos([(() => { const g = new THREE.BoxGeometry(1.7, 0.06, 0.42); g.translate(0, 0.45, 0); return g; })(), (() => { const g = new THREE.BoxGeometry(1.7, 0.4, 0.05); g.translate(0, 0.7, -0.2); return g; })(), (() => { const g = new THREE.BoxGeometry(0.06, 0.45, 0.4); g.translate(0.75, 0.22, 0); return g; })(), (() => { const g = new THREE.BoxGeometry(0.06, 0.45, 0.4); g.translate(-0.75, 0.22, 0); return g; })()]);
    inst(scene, bench, std(0x5a432e, 0.8, 0), benches, (o, p) => { o.position.set(p.x, w.heightAt(p.x, p.z), p.z); o.rotation.set(0, hash01(p.z * 7) * 6.28, 0); }, { name: 'benches' });

    // ---------- bus stops (pole + flag; shelters on busier roads)
    const seen = new Map();
    for (const bl of app.transit.busLines) for (const s of bl.stops) { const k = Math.round(s.x / 6) + ',' + Math.round(s.z / 6); if (!seen.has(k)) seen.set(k, s); }
    const stops = [...seen.values()];
    this.busStops = stops;
    const flag = mergeGeos([(() => { const g = new THREE.CylinderGeometry(0.04, 0.04, 2.9, 6); g.translate(0, 1.45, 0); return g; })(), (() => { const g = new THREE.BoxGeometry(0.04, 0.45, 0.45); g.translate(0, 2.6, 0.25); return g; })()]);
    inst(scene, flag, std(0xd6d8da, 0.4, 0.3), stops, (o, s) => { o.position.set(s.x, w.heightAt(s.x, s.z), s.z); o.rotation.set(0, hash01(s.x) * 6, 0); }, { name: 'busstops' });
    const shelters = stops.filter((s, i) => hash01(i * 3 + 1) < 0.45);
    const shel = mergeGeos([(() => { const g = new THREE.BoxGeometry(3.2, 0.08, 1.4); g.translate(0, 2.4, 0); return g; })(), (() => { const g = new THREE.BoxGeometry(3.2, 2.2, 0.05); g.translate(0, 1.2, -0.65); return g; })(), (() => { const g = new THREE.BoxGeometry(0.05, 2.2, 1.3); g.translate(1.58, 1.2, 0); return g; })()]);
    inst(scene, shel, std(0x8fa3ad, 0.1, 0.2, { transparent: true, opacity: 0.55 }), shelters, (o, s) => { o.position.set(s.x + 1.6, w.heightAt(s.x + 1.6, s.z), s.z); o.rotation.set(0, hash01(s.z) * 6, 0); }, { name: 'shelters' });

    // ---------- the charter market on St Peter's Street (Wednesdays & Saturdays)
    const stalls = [];
    const R = rng(77);
    for (const e of app.sim.marketEdges) {
      const pts = resample(e.pts, 4.2);
      for (let i = 1; i < pts.length - 1; i++) {
        const dx = pts[i + 1][0] - pts[i - 1][0], dz = pts[i + 1][1] - pts[i - 1][1], L = Math.hypot(dx, dz) || 1;
        for (const sgn of [1, -1]) {
          if (R() < 0.25) continue;
          const off = e.width / 2 + 2.8;
          const x = pts[i][0] + (dz / L) * off * sgn, z = pts[i][1] - (dx / L) * off * sgn;
          if (app.buildings.at(x, z)) continue;
          stalls.push({ x, z, y: w.heightAt(x, z), yaw: Math.atan2(dz, -dx) + (sgn > 0 ? 0 : Math.PI), col: R.pick(['#1f4e8c', '#b02a2a', '#2f6b3a', '#d8b04a', '#6a2f6a', '#e8e6e0']), seq: R() });
        }
      }
    }
    this.stalls = stalls;
    const stallG = mergeGeos([
      (() => { const g = new THREE.BoxGeometry(2.8, 0.9, 1.4); g.translate(0, 0.45, 0); return g; })(),
      (() => { const g = new THREE.BoxGeometry(0.05, 2.3, 0.05); g.translate(1.38, 1.15, 0.68); return g; })(), (() => { const g = new THREE.BoxGeometry(0.05, 2.3, 0.05); g.translate(-1.38, 1.15, 0.68); return g; })(),
      (() => { const g = new THREE.BoxGeometry(0.05, 2.6, 0.05); g.translate(1.38, 1.3, -0.68); return g; })(), (() => { const g = new THREE.BoxGeometry(0.05, 2.6, 0.05); g.translate(-1.38, 1.3, -0.68); return g; })(),
    ]);
    this.stallMesh = inst(scene, stallG, std(0x6b5b48, 0.8, 0), stalls, (o, s) => { o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.yaw, 0); }, { name: 'market' });
    const awn = new THREE.PlaneGeometry(3.0, 1.75, 12, 1); awn.rotateX(-Math.PI / 2 + 0.2); awn.translate(0, 2.45, 0);
    const awnMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide });
    patch(awnMat, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vAuv;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvAuv = uv;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vAuv;').replace('#include <color_fragment>', '#include <color_fragment>\nif (mod(floor(vAuv.x * 8.0), 2.0) < 0.5) diffuseColor.rgb = vec3(0.85, 0.84, 0.8);');
    });
    this.awnMesh = inst(scene, awn, awnMat, stalls, (o, s) => { o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.yaw, 0); }, { name: 'market' });
    if (this.awnMesh) stalls.forEach((s, i) => this.awnMesh.setColorAt(i, new THREE.Color(s.col)));
    const goods = new THREE.BoxGeometry(2.5, 0.25, 1.1); goods.translate(0, 1.02, 0);
    this.goodsMesh = inst(scene, goods, std(0xffffff, 0.9, 0), stalls, (o, s) => { o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.yaw, 0); }, { name: 'market' });
    if (this.goodsMesh) stalls.forEach((s, i) => this.goodsMesh.setColorAt(i, new THREE.Color(R.pick(['#c8442a', '#e8b23a', '#4f8a3a', '#d9d2c0', '#7a3f6a', '#e07a2a', '#8a5a3a']))));

    // ---------- Christmas lights over the town centre streets
    this.xmas(scene);
  }

  xmas(scene) {
    const app = this.app, w = app.world;
    const names = new Set(["St Peter's Street", 'High Street', 'George Street', 'Holywell Hill', 'Chequer Street', 'French Row', 'Market Place', 'Victoria Street', 'Fishpool Street', 'Upper Dagnall Street', 'Heritage Close', 'Catherine Street', 'Spencer Street', 'Lattimore Road']);
    const pos = [], col = [], ph = [];
    const R = rng(25);
    const palette = [[1, 0.82, 0.55], [1, 0.82, 0.55], [1, 0.82, 0.55], [0.6, 0.8, 1], [1, 0.25, 0.2]];
    for (const e of app.net.edges) {
      if (!names.has(e.name) || Math.hypot(e.pts[0][0], e.pts[0][1]) > 900) continue;
      const pts = resample(e.pts, 1);
      const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + 1);
      const style = names.has(e.name) && /Peter|High|Chequer|Market/.test(e.name) ? 0 : 1;
      for (let i = 4; i < pts.length - 4; i += 16) {
        const dx = pts[Math.min(i + 1, pts.length - 1)][0] - pts[i - 1][0], dz = pts[Math.min(i + 1, pts.length - 1)][1] - pts[i - 1][1], L = Math.hypot(dx, dz) || 1;
        const half = e.width / 2 + (e.pave ? 3.2 : 1.8);
        const c = palette[style === 0 ? 0 : Math.floor(R() * palette.length)];
        const y0 = w.heightAt(pts[i][0], pts[i][1]) + 6.2;
        const n = Math.floor(half * 2 / 0.35);
        for (let k = 0; k <= n; k++) {
          const t = k / n; const s = -half + t * half * 2;
          const x = pts[i][0] + (dz / L) * s, z = pts[i][1] - (dx / L) * s;
          const sag = Math.sin(t * Math.PI) * 1.0;
          pos.push(x, y0 - sag, z); col.push(...c); ph.push(R() * 6.28);
        }
        // pendant drops along the centre on the main streets
        if (style === 0) for (let k = 0; k < 6; k++) { const s = -0.8 + k * 0.3; const x = pts[i][0] + (dz / L) * s, z = pts[i][1] - (dx / L) * s; for (let d = 0; d < 6; d++) { pos.push(x, y0 - 1.0 - d * 0.18, z); col.push(1, 0.9, 0.7); ph.push(R() * 6.28); } }
      }
    }
    // a big tree by the Clock Tower
    const ct = app.landmarks.info.clock;
    if (ct) {
      const tx = ct.x + 14, tz = ct.z + 4, ty = w.heightAt(tx, tz);
      this.treePos = { x: tx, z: tz, y: ty };
      for (let k = 0; k < 900; k++) {
        const t = k / 900; const hgt = t * 9; const r = (1 - t) * 3.2 + 0.1; const a = k * 0.37;
        pos.push(tx + Math.cos(a) * r, ty + 0.6 + hgt, tz + Math.sin(a) * r); const cc = k % 7 === 0 ? [1, 0.2, 0.15] : k % 5 === 0 ? [0.4, 0.7, 1] : [1, 0.85, 0.55]; col.push(...cc); ph.push(R() * 6.28);
      }
      const cone = new THREE.ConeGeometry(3.3, 9.5, 10); cone.translate(0, 5.2, 0);
      const tm = new THREE.Mesh(cone, std(0x1d3320, 0.9, 0)); tm.position.set(tx, ty, tz); tm.castShadow = true; scene.add(tm); this.xmasTree = tm;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('ph', new THREE.Float32BufferAttribute(ph, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: U.uTime, uNight: U.uNight, uOn: { value: 1 }, uScale: { value: 600 } },
      vertexShader: `attribute vec3 color; attribute float ph; varying vec3 vC; uniform float uTime; uniform float uScale; uniform float uNight; uniform float uOn;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          float tw = 0.75 + 0.25 * sin(uTime * 2.0 + ph * 3.0);
          vC = color * tw * (0.25 + uNight * 1.6) * uOn; gl_PointSize = clamp(uScale * 0.09 / -mv.z, 1.5, 9.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p); if (d > 0.5) discard; float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC * a * 2.0, 1.0); }`,
    });
    this.xmasPts = new THREE.Points(g, m); this.xmasPts.frustumCulled = false; this.xmasPts.name = 'xmas';
    scene.add(this.xmasPts);
  }

  update(dt, app) {
    // signal aspects
    if (this.heads?.length) {
      const red = new THREE.Color(4, 0.1, 0.05), amber = new THREE.Color(4, 1.8, 0), green = new THREE.Color(0.1, 3.2, 1.2), off = new THREE.Color(0.06, 0.06, 0.06);
      this.heads.forEach((h, i) => {
        const st = app.traffic.sigGroupState(h.sig, h.g);
        this.aspects.setColorAt(i * 3, st === 'R' ? red : off);
        this.aspects.setColorAt(i * 3 + 1, st === 'A' ? amber : off);
        this.aspects.setColorAt(i * 3 + 2, st === 'G' ? green : off);
      });
      this.aspects.instanceColor.needsUpdate = true;
    }
    const L = app.local;
    // market: stalls up on Wed & Sat 07:00-16:30, being set up / packed away either side
    const mday = L.dow === 3 || L.dow === 6;
    const h = L.minOfDay / 60;
    const frac = mday ? clamp((h - 6.5) / 1.2, 0, 1) * clamp((17.2 - h) / 0.8, 0, 1) : 0;
    if (this.stallMesh && this._mf !== Math.round(frac * 40)) {
      this._mf = Math.round(frac * 40);
      const o = new THREE.Object3D();
      this.stalls.forEach((s, i) => {
        const vis = s.seq < frac ? 1 : 0.0001;
        o.position.set(s.x, s.y, s.z); o.rotation.set(0, s.yaw, 0); o.scale.setScalar(vis); o.updateMatrix();
        this.stallMesh.setMatrixAt(i, o.matrix); this.awnMesh.setMatrixAt(i, o.matrix); this.goodsMesh.setMatrixAt(i, o.matrix);
      });
      for (const m of [this.stallMesh, this.awnMesh, this.goodsMesh]) m.instanceMatrix.needsUpdate = true;
    }
    this.marketOn = frac;
    const xm = U.uXmas.value > 0.5;
    if (this.xmasPts) { this.xmasPts.visible = xm; this.xmasPts.material.uniforms.uScale.value = innerHeight; }
    if (this.xmasTree) this.xmasTree.visible = xm;
  }
}
