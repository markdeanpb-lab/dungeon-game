// Road traffic: Intelligent Driver Model on the real network, driving on the left,
// signal phases, give-way priority, roundabouts, zebra/pelican crossings, parking.
import { clamp, hash01, rng, obb, pointInPoly, Grid } from './util.js';

const IDM = { a: 1.3, b: 2.2, s0: 2.2, T: 1.25 };
export const BODY = { hatch: 0, saloon: 1, suv: 2, van: 3, bus: 4, dd: 5, bike: 6, taxi: 7, lorry: 8 };
// UK new-car colour mix (grey/black/white/blue dominate)
const CAR_COLS = [['#6c7075', 22], ['#18191b', 19], ['#e9e9e6', 17], ['#1f3a66', 12], ['#a8acb0', 9], ['#8e1b1b', 8], ['#3b4b3f', 3], ['#5b3f2e', 2], ['#c4c7c9', 4], ['#d06a1d', 1.5], ['#2e6aa8', 2]];

export class Traffic {
  constructor(app) {
    this.app = app; this.net = app.net; this.world = app.world;
    this.vehicles = []; this.nextId = 1;
    this.t = 0;
    this.R = rng(99);
    this.parked = []; this.parkedDirty = true;
    this.lots = [];
    this.stats = { moving: 0, avgSpeed: 0, waiting: 0 };
    for (const e of this.net.edges) { e.q = [[], []]; e.hf = app.roadB.edgeHeightFn(e); e.cross = []; e.kerbUsed = [new Set(), new Set()]; }
    this.initSignals();
    this.initCrossings();
    this.initLots();
    this.initExits();
  }

  carColour(R = this.R) { const c = R.weighted(CAR_COLS.map((x) => x[0]), CAR_COLS.map((x) => x[1])); return c; }

  // ------------------------------------------------------------ signals
  initSignals() {
    this.signals = [];
    for (const N of this.net.nodes) {
      if (N.ctrl !== 1) continue;
      const inc = N.inn.filter((o) => o.e.car);
      if (!inc.length) continue;
      const ang = (o) => {
        const e = o.e, p = e.pts; const n = p.length;
        // approach heading at the node
        const a = o.dir === 0 ? p[n - 2] : p[1], b = o.dir === 0 ? p[n - 1] : p[0];
        return Math.atan2(b[1] - a[1], b[0] - a[0]);
      };
      const a0 = ang(inc[0]);
      const groups = new Map();
      let g1 = 0;
      for (const o of inc) {
        let d = Math.abs(((ang(o) - a0) % Math.PI + Math.PI) % Math.PI); d = Math.min(d, Math.PI - d);
        const g = d < 0.7 ? 0 : 1; if (g) g1++;
        groups.set(o.e.id * 2 + o.dir, g);
      }
      const h = hash01(N.i * 7 + 3);
      const pelican = g1 === 0;
      const sig = { N, groups, pelican, offset: h * 90, g0: 22 + Math.round(h * 10), g1: 16 + Math.round(h * 6), pedReq: 0, pedUntil: 0, pedStart: 0, carRedUntil: 0, lastPed: -999 };
      sig.cycle = pelican ? 0 : sig.g0 + 5 + sig.g1 + 5 + 8;
      N.sig = sig;
      this.signals.push(sig);
    }
  }
  // 'G','A','R' for an approach; pedestrians get 'walk' during their phase
  sigState(N, e, dir) {
    const s = N.sig; const t = this.t;
    if (s.pelican) {
      if (t < s.carRedUntil - 8) return 'A';
      if (t < s.carRedUntil) return 'R';
      return 'G';
    }
    const g = s.groups.get(e.id * 2 + dir) ?? 0;
    const p = (t + s.offset) % s.cycle;
    const t1 = s.g0, t2 = t1 + 3, t3 = t2 + 2, t4 = t3 + s.g1, t5 = t4 + 3, t6 = t5 + 2;
    if (g === 0) return p < t1 ? 'G' : p < t2 ? 'A' : 'R';
    return p >= t3 && p < t4 ? 'G' : p >= t4 && p < t5 ? 'A' : 'R';
  }
  pedWalk(N) {
    const s = N.sig; if (!s) return true;
    const t = this.t;
    if (s.pelican) {
      if (t >= s.carRedUntil - 8 + 3 && t < s.carRedUntil - 1) return true;
      if (t >= s.carRedUntil + 20 && t > s.lastPed + 25) { s.carRedUntil = t + 3 + 9; s.lastPed = t; }
      return false;
    }
    const p = (t + s.offset) % s.cycle;
    return p >= s.cycle - 8 + 0.5 && p < s.cycle - 1;
  }
  // used by props for lamp colours: returns per-group colours
  sigGroupState(sig, g) {
    if (sig.pelican) return this.sigState(sig.N, null, 0);
    const p = (this.t + sig.offset) % sig.cycle;
    const t1 = sig.g0, t2 = t1 + 3, t3 = t2 + 2, t4 = t3 + sig.g1, t5 = t4 + 3;
    if (g === 0) return p < t1 ? 'G' : p < t2 ? 'A' : 'R';
    return p >= t3 && p < t4 ? 'G' : p >= t4 && p < t5 ? 'A' : 'R';
  }

