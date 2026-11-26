// Procedural soundscape (Web Audio): traffic, rain, wind, crowds, birdsong, waterfowl, trains,
// and the Clock Tower / Cathedral bells striking the hour (change-ringing on Sunday mornings).
import { clamp } from './util.js';
import { ukLocal } from './world.js';

export class Audio {
  constructor(app) { this.app = app; this.on = false; this.ctx = null; this.lastHour = -1; this.lastQuarter = -1; }
  enable(v) {
    this.on = v;
    if (v && !this.ctx) this.init();
    if (this.ctx) { if (v) this.ctx.resume(); else this.ctx.suspend(); }
  }
  init() {
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.master = C.createGain(); this.master.gain.value = 0.7; this.master.connect(C.destination);
    const buf = C.createBuffer(1, C.sampleRate * 3, C.sampleRate); const d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = (b + 0.02 * w) / 1.02; d[i] = w * 0.5 + b * 3; }
    this.noise = buf;
    const bed = (type, f, q) => {
      const s = C.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = 0.7 + Math.random() * 0.6;
      const fl = C.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = C.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.master); s.start();
      return { g, fl };
    };
    this.traffic = bed('lowpass', 260, 0.7);
    this.rain = bed('bandpass', 3200, 0.5);
    this.rain2 = bed('highpass', 6000, 0.3);
    this.wind = bed('lowpass', 500, 1.2);
    this.crowd = bed('bandpass', 650, 1.6);
    this.trainR = bed('lowpass', 180, 0.9);
    this.water = bed('bandpass', 1400, 0.4);
  }
  bell(freq, when, vol) {
    const C = this.ctx; const g = C.createGain(); g.connect(this.master);
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(vol, when + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, when + 5);
    for (const [r, a, dcy] of [[0.5, 0.35, 4.5], [1, 1, 3.5], [1.183, 0.5, 2.5], [1.506, 0.35, 2], [2, 0.3, 1.6], [2.514, 0.2, 1.2], [2.662, 0.15, 1], [3.011, 0.12, 0.8], [4.166, 0.08, 0.6]]) {
      const o = C.createOscillator(); o.frequency.value = freq * r; const og = C.createGain();
      og.gain.setValueAtTime(a, when); og.gain.exponentialRampToValueAtTime(0.0001, when + dcy);
      o.connect(og).connect(g); o.start(when); o.stop(when + 5.2);
    }
  }
  chirp(kind, vol) {
    const C = this.ctx, t = C.currentTime;
    const g = C.createGain(); g.connect(this.master); g.gain.value = 0;
    const o = C.createOscillator(); o.type = 'sine'; o.connect(g);
    if (kind === 'robin') {
      let tt = t; const n = 5 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i++) {
        const f0 = 2600 + Math.random() * 3000, f1 = f0 + (Math.random() - 0.5) * 2500, dur = 0.05 + Math.random() * 0.12;
        o.frequency.setValueAtTime(f0, tt); o.frequency.exponentialRampToValueAtTime(Math.max(800, f1), tt + dur);
        g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(vol, tt + 0.01); g.gain.linearRampToValueAtTime(0, tt + dur);
        tt += dur + 0.03 + Math.random() * 0.1;
      }
      o.start(t); o.stop(tt + 0.1);
    } else if (kind === 'pigeon') {
      o.frequency.value = 420; let tt = t;
      for (const [d, p] of [[0.3, 0.2], [0.55, 0.15], [0.3, 0.1], [0.3, 0.1], [0.5, 0.4]]) { g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(vol, tt + 0.08); g.gain.linearRampToValueAtTime(0, tt + d); o.frequency.setValueAtTime(400, tt); o.frequency.linearRampToValueAtTime(470, tt + d * 0.4); o.frequency.linearRampToValueAtTime(380, tt + d); tt += d + p; }
      o.start(t); o.stop(tt);
    } else if (kind === 'crow' || kind === 'duck' || kind === 'goose') {
      o.type = 'sawtooth'; const f = kind === 'crow' ? 380 : kind === 'goose' ? 520 : 300;
      const bp = C.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = kind === 'crow' ? 1300 : 1000; bp.Q.value = 3;
      o.disconnect(); o.connect(bp).connect(g);
      let tt = t; const n = kind === 'crow' ? 2 + Math.floor(Math.random() * 3) : 2 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) { const d = kind === 'crow' ? 0.32 : 0.14; o.frequency.setValueAtTime(f * 1.1, tt); o.frequency.linearRampToValueAtTime(f * 0.85, tt + d); g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(vol, tt + 0.02); g.gain.linearRampToValueAtTime(0, tt + d); tt += d + (kind === 'crow' ? 0.25 : 0.1); }
      o.start(t); o.stop(tt + 0.1);
    }
  }
  update(dt) {
    if (!this.on || !this.ctx) return;
    const app = this.app, cam = app.camera.position, C = this.ctx, now = C.currentTime;
    const ramp = (p, v) => p.setTargetAtTime(v, now, 0.4);
    const alt = Math.max(1, cam.y - app.world.heightAt(cam.x, cam.z));
    const near = clamp(1 - alt / 600, 0.05, 1);
    // traffic loudness from moving vehicles near the camera
    let tl = 0; for (const v of app.traffic.vehicles) { if (v.done) continue; const d = Math.hypot(v.x - cam.x, v.z - cam.z, v.y - cam.y); if (d < 400) tl += (0.2 + v.v / 13) / (1 + d / 25); }
    ramp(this.traffic.g.gain, clamp(tl * 0.08, 0, 0.5) + 0.015);
    let pl = 0; for (const a of app.sim.peds) { if (!a.alive) continue; const d = Math.hypot(a.x - cam.x, a.z - cam.z); if (d < 120) pl += 1 / (1 + d / 10); }
    ramp(this.crowd.g.gain, clamp(pl * 0.012, 0, 0.18));
    const w = app.wx.cur;
    ramp(this.rain.g.gain, w.rain * 0.22); ramp(this.rain2.g.gain, w.rain * 0.06);
    ramp(this.wind.g.gain, clamp(w.wind / 14, 0, 1) * (0.05 + (1 - near) * 0.15));
    this.wind.fl.frequency.setTargetAtTime(300 + Math.sin(now * 0.7) * 120 + w.wind * 20, now, 0.5);
    // trains
    let tr = 0; for (const t of app.transit.trains) { if (t.hidden) continue; for (const p of t.pos) if (p) { const d = Math.hypot(p.x - cam.x, p.z - cam.z, p.y - cam.y); tr = Math.max(tr, (Math.abs(t.v) / 45 + 0.15) / (1 + d / 60)); } }
    ramp(this.trainR.g.gain, clamp(tr * 0.9, 0, 0.6));
    // water near the lake / river
    let wd = 1e9; for (const l of app.water.lakes) for (let i = 0; i < l.pts.length; i += 3) wd = Math.min(wd, Math.hypot(l.pts[i][0] - cam.x, l.pts[i][1] - cam.z));
    ramp(this.water.g.gain, clamp(0.06 / (1 + wd / 40), 0, 0.06));
    // wildlife & birds (daytime), rate-limited, quieter in rain
    const day = app.env.sunAlt > -3, realtime = app.speed <= 10 && !app.paused;
    this.birdT = (this.birdT || 0) - dt;
    if (this.birdT <= 0 && realtime && near > 0.3) {
      this.birdT = 1.5 + Math.random() * 4;
      const vol = 0.05 * near * (1 - w.rain * 0.8);
      if (wd < 150 && Math.random() < 0.5) this.chirp(Math.random() < 0.6 ? 'duck' : 'goose', vol * 1.2);
      else if (day) this.chirp(Math.random() < 0.55 ? 'robin' : Math.random() < 0.5 ? 'crow' : 'pigeon', vol);
    }
    // bells: the hour struck on the curfew bell; Sunday morning change ringing at the Cathedral
    const L = app.local;
    const info = app.landmarks.info;
    const bd = info.clock ? Math.hypot(info.clock.x - cam.x, info.clock.z - cam.z) : 500;
    const bvol = 0.35 / (1 + bd / 150);
    if (realtime && L.mi === 0 && this.lastHour !== L.h) {
      this.lastHour = L.h; const n = L.h % 12 || 12;
      for (let i = 0; i < n; i++) this.bell(110, now + 0.5 + i * 2.2, bvol);
    }
    if (realtime && L.dow === 0 && L.h === 9 && L.mi >= 30 || realtime && L.dow === 0 && L.h === 10 && L.mi < 25) {
      this.ringT = (this.ringT || 0) - dt;
      if (this.ringT <= 0) {
        // twelve bells rung in rounds, then a change
        const scale = [523, 494, 440, 392, 370, 330, 294, 262, 247, 220, 196, 175];
        const order = scale.map((_, i) => i);
        if (Math.random() < 0.7) for (let i = 0; i < order.length - 1; i += 2) if (Math.random() < 0.5) [order[i], order[i + 1]] = [order[i + 1], order[i]];
        const cd = info.cathedral ? Math.hypot(info.cathedral.x - cam.x, info.cathedral.z - cam.z) : 500;
        const v = 0.16 / (1 + cd / 180);
        order.forEach((k, i) => this.bell(scale[k], now + i * 0.24, v));
        this.ringT = 12 * 0.24 + 0.3;
      }
    }
  }
}
