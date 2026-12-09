// World: builds the St Albans streets from map.json (OpenStreetMap + procedural Victorian terraces), road graph, kerbside slots, collision field.
import * as THREE from 'three';
import * as TX from './textures.js';

export const v3 = (x, y, h = 0) => new THREE.Vector3(x, h, -y); // world (x east, y north, h up) -> three

const DEAD_END_SIGNS = [
  ['ROAD CLOSED', 'NOBODY LEAVES'], ['ROAD CLOSED', 'POTHOLE SURVEY'], ['MARKET DAY', 'NO ENTRY'], ['ROAD CLOSED', 'SORRY NOT SORRY'],
];

const _c = new THREE.Color();
const pointInPoly = ([x, y], P) => {
  let ins = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i], [xj, yj] = P[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
};
// Camera cutaway: town fragments above 3 m that sit within a few metres of the line of sight from the camera
// to the point it looks at are dithered away, so the near-side terrace never hides your car.
function addCutaway(material, scene) {
  const U = { uFocus: { value: new THREE.Vector3() }, uCam: { value: new THREE.Vector3() }, uCutR: { value: 2.6 } };
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nuniform vec3 uFocus, uCam;\nuniform float uCutR;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      if (uCutR > 0.0 && vWPos.y > 3.0) {
        vec3 d = uFocus - uCam; float t = dot(vWPos - uCam, d) / dot(d, d);
        if (t > 0.0 && t < 0.995) {
          float k = (length(vWPos - (uCam + d * t)) - uCutR) / 0.9;
          vec2 q = mod(floor(gl_FragCoord.xy), 4.0); // 4x4 Bayer screen-door edge
          vec4 r0 = vec4(0., 8., 2., 10.), r1 = vec4(12., 4., 14., 6.), r2 = vec4(3., 11., 1., 9.), r3 = vec4(15., 7., 13., 5.);
          vec4 row = q.y < 1. ? r0 : q.y < 2. ? r1 : q.y < 3. ? r2 : r3;
          float b = (q.x < 1. ? row.x : q.x < 2. ? row.y : q.x < 3. ? row.z : row.w) / 16. + 1. / 32.;
          if (k < b) discard;
        }
      }`);
  };
  const dir = new THREE.Vector3(), prev = scene.onBeforeRender;
  scene.onBeforeRender = function (renderer, sc, camera, ...rest) {
    if (prev) prev.call(this, renderer, sc, camera, ...rest);
    if (!camera || !camera.isPerspectiveCamera) return;
    camera.getWorldDirection(dir);
    const t = dir.y < -.05 ? (.8 - camera.position.y) / dir.y : 0;
    U.uCam.value.copy(camera.position); U.uFocus.value.copy(camera.position).addScaledVector(dir, t);
    U.uCutR.value = t > 0 ? 2.6 : 0;
  };
  return U;
}
const lin = (hex, k = 1) => { _c.set(hex); return [_c.r * k, _c.g * k, _c.b * k]; }; // sRGB hex -> linear rgb

// Accumulates flat-shaded, atlas-textured, vertex-coloured triangles into spatial chunks, then emits
// one merged mesh per chunk (so frustum culling still works and draw calls stay low).
class Batch {
  constructor(size = 64) { this.size = size; this.chunks = new Map(); this.cur = null; }
  at(x, y) {
    const k = Math.floor(x / this.size) + ',' + Math.floor(y / this.size);
    let c = this.chunks.get(k); if (!c) this.chunks.set(k, c = { p: [], n: [], u: [], c: [] });
    this.cur = c; return this;
  }
  count() { return this.cur ? this.cur.p.length / 3 : 0; }
  total() { let n = 0; for (const c of this.chunks.values()) n += c.p.length / 3; return n; }
  // convex polygon pts ([x, y, h] world), cell-space uvs, cell rect, linear colour; wound to face `out`
  face(pts, uvs, cell, col, out) {
    const C = this.cur, a = pts[0], b = pts[1], c = pts[2];
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const L = Math.hypot(nx, ny, nz); if (L < 1e-9) return;
    nx /= L; ny /= L; nz /= L;
    let flip = false;
    if (out && nx * out[0] + ny * out[1] + nz * out[2] < 0) { flip = true; nx = -nx; ny = -ny; nz = -nz; }
    const du = cell[2] - cell[0], dv = cell[3] - cell[1];
    const push = (i) => {
      const p = pts[i], t = uvs[i];
      C.p.push(p[0], p[2], -p[1]); C.n.push(nx, nz, -ny);
      C.u.push(cell[0] + t[0] * du, cell[1] + t[1] * dv); C.c.push(col[0], col[1], col[2]);
    };
    for (let k = 1; k < pts.length - 1; k++) {
      if (flip) { push(0); push(k + 1); push(k); } else { push(0); push(k); push(k + 1); }
    }
  }
  meshes(material) {
    const out = [];
    for (const c of this.chunks.values()) {
      if (!c.p.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(c.p, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(c.n, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(c.u, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(c.c, 3));
      g.computeBoundingSphere();
      out.push(new THREE.Mesh(g, material));
    }
    return out;
  }
}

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
    const S = this.scene, map = this.map, town = map.town || { roadPoly: [], pavePoly: [] };
    const mats = this.mats = {
      grass: new THREE.MeshLambertMaterial({ map: TX.grass() }),
      road: new THREE.MeshLambertMaterial({ map: TX.asphalt() }),
      pave: new THREE.MeshLambertMaterial({ map: TX.paving() }),
      mark: new THREE.MeshBasicMaterial({ vertexColors: true }),
      town: new THREE.MeshLambertMaterial({ map: TX.townAtlas(town.shops), vertexColors: true }),
    };
    mats.grass.map.repeat.set(1 / 9, 1 / 9); mats.road.map.repeat.set(1 / 7, 1 / 7); mats.pave.map.repeat.set(1 / 3.2, 1 / 3.2);
    this.cutaway = addCutaway(mats.town, S);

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
    // road: play streets, the decorative streets around them and car parks (pavement-separated, so one flat mesh)
    const rg = new THREE.ShapeGeometry(shapesOf(map.roadPoly.concat(town.roadPoly, town.parking || []))); rg.rotateX(-Math.PI / 2); rg.translate(0, .03, 0);
    const road = new THREE.Mesh(rg, mats.road); road.receiveShadow = true; S.add(road);
    // pavement with kerbs
    const pg = new THREE.ExtrudeGeometry(shapesOf(map.pavePoly.concat(town.pavePoly)), { depth: .15, bevelEnabled: false });
    pg.rotateX(-Math.PI / 2);
    const pave = new THREE.Mesh(pg, mats.pave); pave.receiveShadow = true; S.add(pave);

    this.buildMarkings();
    this.buildTown();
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

  // ---------------------------------------------------------------------------------------------
  // The town: Victorian terraces, gardens, walls, fences, chimneys, telegraph poles. Everything
  // static is merged into one mesh per 64 m chunk, all sharing one atlas material.
  // ---------------------------------------------------------------------------------------------
  buildTown() {
    const T = this.map.town; if (!T) return;
    const A = TX.ATLAS, U = TX.cellUV, B = new Batch(64);
    let seed = 20240607; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const pick = a => a[Math.floor(rand() * a.length)];
    const UV = {
      white: U(A.white), slate: U(A.slate), rooflight: U(A.rooflight), tiles: U(A.tiles), lawn: U(A.lawn), rough: U(A.rough),
      patio: U(A.patio), fence: U(A.fence), bay: U(A.bay), door: U(A.door), gravel: U(A.gravel), shed: U(A.shed), bed: U(A.bed), hedge: U(A.hedge),
    };
    const PAINT = ['#f6f3ec', '#f1e4c3', '#f2e3a8', '#d2e0ea', '#cbdabd', '#f0d3cd', '#dcdcd6'];
    const DOORS = ['#5f7f63', '#1f2d4d', '#8e1f24', '#1a1a1a', '#21412c', '#27489a', '#d0a020', '#4f5961', '#e8e6e0', '#2a6a6c'];
    const POTS = ['#b2552e', '#c0693b', '#9c4a2f', '#b86a48', '#8a3f2a'];
    const WHITE = [1, 1, 1];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], add = (a, b) => [a[0] + b[0], a[1] + b[1]], mul = (a, k) => [a[0] * k, a[1] * k];
    const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], len = a => Math.hypot(a[0], a[1]);
    const nrm = a => { const L = len(a) || 1; return [a[0] / L, a[1] / L]; }, at = (p, h) => [p[0], p[1], h];
    const PITCH = .72;
    let houseTris = 0;

    // a vertical wall A->B tiled with a wall cell (5 m x 5.6 m per tile), facing `out`
    const tiledWall = (P, Q, h0, h1, uv, col, out) => {
      const L = len(sub(Q, P)), nu = Math.max(1, Math.round(L / 5)), nv = Math.max(1, Math.round((h1 - h0) / 5.6));
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        const a = lerp(P, Q, i / nu), b = lerp(P, Q, (i + 1) / nu), ha = h0 + (h1 - h0) * j / nv, hb = h0 + (h1 - h0) * (j + 1) / nv;
        B.face([at(a, ha), at(b, ha), at(b, hb), at(a, hb)], [[0, 0], [1, 0], [1, 1], [0, 1]], uv, col, out);
      }
    };
    const gable = (P, Q, M, e, rh, uv, col, out) => B.face([at(P, e), at(Q, e), at(M, rh)], [[0, 0], [1, 0], [.5, (rh - e) / 5.6]], uv, col, out);
    // oriented box: centre c, axis u (unit), width w along u, depth d along left(u)
    const box = (c, u, w, d, h0, h1, uvSide, colSide, uvTop, colTop, scale = 0) => {
      const v = [-u[1], u[0]], hw = mul(u, w / 2), hd = mul(v, d / 2);
      const p = [sub(sub(c, hw), hd), sub(add(c, hw), hd), add(add(c, hw), hd), add(sub(c, hw), hd)];
      const su = scale ? [w / 5, d / 5] : [1, 1], sv = scale ? (h1 - h0) / 5.6 : 1;
      for (let k = 0; k < 4; k++) {
        const a = p[k], b = p[(k + 1) % 4], m = mul(add(a, b), .5), uu = su[k % 2];
        B.face([at(a, h0), at(b, h0), at(b, h1), at(a, h1)], [[0, 0], [uu, 0], [uu, sv], [0, sv]], uvSide, colSide, [m[0] - c[0], m[1] - c[1], 0]);
      }
      B.face(p.map(q => at(q, h1)), [[0, 0], [1, 0], [1, 1], [0, 1]], uvTop || uvSide, colTop || colSide, [0, 0, 1]);
    };
    const cyl = (c, h0, h1, r0, r1, n, col, capCol) => {
      for (let k = 0; k < n; k++) {
        const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2, d0 = [Math.cos(a0), Math.sin(a0)], d1 = [Math.cos(a1), Math.sin(a1)];
        B.face([at(add(c, mul(d0, r0)), h0), at(add(c, mul(d1, r0)), h0), at(add(c, mul(d1, r1)), h1), at(add(c, mul(d0, r1)), h1)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, col, [(d0[0] + d1[0]), (d0[1] + d1[1]), 0]);
      }
      if (capCol) { const pts = []; for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; pts.push(at(add(c, [Math.cos(a) * r1, Math.sin(a) * r1]), h1)); } B.face(pts, pts.map(() => [.5, .5]), UV.white, capCol, [0, 0, 1]); }
    };
    const ico = new THREE.IcosahedronGeometry(1, 0).attributes.position.array;
    const blob = (c, h, r, rz, col, geo = ico, rot = 0) => {
      const cs = Math.cos(rot), sn = Math.sin(rot);
      for (let i = 0; i < geo.length; i += 9) {
        const P = [0, 3, 6].map(k => { const gx = geo[i + k], gz = geo[i + k + 2]; return [c[0] + (gx * cs - gz * sn) * r, c[1] - (gx * sn + gz * cs) * r, h + geo[i + k + 1] * rz]; });
        B.face(P, [[.5, .5], [.5, .5], [.5, .5]], UV.white, col, [(P[0][0] + P[1][0] + P[2][0]) / 3 - c[0], (P[0][1] + P[1][1] + P[2][1]) / 3 - c[1], (P[0][2] + P[1][2] + P[2][2]) / 3 - h]);
      }
    };
    // low wall / fence / hedge along a 2D segment
    const lowWall = (P, Q, h0, hgt, kind, m, thick = .22) => {
      const d = sub(Q, P), L = len(d); if (L < .15) return;
      const u = nrm(d), c = lerp(P, Q, .5);
      if (kind === 'hedge') { box(c, u, L, thick, h0, h0 + hgt, UV.hedge, lin('#ffffff', .8 + rand() * .3)); return; }
      if (kind === 'fence') {
        const n = Math.max(1, Math.ceil(L / 5));
        for (let k = 0; k < n; k++) box(lerp(P, Q, (k + .5) / n), u, L / n, .06, h0, h0 + hgt, UV.fence, lin('#ffffff', .75 + rand() * .3), UV.white, lin('#5a4330'));
        return;
      }
      box(c, u, L, thick, h0, h0 + hgt, U(A.wall(m)), lin('#ffffff', .9 + rand() * .15), UV.white, lin('#cfc5b2'), true);
    };

    // ---------------- houses
    const houses = T.houses;
    for (let hi = 0; hi < houses.length; hi++) {
      const h = houses[hi], [F0, F1] = h.f, [B0, B1] = h.b, [P0, P1] = h.p, e = h.e;
      const t = nrm(sub(F1, F0)), n0 = nrm(sub(B0, F0)), n1 = nrm(sub(B1, F1)), n = nrm(add(n0, n1));
      const W = len(sub(F1, F0)), D = (len(sub(B0, F0)) + len(sub(B1, F1))) / 2, sb = len(sub(F0, P0));
      const M0 = lerp(F0, B0, .5), M1 = lerp(F1, B1, .5), rh = e + D / 2 * PITCH;
      const cen = lerp(M0, M1, .5); B.at(cen[0], cen[1]); const t0 = B.count();
      const Mt = TX.MATERIALS[h.m], tinted = Mt.render || Mt.dash || Mt.painted;
      const wallCol = tinted ? lin(PAINT[h.c]) : lin('#ffffff', .88 + rand() * .16);
      const shop = h.shop !== undefined;
      const ua = h.dr && !shop ? 1 : 0, ub = 1 - ua; // mirror alternate houses so doors pair up (never a shop sign)
      const out = [-n[0], -n[1], 0], back = [n[0], n[1], 0];
      B.face([at(F0, .06), at(F1, .06), at(B1, .06), at(B0, .06)], [[.5, .5], [.5, .5], [.5, .5], [.5, .5]], UV.white, lin('#3b3631'), [0, 0, 1]);
      // front and back walls
      B.face([at(F0, 0), at(F1, 0), at(F1, e), at(F0, e)], [[ua, 0], [ub, 0], [ub, 1], [ua, 1]], U(shop ? A.shop(h.shop) : A.facade(h.m, h.l)), shop ? WHITE : wallCol, out);
      B.face([at(B1, 0), at(B0, 0), at(B0, e), at(B1, e)], [[ua, 0], [ub, 0], [ub, 1], [ua, 1]], U(A.back(h.m)), wallCol, back);
      // exposed gable ends
      const plain = U(A.wall(h.m));
      // end-of-terrace gables: the odd one rendered and painted
      const gUV = !tinted && rand() < .3 ? U(A.wall(4)) : plain, gCol = gUV === plain ? wallCol : lin(pick(PAINT));
      if (h.x & 1) { tiledWall(B0, F0, 0, e, gUV, gCol, [-t[0], -t[1], 0]); gable(B0, F0, M0, e, rh, gUV, gCol, [-t[0], -t[1], 0]); }
      if (h.x & 2) { tiledWall(F1, B1, 0, e, gUV, gCol, [t[0], t[1], 0]); gable(F1, B1, M1, e, rh, gUV, gCol, [t[0], t[1], 0]); }
      // roof: slate (or concrete tiles), eaves overhang, verges at exposed ends
      const ov = .32, dr = ov * PITCH, x0 = h.x & 1 ? .18 : 0, x1 = h.x & 2 ? .18 : 0;
      const F0o = sub(sub(F0, mul(n0, ov)), mul(t, x0)), F1o = add(sub(F1, mul(n1, ov)), mul(t, x1));
      const B0o = sub(add(B0, mul(n0, ov)), mul(t, x0)), B1o = add(add(B1, mul(n1, ov)), mul(t, x1));
      const R0 = sub(M0, mul(t, x0)), R1 = add(M1, mul(t, x1));
      const tiles = h.rf === 1, rv = rand(), k = rv < .12 ? .62 + rand() * .1 : rv > .9 ? 1.08 + rand() * .1 : .82 + rand() * .2;
      const roofCol = tiles ? lin('#ffffff', k) : [k * (.95 + rand() * .08), k * (.98 + rand() * .03), k * (1 + rand() * .07)];
      B.face([at(F0o, e - dr), at(F1o, e - dr), at(R1, rh), at(R0, rh)], [[0, 0], [1, 0], [1, 1], [0, 1]], tiles ? UV.tiles : UV.slate, roofCol, [out[0], out[1], 1.4]);
      B.face([at(B1o, e - dr), at(B0o, e - dr), at(R0, rh), at(R1, rh)], [[0, 0], [1, 0], [1, 1], [0, 1]], tiles ? UV.tiles : rand() < .18 ? UV.rooflight : UV.slate, roofCol, [back[0], back[1], 1.4]);
      // gutters / fascias
      const gut = lin(rand() < .7 ? '#26282b' : '#eeeeea');
      B.face([at(F0o, e - dr - .2), at(F1o, e - dr - .2), at(F1o, e - dr + .02), at(F0o, e - dr + .02)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, gut, out);
      B.face([at(B1o, e - dr - .2), at(B0o, e - dr - .2), at(B0o, e - dr + .02), at(B1o, e - dr + .02)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, gut, back);
      // ridge tiles
      const ridgeCol = tiles ? lin('#6e3826') : lin(rand() < .3 ? '#8a4a33' : '#3b3e45');
      const rf0 = sub(R0, mul(n, .2)), rf1 = sub(R1, mul(n, .2)), rb0 = add(R0, mul(n, .2)), rb1 = add(R1, mul(n, .2));
      B.face([at(rf0, rh - .1), at(rf1, rh - .1), at(R1, rh + .1), at(R0, rh + .1)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, ridgeCol, [out[0], out[1], 1]);
      B.face([at(rb1, rh - .1), at(rb0, rh - .1), at(R0, rh + .1), at(R1, rh + .1)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, ridgeCol, [back[0], back[1], 1]);
      // verge boards on exposed gables
      if (h.x & 1) for (const [p, q] of [[F0o, R0], [B0o, R0]]) B.face([at(p, e - dr - .18), at(q, rh - .18), at(q, rh + .02), at(p, e - dr + .02)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, gut, [-t[0], -t[1], 0]);
      if (h.x & 2) for (const [p, q] of [[F1o, R1], [B1o, R1]]) B.face([at(p, e - dr - .18), at(q, rh - .18), at(q, rh + .02), at(p, e - dr + .02)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, gut, [t[0], t[1], 0]);
      // chimney stacks with pots, straddling the party wall on the ridge
      const stack = (c) => {
        const top = rh + 1.0 + rand() * .5, w = 1.25 + rand() * .3, d = .62;
        const sc = Mt.render || Mt.dash ? wallCol : lin('#ffffff', .85 + rand() * .15), sUV = U(A.wall(Mt.render || Mt.dash ? h.m : h.m === 6 ? 0 : h.m));
        box(c, n, d, w, rh - 1.2, top, sUV, sc, UV.white, lin('#5b4a40'), true);
        box(c, n, d + .14, w + .14, top - .28, top - .14, UV.white, lin('#d9cdb8'));
        const np = 2 + Math.floor(rand() * 3);
        for (let k = 0; k < np; k++) {
          const pc = add(c, mul(t, (k - (np - 1) / 2) * Math.min(.36, (w - .3) / np))), hp = .45 + rand() * .3;
          cyl(pc, top - .14, top + hp, .13, .1, 6, lin(pick(POTS)), lin('#231a16'));
        }
      };
      if (h.ch & 2) stack(M1);
      if (h.ch & 1) stack(M0);
      // front door + step
      if (!shop) {
        const a0 = h.dr ? .73 : .11, a1 = h.dr ? .89 : .27, da = lerp(F0, F1, a0), db = lerp(F0, F1, a1);
        const o = mul(n, -.035), d0 = add(da, o), d1 = add(db, o);
        B.face([at(d0, .17), at(d1, .17), at(d1, 2.15), at(d0, 2.15)], [[ua, 0], [ub, 0], [ub, 1], [ua, 1]], UV.door, lin(DOORS[h.dc]), out);
        box(sub(lerp(da, db, .5), mul(n, .2)), t, len(sub(db, da)) + .3, .4, 0, .3, UV.white, lin('#bdb6a8'));
      }
      // ground-floor canted bay window with a little slate roof
      if (h.bay && sb > 1.1) {
        const a0 = h.dr ? .12 : .44, a1 = h.dr ? .56 : .88, pr = .62, c = pr / W;
        const Wa = lerp(F0, F1, a0), Wb = lerp(F0, F1, a1), Fa = sub(lerp(F0, F1, a0 + c), mul(n, pr)), Fb = sub(lerp(F0, F1, a1 - c), mul(n, pr));
        const bh = 2.75, bayCol = lin('#ffffff', .95);
        for (const [p, q] of [[Wa, Fa], [Fa, Fb], [Fb, Wb]]) {
          const dd = nrm(sub(q, p)); B.face([at(p, 0), at(q, 0), at(q, bh), at(p, bh)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.bay, bayCol, [dd[1], -dd[0], 0]);
        }
        const up = 3.15, ex = .08, Wa2 = sub(Wa, mul(t, ex)), Wb2 = add(Wb, mul(t, ex)), Fa2 = sub(Fa, mul(n, ex)), Fb2 = sub(Fb, mul(n, ex));
        B.face([at(Fa2, bh), at(Fb2, bh), at(Wb2, up), at(Wa2, up)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.slate, roofCol, [out[0], out[1], 1]);
        B.face([at(Wa2, bh), at(Fa2, bh), at(Wa2, up)], [[0, 0], [1, 0], [0, 1]], UV.slate, roofCol, [out[0] - t[0], out[1] - t[1], 1]);
        B.face([at(Fb2, bh), at(Wb2, bh), at(Wb2, up)], [[0, 0], [1, 0], [1, 1]], UV.slate, roofCol, [out[0] + t[0], out[1] + t[1], 1]);
      }
      // rear outrigger: two-storey with its own gabled roof, or a single-storey lean-to
      if (h.o) {
        const [Q0, Q1, Q2, Q3, typ] = h.o, tO = nrm(sub(Q1, Q0)), al = nrm(sub(Q3, Q0)), wo = len(sub(Q1, Q0));
        const mc = wallCol;
        if (typ === 2) {
          const e2 = Math.min(e - .9, 4.6), r2 = e2 + wo / 2 * .8;
          tiledWall(Q1, Q2, 0, e2, plain, mc, [tO[0], tO[1], 0]); tiledWall(Q3, Q0, 0, e2, plain, mc, [-tO[0], -tO[1], 0]);
          tiledWall(Q2, Q3, 0, e2, U(A.back(h.m)), mc, [al[0], al[1], 0]);
          const Me = lerp(Q2, Q3, .5); gable(Q2, Q3, Me, e2, r2, plain, mc, [al[0], al[1], 0]);
          const s = .15, S0 = sub(sub(Q0, mul(al, .7)), mul(tO, s)), S1 = add(sub(Q1, mul(al, .7)), mul(tO, s)), E2 = add(add(Q2, mul(al, .2)), mul(tO, s)), E3 = sub(add(Q3, mul(al, .2)), mul(tO, s));
          const Sm = lerp(Q0, Q1, .5), Sm2 = sub(Sm, mul(al, .7)), Em = add(Me, mul(al, .2)), dz = s * .8;
          B.face([at(S0, e2 - dz), at(E3, e2 - dz), at(Em, r2), at(Sm2, r2)], [[0, 0], [1, 0], [1, 1], [0, 1]], tiles ? UV.tiles : UV.slate, roofCol, [-tO[0], -tO[1], 1.2]);
          B.face([at(E2, e2 - dz), at(S1, e2 - dz), at(Sm2, r2), at(Em, r2)], [[0, 0], [1, 0], [1, 1], [0, 1]], tiles ? UV.tiles : UV.slate, roofCol, [tO[0], tO[1], 1.2]);
        } else {
          const hw = 3.25, he = 2.55;
          B.face([at(Q1, 0), at(Q2, 0), at(Q2, he), at(Q1, hw)], [[0, 0], [1, 0], [1, he / 5.6], [0, hw / 5.6]], plain, mc, [tO[0], tO[1], 0]);
          B.face([at(Q3, 0), at(Q0, 0), at(Q0, hw), at(Q3, he)], [[0, 0], [1, 0], [1, hw / 5.6], [0, he / 5.6]], plain, mc, [-tO[0], -tO[1], 0]);
          B.face([at(Q2, 0), at(Q3, 0), at(Q3, he), at(Q2, he)], [[0, 0], [1, 0], [1, he / 5.6], [0, he / 5.6]], U(A.back(h.m)), mc, [al[0], al[1], 0]);
          const s = .12, a = sub(Q0, mul(tO, s)), b = add(Q1, mul(tO, s)), c2 = add(add(Q2, mul(al, .2)), mul(tO, s)), d2 = sub(add(Q3, mul(al, .2)), mul(tO, s));
          B.face([at(a, hw + .05), at(b, hw + .05), at(c2, he - .1), at(d2, he - .1)], [[0, 1], [1, 1], [1, 0], [0, 0]], tiles ? UV.tiles : UV.slate, roofCol, [al[0], al[1], 3]);
        }
      }
      // front garden: low brick wall with a gate gap, planting, a wheelie bin
      if (sb > .4) {
        const g = rand(), gUV = g < .45 ? UV.patio : g < .8 ? UV.bed : UV.gravel;
        B.face([at(P0, .16), at(P1, .16), at(F1, .16), at(F0, .16)], [[0, 0], [W / 5, 0], [W / 5, sb / 5], [0, sb / 5]], gUV, lin('#ffffff', .85 + rand() * .2), [0, 0, 1]);
        const wm = h.m <= 3 ? h.m : pick([0, 0, 1, 3]), hedge = rand() < .18;
        const ad = h.dr ? .81 : .19, w0 = add(P0, mul(n0, .12)), w1 = add(P1, mul(n1, .12));
        const ga = lerp(w0, w1, ad - .1), gb = lerp(w0, w1, ad + .1);
        if (hedge) { lowWall(w0, ga, .15, 1.0, 'hedge', wm, .45); lowWall(gb, w1, .15, 1.0, 'hedge', wm, .45); }
        else {
          lowWall(w0, ga, .15, .72, 'wall', wm); lowWall(gb, w1, .15, .72, 'wall', wm);
          for (const p of [ga, gb]) box(p, t, .36, .36, .15, 1.02, U(A.wall(wm)), WHITE, UV.white, lin('#cfc5b2'), true);
        }
        lowWall(w0, add(F0, mul(n0, -.05)), .15, .72, 'wall', wm, .2);
        if (h.x & 2) lowWall(w1, add(F1, mul(n1, -.05)), .15, .72, 'wall', wm, .2);
        if (rand() < .55) blob(add(lerp(P0, P1, h.dr ? .45 : .6), mul(n, sb * .55)), .45, .38 + rand() * .3, .5, lin(pick(['#3f6e2e', '#4d7f35', '#5b8a3a', '#2f5e2a'])));
        if (rand() < .5) {
          const bc = add(lerp(P0, P1, h.dr ? .2 : .8), mul(n, Math.min(sb - .4, .7)));
          const body = lin(pick(['#1e1f21', '#1e1f21', '#2e4a2c', '#3a3d42'])), lid = lin(pick(['#1e1f21', '#2d6a35', '#2b4f9a', '#6b4a2b']));
          box(bc, t, .58, .7, .16, 1.08, UV.white, body); box(bc, t, .62, .76, 1.08, 1.14, UV.white, lid);
        }
      } else if (rand() < .18) { // bins out on the pavement
        const bc = sub(lerp(P0, P1, h.dr ? .2 : .8), mul(n, .5));
        box(bc, t, .58, .7, .15, 1.07, UV.white, lin('#1e1f21')); box(bc, t, .62, .76, 1.07, 1.13, UV.white, lin(pick(['#2d6a35', '#2b4f9a', '#1e1f21'])));
      }
      houseTris += B.count() - t0;
    }

    // ---------------- back gardens, fences, sheds
    for (const pl of T.plots) {
      const h = houses[pl.h], [B0, B1] = h.b, t = nrm(sub(B1, B0)), n = [-t[1], t[0]];
      const c = pl.p.reduce((s, q) => add(s, q), [0, 0]).map(v => v / pl.p.length); B.at(c[0], c[1]);
      const uvc = [UV.lawn, UV.rough, UV.patio, UV.gravel][pl.k], k = .85 + rand() * .22;
      const v2 = pl.p.map(([x, y]) => new THREE.Vector2(x, y));
      const tris = THREE.ShapeUtils.triangulateShape(v2, []);
      const uvOf = q => { const d = sub(q, B0); return [Math.min(1, Math.max(0, (d[0] * t[0] + d[1] * t[1]) / 5.5)), Math.min(1, Math.max(0, (d[0] * n[0] + d[1] * n[1]) / 18))]; };
      for (const [a, b, d] of tris) B.face([at(pl.p[a], .04), at(pl.p[b], .04), at(pl.p[d], .04)], [uvOf(pl.p[a]), uvOf(pl.p[b]), uvOf(pl.p[d])], uvc, lin('#ffffff', k), [0, 0, 1]);
      const nb = rand() < .6 ? 1 + Math.floor(rand() * 2) : 0, W = len(sub(B1, B0));
      for (let i = 0; i < nb; i++) { // shrubs along the side fences
        const side = rand() < .5 ? .12 : .88, q = add(lerp(B0, B1, side), mul(n, 3 + rand() * 9));
        if (pointInPoly(q, pl.p)) blob(q, .3, .55 + rand() * .45 * Math.min(1, W / 5), .7 + rand() * .4, lin(pick(['#3f6e2e', '#4d7f35', '#5b8a3a', '#2f5e2a', '#6b8f3a'])), ico, rand() * 6);
      }
    }
    for (const f of T.fences) {
      B.at(f.p[0][0], f.p[0][1]);
      for (let i = 1; i < f.p.length; i++) lowWall(f.p[i - 1], f.p[i], 0, f.t === 2 ? 1.6 : 1.75, f.t === 2 ? 'hedge' : 'fence', 0, f.t === 2 ? .6 : .06);
    }
    for (const w of T.walls) {
      B.at(w.p[0][0], w.p[0][1]);
      const kind = w.t === 1 ? 'wall' : w.t === 0 ? 'fence' : 'hedge';
      for (let i = 1; i < w.p.length; i++) lowWall(w.p[i - 1], w.p[i], .05, kind === 'wall' ? 1.75 : 1.8, kind, rand() < .7 ? 0 : 2, kind === 'hedge' ? .8 : .26);
    }
    for (const [x, y, ang, w, d] of T.sheds) {
      B.at(x, y); const u = [Math.cos(ang), Math.sin(ang)], v = [-u[1], u[0]], c = [x, y];
      box(c, u, w, d, 0, 1.95, UV.shed, lin('#ffffff', .7 + rand() * .45), UV.white, lin('#3a3a3c'));
      const hw = mul(u, w / 2 + .12), hd = mul(v, d / 2 + .12);
      B.face([at(sub(sub(c, hw), hd), 2.2), at(sub(add(c, hw), hd), 2.2), at(add(add(c, hw), hd), 1.95), at(add(sub(c, hw), hd), 1.95)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.white, lin('#3a3a3c'), [0, 0, 1]);
    }

    // ---------------- street furniture merged into the chunks: bollards, telegraph poles
    for (const [x, y] of T.bollards) { B.at(x, y); cyl([x, y], .15, 1.0, .1, .09, 6, lin('#1c1c1e'), lin('#1c1c1e')); }
    for (const [x, y] of T.poles) {
      B.at(x, y); cyl([x, y], .15, 8.4, .16, .11, 6, lin('#6a5844'), lin('#4a3c2e'));
      const a = rand() * Math.PI, u = [Math.cos(a), Math.sin(a)];
      box(add([x, y], mul(u, 0)), u, 1.3, .12, 7.75, 7.88, UV.white, lin('#4a3c2e'));
      for (const s of [-.5, .5]) cyl(add([x, y], mul(u, s)), 7.88, 8.05, .04, .04, 4, lin('#d8d8d0'));
    }

    // ---------------- OSM buildings the terraces didn't replace (flats, halls, the church)
    for (const b of this.map.buildings) {
      let pts = b.p.slice(), area = 0;
      for (let i = 0; i < pts.length; i++) { const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]; area += x1 * y2 - x2 * y1; }
      if (area < 0) pts.reverse();
      const c = pts.reduce((s, q) => add(s, q), [0, 0]).map(v => v / pts.length); B.at(c[0], c[1]);
      const church = b.k === 'church', hgt = church ? 12 : Math.min(b.h, 10), m = pick([0, 0, 1, 2, 3, 4]);
      const col = church ? lin('#d6ccb4') : TX.MATERIALS[m].render ? lin(pick(PAINT)) : lin('#ffffff', .9 + rand() * .1);
      const wuv = church ? UV.white : U(A.back(m));
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length], d = nrm(sub(q, p));
        tiledWall(p, q, 0, hgt, wuv, col, [d[1], -d[0], 0]);
      }
      if (b.r && !church) {
        let r = b.r.slice(), ra = 0; for (let i = 0; i < 4; i++) { const [x1, y1] = r[i], [x2, y2] = r[(i + 1) % 4]; ra += x1 * y2 - x2 * y1; }
        if (ra < 0) r.reverse();
        const l01 = len(sub(r[1], r[0])), l12 = len(sub(r[2], r[1]));
        if (l12 > l01) r = [r[1], r[2], r[3], r[0]];
        const sw = Math.min(l01, l12), rh = hgt + Math.min(3.2, sw * .38), m1 = lerp(r[1], r[2], .5), m0 = lerp(r[3], r[0], .5);
        const k = .85 + rand() * .2, rc = [k, k, k * 1.03], ln = nrm(sub(r[1], r[0])), o1 = [ln[1], -ln[0]];
        B.face([at(r[0], hgt), at(r[1], hgt), at(m1, rh), at(m0, rh)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.slate, rc, [o1[0], o1[1], 1]);
        B.face([at(r[2], hgt), at(r[3], hgt), at(m0, rh), at(m1, rh)], [[0, 0], [1, 0], [1, 1], [0, 1]], UV.slate, rc, [-o1[0], -o1[1], 1]);
        gable(r[1], r[2], m1, hgt, rh, wuv, col, [ln[0], ln[1], 0]); gable(r[3], r[0], m0, hgt, rh, wuv, col, [-ln[0], -ln[1], 0]);
      } else {
        const tris = THREE.ShapeUtils.triangulateShape(pts.map(([x, y]) => new THREE.Vector2(x, y)), []);
        const fc = church ? lin('#5d6470') : lin('#6f7175', .9 + rand() * .15);
        for (const [a, bb, d] of tris) B.face([at(pts[a], hgt), at(pts[bb], hgt), at(pts[d], hgt)], [[.5, .5], [.5, .5], [.5, .5]], UV.white, fc, [0, 0, 1]);
        if (!church) for (let k = 0; k < Math.min(4, Math.abs(area) / 160); k++) { // rooftop plant and vents
          const q = lerp(c, pts[Math.floor(rand() * pts.length)], .25 + rand() * .4);
          if (pointInPoly(q, pts)) box(q, [1, 0], .8 + rand() * 1.6, .8 + rand() * 1.2, hgt, hgt + .5 + rand() * .7, UV.white, lin('#b9bbbd'), UV.white, lin('#8f9295'));
        }
        if (!church) for (let i = 0; i < pts.length; i++) { // parapet with coping
          const p = pts[i], q = pts[(i + 1) % pts.length], d = sub(q, p), L = len(d);
          if (L > .3) box(lerp(p, q, .5), nrm(d), L + .25, .25, hgt, hgt + .45, U(A.wall(m)), col, UV.white, lin('#d9d2c4'), true);
        }
      }
      if (church) { // tower with battlements and a little spire
        const s = lin('#d0c6ae');
        box(c, [1, 0], 8, 8, 0, 30, UV.white, s);
        for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (i === 0 || j === 0 || i === 3 || j === 3) box([c[0] - 3.4 + i * 2.27, c[1] - 3.4 + j * 2.27], [1, 0], 1.2, 1.2, 30, 31.4, UV.white, s);
        cyl(c, 30, 35, 1.3, .05, 4, lin('#5d6470'));
      }
    }

    // ---------------- trees (back gardens, verges, the park): merged too, so off-screen ones are culled
    const crown = new THREE.IcosahedronGeometry(1, 1).attributes.position.array;
    const greens = ['#3f8a3a', '#4e9b3f', '#2f7a3d', '#6aa84f', '#5d9440', '#3a7f52', '#55803a'];
    this.map.trees.forEach(([x, y], i) => {
      B.at(x, y); const s = .75 + rand() * .7;
      cyl([x, y], 0, 3.3 * s, .26 * s, .17 * s, 5, lin('#6b4a32'));
      for (let k = 0; k < 2; k++) {
        const r = (2.2 - k * .6) * s, c = [x + (rand() - .5) * 1.4 * k, y + (rand() - .5) * 1.4 * k], h = (3.4 + k * 1.6) * s;
        blob(c, h, r, r * .88, lin(greens[(i + k) % greens.length], .9 + rand() * .2), crown, rand() * 6.3);
      }
    });

    // ---------------- merge into meshes, one per chunk
    const meshes = B.meshes(this.mats.town);
    for (const m of meshes) { m.castShadow = m.receiveShadow = true; this.scene.add(m); }

    // ---------------- overhead telephone wires, sagging, one draw call
    const wp = [];
    for (const [x1, y1, h1, x2, y2, h2] of T.wires) {
      const L = Math.hypot(x2 - x1, y2 - y1), sag = .25 + L * .025, N = 8;
      let prev = null;
      for (let k = 0; k <= N; k++) {
        const s = k / N, p = [x1 + (x2 - x1) * s, h1 + (h2 - h1) * s - sag * 4 * s * (1 - s), -(y1 + (y2 - y1) * s)];
        if (prev) wp.push(...prev, ...p); prev = p;
      }
    }
    const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
    const wires = new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: 0x3a3a3a, transparent: true, opacity: .14, depthWrite: false })); // UI: faint, so they don't score black lines across the top-down view
    wires.frustumCulled = false; this.scene.add(wires);
    this.townStats = { chunks: meshes.length, tris: B.total() / 3, houseTris: houseTris / 3, houses: houses.length };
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