  // ------------------------------------------------------------ mid-block crossings
  initCrossings() {
    this.crossings = [];
    for (const s of this.world.D.signals) {
      const x = s[0] / 10, z = s[1] / 10;
      const ne = this.net.nearestEdge(x, z, (e) => e.car, 30);
      if (!ne || ne.d > 4) continue;
      const c = { e: ne.e, along: ne.along, kind: s[2], zebra: s[3] || (s[2] === 5), x, z, until: 0, next: 0, busy: 0 };
      ne.e.cross.push(c);
      this.crossings.push(c);
    }
  }

  // ------------------------------------------------------------ car parks
  initLots() {
    const R = rng(5);
    const bGrid = this.app.buildings.grid;
    for (const a of this.app.landcover.areas) {
      if (a.k !== 'parking') continue;
      const ob = obb(a.pts);
      if (ob.area < 120) continue;
      const bays = [];
      const yaw = Math.atan2(-ob.uz, ob.ux);
      for (let u = -ob.hl + 1.3; u < ob.hl - 1.2; u += 2.5) {
        for (let v = -ob.hw + 2.6; v < ob.hw - 2.4; v += 5.2) {
          const row = Math.round((v + ob.hw) / 5.2);
          if (row % 3 === 2) continue; // aisle
          const x = ob.cx + u * ob.ux - v * ob.uz, z = ob.cz + u * ob.uz + v * ob.ux;
          if (!pointInPoly(x, z, a.pts)) continue;
          if (this.app.buildings.at(x, z)) continue;
          bays.push({ x, z, yaw: yaw + Math.PI / 2 + (row % 2 ? Math.PI : 0), car: null });
        }
      }
      if (bays.length < 4) continue;
      const near = Math.hypot(ob.cx, ob.cz);
      const station = Math.hypot(ob.cx - 1180, ob.cz - 60) < 400;
      const lot = { name: a.name, bays, cx: ob.cx, cz: ob.cz, kind: station ? 'station' : near < 900 ? 'town' : 'local', ghost: 0, base: R() };
      this.lots.push(lot);
    }
    this.lotGrid = new Grid(200);
    for (const l of this.lots) this.lotGrid.add(l.cx, l.cz, l);
  }
  lotTarget(lot, L) {
    const h = L.minOfDay / 60, wd = L.dow >= 1 && L.dow <= 5;
    const shop = Math.exp(-((h - 13) ** 2) / 12) * (L.dow === 6 ? 1.1 : L.dow === 0 ? 0.6 : 0.8);
    if (lot.kind === 'station') return wd ? clamp((h - 6) / 2.5, 0.05, 1) * clamp((20.5 - h) / 2, 0.1, 1) * 0.95 : 0.25;
    if (lot.kind === 'town') return 0.12 + 0.75 * shop + (h > 18 && h < 23 ? 0.15 : 0);
    return 0.15 + 0.3 * shop + lot.base * 0.2;
  }
  updateLots(L) {
    for (const lot of this.lots) {
      const tgt = Math.round(this.lotTarget(lot, L) * lot.bays.length);
      let cur = lot.ghost;
      let guard = 0;
      while (cur < tgt && guard++ < 6) {
        const free = lot.bays.filter((b) => !b.car); if (!free.length) break;
        const b = free[Math.floor(this.R() * free.length)];
        b.car = this.addParked(b.x, b.z, b.yaw, this.carColour(), this.R() < 0.18 ? BODY.suv : this.R() < 0.5 ? BODY.hatch : BODY.saloon, null);
        b.car.ghost = true; b.car.bay = b; cur++;
      }
      while (cur > tgt && guard++ < 12) {
        const occ = lot.bays.filter((b) => b.car && b.car.ghost); if (!occ.length) break;
        const b = occ[Math.floor(this.R() * occ.length)]; this.removeParked(b.car); b.car = null; cur--;
      }
      lot.ghost = cur;
    }
  }
  addParked(x, z, yaw, colour, body, owner) {
    const y = this.world.heightAt(x, z);
    const p = { x, y, z, yaw, colour, body, owner, i: this.parked.length };
    this.parked.push(p); this.parkedDirty = true; return p;
  }
  removeParked(p) {
    if (!p || p.i < 0) return;
    const last = this.parked.pop();
    if (last !== p) { this.parked[p.i] = last; last.i = p.i; }
    p.i = -1; this.parkedDirty = true;
  }
  // a kerbside spot near a road position (left side of travel direction)
  kerbSpot(e, along, side) {
    if (!e || !e.car || e.rank >= 4 || e.roundabout || e.len < 12) return null;
    const used = e.kerbUsed[side];
    const slot0 = Math.round(along / 5.6);
    for (let k = 0; k < 8; k++) {
      for (const sg of [1, -1]) {
        const slot = slot0 + sg * k;
        const s = slot * 5.6;
        if (s < 7 || s > e.len - 7 || used.has(slot)) continue;
        // skip mid-block crossings
        if (e.cross.some((c) => Math.abs(c.along - s) < 10)) continue;
        used.add(slot);
        const o = [0, 0, 0, 0];
        this.net.posOn(e, side, side === 0 ? s : e.len - s, o);
        const off = e.width / 2 - 1.0;
        return { x: o[0] + o[3] * off, z: o[1] - o[2] * off, yaw: Math.atan2(-o[3], o[2]), e, side, slot };
      }
    }
    return null;
  }
  freeKerb(spot) { if (spot && spot.e) spot.e.kerbUsed[spot.side].delete(spot.slot); }
  findParking(x, z) {
    // prefer a car park within 350 m
    let best = null, bd = 1e9;
    for (const l of this.lotGrid.query(x, z, 400)) {
      const d = Math.hypot(l.cx - x, l.cz - z); if (d > 400 || d >= bd) continue;
      if (l.bays.some((b) => !b.car)) { bd = d; best = l; }
    }
    if (best) {
      let bb = null, bdd = 1e9;
      for (const b of best.bays) if (!b.car) { const d = (b.x - x) ** 2 + (b.z - z) ** 2; if (d < bdd) { bdd = d; bb = b; } }
      if (bb) return { x: bb.x, z: bb.z, yaw: bb.yaw, bay: bb };
    }
    const ne = this.net.nearestEdge(x, z, (e) => e.car && e.rank < 4 && e.rank >= 0 && !e.roundabout && e.len > 14, 250);
    if (ne) { const sp = this.kerbSpot(ne.e, ne.along, this.R() < 0.5 ? 0 : 1); if (sp) return sp; }
    return null;
  }

