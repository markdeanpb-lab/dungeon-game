// Music-phase toys: £1 coins, "Parking Permit" mystery boxes, and the 3D bits of the four items
// (wheel clamp, cone drop, car-alarm shockwave + resident alarm blinkers). Everything is pooled or
// instanced and built once at boot, so nothing allocates or compiles shaders mid-game.
import * as THREE from 'three';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';

export const ITEMS = {
  espresso: { icon: '☕', name: 'ESPRESSO' },
  clamp: { icon: '🔒', name: 'CLAMP' },
  alarm: { icon: '📢', name: 'ALARM' },
  cones: { icon: '🚧', name: 'CONES' },
};
export const ITEM_KEYS = Object.keys(ITEMS);

const MAX_COINS = 140, MAX_BOXES = 10, MAX_BLINK = 48, MAX_CONES = 9, MAX_CLAMPS = 4, MAX_RINGS = 3;
const _o = new THREE.Object3D();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Toys {
  constructor(scene, garage, world, residents) {
    this.scene = scene; this.world = world; this.residents = residents; this.garage = garage;
    // ---------- coins ----------
    const coinG = new THREE.CylinderGeometry(.85, .85, .18, 20, 1); coinG.rotateX(Math.PI / 2);
    const faceTex = canvasTex(128, 128, (x, W) => {
      const g = x.createRadialGradient(W * .4, W * .35, 4, W / 2, W / 2, W / 2);
      g.addColorStop(0, '#fff2a8'); g.addColorStop(.6, '#ffcc22'); g.addColorStop(1, '#c98a00');
      x.fillStyle = g; x.fillRect(0, 0, W, W);
      x.strokeStyle = '#a86f00'; x.lineWidth = 7; x.beginPath(); x.arc(W / 2, W / 2, W / 2 - 9, 0, 7); x.stroke();
      x.fillStyle = '#8a5a00'; x.font = '900 78px Nunito, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('£', W / 2, W / 2 + 4);
    });
    const sideM = new THREE.MeshLambertMaterial({ color: '#ffc21a', emissive: '#9a6400', emissiveIntensity: .9 });
    const faceM = new THREE.MeshLambertMaterial({ map: faceTex, emissive: '#ffcc33', emissiveMap: faceTex, emissiveIntensity: .55 });
    this.coins = new THREE.InstancedMesh(coinG, [sideM, faceM, faceM], MAX_COINS);
    this.coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.coins.count = 0; this.coins.frustumCulled = false;
    scene.add(this.coins);
    this.cx = new Float32Array(MAX_COINS); this.cy = new Float32Array(MAX_COINS); this.cn = 0;
    this.coinScale = 1; // market day makes them chunkier (events.js)
    // ---------- mystery boxes ----------
    const boxTex = canvasTex(128, 128, (x, W) => {
      x.fillStyle = '#1f4fd8'; x.fillRect(0, 0, W, W);
      x.strokeStyle = '#ffd23f'; x.lineWidth = 10; x.strokeRect(5, 5, W - 10, W - 10);
      x.fillStyle = '#ffd23f'; x.font = '400 84px "Lilita One", Arial Black, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('?', W / 2, W / 2 - 4);
      x.fillStyle = '#fff'; x.font = '900 17px Nunito, Arial, sans-serif'; x.fillText('PERMIT', W / 2, W - 22);
    });
    const boxM = new THREE.MeshLambertMaterial({ map: boxTex, emissive: '#ffffff', emissiveMap: boxTex, emissiveIntensity: .55, transparent: true, opacity: .93 });
    this.boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(1.3, 1.3, 1.3), boxM, MAX_BOXES);
    this.boxes.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.boxes.count = 0; this.boxes.frustumCulled = false; scene.add(this.boxes);
    const haloTex = canvasTex(64, 64, (x, W) => { const g = x.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2); g.addColorStop(0, 'rgba(120,190,255,.9)'); g.addColorStop(1, 'rgba(120,190,255,0)'); x.fillStyle = g; x.fillRect(0, 0, W, W); });
    const haloG = new THREE.PlaneGeometry(3.4, 3.4); haloG.rotateX(-Math.PI / 2);
    this.halos = new THREE.InstancedMesh(haloG, new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), MAX_BOXES);
    this.halos.count = 0; this.halos.frustumCulled = false; this.halos.renderOrder = 2; scene.add(this.halos);
    this.bx = []; for (let i = 0; i < MAX_BOXES; i++) this.bx.push({ x: 0, y: 0, on: false, t: 0 });
    this.nBoxes = 0;
    // ---------- alarm blinkers (indicator lights on resident cars) ----------
    this.blink = new THREE.InstancedMesh(new THREE.SphereGeometry(.36, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffb31a' }), MAX_BLINK);
    this.blink.count = 0; this.blink.frustumCulled = false; scene.add(this.blink);
    this.alarms = []; // {x,y,h,L,W,t,a}
    // ---------- clamps ----------
    const ring = new THREE.TorusGeometry(.48, .09, 6, 16), arm = new THREE.BoxGeometry(.14, .9, .14), plate = new THREE.BoxGeometry(.55, .42, .08);
    arm.translate(0, .55, .12); plate.translate(0, .95, .14);
    const bar = new THREE.BoxGeometry(.12, .12, .5); bar.translate(0, 0, .2);
    const clampG = mergeGeometries([ring.toNonIndexed(), arm.toNonIndexed(), plate.toNonIndexed(), bar.toNonIndexed()]);
    const clampM = new THREE.MeshLambertMaterial({ color: '#ffd400', emissive: '#6a5200' });
    this.clamps = [];
    // comically oversized so it reads from the high camera
    for (let i = 0; i < MAX_CLAMPS; i++) { const m = new THREE.Mesh(clampG, clampM); m.scale.setScalar(1.7); m.visible = false; scene.add(m); this.clamps.push({ m, on: false }); }
    // ---------- cones ----------
    this.cones = [];
    for (let i = 0; i < MAX_CONES; i++) { const o = garage.prop('cone'); o.scale.multiplyScalar(1.6); o.visible = false; scene.add(o); this.cones.push({ o, on: false }); }
    // ---------- shockwave rings ----------
    const ringG = new THREE.RingGeometry(.82, 1, 48); ringG.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < MAX_RINGS; i++) {
      const m = new THREE.Mesh(ringG, new THREE.MeshBasicMaterial({ color: '#ffe680', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      m.visible = false; m.renderOrder = 4; scene.add(m); this.rings.push({ m, t: 1 });
    }
  }
  // show one of everything so renderer.compile() builds every program up front
  warm(on) {
    this.coins.count = on ? 1 : this.cn; this.boxes.count = this.halos.count = on ? 1 : this.nBoxes; this.blink.count = on ? 1 : this.blink.count;
    if (on) { this.coins.setMatrixAt(0, ZERO); this.boxes.setMatrixAt(0, ZERO); this.halos.setMatrixAt(0, ZERO); this.blink.setMatrixAt(0, ZERO); }
    this.clamps[0].m.visible = on; this.cones[0].o.visible = on; this.rings[0].m.visible = on;
    if (!on) this.blink.count = 0;
  }
  clear() {
    this.cn = 0; this.coins.count = 0; this.nBoxes = 0; this.boxes.count = this.halos.count = 0;
    this.alarms.length = 0; this.blink.count = 0;
    for (const c of this.clamps) { c.on = false; c.m.visible = false; }
    for (const c of this.cones) { c.on = false; c.o.visible = false; }
    for (const r of this.rings) { r.t = 1; r.m.visible = false; }
  }
  // ---------------------------------------------------------------- coins
  clearCoins() { this.cn = 0; this.coins.count = 0; }
  okSpot(x, y) {
    if (this.world.sd(x, y) < 1.1) return false;
    for (const o of this.residents.near(x, y)) if (Math.hypot(o.x - x, o.y - y) < o.r + .7) return false;
    return true;
  }
  // a Subway-Surfers style line of coins along edge e
  coinLine(e, n) {
    if (this.cn >= MAX_COINS - 4) return 0;
    const sp = 2.3, len = (n - 1) * sp; if (e.len < len + 16) n = Math.max(4, Math.floor((e.len - 16) / sp) + 1);
    const L = (n - 1) * sp, s0 = 8 + Math.random() * Math.max(0, e.len - 16 - L);
    const pattern = Math.random(), half = Math.max(.6, e.w / 2 - 2.4), A = Math.min(1.6, half);
    const lane = (Math.random() < .5 ? -1 : 1) * Math.min(1.2, half);
    let put = 0;
    for (let k = 0; k < n && this.cn < MAX_COINS; k++) {
      const s = s0 + k * sp, p = this.world.pointAt(e, s), u = k / Math.max(1, n - 1);
      const lat = pattern < .4 ? lane : pattern < .75 ? Math.sin(u * Math.PI * 2) * A : lane * (u < .5 ? 1 : -1) * Math.min(1, Math.abs(u - .5) * 6);
      const x = p.x - p.ty * lat, y = p.y + p.tx * lat;
      if (!this.okSpot(x, y)) continue;
      this.cx[this.cn] = x; this.cy[this.cn] = y; this.cn++; put++;
    }
    this.coins.count = this.cn; return put;
  }
  layCoins(nearX, nearY, lines, minD = 0, maxD = 1e9) {
    const W = this.world, cand = [];
    for (const e of W.edges) {
      if (e.deadEnd || W.blocked.has(e.i) || e.len < 26) continue;
      const m = W.pointAt(e, e.len / 2), d = Math.hypot(m.x - nearX, m.y - nearY);
      if (d < minD || d > maxD) continue; cand.push([d + Math.random() * 60, e]);
    }
    cand.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(lines, cand.length); i++) this.coinLine(cand[i][1], 7 + Math.floor(Math.random() * 5));
  }
  // returns number of coins the car at (x, y) collected this step
  collectCoins(x, y, r) {
    let got = 0; const r2 = r * r;
    for (let i = 0; i < this.cn; i++) {
      const dx = this.cx[i] - x, dy = this.cy[i] - y;
      if (dx * dx + dy * dy < r2) { this.lastX = this.cx[i]; this.lastY = this.cy[i]; this.cn--; this.cx[i] = this.cx[this.cn]; this.cy[i] = this.cy[this.cn]; i--; got++; }
    }
    this.coins.count = this.cn; return got;
  }
  // ---------------------------------------------------------------- boxes
  layBoxes(n, avoid) {
    const W = this.world, edges = W.edges.filter(e => !e.deadEnd && !W.blocked.has(e.i) && e.len > 30);
    this.nBoxes = 0; let guard = 0;
    while (this.nBoxes < Math.min(n, MAX_BOXES) && guard++ < 200) {
      const e = edges[Math.floor(Math.random() * edges.length)], p = W.pointAt(e, 10 + Math.random() * (e.len - 20));
      if (this.world.sd(p.x, p.y) < 1.4) continue;
      let bad = false;
      for (let i = 0; i < this.nBoxes; i++) if (Math.hypot(this.bx[i].x - p.x, this.bx[i].y - p.y) < 45) bad = true;
      for (const c of avoid) if (Math.hypot(c.x - p.x, c.y - p.y) < 12) bad = true;
      if (bad) continue;
      Object.assign(this.bx[this.nBoxes++], { x: p.x, y: p.y, on: true, t: 0 });
    }
    this.boxes.count = this.halos.count = this.nBoxes;
  }
  // Evri event: drop one extra box (on top of the round's boxes) at (x, y); false if the pool is full
  addBox(x, y) {
    if (this.nBoxes >= MAX_BOXES) return false;
    Object.assign(this.bx[this.nBoxes++], { x, y, on: true, t: 0 });
    this.boxes.count = this.halos.count = this.nBoxes; return true;
  }
  takeBox(x, y, r) { // index of an active box within r of (x, y), or -1; disables it
    for (let i = 0; i < this.nBoxes; i++) {
      const b = this.bx[i]; if (!b.on) continue;
      if (Math.abs(b.x - x) < r && Math.abs(b.y - y) < r && Math.hypot(b.x - x, b.y - y) < r) { b.on = false; b.t = 6; return i; }
    }
    return -1;
  }
  // ---------------------------------------------------------------- alarms
  startAlarm(x, y, h, L, W, dur = 3, key = null) {
    for (const a of this.alarms) if (a.key && a.key === key) { a.t = Math.max(a.t, dur); return false; }
    if (this.alarms.length * 4 >= MAX_BLINK) return false;
    this.alarms.push({ x, y, h, L, W, t: dur, key }); return true;
  }
  // ---------------------------------------------------------------- clamps
  clampMesh() { const c = this.clamps.find(c => !c.on); if (!c) return null; c.on = true; c.m.visible = true; return c; }
  freeClamp(c) { if (!c) return; c.on = false; c.m.visible = false; }
  // ---------------------------------------------------------------- cones
  cone() { const c = this.cones.find(c => !c.on) || this.cones.reduce((a, b) => (a.age > b.age ? a : b)); c.on = true; c.o.visible = true; return c; }
  // ---------------------------------------------------------------- shockwave
  ring(x, y) { const r = this.rings.find(r => r.t >= 1) || this.rings[0]; r.t = 0; r.m.position.set(x, .15, -y); r.m.visible = true; }

  update(dt, t) {
    // coins: spin + bob
    for (let i = 0; i < this.cn; i++) {
      _o.position.set(this.cx[i], 1.2 + Math.sin(t * 3 + i * .7) * .2, -this.cy[i]);
      _o.rotation.set(0, t * 3.2 + i * .5, 0); _o.scale.setScalar(this.coinScale); _o.updateMatrix(); this.coins.setMatrixAt(i, _o.matrix);
    }
    if (this.cn) this.coins.instanceMatrix.needsUpdate = true;
    // boxes
    for (let i = 0; i < this.nBoxes; i++) {
      const b = this.bx[i];
      if (!b.on) { b.t -= dt; if (b.t <= 0) b.on = true; }
      if (!b.on) { this.boxes.setMatrixAt(i, ZERO); this.halos.setMatrixAt(i, ZERO); continue; }
      const pop = Math.min(1, 1.6 - Math.max(0, b.t)); // grows back in
      _o.position.set(b.x, 1.5 + Math.sin(t * 2.4 + i) * .25, -b.y); _o.rotation.set(.5, t * 1.6 + i, .35); _o.scale.setScalar(Math.max(.01, pop)); _o.updateMatrix(); this.boxes.setMatrixAt(i, _o.matrix);
      _o.position.set(b.x, .08, -b.y); _o.rotation.set(0, 0, 0); _o.scale.setScalar(.85 + Math.sin(t * 5 + i) * .15); _o.updateMatrix(); this.halos.setMatrixAt(i, _o.matrix);
    }
    if (this.nBoxes) { this.boxes.instanceMatrix.needsUpdate = true; this.halos.instanceMatrix.needsUpdate = true; }
    // alarm blinkers
    let n = 0;
    for (let k = this.alarms.length - 1; k >= 0; k--) { this.alarms[k].t -= dt; if (this.alarms[k].t <= 0) this.alarms.splice(k, 1); }
    const on = Math.sin(t * 22) > 0;
    for (const a of this.alarms) {
      const fx = Math.cos(a.h), fy = Math.sin(a.h);
      for (let k = 0; k < 4; k++) {
        const lo = (k < 2 ? .5 : -.5) * a.L * .92, la = (k % 2 ? .5 : -.5) * a.W * .85;
        _o.position.set(a.x + fx * lo - fy * la, .85, -(a.y + fy * lo + fx * la)); _o.rotation.set(0, 0, 0); _o.scale.setScalar(on ? 1 : 0); _o.updateMatrix();
        this.blink.setMatrixAt(n++, _o.matrix);
      }
    }
    this.blink.count = n; if (n) this.blink.instanceMatrix.needsUpdate = true;
    // rings
    for (const r of this.rings) {
      if (r.t >= 1) continue; r.t = Math.min(1, r.t + dt / .45);
      const s = 1 + r.t * 10; r.m.scale.set(s, 1, s); r.m.material.opacity = (1 - r.t) * .9; if (r.t >= 1) r.m.visible = false;
    }
  }
}
