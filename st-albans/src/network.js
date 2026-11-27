// Road & footpath network: decoding, graph, routing (A*, cached Dijkstra trees).
import { decodePts, cumLengths, MinHeap, Grid, distToSeg } from './util.js';

const WIDTH = { motorway: 11, trunk: 8.5, primary: 7.4, secondary: 7.0, tertiary: 6.4, unclassified: 5.6, residential: 5.6, living_street: 5,
  service: 3.8, pedestrian: 7, footway: 1.9, path: 1.6, cycleway: 2.4, steps: 2, track: 3.2, bridleway: 2.2 };
const CAR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
export const RANK = { motorway: 7, trunk: 6, primary: 5, secondary: 4, tertiary: 3, unclassified: 2, residential: 1, living_street: 1, service: 0 };
const SPEED_MPH = { motorway: 70, trunk: 50, primary: 30, secondary: 30, tertiary: 30, unclassified: 30, residential: 20, living_street: 10, service: 10 };

export class Network {
  constructor(world) {
    this.world = world;
    const D = world.D, hwNames = world.enums.hw;
    this.nodes = D.nodes.map((n, i) => ({ i, x: n[0] / 10, z: n[1] / 10, ctrl: n[2], out: [], inn: [], fadj: [], deg: 0, cdeg: 0,
      res: -1, resUntil: 0, pedUntil: 0, sig: null, maxHW: 0, name: null }));
    this.edges = [];
    for (const e of D.edges) {
      const hw = hwNames[e[2]];
      const pts = decodePts(e[11]);
      const fl = e[6];
      const lanes = e[4];
      let width = e[8] ? e[8] / 10 : (lanes > 0 && CAR.has(hw) ? Math.max(lanes * 3.2, WIDTH[hw]) : WIDTH[hw]);
      if (hw === 'service' && (fl & 128)) width = 5.5;
      if (e[10] && CAR.has(hw)) width = Math.min(width, 4.5); // slip roads
      if ((fl & 4) && CAR.has(hw)) width = Math.max(width * 0.8, 5); // roundabouts are one-way
      if (e[3] !== 0 && CAR.has(hw) && !(fl & 4)) width = Math.max(width * 0.75, 4);
      const edge = {
        id: this.edges.length, a: e[0], b: e[1], hw, ow: e[3], lanes, ms: e[5] || SPEED_MPH[hw] || 20, fl, layer: e[7],
        width, name: world.s(e[9]), link: !!e[10], pts, cum: null, len: 0,
        car: CAR.has(hw), drivable: CAR.has(hw) && !(fl & 8), foot: !(fl & 64), pave: !!(fl & 32) && CAR.has(hw) && hw !== 'service',
        bridge: !!(fl & 1), tunnel: !!(fl & 2), roundabout: !!(fl & 4), unpaved: !!(fl & 256), lit: !!(fl & 16),
        rank: RANK[hw] ?? -1, lanesQ: [[], []],
      };
      edge.cum = cumLengths(pts); edge.len = edge.cum[pts.length - 1];
      edge.speed = edge.ms * 0.44704;
      this.edges.push(edge);
    }
    // adjacency
    for (const e of this.edges) {
      const A = this.nodes[e.a], B = this.nodes[e.b];
      A.deg++; B.deg++;
      if (e.car) { A.cdeg++; B.cdeg++; A.maxHW = Math.max(A.maxHW, e.width / 2); B.maxHW = Math.max(B.maxHW, e.width / 2); }
      if (e.drivable) {
        if (e.ow >= 0) { A.out.push({ e, dir: 0, to: e.b }); B.inn.push({ e, dir: 0, from: e.a }); }
        if (e.ow <= 0) { B.out.push({ e, dir: 1, to: e.a }); A.inn.push({ e, dir: 1, from: e.b }); }
      }
      if (e.foot) { A.fadj.push({ e, to: e.b, dir: 0 }); B.fadj.push({ e, to: e.a, dir: 1 }); }
      if (e.name) { if (!A.name) A.name = e.name; if (!B.name) B.name = e.name; }
    }
    // spatial index of edges
    this.grid = new Grid(60);
    for (const e of this.edges) {
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
      for (const p of e.pts) { x0 = Math.min(x0, p[0]); z0 = Math.min(z0, p[1]); x1 = Math.max(x1, p[0]); z1 = Math.max(z1, p[1]); }
      e.bb = [x0, z0, x1, z1];
      this.grid.addBox(x0, z0, x1, z1, e);
    }
    this.nodeGrid = new Grid(80);
    for (const n of this.nodes) this.nodeGrid.add(n.x, n.z, n);
    this.treeCache = new Map();
    this.carTreeCache = new Map();
    this.compStats();
  }

