// Instanced rendering of people, dogs, umbrellas, vehicles (moving + parked) and trains.
import * as THREE from 'three';
import { U, patch } from './env.js';
import { BODY } from './traffic.js';
import { mergeGeos } from './roads.js';

// ---------------------------------------------------------------- geometry builders
function boxG(w, h, d, x, y, z, part, limb = 0, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(new Array(n).fill(limb), 1));
  return g;
}
function cylG(r0, r1, h, x, y, z, part, limb = 0, seg = 6, axis = 'y') {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg);
  if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(new Array(n).fill(limb), 1));
  return g;
}
function merge(list) {
  const geo = mergeGeos(list.map((g) => g.index ? g : g));
  // carry custom attributes
  for (const name of ['part', 'limb']) {
    const arr = []; for (const g of list) arr.push(...g.attributes[name].array);
    geo.setAttribute(name, new THREE.Float32BufferAttribute(arr, 1));
  }
  return geo;
}

function personGeo() {
  // facing +x; height 1.75; parts: 0 coat, 1 legs, 2 skin, 3 hair, 4 shoes
  return merge([
    (() => { const g = cylG(0.2, 0.17, 0.66, 0, 1.17, 0, 0, 0, 7); g.scale(0.62, 1, 1.05); return g; })(), // torso (coat), tapering
    (() => { const g = cylG(0.23, 0.21, 0.24, 0, 0.88, 0, 0, 0, 7); g.scale(0.62, 1, 1.0); return g; })(),  // coat hem
    boxG(0.13, 0.82, 0.15, 0, 0.42, -0.1, 1, 1),       // left leg
    boxG(0.13, 0.82, 0.15, 0, 0.42, 0.1, 1, 2),        // right leg
    boxG(0.22, 0.07, 0.13, 0.04, 0.035, -0.1, 4, 1),   // shoes
    boxG(0.22, 0.07, 0.13, 0.04, 0.035, 0.1, 4, 2),
    boxG(0.11, 0.6, 0.11, 0, 1.17, -0.27, 0, 3),       // arms (sleeves)
    boxG(0.11, 0.6, 0.11, 0, 1.17, 0.27, 0, 4),
    boxG(0.09, 0.09, 0.09, 0, 0.84, -0.27, 2, 3),      // hands
    boxG(0.09, 0.09, 0.09, 0, 0.84, 0.27, 2, 4),
    boxG(0.08, 0.08, 0.1, 0, 1.52, 0, 2),              // neck
    (() => { const g = new THREE.IcosahedronGeometry(0.115, 1); g.scale(1, 1.12, 0.92); g.translate(0.01, 1.66, 0); const n = g.attributes.position.count; g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(2), 1)); g.setAttribute('limb', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1)); return g; })(), // head
    (() => { const g = new THREE.IcosahedronGeometry(0.12, 1); g.scale(1, 0.7, 0.98); g.translate(-0.015, 1.735, 0); const n = g.attributes.position.count; g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(3), 1)); g.setAttribute('limb', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1)); return g; })(), // hair
  ]);
}
function dogGeo() {
  return merge([
    boxG(0.55, 0.22, 0.2, 0, 0.42, 0, 0), boxG(0.2, 0.18, 0.16, 0.34, 0.55, 0, 0), boxG(0.1, 0.08, 0.1, 0.48, 0.52, 0, 2),
    boxG(0.07, 0.3, 0.07, 0.2, 0.15, -0.07, 0, 1), boxG(0.07, 0.3, 0.07, 0.2, 0.15, 0.07, 0, 2), boxG(0.07, 0.3, 0.07, -0.2, 0.15, -0.07, 0, 2), boxG(0.07, 0.3, 0.07, -0.2, 0.15, 0.07, 0, 1),
    boxG(0.25, 0.05, 0.05, -0.36, 0.55, 0, 0, 0, 0),
  ]);
}
function umbrellaGeo() {
  const c = new THREE.ConeGeometry(0.55, 0.28, 8, 1, true); c.translate(0, 2.08, 0);
  const n = c.attributes.position.count;
  c.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1)); c.setAttribute('limb', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1));
  return merge([c.index ? c : c, cylG(0.012, 0.012, 0.85, 0, 1.6, 0, 4)]);
}

