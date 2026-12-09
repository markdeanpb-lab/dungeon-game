// World: builds the St Albans streets from map.json (OpenStreetMap), road graph, kerbside slots, collision field.
import * as THREE from 'three';
import * as TX from './textures.js';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';

export const v3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y); // world (x east, y north, h up) -> three

const DEAD_END_SIGNS = [
  ['ROAD CLOSED', 'NOBODY LEAVES'], ['ROAD CLOSED', 'POTHOLE SURVEY'], ['MARKET DAY', 'NO ENTRY'], ['ROAD CLOSED', 'SORRY NOT SORRY'],
];

export class World {
  constructor(scene, map) {
    this.scene = scene; this.map = map;
    this.nodes = map.nodes.map(([x, y], i) => ({ i, x, y, edges: [] }));
    this.edges = map.edges.map((e, i) => {
      const road = map.roads[e.road], pts = e.pts, cum = [0];
      for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
      return { i, a: e.a, b: e.b, pts, cum, len: cum[cum.length - 1], w: road.w, name: road.name };
    });
    for (const e of this.edges) { this.nodes[e.a].edges.push(e.i); this.nodes[e.b].edges.push(e.i); }
    for (const e of this.edges) e.deadEnd = this.nodes[e.a].edges.length === 1 || this.nodes[e.b].edges.length === 1;
    this.blocked = new Set();
    this.buildSlots();
    this.buildCollision();
  }

  // ---------- geometry queries ----------
  pointAt(e, s) {
    s = Math.max(0, Math.min(e.len, s));
    let k = 1; while (k < e.cum.length - 1 && e.cum[k] < s) k++;
    const p0 = e.pts[k - 1], p1 = e.pts[k], L = e.cum[k] - e.cum[k - 1] || 1, t = (s - e.cum[k - 1]) / L;
    const tx = (p1[0] - p0[0]) / L, ty = (p1[1] - p0[1]) / L;
    return { x: p0[0] + (p1[0] - p0[0]) * t, y: p0[1] + (p1[1] - p0[1]) * t, tx, ty };
  }
  project(x, y) { // nearest point on any edge
    let best = null;
    for (const e of this.edges) {
      for (let k = 1; k < e.pts.length; k++) {
        const [ax, ay] = e.pts[k - 1], [bx, by] = e.pts[k], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
        let t = ((x - ax) * dx + (y - ay) * dy) / L2; t = Math.max(0, Math.min(1, t));
        const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(x - px, y - py);
        if (!best || d < best.d) {
          const L = Math.sqrt(L2), tx = dx / L, ty = dy / L;
          best = { e, s: e.cum[k - 1] + t * L, d, x: px, y: py, tx, ty, lat: (x - px) * -ty + (y - py) * tx };
        }
      }
    }
    return best;
  }

  // ---------- kerbside parking slots ----------
  buildSlots() {
    this.slots = [];
    const SL = 6.3;
    for (const e of this.edges) {
      const degA = this.nodes[e.a].edges.length, degB = this.nodes[e.b].edges.length;
      const m0 = degA > 1 ? 13 : 10, m1 = degB > 1 ? 13 : 10;
      const usable = e.len - m0 - m1; if (usable < SL) continue;
      const n = Math.floor(usable / SL), start = m0 + (usable - n * SL) / 2 + SL / 2;
      e.slotRange = [start - SL / 2, start + (n - .5) * SL];
      for (const side of [1, -1]) for (let k = 0; k < n; k++) {
        const s = start + k * SL, p = this.pointAt(e, s), off = e.w / 2 - 1.15;
        // skip if the kerb curves a lot here
        const p2 = this.pointAt(e, s + 2.5), p1 = this.pointAt(e, s - 2.5);
        if (Math.abs(p2.tx * p1.ty - p2.ty * p1.tx) > .2) continue;
        this.slots.push({ id: this.slots.length, e, s, side, x: p.x - p.ty * off * side, y: p.y + p.tx * off * side, h: Math.atan2(p.ty, p.tx), len: SL });
      }
    }
  }