  compStats() {
    // largest connected drivable component (ignore islands for spawning)
    const comp = new Int32Array(this.nodes.length).fill(-1);
    let best = -1, bestN = 0, c = 0;
    for (const n of this.nodes) {
      if (comp[n.i] >= 0 || !n.out.length) continue;
      const st = [n.i]; comp[n.i] = c; let cnt = 0;
      while (st.length) {
        const i = st.pop(); cnt++;
        const N = this.nodes[i];
        for (const o of N.out) if (comp[o.to] < 0) { comp[o.to] = c; st.push(o.to); }
        for (const o of N.inn) if (comp[o.from] < 0) { comp[o.from] = c; st.push(o.from); }
      }
      if (cnt > bestN) { bestN = cnt; best = c; }
      c++;
    }
    this.carComp = comp; this.mainComp = best;
    const fc = new Int32Array(this.nodes.length).fill(-1); c = 0; best = -1; bestN = 0;
    for (const n of this.nodes) {
      if (fc[n.i] >= 0 || !n.fadj.length) continue;
      const st = [n.i]; fc[n.i] = c; let cnt = 0;
      while (st.length) { const i = st.pop(); cnt++; for (const o of this.nodes[i].fadj) if (fc[o.to] < 0) { fc[o.to] = c; st.push(o.to); } }
      if (cnt > bestN) { bestN = cnt; best = c; }
      c++;
    }
    this.footComp = fc; this.mainFoot = best;
  }

