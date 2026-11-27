// Terrain mesh, painted landcover texture, distant countryside.
import * as THREE from 'three';
import { U, patch, GLSL_NOISE } from './env.js';
import { decodePts, obb, hash01, rng, clamp, fbm } from './util.js';

export const LC_COL = {
  grass: '#56693a', park: '#566b37', wood: '#45432c', scrub: '#5a5937', farmland: '#62623f', meadow: '#646d43',
  residential: '#536338', commercial: '#8e8b86', industrial: '#7d7b77', parking: '#47484a', cemetery: '#4b5f34',
  allotments: '#5e5638', pitch: '#4c6e33', playground: '#7c6450', school: '#5d6b42', railway: '#5f574e',
  construction: '#77684f', water: '#3a4433', garden: '#526636', golf: '#4f7238', pavement: '#9d988f',
  religious: '#526737', wetland: '#55603d', sand: '#c4b088', track: '#8d4a3a', hospital: '#76786a', retail: '#8f8c87',
};
const VEG = new Set(['grass', 'park', 'wood', 'scrub', 'farmland', 'meadow', 'residential', 'cemetery', 'allotments', 'pitch', 'school', 'garden', 'golf', 'religious', 'wetland']);

export class Landcover {
  constructor(world, size = 4096) {
    this.world = world;
    const W = size;
    this.W = W; this.H = Math.round(W * (world.maxZ - world.minZ) / (world.maxX - world.minX));
    this.sx = W / (world.maxX - world.minX); this.sz = this.H / (world.maxZ - world.minZ);
    this.canvas = document.createElement('canvas'); this.canvas.width = W; this.canvas.height = this.H;
    this.mask = document.createElement('canvas'); this.mask.width = W / 2; this.mask.height = Math.round(this.H / 2);
    const lc = world.enums.lc;
    this.areas = world.D.landcover.map((a) => ({ k: lc[a[0]], pts: decodePts(a[1]), holes: a[2].map(decodePts), name: world.s(a[3]) }));
  }
  P(x, z) { return [(x - this.world.minX) * this.sx, (z - this.world.minZ) * this.sz]; }
  path(ctx, pts, s = 1) { ctx.moveTo((pts[0][0] - this.world.minX) * this.sx * s, (pts[0][1] - this.world.minZ) * this.sz * s); for (let i = 1; i < pts.length; i++) ctx.lineTo((pts[i][0] - this.world.minX) * this.sx * s, (pts[i][1] - this.world.minZ) * this.sz * s); }

