// Shared helpers: RNG, hashing, noise, heap, geometry.

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function hash32(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return (n ^ (n >>> 16)) >>> 0;
}
export const hash01 = (n) => hash32(n) / 4294967296;
export const hash2 = (a, b) => hash01(Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663));

export function rng(seed) {
  let s = seed >>> 0 || 1;
  const f = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.range = (a, b) => a + (b - a) * f();
  f.int = (a, b) => Math.floor(a + (b - a + 1) * f());
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.chance = (p) => f() < p;
  f.normal = () => { let u = 0, v = 0; while (!u) u = f(); while (!v) v = f(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); };
  f.weighted = (items, weights) => {
    let s = 0; for (const w of weights) s += w;
    let r = f() * s;
    for (let i = 0; i < items.length; i++) { r -= weights[i]; if (r <= 0) return items[i]; }
    return items[items.length - 1];
  };
  return f;
}

// 2D value noise + fbm (CPU side; used for placement & weather)
function vn(ix, iy, seed) { return hash01((Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0); }
export function noise2(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = vn(ix, iy, seed), b = vn(ix + 1, iy, seed), c = vn(ix, iy + 1, seed), d = vn(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
export function fbm(x, y, oct = 4, seed = 0) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise2(x * f, y * f, seed + i * 17); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}

export class MinHeap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.k.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  peekKey() { return this.k[0]; }
  pop() {
    const k = this.k, v = this.v; const top = v[0];
    const lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      while (true) {
        let c = 2 * i + 1; if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= lk) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export class Grid {
  constructor(cell = 50) { this.cell = cell; this.m = new Map(); }
  key(x, z) { return (Math.floor(x / this.cell) + 32768) * 65536 + (Math.floor(z / this.cell) + 32768); }
  add(x, z, item) { const k = this.key(x, z); let a = this.m.get(k); if (!a) { a = []; this.m.set(k, a); } a.push(item); }
  addBox(x0, z0, x1, z1, item) {
    const c = this.cell;
    for (let gx = Math.floor(x0 / c); gx <= Math.floor(x1 / c); gx++)
      for (let gz = Math.floor(z0 / c); gz <= Math.floor(z1 / c); gz++) {
        const k = (gx + 32768) * 65536 + (gz + 32768);
        let a = this.m.get(k); if (!a) { a = []; this.m.set(k, a); } a.push(item);
      }
  }
  query(x, z, r, out = []) {
    const c = this.cell;
    for (let gx = Math.floor((x - r) / c); gx <= Math.floor((x + r) / c); gx++)
      for (let gz = Math.floor((z - r) / c); gz <= Math.floor((z + r) / c); gz++) {
        const a = this.m.get((gx + 32768) * 65536 + (gz + 32768));
        if (a) for (let i = 0; i < a.length; i++) out.push(a[i]);
      }
    return out;
  }
  at(x, z) { return this.m.get(this.key(x, z)) || []; }
}

// ---------- polygon helpers (pts as [[x,z],...]) ----------
export function polyArea(p) { let s = 0; for (let i = 0, n = p.length; i < n; i++) { const a = p[i], b = p[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
export function pointInPoly(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi + 1e-12) + xi) c = !c;
  }
  return c;
}
export function polyCentroid(p) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, n = p.length; i < n; i++) {
    const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % n];
    const c = x1 * z2 - x2 * z1; a += c; cx += (x1 + x2) * c; cz += (z1 + z2) * c;
  }
  if (Math.abs(a) < 1e-9) { let sx = 0, sz = 0; for (const q of p) { sx += q[0]; sz += q[1]; } return [sx / p.length, sz / p.length]; }
  return [cx / (3 * a), cz / (3 * a)];
}
export function convexHull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = []; for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  const up = []; for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  up.pop(); lo.pop(); return lo.concat(up);
}
// minimum-area oriented bounding box: {cx,cz,ux,uz (unit long axis), hl (half length), hw (half width), area}
export function obb(pts) {
  const h = convexHull(pts);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const a = h[i], b = h[(i + 1) % h.length];
    let ux = b[0] - a[0], uz = b[1] - a[1]; const L = Math.hypot(ux, uz); if (L < 1e-6) continue; ux /= L; uz /= L;
    let mnu = 1e9, mxu = -1e9, mnv = 1e9, mxv = -1e9;
    for (const q of h) { const u = q[0] * ux + q[1] * uz, v = -q[0] * uz + q[1] * ux; if (u < mnu) mnu = u; if (u > mxu) mxu = u; if (v < mnv) mnv = v; if (v > mxv) mxv = v; }
    const ar = (mxu - mnu) * (mxv - mnv);
    if (!best || ar < best.area) best = { ux, uz, mnu, mxu, mnv, mxv, area: ar };
  }
  if (!best) return { cx: pts[0][0], cz: pts[0][1], ux: 1, uz: 0, hl: 0.5, hw: 0.5, area: 1 };
  let { ux, uz, mnu, mxu, mnv, mxv } = best;
  let hl = (mxu - mnu) / 2, hw = (mxv - mnv) / 2;
  const cu = (mxu + mnu) / 2, cv = (mxv + mnv) / 2;
  const cx = cu * ux - cv * uz, cz = cu * uz + cv * ux;
  if (hw > hl) { const t = hl; hl = hw; hw = t; const tx = ux; ux = -uz; uz = tx; }
  return { cx, cz, ux, uz, hl, hw, area: best.area };
}
export function polylineLength(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
// sample a polyline at distance d -> [x,z,dirx,dirz]
export function samplePolyline(p, cum, d) {
  const n = p.length;
  if (d <= 0) { const dx = p[1][0] - p[0][0], dz = p[1][1] - p[0][1], L = Math.hypot(dx, dz) || 1; return [p[0][0], p[0][1], dx / L, dz / L, 0]; }
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= d) lo = m; else hi = m; }
  const a = p[lo], b = p[hi]; const L = cum[hi] - cum[lo] || 1e-6; const t = Math.min(1, (d - cum[lo]) / L);
  const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dz, lo];
}
export function cumLengths(p) { const c = new Float64Array(p.length); for (let i = 1; i < p.length; i++) c[i] = c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return c; }
export function resample(p, step) {
  const out = [p[0]];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const k = Math.max(1, Math.ceil(L / step));
    for (let j = 1; j <= k; j++) out.push([a[0] + (b[0] - a[0]) * j / k, a[1] + (b[1] - a[1]) * j / k]);
  }
  return out;
}
export function distToSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az; const L2 = dx * dx + dz * dz;
  let t = L2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / L2 : 0; t = clamp(t, 0, 1);
  const x = ax + dx * t, z = az + dz * t; return [Math.hypot(px - x, pz - z), t, x, z];
}

