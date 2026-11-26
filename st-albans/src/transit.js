// Trains on the Midland Main Line & Abbey Line, and buses on their real OSM routes.
import { decodePts, cumLengths, samplePolyline, rng, hash01, clamp } from './util.js';
import { BODY } from './traffic.js';

const MPH = 0.44704;
const BUS_FREQ = { '300': 30, '301': 20, '302': 30, '304': 60, '321': 30, '357': 60, '34': 60, '84': 60, '601': 20, '602': 20, '612': 60, '724': 60, 'X10': 60, '230': 0 };
const BUS_COL = [[/arriva|green line/i, '#2ca6a4'], [/uno/i, '#6d2f8f'], [/centrebus/i, '#e98a1c'], [/sullivan/i, '#b01e2d'], [/red rose/i, '#a3182a']];

export class Transit {
  constructor(app) {
    this.app = app; this.world = app.world; this.net = app.net;
    this.R = rng(4242);
    this.trains = []; this.day = -1; this.services = [];
    this.routes = { train: [], bus: [] };
    for (const r of app.world.D.routes) {
      const [mode, ref, nameI, opI, col, seq, ptsF, stops] = r;
      const o = { mode, ref, name: app.world.s(nameI) || ref, op: app.world.s(opI) || '', col, seq, pts: decodePts(ptsF), stops: stops.map((s) => ({ x: s[0] / 10, z: s[1] / 10, name: app.world.s(s[2]) })) };
      this.routes[mode]?.push(o);
    }
    this.initRail();
    this.initBuses();
  }