function extrudeG(pts, depth, part) {
  const sh = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 1 });
  g.translate(0, 0, -depth / 2);
  g.deleteAttribute('uv');
  const n = g.attributes.position.count;
  g.setAttribute('part', new THREE.Float32BufferAttribute(new Array(n).fill(part), 1));
  g.setAttribute('limb', new THREE.Float32BufferAttribute(new Array(n).fill(0), 1));
  return g;
}
function carGeo(body) {
  // facing +x. parts: 0 paint, 1 glass, 2 black trim/tyres, 3 headlight, 4 taillight, 5 chrome/sign, 6 bus window band
  const L = { [BODY.hatch]: 4.1, [BODY.saloon]: 4.75, [BODY.suv]: 4.6, [BODY.van]: 5.3, [BODY.taxi]: 4.7, [BODY.lorry]: 11.5 }[body] || 4.2;
  const W = body === BODY.van || body === BODY.lorry ? 2.0 : body === BODY.suv ? 1.88 : 1.78;
  const g = [];
  const hb = body === BODY.suv ? 0.95 : body === BODY.van ? 1.3 : 0.78;
  const cl = body === BODY.van ? L * 0.62 : body === BODY.hatch ? L * 0.55 : body === BODY.suv ? L * 0.6 : L * 0.5;
  const cx = body === BODY.van ? -L * 0.1 : body === BODY.hatch ? -L * 0.08 : -L * 0.04;
  const ch = body === BODY.van ? 0.85 : body === BODY.suv ? 0.62 : 0.56;
  if (body === BODY.lorry) {
    g.push(boxG(2.3, 2.4, W, L / 2 - 1.15, 1.75, 0, 5));                 // cab
    g.push(boxG(0.1, 1.0, W * 0.9, L / 2 + 0.01, 2.2, 0, 1));
    g.push(boxG(L - 2.6, 2.9, W + 0.1, -1.2, 2.05, 0, 0));               // box trailer (paint)
    g.push(boxG(L, 0.4, W * 0.9, 0, 0.55, 0, 2));
  } else {
    // side profile of the lower body: bonnet slopes, rounded-ish nose and tail
    const h0 = 0.32, nose = body === BODY.van ? 0.25 : 0.42;
    g.push(extrudeG([[-L / 2, h0], [L / 2 - 0.12, h0], [L / 2, h0 + 0.18], [L / 2, hb - 0.12], [L / 2 - nose, hb], [-L / 2 + 0.25, hb + (body === BODY.saloon ? 0.05 : 0)], [-L / 2, hb - 0.2]], W, 0));
    // glasshouse with raked A and C pillars
    const xf = cx + cl / 2, xr = cx - cl / 2;
    const rakeF = body === BODY.van ? 0.35 : body === BODY.suv ? 0.55 : 0.75, rakeR = body === BODY.hatch || body === BODY.van || body === BODY.suv ? 0.12 : 0.6;
    g.push(extrudeG([[xr, hb], [xf, hb], [xf - rakeF, hb + ch], [xr + rakeR, hb + ch]], W * 0.86, 1));
    g.push(extrudeG([[xr + rakeR - 0.02, hb + ch], [xf - rakeF + 0.02, hb + ch], [xf - rakeF - 0.05, hb + ch + 0.06], [xr + rakeR + 0.05, hb + ch + 0.06]], W * 0.84, 0));
    g.push(boxG(0.08, ch * 0.92, W * 0.1, cx + 0.05, hb + ch / 2, W * 0.43, 0)); // B pillars
    g.push(boxG(0.08, ch * 0.92, W * 0.1, cx + 0.05, hb + ch / 2, -W * 0.43, 0));
    g.push(boxG(0.06, 0.12, W * 0.24, L / 2 + 0.01, hb - 0.15, W * 0.33, 3));   // headlights
    g.push(boxG(0.06, 0.12, W * 0.24, L / 2 + 0.01, hb - 0.15, -W * 0.33, 3));
    g.push(boxG(0.06, 0.12, W * 0.2, -L / 2 - 0.01, hb - 0.1, W * 0.36, 4));    // tail lights
    g.push(boxG(0.06, 0.12, W * 0.2, -L / 2 - 0.01, hb - 0.1, -W * 0.36, 4));
    g.push(boxG(0.08, 0.18, W * 0.96, L / 2 - 0.02, 0.42, 0, 2));               // bumpers
    g.push(boxG(0.08, 0.18, W * 0.96, -L / 2 + 0.02, 0.42, 0, 2));
    g.push(boxG(0.06, 0.12, 0.52, L / 2 + 0.02, 0.48, 0, 5));                   // number plate
    if (body === BODY.taxi) g.push(boxG(0.25, 0.12, 0.55, cx, hb + ch + 0.11, 0, 5));
  }
  const wb = L * 0.32;
  for (const x of [wb, -wb]) for (const z of [W / 2 - 0.12, -W / 2 + 0.12]) g.push(cylG(0.33, 0.33, 0.24, x, 0.33, z, 2, 0, 7, 'z'));
  return merge(g);
}
function busGeo(dd) {
  const L = dd ? 10.8 : 11.6, W = 2.52, H = dd ? 4.3 : 3.1;
  const g = [boxG(L, H - 0.35, W, 0, 0.35 + (H - 0.35) / 2, 0, 0)];
  // window bands (part 6)
  g.push(boxG(L * 0.96, 0.95, W + 0.02, -0.1, 1.85, 0, 6));
  if (dd) g.push(boxG(L * 0.96, 0.95, W + 0.02, -0.1, 3.4, 0, 6));
  g.push(boxG(0.04, dd ? 2.6 : 1.4, W * 0.9, L / 2 + 0.01, dd ? 2.6 : 1.9, 0, 1));
  g.push(boxG(0.05, 0.28, W * 0.7, L / 2 + 0.02, H - 0.25, 0, 5)); // destination blind
  g.push(boxG(0.06, 0.14, 0.35, L / 2 + 0.01, 0.7, 0.95, 3)); g.push(boxG(0.06, 0.14, 0.35, L / 2 + 0.01, 0.7, -0.95, 3));
  g.push(boxG(0.06, 0.2, 0.2, -L / 2 - 0.01, 0.9, 1.05, 4)); g.push(boxG(0.06, 0.2, 0.2, -L / 2 - 0.01, 0.9, -1.05, 4));
  for (const x of [L * 0.33, -L * 0.28]) for (const z of [W / 2 - 0.2, -W / 2 + 0.2]) g.push(cylG(0.5, 0.5, 0.3, x, 0.5, z, 2, 0, 10, 'z'));
  return merge(g);
}
function bikeGeo() {
  // bicycle + rider, facing +x
  return merge([
    cylG(0.34, 0.34, 0.05, 0.55, 0.34, 0, 2, 0, 12, 'z'), cylG(0.34, 0.34, 0.05, -0.55, 0.34, 0, 2, 0, 12, 'z'),
    boxG(1.0, 0.05, 0.05, 0, 0.62, 0, 5), boxG(0.05, 0.5, 0.05, -0.2, 0.6, 0, 5),
    boxG(0.4, 0.55, 0.34, -0.15, 1.22, 0, 0, 0), // torso leaning
    boxG(0.12, 0.6, 0.12, -0.1, 0.72, 0.1, 1, 1), boxG(0.12, 0.6, 0.12, -0.1, 0.72, -0.1, 1, 2),
    boxG(0.4, 0.09, 0.09, 0.18, 1.25, 0.18, 0), boxG(0.4, 0.09, 0.09, 0.18, 1.25, -0.18, 0),
    boxG(0.22, 0.24, 0.2, 0.1, 1.6, 0, 2), boxG(0.26, 0.12, 0.24, 0.08, 1.74, 0, 5), // helmet
  ]);
}
function trainGeo(cab) {
  const L = 20, W = 2.8, H = 3.75;
  const g = [boxG(L - (cab ? 2.5 : 0), H - 0.8, W, cab ? -1.25 : 0, 0.8 + (H - 0.8) / 2, 0, 0)];
  g.push(boxG(L - (cab ? 3 : 0.6), 0.85, W + 0.02, cab ? -1.5 : 0, 2.35, 0, 6)); // windows band
  g.push(boxG(L, 0.6, W * 0.85, 0, 0.5, 0, 2)); // underframe
  g.push(boxG(L - 1, 0.25, W * 0.8, 0, H + 0.05, 0, 5)); // roof equipment
  if (cab) {
    const nose = boxG(2.5, H - 1.3, W * 0.96, L / 2 - 1.25, 0.8 + (H - 1.3) / 2, 0, 0); g.push(nose);
    g.push(boxG(1.5, 0.9, W * 0.9, L / 2 - 1.7, H - 0.55, 0, 1, 0, 0)); // windscreen
    g.push(boxG(0.06, 0.2, 0.4, L / 2 + 0.01, 1.0, 0.9, 3)); g.push(boxG(0.06, 0.2, 0.4, L / 2 + 0.01, 1.0, -0.9, 3));
  }
  for (const x of [L * 0.36, -L * 0.36]) g.push(boxG(2.6, 0.7, W * 0.7, x, 0.4, 0, 2));
  return merge(g);
}