  // nearest point on network
  nearestEdge(x, z, filter, maxR = 200) {
    let best = null, bd = 1e9;
    for (let r = 40; r <= maxR && !best; r *= 2) {
      const cand = this.grid.query(x, z, r);
      for (const e of cand) {
        if (filter && !filter(e)) continue;
        if (x < e.bb[0] - r || x > e.bb[2] + r || z < e.bb[1] - r || z > e.bb[3] + r) continue;
        const p = e.pts;
        for (let i = 0; i < p.length - 1; i++) {
          const [d, t] = distToSeg(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]);
          if (d < bd) { bd = d; best = { e, d, along: e.cum[i] + t * (e.cum[i + 1] - e.cum[i]), seg: i }; }
        }
      }
    }
    return best;
  }
  nearestNode(x, z, filter, maxR = 300) {
    let best = null, bd = 1e9;
    for (let r = 60; r <= maxR * 2 && !best; r *= 2) {
      for (const n of this.nodeGrid.query(x, z, r)) {
        if (filter && !filter(n)) continue;
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d < bd) { bd = d; best = n; }
      }
    }
    return best;
  }
  footNode(x, z) { return this.nearestNode(x, z, (n) => this.footComp[n.i] === this.mainFoot); }
  carNode(x, z) { return this.nearestNode(x, z, (n) => this.carComp[n.i] === this.mainComp && n.out.length > 0 && n.inn.length > 0); }

  // ---------- pedestrian routing: Dijkstra tree rooted at target (undirected) ----------
  footTree(target) {
    let t = this.treeCache.get(target);
    if (t) return t;
    const N = this.nodes.length;
    const dist = new Float64Array(N).fill(Infinity), via = new Int32Array(N).fill(-1);
    const h = new MinHeap(); dist[target] = 0; h.push(0, target);
    while (h.size) {
      const d = h.peekKey(), i = h.pop();
      if (d > dist[i]) continue;
      for (const o of this.nodes[i].fadj) {
        const e = o.e;
        let w = e.len;
        if (e.car && !e.pave && e.rank >= 3) w *= 1.6;
        if (e.hw === 'steps') w *= 1.4;
        const nd = d + w;
        if (nd < dist[o.to]) { dist[o.to] = nd; via[o.to] = e.id; h.push(nd, o.to); }
      }
    }
    t = { via: Int16Array.from(via) };
    if (this.treeCache.size > (this.footCap || 2600)) this.treeCache.delete(this.treeCache.keys().next().value);
    this.treeCache.set(target, t);
    return t;
  }
  // path from node s to target as list of {e, dir}
  footPath(s, target) {
    if (s === target) return [];
    const t = this.footTree(target);
    if (t.via[s] < 0) return null;
    const out = []; let i = s, guard = 0;
    while (i !== target && guard++ < 5000) {
      const e = this.edges[t.via[i]];
      const dir = e.a === i ? 0 : 1;
      out.push({ e, dir });
      i = dir === 0 ? e.b : e.a;
    }
    return out;
  }

  // ---------- car routing: reverse Dijkstra tree towards target over directed graph ----------
  carTree(target) {
    let t = this.carTreeCache.get(target);
    if (t) return t;
    const N = this.nodes.length;
    const cost = new Float64Array(N).fill(Infinity), nxt = new Int32Array(N).fill(-1), ndir = new Int8Array(N);
    const h = new MinHeap(); cost[target] = 0; h.push(0, target);
    while (h.size) {
      const d = h.peekKey(), i = h.pop();
      if (d > cost[i]) continue;
      for (const o of this.nodes[i].inn) {
        const e = o.e;
        const w = e.len / (e.speed || 8) + (this.nodes[o.from].ctrl === 1 ? 12 : 2) + (e.hw === 'service' ? e.len * 0.2 : 0);
        const nd = d + w;
        if (nd < cost[o.from]) { cost[o.from] = nd; nxt[o.from] = e.id; ndir[o.from] = o.dir; h.push(nd, o.from); }
      }
    }
    t = { nxt: Int16Array.from(nxt), ndir };
    if (this.carTreeCache.size > (this.footCap || 2600) * 0.6) this.carTreeCache.delete(this.carTreeCache.keys().next().value);
    this.carTreeCache.set(target, t);
    return t;
  }
  carPath(s, target) {
    if (s === target) return [];
    const t = this.carTree(target);
    if (t.nxt[s] < 0) return null;
    const out = []; let i = s, guard = 0;
    while (i !== target && guard++ < 5000) {
      const e = this.edges[t.nxt[i]]; const dir = t.ndir[i];
      out.push({ e, dir });
      i = dir === 0 ? e.b : e.a;
    }
    return out;
  }
  // forward tree from a source: path from s to anywhere
  carTreeFrom(s) {
    this.fwdCache = this.fwdCache || new Map();
    let t = this.fwdCache.get(s);
    if (t) return t;
    const N = this.nodes.length;
    const cost = new Float64Array(N).fill(Infinity), pe = new Int32Array(N).fill(-1), pd = new Int8Array(N);
    const h = new MinHeap(); cost[s] = 0; h.push(0, s);
    while (h.size) {
      const d = h.peekKey(), i = h.pop();
      if (d > cost[i]) continue;
      for (const o of this.nodes[i].out) {
        const e = o.e;
        const w = e.len / (e.speed || 8) + (this.nodes[o.to].ctrl === 1 ? 12 : 2) + (e.hw === 'service' ? e.len * 0.2 : 0);
        const nd = d + w;
        if (nd < cost[o.to]) { cost[o.to] = nd; pe[o.to] = e.id; pd[o.to] = o.dir; h.push(nd, o.to); }
      }
    }
    t = { pe: Int16Array.from(pe), pd };
    if (this.fwdCache.size > 800) this.fwdCache.delete(this.fwdCache.keys().next().value);
    this.fwdCache.set(s, t);
    return t;
  }
  carPathFrom(s, target) {
    if (s === target) return [];
    const t = this.carTreeFrom(s);
    if (t.pe[target] < 0) return null;
    const out = []; let i = target, guard = 0;
    while (i !== s && guard++ < 5000) { const e = this.edges[t.pe[i]]; const dir = t.pd[i]; out.push({ e, dir }); i = dir === 0 ? e.a : e.b; }
    return out.reverse();
  }
  // A* for one-off car trips
  carAstar(s, target) {
    const N = this.nodes.length; const T = this.nodes[target];
    const g = new Map(), from = new Map(); const h = new MinHeap();
    g.set(s, 0); h.push(0, s); let it = 0;
    while (h.size && it++ < 40000) {
      const i = h.pop();
      if (i === target) break;
      const gi = g.get(i);
      for (const o of this.nodes[i].out) {
        const e = o.e; const w = e.len / (e.speed || 8) + (this.nodes[o.to].ctrl === 1 ? 12 : 2);
        const ng = gi + w;
        if (ng < (g.get(o.to) ?? Infinity)) {
          g.set(o.to, ng); from.set(o.to, o);
          const n = this.nodes[o.to];
          h.push(ng + Math.hypot(n.x - T.x, n.z - T.z) / 18, o.to);
        }
      }
    }
    if (!from.has(target)) return null;
    const out = []; let i = target, guard = 0;
    while (i !== s && guard++ < 5000) { const o = from.get(i); out.push({ e: o.e, dir: o.dir }); i = o.dir === 0 ? o.e.a : o.e.b; }
    return out.reverse();
  }
  edgeBetween(a, b) {
    for (const o of this.nodes[a].out) if (o.to === b) return o;
    return null;
  }
  // world position along an edge in travel direction
  posOn(e, dir, s, out) {
    const d = dir === 0 ? s : e.len - s;
    const p = e.pts, cum = e.cum, n = p.length;
    let lo = 0, hi = n - 1;
    if (d <= 0) { lo = 0; hi = 1; } else if (d >= e.len) { lo = n - 2; hi = n - 1; }
    else while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
    const L = cum[hi] - cum[lo] || 1e-6; const t = Math.min(1, Math.max(0, (d - cum[lo]) / L));
    let dx = (p[hi][0] - p[lo][0]) / L, dz = (p[hi][1] - p[lo][1]) / L;
    if (dir === 1) { dx = -dx; dz = -dz; }
    out[0] = p[lo][0] + (p[hi][0] - p[lo][0]) * t; out[1] = p[lo][1] + (p[hi][1] - p[lo][1]) * t; out[2] = dx; out[3] = dz;
    return out;
  }
}