  // ------------------------------------------------------------ exits (roads leaving the map)
  initExits() {
    const w = this.world; this.exits = [];
    for (const N of this.net.nodes) {
      if (this.net.carComp[N.i] !== this.net.mainComp) continue;
      const m = Math.min(N.x - w.minX, w.maxX - N.x, N.z - w.minZ, w.maxZ - N.z);
      if (m > 60) continue;
      const ranks = [...N.out, ...N.inn].map((o) => o.e.rank);
      if (!ranks.length || Math.max(...ranks) < 2) continue;
      if (N.out.length + N.inn.length > 2) continue;
      const nm = [...N.out, ...N.inn][0].e.name || 'road';
      this.exits.push({ N, name: nm, rank: Math.max(...ranks), out: N.out.length > 0, inn: N.inn.length > 0 });
    }
  }
  randomExit(R = this.R, needOut = true) {
    const ex = this.exits.filter((e) => (needOut ? e.inn : e.out));
    return R.weighted(ex, ex.map((e) => e.rank * e.rank));
  }

  // ------------------------------------------------------------ vehicles
  spawn(o) {
    const path = o.path;
    if (!path || !path.length) return null;
    const first = path[0];
    const q = first.e.q[first.dir];
    // don't spawn on top of another vehicle
    const s0 = o.s0 ?? 0;
    if (q.length && q[q.length - 1].s - q[q.length - 1].len < s0 + 3) { if (!o.force) return null; }
    const body = o.body ?? BODY.hatch;
    const len = body === BODY.bus ? 11.5 : body === BODY.dd ? 10.8 : body === BODY.van ? 5.4 : body === BODY.suv ? 4.7 : body === BODY.bike ? 1.8 : body === BODY.lorry ? 12 : body === BODY.saloon ? 4.8 : 4.2;
    const v = {
      id: this.nextId++, body, len, path, pi: 0, s: s0, v: o.v0 ?? 0, acc: 0, colour: o.colour || this.carColour(),
      person: o.person || null, onArrive: o.onArrive, endS: o.endS ?? path[path.length - 1].e.len - 2,
      drv: 0.88 + this.R() * 0.2, wait: 0, stops: o.stops || null, stopIdx: 0, dwell: 0, brake: 0, label: o.label || null,
      x: 0, y: 0, z: 0, yaw: 0, pitch: 0, lateral: 0, route: o.route || null, pax: o.pax || [], kind: o.kind || 'car', born: this.t, ghost: !!o.ghost,
    };
    if (body === BODY.bike) { v.bikeQ = true; first.e.bq = first.e.bq || [[], []]; first.e.bq[first.dir].push(v); }
    else q.push(v);
    this.vehicles.push(v);
    this.pose(v, true);
    return v;
  }
  queueOf(v, p = v.path[v.pi]) { return v.bikeQ ? (p.e.bq = p.e.bq || [[], []])[p.dir] : p.e.q[p.dir]; }
  remove(v) {
    const q = this.queueOf(v); const i = q.indexOf(v); if (i >= 0) q.splice(i, 1);
    v.done = true;
  }