  // draw many polygons in spatially-bucketed batches (one huge path is very slow to rasterise)
  batched(ctx, polys, s, fn) {
    const buckets = new Map();
    for (const p of polys) { const k = Math.floor((p[0][0] - this.world.minX) / 300) + ',' + Math.floor((p[0][1] - this.world.minZ) / 300); let a = buckets.get(k); if (!a) buckets.set(k, a = []); a.push(p); }
    for (const [, list] of buckets) { ctx.beginPath(); for (const p of list) { this.path(ctx, p, s); ctx.closePath(); } fn(ctx); }
  }
  paint(roads, buildings) {
    const w = this.world, D = w.D, ctx = this.canvas.getContext('2d'), m = this.mask.getContext('2d');
    const R = rng(1234);
    const T = [performance.now()]; const mark = (k) => { T.push(performance.now()); (this.timing = this.timing || []).push(k + ':' + Math.round(T[T.length - 1] - T[T.length - 2])); };
    // base: Hertfordshire grassland / field
    ctx.fillStyle = '#5d673e'; ctx.fillRect(0, 0, this.W, this.H);
    m.fillStyle = '#ff0000'; m.fillRect(0, 0, this.mask.width, this.mask.height);
    // base mottling
    for (let i = 0; i < 4000; i++) {
      const x = R() * this.W, y = R() * this.H, r = 6 + R() * 40;
      ctx.fillStyle = `rgba(${R() < 0.5 ? '40,50,20' : '120,120,70'},${0.05 + R() * 0.06})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    }
    for (const A of this.areas) {
      const { k, pts, holes } = A;
      if (k === 'water') { ctx.fillStyle = LC_COL.water; } else ctx.fillStyle = LC_COL[k] || '#666';
      ctx.beginPath(); this.path(ctx, pts); ctx.closePath();
      for (const h of holes) { this.path(ctx, h); ctx.closePath(); }
      ctx.save();
      ctx.fill('evenodd');
      ctx.clip('evenodd');
      const [ox, oy] = this.P(pts[0][0], pts[0][1]);
      const ob = obb(pts);
      if (k === 'farmland' || k === 'allotments') {
        // ploughed furrows / plots
        const ang = Math.atan2(ob.uz, ob.ux);
        ctx.translate(...this.P(ob.cx, ob.cz)); ctx.rotate(ang);
        const L = ob.hl * this.sx * 1.2, Wd = ob.hw * this.sx * 1.2;
        if (k === 'farmland') {
          const plough = hash01(Math.round(ob.cx * 7 + ob.cz)) < 0.5;
          ctx.fillStyle = plough ? '#6e5b42' : '#5f7338'; ctx.fillRect(-L, -Wd, 2 * L, 2 * Wd);
          ctx.strokeStyle = plough ? 'rgba(50,35,20,0.35)' : 'rgba(40,60,20,0.25)'; ctx.lineWidth = 1;
          for (let y = -Wd; y < Wd; y += 3) { ctx.beginPath(); ctx.moveTo(-L, y); ctx.lineTo(L, y); ctx.stroke(); }
        } else {
          for (let x = -L; x < L; x += 6 * this.sx) for (let y = -Wd; y < Wd; y += 10 * this.sx) {
            const h = R(); ctx.fillStyle = h < 0.3 ? '#5d4a35' : h < 0.6 ? '#5f6e38' : h < 0.8 ? '#6c6440' : '#4e6332';
            ctx.fillRect(x + 0.6, y + 0.6, 6 * this.sx - 1.2, 10 * this.sx - 1.2);
          }
        }
      } else if (k === 'pitch' || k === 'golf' || k === 'park' || k === 'grass') {
        // mowing stripes
        const ang = Math.atan2(ob.uz, ob.ux);
        ctx.translate(...this.P(ob.cx, ob.cz)); ctx.rotate(ang);
        const L = ob.hl * this.sx * 1.3, Wd = ob.hw * this.sx * 1.3;
        const sw = (k === 'pitch' ? 5 : 8) * this.sx;
        ctx.fillStyle = k === 'pitch' ? 'rgba(255,255,220,0.07)' : 'rgba(255,255,200,0.035)';
        for (let x = -L; x < L; x += sw * 2) ctx.fillRect(x, -Wd, sw, 2 * Wd);
        if (k === 'pitch') this.pitchLines(ctx, ob);
      } else if (k === 'parking') {
        const ang = Math.atan2(ob.uz, ob.ux);
        ctx.translate(...this.P(ob.cx, ob.cz)); ctx.rotate(ang);
        const L = ob.hl * this.sx, Wd = ob.hw * this.sz;
        ctx.strokeStyle = 'rgba(235,235,225,0.55)'; ctx.lineWidth = Math.max(1, 0.12 * this.sx);
        const bay = 2.4 * this.sx, depth = 4.8 * this.sx;
        if (Wd > 6 * this.sz) {
          for (let x = -L; x < L; x += bay) {
            ctx.beginPath(); ctx.moveTo(x, -Wd); ctx.lineTo(x, -Wd + depth); ctx.moveTo(x, Wd); ctx.lineTo(x, Wd - depth); ctx.stroke();
          }
          if (Wd > 16 * this.sz) for (let y = -Wd + 16 * this.sz; y < Wd - 10 * this.sz; y += 16 * this.sz)
            for (let x = -L; x < L; x += bay) { ctx.beginPath(); ctx.moveTo(x, y - depth); ctx.lineTo(x, y + depth); ctx.stroke(); }
        }
      } else if (k === 'cemetery') {
        ctx.fillStyle = 'rgba(160,160,150,0.5)';
        for (let i = 0; i < ob.area / 6; i++) { const u = (R() * 2 - 1) * ob.hl, v = (R() * 2 - 1) * ob.hw; const [px, py] = this.P(ob.cx + u * ob.ux - v * ob.uz, ob.cz + u * ob.uz + v * ob.ux); ctx.fillRect(px, py, 1, 0.6); }
      } else if (k === 'wood' || k === 'scrub') {
        for (let i = 0; i < Math.min(1500, ob.area / 60); i++) {
          const u = (R() * 2 - 1) * ob.hl, v = (R() * 2 - 1) * ob.hw; const [px, py] = this.P(ob.cx + u * ob.ux - v * ob.uz, ob.cz + u * ob.uz + v * ob.ux);
          ctx.fillStyle = R() < 0.5 ? 'rgba(90,60,30,0.35)' : 'rgba(40,45,25,0.4)'; ctx.beginPath(); ctx.arc(px, py, 1 + R() * 3, 0, 6.283); ctx.fill();
        }
      } else if (k === 'residential') {
        for (let i = 0; i < Math.min(1800, ob.area / 160); i++) {
          const u = (R() * 2 - 1) * ob.hl, v = (R() * 2 - 1) * ob.hw; const [px, py] = this.P(ob.cx + u * ob.ux - v * ob.uz, ob.cz + u * ob.uz + v * ob.ux);
          const h = R();
          ctx.fillStyle = h < 0.25 ? 'rgba(110,105,95,0.35)' : h < 0.5 ? 'rgba(70,95,40,0.35)' : 'rgba(45,60,28,0.3)';
          ctx.fillRect(px, py, 4 + R() * 10, 4 + R() * 10);
        }
      }
      ctx.restore();
      // mask
      m.fillStyle = k === 'water' ? '#0000ff' : VEG.has(k) ? '#ff0000' : '#00ff00';
      m.beginPath(); this.path(m, pts, 0.5); m.closePath(); for (const h of holes) { this.path(m, h, 0.5); m.closePath(); } m.fill('evenodd');
    }
    mark('areas');
    // patios / hard standing round houses, contact shadow
    ctx.strokeStyle = 'rgba(120,115,105,0.55)'; ctx.lineWidth = 3 * this.sx; ctx.lineJoin = 'round';
    this.batched(ctx, buildings.filter((b) => b.kind === 'house').map((b) => b.pts), 1, (c) => c.stroke());
    mark('patios');
    // roads: pavements then carriageway
    const roadOrder = roads.slice().sort((a, b) => b.hw - a.hw);
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const r of roadOrder) {
      if (!r.car) continue;
      ctx.strokeStyle = '#8c8984'; ctx.lineWidth = (r.width + (r.pave ? 4 : 0.6)) * this.sx;
      ctx.beginPath(); this.path(ctx, r.pts); ctx.stroke();
    }
    for (const r of roadOrder) {
      if (!r.car) continue;
      ctx.strokeStyle = r.unpaved ? '#7b6b55' : '#3f4042'; ctx.lineWidth = r.width * this.sx;
      ctx.beginPath(); this.path(ctx, r.pts); ctx.stroke();
      m.strokeStyle = '#00ff00'; m.lineWidth = (r.width + 3) * this.sx * 0.5; m.lineCap = 'round';
      m.beginPath(); this.path(m, r.pts, 0.5); m.stroke();
    }
    for (const r of roadOrder) {
      if (r.car) continue;
      ctx.strokeStyle = r.unpaved ? '#8a7a5e' : r.hwName === 'pedestrian' ? '#a39d93' : '#7f7a72';
      ctx.lineWidth = Math.max(1.2, r.width * this.sx);
      ctx.beginPath(); this.path(ctx, r.pts); ctx.stroke();
    }
    mark('roads');
    // building footprints: soft contact shadow + base
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(20,20,18,0.25)'; ctx.lineWidth = 3; ctx.fillStyle = 'rgba(20,20,18,0.55)';
    this.batched(ctx, buildings.map((b) => b.pts), 1, (c) => { c.stroke(); c.fill(); });
    ctx.restore();
    m.fillStyle = '#00ff00';
    this.batched(m, buildings.map((b) => b.pts), 0.5, (c) => c.fill());

    mark('shadows');
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.flipY = false;
    this.tex.anisotropy = 8; this.tex.generateMipmaps = true; this.tex.minFilter = THREE.LinearMipmapLinearFilter;
    this.maskTex = new THREE.CanvasTexture(this.mask); this.maskTex.flipY = false;
  }

  pitchLines(ctx, ob) {
    const L = ob.hl, W = ob.hw, s = this.sx;
    ctx.strokeStyle = 'rgba(245,245,240,0.8)'; ctx.lineWidth = Math.max(1, 0.12 * s);
    if (L > 28 && W > 18) { // football
      const l = L - 2, w = W - 2;
      ctx.strokeRect(-l * s, -w * s, 2 * l * s, 2 * w * s);
      ctx.beginPath(); ctx.moveTo(0, -w * s); ctx.lineTo(0, w * s); ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, Math.min(9.15, w * 0.3) * s, 0, 6.283); ctx.stroke();
      const pb = Math.min(16.5, l * 0.3), pw = Math.min(20, w * 0.7);
      ctx.strokeRect(-l * s, -pw * s, pb * s, 2 * pw * s); ctx.strokeRect((l - pb) * s, -pw * s, pb * s, 2 * pw * s);
    } else if (L > 9 && W > 4) { // tennis-ish
      const l = Math.min(L - 1, 11.9), w = Math.min(W - 1, 5.5);
      ctx.strokeRect(-l * s, -w * s, 2 * l * s, 2 * w * s);
      ctx.beginPath(); ctx.moveTo(0, -w * s); ctx.lineTo(0, w * s); ctx.moveTo(-6.4 * s, 0); ctx.lineTo(6.4 * s, 0);
      ctx.moveTo(-6.4 * s, -w * s); ctx.lineTo(-6.4 * s, w * s); ctx.moveTo(6.4 * s, -w * s); ctx.lineTo(6.4 * s, w * s); ctx.stroke();
    }
  }
}

export function buildTerrain(world, lcTex, maskTex, step = 1) {
  const nx = Math.floor((world.nx - 1) / step) + 1, nz = Math.floor((world.nz - 1) / step) + 1;
  const pos = new Float32Array(nx * nz * 3), nor = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  const W = world.maxX - world.minX, H = world.maxZ - world.minZ;
  const n = [0, 0, 0];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = world.x0 + i * step * world.cell, z = world.z0 + j * step * world.cell;
    const k = j * nx + i;
    pos[k * 3] = x; pos[k * 3 + 1] = world.h[(j * step) * world.nx + i * step]; pos[k * 3 + 2] = z;
    world.normalAt(x, z, n); nor.set(n, k * 3);
    uv[k * 2] = (x - world.minX) / W; uv[k * 2 + 1] = (z - world.minZ) / H;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let p = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[p++] = a; idx[p++] = c; idx[p++] = b; idx[p++] = b; idx[p++] = c; idx[p++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ map: lcTex, roughness: 0.95, metalness: 0 });
  patch(mat, (sh) => {
    sh.uniforms.uMask = { value: maskTex };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; uniform sampler2D uMask; uniform float uWet; uniform float uFrost; uniform float uSnow; uniform float uTime; uniform float uRain;
      ${GLSL_NOISE}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      vec3 mk = texture2D(uMask, vMapUv).rgb;
      float n1 = fbm2(vWP.xz * 0.11);
      float n2 = vnoise(vWP.xz * 0.9);
      float n3 = vnoise(vWP.xz * 3.7);
      float veg = mk.r;
      vec3 c = diffuseColor.rgb;
      c *= 0.82 + 0.3 * n1 + 0.12 * (n2 - 0.5) + 0.06 * (n3 - 0.5);
      // grass hue drift: patches of yellow-brown in winter
      c = mix(c, c * vec3(1.18, 1.05, 0.7), veg * smoothstep(0.55, 0.8, fbm2(vWP.xz * 0.035 + 3.0)) * 0.5);
      // wet: darken, puddles on paved
      float puddle = smoothstep(0.62, 0.7, fbm2(vWP.xz * 0.25)) * mk.g;
      c *= 1.0 - uWet * (0.28 * (1.0 - veg) + 0.12 * veg);
      // frost / snow
      float fr = uFrost * veg * (0.65 + 0.35 * n2);
      c = mix(c, vec3(0.78, 0.82, 0.86), fr * 0.75);
      float sn = uSnow * (0.75 + 0.25 * n2) * (1.0 - mk.b);
      c = mix(c, vec3(0.92, 0.94, 0.97), clamp(sn, 0.0, 1.0));
      diffuseColor.rgb = c;
      float wetRough = mix(1.0, mix(0.5, 0.08, puddle), uWet * (1.0 - veg));
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor *= wetRough; roughnessFactor = mix(roughnessFactor, 0.6, sn * 0.5);`);
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.name = 'terrain';
  return mesh;
}

// Countryside beyond the mapped area: procedural Hertfordshire fields to the horizon
export function buildOuterland(world) {
  const S = 22000, N = 140;
  const g = new THREE.PlaneGeometry(S, S, N, N); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position;
  const cx = world.cx, cz = world.cz;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx, z = pos.getZ(i) + cz;
    const ex = clamp(x, world.minX + 10, world.maxX - 10), ez = clamp(z, world.minZ + 10, world.maxZ - 10);
    const d = Math.hypot(x - ex, z - ez);
    let h = world.heightAt(ex, ez);
    const amp = clamp(d / 1500, 0, 1);
    h = h * (1 - amp * 0.5) + 40 * amp * 0.5 + (fbm(x * 0.0006, z * 0.0006, 4, 7) - 0.5) * 60 * amp;
    if (d < 1) h -= 6;  // tuck under the detailed terrain
    else h -= 6 * Math.max(0, 1 - d / 60);
    pos.setXYZ(i, x, h, z);
  }
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x66703f, roughness: 1 });
  patch(mat, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vWP; uniform float uSnow; uniform float uFrost; ${GLSL_NOISE}
      vec3 voro(vec2 p){ vec2 i=floor(p), f=fract(p); float md=8., md2=8.; vec2 id=vec2(0);
        for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y); vec2 o=vec2(h21(i+g), h21(i+g+31.7))*0.85;
          vec2 r=g+o-f; float d=dot(r,r); if(d<md){ md2=md; md=d; id=i+g; } else if(d<md2) md2=d; }
        return vec3(sqrt(md2)-sqrt(md), id); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 v = voro(vWP.xz / 260.0);
      float t = h21(v.yz);
      vec3 fc = t < 0.35 ? vec3(0.40,0.31,0.22) : t < 0.7 ? vec3(0.33,0.42,0.2) : t < 0.85 ? vec3(0.45,0.45,0.28) : vec3(0.18,0.2,0.11);
      fc *= 0.85 + 0.3 * fbm2(vWP.xz * 0.02);
      float hedge = 1.0 - smoothstep(0.0, 0.02, v.x);
      fc = mix(fc, vec3(0.14,0.15,0.08), hedge * 0.85);
      float wood = smoothstep(0.62, 0.7, fbm2(vWP.xz * 0.0015 + 9.0));
      fc = mix(fc, vec3(0.16,0.15,0.1), wood);
      fc = mix(fc, vec3(0.75,0.8,0.85), uFrost * 0.6);
      fc = mix(fc, vec3(0.92,0.94,0.97), uSnow * (1.0 - wood * 0.5));
      diffuseColor.rgb = fc;`);
  });
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = false;
  m.name = 'outer';
  return m;
}
