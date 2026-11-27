// Road, pavement, path, rail and water geometry draped on the terrain.
import * as THREE from 'three';
import { U, patch, GLSL_NOISE } from './env.js';
import { decodePts, cumLengths, resample, clamp, Grid, hash01, polyArea, GArr } from './util.js';

const KIND = { minor: 0, twoway: 1, major: 2, oneway: 3, foot: 4, unpaved: 5, paving: 6, cycle: 7, steps: 8 };

class GeoBuf {
  constructor() { this.p = new GArr(); this.n = new GArr(); this.uv = new GArr(); this.a = new GArr(); this.i = new GArr(Uint32Array); this.v = 0; }
  vert(x, y, z, nx, ny, nz, u, v, a0, a1, a2, a3) { this.p.p3(x, y, z); this.n.p3(nx, ny, nz); this.uv.p2(u, v); this.a.p4(a0, a1, a2, a3); return this.v++; }
  tri(a, b, c) { this.i.p3(a, b, c); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.out(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.out(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.out(), 2));
    g.setAttribute('aR', new THREE.BufferAttribute(this.a.out(), 4));
    const ii = this.i.out();
    g.setIndex(new THREE.BufferAttribute(this.v > 65535 ? ii : Uint16Array.from(ii), 1));
    g.computeBoundingSphere();
    return g;
  }
}

// offset a polyline to left (+) by d with miters
function offsetPts(pts, d) {
  const n = pts.length, out = new Array(n);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    let tx = 0, tz = 0;
    if (i > 0) { const dx = p[0] - pts[i - 1][0], dz = p[1] - pts[i - 1][1], L = Math.hypot(dx, dz) || 1; tx += dx / L; tz += dz / L; }
    if (i < n - 1) { const dx = pts[i + 1][0] - p[0], dz = pts[i + 1][1] - p[1], L = Math.hypot(dx, dz) || 1; tx += dx / L; tz += dz / L; }
    const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    // left normal = (tz, -tx)
    let lx = tz, lz = -tx;
    let k = 1;
    if (i > 0 && i < n - 1) {
      const dx = p[0] - pts[i - 1][0], dz = p[1] - pts[i - 1][1], L2 = Math.hypot(dx, dz) || 1;
      const cos = (lx * (dz / L2) + lz * (-dx / L2));
      k = 1 / Math.max(0.5, cos);
    }
    out[i] = [p[0] + lx * d * k, p[1] + lz * d * k];
  }
  return out;
}

export class RoadBuilder {
  constructor(world, net, railH) { this.world = world; this.net = net; this.railH = railH; }

  edgeHeightFn(e) {
    const w = this.world;
    if (e.bridge || (e.layer > 0 && e.len < 120)) {
      const A = e.pts[0], B = e.pts[e.pts.length - 1];
      const ha = w.heightAt(A[0], A[1]), hb = w.heightAt(B[0], B[1]);
      const lift = e.layer > 0 ? 0.6 : 0.25;
      return (x, z, along) => { const t = along / (e.len || 1); return ha + (hb - ha) * t + lift + Math.sin(t * Math.PI) * 0.4; };
    }
    return (x, z) => w.heightAt(x, z);
  }