  mustStopAt(v, N, inP, outP, dist, dt) {
    if (!outP) return false;
    const t = this.t;
    if (N.sig) {
      const st = this.sigState(N, inP.e, inP.dir);
      if (st === 'R') return true;
      if (st === 'A' && dist > (v.v * v.v) / 6 + 3) return true;
      return false;
    }
    if (N.pedUntil > t && dist > 0.5) return true;
    if (N.cdeg < 3) return false;
    // priority
    let maxOther = -1;
    for (const o of N.inn) if (o.e !== inP.e && o.e.car) maxOther = Math.max(maxOther, o.e.roundabout ? 9 : o.e.rank);
    const myRank = inP.e.roundabout ? 9 : inP.e.rank;
    const yieldReq = myRank < maxOther || N.ctrl === 4 || N.ctrl === 2 || (outP.e.roundabout && !inP.e.roundabout);
    const resOther = N.res && N.res !== v.id && N.resUntil > t;
    if (yieldReq && dist < 30) {
      let conflict = resOther;
      if (!conflict) for (const o of N.inn) {
        if (o.e === inP.e) continue;
        const oRank = o.e.roundabout ? 9 : o.e.rank;
        if (oRank < myRank && N.ctrl !== 4) continue;
        const q = o.e.q[o.dir]; if (!q.length) continue;
        const f = q[0]; const df = o.e.len - f.s;
        if (df < 35 && (df / Math.max(f.v, 0.5) < 4.5 || df < 8)) { conflict = true; break; }
      }
      if (conflict) { v.wait += dt; return v.wait < 14; }
    } else if (resOther && dist < 10 && v.wait < 8) { v.wait += dt; return true; }
    if (dist < 14 && (!resOther)) { N.res = v.id; N.resUntil = t + (dist + 14) / Math.max(v.v, 2.5) + 0.6; }
    return false;
  }