  // ------------------------------------------------------------------ rail
  initRail() {
    const rails = this.app.rails;
    this.rail = [];
    for (const r of this.routes.train) {
      // dedupe + build path
      const pts = [];
      for (const p of r.pts) if (!pts.length || Math.hypot(p[0] - pts[pts.length - 1][0], p[1] - pts[pts.length - 1][1]) > 0.5) pts.push(p);
      if (pts.length < 5) continue;
      const cum = cumLengths(pts); const L = cum[cum.length - 1];
      if (L < 600) continue;
      const hs = pts.map((p) => rails.heightAt(p[0], p[1]) + 0.42);
      // station stop along the path
      let stop = null;
      const sname = /Abbey/.test(r.name) ? 'Abbey' : 'City';
      for (const s of r.stops) {
        if (s.name && !s.name.includes(sname) && !s.name.includes('St Albans')) continue;
        let bd = 1e9, ba = 0;
        for (let i = 0; i < pts.length - 1; i++) {
          const ax = pts[i][0], az = pts[i][1], bx = pts[i + 1][0], bz = pts[i + 1][1];
          const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
          const t = clamp(((s.x - ax) * dx + (s.z - az) * dz) / l2, 0, 1);
          const d = Math.hypot(s.x - ax - dx * t, s.z - az - dz * t);
          if (d < bd) { bd = d; ba = cum[i] + t * (cum[i + 1] - cum[i]); }
        }
        if (bd < 40) { stop = ba; break; }
      }
      const kind = /Thameslink/.test(r.name) ? 'tl' : /EMR|East Midlands|Midland Main Line/.test(r.name) || /East Midlands/.test(r.op) ? 'emr' : /LNWR|Abbey|West Midlands/.test(r.name + r.op) ? 'abbey' : 'other';
      const south = /→\s*(Brighton|Three Bridges|East Grinstead|Rainham|Orpington|Sutton|London|Watford)/.test(r.name) || /=\s*>\s*London/.test(r.name) || /=>\s*London/.test(r.name);
      const terminatesHere = /→\s*St Albans/.test(r.name) && !/Abbey/.test(r.name) ? 'end' : /St Albans\s*→/.test(r.name) && !/Abbey/.test(r.name) ? 'start' : null;
      this.rail.push({ r, pts, cum, L, hs, stop, kind, south, term: terminatesHere, name: r.name, ref: r.ref, col: r.col });
    }
  }
  pickRoute(kind, south, term = null) {
    const c = this.rail.filter((x) => x.kind === kind && x.south === south && (term === null || x.term === term) && (kind === 'emr' || x.stop !== null));
    return c.length ? c[Math.floor(this.R() * c.length)] : null;
  }
  buildTimetable(L) {
    const s = []; const dow = L.dow; const sun = dow === 0, sat = dow === 6;
    const add = (min, kind, south, opts = {}) => {
      const term = opts.term ?? null;
      const rt = opts.route || this.pickRoute(kind, south, term) || this.pickRoute(kind, south);
      if (!rt) return;
      s.push({ min, rt, kind, stopping: opts.stopping ?? kind !== 'emr', cars: opts.cars, term: rt.term, south, dest: opts.dest });
    };
    for (let h = 0; h < 24; h++) {
      const peak = !sun && !sat && ((h >= 6 && h < 9) || (h >= 16 && h < 19));
      const night = h < 5 || h >= 24;
      if (h >= 1 && h < 5) { // Thameslink night service
        if (!sun) { add(h * 60 + 13, 'tl', true, { cars: 8 }); add(h * 60 + 43, 'tl', false, { cars: 8 }); }
        continue;
      }
      const tlS = sun ? [5, 20, 35, 50] : peak ? [2, 9, 13, 17, 24, 28, 32, 39, 43, 47, 54, 58] : [2, 9, 17, 24, 32, 39, 47, 54];
      const tlN = sun ? [12, 27, 42, 57] : peak ? [6, 10, 13, 21, 25, 28, 36, 40, 43, 51, 55, 58] : [6, 13, 21, 28, 36, 43, 51, 58];
      for (const m of tlS) add(h * 60 + m, 'tl', true, { cars: peak || this.R() < 0.4 ? 12 : 8, term: m % 15 === 9 && !sun ? 'start' : null });
      for (const m of tlN) add(h * 60 + m, 'tl', false, { cars: peak || this.R() < 0.4 ? 12 : 8, term: m % 15 === 13 && !sun ? 'end' : null });
      if (h >= 6 && h <= 22) for (const m of (sun ? [15, 45] : [4, 19, 34, 49])) { add(h * 60 + m, 'emr', true, { stopping: false, cars: this.R() < 0.5 ? 5 : 10 }); add(h * 60 + ((m + 8) % 60), 'emr', false, { stopping: false, cars: this.R() < 0.5 ? 5 : 10 }); }
      // freight on the slow lines
      if (this.R() < 0.45) add(h * 60 + Math.floor(this.R() * 60), 'tl', this.R() < 0.5, { stopping: false, cars: 22, dest: 'freight' });
    }
    // Abbey Line shuttle: departs St Albans Abbey roughly every 45 minutes
    for (let m = 6 * 60 + 2; m < 23 * 60 + 30; m += 45) {
      if (sun && m < 9 * 60) continue;
      const dep = this.rail.find((x) => x.kind === 'abbey' && /Abbey\s*→/.test(x.name));
      const arr = this.rail.find((x) => x.kind === 'abbey' && /→\s*St Albans Abbey/.test(x.name));
      if (arr) s.push({ min: m - 9, rt: arr, kind: 'abbey', stopping: true, cars: 3, term: 'end', south: false });
      if (dep) s.push({ min: m, rt: dep, kind: 'abbey', stopping: true, cars: 3, term: 'start', south: true });
    }
    s.sort((a, b) => a.min - b.min);
    return s;
  }
  // kinematics: returns head position s(t) along route given time since station event
  trainS(tr, tau) {
    // tau: seconds relative to the scheduled station time (arrival for stopping, passing for non-stop)
    const V = tr.V, b = 0.7, a = 0.55;
    if (!tr.stopping) return tr.sRef + V * tau;
    const sS = tr.sRef;
    if (tr.term === 'start') {
      if (tau < 0) return sS; // waiting in platform
      const ta = V / a; if (tau < ta) return sS + 0.5 * a * tau * tau; return sS + 0.5 * a * ta * ta + V * (tau - ta);
    }
    const tb = V / b, db = V * V / (2 * b);
    if (tau < -tb) return sS - db - V * (-tb - tau);
    if (tau < 0) { const r = -tau; return sS - 0.5 * b * r * r; }
    if (tau < tr.dwell || tr.term === 'end') return sS;
    const t2 = tau - tr.dwell, ta = V / a;
    if (t2 < ta) return sS + 0.5 * a * t2 * t2;
    return sS + 0.5 * a * ta * ta + V * (t2 - ta);
  }
  trainSpeed(tr, tau) { return (this.trainS(tr, tau + 0.5) - this.trainS(tr, tau - 0.5)); }

