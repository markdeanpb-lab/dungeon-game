// St Albans — a living town. Orchestrator.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { World, ukLocal, DOW, MONTH } from './world.js';
import { U, Environment, Precip } from './env.js';
import { Landcover, buildTerrain, buildOuterland } from './terrain.js';
import { Network } from './network.js';
import { RoadBuilder, RailBuilder, buildWater } from './roads.js';
import { Buildings } from './buildings.js';
import { CameraRig } from './camera.js';
import { Landmarks } from './landmarks.js';
import { Vegetation } from './vegetation.js';
import { Weather } from './weather.js';
import { Traffic } from './traffic.js';
import { Transit } from './transit.js';
import { Sim } from './sim.js';
import { AgentRenderer } from './agents.js';
import { Props } from './props.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { Wildlife } from './wildlife.js';
import { nextFrame, clamp } from './util.js';

const Q = new URLSearchParams(location.search);

window.__U = U;

// quality profiles: memory/GPU budgets
export const PROFILES = {
  low: { maxPx: 1.3e6, dpr: 1, msaa: 0, lcSize: 2048, terrainStep: 2, treeThin: 0.5, nearTrees: 700, pop: 0.45, treeCache: 700 },
  med: { maxPx: 2.4e6, dpr: 1.25, msaa: 2, lcSize: 4096, terrainStep: 1, treeThin: 0.15, nearTrees: 1300, pop: 0.8, treeCache: 1600 },
  high: { maxPx: 3.7e6, dpr: 1.75, msaa: 4, lcSize: 4096, terrainStep: 1, treeThin: 0, nearTrees: 1800, pop: 1, treeCache: 2600 },
};
// keep the drawing buffer within a pixel budget (MSAA HDR targets get big fast on Retina screens)
function budgetDpr(P) { return Math.max(0.5, Math.min(devicePixelRatio || 1, P.dpr, Math.sqrt(P.maxPx / Math.max(1, innerWidth * innerHeight)))); }
function pickQuality(renderer) {
  const h = (location.hash || '').replace('#', '');
  let q = Q.get('q') || (PROFILES[h] ? h : null);
  let stored = null, crashed = false;
  try { stored = localStorage.getItem('sa-quality'); crashed = !!localStorage.getItem('sa-loading'); } catch (e) { /* ignore */ }
  if (!q && stored && PROFILES[stored]) q = stored;
  const mobile = /iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  const small = matchMedia('(max-width: 760px)').matches;
  const mem = navigator.deviceMemory || 0;
  const maxTex = renderer.capabilities.maxTextureSize;
  if (!q) q = mobile || small || (mem && mem <= 4) || maxTex < 8192 ? 'low' : mem >= 8 ? 'high' : 'med';
  // the last attempt never finished loading (likely ran out of memory): step down
  if (crashed && !Q.get('q')) q = q === 'high' ? 'med' : 'low';
  try { localStorage.setItem('sa-loading', '1'); } catch (e) { /* ignore */ }
  return q;
}
export class App {
  constructor() {
    this.status = document.getElementById('load-status');
    this.bar = document.getElementById('load-bar');
    this.modules = [];
  }
  step(msg, frac) { const t = performance.now(); console.log('[step] ' + msg + ' +' + Math.round(t - (this._t || t)) + 'ms heap ' + Math.round((performance.memory?.usedJSHeapSize || 0) / 1e6) + 'MB'); this._t = t; if (this.status) this.status.textContent = msg; if (this.bar) this.bar.style.width = (frac * 100).toFixed(0) + '%'; return nextFrame(); }

  async init() {
    await this.step('Reading the map of St Albans…', 0.02);
    const world = this.world = new World(window.SA_DATA);
    const canvas = document.getElementById('view');
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', logarithmicDepthBuffer: false });
    this.quality = pickQuality(renderer);
    const P = this.profile = PROFILES[this.quality];
    console.log('[quality] ' + this.quality);
    renderer.setPixelRatio(budgetDpr(P));
    renderer.setSize(innerWidth, innerHeight);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.AgXToneMapping; renderer.toneMappingExposure = 1;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    const scene = this.scene = new THREE.Scene();
    const camera = this.camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.6, 14000);
    this.rig = new CameraRig(camera, canvas, world);