  build() {
    const net = this.net, w = this.world;
    const road = new GeoBuf(), pave = new GeoBuf(), path = new GeoBuf(), kerb = new GeoBuf(), parapet = new GeoBuf();
    this.frontage = [];
    const centre = (x, z) => Math.hypot(x, z) < 650;
    this.lamps = [];
    for (const e of net.edges) {
      if (e.tunnel) continue;
      const pts = resample(e.pts, 4);
      const cum = cumLengths(pts);
      const hf = this.edgeHeightFn(e);
      const hw = e.width / 2;
      const A = net.nodes[e.a], B = net.nodes[e.b];
      let kind;
      if (e.car) {
        if (e.unpaved) kind = KIND.unpaved;
        else if (e.ow !== 0 || e.roundabout) kind = e.rank >= 3 ? KIND.oneway : KIND.minor;
        else if (e.rank >= 3) kind = KIND.major;
        else if (e.rank >= 1 && e.width >= 5) kind = KIND.twoway;
        else kind = KIND.minor;
      } else if (e.hw === 'pedestrian') kind = KIND.paving;
      else if (e.hw === 'steps') kind = KIND.steps;
      else if (e.hw === 'cycleway') kind = KIND.cycle;
      else kind = e.unpaved || e.hw === 'track' || e.hw === 'bridleway' ? KIND.unpaved : KIND.foot;
      let flags = 0;
      if (e.car && e.rank >= 2 && centre(e.pts[0][0], e.pts[0][1])) flags |= 1; // double yellows
      // give way markings where a minor road meets a bigger one
      const gA = A.cdeg >= 3 && net.edges && this.minorAt(e, A) ? 1 : 0;
      const gB = B.cdeg >= 3 && this.minorAt(e, B) ? 1 : 0;
      if (gA) flags |= 2; if (gB) flags |= 4;
      const trimA = A.cdeg >= 3 ? A.maxHW + 1.5 : 0, trimB = B.cdeg >= 3 ? B.maxHW + 1.5 : 0;
      const L = cum[cum.length - 1];
      const buf = e.car ? road : (kind === KIND.paving ? road : path);
      const yoff = e.car ? 0.07 + e.rank * 0.004 : 0.09;
      const Lp = offsetPts(pts, hw), Rp = offsetPts(pts, -hw);
      const base = buf.v;
      for (let i = 0; i < pts.length; i++) {
        const along = cum[i];
        const yl = hf(Lp[i][0], Lp[i][1], along) + yoff, yr = hf(Rp[i][0], Rp[i][1], along) + yoff;
        // markings suppressed near junction ends
        const endA = A.cdeg >= 3 ? along - trimA : 99, endB = B.cdeg >= 3 ? L - along - trimB : 99;
        const fl2 = flags + (endB < endA ? 8 : 0);
        buf.vert(Lp[i][0], yl, Lp[i][1], 0, 1, 0, hw, along, kind, fl2, Math.min(endA, endB), hw);
        buf.vert(Rp[i][0], yr, Rp[i][1], 0, 1, 0, -hw, along, kind, fl2, Math.min(endA, endB), hw);
      }
      for (let i = 0; i < pts.length - 1; i++) {
        const a = base + i * 2; buf.tri(a, a + 2, a + 1); buf.tri(a + 1, a + 2, a + 3);
      }
      // pavements & kerbs
      if (e.pave && !e.bridge) {
        const pw = e.rank >= 4 ? 2.4 : 1.8;
        for (const side of [1, -1]) {
          const inner = offsetPts(pts, side * hw), outer = offsetPts(pts, side * (hw + pw));
          let i0 = 0, i1 = pts.length - 1;
          while (i0 < i1 && cum[i0] < trimA) i0++;
          while (i1 > i0 && L - cum[i1] < trimB) i1--;
          if (i1 - i0 < 1) continue;
          const pb = pave.v, kb = kerb.v;
          for (let i = i0; i <= i1; i++) {
            const yi = hf(inner[i][0], inner[i][1], cum[i]) + 0.2, yo = hf(outer[i][0], outer[i][1], cum[i]) + 0.2;
            pave.vert(inner[i][0], yi, inner[i][1], 0, 1, 0, 0, cum[i], 0, 0, 0, pw);
            pave.vert(outer[i][0], yo, outer[i][1], 0, 1, 0, pw, cum[i], 0, 0, 0, pw);
            const yr = hf(inner[i][0], inner[i][1], cum[i]) + yoff - 0.02;
            const nx = -side * (pts[Math.min(i + 1, pts.length - 1)][1] - pts[Math.max(i - 1, 0)][1]), nz = side * (pts[Math.min(i + 1, pts.length - 1)][0] - pts[Math.max(i - 1, 0)][0]);
            const nl = Math.hypot(nx, nz) || 1;
            kerb.vert(inner[i][0], yr, inner[i][1], -nx / nl, 0, -nz / nl, 0, cum[i], 0, 0, 0, 0);
            kerb.vert(inner[i][0], yi, inner[i][1], -nx / nl, 0, -nz / nl, 1, cum[i], 0, 0, 0, 0);
          }
          for (let i = 0; i < i1 - i0; i++) {
            const a = pb + i * 2, k = kb + i * 2;
            if (side > 0) { pave.tri(a, a + 2, a + 1); pave.tri(a + 1, a + 2, a + 3); kerb.tri(k, k + 1, k + 2); kerb.tri(k + 1, k + 3, k + 2); }
            else { pave.tri(a, a + 1, a + 2); pave.tri(a + 1, a + 3, a + 2); kerb.tri(k, k + 2, k + 1); kerb.tri(k + 1, k + 2, k + 3); }
          }
          // front-garden boundaries: privet/laurel hedges, low brick walls, gaps for drives
          if (e.rank >= 1 && e.rank <= 2 && L > 24 && this.frontage) {
            const hedgeLine = offsetPts(pts, side * (hw + pw + 0.55));
            let d = Math.max(trimA, 3) + hash01(e.id * 3 + side) * 4;
            while (d < L - Math.max(trimB, 3) - 2) {
              const seg = 4 + hash01(d * 7 + e.id) * 7, gap = 2.6 + hash01(d * 11 + e.id) * 2.5;
              const d1 = Math.min(d + seg, L - Math.max(trimB, 3));
              let k0 = 0; while (k0 < cum.length - 2 && cum[k0 + 1] < d) k0++;
              const px = hedgeLine[k0][0], pz = hedgeLine[k0][1];
              const tx = pts[Math.min(k0 + 1, pts.length - 1)][0] - pts[k0][0], tz = pts[Math.min(k0 + 1, pts.length - 1)][1] - pts[k0][1], tl = Math.hypot(tx, tz) || 1;
              const bx = px + (tz / tl) * side * 2.5, bz = pz - (tx / tl) * side * 2.5;
              const h = hash01(d * 13 + e.id * 5 + side);
              if (!this.bAt || (!this.bAt(bx, bz) && !this.bAt(px, pz))) {
                const sub = []; for (let i = 0; i < pts.length; i++) if (cum[i] >= d && cum[i] <= d1) sub.push(hedgeLine[i]);
                const sp = (t) => { let k = 0; while (k < cum.length - 2 && cum[k + 1] < t) k++; const f = (t - cum[k]) / ((cum[k + 1] - cum[k]) || 1); return [hedgeLine[k][0] + (hedgeLine[k + 1][0] - hedgeLine[k][0]) * f, hedgeLine[k][1] + (hedgeLine[k + 1][1] - hedgeLine[k][1]) * f]; };
                const line = [sp(d), ...sub, sp(d1)];
                if (h < 0.55) this.frontage.push({ k: 1, h: 0.9 + hash01(d * 3) * 0.9, pts: line });
                else if (h < 0.8) this.frontage.push({ k: 4, h: 0.75, pts: line });
              }
              d = d1 + gap;
            }
          }
          // street lamps along pavements (UK: ~every 33m on residential, alternate sides)
          if (e.rank >= 1) {
            const spacing = e.rank >= 4 ? 30 : 36;
            const ph = hash01(e.id * 7 + (side > 0 ? 1 : 2)) * spacing + (side > 0 ? 0 : spacing / 2);
            for (let d = ph + Math.max(trimA, 4); d < L - Math.max(trimB, 4); d += spacing * (e.rank >= 4 ? 1 : 2)) {
              let k = 0; while (k < cum.length - 2 && cum[k + 1] < d) k++;
              const t = (d - cum[k]) / ((cum[k + 1] - cum[k]) || 1);
              const ox = outer[k][0] + (outer[k + 1][0] - outer[k][0]) * t, oz = outer[k][1] + (outer[k + 1][1] - outer[k][1]) * t;
              const ix = inner[k][0] + (inner[k + 1][0] - inner[k][0]) * t, iz = inner[k][1] + (inner[k + 1][1] - inner[k][1]) * t;
              const lx = ix + (ox - ix) * 0.82, lz = iz + (oz - iz) * 0.82;
              this.lamps.push({ x: lx, z: lz, y: w.heightAt(lx, lz), dx: ix - ox, dz: iz - oz, big: e.rank >= 4, centre: centre(lx, lz) });
            }
          }
        }
      }
      // bridge parapets
      if (e.bridge && e.len > 6) {
        for (const side of [1, -1]) {
          const ln = offsetPts(pts, side * (hw + (e.car ? 0.8 : 0.3)));
          const b0 = parapet.v;
          for (let i = 0; i < pts.length; i++) {
            const y = hf(ln[i][0], ln[i][1], cum[i]);
            parapet.vert(ln[i][0], y - 1.2, ln[i][1], side, 0, 0, cum[i], 0, 0, 0, 0, 0);
            parapet.vert(ln[i][0], y + 1.05, ln[i][1], side, 0, 0, cum[i], 2.25, 0, 0, 0, 0);
          }
          for (let i = 0; i < pts.length - 1; i++) { const a = b0 + i * 2; parapet.tri(a, a + 1, a + 2); parapet.tri(a + 1, a + 3, a + 2); parapet.tri(a, a + 2, a + 1); parapet.tri(a + 1, a + 2, a + 3); }
        }
      }
    }
    // junction discs
    for (const n of net.nodes) {
      if (n.cdeg < 3) continue;
      const r = n.maxHW + 0.6; const c = road.v; const y = w.heightAt(n.x, n.z) + 0.065;
      road.vert(n.x, y, n.z, 0, 1, 0, 0, 0, KIND.minor, 0, -5, r);
      const S = 14;
      for (let k = 0; k < S; k++) { const a = k / S * Math.PI * 2; const x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r; road.vert(x, w.heightAt(x, z) + 0.065, z, 0, 1, 0, 0, 0, KIND.minor, 0, -5, r); }
      for (let k = 0; k < S; k++) road.tri(c, c + 1 + ((k + 1) % S), c + 1 + k);
    }
    this.geo = { road: road.build(), pave: pave.build(), path: path.build(), kerb: kerb.build(), parapet: parapet.build() };
    return this.geo;
  }