  // ---------- collision: signed distance field of drivable road ----------
  buildCollision() {
    const [x0, y0, x1, y1] = this.map.area, R = 2; // 2 cells per metre
    const W = Math.ceil((x1 - x0) * R), H = Math.ceil((y1 - y0) * R);
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    const tp = (x, y) => [(x - x0) * R, (y1 - y) * R];
    g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.fillStyle = '#fff';
    for (const p of this.map.roadPoly) {
      g.beginPath();
      for (const ring of [p.o, ...p.h]) { ring.forEach(([x, y], k) => { const [a, b] = tp(x, y); k ? g.lineTo(a, b) : g.moveTo(a, b); }); g.closePath(); }
      g.fill('evenodd');
    }
    // dead-end barriers
    this.deadEnds = [];
    g.strokeStyle = '#000'; g.lineWidth = 1.2 * R;
    for (const n of this.nodes) if (n.edges.length === 1) {
      const e = this.edges[n.edges[0]], atA = e.a === n.i, s = atA ? 2.5 : e.len - 2.5, p = this.pointAt(e, s);
      const dir = atA ? 1 : -1; // direction pointing back into the play area
      this.deadEnds.push({ e, s, x: p.x, y: p.y, tx: p.tx * dir, ty: p.ty * dir, w: e.w });
      const hw = e.w / 2 + 1, [a1, b1] = tp(p.x - p.ty * hw, p.y + p.tx * hw), [a2, b2] = tp(p.x + p.ty * hw, p.y - p.tx * hw);
      g.beginPath(); g.moveTo(a1, b1); g.lineTo(a2, b2); g.stroke();
    }
    const img = g.getImageData(0, 0, W, H).data, N = W * H;
    const inside = new Uint8Array(N); for (let i = 0; i < N; i++) inside[i] = img[i * 4] > 127 ? 1 : 0;
    const dt = (mask) => { // chamfer distance to nearest cell where mask==0
      const d = new Float32Array(N), INF = 1e6, a = 1, b = 1.4142;
      for (let i = 0; i < N; i++) d[i] = mask[i] ? INF : 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x; if (!d[i]) continue; let v = d[i];
        if (x > 0) v = Math.min(v, d[i - 1] + a);
        if (y > 0) { v = Math.min(v, d[i - W] + a); if (x > 0) v = Math.min(v, d[i - W - 1] + b); if (x < W - 1) v = Math.min(v, d[i - W + 1] + b); }
        d[i] = v;
      }
      for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
        const i = y * W + x; if (!d[i]) continue; let v = d[i];
        if (x < W - 1) v = Math.min(v, d[i + 1] + a);
        if (y < H - 1) { v = Math.min(v, d[i + W] + a); if (x < W - 1) v = Math.min(v, d[i + W + 1] + b); if (x > 0) v = Math.min(v, d[i + W - 1] + b); }
        d[i] = v;
      }
      return d;
    };
    const din = dt(inside), outside = new Uint8Array(N); for (let i = 0; i < N; i++) outside[i] = 1 - inside[i];
    const dout = dt(outside), sd = new Float32Array(N);
    for (let i = 0; i < N; i++) sd[i] = (inside[i] ? din[i] - .5 : -(dout[i] - .5)) / R;
    this.sdf = { sd, W, H, x0, y1, R };
  }
  sd(x, y) { // bilinear sample of signed distance (metres, + = inside road)
    const { sd, W, H, x0, y1, R } = this.sdf;
    let fx = (x - x0) * R - .5, fy = (y1 - y) * R - .5;
    if (fx < 0 || fy < 0 || fx >= W - 1 || fy >= H - 1) return -10;
    const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * W + ix;
    return (sd[i] * (1 - tx) + sd[i + 1] * tx) * (1 - ty) + (sd[i + W] * (1 - tx) + sd[i + W + 1] * tx) * ty;
  }
  sdGrad(x, y) { const h = .5; return [(this.sd(x + h, y) - this.sd(x - h, y)) / (2 * h), (this.sd(x, y + h) - this.sd(x, y - h)) / (2 * h)]; }

  // ---------- routing ----------
  other(e, n) { return e.a === n ? e.b : e.a; }
  // Dijkstra from a set of {node, cost} seeds; returns dist & prev edge
  dijkstra(seeds) {
    const dist = new Array(this.nodes.length).fill(Infinity), prev = new Array(this.nodes.length).fill(null);
    const q = [];
    for (const s of seeds) if (s.cost < dist[s.node]) { dist[s.node] = s.cost; q.push(s.node); }
    while (q.length) {
      q.sort((a, b) => dist[b] - dist[a]); const n = q.pop();
      for (const ei of this.nodes[n].edges) {
        if (this.blocked.has(ei)) continue;
        const e = this.edges[ei], m = this.other(e, n), c = dist[n] + e.len;
        if (c < dist[m]) { dist[m] = c; prev[m] = { e: ei, from: n }; q.push(m); }
      }
    }
    return { dist, prev };
  }
  // Route from a car position/heading to an edge position. Returns {cost, steps:[{e, s0, s1}]}.
  // U-turns are only cheap where there is room: at a dead end (turn at the barrier) or near a junction.
  route(from, heading, toE, toS) {
    const fe = from.e, fwd = Math.cos(heading) * from.tx + Math.sin(heading) * from.ty >= 0 ? 1 : -1;
    const fNode = fwd > 0 ? fe.b : fe.a, bNode = fwd > 0 ? fe.a : fe.b, endS = n => n === fe.a ? 0 : fe.len;
    const deadF = this.nodes[fNode].edges.length === 1, turnS = fwd > 0 ? fe.len - 7 : 7;
    const nearNode = Math.min(from.s, fe.len - from.s) < 14;
    let direct = null;
    if (fe === toE) {
      if ((toS - from.s) * fwd > -2) direct = { cost: Math.abs(toS - from.s), steps: [{ e: fe, s0: from.s, s1: toS }] };
      else if (deadF) direct = { cost: Math.abs(turnS - from.s) + Math.abs(turnS - toS) + 15, steps: [{ e: fe, s0: from.s, s1: turnS }, { e: fe, s0: turnS, s1: toS }] };
      if (direct && (fwd * (toS - from.s) > -2)) return direct;
    }
    const seeds = [];
    if (!deadF) seeds.push({ node: fNode, cost: fwd > 0 ? fe.len - from.s : from.s });
    const back = Math.abs(endS(bNode) - from.s);
    const uCost = deadF ? Math.abs(turnS - from.s) * 2 + 15 : nearNode || fe.deadEnd ? 30 : 400;
    seeds.push({ node: bNode, cost: back + uCost });
    const { dist, prev } = this.dijkstra(seeds);
    let best = direct ? { c: direct.cost, direct: true } : null;
    for (const [end, extra] of [[toE.a, toS], [toE.b, toE.len - toS]]) {
      const c = dist[end] + extra; if (c < (best?.c ?? Infinity)) best = { c, end };
    }
    if (!best || !isFinite(best.c)) return null;
    if (best.direct) return direct;
    const chain = []; let n = best.end;
    while (prev[n]) { chain.unshift(prev[n]); n = prev[n].from; }
    const startNode = n, steps = [];
    if (startNode === bNode && deadF) steps.push({ e: fe, s0: from.s, s1: turnS }, { e: fe, s0: turnS, s1: endS(bNode) });
    else steps.push({ e: fe, s0: from.s, s1: endS(startNode) });
    for (const p of chain) { const e = this.edges[p.e]; steps.push({ e, s0: p.from === e.a ? 0 : e.len, s1: p.from === e.a ? e.len : 0 }); }
    steps.push({ e: toE, s0: best.end === toE.a ? 0 : toE.len, s1: toS });
    return { cost: best.c, steps };
  }
  // Sample a route into waypoints with lane offset (positive = left of travel)
  sampleSteps(steps, laneOff, step = 2) {
    const out = [];
    for (const st of steps) {
      const L = Math.abs(st.s1 - st.s0), dir = st.s1 >= st.s0 ? 1 : -1, n = Math.max(1, Math.ceil(L / step));
      for (let k = out.length ? 1 : 0; k <= n; k++) {
        const s = st.s0 + dir * L * k / n, p = this.pointAt(st.e, s), tx = p.tx * dir, ty = p.ty * dir;
        const off = Math.min(laneOff, st.e.w / 2 - 3.1 + 1.1);
        out.push({ x: p.x - ty * off, y: p.y + tx * off, e: st.e, s });
      }
    }
    return out;
  }
  // random cruising route of a few edges (no dead ends, no U-turns)
  cruise(from, heading) {
    const fwd = Math.cos(heading) * from.tx + Math.sin(heading) * from.ty >= 0 ? 1 : -1;
    let e = from.e, node = fwd > 0 ? e.b : e.a;
    const steps = [{ e, s0: from.s, s1: fwd > 0 ? e.len : 0 }];
    if (this.nodes[node].edges.length === 1) { // heading into a dead end: turn round at the barrier
      const turnS = fwd > 0 ? e.len - 7 : 7;
      node = fwd > 0 ? e.a : e.b; steps[0] = { e, s0: from.s, s1: turnS }; steps.push({ e, s0: turnS, s1: fwd > 0 ? 0 : e.len });
    }
    for (let k = 0; k < 4; k++) {
      const choices = this.nodes[node].edges.filter(ei => ei !== e.i && !this.edges[ei].deadEnd && !this.blocked.has(ei));
      const pool = choices.length ? choices : this.nodes[node].edges.filter(ei => ei !== e.i);
      if (!pool.length) break;
      e = this.edges[pool[Math.floor(Math.random() * pool.length)]];
      const s0 = node === e.a ? 0 : e.len, s1 = node === e.a ? e.len : 0;
      steps.push({ e, s0, s1 }); node = this.other(e, node);
    }
    return steps;
  }

  // =====================================================================
  // Rendering
  // =====================================================================
  build(renderer) {
    TX.setAniso(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
    const S = this.scene, map = this.map;
    const mats = this.mats = {
      grass: new THREE.MeshLambertMaterial({ map: TX.grass() }),
      road: new THREE.MeshLambertMaterial({ map: TX.asphalt() }),
      pave: new THREE.MeshLambertMaterial({ map: TX.paving() }),
      slate: new THREE.MeshLambertMaterial({ map: TX.slate() }),
      flat: new THREE.MeshLambertMaterial({ color: 0x6b6f78 }),
      mark: new THREE.MeshBasicMaterial({ vertexColors: true }),
      wall: new THREE.MeshLambertMaterial({ vertexColors: true }),
      stone: new THREE.MeshLambertMaterial({ color: 0xc9bfa7 }),
    };
    mats.grass.map.repeat.set(1 / 9, 1 / 9); mats.road.map.repeat.set(1 / 7, 1 / 7); mats.pave.map.repeat.set(1 / 3.2, 1 / 3.2);
    mats.slate.map.repeat.set(1 / 2.6, 1 / 2.6);
    this.facades = [
      { brick: '#9c4a32', mortar: '#d8c8b0', trim: '#efe7d6' },
      { brick: '#c79a62', mortar: '#ece0c8', trim: '#f6f1e6' },
      { brick: '#8a3d2c', mortar: '#cdbfa8', trim: '#f2eadb' },
      { brick: '#efe6d2', mortar: '#efe6d2', trim: '#ffffff', render: true },
      { brick: '#b85d3d', mortar: '#e4d4bc', trim: '#ffffff' },
    ].map((st, i) => new THREE.MeshLambertMaterial({ map: TX.facade(st, i * 17 + 3) }));

    // ground
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), mats.grass);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    const gpos = ground.geometry.attributes.position, guv = ground.geometry.attributes.uv;
    for (let i = 0; i < gpos.count; i++) guv.setXY(i, gpos.getX(i), gpos.getY(i));
    S.add(ground);

    const shapesOf = (polys) => polys.map(p => {
      const sh = new THREE.Shape(p.o.map(([x, y]) => new THREE.Vector2(x, y)));
      sh.holes = p.h.map(h => new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
      return sh;
    });
    // road
    const rg = new THREE.ShapeGeometry(shapesOf(map.roadPoly)); rg.rotateX(-Math.PI / 2); rg.translate(0, .03, 0);
    const road = new THREE.Mesh(rg, mats.road); road.receiveShadow = true; S.add(road);
    // pavement with kerbs
    const pg = new THREE.ExtrudeGeometry(shapesOf(map.pavePoly), { depth: .15, bevelEnabled: false });
    pg.rotateX(-Math.PI / 2);
    const pave = new THREE.Mesh(pg, mats.pave); pave.receiveShadow = true; S.add(pave);

    this.buildMarkings();
    this.buildBuildings();
    this.buildWalls();
    this.buildTrees();
    this.buildStreetFurniture();
  }

  buildMarkings() {
    const pos = [], col = [];
    const quad = (x, y, tx, ty, len, wid, c, h = .05) => {
      const nx = -ty, ny = tx, hl = len / 2, hw = wid / 2;
      const P = [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([a, b]) => [x + tx * a + nx * b, y + ty * a + ny * b]);
      for (const k of [0, 1, 2, 0, 2, 3]) { pos.push(P[k][0], h, -P[k][1]); col.push(c.r, c.g, c.b); }
    };
    const Y = new THREE.Color('#f2c811'), Wt = new THREE.Color('#f4f4f0');
    for (const e of this.edges) {
      const r0 = e.slotRange ? e.slotRange[0] : e.len / 2, r1 = e.slotRange ? e.slotRange[1] : e.len / 2;
      for (const side of [1, -1]) {
        const off = (e.w / 2 - .35) * side;
        // double yellows outside the bay range
        for (let s = 0.5; s < e.len - .5; s += 1) {
          if (s > r0 - .5 && s < r1 + .5) continue;
          const p = this.pointAt(e, s);
          for (const d of [0, .2]) quad(p.x - p.ty * (off - d * side), p.y + p.tx * (off - d * side), p.tx, p.ty, 1.05, .1, Y);
        }
        // bay line (dashed white) along the outside of the bays
        if (e.slotRange) for (let s = r0; s < r1; s += 1.6) {
          const p = this.pointAt(e, s + .4), o = (e.w / 2 - 2.35) * side;
          quad(p.x - p.ty * o, p.y + p.tx * o, p.tx, p.ty, .8, .12, Wt);
        }
      }
    }
    for (const sl of this.slots) { // bay end ticks
      const p = this.pointAt(sl.e, sl.s - sl.len / 2), o = (sl.e.w / 2 - 1.2) * sl.side;
      quad(p.x - p.ty * o, p.y + p.tx * o, -p.ty, p.tx, 2.3, .12, Wt);
    }
    // centre-line give-way style dashes at junction mouths
    for (const n of this.nodes) if (n.edges.length > 1) for (const ei of n.edges) {
      const e = this.edges[ei]; if (e.len < 20) continue;
      const atA = e.a === n.i, s = atA ? Math.min(e.len, 7) : e.len - 7, p = this.pointAt(e, s);
      for (let o = -e.w / 2 + .6; o < e.w / 2 - .4; o += .9) quad(p.x - p.ty * o, p.y + p.tx * o, -p.ty, p.tx, .55, .25, Wt);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.scene.add(new THREE.Mesh(g, this.mats.mark));
  }

  buildBuildings() {
    const groups = new Map(); // material -> {pos, uv}
    const get = (m) => { if (!groups.has(m)) groups.set(m, { pos: [], uv: [] }); return groups.get(m); };
    const tri = (G, a, b, c, ua, ub, uc) => { G.pos.push(...a, ...b, ...c); G.uv.push(...ua, ...ub, ...uc); };
    const P = (x, y, h) => [x, h, -y];
    let seed = 1; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    this.chimneys = [];
    for (const b of this.map.buildings) {
      let pts = b.p.slice();
      let area = 0; for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; area += x1 * y2 - x2 * y1; }
      if (area < 0) pts.reverse();
      const church = b.k === 'church', small = Math.abs(area / 2) < 25;
      const fac = church ? this.mats.stone : this.facades[Math.floor(rand() * this.facades.length)];
      const h = church ? 12 : b.h + (small ? 0 : (rand() - .5) * 1.2);
      const W = get(fac); let cum = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length], L = Math.hypot(x2 - x1, y2 - y1);
        const u0 = cum / 5.2, u1 = (cum + L) / 5.2, vt = h / 6; cum += L;
        tri(W, P(x1, y1, 0), P(x2, y2, 0), P(x2, y2, h), [u0, 0], [u1, 0], [u1, vt]);
        tri(W, P(x1, y1, 0), P(x2, y2, h), P(x1, y1, h), [u0, 0], [u1, vt], [u0, vt]);
      }
      if (b.r && !church) { // gabled roof on the oriented bounding rectangle
        let r = b.r.slice(); let ra = 0; for (let i = 0; i < 4; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % 4]; ra += x1 * y2 - x2 * y1; }
        if (ra < 0) r.reverse();
        const l01 = Math.hypot(r[1][0] - r[0][0], r[1][1] - r[0][1]), l12 = Math.hypot(r[2][0] - r[1][0], r[2][1] - r[1][1]);
        if (l12 > l01) r = [r[1], r[2], r[3], r[0]]; // make r0-r1 a long edge
        const sw = Math.min(l01, l12), rh = Math.min(3.2, sw * .42), mid = (a, c) => [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        const m1 = mid(r[1], r[2]), m0 = mid(r[3], r[0]);
        const R = get(this.mats.slate), Lg = Math.max(l01, l12), sl = Math.hypot(sw / 2, rh);
        // slope 1: r0-r1 up to m1-m0 ; slope 2: r2-r3 up to m0-m1
        tri(R, P(...r[0], h), P(...r[1], h), P(...m1, h + rh), [0, 0], [Lg, 0], [Lg, sl]);
        tri(R, P(...r[0], h), P(...m1, h + rh), P(...m0, h + rh), [0, 0], [Lg, sl], [0, sl]);
        tri(R, P(...r[2], h), P(...r[3], h), P(...m0, h + rh), [0, 0], [Lg, 0], [Lg, sl]);
        tri(R, P(...r[2], h), P(...m0, h + rh), P(...m1, h + rh), [0, 0], [Lg, sl], [0, sl]);
        tri(W, P(...r[1], h), P(...r[2], h), P(...m1, h + rh), [0, h / 6], [sw / 5.2, h / 6], [sw / 10.4, (h + rh) / 6]);
        tri(W, P(...r[3], h), P(...r[0], h), P(...m0, h + rh), [0, h / 6], [sw / 5.2, h / 6], [sw / 10.4, (h + rh) / 6]);
        if (!small && rand() < .8) this.chimneys.push([m1[0] * .85 + m0[0] * .15, m1[1] * .85 + m0[1] * .15, h + rh * .85]);
      } else { // flat roof
        const F = get(church ? this.mats.slate : this.mats.flat);
        const tris = THREE.ShapeUtils.triangulateShape(pts.map(([x, y]) => new THREE.Vector2(x, y)), []);
        for (const [a, c, d] of tris) tri(F, P(...pts[a], h), P(...pts[c], h), P(...pts[d], h), [pts[a][0] / 3, pts[a][1] / 3], [pts[c][0] / 3, pts[c][1] / 3], [pts[d][0] / 3, pts[d][1] / 3]);
        if (church) this.church = { pts, h };
      }
    }
    for (const [m, G] of groups) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      g.computeVertexNormals();
      const mesh = new THREE.Mesh(g, m); mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh);
    }
    // chimneys
    const cg = new THREE.BoxGeometry(.9, 1.6, .7); cg.translate(0, .8, 0);
    const cm = new THREE.InstancedMesh(cg, new THREE.MeshLambertMaterial({ color: 0x8a4a35 }), this.chimneys.length);
    const o = new THREE.Object3D();
    this.chimneys.forEach(([x, y, h], i) => { o.position.set(x, h - .6, -y); o.rotation.y = 0; o.updateMatrix(); cm.setMatrixAt(i, o.matrix); });
    cm.castShadow = true; this.scene.add(cm);
    // church tower
    if (this.church) {
      const { pts } = this.church; let cx = 0, cy = 0; pts.forEach(([x, y]) => { cx += x; cy += y; }); cx /= pts.length; cy /= pts.length;
      const tower = new THREE.Mesh(new THREE.BoxGeometry(8, 30, 8), this.mats.stone); tower.position.set(cx, 15, -cy); tower.castShadow = true; this.scene.add(tower);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i === 0 || j === 0 || i === 3 || j === 3) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.4, 1.2), this.mats.stone); m.position.set(cx - 3.4 + i * 2.27, 30.7, -cy - 3.4 + j * 2.27); this.scene.add(m);
      }
      const spire = new THREE.Mesh(new THREE.ConeGeometry(1, 5, 4), this.mats.slate); spire.position.set(cx, 33, -cy); this.scene.add(spire);
    }
  }

  buildWalls() { // low brick walls & hedges along the back of the pavement
    const geos = [], col = new THREE.Color(), cols = [];
    let seed = 5; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const p of this.map.gardenEdge) for (const ring of [p.o, ...p.h]) {
      for (let i = 0; i < ring.length; i++) {
        const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length], L = Math.hypot(x2 - x1, y2 - y1);
        if (L < .5) continue;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        if (this.sd(mx, my) > -1.6) continue; // a dead-end cap across the road
        const tx = (x2 - x1) / L, ty = (y2 - y1) / L;
        for (let s = 0; s < L; s += 7) {
          const seg = Math.min(7, L - s) - .9; if (seg < .6) continue;
          const hedge = rand() < .4, hh = hedge ? 1.1 + rand() * .3 : .7, ww = hedge ? .8 : .3;
          const g = new THREE.BoxGeometry(seg, hh, ww); g.translate(0, hh / 2, 0);
          const cx = x1 + tx * (s + seg / 2 + .45), cy = y1 + ty * (s + seg / 2 + .45);
          // push slightly into the garden (left of CCW ring = outside the pavement)
          const nx = -ty, ny = tx, sh = .15 + ww / 2;
          g.rotateY(Math.atan2(ty, tx)); g.translate(cx + nx * sh * 0, .15, -(cy + ny * sh * 0));
          col.set(hedge ? (rand() < .5 ? '#3f7d34' : '#4a8a3a') : (rand() < .5 ? '#9c4a32' : '#b56a45'));
          const n = g.attributes.position.count, c = new Float32Array(n * 3);
          for (let k = 0; k < n; k++) { c[k * 3] = col.r; c[k * 3 + 1] = col.g; c[k * 3 + 2] = col.b; }
          g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.deleteAttribute('uv');
          geos.push(g);
        }
      }
    }
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos), this.mats.wall); m.castShadow = true; m.receiveShadow = true; this.scene.add(m);
  }

  buildTrees() {
    const trees = this.map.trees, n = trees.length;
    const trunkG = new THREE.CylinderGeometry(.18, .28, 3, 6); trunkG.translate(0, 1.5, 0);
    const crownG = new THREE.IcosahedronGeometry(1, 1);
    const trunk = new THREE.InstancedMesh(trunkG, new THREE.MeshLambertMaterial({ color: 0x6b4a32 }), n);
    const crown = new THREE.InstancedMesh(crownG, new THREE.MeshLambertMaterial({ color: 0xffffff, flatShading: true }), n * 2);
    const o = new THREE.Object3D(), c = new THREE.Color();
    const greens = ['#3f8a3a', '#4e9b3f', '#2f7a3d', '#6aa84f', '#5d9440', '#3a7f52'];
    trees.forEach(([x, y], i) => {
      const s = .8 + Math.random() * .7;
      o.position.set(x, 0, -y); o.scale.set(s, s, s); o.rotation.set(0, Math.random() * 6, 0); o.updateMatrix(); trunk.setMatrixAt(i, o.matrix);
      for (let k = 0; k < 2; k++) {
        const r = (2.2 - k * .6) * s;
        o.position.set(x + (Math.random() - .5) * 1.2 * k, (3.2 + k * 1.6) * s, -y + (Math.random() - .5) * 1.2 * k);
        o.scale.set(r, r * .9, r); o.rotation.set(Math.random(), Math.random() * 6, 0); o.updateMatrix(); crown.setMatrixAt(i * 2 + k, o.matrix);
        crown.setColorAt(i * 2 + k, c.set(greens[(i + k) % greens.length]));
      }
    });
    trunk.castShadow = crown.castShadow = true; crown.receiveShadow = true;
    this.scene.add(trunk, crown);
  }

  buildStreetFurniture() {
    const S = this.scene;
    // lamp posts
    const lamps = [];
    for (const e of this.edges) for (let s = 8, k = 0; s < e.len - 4; s += 30, k++) {
      const p = this.pointAt(e, s), side = k % 2 ? 1 : -1, off = (e.w / 2 + .5) * side;
      lamps.push([p.x - p.ty * off, p.y + p.tx * off, Math.atan2(p.ty, p.tx) + (side > 0 ? -Math.PI / 2 : Math.PI / 2)]);
    }
    const poleG = new THREE.CylinderGeometry(.08, .11, 6, 6); poleG.translate(0, 3, 0);
    const headG = new THREE.BoxGeometry(.9, .18, .35); headG.translate(.35, 6, 0);
    const poles = new THREE.InstancedMesh(poleG, new THREE.MeshLambertMaterial({ color: 0x2b3240 }), lamps.length);
    const heads = new THREE.InstancedMesh(headG, new THREE.MeshLambertMaterial({ color: 0x2b3240, emissive: 0x332200 }), lamps.length);
    const o = new THREE.Object3D();
    lamps.forEach(([x, y, r], i) => { o.position.set(x, .15, -y); o.rotation.set(0, r, 0); o.updateMatrix(); poles.setMatrixAt(i, o.matrix); heads.setMatrixAt(i, o.matrix); });
    poles.castShadow = true; S.add(poles, heads);

    // street-name plates near each junction
    const signTex = {};
    const postM = new THREE.MeshLambertMaterial({ color: 0x333333 });
    for (const n of this.nodes) if (n.edges.length > 1) for (const ei of n.edges) {
      const e = this.edges[ei]; if (e.len < 25) continue;
      const atA = e.a === n.i, s = atA ? 9 : e.len - 9, p = this.pointAt(e, s), off = -(e.w / 2 + 1.2);
      const t = signTex[e.name] ||= TX.streetSign(e.name);
      const g = new THREE.Group();
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.4, .6), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
      plate.position.y = 1.5;
      for (const dx of [-1, 1]) { const post = new THREE.Mesh(new THREE.BoxGeometry(.08, 1.8, .08), postM); post.position.set(dx * 1.1, .9, -.03); g.add(post); }
      g.add(plate);
      g.position.set(p.x - p.ty * off, .15, -(p.y + p.tx * off));
      g.rotation.y = Math.atan2(p.ty, p.tx) + Math.PI;
      S.add(g);
    }
    // dead-end barriers
    const stripeM = new THREE.MeshLambertMaterial({ map: TX.stripes() });
    this.deadEnds.forEach((d, i) => {
      const g = new THREE.Group(), w = d.w + 1;
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, .35, .12), stripeM); bar.position.y = .9; g.add(bar);
      const bar2 = bar.clone(); bar2.position.y = .4; g.add(bar2);
      for (const dx of [-w / 2, -w / 6, w / 6, w / 2]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.1, .5), postM); leg.position.set(dx, .55, 0); g.add(leg); }
      const lines = DEAD_END_SIGNS[i % DEAD_END_SIGNS.length];
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshBasicMaterial({ map: TX.roadSign(lines), side: THREE.DoubleSide }));
      sign.position.set(0, 2, .05); g.add(sign);
      const sp = new THREE.Mesh(new THREE.BoxGeometry(.08, 1.4, .08), postM); sp.position.set(0, 1.1, 0); g.add(sp);
      g.position.set(d.x, 0, -d.y); g.rotation.y = Math.atan2(d.ty, d.tx) + Math.PI / 2;
      g.traverse(m => { if (m.isMesh) m.castShadow = true; });
      S.add(g);
    });
  }
}