  step(dt) {
    this.t += dt;
    const net = this.net, t = this.t;
    const vs = this.vehicles;
    // 1. accelerations
    for (const v of vs) {
      if (v.done) continue;
      const p = v.path[v.pi]; const e = p.e;
      const q = this.queueOf(v);
      let gap = 1e9, lv = 0;
      const idx = q.indexOf(v);
      if (idx > 0) { const L = q[idx - 1]; gap = L.s - L.len - v.s; lv = L.v; }
      else {
        let dist = e.len - v.s;
        for (let k = v.pi + 1; k < v.path.length && k <= v.pi + 3 && dist < 120; k++) {
          const np = v.path[k]; const nq = this.queueOf(v, np);
          if (nq.length) { const last = nq[nq.length - 1]; gap = dist + last.s - last.len; lv = last.v; break; }
          dist += np.e.len;
        }
      }
      // node control at end of current edge
      const distN = e.len - v.s;
      const N = net.nodes[p.dir === 0 ? e.b : e.a];
      const outP = v.path[v.pi + 1];
      let v0 = Math.min(e.speed, outP ? Math.max(outP.e.speed, 6) : e.speed) * v.drv;
      if (v.body === BODY.bike) v0 = 5.5 * v.drv;
      if (v.body === BODY.bus || v.body === BODY.dd) v0 *= 0.92;
      if (outP && distN < 45) {
        // turning speed
        const turn = this.turnAngle(p, outP);
        const vt = turn > 1.2 ? 4 : turn > 0.6 ? 6.5 : turn > 0.3 ? 10 : 99;
        v0 = Math.min(v0, Math.sqrt(vt * vt + 2 * 1.6 * Math.max(0, distN - 4)));
      }
      if (!v.bikeQ && this.mustStopAt(v, N, p, outP, distN, dt)) {
        const stopAt = distN - (N.sig ? N.maxHW + 1.5 : N.cdeg >= 3 ? N.maxHW + 0.6 : 0.8);
        if (stopAt < gap) { gap = Math.max(stopAt, 0.05); lv = 0; }
      } else if (outP && distN > 20) v.wait = Math.max(0, v.wait - dt);
      // mid-block crossings on this edge ahead
      if (!v.bikeQ && e.cross.length) {
        for (const c of e.cross) {
          const cs = p.dir === 0 ? c.along : e.len - c.along;
          const d = cs - v.s - 2;
          if (d < -1 || d > 60) continue;
          let stop = false;
          if (c.kind === 1) stop = t < c.until; else stop = t < c.until;
          if (stop && d > -0.5 && d < gap) { gap = Math.max(0.05, d); lv = 0; }
        }
      }
      // destination / bus stop
      if (v.pi === v.path.length - 1) { const d = v.endS - v.s; if (d < gap) { gap = Math.max(0.05, d + IDM.s0); lv = 0; } }
      if (v.stops && v.stopIdx < v.stops.length) {
        const st = v.stops[v.stopIdx];
        if (st.pi === v.pi) {
          const d = st.s - v.s;
          if (d < gap && d > -2) { gap = Math.max(0.05, d + IDM.s0); lv = 0; }
          if (d < 1.5 && v.v < 0.4) {
            if (v.dwell <= 0) { v.dwell = 20 + this.R() * 25; if (v.onStop) v.onStop(v, st); }
            v.dwell -= dt; if (v.dwell <= 0) { v.stopIdx++; v.dwell = 0; }
            gap = 0.01;
          }
          if (d < -2) v.stopIdx++;
        }
      }
      const vv = v.v, dv = vv - lv;
      const sStar = IDM.s0 + Math.max(0, vv * IDM.T + (vv * dv) / (2 * Math.sqrt(IDM.a * IDM.b)));
      let a = IDM.a * (1 - Math.pow(vv / Math.max(v0, 0.1), 4) - (sStar / Math.max(gap, 0.05)) ** 2);
      v.acc = clamp(a, -8, IDM.a);
    }
    // 2. integrate
    let moving = 0, sumV = 0, waiting = 0;
    for (const v of vs) {
      if (v.done) continue;
      v.v = Math.max(0, v.v + v.acc * dt);
      v.s += v.v * dt;
      v.brake = v.acc < -0.6 || v.v < 0.2 ? 1 : 0;
      if (v.v > 0.5) { moving++; sumV += v.v; } else waiting++;
      // edge transitions
      let guard = 0;
      while (!v.done && v.s > v.path[v.pi].e.len && guard++ < 4) {
        if (v.pi >= v.path.length - 1) { v.s = v.path[v.pi].e.len; break; }
        const old = v.path[v.pi];
        const q = this.queueOf(v, old); const i = q.indexOf(v); if (i >= 0) q.splice(i, 1);
        const N = net.nodes[old.dir === 0 ? old.e.b : old.e.a];
        if (N.res === v.id) N.res = 0;
        v.s -= old.e.len; v.pi++; v.wait = 0;
        this.queueOf(v).push(v);
      }
      if (v.pi === v.path.length - 1 && v.s >= v.endS - 0.6 && v.v < 0.6 && !(v.stops && v.stopIdx < v.stops.length)) this.arrive(v);
      else if (t - v.born > 3600 * 2) this.arrive(v); // failsafe
    }
    // stuck-vehicle failsafe: very long waits teleport forward
    if ((this._stuckCheck = (this._stuckCheck || 0) + dt) > 5) {
      this._stuckCheck = 0;
      for (const v of vs) if (!v.done && v.v < 0.1 && v.wait > 60 && !(v.dwell > 0)) { v.wait = 0; this.arrive(v); }
    }
    if (vs.length > 50 && vs.some((v) => v.done)) this.vehicles = vs.filter((v) => !v.done);
    this.stats.moving = moving; this.stats.waiting = waiting; this.stats.avgSpeed = moving ? sumV / moving : 0;
    // mid-block crossing activation (pelican/zebra) driven by local footfall
    if ((this._crossT = (this._crossT || 0) + dt) > 1) {
      const busy = this.app.sim ? this.app.sim.footfall : 0.5;
      for (const c of this.crossings) {
        if (t < c.next) continue;
        const central = Math.hypot(c.x, c.z) < 700 ? 1.6 : 0.6;
        const rate = busy * central * (c.kind === 1 ? 0.6 : 0.45);
        if (this.R() < rate * this._crossT / 30) {
          c.until = t + (c.kind === 1 ? 14 : 5 + this.R() * 4); c.next = c.until + (c.kind === 1 ? 25 : 4);
          if (this.onCross) this.onCross(c);
        }
      }
      this._crossT = 0;
    }
  }
  turnAngle(p, o) {
    const a = p.e.pts, b = o.e.pts;
    const ai = p.dir === 0 ? a.length - 2 : 1, aj = p.dir === 0 ? a.length - 1 : 0;
    const bi = o.dir === 0 ? 0 : b.length - 1, bj = o.dir === 0 ? 1 : b.length - 2;
    const d1 = Math.atan2(a[aj][1] - a[ai][1], a[aj][0] - a[ai][0]), d2 = Math.atan2(b[bj][1] - b[bi][1], b[bj][0] - b[bi][0]);
    let d = Math.abs(d2 - d1); if (d > Math.PI) d = 2 * Math.PI - d; return d;
  }
  arrive(v) {
    if (v.done) return;
    this.remove(v);
    if (v.onArrive) v.onArrive(v);
  }
  // world pose for rendering
  pose(v, snap) {
    const p = v.path[v.pi]; const e = p.e;
    const o = this._o || (this._o = [0, 0, 0, 0]);
    this.net.posOn(e, p.dir, Math.min(v.s, e.len), o);
    let off;
    if (v.body === BODY.bike) off = e.width / 2 - 0.7;
    else if (e.ow !== 0 || e.roundabout) off = (e.lanes > 1 ? 1.6 : 0);
    else off = Math.min(e.width / 4, 1.8);
    v.lateral += (off - v.lateral) * (snap ? 1 : 0.15);
    const x = o[0] + o[3] * v.lateral, z = o[1] - o[2] * v.lateral;
    const along = p.dir === 0 ? v.s : e.len - v.s;
    const y = e.hf(x, z, along) + (e.bridge ? 0.07 : 0.07);
    const yaw = Math.atan2(-o[3], o[2]);
    if (snap) { v.x = x; v.z = z; v.y = y; v.yaw = yaw; }
    else {
      v.x = x; v.z = z; v.y = y;
      let d = yaw - v.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      v.yaw += d * 0.25;
    }
    const L = v.len * 0.45;
    const yf = e.hf(x + o[2] * L, z + o[3] * L, along + L), yb = e.hf(x - o[2] * L, z - o[3] * L, along - L);
    v.pitch = Math.atan2(yf - yb, 2 * L);
  }
}