  updateRail(simMs, L) {
    const dayKey = L.y * 400 + L.doy;
    if (dayKey !== this.day) {
      this.day = dayKey; this.dayStart = L.dayStartUtc;
      const tt = this.buildTimetable(L);
      this.services = tt.map((sv) => ({ ...sv, at: L.dayStartUtc + sv.min * 60e3 }));
      // keep late trains from yesterday
    }
    const now = simMs;
    // spawn trains whose window covers now
    for (const sv of this.services) {
      if (sv.spawned) continue;
      const V = sv.dest === 'freight' ? 60 * MPH : sv.kind === 'emr' ? 105 * MPH : sv.kind === 'abbey' ? 45 * MPH : 75 * MPH;
      const rt = sv.rt;
      const sRef = sv.stopping && rt.stop != null ? rt.stop : (rt.stop ?? rt.L * 0.5);
      const pre = (sRef + 200) / V + (sv.stopping ? V / 0.7 / 2 : 0);
      const post = (rt.L - sRef + 400) / V + (sv.stopping ? 90 : 0);
      const tauNow = (now - sv.at) / 1000;
      if (tauNow < -pre - 5) continue;
      sv.spawned = true;
      if (tauNow > post + (sv.term === 'end' ? 240 : 0)) continue;
      const cars = sv.cars || 8;
      const carLen = sv.dest === 'freight' ? 16 : sv.kind === 'emr' ? (cars === 5 ? 24 : 23) : 20.2;
      const tr = {
        sv, rt, V, sRef, stopping: sv.stopping && rt.stop != null, term: sv.stopping ? sv.term : null, dwell: sv.kind === 'abbey' ? 50 : (L.h >= 7 && L.h < 9 ? 55 : 40),
        cars, carLen, kind: sv.dest === 'freight' ? 'freight' : sv.kind, south: sv.south, at: sv.at, pos: [], boarded: false, alighted: false,
        id: Math.floor(this.R() * 1e9), pax: 0, label: '',
      };
      const dest = (rt.name.split(/→|=>|= >/)[1] || '').trim();
      tr.label = tr.kind === 'freight' ? 'Freight · aggregates' : (tr.kind === 'tl' ? 'Thameslink ' : tr.kind === 'emr' ? 'East Midlands Railway ' : 'London Northwestern ') + (dest ? 'to ' + dest : '');
      tr.pax = tr.kind === 'freight' ? 0 : Math.round(cars * (60 + this.R() * 40) * (L.h >= 7 && L.h < 9 && tr.south ? 1.6 : 0.7));
      this.trains.push(tr);
    }
    const alive = [];
    for (const tr of this.trains) {
      const tau = (now - tr.at) / 1000;
      let s = this.trainS(tr, tau);
      const tail = s - tr.cars * (tr.carLen + 0.8);
      if (tail > tr.rt.L + 50 || (tr.term === 'end' && tau > tr.dwell + 200) || tau > 3600) continue;
      if (tr.term === 'start' && tau < -400) { alive.push(tr); tr.hidden = true; continue; }
      tr.hidden = false;
      tr.s = s; tr.v = this.trainSpeed(tr, tau);
      // station events
      if (tr.stopping && !tr.boarded && tau >= 2 && tau < tr.dwell + 60) { tr.boarded = true; this.app.sim?.trainAtStation(tr); }
      if (tr.term === 'end' && tau > tr.dwell + 120) tr.fadeOut = true;
      alive.push(tr);
    }
    this.trains = alive;
    // car poses
    for (const tr of this.trains) {
      if (tr.hidden) continue;
      tr.pos.length = 0;
      const rt = tr.rt;
      for (let k = 0; k < tr.cars; k++) {
        const sc = tr.s - k * (tr.carLen + 0.8) - tr.carLen / 2;
        if (sc < -tr.carLen || sc > rt.L + tr.carLen) { tr.pos.push(null); continue; }
        const a = samplePolyline(rt.pts, rt.cum, clamp(sc - tr.carLen * 0.35, 0, rt.L)), b = samplePolyline(rt.pts, rt.cum, clamp(sc + tr.carLen * 0.35, 0, rt.L));
        const ha = this.hAt(rt, sc - tr.carLen * 0.35), hb = this.hAt(rt, sc + tr.carLen * 0.35);
        tr.pos.push({ x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, y: (ha + hb) / 2, yaw: Math.atan2(-(b[1] - a[1]), b[0] - a[0]), pitch: Math.atan2(hb - ha, tr.carLen * 0.7), cab: k === 0 ? 1 : k === tr.cars - 1 ? 2 : 0 });
      }
    }
  }
  hAt(rt, s) {
    s = clamp(s, 0, rt.L);
    const c = rt.cum; let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (c[m] <= s) lo = m; else hi = m; }
    const t = (s - c[lo]) / ((c[hi] - c[lo]) || 1);
    return rt.hs[lo] + (rt.hs[hi] - rt.hs[lo]) * t;
  }
  nextDepartures(now, n = 6) {
    return this.services.filter((s) => s.stopping && s.rt.stop != null && s.kind === 'tl' && s.at > now - 60e3 && s.term !== 'end').slice(0, 40)
      .filter((s) => s.south).slice(0, n);
  }

  // ------------------------------------------------------------------ buses
  initBuses() {
    const net = this.net;
    this.busLines = [];
    for (const r of this.routes.bus) {
      const seq = []; for (const i of r.seq) if (i >= 0 && seq[seq.length - 1] !== i) seq.push(i);
      let path = [], best = [];
      for (let k = 0; k < seq.length - 1; k++) {
        const o = net.edgeBetween(seq[k], seq[k + 1]);
        if (o) { path.push({ e: o.e, dir: o.dir }); continue; }
        const sub = net.carAstar(seq[k], seq[k + 1]);
        if (sub && sub.length < 30) { path.push(...sub); continue; }
        if (path.length > best.length) best = path; path = [];
      }
      if (path.length > best.length) best = path;
      if (best.length < 8) continue;
      // cumulative
      const cum = [0]; for (const p of best) cum.push(cum[cum.length - 1] + p.e.len);
      const stops = [];
      for (const s of r.stops) {
        let bd = 1e9, bi = -1, bs = 0;
        for (let i = 0; i < best.length; i++) {
          const e = best[i].e; if (s.x < e.bb[0] - 30 || s.x > e.bb[2] + 30 || s.z < e.bb[1] - 30 || s.z > e.bb[3] + 30) continue;
          const pts = e.pts;
          for (let j = 0; j < pts.length - 1; j++) {
            const ax = pts[j][0], az = pts[j][1], dx = pts[j + 1][0] - ax, dz = pts[j + 1][1] - az, l2 = dx * dx + dz * dz || 1;
            const t = clamp(((s.x - ax) * dx + (s.z - az) * dz) / l2, 0, 1);
            const d = Math.hypot(s.x - ax - dx * t, s.z - az - dz * t);
            if (d < bd) { bd = d; bi = i; const al = e.cum[j] + t * (e.cum[j + 1] - e.cum[j]); bs = best[i].dir === 0 ? al : e.len - al; }
          }
        }
        if (bi >= 0 && bd < 30) stops.push({ pi: bi, s: Math.max(4, Math.min(bs, best[bi].e.len - 3)), name: s.name, x: s.x, z: s.z, g: cum[bi] + bs, waiting: [] });
      }
      stops.sort((a, b) => a.g - b.g);
      const ded = []; for (const s of stops) if (!ded.length || s.g - ded[ded.length - 1].g > 40) ded.push(s);
      let col = '#2ca6a4'; for (const [re, c] of BUS_COL) if (re.test(r.op + ' ' + r.name)) { col = c; break; }
      let dest = r.name.replace(/^Bus\s*\w+:\s*/, '');
      if (/→|=>|->/.test(dest)) dest = dest.split(/→|=>|->/).pop();
      else if (/ to /.test(dest)) dest = dest.split(/ to /).pop();
      dest = dest.replace(/\(.*?\)/g, '').replace(/Bus Station|Central Bus Station/, '').trim();
      this.busLines.push({ ref: String(r.ref).replace(/^Bus\s*/, ''), name: r.name, op: r.op, path: best, stops: ded, col, dest, next: 0, dd: /724|302|301|300/.test(r.ref) ? 0.5 : 0.25, len: cum[cum.length - 1] });
    }
  }
  updateBuses(simMs, L) {
    const traffic = this.app.traffic;
    for (const bl of this.busLines) {
      let freq = BUS_FREQ[bl.ref] ?? 60;
      if (bl.ref === '230') freq = L.dow === 3 ? 240 : 0;
      if (/Sunday/.test(bl.name) && L.dow !== 0) freq = 0;
      if (/Monday-Saturday|School/.test(bl.name) && L.dow === 0) freq = 0;
      if (/School/.test(bl.name) && !((L.h === 7 || L.h === 15) && L.dow >= 1 && L.dow <= 5)) freq = /School/.test(bl.name) ? 0 : freq;
      if (L.dow === 0 && freq) freq *= 2;
      if (L.minOfDay < 6 * 60 || L.minOfDay > 23 * 60 + 15) freq = 0;
      if (L.minOfDay > 19 * 60 && freq && freq < 30) freq = 30;
      if (!freq) continue;
      if (!bl.next) bl.next = simMs + hash01(bl.ref.length * 31 + bl.len) * freq * 60e3;
      if (simMs < bl.next) continue;
      bl.next = simMs + freq * 60e3 * (0.9 + this.R() * 0.2);
      const body = this.R() < bl.dd ? BODY.dd : BODY.bus;
      const v = traffic.spawn({ path: bl.path, body, stops: bl.stops.map((s) => ({ ...s, ref: s })), colour: bl.col, label: bl.ref + ' ' + bl.dest, route: bl, kind: 'bus', force: false });
      if (!v) { bl.next = simMs + 20e3; continue; }
      v.pax = []; v.ghostPax = Math.floor(this.R() * 14);
      v.onStop = (veh, st) => this.app.sim?.busAtStop(veh, st.ref);
      v.onArrive = () => {};
    }
  }

  update(simMs, L) { this.updateRail(simMs, L); this.updateBuses(simMs, L); }
}
