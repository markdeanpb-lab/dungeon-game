// Camera controls: map/orbit (pan, rotate, tilt, zoom-to-cursor), street-level walk, follow, cinematic tour.
import * as THREE from 'three';
import { clamp, lerp } from './util.js';

export class CameraRig {
  constructor(camera, dom, world) {
    this.cam = camera; this.dom = dom; this.world = world;
    this.target = new THREE.Vector3(0, 30, 0);
    this.dist = 600; this.yaw = -0.6; this.pitch = 0.75;
    this.goal = { target: this.target.clone(), dist: this.dist, yaw: this.yaw, pitch: this.pitch };
    this.mode = 'orbit'; // orbit | walk | follow | tour
    this.keys = new Set();
    this.follow = null;
    this.walkPos = new THREE.Vector3(); this.walkYaw = 0; this.walkPitch = 0;
    this.ray = new THREE.Raycaster();
    this.pointers = new Map();
    this.onPick = null;
    this.bind();
  }
  bind() {
    const d = this.dom;
    d.addEventListener('contextmenu', (e) => e.preventDefault());
    d.addEventListener('pointerdown', (e) => {
      d.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, b: e.button, t: performance.now(), shift: e.shiftKey || e.ctrlKey });
      if (this.mode === 'tour') this.setMode('orbit');
    });
    d.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size === 2) { this.pinch(); return; }
      if (this.mode === 'walk') { this.walkYaw -= dx * 0.004; this.walkPitch = clamp(this.walkPitch - dy * 0.004, -1.2, 1.2); return; }
      if (p.b === 2 || p.b === 1 || p.shift) {
        this.goal.yaw -= dx * 0.005; this.goal.pitch = clamp(this.goal.pitch + dy * 0.004, 0.05, 1.5);
      } else if (this.mode === 'orbit') {
        const s = this.goal.dist * 0.0016;
        const cy = Math.cos(this.goal.yaw), sy = Math.sin(this.goal.yaw);
        this.goal.target.x -= (dx * cy + dy * sy / Math.max(0.35, Math.sin(this.goal.pitch))) * s;
        this.goal.target.z -= (-dx * sy + dy * cy / Math.max(0.35, Math.sin(this.goal.pitch))) * s;
        this.clampTarget();
      } else if (this.mode === 'follow') {
        this.goal.yaw -= dx * 0.005; this.goal.pitch = clamp(this.goal.pitch + dy * 0.004, 0.05, 1.5);
      }
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      this.lastPinch = null;
      if (p && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 5 && performance.now() - p.t < 400 && this.onPick) this.onPick(e.clientX, e.clientY);
    };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
    d.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (this.mode === 'tour') this.setMode('orbit');
      const f = Math.exp(e.deltaY * 0.0012);
      if (this.mode === 'orbit') {
        // zoom towards cursor
        const hit = this.groundHit(e.clientX, e.clientY);
        if (hit && f < 1) this.goal.target.lerp(hit, (1 - f) * 0.9);
      }
      this.goal.dist = clamp(this.goal.dist * f, 12, 4200);
    }, { passive: false });
    addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return; this.keys.add(e.code); if (this.mode === 'tour' && /^(Key[WASDQERF]|Arrow)/.test(e.code)) this.setMode('orbit'); });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  pinch() {
    const ps = [...this.pointers.values()];
    const dx = ps[0].x - ps[1].x, dy = ps[0].y - ps[1].y, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
    const my = (ps[0].y + ps[1].y) / 2;
    if (this.lastPinch) {
      this.goal.dist = clamp(this.goal.dist * this.lastPinch.d / d, 12, 4200);
      this.goal.yaw += (a - this.lastPinch.a);
      this.goal.pitch = clamp(this.goal.pitch + (my - this.lastPinch.my) * 0.004, 0.05, 1.5);
    }
    this.lastPinch = { d, a, my };
  }
  clampTarget() {
    const w = this.world, t = this.goal.target;
    t.x = clamp(t.x, w.minX + 50, w.maxX - 50); t.z = clamp(t.z, w.minZ + 50, w.maxZ - 50);
  }
  groundHit(cx, cy) {
    const r = this.dom.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.cam);
    // march along ray against terrain
    const o = this.ray.ray.origin, dvec = this.ray.ray.direction;
    let t = 0;
    for (let i = 0; i < 400; i++) {
      const p = o.clone().addScaledVector(dvec, t);
      if (p.y < this.world.heightAt(p.x, p.z)) return p;
      t += Math.max(2, t * 0.02);
      if (t > 9000) break;
    }
    return null;
  }
  setMode(m, opts = {}) {
    if (m === 'walk') {
      const t = this.goal.target;
      this.walkPos.set(t.x, this.world.heightAt(t.x, t.z) + 1.7, t.z);
      this.walkYaw = this.yaw + Math.PI; this.walkPitch = 0.05;
    }
    if (m === 'orbit' && this.mode === 'walk') {
      this.goal.target.set(this.walkPos.x, this.walkPos.y, this.walkPos.z);
      this.goal.dist = 140; this.goal.pitch = 0.5; this.goal.yaw = this.walkYaw - Math.PI;
    }
    if (m === 'follow') { this.follow = opts.target; this.goal.dist = Math.min(this.goal.dist, opts.dist || 45); this.goal.pitch = Math.min(this.goal.pitch, 0.45); }
    if (m !== 'follow') this.follow = null;
    this.mode = m;
    if (this.onMode) this.onMode(m);
  }
  flyTo(x, z, dist = 260, yaw = null, pitch = 0.55) {
    if (this.mode !== 'orbit') this.setMode('orbit');
    this.goal.target.set(x, this.world.heightAt(x, z), z);
    this.goal.dist = dist; if (yaw !== null) this.goal.yaw = yaw; this.goal.pitch = pitch;
  }
  update(dt) {
    const k = this.keys;
    if (this.mode === 'walk') {
      const sp = (k.has('ShiftLeft') ? 9 : 2.2) * dt;
      const fx = -Math.sin(this.walkYaw), fz = -Math.cos(this.walkYaw);
      let mx = 0, mz = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) { mx += fx; mz += fz; }
      if (k.has('KeyS') || k.has('ArrowDown')) { mx -= fx; mz -= fz; }
      if (k.has('KeyA') || k.has('ArrowLeft')) { mx += fz; mz -= fx; }
      if (k.has('KeyD') || k.has('ArrowRight')) { mx -= fz; mz += fx; }
      this.walkPos.x += mx * sp; this.walkPos.z += mz * sp;
      const gy = this.world.heightAt(this.walkPos.x, this.walkPos.z) + 1.7;
      this.walkPos.y = lerp(this.walkPos.y, gy, 1 - Math.exp(-dt * 10));
      this.cam.position.copy(this.walkPos);
      const lx = this.walkPos.x - Math.sin(this.walkYaw) * Math.cos(this.walkPitch);
      const lz = this.walkPos.z - Math.cos(this.walkYaw) * Math.cos(this.walkPitch);
      this.cam.lookAt(lx, this.walkPos.y + Math.sin(this.walkPitch), lz);
      this.target.copy(this.walkPos);
      this.dist = 2;
      return;
    }
    // keyboard pan / rotate
    const g = this.goal;
    const ps = g.dist * 0.9 * dt;
    const cy = Math.cos(g.yaw), sy = Math.sin(g.yaw);
    if (this.mode === 'orbit') {
      if (k.has('KeyW') || k.has('ArrowUp')) { g.target.x -= sy * ps; g.target.z -= cy * ps; }
      if (k.has('KeyS') || k.has('ArrowDown')) { g.target.x += sy * ps; g.target.z += cy * ps; }
      if (k.has('KeyA') || k.has('ArrowLeft')) { g.target.x -= cy * ps; g.target.z += sy * ps; }
      if (k.has('KeyD') || k.has('ArrowRight')) { g.target.x += cy * ps; g.target.z -= sy * ps; }
      this.clampTarget();
    }
    if (k.has('KeyQ')) g.yaw += dt * 1.2;
    if (k.has('KeyE')) g.yaw -= dt * 1.2;
    if (k.has('KeyR')) g.pitch = clamp(g.pitch + dt, 0.05, 1.5);
    if (k.has('KeyF')) g.pitch = clamp(g.pitch - dt, 0.05, 1.5);
    if (k.has('Equal') || k.has('NumpadAdd')) g.dist = clamp(g.dist * Math.exp(-dt * 1.5), 12, 4200);
    if (k.has('Minus') || k.has('NumpadSubtract')) g.dist = clamp(g.dist * Math.exp(dt * 1.5), 12, 4200);
    if (this.mode === 'follow' && this.follow) {
      const p = this.follow.pos();
      if (p) g.target.set(p.x, p.y + 1, p.z); else this.setMode('orbit');
    }
    if (this.mode === 'tour' && this.tourFn) this.tourFn(dt, g);
    g.target.y = Math.max(g.target.y, this.world.heightAt(g.target.x, g.target.z));
    const a = 1 - Math.exp(-dt * (this.mode === 'follow' ? 8 : this.mode === 'tour' ? 1.2 : 6));
    this.target.lerp(g.target, a);
    if (this.mode !== 'follow') this.target.y = lerp(this.target.y, this.world.heightAt(this.target.x, this.target.z), a);
    this.dist = lerp(this.dist, g.dist, a);
    let dy = g.yaw - this.yaw; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    this.yaw += dy * a; this.pitch = lerp(this.pitch, g.pitch, a);
    const cp = Math.cos(this.pitch), spch = Math.sin(this.pitch);
    const pos = new THREE.Vector3(this.target.x + Math.sin(this.yaw) * cp * this.dist, this.target.y + spch * this.dist, this.target.z + Math.cos(this.yaw) * cp * this.dist);
    const gy = this.world.heightAt(pos.x, pos.z) + 2.5;
    if (pos.y < gy) pos.y = gy;
    this.cam.position.copy(pos);
    this.cam.lookAt(this.target);
  }
}