  minorAt(e, N) {
    // is e a lower-ranked road than another road at node N?
    let maxOther = -1;
    for (const o of this.net.edges.length ? this.nodeEdges(N) : []) if (o !== e && o.car) maxOther = Math.max(maxOther, o.rank);
    return e.car && e.rank < maxOther && N.ctrl !== 1 && N.ctrl !== 4;
  }
  nodeEdges(N) {
    if (!this._ne) { this._ne = new Map(); for (const e of this.net.edges) { for (const k of [e.a, e.b]) { let a = this._ne.get(k); if (!a) this._ne.set(k, a = []); a.push(e); } } }
    return this._ne.get(N.i) || [];
  }

  materials() {
    const road = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    patch(road, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aR; varying vec4 vR; varying vec2 vRuv; varying vec3 vWP2;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvR = aR; vRuv = uv;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP2 = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec4 vR; varying vec2 vRuv; varying vec3 vWP2; uniform float uWet; uniform float uSnow; uniform float uRain; uniform float uTime;
        ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float kind = floor(vR.x + 0.5); float fl = floor(vR.y + 0.5); float endD = vR.z; float hw = vR.w;
        float u = vRuv.x; float v = vRuv.y;
        vec3 asph = vec3(0.085, 0.087, 0.09);
        float n = fbm2(vWP2.xz * 0.35); float n2 = vnoise(vWP2.xz * 6.0);
        asph *= 0.82 + 0.35 * n + 0.15 * (n2 - 0.5);
        // patch repairs
        float patchm = step(0.72, vnoise(floor(vWP2.xz / 2.5) * 0.37 + 4.0));
        asph = mix(asph, asph * 0.7, patchm * 0.6);
        vec3 col = asph;
        if (kind > 5.5 && kind < 6.5) { // york stone paving
          vec2 g = vWP2.xz / vec2(0.9, 0.6);
          float joint = min(abs(fract(g.x) - 0.5), abs(fract(g.y + floor(g.x) * 0.5) - 0.5));
          col = vec3(0.36, 0.34, 0.31) * (0.85 + 0.3 * h21(floor(g))) * (0.9 + 0.2 * n);
          col *= mix(0.75, 1.0, smoothstep(0.44, 0.48, 0.5 - joint));
        }
        if (kind > 4.5 && kind < 5.5) col = vec3(0.26, 0.22, 0.17) * (0.8 + 0.4 * n);
        float lw = 0.1;
        vec3 white = vec3(0.75, 0.75, 0.72);
        float mk = 0.0; vec3 mc = white;
        float wear = 0.65 + 0.35 * vnoise(vWP2.xz * 2.0);
        if (endD > 0.0) {
          if (kind > 0.5 && kind < 2.5) { // centre dashes
            float dash = step(fract(v / 9.0), 0.44);
            mk = max(mk, (1.0 - smoothstep(lw * 0.5, lw * 0.5 + 0.02, abs(u))) * dash);
          }
          if (kind > 1.5 && kind < 3.5) { // edge lines
            mk = max(mk, 1.0 - smoothstep(0.05, 0.07, abs(abs(u) - (hw - 0.35))));
          }
          if (mod(fl, 2.0) > 0.5 && kind < 3.5) { // double yellow lines (no waiting)
            float y1 = 1.0 - smoothstep(0.04, 0.055, abs(abs(u) - (hw - 0.22)));
            float y2 = 1.0 - smoothstep(0.04, 0.055, abs(abs(u) - (hw - 0.42)));
            float yl = max(y1, y2);
            if (yl > mk) { mk = yl; mc = vec3(0.75, 0.55, 0.08); }
          }
        }
        // give way markings (double dashed transverse line) on approach lane
        float gA = mod(floor(fl / 2.0), 2.0), gB = mod(floor(fl / 4.0), 2.0), nearB = mod(floor(fl / 8.0), 2.0);
        float gw = nearB > 0.5 ? gB * step(0.0, u) : gA * step(u, 0.0);
        if (endD < 0.2 && endD > -1.6 && gw > 0.5 && kind < 3.5) {
          float t = -endD;
          float tl = (step(abs(t - 0.25), 0.1) + step(abs(t - 0.75), 0.1)) * step(fract(u / 1.2), 0.55);
          mk = max(mk, tl * 0.95);
        }
        col = mix(col, mc, mk * wear);
        float isRoad = step(kind, 3.5) + step(4.5, kind) * step(kind, 6.5);
        // wetness: darker + puddles
        float pud = smoothstep(0.58, 0.68, fbm2(vWP2.xz * 0.18 + 2.0));
        col *= 1.0 - uWet * 0.35;
        float track = (kind > 0.5 && kind < 3.5) ? smoothstep(0.35, 0.0, abs(abs(u) - hw * 0.5)) * 0.45 : 0.0;
        col = mix(col, vec3(0.93, 0.95, 0.98), clamp(uSnow * (0.8 + 0.2 * n) * (1.0 - track) * (kind > 1.5 && kind < 3.5 ? 0.7 : 0.95), 0.0, 1.0));
        diffuseColor.rgb = col;
        float rWet = mix(1.0, mix(0.32, 0.04, pud), uWet);
        `)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= rWet;');
    });
    const pave = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
    patch(pave, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vPuv; varying vec3 vWPp;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvPuv = uv;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPp = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vPuv; varying vec3 vWPp; uniform float uWet; uniform float uSnow; ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float slabs = step(length(vWPp.xz), 750.0);
        vec2 g = vec2(vPuv.x / 0.6, vPuv.y / 0.6);
        float j = min(abs(fract(g.x) - 0.5), abs(fract(g.y) - 0.5));
        vec3 slab = vec3(0.3, 0.285, 0.26) * (0.88 + 0.2 * h21(floor(g))) * (0.85 + 0.25 * fbm2(vWPp.xz * 0.4));
        slab *= mix(0.75, 1.0, smoothstep(0.45, 0.48, 0.5 - j));
        vec3 tarmac = vec3(0.115, 0.115, 0.118) * (0.8 + 0.3 * fbm2(vWPp.xz * 0.5)) * (0.9 + 0.2 * vnoise(vWPp.xz * 8.0));
        vec3 c = mix(tarmac, slab, slabs);
        c *= 1.0 - uWet * 0.3;
        c = mix(c, vec3(0.93, 0.95, 0.98), uSnow);
        diffuseColor.rgb = c;
        float pr = mix(1.0, 0.35, uWet);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= pr;');
    });
    const path = road.clone(); path.onBeforeCompile = road.onBeforeCompile; path.polygonOffsetFactor = -1.5;
    const kerb = new THREE.MeshStandardMaterial({ color: 0x8a877f, roughness: 0.85 });
    patch(kerb);
    const parapet = new THREE.MeshStandardMaterial({ color: 0x7a5a48, roughness: 0.9, side: THREE.DoubleSide });
    patch(parapet);
    return { road, pave, path, kerb, parapet };
  }

  meshes() {
    const m = this.materials();
    const out = [];
    for (const k of ['road', 'pave', 'path', 'kerb', 'parapet']) {
      const mesh = new THREE.Mesh(this.geo[k], m[k]);
      mesh.receiveShadow = true; mesh.castShadow = k === 'parapet';
      mesh.name = k;
      out.push(mesh);
    }
    return out;
  }
}

// ------------------------------------------------------------------ railways
export class RailBuilder {
  constructor(world) {
    this.world = world;
    const D = world.D;
    this.rails = D.rails.map((r) => ({ k: r[0], br: r[1], name: world.s(r[2]), svc: world.s(r[3]), pts: decodePts(r[4]), h: r[5].map((v) => v / 10), closed: r[6] }));
    // spatial lookup of track heights
    this.hgrid = new Grid(30);
    for (const r of this.rails) if (r.k === 0) {
      const rs = resample(r.pts, 5);
      const cum = cumLengths(r.pts);
      const rcum = cumLengths(rs);
      for (let i = 0; i < rs.length; i++) {
        // interpolate heights from original points
        const d = rcum[i] / (rcum[rcum.length - 1] || 1) * cum[cum.length - 1];
        let k = 0; while (k < cum.length - 2 && cum[k + 1] < d) k++;
        const t = clamp((d - cum[k]) / ((cum[k + 1] - cum[k]) || 1), 0, 1);
        const h = r.h.length ? r.h[k] + (r.h[k + 1] - r.h[k]) * t : world.heightAt(rs[i][0], rs[i][1]);
        this.hgrid.add(rs[i][0], rs[i][1], [rs[i][0], rs[i][1], h - world.meta.hbase]);
      }
    }
  }
  heightAt(x, z) {
    const c = this.hgrid.query(x, z, 30);
    let best = null, bd = 1e9;
    for (const p of c) { const d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < bd) { bd = d; best = p; } }
    if (!best || bd > 900) return this.world.heightAt(x, z);
    return best[2];
  }
  build(scene) {
    const w = this.world;
    const ballast = new GeoBuf(), rail = new GeoBuf(), plat = new GeoBuf();
    this.masts = [];
    for (const r of this.rails) {
      if (r.k === 0) {
        const pts = resample(r.pts, 4); const cum = cumLengths(pts);
        const hs = pts.map((p) => this.heightAt(p[0], p[1]) + 0.25);
        const Lb = offsetPts(pts, 1.9), Rb = offsetPts(pts, -1.9);
        const b = ballast.v;
        for (let i = 0; i < pts.length; i++) {
          ballast.vert(Lb[i][0], hs[i] - 0.25, Lb[i][1], 0, 1, 0, 1.9, cum[i], 0, 0, 0, 0);
          ballast.vert(Rb[i][0], hs[i] - 0.25, Rb[i][1], 0, 1, 0, -1.9, cum[i], 0, 0, 0, 0);
        }
        for (let i = 0; i < pts.length - 1; i++) { const a = b + i * 2; ballast.tri(a, a + 2, a + 1); ballast.tri(a + 1, a + 2, a + 3); }
        for (const off of [0.7175, -0.7175]) {
          const c = offsetPts(pts, off), l = offsetPts(pts, off + 0.04), rr = offsetPts(pts, off - 0.04);
          const b2 = rail.v;
          for (let i = 0; i < pts.length; i++) {
            const y = hs[i] + 0.17;
            rail.vert(l[i][0], y, l[i][1], 0, 1, 0, 0, 0, 0, 0, 0, 0);
            rail.vert(rr[i][0], y, rr[i][1], 0, 1, 0, 0, 0, 0, 0, 0, 0);
          }
          for (let i = 0; i < pts.length - 1; i++) { const a = b2 + i * 2; rail.tri(a, a + 2, a + 1); rail.tri(a + 1, a + 2, a + 3); }
        }
        // OLE masts on main line (electrified Midland Main Line)
        if (r.svc !== 'siding' && pts[0][0] > 500) {
          for (let d = 10 + hash01(Math.round(pts[0][0])) * 20; d < cum[cum.length - 1]; d += 55) {
            let k = 0; while (k < cum.length - 2 && cum[k + 1] < d) k++;
            const t = (d - cum[k]) / ((cum[k + 1] - cum[k]) || 1);
            const x = pts[k][0] + (pts[k + 1][0] - pts[k][0]) * t, z = pts[k][1] + (pts[k + 1][1] - pts[k][1]) * t;
            const dx = pts[k + 1][0] - pts[k][0], dz = pts[k + 1][1] - pts[k][1]; const L = Math.hypot(dx, dz) || 1;
            this.masts.push({ x, z, y: hs[k], dx: dx / L, dz: dz / L });
          }
        }
      } else if (r.k === 1) {
        // platforms
        const closed = r.closed && r.pts.length >= 3;
        let poly = r.pts;
        if (!closed) {
          const pts = r.pts; const L = offsetPts(pts, 2.2), R = offsetPts(pts, -2.2);
          poly = L.concat(R.reverse());
        }
        if (polyArea(poly) < 0) poly = poly.slice().reverse();
        let h = 0; for (const p of poly) h += this.heightAt(p[0], p[1]); h = h / poly.length + 0.95;
        const shape = poly.map((p) => new THREE.Vector2(p[0], p[1]));
        const tris = THREE.ShapeUtils.triangulateShape(shape, []);
        const b = plat.v;
        for (const p of poly) plat.vert(p[0], h, p[1], 0, 1, 0, p[0], p[1], 1, 0, 0, 0);
        for (const t of tris) plat.tri(b + t[0], b + t[2], b + t[1]);
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i], c = poly[(i + 1) % poly.length];
          const nx = c[1] - a[1], nz = -(c[0] - a[0]); const L = Math.hypot(nx, nz) || 1;
          const k = plat.v;
          plat.vert(a[0], h - 1.4, a[1], nx / L, 0, nz / L, 0, 0, 0, 0, 0, 0);
          plat.vert(c[0], h - 1.4, c[1], nx / L, 0, nz / L, 0, 0, 0, 0, 0, 0);
          plat.vert(a[0], h, a[1], nx / L, 0, nz / L, 0, 0, 0, 0, 0, 0);
          plat.vert(c[0], h, c[1], nx / L, 0, nz / L, 0, 0, 0, 0, 0, 0);
          plat.tri(k, k + 2, k + 1); plat.tri(k + 1, k + 2, k + 3);
        }
      }
    }
    const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    patch(bm, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vBuv; varying vec3 vWPb;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvBuv = uv;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPb = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vBuv; varying vec3 vWPb; ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 c = vec3(0.24, 0.215, 0.19) * (0.7 + 0.5 * vnoise(vWPb.xz * 9.0)) * (0.85 + 0.25 * fbm2(vWPb.xz * 0.3));
        float sl = step(abs(fract(vBuv.y / 0.65) - 0.5), 0.13) * step(abs(vBuv.x), 1.3);
        c = mix(c, vec3(0.32, 0.3, 0.28), sl);
        diffuseColor.rgb = c;`);
    });
    const rm = new THREE.MeshStandardMaterial({ color: 0x9a9590, roughness: 0.25, metalness: 0.9 }); patch(rm);
    const pm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
    patch(pm, (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aR; varying float vTop; varying vec3 vWPq;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvTop = aR.x;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPq = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vTop; varying vec3 vWPq; ${GLSL_NOISE}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 c = vTop > 0.5 ? vec3(0.27, 0.265, 0.26) * (0.85 + 0.3 * vnoise(vWPq.xz * 2.0)) : vec3(0.35, 0.22, 0.17);
        diffuseColor.rgb = c;`);
    });
    const meshes = [new THREE.Mesh(ballast.build(), bm), new THREE.Mesh(rail.build(), rm), new THREE.Mesh(plat.build(), pm)];
    meshes.forEach((m) => { m.receiveShadow = true; m.castShadow = false; });
    meshes[2].castShadow = true;
    // OLE masts
    if (this.masts.length) {
      const pole = new THREE.BoxGeometry(0.3, 8.2, 0.3); pole.translate(0, 4.1, 0);
      const arm = new THREE.BoxGeometry(0.12, 0.12, 4.2); arm.translate(0, 7.4, -1.8);
      const g = mergeGeos([pole, arm]);
      const im = new THREE.InstancedMesh(g, patch(new THREE.MeshStandardMaterial({ color: 0x8c9093, metalness: 0.6, roughness: 0.5 })), this.masts.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1);
      this.masts.forEach((m, i) => {
        const ang = Math.atan2(m.dx, m.dz);
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang + Math.PI / 2);
        const side = (i % 2) ? 1 : -1;
        m4.compose(new THREE.Vector3(m.x + m.dz * 3.2 * side, m.y - 0.2, m.z - m.dx * 3.2 * side), q, new THREE.Vector3(side, 1, side));
        im.setMatrixAt(i, m4);
      });
      im.castShadow = true;
      meshes.push(im);
      // contact wires
      const wp = [];
      for (const r of this.rails) if (r.k === 0 && r.svc !== 'siding' && r.pts[0][0] > 500) {
        const pts = resample(r.pts, 20);
        for (let i = 0; i < pts.length - 1; i++) {
          const y1 = this.heightAt(pts[i][0], pts[i][1]) + 5.6, y2 = this.heightAt(pts[i + 1][0], pts[i + 1][1]) + 5.6;
          wp.push(pts[i][0], y1, pts[i][1], pts[i + 1][0], y2, pts[i + 1][1]);
          wp.push(pts[i][0], y1 + 1.1, pts[i][1], pts[i + 1][0], y2 + 1.1, pts[i + 1][1]);
        }
      }
      const wg = new THREE.BufferGeometry(); wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
      meshes.push(new THREE.LineSegments(wg, patch(new THREE.LineBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0.7 }))));
    }
    return meshes;
  }
}

export function mergeGeos(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  const hasCol = list.every((g) => g.attributes.color);
  const col = hasCol ? new Float32Array(nv * 3) : null;
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, vo * 3);
    if (col) col.set(g.attributes.color.array, vo * 3);
    if (g.index) { for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo; io += g.index.count; }
    else { for (let i = 0; i < g.attributes.position.count; i++) idx[io + i] = i + vo; io += g.attributes.position.count; }
    vo += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

// ------------------------------------------------------------------ water
export function buildWater(world) {
  const D = world.D; const hb = world.meta.hbase;
  const b = new GeoBuf();
  const lakes = [];
  for (const l of D.water.lakes) {
    const lvl = l[1] / 10 - hb; let pts = decodePts(l[2]); const holes = l[3].map(decodePts);
    if (pts.length < 3) continue;
    if (polyArea(pts) < 0) pts = pts.reverse();
    const shape = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    const hs = holes.filter((h) => h.length >= 3).map((h) => (polyArea(h) > 0 ? h.slice().reverse() : h).map((p) => new THREE.Vector2(p[0], p[1])));
    const tris = THREE.ShapeUtils.triangulateShape(shape, hs);
    const all = shape.concat(...hs);
    const base = b.v;
    for (const p of all) b.vert(p.x, lvl, p.y, 0, 1, 0, p.x, p.y, 0, 0, 0, 0);
    for (const t of tris) b.tri(base + t[0], base + t[2], base + t[1]);
    lakes.push({ pts, holes, lvl, name: world.s(l[0]) });
  }
  const rivers = [];
  for (const r of D.water.rivers) {
    const wd = r[1] / 10; const pts = decodePts(r[2]); const surf = r[3].map((v) => v / 10 - hb);
    const rs = resample(pts, 3); const cum = cumLengths(pts), rc = cumLengths(rs);
    const L = offsetPts(rs, wd / 2 + 0.6), R = offsetPts(rs, -wd / 2 - 0.6);
    const base = b.v;
    for (let i = 0; i < rs.length; i++) {
      const d = rc[i] / (rc[rc.length - 1] || 1) * cum[cum.length - 1];
      let k = 0; while (k < cum.length - 2 && cum[k + 1] < d) k++;
      const t = clamp((d - cum[k]) / ((cum[k + 1] - cum[k]) || 1), 0, 1);
      const y = surf.length > 1 ? surf[k] + (surf[k + 1] - surf[k]) * t : surf[0];
      b.vert(L[i][0], y, L[i][1], 0, 1, 0, L[i][0], L[i][1], 1, rc[i], 0, 0);
      b.vert(R[i][0], y, R[i][1], 0, 1, 0, R[i][0], R[i][1], 1, rc[i], 0, 0);
    }
    for (let i = 0; i < rs.length - 1; i++) { const a = base + i * 2; b.tri(a, a + 2, a + 1); b.tri(a + 1, a + 2, a + 3); }
    rivers.push({ pts, w: wd, name: world.s(r[0]) });
  }
  const mat = new THREE.MeshStandardMaterial({ color: 0x1d2a24, roughness: 0.05, metalness: 0.0, transparent: true, opacity: 0.92 });
  patch(mat, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aR; varying vec4 vWR; varying vec3 vWPw;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvWR = aR;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPw = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec4 vWR; varying vec3 vWPw; uniform float uTime; uniform float uRain; uniform vec2 uWind; uniform float uFrost; ${GLSL_NOISE}
      vec2 ripple(vec2 p, float t){ vec2 cell = floor(p); vec2 acc = vec2(0);
        for (int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c = cell+vec2(x,y); float h=h21(c); vec2 o = c + vec2(h, fract(h*13.1));
          float ph = fract(t*0.9 + h*7.0); vec2 d = p - o; float r = length(d); float ring = sin((r - ph*1.2)*28.0) * smoothstep(0.0,0.2,ph) * (1.0-ph) * smoothstep(0.5, 0.0, abs(r - ph*1.2));
          acc += d / max(r, 0.001) * ring; }
        return acc; }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec2 p = vWPw.xz;
        float flow = vWR.x > 0.5 ? 1.0 : 0.0;
        vec2 t = uWind * uTime * 0.04 + vec2(0.0, -uTime * 0.25 * flow);
        float e = 0.08;
        float h0 = fbm2(p * 0.45 + t) + 0.5 * vnoise(p * 2.3 - t * 2.0);
        float hx = fbm2((p + vec2(e, 0.0)) * 0.45 + t) + 0.5 * vnoise((p + vec2(e, 0.0)) * 2.3 - t * 2.0);
        float hz = fbm2((p + vec2(0.0, e)) * 0.45 + t) + 0.5 * vnoise((p + vec2(0.0, e)) * 2.3 - t * 2.0);
        vec2 g = vec2(hx - h0, hz - h0) / e * (0.06 + length(uWind) * 0.02);
        if (uRain > 0.02) g += ripple(p * 1.6, uTime) * 0.08 * uRain + ripple(p * 2.3 + 5.0, uTime * 1.3) * 0.06 * uRain;
        vec3 wn = normalize(vec3(-g.x, 1.0, -g.y));
        normal = normalize((viewMatrix * vec4(wn, 0.0)).xyz);
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb = mix(vec3(0.05, 0.075, 0.06), vec3(0.06, 0.08, 0.07), vnoise(vWPw.xz*0.1));
      `);
  });
  const mesh = new THREE.Mesh(b.build(), mat);
  mesh.receiveShadow = true; mesh.name = 'water'; mesh.renderOrder = 2;
  return { mesh, lakes, rivers };
}