// ---------------------------------------------------------------- materials
function personMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  patch(m, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float part; attribute float limb; attribute vec4 aC1; attribute vec4 aC2; attribute vec4 aAnim;
      varying vec3 vPC; uniform float uTime;
      vec3 unpack(float f){ return vec3(floor(f / 65536.0), mod(floor(f / 256.0), 256.0), mod(f, 256.0)) / 255.0; }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = aAnim.x; float amp = aAnim.y;
      float sw = sin(ph * 3.14159) * amp;
      if (limb > 0.5 && limb < 2.5) { float s = limb < 1.5 ? sw : -sw; float py = 0.86; vec2 r = vec2(transformed.x, transformed.y - py);
        float c = cos(s * 0.55), sn = sin(s * 0.55); transformed.x = r.x * c - r.y * sn; transformed.y = py + r.x * sn + r.y * c; }
      if (limb > 2.5) { float s = limb < 3.5 ? -sw : sw; if (aAnim.w > 0.5 && limb > 3.5) s = 2.2; float py = 1.44; vec2 r = vec2(transformed.x, transformed.y - py);
        float c = cos(s * 0.5), sn = sin(s * 0.5); transformed.x = r.x * c - r.y * sn; transformed.y = py + r.x * sn + r.y * c; }
      transformed.y += abs(sin(ph * 3.14159)) * 0.03 * amp;
      vec3 coat = unpack(aC1.x), legs = unpack(aC1.y), skin = unpack(aC1.z), hair = unpack(aC1.w);
      vPC = part < 0.5 ? coat : part < 1.5 ? legs : part < 2.5 ? skin : part < 3.5 ? hair : vec3(0.06);`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vPC;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = vPC;');
  });
  return m;
}
function vehicleMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.3 });
  patch(m, (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute float part; attribute vec4 aV; varying float vPart; varying vec4 vV; varying vec3 vLP;
      vec3 unpack(float f){ return vec3(floor(f / 65536.0), mod(floor(f / 256.0), 256.0), mod(f, 256.0)) / 255.0; }
      varying vec3 vPaint;`)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part; vV = aV; vLP = position; vPaint = unpack(aV.x);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying float vPart; varying vec4 vV; varying vec3 vLP; varying vec3 vPaint; uniform float uNight; uniform float uWet; uniform float uTime;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 c = vPaint; float rough = 0.32, metal = 0.35; vec3 em = vec3(0.0);
      float lightsOn = vV.y; float brake = vV.z; float kind = vV.w;
      if (vPart > 0.5 && vPart < 1.5) { c = vec3(0.03, 0.035, 0.04); rough = 0.05; metal = 0.1; if (kind > 0.5) em = vec3(1.0, 0.9, 0.7) * 0.35 * uNight; }
      else if (vPart > 1.5 && vPart < 2.5) { c = vec3(0.025); rough = 0.8; metal = 0.0; }
      else if (vPart > 2.5 && vPart < 3.5) { c = vec3(0.9); rough = 0.1; em = vec3(1.0, 0.96, 0.88) * (0.15 + lightsOn * 5.0); }
      else if (vPart > 3.5 && vPart < 4.5) { c = vec3(0.5, 0.02, 0.02); em = vec3(1.0, 0.05, 0.02) * (lightsOn * 1.6 + brake * 3.0); }
      else if (vPart > 4.5 && vPart < 5.5) { c = vec3(0.85, 0.75, 0.2); rough = 0.4; if (kind > 1.5) em = vec3(1.0, 0.7, 0.1) * 1.5 * (0.3 + uNight); }
      else if (vPart > 5.5) { c = vec3(0.04, 0.045, 0.05); rough = 0.08; em = vec3(1.0, 0.92, 0.75) * 0.9 * uNight; }
      diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = rough * (1.0 - uWet * 0.3);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = metal;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += em;');
  });
  return m;
}
const packCol = (hex) => { const c = new THREE.Color(hex); const r = Math.round(Math.pow(c.r, 1) * 255), g = Math.round(c.g * 255), b = Math.round(c.b * 255); return r * 65536 + g * 256 + b; };
const colCache = new Map();
const pk = (hex) => { let v = colCache.get(hex); if (v === undefined) { v = packCol(hex); colCache.set(hex, v); } return v; };

