// Vehicles: Kenney Car Kit (CC0) models, arcade physics, AI drivers, instanced resident cars.
import * as THREE from 'three';
import { GLTFLoader } from './lib/GLTFLoader.js';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import * as TX from './textures.js';

export const K = 1.45; // metres per Kenney unit

export class Garage {
  async load(base, onProgress) {
    this.meta = await (await fetch(base + 'models.json')).json();
    this.cells = this.meta.conventions.paletteCells;
    const want = ['suv', 'suv_luxury', 'hatch', 'sedan', 'sports', 'van', 'delivery_van', 'pickup', 'taxi', 'police', 'bin_lorry', 'ambulance', 'fire_engine', 'cone', 'wheelie_bin'];
    const loader = new GLTFLoader();
    this.models = {}; let done = 0;
    await Promise.all(want.map(async role => {
      const m = this.meta.models.find(x => x.role === role); if (!m) return;
      // models are shipped as base64 GLB inside JSON (assets/models-json, see tools/pack_models.py)
      const j = await (await fetch(base.replace('models/', 'models-json/') + role + '.json')).json();
      const bin = Uint8Array.from(atob(j.glb), ch => ch.charCodeAt(0)).buffer;
      const g = await new Promise((res, rej) => loader.parse(bin, '', res, rej));
      this.models[role] = { meta: m, scene: g.scene };
      onProgress?.(++done / want.length);
    }));
    // shared atlas & materials
    let atlas = null;
    this.models.sedan.scene.traverse(o => { if (o.isMesh && !atlas) atlas = o.material.map; });
    this.atlas = atlas;
    this.carMat = new THREE.MeshPhongMaterial({ map: atlas, shininess: 60, specular: 0x333333 });
    this.paintMats = {};
  }
  uvOffset(role, colour) {
    const m = this.models[role].meta, rc = m.recolour;
    if (!rc || !colour || !this.cells[colour]) return [0, 0];
    const [c, r] = this.cells[colour], [pc, pr] = rc.paintCell;
    return [(c - pc) / 8, (r - pr) / 4];
  }
  paintMat(dx, dy) {
    const key = dx + ',' + dy;
    if (!this.paintMats[key]) {
      const t = this.atlas.clone(); t.offset.set(dx, dy); t.needsUpdate = true;
      this.paintMats[key] = new THREE.MeshPhongMaterial({ map: t, shininess: 90, specular: 0x555555 });
    }
    return this.paintMats[key];
  }
  // a live, animatable vehicle
  make(role, colour) {
    const src = this.models[role], root = src.scene.clone(true), [dx, dy] = this.uvOffset(role, colour);
    root.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = false;
      o.material = o.material.name === 'paint' ? this.paintMat(dx, dy) : this.carMat;
    });
    root.scale.setScalar(K);
    const wheels = [], front = [];
    for (const n of src.meta.wheels?.nodes || []) {
      const w = root.getObjectByName(n); if (!w) continue;
      w.rotation.order = 'YXZ'; wheels.push(w); if (n.includes('front')) front.push(w);
    }
    const [sx, sy, sz] = src.meta.size;
    return { obj: root, wheels, front, L: sz * K, W: sx * K, H: sy * K };
  }
  // static geometry (one draw call) for instancing: body + wheels with paint baked into UVs
  staticGeometry(role, colour) {
    const key = role + ':' + colour; this._geo ||= {};
    if (this._geo[key]) return this._geo[key];
    const src = this.models[role]; src.scene.updateMatrixWorld(true);
    const [dx, dy] = this.uvOffset(role, colour), parts = [];
    src.scene.traverse(o => {
      if (!o.isMesh) return;
      const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, paint = o.material.name === 'paint';
      const v = new THREE.Vector3(), nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
      for (let k = 0; k < n; k++) {
        const i = g.index ? g.index.getX(k) : k;
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).multiplyScalar(K); pos.set([v.x, v.y, v.z], k * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], k * 3);
        uv[k * 2] = U.getX(i) + (paint ? dx : 0); uv[k * 2 + 1] = U.getY(i) + (paint ? dy : 0);
      }
      const ng = new THREE.BufferGeometry();
      ng.setAttribute('position', new THREE.BufferAttribute(pos, 3)); ng.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); ng.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      parts.push(ng);
    });
    return (this._geo[key] = mergeGeometries(parts));
  }
  prop(role, colour) {
    const src = this.models[role], root = src.scene.clone(true), [dx, dy] = this.uvOffset(role, colour);
    root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.material = o.material.name === 'paint' ? this.paintMat(dx, dy) : this.carMat; } });
    root.scale.setScalar(K); return root;
  }
}