export const decodePts = (flat) => { const o = new Array(flat.length / 2); for (let i = 0; i < flat.length; i += 2) o[i / 2] = [flat[i] / 10, flat[i + 1] / 10]; return o; };

export const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
export const yieldTask = () => new Promise((r) => setTimeout(r, 0));

// British-ish time formatting
export function fmtTime(mins, secs = false) {
  const m = ((mins % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60), mm = Math.floor(m % 60), ss = Math.floor((m * 60) % 60);
  return String(h).padStart(2, '0') + ':' + String(mm).padStart(2, '0') + (secs ? ':' + String(ss).padStart(2, '0') : '');
}

// growable typed array (avoids huge temporary JS number arrays while building geometry)
export class GArr {
  constructor(T = Float32Array, cap = 1024) { this.T = T; this.a = new T(cap); this.n = 0; }
  grow(k) { if (this.n + k <= this.a.length) return; let c = this.a.length * 2; while (c < this.n + k) c *= 2; const b = new this.T(c); b.set(this.a.subarray(0, this.n)); this.a = b; }
  push(...v) { this.grow(v.length); for (let i = 0; i < v.length; i++) this.a[this.n++] = v[i]; }
  p2(x, y) { this.grow(2); const a = this.a; a[this.n++] = x; a[this.n++] = y; }
  p3(x, y, z) { this.grow(3); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; }
  p4(x, y, z, w) { this.grow(4); const a = this.a; a[this.n++] = x; a[this.n++] = y; a[this.n++] = z; a[this.n++] = w; }
  get length() { return this.n; }
  out() { return this.a.slice(0, this.n); }
}