    // building light data texture
    const NB = world.D.buildings.length; const BW = 256, BH = Math.ceil(NB / BW);
    this.bdata = new Uint8Array(BW * BH * 4);
    this.btex = new THREE.DataTexture(this.bdata, BW, BH, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.btex.needsUpdate = true;
    U.uBData.value = this.btex; U.uBDataW.value = BW;

    this.env = new Environment(renderer, scene, world);
    this.env.setShadowQuality(this.quality);

    await this.step('Laying the network of streets…', 0.1);
    const net = this.net = new Network(world);
    this.rails = new RailBuilder(world);
    const roadB = this.roadB = new RoadBuilder(world, net, this.rails);
    const roads = net.edges.map((e) => ({ pts: e.pts, width: e.width, car: e.car, pave: e.pave, hw: e.rank, hwName: e.hw, unpaved: e.unpaved }));

    await this.step('Painting fields, gardens and parks…', 0.18);
    const lc = this.landcover = new Landcover(world, P.lcSize);
    const bl = this.buildings = new Buildings(world, lc);
    lc.paint(roads, bl.list.map((b) => ({ pts: b.pts, kind: b.cat })));

    await this.step('Raising the terrain of the Ver valley…', 0.3);
    this.terrain = buildTerrain(world, lc.tex, lc.maskTex, P.terrainStep);
    scene.add(this.terrain);
    scene.add(buildOuterland(world));

    await this.step('Tarmac, kerbs and York stone…', 0.38);
    roadB.bAt = (x, z) => bl.at(x, z);
    roadB.build();
    for (const m of roadB.meshes()) scene.add(m);
    for (const m of this.rails.build(scene)) scene.add(m);
    const water = this.water = buildWater(world);
    scene.add(water.mesh);

    await this.step(`Building ${bl.list.length.toLocaleString()} houses, shops and pubs…`, 0.5);
    this.buildingMeshes = bl.build((b) => b.cat === 'cathedral' || b.cat === 'clocktower');
    for (const m of this.buildingMeshes) scene.add(m);
    this.landmarks = new Landmarks(world, bl);
    this.landmarkMeshes = this.landmarks.build(bl.mat);
    for (const m of this.landmarkMeshes) scene.add(m);

    await this.step('Planting oaks, limes, yews and willows…', 0.62);
    this.veg = new Vegetation(world, lc, net, bl, water);
    this.veg.thin = P.treeThin; this.veg.nearCap = P.nearTrees;
    this.veg.frontage = roadB.frontage;
    const nTrees = this.veg.place();
    this.veg.build(scene);
    console.log('[trees] ' + nTrees);

    for (const mod of this.modules) { await this.step(mod.label, mod.frac); await mod.init(this); }

    this.precip = new Precip(scene);

    // time & weather
    const now = Date.now();
    this.simMs = Q.get('date') ? Date.parse(Q.get('date')) : now;
    if (Q.get('h')) { const L0 = ukLocal(this.simMs); this.simMs = L0.dayStartUtc + parseFloat(Q.get('h')) * 3600e3; }
    this.wx = new Weather(this.simMs);
    if (Q.get('wx')) this.wx.force(Q.get('wx'));
    this.weather = this.wx.state;

    await this.step('Timetabling Thameslink, the Abbey Line and the buses…', 0.72);
    this.traffic = new Traffic(this);
    this.transit = new Transit(this);
    await this.step('Waking up the people of St Albans…', 0.8);
    this.sim = new Sim(this);
    this.sim.popScale = P.pop;
    this.net.footCap = P.treeCache;
    const warm = 8 * 60e3;
    this.simMs -= warm;
    this.sim.init(this.simMs);
    this.agents = new AgentRenderer(this);
    this.props = new Props(this); this.props.build();
    this.wildlife = new Wildlife(this);
    await this.step('Getting the town moving…', 0.9);
    // warm start: run the last few minutes so streets are already busy
    for (let k = 0; k < warm / 1000; k++) { this.simStep(1, k % 30 === 0); if (k % 60 === 0) await nextFrame(); }

    // post-processing
    const ext = renderer.extensions;
    const hdr = ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float');
    this.bloomRes = this.quality === 'low' ? 0.5 : 1;
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: innerWidth * innerHeight * budgetDpr(P) ** 2 > 2.6e6 ? Math.min(P.msaa, 2) : P.msaa });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.4, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uVig: { value: 0.35 }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float uVig; uniform vec3 uTint; varying vec2 vUv;
        void main(){ vec4 c = texture2D(tDiffuse, vUv); vec2 d = vUv - 0.5; float v = 1.0 - dot(d, d) * uVig * 1.6;
          c.rgb *= v * uTint; gl_FragColor = c; }`,
    });
    this.composer.addPass(this.grade);
    this.composer.addPass(new OutputPass());

    addEventListener('resize', () => this.resize());
    this.clock = new THREE.Clock();
    this.realT = 0;
    this.speed = parseFloat(Q.get('speed') || '1');
    this.paused = false;
    // opening shot: across Verulamium Lake to the Abbey on its hill, slowly drifting in
    const cath = this.landmarks.info.cathedral || { x: -100, z: 30 };
    const c0 = { x: cath.x - 120, z: cath.z + 60 };
    this.rig.target.set(c0.x, world.heightAt(c0.x, c0.z), c0.z);
    this.rig.goal.target.copy(this.rig.target);
    this.rig.dist = this.rig.goal.dist = 980; this.rig.yaw = this.rig.goal.yaw = -0.95; this.rig.pitch = this.rig.goal.pitch = 0.2;
    let introT = 0;
    this.rig.tourFn = (dt, g) => { introT += dt; g.yaw += dt * 0.018; g.dist = Math.max(430, g.dist - dt * 22); g.pitch = Math.min(0.34, g.pitch + dt * 0.004); };
    if (!Q.get('cam')) this.rig.mode = 'tour';
    if (Q.get('cam')) {
      const [x, z, d, yaw, pitch] = Q.get('cam').split(',').map(Number);
      this.rig.flyTo(x, z, d, yaw, pitch); this.rig.target.copy(this.rig.goal.target); this.rig.dist = d; this.rig.yaw = yaw; this.rig.pitch = pitch;
    }
    this.audio = new Audio(this);
    this.ui = new UI(this);
    await this.step('Opening the town…', 1);
    document.getElementById('loader')?.classList.add('done');
    // static geometry: drop the CPU-side copies once they are on the GPU
    const STATIC = new Set(['buildings', 'landmarks', 'terrain', 'outer', 'road', 'pave', 'path', 'kerb', 'parapet', 'hedges', 'walls', 'gardenwalls', 'water']);
    const free = function () { this.array = null; };
    scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || !STATIC.has(o.name)) return;
      const g = o.geometry; for (const k in g.attributes) g.attributes[k].onUpload(free); if (g.index) g.index.onUpload(free);
    });
    for (const b of bl.list) { if (b.style) b.style.r = null; b.party = null; }
    try { localStorage.removeItem('sa-loading'); } catch (e) { /* ignore */ }
    // release the raw map data and big 2D canvases now that everything is on the GPU
    world.D = { meta: world.D.meta, enums: world.D.enums, strings: world.D.strings };
    window.SA_DATA = null;
    requestAnimationFrame(() => requestAnimationFrame(() => { for (const c of [lc.canvas, lc.mask]) { c.width = 1; c.height = 1; } }));
    { const L = ukLocal(this.simMs); setTimeout(() => this.ui.toast('St Albans', `${DOW[L.dow]} ${L.d} ${MONTH[L.mo]} · ${String(L.h).padStart(2, '0')}:${String(L.mi).padStart(2, '0')}`), 900); }
    this.loop();
  }

  jumpToMs(ms) {
    const warm = 3 * 60e3;
    this.simMs = ms - warm;
    this.sim.reset(this.simMs);
    this.transit.day = -1; this.transit.trains = [];
    for (let k = 0; k < warm / 1000; k++) this.simStep(1);
  }
  setQuality(q) {
    this.quality = q;
    this.profile = PROFILES[q]; this.renderer.setPixelRatio(budgetDpr(this.profile));
    this.env.setShadowQuality(q);
    try { localStorage.setItem('sa-quality', q); } catch (e) { /* ignore */ }
    this.resize();
  }
  resize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(budgetDpr(this.profile)); this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.renderer.setSize(innerWidth, innerHeight); this.composer.setSize(innerWidth, innerHeight);
  }

  loop() {
    const frame = () => {
      requestAnimationFrame(frame);
      const dt = Math.min(0.1, this.clock.getDelta());
      this.realT += dt;
      const dtSim = this.paused ? 0 : dt * this.speed;
      this.tick(dt, dtSim);
    };
    frame();
  }

  // advance the simulation by dtSim seconds (sub-stepped)
  simStep(dtSim, slow = true) {
    if (dtSim <= 0) return;
    // sub-step at <=0.5 s while the frame budget allows; beyond that take bigger steps
    const t0 = performance.now();
    let left = dtSim, steps = 0;
    while (left > 1e-6) {
      const spent = performance.now() - t0;
      const over = slow === false ? false : spent > 14 && steps >= 2;
      let h = Math.min(left, over ? Math.min(left, 3) : 0.5);
      if (steps > 40) h = left;
      this.simMs += h * 1000;
      const L = this.local = ukLocal(this.simMs);
      this.traffic.step(h);
      this.sim.update(h, this.simMs, L);
      left -= h; steps++;
    }
    const L = this.local;
    this.transit.update(this.simMs, L);
    this.wx.update(dtSim / 60, this.simMs / 60e3, L, this.env.sunAlt ?? 10);
    if (!this._lotT || this.simMs - this._lotT > 60e3) { this._lotT = this.simMs; this.traffic.updateLots(L); }
  }

  season(L) {
    const d = L.doy;
    const leafOut = Math.min(1, Math.max(0, (d - 100) / 35));
    const fall = Math.min(1, Math.max(0, (d - 288) / 44));
    U.uLeaf.value = Math.max(0.02, leafOut - Math.pow(fall, 0.8) * 0.98);
    U.uAutumn.value = Math.min(1, Math.max(0, (d - 265) / 45)) * (d < 340 ? 1 : 1);
    U.uXmas.value = (L.mo === 10 && L.d >= 13) || L.mo === 11 || (L.mo === 0 && L.d <= 6) ? 1 : 0;
  }

  tick(dt, dtSim) {
    U.uTime.value = this.realT;
    this.simStep(dtSim);
    const L = this.local = ukLocal(this.simMs);
    U.uSimMin.value = L.minOfDay;
    this.season(L);
    const ws = this.wx.state;
    this.weather = ws;
    U.uWet.value = this.wx.wet; U.uRain.value = ws.rain; U.uFrost.value = this.wx.frost; U.uSnow.value = this.wx.snowCover;
    U.uWind.value.set(Math.cos(ws.windDir) * ws.wind, Math.sin(ws.windDir) * ws.wind);
    this.agents.update(dt);
    this.props.update(dt, this);
    this.wildlife.update(dt, dtSim);
    this.ui?.update(dt);
    this.audio?.update(dt);
    for (const m of this.modules) if (m.update) m.update(dt, this);
    this.rig.update(dt);
    this.veg.update(this.camera);
    this.landmarks.update(L.minOfDay);
    this.env.update(this.simMs, this.weather, this.rig.target, this.rig.dist, this.realT);
    this.renderer.toneMappingExposure = this.env.exposure;
    this.bloom.strength = 0.15 + this.env.state.night * 0.35;
    this.bloom.threshold = 0.95 - this.env.state.night * 0.1;
    this.precip.update(this.camera, this.realT, this.weather, this.env.state.night);
    this.composer.render();
  }
}