class Pool {
  constructor(scene, geo, mat, cap, attrs, opts = {}) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.attrs = {};
    for (const [name, size] of attrs) { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); this.attrs[name] = a; }
    this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.castShadow = opts.shadow ?? true; this.mesh.receiveShadow = true;
    this.cap = cap; this.n = 0; this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.p = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1);
    scene.add(this.mesh);
    this.mesh.name = opts.name || 'agents';
  }
  begin() { this.n = 0; }
  add(x, y, z, yaw, pitch, sc) {
    if (this.n >= this.cap) return -1;
    this.e.set(0, yaw, pitch); this.q.setFromEuler(this.e); this.p.set(x, y, z); this.s.setScalar(sc);
    this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(this.n, this.m);
    return this.n++;
  }
  set(name, i, a, b, c, d) { this.attrs[name].setXYZW(i, a, b, c, d); }
  end() { this.mesh.count = this.n; this.mesh.instanceMatrix.needsUpdate = true; for (const k in this.attrs) this.attrs[k].needsUpdate = true; }
}

export class AgentRenderer {
  constructor(app) {
    this.app = app; const scene = app.scene;
    const pm = personMat(), vm = vehicleMat();
    this.people = new Pool(scene, personGeo(), pm, 7000, [['aC1', 4], ['aC2', 4], ['aAnim', 4]], { name: 'people' });
    this.dogs = new Pool(scene, dogGeo(), pm, 500, [['aC1', 4], ['aC2', 4], ['aAnim', 4]], { name: 'dogs' });
    this.umbrellas = new Pool(scene, umbrellaGeo(), pm, 3000, [['aC1', 4], ['aC2', 4], ['aAnim', 4]], { name: 'umbrellas' });
    this.cars = {};
    for (const b of [BODY.hatch, BODY.saloon, BODY.suv, BODY.van, BODY.taxi, BODY.lorry]) this.cars[b] = new Pool(scene, carGeo(b), vm, b === BODY.lorry ? 100 : 1500, [['aV', 4]], { name: 'cars' });
    this.buses = { [BODY.bus]: new Pool(scene, busGeo(false), vm, 80, [['aV', 4]], { name: 'buses' }), [BODY.dd]: new Pool(scene, busGeo(true), vm, 80, [['aV', 4]], { name: 'buses' }) };
    this.bikes = new Pool(scene, bikeGeo(), vm, 400, [['aV', 4]], { name: 'bikes' });
    this.parked = {};
    for (const b of [BODY.hatch, BODY.saloon, BODY.suv, BODY.van]) this.parked[b] = new Pool(scene, carGeo(b), vm, 3000, [['aV', 4]], { name: 'parked', shadow: true });
    // distant parked cars: two boxes (body + glasshouse)
    const lo = merge([boxG(4.3, 0.75, 1.8, 0, 0.62, 0, 0), boxG(2.2, 0.55, 1.55, -0.25, 1.25, 0, 1)]);
    this.parkedFar = new Pool(scene, lo, vm, 22000, [['aV', 4]], { name: 'parked', shadow: false });
    this.lastParkCam = new THREE.Vector3(1e9, 0, 0);
    this.trainMid = new Pool(scene, trainGeo(false), vm, 400, [['aV', 4]], { name: 'trains' });
    this.trainCab = new Pool(scene, trainGeo(true), vm, 120, [['aV', 4]], { name: 'trains' });
    this.lightsOn = 0;
    this.pick = [];
  }
  update(dt) {
    const app = this.app, sim = app.sim, tr = app.traffic;
    const night = U.uNight.value, rain = app.wx.cur.rain, fog = app.wx.cur.fog;
    const lights = Math.max(night > 0.25 ? 1 : 0, rain > 0.4 || fog > 0.5 ? 0.6 : 0);
    const cam = app.camera.position;
    // people
    const P = this.people, D = this.dogs, Um = this.umbrellas;
    P.begin(); D.begin(); Um.begin();
    const maxD2 = 1600 * 1600;
    for (const a of sim.peds) {
      if (!a.alive) continue;
      const dx = a.x - cam.x, dz = a.z - cam.z; if (dx * dx + dz * dz > maxD2) continue;
      const h = a.look.h * 1.0;
      const i = P.add(a.x, a.y, a.z, a.yaw, 0, h); if (i < 0) break;
      P.set('aC1', i, pk(a.look.coat), pk(a.look.legs), pk(a.look.skin), pk(a.look.hair));
      const walking = a.state === 'walk';
      P.set('aAnim', i, walking ? a.phase : Math.sin(app.realT * 0.5 + a.yaw) * 0.05, walking ? 0.55 : 0, 0, a.umbrella ? 1 : 0);
      a._ri = i;
      if (a.umbrella) { const j = Um.add(a.x, a.y, a.z, a.yaw, 0, h); if (j >= 0) { const uc = (a.look.coat.charCodeAt(2) % 5 === 0) ? '#7a1f2b' : (a.look.coat.charCodeAt(3) % 7 === 0) ? '#22446e' : '#141414'; Um.set('aC1', j, pk(uc), pk(uc), pk(uc), pk('#333')); Um.set('aAnim', j, 0, 0, 0, 0); } }
      if (a.dog) {
        const ox = Math.cos(a.yaw) * 0.6 - Math.sin(a.yaw) * 0.7, oz = -Math.sin(a.yaw) * 0.6 - Math.cos(a.yaw) * 0.7;
        const j = D.add(a.x + ox * 0.6, a.y, a.z + oz * 0.6, a.yaw, 0, 1); if (j >= 0) { D.set('aC1', j, pk('#6a4a2a'), pk('#6a4a2a'), pk('#2a1a10'), pk('#6a4a2a')); D.set('aAnim', j, a.phase * 2, walking ? 0.9 : 0, 0, 0); }
      }
    }
    P.end(); D.end(); Um.end();
    // vehicles
    for (const k in this.cars) this.cars[k].begin();
    for (const k in this.buses) this.buses[k].begin();
    this.bikes.begin();
    for (const v of tr.vehicles) {
      if (v.done) continue;
      tr.pose(v, false);
      const dx = v.x - cam.x, dz = v.z - cam.z; if (dx * dx + dz * dz > 2500 * 2500) continue;
      let pool = this.cars[v.body] || this.buses[v.body];
      if (v.body === BODY.bike) pool = this.bikes;
      if (!pool) pool = this.cars[BODY.hatch];
      const i = pool.add(v.x, v.y, v.z, v.yaw, v.pitch, 1);
      if (i < 0) continue;
      const kind = v.body === BODY.bus || v.body === BODY.dd ? 1 : v.body === BODY.taxi ? 2 : 0;
      pool.set('aV', i, pk(v.colour), lights, v.brake, kind);
    }
    for (const k in this.cars) this.cars[k].end();
    for (const k in this.buses) this.buses[k].end();
    this.bikes.end();
    // parked cars (rebuild when changed)
    if (tr.parkedDirty || cam.distanceToSquared(this.lastParkCam) > 45 * 45) {
      tr.parkedDirty = false; this.lastParkCam.copy(cam);
      for (const k in this.parked) this.parked[k].begin();
      this.parkedFar.begin();
      const camH = cam.y - app.world.heightAt(cam.x, cam.z);
      const near2 = Math.max(160, Math.min(380, camH * 1.6)) ** 2;
      for (const p of tr.parked) {
        const d2 = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2;
        let pool = d2 < near2 ? (this.parked[p.body] || this.parked[BODY.hatch]) : this.parkedFar;
        let i = pool.add(p.x, p.y + 0.02, p.z, p.yaw, 0, 1);
        if (i < 0 && pool !== this.parkedFar) { pool = this.parkedFar; i = pool.add(p.x, p.y + 0.02, p.z, p.yaw, 0, 1); }
        if (i < 0) continue;
        pool.set('aV', i, pk(p.colour), 0, 0, 0);
      }
      for (const k in this.parked) this.parked[k].end();
      this.parkedFar.end();
    }
    // trains
    const TM = this.trainMid, TC = this.trainCab; TM.begin(); TC.begin();
    for (const t of app.transit.trains) {
      if (t.hidden) continue;
      const col = t.kind === 'tl' ? '#dfe1e3' : t.kind === 'emr' ? '#4b2a6e' : t.kind === 'abbey' ? '#3f7d45' : '#5b4a3c';
      t.pos.forEach((p, k) => {
        if (!p) return;
        const cab = p.cab && t.kind !== 'freight';
        const pool = cab ? TC : TM;
        const yaw = p.yaw + (p.cab === 2 ? Math.PI : 0);
        const sx = t.carLen / 20;
        const i = pool.add(p.x, p.y, p.z, yaw, p.cab === 2 ? -p.pitch : p.pitch, 1);
        if (i < 0) return;
        if (sx !== 1) { pool.m.compose(pool.p, pool.q, new THREE.Vector3(sx, t.kind === 'freight' && k > 0 ? 0.75 : 1, 1)); pool.mesh.setMatrixAt(i, pool.m); }
        const c = t.kind === 'freight' && k === 0 ? '#9b1b25' : col;
        pool.set('aV', i, pk(c), lights > 0 ? 1 : 0.5, 0, t.kind === 'freight' ? 0 : 1);
      });
    }
    TM.end(); TC.end();
  }
}