// ---------------------------------------------------------------------------------
// Resident (permanently parked) cars, instanced per model+colour
export class Residents {
  constructor(scene, garage, world) {
    this.scene = scene; this.garage = garage; this.world = world;
    const roles = ['suv_luxury', 'suv_luxury', 'suv', 'hatch', 'sedan', 'van', 'pickup', 'suv_luxury', 'sedan'];
    const cols = ['black', 'white', 'silver', 'charcoal', 'grey', 'royal_blue', 'crimson', 'cream', 'black', 'silver', 'teal'];
    this.assign = world.slots.map((sl, i) => {
      const role = roles[(i * 7 + (i >> 2)) % roles.length], colour = cols[(i * 5 + (i >> 1) * 3) % cols.length];
      const flip = Math.random() < .5, m = garage.models[role].meta;
      return { sl, role, colour, h: sl.h + (flip ? Math.PI : 0), L: m.size[2] * K, W: m.size[0] * K, shift: (Math.random() - .5) * .5 };
    });
    // parked cars are merged into one mesh per street chunk (few draw calls, off-screen chunks culled)
    this.resMat = new THREE.MeshLambertMaterial({ map: garage.atlas });
    this.chunks = new Map();
    this.assign.forEach(a => { const k = a.sl.e.i + ':' + Math.floor(a.sl.s / 70); a.chunk = k; if (!this.chunks.has(k)) this.chunks.set(k, { list: [], mesh: null }); this.chunks.get(k).list.push(a); });
    for (const k of this.chunks.keys()) this.buildChunk(k);
    this.rebuildColliders();
  }
  buildChunk(k) {
    const ch = this.chunks.get(k), parts = ch.list.filter(a => !a.open);
    if (ch.mesh) { this.scene.remove(ch.mesh); ch.mesh.geometry.dispose(); ch.mesh = null; }
    if (!parts.length) return;
    let n = 0; const tpl = parts.map(a => { const g = this.garage.staticGeometry(a.role, a.colour); n += g.attributes.position.count; return g; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
    let o = 0;
    parts.forEach((a, i) => {
      const g = tpl[i], P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array, m = g.attributes.position.count;
      const sx = a.sl.x + Math.cos(a.sl.h) * a.shift, sy = a.sl.y + Math.sin(a.sl.h) * a.shift, ry = a.h + Math.PI / 2, c = Math.cos(ry), sn = Math.sin(ry);
      for (let j = 0; j < m; j++) {
        const x = P[j * 3], y = P[j * 3 + 1], z = P[j * 3 + 2], nx = N[j * 3], nz = N[j * 3 + 2], q = (o + j) * 3;
        pos[q] = c * x + sn * z + sx; pos[q + 1] = y; pos[q + 2] = -sn * x + c * z - sy;
        nor[q] = c * nx + sn * nz; nor[q + 1] = N[j * 3 + 1]; nor[q + 2] = -sn * nx + c * nz;
      }
      uv.set(U, o * 2); o += m;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.computeBoundingSphere();
    ch.mesh = new THREE.Mesh(geo, this.resMat); ch.mesh.castShadow = true; this.scene.add(ch.mesh);
  }
  setOpen(openSlotIds) { // hide residents in open bays
    const dirty = new Set();
    for (const a of this.assign) { const open = openSlotIds.has(a.sl.id); if (open !== !!a.open) { a.open = open; dirty.add(a.chunk); } }
    for (const k of dirty) this.buildChunk(k);
    this.rebuildColliders();
  }
  rebuildColliders() {
    this.hash = new Map(); const C = 10;
    for (const a of this.assign) {
      if (a.open) continue;
      const r = a.W / 2 * .86, n = 3, fx = Math.cos(a.h), fy = Math.sin(a.h), sx = a.sl.x + Math.cos(a.sl.h) * a.shift, sy = a.sl.y + Math.sin(a.sl.h) * a.shift;
      for (let k = 0; k < n; k++) {
        const t = (k / (n - 1) - .5) * (a.L - 2 * r);
        const c = { x: sx + fx * t, y: sy + fy * t, r, a };
        const key = Math.floor(c.x / C) + ',' + Math.floor(c.y / C);
        if (!this.hash.has(key)) this.hash.set(key, []); this.hash.get(key).push(c);
      }
    }
  }
  near(x, y) {
    const C = 10, cx = Math.floor(x / C), cy = Math.floor(y / C), out = [];
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = this.hash.get((cx + i) + ',' + (cy + j)); if (l) out.push(...l); }
    return out;
  }
}

// ---------------------------------------------------------------------------------
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
export { wrap };

export class Car {
  constructor(garage, spec) {
    Object.assign(this, spec); // name, role, colour, isPlayer, stats {speed, accel, turn, mass}
    const v = garage.make(spec.role, spec.colour);
    this.model = v; this.L = v.L; this.W = v.W;
    this.root = new THREE.Group(); this.tilt = new THREE.Group(); this.root.add(this.tilt);
    v.obj.rotation.y = Math.PI / 2; // model +Z -> local +X (heading 0 = east)
    this.tilt.add(v.obj);
    // blob shadow for softness under the car
    this.x = 0; this.y = 0; this.h = 0; this.vx = 0; this.vy = 0; this.steer = 0; this.yawRate = 0;
    this.input = { dir: null, mag: 0, rev: false, throttle: 0, steer: 0 };
    this.state = 'drive'; this.wheelSpin = 0; this.still = 0; this.bumps = 0; this.slide = 0;
    const r = this.W / 2 * .86; this.r = r;
    this.offs = [-(this.L / 2 - r), 0, this.L / 2 - r];
    this.wheelbase = this.L * .62;
    this.mass = spec.stats.mass;
    // v2 fun state: boost (espresso / mini-turbo), drift, spin-out, held item
    this.boostT = 0; this.boostMul = 1; this.spinT = 0; this.spinV = 0; this.clampT = 0;
    this.canDrift = false; this.drift = false; this.driftHold = 0; this.driftT = 0; this.driftDone = 0; this.item = null;
    // v3 random events (events.js): speedMul (sat-nav), immuneT (residents' permit), holdT/holdMode (frozen by Ocado /
    // pulled over for blue lights, main.js swaps in events.holdControl), wobbleT (cathedral bells), huntT (WhatsApp).
    this.speedMul = 1; this.immuneT = 0; this.holdT = 0; this.wobbleT = 0; this.huntT = 0;
  }
  get speed() { return this.vx * Math.cos(this.h) + this.vy * Math.sin(this.h); }
  circles() { const fx = Math.cos(this.h), fy = Math.sin(this.h); return this.offs.map(t => ({ x: this.x + fx * t, y: this.y + fy * t, r: this.r })); }
  place(x, y, h) { this.x = x; this.y = y; this.h = h; this.vx = this.vy = 0; }

  // Arcade physics. `ctl` = {throttle -1..1, steer -1..1, brake 0..1}
  physics(dt, ctl) {
    const st = this.stats, fx = Math.cos(this.h), fy = Math.sin(this.h);
    let vf = this.vx * fx + this.vy * fy, vl = this.vx * -fy + this.vy * fx;
    const boosting = this.boostT > 0; if (boosting) this.boostT -= dt;
    const vmax = st.speed * this.speedMul * (boosting ? this.boostMul : 1), accel = st.accel * (boosting ? 2.2 : 1);
    let a = 0;
    if (ctl.throttle > 0 || (boosting && !ctl.brake && ctl.throttle >= 0)) a = accel * Math.max(boosting ? .8 : 0, ctl.throttle) * Math.max(0, 1 - vf / vmax) + (vf < 0 ? 14 : 0);
    else if (ctl.throttle < 0) a = vf > .5 ? -16 : accel * .7 * ctl.throttle * Math.max(0, 1 + vf / (vmax * .45));
    else a = -Math.sign(vf) * Math.min(Math.abs(vf) / dt, 4);
    if (ctl.brake) a = -Math.sign(vf) * Math.min(Math.abs(vf) / dt, 20 * ctl.brake);
    vf += a * dt; vf -= vf * .08 * dt;
    // drift: hold a hard turn at speed -> the back steps out; let go for a mini-turbo (main.js reads driftDone)
    if (this.canDrift) {
      const hard = Math.abs(ctl.steer) > .72 && vf > 8.5 && ctl.throttle > .2;
      if (hard) { this.driftHold += dt; if (this.driftHold > .22) this.drift = true; }
      else { if (this.drift && (Math.abs(ctl.steer) < .45 || vf < 5)) { this.driftDone = this.driftT; this.drift = false; this.driftT = 0; } if (!this.drift) this.driftHold = 0; }
      if (this.drift) { this.driftT += dt; if (vf < 5) { this.driftDone = this.driftT; this.drift = false; this.driftT = 0; } }
    }
    const maxSteer = st.turn * (1 - Math.min(.55, Math.abs(vf) / 40)) * (this.drift ? 1.22 : 1);
    this.steer += (ctl.steer * maxSteer - this.steer) * Math.min(1, dt * 10);
    this.yawRate = vf * Math.tan(this.steer) / this.wheelbase;
    if (this.spinT > 0) { this.spinT -= dt; this.yawRate += this.spinV; this.spinV *= Math.exp(-2.2 * dt); }
    this.h = wrap(this.h + this.yawRate * dt);
    // re-express velocity in the new frame -> lateral slip appears; grip eats it
    const vx = fx * vf - fy * vl, vy = fy * vf + fx * vl, nfx = Math.cos(this.h), nfy = Math.sin(this.h);
    vf = vx * nfx + vy * nfy; vl = vx * -nfy + vy * nfx;
    const grip = this.spinT > 0 ? 2 : this.drift ? 3.4 : 7.5;
    vl *= Math.exp(-grip * dt);
    this.slide = Math.abs(vl);
    this.vx = nfx * vf - nfy * vl; this.vy = nfy * vf + nfx * vl;
    this.x += this.vx * dt; this.y += this.vy * dt;
  }

  sync(dt) {
    this.root.position.set(this.x, 0, -this.y);
    this.root.rotation.y = this.h;
    const vf = this.speed;
    this.wheelSpin += vf * dt / (.3 * K);
    for (const w of this.model.wheels) w.rotation.x = this.wheelSpin;
    for (const w of this.model.front) w.rotation.y = this.steer;
    // body roll & pitch for some life
    const lat = -this.yawRate * vf * .012, acc = (vf - (this._pv ?? vf)) / Math.max(dt, 1e-3) * .006; this._pv = vf;
    this.tilt.rotation.x += (Math.max(-.12, Math.min(.12, lat)) - this.tilt.rotation.x) * Math.min(1, dt * 8);
    this.tilt.rotation.z += (Math.max(-.06, Math.min(.06, acc)) - this.tilt.rotation.z) * Math.min(1, dt * 8);
  }
}

// ---------------------------------------------------------------------------------
export class AIDriver {
  constructor(car, world, pers) { this.car = car; this.world = world; this.p = pers; this.mode = 'cruise'; this.path = []; this.idx = 0; this.stuck = 0; this.revT = 0; this.react = 0; this.honk = 0; }
  setCruise() { this.mode = 'cruise'; this.target = null; this.repath(); }
  repath() {
    const c = this.car, pr = this.world.project(c.x, c.y);
    if (this.mode === 'cruise') {
      // musical chairs: while the music plays, circle past the coned-off spaces (main.js sets `lure`)
      let r = null;
      if (this.lure?.length && Math.random() < .65) {
        const b = this.lure[Math.floor(Math.random() * this.lure.length)], s = Math.max(2, Math.min(b.e.len - 2, b.s + (Math.random() < .5 ? -8 : 8)));
        r = this.world.route(pr, c.h, b.e, s); if (r && r.cost > 240) r = null;
      }
      this.path = this.world.sampleSteps(r ? r.steps : this.world.cruise(pr, c.h), 1.05);
    }
    else if (this.target) {
      const r = this.world.route(pr, c.h, this.target.e, this.target.s);
      if (!r) { this.path = []; return; }
      const pts = this.world.sampleSteps(r.steps, 1.05), sl = this.target, off = sl.e.w / 2 - 1.15;
      // blend the last stretch towards the kerb
      let acc = 0;
      for (let i = pts.length - 1; i >= 0; i--) {
        if (i < pts.length - 1) acc += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        if (acc > 14) break;
        const p = this.world.pointAt(pts[i].e, pts[i].s), t = Math.min(1, 1 - (acc - 3) / 11);
        if (pts[i].e !== sl.e) continue;
        const bx = p.x - p.ty * off * sl.side, by = p.y + p.tx * off * sl.side;
        pts[i].x += (bx - pts[i].x) * t; pts[i].y += (by - pts[i].y) * t;
      }
      pts.push({ x: sl.x, y: sl.y, e: sl.e, s: sl.s });
      this.path = pts;
    }
    this.idx = 0;
  }
  // controls for this frame
  control(dt, game) {
    const c = this.car, out = { throttle: 0, steer: 0, brake: 0 };
    if (this.react > 0) this.react -= dt;
    if (!this.path.length) { this.repath(); if (!this.path.length) return out; }
    // advance along path
    while (this.idx < this.path.length - 1) {
      const p = this.path[this.idx], q = this.path[this.idx + 1];
      const d = Math.hypot(p.x - c.x, p.y - c.y), dq = Math.hypot(q.x - c.x, q.y - c.y);
      if (d < 3.5 || dq < d) this.idx++; else break;
    }
    if (this.mode === 'cruise' && this.idx > this.path.length - 8) { this.repath(); }
    const look = 4 + Math.abs(c.speed) * .45;
    let tgt = this.path[this.path.length - 1], acc = 0;
    for (let i = this.idx; i < this.path.length; i++) {
      const p = this.path[i]; acc = Math.hypot(p.x - c.x, p.y - c.y);
      if (acc >= look) { tgt = p; break; }
    }
    // WhatsApp event: while the music plays, a hunting rival leaves its route and goes for the player
    const pl = game.player, hunt = c.huntT > 0 && this.mode === 'cruise' && pl && pl !== c && pl.state === 'drive' && Math.abs(pl.x - c.x) < 30 && Math.abs(pl.y - c.y) < 30;
    if (hunt) tgt = pl;
    const want = Math.atan2(tgt.y - c.y, tgt.x - c.x), da = wrap(want - c.h);
    // speed target
    let vmax = hunt ? this.p.race : this.mode === 'cruise' ? this.p.cruise + (this.aggro ? 1 : 0) : this.p.race + (game.timer < 20 ? 2.5 : 0) + (this.aggro ? 1.5 : 0);
    if (c.wobbleT > 0) vmax *= .7; // cathedral bells: distracted
    const far = this.path[Math.min(this.path.length - 1, this.idx + 7)], fa = Math.abs(wrap(Math.atan2(far.y - c.y, far.x - c.x) - c.h));
    if (fa > .45) vmax *= Math.max(.35, 1 - (fa - .45));
    if (this.mode === 'seek') {
      const end = this.path[this.path.length - 1], dEnd = Math.hypot(end.x - c.x, end.y - c.y);
      if (dEnd < 22) vmax = Math.min(vmax, 4.6 + dEnd * .42); // snap-park assist takes over inside 7 m
    }
    // don't drive into the car in front (events.traffic() adds the school-run Range Rovers)
    for (const o of game.events ? game.events.traffic() : game.cars) {
      if (o === c || o.state === 'out' || (hunt && o === pl)) continue;
      const dx = o.x - c.x, dy = o.y - c.y, fx = Math.cos(c.h), fy = Math.sin(c.h);
      const fwd = dx * fx + dy * fy, lat = Math.abs(-dx * fy + dy * fx);
      if (fwd <= 0 || fwd > 16 || this.pushT > 0) continue;
      const same = Math.cos(o.h - c.h) > .3 && o.speed > 1;
      const gap = Math.max(0, (fwd - c.L / 2 - o.L / 2 - .8) * 1.3) + (this.p.rude ? 1.5 : 0);
      if (same && lat < (o.W + c.W) / 2 + .1) vmax = Math.min(vmax, gap + o.speed * .8);
      else if (!same && lat < (o.W + c.W) / 2 - .45) vmax = Math.min(vmax, gap);
      else if (!same && lat < (o.W + c.W) / 2 + .6) vmax = Math.min(vmax, 5.5);
    }
    // random-event stop lines (dog walker, ducks, red light): queue up behind them and don't count it as stuck
    this.waitOk = false;
    const stops = game.events?.stops;
    if (stops) for (let i = 0; i < stops.length; i++) {
      const o = stops[i], dx = o.x - c.x, dy = o.y - c.y, fx = Math.cos(c.h), fy = Math.sin(c.h), fwd = dx * fx + dy * fy;
      if (fwd <= 0 || fwd > 18 || Math.abs(-dx * fy + dy * fx) > o.r + c.W / 2 || o.skip?.has(c)) continue;
      vmax = Math.min(vmax, Math.max(0, (fwd - c.L / 2 - o.r - .5) * 1.2)); if (o.wait) this.waitOk = true;
    }
    // the Panda Car's siren: anyone in front of it slows right down and lets it through
    if (pl && pl.siren && pl !== c && pl.state === 'drive' && pl.speed > 2) {
      const dx = c.x - pl.x, dy = c.y - pl.y, fx = Math.cos(pl.h), fy = Math.sin(pl.h);
      const f = dx * fx + dy * fy, l = Math.abs(-dx * fy + dy * fx);
      if (f > 0 && f < 16 && l < 3.2) vmax = Math.min(vmax, 2.5);
    }
    // reversing out of trouble
    if (this.revT > 0) {
      this.revT -= dt; out.throttle = -.8; out.steer = -this.revSteer; return out;
    }
    // overshot a nearby bay: reverse straight back into it
    const end = this.path[this.path.length - 1], dxE = end.x - c.x, dyE = end.y - c.y, dE = Math.hypot(dxE, dyE);
    if (this.mode === 'seek' && dE < 9 && dxE * Math.cos(c.h) + dyE * Math.sin(c.h) < -.5) {
      const dr = wrap(Math.atan2(dyE, dxE) - (c.h + Math.PI));
      out.throttle = -Math.min(.6, .15 + dE * .1); out.steer = -Math.max(-1, Math.min(1, dr * 2.2)); return out;
    }
    // three-point turn when the way ahead is really behind us
    const far2 = this.path[Math.min(this.path.length - 1, this.idx + 4)], dFar = wrap(Math.atan2(far2.y - c.y, far2.x - c.x) - c.h);
    this.kcool = Math.max(0, (this.kcool || 0) - dt);
    if (this.kturn || (!this.kcool && Math.abs(dFar) > 2.15 && Math.abs(da) > 1.9 && Math.abs(c.speed) < 4.5)) {
      const k = this.kturn ||= { dir: 1, t: 0, total: 0 }; k.t += dt; k.total += dt;
      const sgn = Math.sign(da) || 1, fx = Math.cos(c.h), fy = Math.sin(c.h), reach = c.L / 2 + .9;
      const clear = (x, y) => { let d = this.world.sd(x, y); for (const o of game.residents.near(x, y)) d = Math.min(d, Math.hypot(o.x - x, o.y - y) - o.r + .2); return d; };
      const front = clear(c.x + fx * reach, c.y + fy * reach), back = clear(c.x - fx * reach, c.y - fy * reach);
      const blocked = k.t > .7 && Math.abs(c.speed) < .3;
      if (k.dir > 0 && k.t > .35 && (front < .9 || k.t > 2.2 || blocked)) { k.dir = -1; k.t = 0; }
      else if (k.dir < 0 && k.t > .35 && (back < .9 || k.t > 2.2 || blocked)) { k.dir = 1; k.t = 0; }
      if (Math.abs(da) < .7) this.kturn = null;
      if (k.total > 8) { this.kturn = null; this.kcool = 4; this.revT = .8; this.revSteer = -sgn; this.repathSoon = true; }
      out.throttle = .6 * k.dir; out.steer = sgn * k.dir; this.stuck = 0; this.prog = 0; this.lastPos = null;
      return out;
    }
    out.steer = Math.max(-1, Math.min(1, da * 2.2));
    if (c.wobbleT > 0) { this.wob = (this.wob || 0) + dt * 5.5; out.steer = Math.max(-1, Math.min(1, out.steer + Math.sin(this.wob) * .8 + Math.sin(this.wob * 2.3) * .3)); }
    const vf = c.speed;
    if (vf < vmax) out.throttle = Math.min(1, (vmax - vf) * .6 + .15); else out.brake = Math.min(1, (vf - vmax) * .3);
    // stuck? (no progress for a while, whatever the reason)
    this.prog = (this.prog || 0) + dt;
    if (!this.lastPos) this.lastPos = [c.x, c.y];
    let trig = false;
    if (this.prog > 2.2) {
      trig = Math.hypot(c.x - this.lastPos[0], c.y - this.lastPos[1]) < 1.6 && !this.waitOk;
      this.prog = 0; this.lastPos = [c.x, c.y];
    }
    if (vmax > 2 && Math.abs(vf) < .7) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
    if (this.pushT > 0) this.pushT -= dt;
    if (this.stuck > 1.3 || trig) {
      this.stuck = 0;
      // who's in the way? lower in the pecking order backs off, the other pushes on
      let blocker = null, bd = 9;
      for (const o of game.cars) { if (o === c || o.state === 'out') continue; const d = Math.hypot(o.x - c.x, o.y - c.y); if (d < bd) { bd = d; blocker = o; } }
      const iYield = !blocker || blocker.isPlayer || blocker.state !== 'drive' || game.cars.indexOf(c) > game.cars.indexOf(blocker);
      if (!iYield) { this.pushT = 1.8; this.prog = 0; this.lastPos = null; return out; }
      this.revT = iYield && blocker ? 1.6 + Math.random() * 1.2 : .6 + Math.random() * 1.6; this.revSteer = (Math.random() < .5 ? 1 : -1);
      if (Math.random() < .6) game.honk(c);
      this.repathSoon = true;
    }
    if (this.repathSoon && this.revT <= 0) { this.repathSoon = false; this.repath(); }
    return out;
  }
}
