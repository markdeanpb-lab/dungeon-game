// Kerb Your Enthusiasm: musical parking spaces in St Albans.
import * as THREE from 'three';
import { World } from './world.js';
import { Garage, Residents, Car, AIDriver, K, wrap } from './cars.js';
import { Audio } from './audio.js';
import * as TX from './textures.js';
import { FX } from './fx.js';
import { progress } from './progress.js';
import { MetaUI } from './metaui.js';
import { Toys, ITEMS, ITEM_KEYS } from './items.js';
import { Juice, rivalLine, setRivalAliases } from './juice.js';
import { Events } from './events.js';

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const pev = (type, data) => { try { progress.event(type, data); } catch (e) { console.warn('progress.event failed', type, e); } }; // hooks for progress.js
const store = {
  get(k, d) { try { const v = localStorage.getItem('kye_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kye_' + k, JSON.stringify(v)); } catch { } },
};

// The garage (Agent P). `price` 0 = free. `stats` drive the physics (speed, accel, turn, mass).
// `alt` = stand-in model if this build's Garage didn't load `role`. `perk` is shown in the picker.
const PLAYER_CARS = [
  { id: 'tank', name: 'The School-Run Tank', desc: 'Massive. Slow to turn. Wins arguments.', role: 'suv_luxury', colour: 'royal_blue', price: 0, stats: { speed: 14.5, accel: 7.5, turn: .55, mass: 1.7 } },
  { id: 'hatch', name: 'The Hot Hatch', desc: 'Nippy, cheeky, slightly dented.', role: 'hatch', colour: 'orange', price: 0, stats: { speed: 16, accel: 9.5, turn: .62, mass: 1.0 } },
  { id: 'cab', name: 'The Black Cab', desc: 'Turns on a sixpence. Knows a shortcut.', role: 'taxi', colour: 'black', price: 300, stats: { speed: 15, accel: 8.5, turn: .75, mass: 1.2 } },
  { id: 'van', name: 'White Van Man', desc: 'Heavy. Pushy. Parks wherever he likes.', role: 'delivery_van', colour: 'white', price: 600, stats: { speed: 13.5, accel: 7, turn: .5, mass: 2.2 } },
  { id: 'crisis', name: 'The Mid-Life Crisis', desc: 'Very fast. Very red. Very loud.', role: 'sports', colour: 'red', price: 1000, stats: { speed: 18.5, accel: 11, turn: .52, mass: .9 } },
  { id: 'panda', name: 'The Panda Car', desc: 'Blues and twos. Everyone suddenly drives very politely.', perk: 'Siren: rivals give way', role: 'police', alt: 'sedan', colour: 'white', price: 1500, stats: { speed: 16.5, accel: 9.5, turn: .66, mass: 1.3 } },
  { id: 'binlorry', name: 'The Bin Lorry', desc: 'Enormous. Unstoppable. Only comes on Tuesdays.', perk: 'Heaviest motor in AL3', role: 'bin_lorry', alt: 'delivery_van', colour: 'green', price: 2500, stats: { speed: 13, accel: 6.5, turn: .47, mass: 3.2 } },
  { id: 'ambo', name: 'The Ambo', desc: 'Quick, tall, and nobody argues with it.', role: 'ambulance', alt: 'van', colour: 'white', price: 4000, stats: { speed: 17.5, accel: 10.5, turn: .62, mass: 1.6 } },
  { id: 'fire', name: 'The Trumpton Special', desc: 'Pugh, Pugh, Barney McGrew, Cuthbert, Dibble… and you.', perk: 'Top of the garage', role: 'fire_engine', alt: 'delivery_van', colour: 'red', price: 6000, stats: { speed: 17, accel: 9.5, turn: .54, mass: 2.8 } },
];
const RIVALS = [
  { name: 'Rupert', role: 'suv_luxury', colour: 'black', stats: { speed: 14, accel: 7.5, turn: .55, mass: 1.7 }, p: { cruise: 9, race: 14, react: [.3, .7], rude: true } },
  { name: 'Tamsin', role: 'suv_luxury', colour: 'white', stats: { speed: 14.5, accel: 8, turn: .55, mass: 1.6 }, p: { cruise: 9.5, race: 14, react: [.4, .9] } },
  { name: 'Gaz', role: 'pickup', colour: 'white', stats: { speed: 14, accel: 7.5, turn: .52, mass: 1.8 }, p: { cruise: 10, race: 15, react: [.3, .8], rude: true } },
  { name: 'Nana Pat', role: 'sedan', colour: 'lavender', stats: { speed: 12, accel: 6.5, turn: .65, mass: 1.0 }, p: { cruise: 7.5, race: 11.5, react: [.8, 1.6] } },
  { name: 'Dev', role: 'sports', colour: 'yellow', stats: { speed: 17, accel: 10, turn: .52, mass: .9 }, p: { cruise: 11, race: 16, react: [.25, .6], rude: true } },
  { name: 'Kev the Cab', role: 'taxi', colour: 'bright_yellow', stats: { speed: 15, accel: 8.5, turn: .72, mass: 1.2 }, p: { cruise: 10, race: 14.5, react: [.3, .7] } },
  { name: 'The Vicar', role: 'van', colour: 'crimson', stats: { speed: 13, accel: 7, turn: .58, mass: 1.4 }, p: { cruise: 8.5, race: 13, react: [.5, 1.1] } },
  { name: 'Barbara', role: 'hatch', colour: 'pink', stats: { speed: 15, accel: 9, turn: .62, mass: 1.0 }, p: { cruise: 9.5, race: 14.5, react: [.35, .8] } },
];
// v4 tuning (pacing pass): spaces appear near the pack when the music stops, short scramble, no timeout bail-out
const N_CARS = 6;                                                              // you + 5 rivals = 5 rounds, ~3 minutes
const SCRAMBLE_T = 12, LAST_SPACE_T = 8, PARKED_CLAMP_T = 8, WATCH_T = 12;     // scramble timers (sim seconds; round 1, the tutorial, gets +2)
const SPACE_NEAR = [14, 45], SPACE_IDEAL = 24;                                 // each space this far (by road) from "its" car
const GRACE_R = 6;                                                             // at timeout only cars this close to a free space squeeze in
const FF_DELAY = .5, FF_SCALE = 3, FF_MAX = 6, FF_REAL = 1.4, SLOWMO_T = .35, SLOWMO_SCALE = .3; // fast-forward: the rest of a scramble takes <= FF_REAL s
const CINE_HOLD = 1.1, RESOLVE_HOLD = 1200, OUT_HOLD = 2000;                   // camera stays on your park (real s); between-round holds (ms)
const SNAP_R = 7, SNAP_V = 12, AI_SNAP_R = 5, AI_SNAP_V = 8, SNAP_T = .35;     // snap-park assist: the human gets the help
const WARDEN_FINE = 50, SURVIVE_PTS = 100, SURVIVE_STEP = 50, WIN_PTS = 1000;   // score is mostly parking + survival
const COIN_PTS = 1, HIT_PTS = { clamp: 50, alarm: 40, cones: 40, resAlarm: 20 }, DRIFT_PTS = [10, 25];
const C_BRAKE = { throttle: 0, steer: 0, brake: 1 }, C_SPIN = { throttle: 0, steer: 0, brake: .25 };
// UI: DJ subtitles. Only these lines get one (short, <= 8 words); everything else (chatter, events, items) is audio only.
const SUBS = { intro: 'Music on: drive. Music off: PARK!', final_round: 'Two cars. One space.', hazard_bin: 'Bin in a space! Knock it out', hazard_van: 'Van blocking a street!', win: 'King of the Kerb!' };
// UI: small seeded PRNG (mulberry32) for the Daily Street roster and event picks
function seededRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const CSS_COL = { black: '#222', white: '#f4f4f4', royal_blue: '#2f5bd8', orange: '#ff8a2a', red: '#e8402f', lavender: '#b9a6ff', yellow: '#ffd23f', bright_yellow: '#ffe14d', crimson: '#b0213a', pink: '#ff7fbf', silver: '#c0c4cc', green: '#3fae4a' };

class Game {
  async boot() {
    // renderer
    const canvas = $('gl');
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const phone = Math.min(screen.width, screen.height) < 700 || matchMedia('(pointer:coarse)').matches;
    this.dpr = Math.min(window.devicePixelRatio || 1, phone ? 1.5 : 2); this.renderer.setPixelRatio(this.dpr);
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = phone ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    const S = this.scene = new THREE.Scene();
    S.background = new THREE.Color('#9fd0f2'); S.fog = new THREE.Fog('#b9dcf2', 140, 360);
    this.camera = new THREE.PerspectiveCamera(42, 1, 1, 900);
    const hemi = new THREE.HemisphereLight('#d8ecff', '#7c8f5a', 1.7); S.add(hemi);
    const sun = this.sun = new THREE.DirectionalLight('#fff0d8', 2.6);
    sun.castShadow = true; const mobile = Math.min(screen.width, screen.height) < 700;
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 260 });
    sun.shadow.bias = -.0005; sun.shadow.normalBias = .04;
    S.add(sun, sun.target);
    this.vanLight = new THREE.PointLight('#ffae00', 0, 14); S.add(this.vanLight); // created once: adding lights later recompiles shaders
    this.resize(); addEventListener('resize', () => this.resize());

    // data
    const prog = (p, t) => { $('loadBar').style.width = Math.round(p * 100) + '%'; if (t) $('loadTxt').textContent = t; };
    prog(.03, 'Downloading St Albans…');
    const map = await (await fetch('assets/map.json')).json();
    this.world = new World(S, map); this.world.build(this.renderer);
    prog(.15, 'Polishing the Chelsea tractors…');
    this.garage = new Garage(); await this.garage.load('assets/models/', p => prog(.15 + p * .35));
    this.residents = new Residents(S, this.garage, this.world);
    this.fx = new FX(S, this.garage, this.camera);
    prog(.5, 'Tuning in to Kerbside FM…');
    this.audio = new Audio('assets/audio/'); await this.audio.loadManifests();
    await this.audio.prefetch(p => prog(.5 + p * .45));
    this.audio.onSub = (t, d, who) => this.subtitle(t, who);
    this.buildBays();
    this.toys = new Toys(S, this.garage, this.world, this.residents);
    this.juice = new Juice(this.camera);
    this.events = new Events(this); // v3 random events (props, cards, AI flags); pooled, built once here
    this.flying = []; this.ff = 1; this.ffWait = 0; this.slowT = 0; this.score = 0; this.scoreShown = 0; this.coinsThisGame = 0; this.metrics = { parkToResolve: [], rounds: 0 };
    this.buildMinimap();
    this.setupInput();
    this.setupUI();
    this.setupHud(); // UI: in-play HUD (phase pill, arrows, coaching, subtitles)
    this.warmShaders();
    prog(1, 'Ready. Mind the bollards.');
    $('bTune').classList.remove('hidden');
    this.state = 'attract'; this.attract();
    this.clock = new THREE.Clock(); this.loop();
  }
  warmShaders() { // compile every material we'll ever show now, not mid-game
    try {
      this.toys.warm(true); this.events.warm(true); this.bayObjs.forEach(b => { b.g.visible = true; b.glow.visible = b.beam.visible = b.p.visible = true; });
      this.renderer.compile(this.scene, this.camera);
    } catch (e) { console.warn('warm-up compile failed', e); }
    this.toys.warm(false); this.events.warm(false); this.bayObjs.forEach(b => b.g.visible = false);
  }
  resize() {
    const w = innerWidth, h = innerHeight; this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.aspect = w / h;
  }

  // ------------------------------------------------------------------ bays
  buildBays() {
    this.bayObjs = [];
    const pTex = TX.pSign();
    this.bayGlowMat = new THREE.MeshBasicMaterial({ color: '#36ff8f', transparent: true, opacity: .45, depthWrite: false, blending: THREE.AdditiveBlending });
    this.bayLineMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: .9 });
    const beamG = new THREE.CylinderGeometry(1.2, 1.2, 30, 16, 1, true); beamG.translate(0, 15, 0);
    const bc = document.createElement('canvas'); bc.width = 4; bc.height = 64; const bx = bc.getContext('2d'), gr = bx.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0, 'rgba(80,255,160,0)'); gr.addColorStop(1, 'rgba(80,255,160,.55)'); bx.fillStyle = gr; bx.fillRect(0, 0, 4, 64);
    this.beamMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(bc), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.pMat = new THREE.SpriteMaterial({ map: pTex, depthTest: false });
    for (let i = 0; i < 8; i++) {
      const g = new THREE.Group();
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 2.4), this.bayGlowMat); glow.rotation.x = -Math.PI / 2; glow.position.y = .06; g.add(glow);
      const beam = new THREE.Mesh(beamG, this.beamMat); g.add(beam);
      const p = new THREE.Sprite(this.pMat); p.scale.set(2.6, 2.6, 1); p.position.y = 5; p.renderOrder = 5; g.add(p);
      const cones = [-2.2, 0, 2.2].map(x => { const c = this.garage.prop('cone'); c.position.set(x, 0, 0); g.add(c); return c; });
      g.visible = false; this.scene.add(g);
      this.bayObjs.push({ g, glow, beam, p, cones });
    }
  }
  showBays() {
    this.bayObjs.forEach((b, i) => {
      const bay = this.bays[i];
      b.g.visible = !!bay;
      if (!bay) return;
      b.g.position.set(bay.x, 0, -bay.y); b.g.rotation.y = bay.h;
      const open = this.state === 'scramble';
      b.glow.visible = b.beam.visible = b.p.visible = open && !bay.taken;
      b.cones.forEach(c => c.visible = !open);
      this.events.decorateBay(b, bay); // campervan: gold reserved space
    });
  }

  // ------------------------------------------------------------------ minimap
  buildMinimap() {
    const cv = $('minimap'), W = cv.width, xs = this.world.nodes.map(n => n.x), ys = this.world.nodes.map(n => n.y);
    const x0 = Math.min(...xs) - 15, x1 = Math.max(...xs) + 15, y0 = Math.min(...ys) - 15, y1 = Math.max(...ys) + 15;
    const sc = (W - 16) / Math.max(x1 - x0, y1 - y0), ox = (W - (x1 - x0) * sc) / 2, oy = (W - (y1 - y0) * sc) / 2;
    this.mm = { cv, ctx: cv.getContext('2d'), tp: (x, y) => [ox + (x - x0) * sc, W - oy - (y - y0) * sc] };
    const base = document.createElement('canvas'); base.width = base.height = W; const g = base.getContext('2d');
    g.lineCap = g.lineJoin = 'round';
    for (const [lw, col] of [[11, '#0b1030'], [7, '#e9edf7']]) {
      g.strokeStyle = col; g.lineWidth = lw;
      for (const e of this.world.edges) { g.beginPath(); e.pts.forEach(([x, y], k) => { const [a, b] = this.mm.tp(x, y); k ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke(); }
    }
    g.fillStyle = '#ff4d4d';
    for (const d of this.world.deadEnds) { const [a, b] = this.mm.tp(d.x, d.y); g.fillRect(a - 4, b - 4, 8, 8); }
    this.mm.base = base;
  }
  drawMinimap(t) {
    if (!this.mm.cv.offsetParent) return; // UI: the minimap is retired from the HUD (arrows + beams do its job); skip the redraw while hidden
    const { ctx, cv, tp, base } = this.mm; ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(base, 0, 0);
    for (const b of this.bays || []) {
      if (b.taken) continue; const [x, y] = tp(b.x, b.y);
      ctx.fillStyle = this.state === 'scramble' ? '#2fd27a' : '#ff9d2a';
      const r = this.state === 'scramble' ? 6 + Math.sin(t * 8) * 1.5 : 4; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
    if (this.van) { const [x, y] = tp(this.van.x, this.van.y); ctx.fillStyle = '#ff4d4d'; ctx.font = '900 14px Nunito'; ctx.fillText('!', x - 3, y + 5); }
    this.events.drawMinimap(ctx, tp, t, false);
    for (const c of this.cars) {
      if (c.state === 'out') continue; const [x, y] = tp(c.x, c.y);
      ctx.save(); ctx.translate(x, y); ctx.rotate(-c.h);
      ctx.fillStyle = CSS_COL[c.colour] || '#ccc'; ctx.strokeStyle = c.isPlayer ? '#ffd23f' : '#0b1030'; ctx.lineWidth = c.isPlayer ? 3 : 1.5;
      ctx.beginPath(); if (c.isPlayer) { ctx.moveTo(9, 0); ctx.lineTo(-6, 6); ctx.lineTo(-6, -6); } else ctx.rect(-5, -3.5, 10, 7);
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
    this.events.drawMinimap(ctx, tp, t, true); // fog static goes over everything
  }

  // ------------------------------------------------------------------ input
  setupInput() {
    this.keys = {}; this.stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 }; this.revBtn = false;
    addEventListener('keydown', e => {
      this.keys[e.code] = true; if (this.introSkip && !e.repeat) this.skipIntro();
      if ((e.code === 'Space' || e.code === 'KeyE') && !e.repeat) this.itemOrHonk();
      if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause();
    });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    const stickEl = $('stick'), knob = $('knob');
    addEventListener('pointerdown', e => {
      if (this.audio?.ctx && this.audio.ctx.state !== 'running') this.audio.ctx.resume();
      if (this.introSkip && !e.target.closest('button') && !this.paused) this.skipIntro();
      if (!this.playing() || e.target.closest('button')) return;
      if (e.clientX > innerWidth * .72 && e.clientY > innerHeight * .55) return; // button zone
      this.stick = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      stickEl.style.left = e.clientX + 'px'; stickEl.style.top = e.clientY + 'px'; stickEl.classList.remove('hidden'); knob.style.transform = '';
      $('hint').style.opacity = 0;
    });
    addEventListener('pointermove', e => {
      if (e.pointerId !== this.stick.id) return;
      let dx = e.clientX - this.stick.x, dy = e.clientY - this.stick.y; const L = Math.hypot(dx, dy), R = 55;
      if (L > R * 1.6) { this.stick.x += dx / L * (L - R * 1.6); this.stick.y += dy / L * (L - R * 1.6); stickEl.style.left = this.stick.x + 'px'; stickEl.style.top = this.stick.y + 'px'; dx = e.clientX - this.stick.x; dy = e.clientY - this.stick.y; }
      this.stick.dx = dx; this.stick.dy = dy;
      const l = Math.min(R, Math.hypot(dx, dy)), a = Math.atan2(dy, dx); knob.style.transform = `translate(${Math.cos(a) * l}px,${Math.sin(a) * l}px)`;
    });
    const end = e => { if (e.pointerId === this.stick.id) { this.stick = { id: null, dx: 0, dy: 0 }; stickEl.classList.add('hidden'); } };
    addEventListener('pointerup', end); addEventListener('pointercancel', end);
    const hold = (el, on) => {
      el.addEventListener('pointerdown', e => { e.preventDefault(); el.classList.add('on'); on(true); });
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(ev, () => { el.classList.remove('on'); on(false); });
    };
    hold($('bRev'), v => this.revBtn = v);
    hold($('bItem'), v => { if (v) this.itemOrHonk(); });
    $('bFF').addEventListener('pointerdown', e => { e.preventDefault(); this.startFF(); });
    document.addEventListener('visibilitychange', () => { this.resetInput(); if (document.hidden && this.playing()) this.togglePause(true); });
    addEventListener('blur', () => this.resetInput());
  }
  after(fn, ms) { // game-flow timer: dropped if a new game/menu started, held while paused
    const gen = this.gen;
    const run = () => { if (gen !== this.gen) return; if (this.paused) { setTimeout(run, 250); return; } fn(); };
    return setTimeout(run, ms);
  }
  resetInput() {
    this.keys = {}; this.revBtn = false; this.stick = { id: null, dx: 0, dy: 0 };
    $('stick').classList.add('hidden'); document.querySelectorAll('#btns button').forEach(b => b.classList.remove('on'));
  }
  playing() { return ['countdown', 'music', 'scramble', 'resolve'].includes(this.state) && !this.paused && this.player && this.player.state !== 'out'; }
  playerControl(dt) {
    const c = this.player, out = { throttle: 0, steer: 0, brake: 0 };
    const kU = this.keys.ArrowUp || this.keys.KeyW, kD = this.keys.ArrowDown || this.keys.KeyS, kL = this.keys.ArrowLeft || this.keys.KeyA, kR = this.keys.ArrowRight || this.keys.KeyD;
    const rev = this.revBtn || this.keys.ShiftLeft || this.keys.ShiftRight;
    if (kU || kD || kL || kR) {
      out.throttle = kU ? 1 : kD ? -1 : 0; if (rev && kU) out.throttle = -1;
      out.steer = (kL ? 1 : 0) - (kR ? 1 : 0); if (c.speed < -.3) out.steer *= -1;
      return out;
    }
    const { dx, dy } = this.stick, L = Math.hypot(dx, dy);
    if (L > 8) {
      const mag = Math.min(1, (L - 8) / 47), want = Math.atan2(-dy, dx); // screen-up = north
      const desired = rev ? want + Math.PI : want, da = wrap(desired - c.h);
      const vf = c.speed;
      // auto-turn: stick well behind you (> ~120 deg) -> a scripted reverse-swing so you end up facing the stick
      if (!rev && Math.abs(da) > 2.1 && mag > .35) {
        if (Math.abs(vf) < 4) { if (c.startSwing(want)) this.stats && (this.stats.swings = (this.stats.swings || 0) + 1); return out; }
        out.brake = 1; return out; // too quick: stop first, then swing
      }
      out.steer = Math.max(-1, Math.min(1, da * 2.4)) * (vf < -.3 ? -1 : 1);
      out.throttle = (rev ? -1 : 1) * mag * (Math.abs(da) > 1.7 ? .55 : 1);
    } else if (rev) out.throttle = -.7;
    else out.brake = .6;
    return out;
  }
  honk(c) {
    if (!c || (c._honkT && performance.now() - c._honkT < 500)) return; c._honkT = performance.now();
    const d = this.player ? Math.hypot(c.x - this.player.x, c.y - this.player.y) : 30;
    this.audio.sfx('horn', { vol: c.isPlayer ? .9 : Math.max(0, .7 - d / 70), rate: c.isPlayer ? 1 : rand(.85, 1.15) });
    this.events?.onHonk(c); // shoos the Verulamium ducks
    if (c.isPlayer) for (const o of this.cars) { // startle cars in front
      if (o === c || !o.ai) continue; const dx = o.x - c.x, dy = o.y - c.y, f = dx * Math.cos(c.h) + dy * Math.sin(c.h);
      if (f > 0 && f < 18 && Math.hypot(dx, dy) < 20) { o.jump = .35; o.ai.react = Math.max(o.ai.react, .4); }
    }
  }

  // ------------------------------------------------------------------ UI
  setupUI() {
    this.meta = new MetaUI(this, PLAYER_CARS); // garage picker, missions, rank, wallet, daily bonus (sets this.pickIdx)
    $('bTune').onclick = () => {
      this.audio.unlock(); $('loader').classList.add('hidden'); $('menu').classList.remove('hidden');
      this.audio.sfx('radio_pips', { vol: .7 });
      this._tuneT = setTimeout(() => { this.audio.playMusic(this.audio.track('menu', 0), { loop: true, vol: .6 }); this.audio.say('menu'); }, 2600);
    };
    const screens = ['menu', 'how', 'credits', 'result', 'pause'];
    const show = (id) => { screens.forEach(s => $(s).classList.toggle('hidden', s !== id)); };
    this.show = show;
    $('bPlay').onclick = () => { this.audio.sfx('click'); this.newGame(); };
    $('bHow').onclick = () => { this.audio.sfx('click'); show('how'); };
    $('bCredits').onclick = () => { this.audio.sfx('click'); this.loadCredits(); show('credits'); };
    document.querySelectorAll('.back').forEach(b => b.onclick = () => { this.audio.sfx('click'); show('menu'); });
    $('bMute').onclick = () => { const m = !this.audio.muted; this.audio.setMuted(m); $('bMute').textContent = m ? '🔇' : '🔊'; $('bMute').setAttribute('aria-label', m ? 'Sound off' : 'Sound on'); };
    $('bPause').onclick = () => this.togglePause();
    $('bResume').onclick = () => this.togglePause(false);
    $('bQuit').onclick = () => { this.paused = false; this.toMenu(); };
    $('bAgain').onclick = () => { this.audio.sfx('click'); this.newGame(this.gameOpts); }; // same mode again (a Daily replay is flagged as practice)
    $('bMenu').onclick = () => { this.audio.sfx('click'); this.toMenu(); };
    $('bWatch').onclick = () => {
      this.audio.sfx('click'); show(null); this.watching = true; $('hud').classList.add('watch');
      this.audio.stopMusic(); if (this.alive().length > 1) this.nextRound(); };
  }
  async loadCredits() {
    if (this.creditsLoaded) return; this.creditsLoaded = true;
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    let html = '<h3>Music</h3>' + (this.audio.am.credits || []).map(c => `<p>${esc(c)}</p>`).join('');
    html += '<h3>Sound effects</h3><p>From freesound.org (CC0) by musicvision31, ludvique, DeVern, boedie, csnmedia, inplay, RutgerMuller, audible-edge, PauliusI, LPA134, dslrguide, grauxonen, 5ro4, Rob_Marion, v0idation, TaranP, kirbydx, Christopherderp, benzix2, ElevatorFan2020, Nox_Sound, florianreichelt, BennettFilmTeacher, strexet, usernamemoe, SpliceSound and Musik-Fan.</p>';
    html += `<h3>Voice</h3><p>DJ Double Yellow is a synthetic voice made with Kokoro-82M (Apache-2.0, hexgrad).</p>
      <h3>3D models</h3><p>Car Kit, City Kit and Fantasy Town Kit by Kenney (kenney.nl), CC0. Wheelie bin and bollard made for this game.</p>
      <h3>Map</h3><p>Street and building layout © OpenStreetMap contributors (ODbL). Houses, people and the radio station are made up.</p>
      <h3>Engine</h3><p>three.js (MIT).</p>`;
    $('creditsBody').innerHTML = html;
  }
  // ================================================================== UI: in-play HUD (owned by the UI pass)
  // Shows only: one phase pill (+ scramble timer bar), a survivors chip, YOU + 2 nearest names, space arrows,
  // stick / REV / item. One "ticker" slot under the pill holds the event card OR a short DJ line OR now-playing.
  setupHud() {
    this._lineKey = new Map(); // voice text -> key, so a subtitle can be looked up without touching audio.js
    for (const [k, arr] of Object.entries(this.audio.vm?.lines || {})) for (const l of arr) this._lineKey.set(l.text, k);
    const box = $('arrows'); this._arrows = [];
    for (let i = 0; i < 7; i++) {
      const d = document.createElement('div'); d.className = 'parrow';
      d.innerHTML = '<svg viewBox="0 0 40 40"><path d="M20 2 L37 34 L20 26 L3 34 Z"/></svg><span>P</span><em></em>'; box.appendChild(d);
      this._arrows.push({ d, svg: d.querySelector('svg'), em: d.querySelector('em'), on: false, cls: '', txt: '' });
    }
    this._hud = { key: '', alive: '', fx: '', st: '', tMax: 12, stuckT: 0, steerT: 0, lblT: 0 };
    $('bRev').addEventListener('pointerdown', () => { if (!$('revTip').classList.contains('hidden')) { $('revTip').classList.add('hidden'); store.set('seenRev', true); } });
  }
  hudNewGame() {
    this._hud.key = this._hud.alive = this._hud.fx = this._hud.st = ''; this._hud.stuckT = 0; this._lblNear = null;
    this.run = { grid: [], beat: [], notes: [], by: null, done: false, outRound: 0, street: '', daily: this.gameOpts?.daily || 0 }; // results + share
    ['sub', 'npToast', 'revTip', 'coach'].forEach(id => $(id).classList.add('hidden')); $('fxIcons').innerHTML = '';
    setRivalAliases(this._aliases);
  }
  // "Your mates as rivals": names from the menu (localStorage kye_mates) replace rival names in roster order;
  // personality, car and bubble lines (via juice.js aliases) stay the rival's.
  withMates(rivals) {
    const mates = store.get('mates', []).filter(Boolean).slice(0, 5); this._aliases = {};
    return rivals.map((r, i) => { const m = mates[i]; if (!m || m === 'You') return r; this._aliases[m] = r.name; return { ...r, name: m }; });
  }
  noteRival(how, car) { if (car && this.run && !this.run.done) this.run.notes.push({ how, name: car.name, round: this.round }); }
  subtitle(text) { // DJ subtitles: at most ~8 words, one line, top of screen, ~2 s. Chatter and most lines are audio only.
    if (!text) return; // the line ended; our own timer hides the subtitle
    const key = this._lineKey?.get(text) || '', s = SUBS[key] ?? (key.startsWith('intro') ? SUBS.intro : null);
    if (s) this.ticker('sub', s, 2000);
  }
  ticker(kind, text, ms) { // one slot: the event card wins, then the DJ line, then now-playing
    if (this.events?.cardOn) return;
    const sub = $('sub'), np = $('npToast'), el = kind === 'sub' ? sub : np;
    if (kind === 'np' && !sub.classList.contains('hidden')) return;
    sub.classList.add('hidden'); np.classList.add('hidden');
    (kind === 'sub' ? $('subTxt') : np).textContent = text; el.classList.remove('hidden');
    clearTimeout(this._tkT); this._tkT = setTimeout(() => el.classList.add('hidden'), ms);
  }
  banner(html, cls = '', dur = 1.6) {
    const ss = $('styleStack'); // one big message at a time: wait for the park style stack to finish
    if (!ss.classList.contains('hidden') && !ss.classList.contains('fade') && !this._banWait) {
      this._banWait = true; const gen = this.gen;
      setTimeout(() => { this._banWait = false; if (gen === this.gen && this.state !== 'over') this.banner(html, cls, dur); }, 1100); return;
    }
    const b = $('banner'); b.className = cls; b.innerHTML = html; void b.offsetWidth; b.classList.remove('hidden');
    clearTimeout(this._banT); this._banT = setTimeout(() => b.classList.add('hidden'), dur * 1000);
  }
  hudTick(dt) {
    const H = this._hud, st = this.state, P = this.player, ps = P?.state, alive = this.alive();
    // ---- phase pill: "♪ DRIVE" | "[P] PARK! 3 left" + timer bar | "✓ PARKED" | "ROUND 2"
    if (st !== H.st) {
      H.st = st;
      if (st === 'scramble') H.tMax = Math.max(1, this.timer || 1);
      if (st === 'music') { const t = this.audio.current; if (t?.title) this.ticker('np', `${t.title} – ${t.artist || 'Kerbside FM'}`, 1300); if (this.run) this.run.notes = this.run.notes.filter(n => n.round === this.round); }
      if (st === 'resolve') this.hudRecordRound();
    }
    let cls = 'drive', ic = '♪', txt = 'DRIVE', n = '', frac = -1;
    if (st === 'countdown') { cls = 'ready'; ic = ''; txt = this.round === 1 && this.gameOpts?.daily ? `DAILY #${this.gameOpts.daily}` : 'GET READY'; }
    else if (st === 'scramble' || st === 'resolve' || st === 'over') {
      if (!P || ps === 'out') { cls = 'out'; ic = ''; txt = this.watching ? 'WATCHING' : 'OUT'; }
      else if (ps === 'parked' || ps === 'parking') { cls = 'parked'; ic = '✓'; txt = 'PARKED'; }
      else {
        cls = 'park'; ic = 'P'; txt = 'PARK!';
        n = String(this.bays.filter(b => !b.taken && !b.blockedByBin).length); // spaces left
        if (st === 'scramble') { frac = Math.max(0, Math.min(1, this.timer / H.tMax)); if (this.timer < 4) cls += ' hurry'; }
      }
    }
    const key = cls + ic + txt + n;
    if (key !== H.key) {
      const ph = $('phase'), popIt = H.key.split(' ')[0] !== cls.split(' ')[0]; H.key = key;
      ph.className = cls; $('phIc').textContent = ic; $('phT').textContent = txt; $('phN').textContent = n;
      if (popIt) { void ph.offsetWidth; ph.classList.add('pop'); }
    }
    if (frac >= 0) { const f = frac.toFixed(3); if (f !== H.frac) { H.frac = f; $('phBar').firstChild.style.transform = `scaleX(${f})`; } }
    // ---- survivors chip
    const a = `${alive.length}/${this.cars.length}`;
    if (a !== H.alive) { const el = $('alive'), drop = !!H.alive && alive.length < H.aliveN; H.alive = a; H.aliveN = alive.length; $('aliveN').textContent = a; el.classList.remove('drop'); if (drop) { void el.offsetWidth; el.classList.add('drop'); } }
    // ---- lasting event effects: tiny icon + ring timer (only once the card has gone; events.js's chip = "still lasting")
    let fx = '';
    const act = (this.events?.active || []).filter(e => e.chip && !e.ended).slice(0, 2);
    for (const e of act) fx += e.id + (e.chip.over ? '!' : '') + '|';
    if (fx !== H.fx) { H.fx = fx; $('fxIcons').innerHTML = act.map(e => `<div class="fxi ${e.d.good ? 'good' : 'bad'}${e.chip.over ? ' over' : ''}" data-id="${e.id}"><span>${e.d.icon}</span></div>`).join(''); }
    for (const e of act) { const el = $('fxIcons').querySelector(`[data-id="${e.id}"]`); if (el) el.style.setProperty('--p', e.dur ? Math.max(0, 1 - e.t / e.dur).toFixed(2) : 1); }
    if (this.events?.cardOn) { $('sub').classList.add('hidden'); $('npToast').classList.add('hidden'); }
    // ---- names over the 2 nearest rivals only
    if ((H.lblT -= dt) <= 0) {
      H.lblT = .3; const f = P && ps !== 'out' && !this.watching ? P : this.watchCar;
      this._lblNear = f ? new Set(this.cars.filter(c => !c.isPlayer && c.state !== 'out' && c !== f).sort((p, q) => Math.hypot(p.x - f.x, p.y - f.y) - Math.hypot(q.x - f.x, q.y - f.y)).slice(0, 2)) : null;
      if (f && f !== P) this._lblNear.add(f);
    }
    this.hudCoach(dt, st, P, ps);
  }
  hudCoach(dt, st, P, ps) { // first-run thumb ghost (round 1 of the first game) and a one-time "Hold REV + drag" tip
    const H = this._hud, driving = (st === 'music' || st === 'scramble') && P && ps === 'drive' && !this.watching && !this.paused;
    const L = Math.hypot(this.stick.dx || 0, this.stick.dy || 0), keys = this.keys.ArrowUp || this.keys.KeyW || this.keys.ArrowLeft || this.keys.ArrowRight || this.keys.KeyA || this.keys.KeyD;
    if (!H.seenSteer) H.seenSteer = store.get('seenSteer', false);
    if (!H.seenSteer) {
      if (driving && (L > 25 || keys)) H.steerT += dt;
      if (H.steerT > 1.2 || (this.round > 1)) { H.seenSteer = true; store.set('seenSteer', true); }
      const show = !H.seenSteer && this.round === 1 && (st === 'music' || st === 'countdown') && P && ps !== 'out' && this.stick.id == null && !keys;
      $('coach').classList.toggle('hidden', !show);
    } else $('coach').classList.add('hidden');
    if (!H.seenRev) H.seenRev = store.get('seenRev', false);
    const tip = $('revTip');
    if (!H.seenRev && driving && !(P.clampT > 0) && !(P.spinT > 0) && !(P.holdT > 0)) {
      H.stuckT = (L > 25 || keys) && Math.abs(P.speed) < 1 && !this.revBtn ? H.stuckT + dt : 0;
      if (H.stuckT > 1.5) {
        H.seenRev = true; store.set('seenRev', true); tip.classList.remove('hidden');
        clearTimeout(this._revT); this._revT = setTimeout(() => tip.classList.add('hidden'), 4500);
      }
    }
    if (!driving && !tip.classList.contains('hidden')) tip.classList.add('hidden');
  }
  hudRecordRound() { // round outcome for the results grid and share text
    const R = this.run, P = this.player; if (!R || R.done || !P) return;
    const out = P.state === 'out';
    for (const c of this.cars) if (!c.isPlayer && c.state === 'out' && !R.beat.includes(c.name) && !out) R.beat.push(c.name);
    R.grid.push(out ? '❌' : '🅿️');
    try { R.street = this.world.project(P.x, P.y)?.e?.name || R.street; } catch { }
    if (!out) return;
    R.done = true; R.outRound = this.round;
    const mine = R.notes.filter(x => x.round === this.round), stole = mine.filter(x => x.how === 'stole').pop(), cl = mine.filter(x => x.how === 'clamped').pop();
    if (stole) R.by = { how: 'stole', name: stole.name };
    else if (cl) R.by = { how: 'clamped', name: cl.name };
    else { // pipped: the rival parked nearest to where you ended up
      let best = null, bd = 1e9;
      for (const c of this.cars) if (!c.isPlayer && (c.state === 'parked' || c.state === 'parking')) { const d = Math.hypot(c.x - P.x, c.y - P.y); if (d < bd) { bd = d; best = c; } }
      R.by = best ? { how: 'pipped', name: best.name } : null;
    }
  }
  togglePause(force) {
    if (!['countdown', 'music', 'scramble', 'resolve'].includes(this.state)) return;
    this.paused = force ?? !this.paused; this.resetInput();
    if (this.paused) { this.show('pause'); this.audio.el?.pause(); this.audio.ctx?.suspend(); }
    else { this.show(null); this.audio.ctx?.resume(); if (this.state === 'music') this.audio.el?.play().catch(() => { }); }
  }

  // ------------------------------------------------------------------ setup
  clearCars() {
    for (const c of this.cars || []) { this.scene.remove(c.root); if (c.label) { this.scene.remove(c.label); c.label.material.map.dispose(); c.label.material.dispose(); } }
    this.cars = [];
  }
  spawnCars(specs) {
    this.clearCars();
    // spread start positions on the loop streets
    const spots = [];
    const loopEdges = this.world.edges.filter(e => !e.deadEnd && e.len > 40);
    let tries = 0;
    while (spots.length < specs.length && tries++ < 900) {
      const e = pick(loopEdges), s = rand(14, e.len - 14), p = this.world.pointAt(e, s), dir = Math.random() < .5 ? 1 : -1;
      const tx = p.tx * dir, ty = p.ty * dir, x = p.x - ty * 1.05, y = p.y + tx * 1.05;
      if (spots.some(q => Math.hypot(q.x - x, q.y - y) < 18)) continue;
      if (spots.length && tries < 700 && Math.hypot(spots[0].x - x, spots[0].y - y) > 75) continue; // keep the pack together
      spots.push({ x, y, h: Math.atan2(ty, tx) });
    }
    specs.forEach((sp, i) => {
      const c = new Car(this.garage, sp); const s = spots[i % spots.length];
      c.place(s.x, s.y, s.h); this.scene.add(c.root);
      if (!sp.isPlayer) c.ai = new AIDriver(c, this.world, sp.p);
      const lt = TX.labelTex(sp.isPlayer ? 'YOU' : sp.name, sp.isPlayer ? '#ffd23f' : 'rgba(16,27,69,.85)', sp.isPlayer ? '#141a3a' : '#fff');
      c.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: lt, depthTest: false, transparent: true })); c.label.scale.set(6, 1.5, 1); c.label.renderOrder = 10;
      this.scene.add(c.label);
      this.cars.push(c);
    });
    this.player = this.cars.find(c => c.isPlayer) || null;
    this.cars.forEach(c => c.ai?.setCruise());
  }
  attract() {
    this.gen = (this.gen || 0) + 1;
    this.state = 'attract'; this.watching = false; this.paused = false;
    const pc = PLAYER_CARS[this.pickIdx];
    this.spawnCars([{ ...pc, name: 'YOU', isPlayer: false, p: { cruise: 9, race: 13, react: [.3, .6] } }, ...RIVALS.slice(0, 7).map(r => ({ ...r }))]);
    this.cars.forEach(c => c.label.visible = false);
    this.player = null; this.bays = []; this.showBays(); this.removeHazards(); this.resetFun(); this.events.reset();
    this.residents.setOpen(new Set());
    this.attractCar = this.cars[0];
    $('hud').classList.add('hidden');
  }
  toMenu() {
    if (this.player && this.stats && !this._ended) this.emitEnd(false, true); // quitting mid-game still banks coins
    clearTimeout(this._roundT); this.audio.ctx?.resume();
    this.show('menu'); this.attract();
    this.audio.stopMusic(); this.audio.playMusic(this.audio.track('menu', 0), { loop: true, vol: .6 }); this.audio.engineSet(0, false);
  }
  newGame(opts = {}) {
    // UI hook (Daily Street): opts = { seed, daily }. `this.rng` is seeded for the daily game and is used ONLY where the
    // rival roster and the random events are picked (events.js pickAndFire). Everything else stays Math.random.
    this.gameOpts = opts; this.rng = opts.seed != null ? seededRng(opts.seed) : Math.random;
    clearTimeout(this._roundT); clearTimeout(this._tuneT); this.gen = (this.gen || 0) + 1; this.resetInput();
    this.audio.ctx?.resume(); this.audio.speaking?.s.stop?.();
    this.show(null); $('hud').classList.remove('hidden', 'watch'); this.watching = false; this.paused = false;
    const pc = PLAYER_CARS[this.pickIdx];
    const rivals = RIVALS.slice().sort(() => this.rng() - .5).filter(r => r.role !== pc.role || r.colour !== pc.colour).slice(0, N_CARS - 1);
    this.spawnCars([{ ...pc, name: 'You', isPlayer: true }, ...this.withMates(rivals).map(r => ({ ...r }))]); // UI hook: mates' names
    this.round = 0; this.stats = { bumps: 0, rounds: 0, start: performance.now(), parks: 0, styles: 0, steals: 0, coins: 0, items: 0, itemHits: 0, pickups: 0, alarms: 0, drifts: 0, fines: 0, bestCombo: 0 };
    this.score = this.scoreShown = 0; this.coinsThisGame = 0; this.combo = 0; this.comboT = 9; this._ended = false; this._ffSaid = 0;
    this.pts = { parks: 0, survive: 0, win: 0, coins: 0, stunts: 0, fines: 0 }; // where the score came from (results breakdown)
    $('score').textContent = '0'; $('coinsLbl').textContent = '£0'; $('combo').classList.add('hidden');
    this.player.canDrift = true; this.player.siren = pc.id === 'panda'; this.resetFun(); this.events.reset(); this.updateItemBtn();
    pev('game_start', { carId: pc.id, gid: this.gen });
    this.trackOrder = (this.audio.am.music?.round || []).map((_, i) => i).sort(() => Math.random() - .5);
    this.audio.stopMusic(); this.audio.engineStart();
    this.renderRivals();
    this.hudNewGame(); // UI: reset the HUD and the results/share record for this game
    this.nextRound(true);
  }
  alive() { return this.cars.filter(c => c.state !== 'out'); }
  // Musical chairs: the spaces appear the moment the music stops, near the pack. Each of n cars (all but one, picked at
  // random) gets one space 15-50 m away by road, not much nearer anyone else, and never right under anyone's nose.
  chooseBays(n) {
    const W = this.world, cars = this.cars.filter(c => c.state === 'drive');
    if (n <= 0 || !cars.length) return [];
    const proj = new Map(cars.map(c => [c, W.project(c.x, c.y)])), memo = new Map();
    const rd = (c, s) => { // road distance from car c to slot s (memoised for this call)
      const k = c.name + ':' + s.id; let v = memo.get(k);
      if (v === undefined) { const r = W.route(proj.get(c), c.h, s.e, s.s); v = r ? r.cost : 1e9; memo.set(k, v); }
      return v;
    };
    const cand = W.slots.filter(s => !W.blocked.has(s.e.i) && !cars.some(c => Math.abs(c.x - s.x) < 12 && Math.abs(c.y - s.y) < 12 && Math.hypot(c.x - s.x, c.y - s.y) < 12)
      && this.events.slotClear(s));
    if (n === 1 && cars.length === 2) { // the final: one space, as near to equidistant as the streets allow
      let best = null, bs = 1e9;
      for (const s of cand) {
        const da = rd(cars[0], s), db = rd(cars[1], s); if (da >= 1e9 || db >= 1e9) continue;
        const sc = Math.max(Math.abs(da - SPACE_IDEAL), Math.abs(db - SPACE_IDEAL)) + Math.abs(da - db) * 1.5 + Math.random() * 6;
        if (sc < bs) { bs = sc; best = s; }
      }
      if (best) return [{ ...best, slot: best, taken: null }];
    }
    const anchors = cars.slice().sort(() => Math.random() - .5), out = [];
    if (this.round === 1) { const pi = anchors.findIndex(c => c.isPlayer); if (pi > 0) anchors.unshift(anchors.splice(pi, 1)[0]); } // tutorial round: you always get a space near you
    anchors.length = Math.min(anchors.length, n);
    for (const [lo, hi, ideal, strict] of [[SPACE_NEAR[0], SPACE_NEAR[1], SPACE_IDEAL, true], [SPACE_NEAR[0], SPACE_NEAR[1], SPACE_IDEAL, false], [10, 80, 30], [6, 160, 40], [0, 1e9, 60]]) {
      for (const a of anchors) {
        if (out.length >= n) break;
        if (out.some(o => o.anchor === a)) continue;
        let best = null, bs = 1e9;
        for (const s of cand) {
          if (Math.abs(s.x - a.x) > hi + 10 && hi < 1e8) continue;
          if (out.some(o => o.id === s.id || Math.hypot(o.x - s.x, o.y - s.y) < 13)) continue;
          const d = rd(a, s); if (d < lo || d > hi) continue;
          let sc = Math.abs(d - ideal) + Math.random() * 12, nearer = false;
          for (const o of cars) if (o !== a && Math.abs(o.x - s.x) < hi && Math.abs(o.y - s.y) < hi && rd(o, s) < d - 4) { nearer = true; break; } // not handed to someone else
          if (nearer) { if (strict) continue; sc += 14; }
          if (sc < bs) { bs = sc; best = s; }
        }
        if (best) out.push({ ...best, slot: best, taken: null, anchor: a });
      }
      if (out.length >= n) break;
    }
    for (const o of out) delete o.anchor;
    return out;
  }
  nextRound(first = false) {
    this.round++; const alive = this.alive(), n = alive.length - 1;
    this.removeHazards(); this.resetRound();
    this.aggro = alive.length <= 3; // the last two rounds get spicy
    // unpark everyone onto the road (a rolling start: the music just comes back on)
    for (const c of alive) {
      if (c.state === 'parked' || c.state === 'parking') {
        const p = this.world.pointAt(c.bay.e, c.bay.s), dir = Math.cos(c.h) * p.tx + Math.sin(c.h) * p.ty >= 0 ? 1 : -1;
        const tx = p.tx * dir, ty = p.ty * dir;
        c.place(p.x - ty * 1.05, p.y + tx * 1.05, Math.atan2(ty, tx));
        if (!first) { c.vx = tx * 4; c.vy = ty * 4; }
      }
      c.state = 'drive'; c.bay = null; c.clampT = 0; c.still = 0; c.spinT = 0; c.boostT = 0; c.drift = false; c.driftT = 0; c.driftDone = 0; c.swing = null; c.ghostT = 0; c.ghostWith = null; c.ai?.setCruise();
      if (c.ai) { c.ai.aggro = this.aggro; c.ai.lure = null; }
    }
    // toys for the music phase: coin lines near the player, mystery boxes around the block
    const P = this.player && this.player.state !== 'out' ? this.player : null;
    this.toys.clearCoins(); if (P) this.toys.layCoins(P.x, P.y, 6);
    this.toys.layBoxes(alive.length <= 3 ? 4 : 5, alive);
    this.bays = []; this.nSpaces = n; // spaces are chosen when the music stops
    this.residents.setOpen(new Set());
    this.showBays();
    this.renderRivals();
    $('roundLbl').textContent = n === 1 ? 'THE FINAL' : 'Round ' + this.round;
    $('countLbl').textContent = `${alive.length} cars · ${n} space${n > 1 ? 's' : ''}`;
    this.timer = 0; this.warned = false;
    const label = n === 1 ? 'THE FINAL<small>2 cars · 1 space</small>' : `ROUND ${this.round}<small>${alive.length} cars · ${n} space${n > 1 ? 's' : ''}</small>`;
    if (!first) { // no countdown after round 1: the music simply starts again
      this.banner(label, '', 1.6);
      this.after(() => this.audio.say(n === 1 ? 'final_round' : 'round_start', { interrupt: false, priority: 1 }), 300);
      this.startMusic();
      return;
    }
    this.state = 'countdown'; this.cdStarted = false;
    this.setPhase('GET READY', '');
    // first run: one short line, then 3-2-1 (no 16 s monologue)
    const seen = store.get('seenIntro', false); store.set('seenIntro', true);
    this.banner(label, '', 1.6);
    this.ticker('sub', SUBS.intro, 3000);
    this.introSkip = true; $('skipHint').classList.remove('hidden');
    this._roundT = this.after(() => this.countdown(), seen ? 700 : 1400);
  }
  skipIntro() {
    if (!this.introSkip) return; this.introSkip = false; $('skipHint').classList.add('hidden');
    if (this.state !== 'countdown') return;
    this.audio.stopVoice(); clearTimeout(this._roundT); this.countdown();
  }
  countdown() {
    if (this.state !== 'countdown' || this.cdStarted) return;
    this.cdStarted = true; this.introSkip = false; $('skipHint').classList.add('hidden');
    let k = 3; const tickMs = 650;
    const tick = () => {
      if (this.state !== 'countdown') return;
      if (this.paused) { this._roundT = this.after(tick, 300); return; }
      const voice = this.round === 1 && this.audio.has('count_go');
      if (k > 0) { this.banner(String(k), '', .7); voice ? this.audio.say('count_' + k, { priority: 3 }) : this.audio.sfx('countdown_beep'); k--; this._roundT = this.after(tick, tickMs); }
      else { this.banner('DRIVE!', 'grn', .9); voice ? this.audio.say('count_go', { priority: 3 }) : this.audio.sfx('go_beep'); this.startMusic(); }
    };
    tick();
  }
  startMusic() {
    this.state = 'music';
    const list = this.audio.am.music?.round || [];
    const t = list.length ? list[this.trackOrder[(this.round - 1) % list.length]] : null;
    this.audio.playMusic(t, { offset: t ? rand(0, t.startMax || 0) : 0, vol: .85 });
    $('np').textContent = t ? `${t.title} – ${t.artist}` : 'Kerbside FM'; $('eq').classList.remove('off'); $('onair').classList.remove('off');
    // pacing: 18-23 s first time (learn to drive), then 16-22 s (never predictable); 5 rounds come to ~3 min
    const fin = this.alive().length <= 2;
    this.musicLeft = this.round === 1 ? rand(18, 23) : fin ? rand(17, 23) : rand(16, 22);
    this.musicT = 0; this.coinT = 0; this.faking = false; this.anchorT = 0;
    this.fakeIn = this.round >= 3 && Math.random() < .22 ? rand(2.5, Math.max(3, this.musicLeft - 2.5)) : -1; // "only joking!"
    this.setPhase('KEEP DRIVING', '');
    this.chatterAt = this.musicLeft > 13 && this.fakeIn < 0 && Math.random() < .45 ? rand(3, 5) : -1;
    // at most ONE thing happens per round (none in round 1, the tutorial): a random event, or a bin/van hazard
    this.hazardKind = this.round >= 2 && Math.random() < .16 ? (Math.random() < .5 ? 'bin' : 'van') : null;
    if (this.hazardKind === 'van') this.spawnHazard('van');
    this.events.planRound(!this.hazardKind);
  }
  stopMusic() {
    this.state = 'scramble'; this.timer = SCRAMBLE_T + (this.round === 1 ? 2 : 0); this._shownT = null; this.faking = false; this.scrT = 0; this.scrFill = null; this.scrReal = performance.now();
    if (!this.player || this.player.state === 'out') { this.timer = WATCH_T; $('bFF').classList.toggle('hidden', !this.watching); }
    this.audio.stopMusic(); this.audio.sfx('record_scratch', { vol: 1 });
    this.slowT = SLOWMO_T; this.shake = Math.max(this.shake || 0, .5);
    const fl = $('flash'); fl.classList.remove('go'); void fl.offsetWidth; fl.classList.add('go');
    this.after(() => this.audio.say('music_stopped_big', { priority: 3 }), 200);
    $('np').textContent = '— music stopped —'; $('eq').classList.add('off'); $('onair').classList.add('off');
    this.banner('MUSIC STOPPED!<small>PARK! PARK! PARK!</small>', 'grn long', 1.5); this.setPhase('PARK NOW!', 'park');
    this.events.preScramble(); // bad music-phase events pack up: the scramble is a clean race
    // the chairs appear: n spaces near the pack (residents pull out of them in a puff)
    this.bays = this.chooseBays(this.alive().length - 1);
    this.residents.setOpen(new Set(this.bays.map(b => b.id)));
    for (const b of this.bays) { this.fx.poof(b.x, b.y, 2.2, 0xffffff, 16); this.fx.poof(b.x, b.y, 1.2, 0x36ff8f, 10); }
    if (this.hazardKind === 'bin') this.spawnHazard('bin');
    this.toys.clearCoins(); this.combo = 0; this._lastMult = 1; $('combo').classList.add('hidden');
    this.showBays();
    for (const c of this.cars) if (c.ai && c.state === 'drive') { c.ai.anchor = null; c.ai.react = rand(...c.ai.p.react) * (this.aggro ? .6 : 1); c.ai.pending = true; }
    this.events.onScramble(); // campervan's secret space appears now; maybe a (good) scramble event later
  }
  fakeOut() { // record scratch... then "only joking!"
    this.faking = true; this.audio.el?.pause(); this.audio.sfx('record_scratch', { vol: 1 });
    this.banner('MUSIC ST—', 'red', .9); $('eq').classList.add('off'); this.shake = Math.max(this.shake || 0, .3);
    for (const c of this.cars) if (c.ai && c.state === 'drive' && Math.random() < .6) c.jump = .3; // rivals flinch
    this.musicLeft += rand(3.5, 6);
    this.after(() => {
      if (this.state !== 'music') return; this.faking = false;
      this.banner('ONLY JOKING!<small>Keep driving!</small>', 'grn', 1.5); this.audio.say('fake_out', { priority: 2 });
      this.audio.el?.play().catch(() => { }); $('eq').classList.remove('off');
    }, 1000);
  }
  aiPick(c) {
    const free = this.bays.filter(b => !b.taken && !(b.reservedFor && b.reservedFor !== c)); // campervan bays are the player's
    if (!free.length) { c.ai.mode = 'cruise'; c.ai.repath(); return; }
    const pr = this.world.project(c.x, c.y);
    let best = null;
    for (const b of free) {
      const r = this.world.route(pr, c.ai.routeH(pr), b.e, b.s); if (!r) continue;
      let cost = r.cost + rand(0, 18) + (b.blockedByBin ? 10 : 0); // a bin in the bay: worth ramming if it's close
      for (const o of this.cars) if (o !== c && o.ai?.target === b) cost += 18; // someone's already heading there
      if (this.player && this.player.state === 'drive') { const dp = Math.hypot(this.player.x - b.x, this.player.y - b.y); if (dp < 12) cost += 10; }
      if (c.huntT > 0 && b === this.playerTarget) cost -= 80; // WhatsApp: race the player for their space
      if (!best || cost < best.cost) best = { cost, b };
    }
    c.ai.target = best ? best.b : null; c.ai.repath();
  }
  setPhase(t, cls) { const p = $('phaseLbl'); p.textContent = t; p.className = cls; }

  // ------------------------------------------------------------------ hazards
  spawnHazard(kind) {
    if (kind === 'bin') { // a wheelie bin in one of the spaces: the bay glows red with a bin badge until someone rams it out
      const b = pick(this.bays.filter(b => !b.taken && !b.reservedFor)); if (!b) return;
      const obj = this.garage.prop('wheelie_bin', pick(['green', 'royal_blue', 'black', 'brown']));
      this.scene.add(obj);
      this.bin = { obj, x: b.x + Math.cos(b.h) * .6, y: b.y + Math.sin(b.h) * .6, vx: 0, vy: 0, z: 0, vz: 0, rot: 0, fly: false, bay: b, t: 0 };
      b.blockedByBin = true; this.showBays();
      this.after(() => { if (this.state === 'scramble') this.juice.pop(b.x, b.y, 'BIN! RAM IT!', 'neg', 3.5, 1.4); }, 450);
      this.after(() => this.audio.say('hazard_bin', { interrupt: false }), 1800);
    } else {
      const cand = this.world.edges.filter(e => !e.deadEnd && e.len > 60 && !this.world.blocked.has(e.i) && !this.alive().some(c => this.world.project(c.x, c.y).e === e) && !this.alive().some(c => { const m = this.world.pointAt(e, e.len / 2); return Math.hypot(c.x - m.x, c.y - m.y) < 25; }));
      if (!cand.length) return;
      const e = pick(cand), s = e.len / 2, p = this.world.pointAt(e, s);
      const obj = this.garage.prop('delivery_van', 'red'); this.scene.add(obj);
      const h = Math.atan2(p.ty, p.tx); obj.position.set(p.x, 0, -p.y); obj.rotation.y = h + Math.PI / 2;
      const lights = this.vanLight; lights.position.set(p.x, 2.5, -p.y);
      const L = 3.25 * K, r = 1.15, circles = [-1, 0, 1].map(k => ({ x: p.x + p.tx * k * (L / 2 - r), y: p.y + p.ty * k * (L / 2 - r), r }));
      this.van = { obj, lights, e, x: p.x, y: p.y, circles };
      this.world.blocked.add(e.i); (this.world.blockAt ||= new Map()).set(e.i, s);
      for (const c of this.cars) if (c.ai) c.ai.repath();
      this.after(() => this.audio.say('hazard_van', { interrupt: false }), 1500);
    }
  }
  removeHazards() {
    if (this.bin) { this.scene.remove(this.bin.obj); if (this.bin.bay) this.bin.bay.blockedByBin = false; this.bin = null; }
    if (this.van) { this.scene.remove(this.van.obj); this.van.lights.intensity = 0; this.world.blocked.delete(this.van.e.i); this.world.blockAt?.delete(this.van.e.i); this.van = null; }
    this.events?.endRound();
  }

  // ------------------------------------------------------------------ rivals list
  renderRivals() {
    const el = $('rivals');
    el.innerHTML = this.cars.map(c => `<div class="${c.isPlayer ? 'me' : ''} ${c.state === 'out' ? 'out' : ''} ${c.state === 'parked' ? 'parked' : ''}"><i style="background:${CSS_COL[c.colour] || '#ccc'}"></i>${c.isPlayer ? 'You' : c.name}${c.state === 'parked' ? ' <b>P</b>' : ''}</div>`).join('');
  }

  // ------------------------------------------------------------------ simulation
  update(dt, t) {
    const st = this.state;
    if (st === 'music') {
      this.musicLeft -= dt; this.musicT += dt;
      if (this.chatterAt > 0 && (this.chatterAt -= dt) <= 0) { this.chatterAt = -1; this.audio.say('chatter', { interrupt: false, priority: 0 }); }
      if (this.fakeIn > 0 && this.musicT >= this.fakeIn) { this.fakeIn = -1; this.fakeOut(); }
      if ((this.anchorT -= dt) <= 0) { // keep the pack within ~60-80 m of the player (closer jams the scramble)
        this.anchorT = 1.2; const P = this.player && this.player.state === 'drive' && !this.watching ? this.player : null;
        for (const c of this.cars) if (c.ai && c.state === 'drive') {
          c.ai.anchor = P;
          if (P && c.ai.mode === 'cruise' && Math.hypot(P.x - c.x, P.y - c.y) > 62 && !(c.ai.homeT > 0)) { c.ai.homeT = 2.4; c.ai.repath(); }
          if (c.ai.homeT > 0) c.ai.homeT -= 1.2;
        }
      }
      if (this.musicLeft <= 0) this.stopMusic();
      else if ((this.coinT += dt) > 2.5) { // keep a few coin lines ahead of the player
        this.coinT = 0; const P = this.player;
        if (P && P.state === 'drive' && this.toys.cn < 32) this.toys.layCoins(P.x + Math.cos(P.h) * 40, P.y + Math.sin(P.h) * 40, 2, 0, 90);
      }
    }
    if (st === 'scramble') {
      this.timer -= dt; this.scrT += dt;
      if (this.scrT > 3 && (this.reseatT = (this.reseatT || 0) - dt) <= 0) { this.reseatT = 1; this.reseat(); } // stranded space check
      const sec = Math.max(0, Math.ceil(this.timer));
      if (sec !== this._shownT) {
        this._shownT = sec; const ps = this.player?.state;
        $('phaseLbl').textContent = ps === 'parked' || ps === 'parking' ? `PARKED ✓ ${sec}s` : sec <= 20 ? `PARK! ${sec}s` : 'PARK NOW!';
      }
      if (this.timer <= 0) this.resolve();
    }
    const frozen = st === 'countdown';
    // controls
    for (const c of this.cars) {
      if (c.state === 'out') { this.updateOut(c, dt); continue; }
      if (c.state === 'parked') { c.vx = c.vy = 0; continue; }
      if (c.state === 'parking') { this.updateParking(c, dt); continue; }
      let ctl;
      if (frozen) ctl = C_BRAKE;
      else if (c.clampT > 0) { c.clampT -= dt; ctl = C_BRAKE; }
      else if (c.spinT > 0) ctl = C_SPIN;
      else if (c.holdT > 0) ctl = this.events.holdControl(c, dt); // Ocado call / pulled over for blue lights
      else if (c.isPlayer && !c.ai) ctl = this.playerControl(dt);
      else ctl = c.ai.control(dt, this);
      c.physics(dt, ctl);
      if (c.isPlayer) { this.audio.engineSet(c.speed, true); this.driftTick(c); }
    }
    if (st === 'music' || st === 'scramble') this.events.update(dt); // random events: NPCs move before collisions
    this.collide(dt);
    if (st === 'music' || st === 'scramble') this.unwedge(dt);
    // keep-moving rule & claims
    for (const c of this.cars) {
      if (c.state !== 'drive') continue;
      if (st === 'music' && c.isPlayer && !c.ai) {
        c.still = Math.abs(c.speed) < 1.2 && !(c.clampT > 0) ? c.still + dt : 0;
        $('warn').classList.toggle('hidden', c.still < (this.round > 1 ? 2 : 3));
        if (c.still > 2 && !this.warned && this.round > 1) { this.warned = true; this.audio.say(Math.random() < .5 ? 'cheat' : 'hazard_warden', { interrupt: false }); }
        if (c.still > 4 && this.round > 1) { // the warden fines you (a fun penalty, not a lecture; round 1 is the tutorial)
          c.still = 0; this.stats.fines++; this.audio.sfx('whistle_warden');
          this.addScore(-WARDEN_FINE, c.x, c.y, 'WARDEN FINE!'); this.banner('FINED!<small>Keep moving!</small>', 'red', 1.2);
        }
      } else if (c.isPlayer) $('warn').classList.add('hidden');
      if (st === 'scramble') this.tryClaim(c);
    }
    // coins, boxes, items
    if (st === 'music') this.coinTick(dt); else this.comboT += dt;
    if (st === 'music' || st === 'scramble') {
      this.boxTick();
      for (const c of this.cars) if (c.ai && c.item) this.aiItem(c, dt);
    }
    this.updateCones(dt); this.updateFlying(dt);
    // bin
    if (this.bin) this.updateBin(dt);
    if (this.van) this.van.lights.intensity = (Math.sin(t * 9) > 0 ? 25 : 0);
    // retarget AIs whose bay went
    if (st === 'scramble') for (const c of this.cars) {
      if (!c.ai || c.state !== 'drive' || c.ai.react > 0) continue;
      if (c.ai.pending) { c.ai.pending = false; c.ai.mode = 'seek'; this.aiPick(c); continue; }
      if (c.ai.mode === 'seek' && (!c.ai.target || c.ai.target.taken)) { if ((c.ai.pickCd = (c.ai.pickCd || 0) - dt) <= 0) { c.ai.pickCd = .5; this.aiPick(c); } }
      else if (c.ai.mode === 'seek' && (c.ai.repathT = (c.ai.repathT || 0) + dt) > 2.5) { c.ai.repathT = 0; c.ai.repath(); }
    }
    // particles from sliding
    for (const c of this.cars) {
      if (c.state !== 'drive') continue;
      if (c.slide > 2.6 && Math.abs(c.speed) > 4) {
        this.fx.skid(c);
        if (Math.random() < .3) this.fx.puff(c.x - Math.cos(c.h) * c.L / 2, c.y - Math.sin(c.h) * c.L / 2, .2, 0xdddddd, 1);
        if (c.isPlayer && !c._screech) { c._screech = true; this.audio.sfx('tyre_screech', { vol: .5 }); setTimeout(() => c._screech = false, 1400); }
      }
    }
  }
  // SNAP PARK: close to a free space and slow enough -> you're in. AIs get a bigger assist for their target.
  tryClaim(c) {
    const sp = Math.abs(c.speed); if (sp >= SNAP_V || c.holdT > 0) return;
    const tgt = c.ai?.target;
    for (const b of this.bays) {
      if (b.taken || b.blockedByBin || (b.reservedFor && b.reservedFor !== c)) continue;
      const dx = c.x - b.x, dy = c.y - b.y; if (dx > 7 || dx < -7 || dy > 7 || dy < -7) continue;
      const d = Math.hypot(dx, dy);
      if (d < SNAP_R || (b === tgt && d < AI_SNAP_R && sp < AI_SNAP_V)) { this.claim(c, b); return; }
    }
  }
  claim(c, b, forced = false) {
    const spd = Math.abs(c.speed), firstIn = !this.bays.some(x => x.taken);
    // a rival who was heading for this space and is close gets robbed
    let victim = null, vd = 12;
    if (!forced) for (const o of this.cars) {
      if (o === c || o.state !== 'drive') continue;
      const aim = o.ai ? o.ai.target === b : this.playerTarget === b, d = Math.hypot(o.x - b.x, o.y - b.y);
      if (aim && d < vd) { vd = d; victim = o; }
    }
    const rev = c.speed < -.8, slide = !!(c.drift || c.driftT > 0 || c.slide > 2);
    if (b.blockedByBin && this.bin && this.bin.bay === b) { this.fx.poof(this.bin.x, this.bin.y, 1, 0x7a6a50, 12); this.scene.remove(this.bin.obj); this.bin = null; b.blockedByBin = false; }
    c.swing = null; c.ghostT = 0;
    b.taken = c; c.bay = b; c.state = 'parking'; c.parkT = 0; this.events.onClaim(c, b);
    c.parkDur = forced ? Math.min(.9, SNAP_T + Math.hypot(b.x - c.x, b.y - c.y) / 60) : SNAP_T;
    c.from = { x: c.x, y: c.y, h: c.h };
    const alt = wrap(b.h + Math.PI); c.toH = Math.abs(wrap(b.h - c.h)) < Math.abs(wrap(alt - c.h)) ? b.h : alt;
    c.vx = c.vy = 0; c.drift = false; c.driftT = 0; c.driftDone = 0; c.boostT = 0; c.spinT = 0; c.clampT = 0;
    this.showBays();
    this.fx.poof(b.x, b.y, 1.5, 0x36ff8f, 16);
    const left = this.bays.filter(x => !x.taken).length;
    if (c === this.player) this.playerParked(c, b, { forced, victim, firstIn, last: left === 0, spd, rev, slide });
    else {
      const d = this.distToPlayer(c);
      this.audio.sfx('park_ding', { vol: Math.max(.15, .6 - d / 120), rate: 1.15 });
      if (victim && victim === this.player) {
        this.juice.bubble(c, rivalLine(c.name, 'steal')); this.audio.say('stolen', { interrupt: false, priority: 2 });
        this.juice.pop(b.x, b.y, 'STOLEN!', 'neg', 3, 1.4); this.noteRival('stole', c); // UI: for results/share
      } else if (!forced && d < 45 && Math.random() < .3) this.juice.bubble(c, rivalLine(c.name, 'steal'));
      if (victim && !victim.isPlayer && Math.random() < .5) this.juice.bubble(victim, rivalLine(victim.name, 'stolen'));
    }
    this.renderRivals();
    $('countLbl').textContent = left ? `${left} space${left > 1 ? 's' : ''} left!` : 'All spaces gone!';
    if (left === 1 && !forced) this.timer = Math.min(this.timer, LAST_SPACE_T);
    if (!left) { this.scrFill = this.scrT; this.after(() => this.resolve(), 600); }
    else if (!forced && this.state === 'scramble') this.reseat();
  }
  // Steals cascade: after one, a free space can end up stranded far from everyone still driving while they have nothing in
  // reach (a guaranteed timeout and a mass elimination). Then that space "moves": a resident pulls out somewhere fair instead.
  reseat() {
    const W = this.world, un = this.cars.filter(c => c.state === 'drive'); if (!un.length || this.timer < 2.5) return;
    const memo = new Map(), rd = (c, b) => { const k = c.name + ':' + b.id; let v = memo.get(k); if (v === undefined) { const r = W.route(W.project(c.x, c.y), c.h, b.e, b.s); v = r ? r.cost : 1e9; memo.set(k, v); } return v; };
    const free = this.bays.filter(b => !b.taken), R = 55;
    const far = un.filter(c => free.every(b => rd(c, b) > R || (b.reservedFor && b.reservedFor !== c)));
    const orphan = free.find(b => !b.reservedFor && !b.blockedByBin && un.every(c => rd(c, b) > R));
    if (!far.length || !orphan) return;
    let best = null, bs = 1e9;
    for (const s of W.slots) {
      if (W.blocked.has(s.e.i) || this.bays.some(b => b.id === s.id || Math.hypot(b.x - s.x, b.y - s.y) < 13) || this.cars.some(c => Math.hypot(c.x - s.x, c.y - s.y) < 12) || !this.events.slotClear(s)) continue;
      if (far.every(c => Math.abs(c.x - s.x) + Math.abs(c.y - s.y) > 90)) continue;
      const ds = far.map(c => rd(c, s)); if (Math.min(...ds) > 50) continue;
      const sc = Math.max(...ds.map(d => Math.abs(d - SPACE_IDEAL))) + (Math.max(...ds) - Math.min(...ds)) * 1.2 + Math.random() * 6;
      if (sc < bs) { bs = sc; best = s; }
    }
    if (!best) return;
    const nb = { ...best, slot: best, taken: null }, i = this.bays.indexOf(orphan);
    this.bays[i] = nb; this.stats.reseats = (this.stats.reseats || 0) + 1;
    this.residents.setOpen(new Set(this.bays.map(b => b.id)));
    this.fx.poof(orphan.x, orphan.y, 1.6, 0xffffff, 10); this.fx.poof(nb.x, nb.y, 2.2, 0xffffff, 16); this.fx.poof(nb.x, nb.y, 1.2, 0x36ff8f, 10);
    this.showBays();
    if (this.player?.state === 'drive' && Math.hypot(this.player.x - nb.x, this.player.y - nb.y) < 70) this.juice.pop(nb.x, nb.y, 'SPACE!', 'big', 2.5, 1.2);
    for (const c of un) if (c.ai && (c.ai.target === orphan || far.includes(c))) { c.ai.pickCd = 0; this.aiPick(c); }
  }
  playerParked(c, b, o) {
    if (!o.forced) this._parkedAt = performance.now();
    this._parkReal = performance.now(); // the camera holds on you for CINE_HOLD before cutting to the fight
    this.timer = Math.min(this.timer, PARKED_CLAMP_T); // issue 3: never wait long once you're in
    const lines = [], styles = [];
    const add = (key, name, pts) => { lines.push([name, pts]); styles.push(key); };
    if (o.forced) add('squeeze', 'SQUEEZED IN', 50);
    else {
      add('snap', 'SNAP PARK!', 100);
      if (o.slide) add('handbrake', 'HANDBRAKE PARK', 300);
      if (o.rev) add('reverse', 'REVERSE PARK', 200);
      if (o.victim) add('stolen', 'STOLEN!', 250);
      if (o.last) add('last', 'LAST SPACE!', 400);
      if (o.firstIn) add('first', 'FIRST IN!', 150);
      if (o.spd > 5.5) add('speed', 'HOT ENTRY', Math.round(o.spd * 2) * 10);
    }
    const pts = lines.reduce((s, l) => s + l[1], 0);
    this.addScore(pts, null, null, '', '', 'parks'); // the style stack shows the points
    this.juice.styles(lines);
    lines.forEach((_, i) => this.after(() => this.audio.sfx('style_bonus', { vol: .6, rate: 1 + i * .12 }), 150 + i * 220));
    this.audio.sfx('park_ding');
    this.audio.say(o.slide && !o.forced ? 'handbrake_park' : o.victim ? 'stolen' : 'player_parked', { priority: 2 });
    this.setPhase('PARKED ✓', 'park'); this.audio.engineSet(0, false);
    if (o.victim) { this.juice.bubble(o.victim, rivalLine(o.victim.name, 'stolen')); this.stats.steals++; pev('steal'); }
    this.stats.parks++; this.stats.styles += Math.max(0, styles.length - 1);
    pev('park', { styles, points: pts, round: this.round });
    if (!o.forced) { $('bFF').classList.remove('hidden'); $('hint').style.opacity = 0; }
  }
  updateParking(c, dt) {
    c.parkT = Math.min(1, c.parkT + dt / (c.parkDur || SNAP_T));
    const u = c.parkT - 1, k = 1 + 2.3 * u * u * u + 1.3 * u * u; // ease-out-back: slides in with a little overshoot
    c.x = c.from.x + (c.bay.x - c.from.x) * k; c.y = c.from.y + (c.bay.y - c.from.y) * k; c.h = c.from.h + wrap(c.toH - c.from.h) * k;
    if (c.parkT >= 1) {
      c.state = 'parked'; c.x = c.bay.x; c.y = c.bay.y; c.h = c.toH; c.jump = .4; // suspension bounce
      const mine = c === this.player, d = this.distToPlayer(c);
      this.fx.snap(c.x, c.y, mine);
      this.audio.sfx('snap_park', { vol: mine ? 1 : Math.max(.1, .5 - d / 100) });
      if (mine) this.shake = Math.max(this.shake || 0, .35);
      this.renderRivals();
    }
  }
  resolve() {
    if (this.state !== 'scramble') return;
    // time's up: no free pass. Only cars right next to a free space (GRACE_R) squeeze in; everyone else still driving is out
    const free = () => this.bays.filter(b => !b.taken), un = () => this.cars.filter(c => c.state === 'drive');
    let forced = 0; const grace = [];
    for (const b of free()) for (const c of un()) { const d = Math.hypot(c.x - b.x, c.y - b.y); if (d <= GRACE_R) grace.push([d, b, c]); }
    grace.sort((a, b) => a[0] - b[0]);
    for (const [, b, c] of grace) if (!b.taken && c.state === 'drive' && !(b.reservedFor && b.reservedFor !== c)) { this.claim(c, b, true); forced++; }
    // never end with nobody left: if not a single car got in, the one nearest a space squeaks it
    if (!this.cars.some(c => c.state === 'parked' || c.state === 'parking')) {
      let best = null;
      for (const b of free()) for (const c of un()) { const d = Math.hypot(c.x - b.x, c.y - b.y); if (!best || d < best[0]) best = [d, b, c]; }
      if (best) { best[1].reservedFor = null; this.claim(best[2], best[1], true); forced++; }
    }
    this.metrics.scr = this.metrics.scr || [];
    if (this.metrics.scr.length > 200) this.metrics.scr.shift();
    this.metrics.scr.push({ r: this.round, sim: +this.scrT.toFixed(1), real: +((performance.now() - this.scrReal) / 1000).toFixed(1), forced, timeout: this.timer <= 0, pState: this.player?.state });
    this.events.endRound(); // unblock streets, clear AI flags (potholes stay)
    this.state = 'resolve';
    if (this._parkedAt) { this.metrics.parkToResolve.push((performance.now() - this._parkedAt) / 1000); this._parkedAt = 0; }
    this.metrics.rounds++;
    $('bFF').classList.add('hidden');
    const losers = this.cars.filter(c => c.state === 'drive');
    for (const c of losers) {
      c.state = 'out'; c.outT = 0; c.ai && (c.ai.target = null); c.item = null; c.swing = null; c.ghostT = 0; this.fx.poof(c.x, c.y, 2, 0xffffff, 20);
      if (!c.isPlayer) this.juice.bubble(c, rivalLine(c.name, 'out'), 2.4);
    }
    this._loser = losers.find(c => !c.isPlayer) || null;
    if (losers.length) this.audio.sfx('eliminated');
    this.renderRivals();
    const pOut = losers.includes(this.player);
    if (pOut) {
      this.audio.engineSet(0, false); this.updateItemBtn();
      this.banner('NO SPACE!<small>Off to the Park &amp; Ride</small>', 'red', 2.6); this.setPhase('YOU\'RE OUT', 'out');
      this.after(() => this.audio.say('player_out', { priority: 3 }), 400);
      this.stats.place = this.alive().length + 1;
      pev('eliminated', { round: this.round });
    } else if (losers.length) {
      const names = losers.map(c => c.name).join(' & ');
      this.banner(`${names.toUpperCase()}<small>${losers.length > 1 ? 'are' : 'is'} off to the Park &amp; Ride</small>`, 'red', 1.6);
      this.after(() => this.audio.say('rival_out', { priority: 2 }), 300);
    }
    if (!pOut && this.player && this.player.state !== 'out' && !this.watching) {
      this.stats.rounds++; this.addScore(SURVIVE_PTS + SURVIVE_STEP * (this.round - 1), this.player.x, this.player.y, 'SURVIVED', '', 'survive');
      pev('round_survived', { round: this.round });
    }
    const alive = this.alive();
    this.after(() => {
      if (this.state !== 'resolve') return;
      if (pOut && !this.watching) { this.endGame(false); return; }
      if (alive.length <= 1) { this.finish(alive[0]); return; }
      this.nextRound();
    }, pOut && !this.watching ? OUT_HOLD : RESOLVE_HOLD);
  }
  finish(winner) {
    this.state = 'over';
    const won = winner && winner.isPlayer;
    if (won) {
      this.audio.playMusic(this.audio.track('win', 0), { vol: .85 }); this.audio.sfx('crowd_cheer');
      this.after(() => this.audio.say('win', { priority: 3 }), 900);
      this.fx.confetti(winner.x, winner.y);
      store.set('wins', store.get('wins', 0) + 1);
      this.stats.place = 1; this.addScore(WIN_PTS, winner.x, winner.y, 'WINNER!', 'big', 'win');
    }
    this.after(() => this.endGame(won, winner), won ? 2600 : 800);
  }
  gameOver(won, winner) {
    this.state = 'over';
    if (!won && !winner) { this.after(() => this.audio.say('game_over', { interrupt: false }), 2500); this.audio.playMusic(this.audio.track('lose', 0), { vol: .8 }); }
    // ---- results (Agent P): bank the game with progress (idempotent per game) and animate the results
    const n = this.cars.length, place = won ? 1 : this.stats.place || 1;
    const summary = progress.event('game_end', { gid: this.gen, won: !!won, round: this.round, place, score: this.score, coins: this.coinsThisGame, breakdown: { ...this.pts }, carId: PLAYER_CARS[this.pickIdx]?.id, stats: { ...this.stats } });
    if (summary) this.meta.showResults(summary, { won, winner, place, n });
    $('bWatch').classList.toggle('hidden', !!(won || winner) || this.alive().length < 2);
    this.show('result');
    if (won || winner) { $('hud').classList.add('hidden'); }
  }
  updateOut(c, dt) {
    if (!c.root.visible) return;
    c.outT += dt;
    if (c.outT < .8) { c.root.position.y = Math.sin(c.outT * 4) * .3; return; }
    const k = c.outT - .8; // yeet to the Park & Ride
    c.root.position.y = k * k * 14; c.root.rotation.y += dt * 6; c.tilt.rotation.x += dt * 3;
    if (k > 2.5) { c.root.visible = false; c.label.visible = false; }
  }
  updateBin(dt) {
    const b = this.bin; b.t += dt;
    if (!b.fly) for (const c of this.cars) {
      if (c.state !== 'drive') continue;
      for (const q of c.circles()) {
        const d = Math.hypot(q.x - b.x, q.y - b.y);
        if (d < q.r + .5 && Math.hypot(c.vx, c.vy) > 1.2) {
          b.fly = true; const sp = Math.hypot(c.vx, c.vy);
          b.vx = c.vx * 1.3 + (b.x - q.x) * 2; b.vy = c.vy * 1.3 + (b.y - q.y) * 2; b.vz = 5 + sp * .4;
          this.audio.sfx('bin_crash'); this.fx.poof(b.x, b.y, .8, 0x7a6a50, 14);
          if (b.bay) { b.bay.blockedByBin = false; b.bay = null; this.showBays(); if (this.state === 'scramble') this.juice.pop(b.x, b.y, 'BIN BOWLED!', 'hit', 3, 1.1); }
          if (c.isPlayer && Math.random() < .5) this.audio.say('bump', { interrupt: false });
          break;
        } else if (d < q.r + .5) { const n = (q.r + .5 - d) / (d || 1); b.x += (b.x - q.x) * n; b.y += (b.y - q.y) * n; }
      }
    }
    if (b.fly) {
      b.vz -= 20 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.rot += dt * 9;
      if (b.z < 0) { b.z = 0; b.vz = -b.vz * .35; b.vx *= .6; b.vy *= .6; }
      if (b.t > 0 && Math.hypot(b.vx, b.vy) < .3 && b.z === 0) b.settled = (b.settled || 0) + dt;
      if (b.settled > 2) { this.fx.poof(b.x, b.y, .8, 0xffffff, 8); this.scene.remove(b.obj); this.bin = null; return; }
    }
    b.obj.position.set(b.x, b.z, -b.y); b.obj.rotation.set(b.fly ? b.rot : 0, b.bay ? b.bay.h + Math.PI / 2 : b.rot * .3, b.fly ? b.rot * .5 : 0);
  }

  collide(dt) {
    const W = this.world, cars = this.cars.filter(c => c.state === 'drive' || c.state === 'parked' || c.state === 'parking');
    this.events.addNpcs(cars); // school-run Range Rovers
    const evs = this.events.statics; // event props: dog walker, ducks, bin lorry, camera van, ambulance
    for (const c of cars) {
      if (c.state !== 'drive') continue;
      let fx = c.circles();
      for (const q of fx) {
        // kerbs / barriers
        const d = W.sd(q.x, q.y);
        if (d < q.r) {
          const [gx, gy] = W.sdGrad(q.x, q.y), gl = Math.hypot(gx, gy) || 1, nx = gx / gl, ny = gy / gl, pen = q.r - d;
          c.x += nx * pen; c.y += ny * pen;
          const vn = c.vx * nx + c.vy * ny; if (vn < 0) { c.vx -= vn * nx * 1.25; c.vy -= vn * ny * 1.25; this.impact(c, null, -vn, q.x - nx * q.r, q.y - ny * q.r); }
        }
        // resident cars & van
        const statics = this.residents.near(q.x, q.y); if (this.van) statics.push(...this.van.circles);
        for (const o of statics) {
          const dx = q.x - o.x, dy = q.y - o.y, dd = Math.hypot(dx, dy), m = q.r + o.r;
          if (dd < m && dd > 1e-4) {
            const nx = dx / dd, ny = dy / dd, pen = m - dd; c.x += nx * pen; c.y += ny * pen;
            const vn = c.vx * nx + c.vy * ny; if (vn < 0) { c.vx -= vn * nx * 1.4; c.vy -= vn * ny * 1.4; this.impact(c, o.a ? o : 'static', -vn, o.x + nx * o.r, o.y + ny * o.r); }
          }
        }
        for (let k = 0; k < evs.length; k++) {
          const o = evs[k], dx = q.x - o.x, dy = q.y - o.y, m = q.r + o.r; if (dx > m || dx < -m || dy > m || dy < -m) continue;
          const dd = Math.hypot(dx, dy); if (dd >= m || dd < 1e-4) continue;
          const nx = dx / dd, ny = dy / dd, pen = m - dd; c.x += nx * pen; c.y += ny * pen;
          const vn = c.vx * nx + c.vy * ny;
          if (vn < 0) { c.vx -= vn * nx * 1.5; c.vy -= vn * ny * 1.5; if (!o.kind) this.impact(c, 'static', -vn, o.x + nx * o.r, o.y + ny * o.r); }
          if (o.kind) this.events.touch(c, o, -vn); // dog walker / ducks: bark, quack, penalty
        }
      }
    }
    // car vs car
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      if (Math.abs(a.x - b.x) > 7 || Math.abs(a.y - b.y) > 7) continue;
      if ((a.ghostT > 0 && a.ghostWith === b) || (b.ghostT > 0 && b.ghostWith === a)) continue; // wedged: ghosting through
      const ma = a.state === 'drive' ? a.mass * (a.immuneT > 0 ? 5 : 1) : 1e3, mb = b.state === 'drive' ? b.mass * (b.immuneT > 0 ? 5 : 1) : 1e3; // permit: rivals bounce off
      if (ma >= 1e3 && mb >= 1e3) continue;
      for (const p of a.circles()) for (const q of b.circles()) {
        const dx = p.x - q.x, dy = p.y - q.y, dd = Math.hypot(dx, dy), m = p.r + q.r;
        if (dd >= m || dd < 1e-4) continue;
        const nx = dx / dd, ny = dy / dd, pen = m - dd, wa = mb / (ma + mb), wb = ma / (ma + mb);
        if (ma < 1e3) { a.x += nx * pen * wa; a.y += ny * pen * wa; }
        if (mb < 1e3) { b.x -= nx * pen * wb; b.y -= ny * pen * wb; }
        const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rv < 0) {
          const jimp = -(1.6) * rv / (1 / ma + 1 / mb) + (rv < -1.5 ? 1.2 / (1 / ma + 1 / mb) : 0); // bumper cars: bouncy, never sticky
          if (ma < 1e3) { a.vx += jimp * nx / ma; a.vy += jimp * ny / ma; }
          if (mb < 1e3) { b.vx -= jimp * nx / mb; b.vy -= jimp * ny / mb; }
          this.impact(a, b, -rv, (p.x + q.x) / 2, (p.y + q.y) / 2);
        }
      }
    }
  }
  // Two driving cars stuck together (both under 1 m/s for 0.8 s, nose to nose) ghost through each other: at least 0.5 s,
  // longer while they still overlap (max 2.5 s). The AI ignores its ghost partner in its "car in front" check.
  unwedge(dt) {
    const W = this._wedge ||= new Map(), cars = this.cars, seen = this._wseen ||= new Set(); seen.clear();
    for (const c of cars) {
      if (!(c.ghostT > 0)) continue;
      c.ghostT -= dt; c.ghostTot += dt; const o = c.ghostWith;
      if (o && c.ghostTot < 2.5 && c.state === 'drive' && o.state === 'drive' && Math.hypot(o.x - c.x, o.y - c.y) < (o.L + c.L) / 2 + .2) c.ghostT = Math.max(c.ghostT, .12);
      if (c.ghostT <= 0) { c.ghostT = 0; c.ghostWith = null; }
    }
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i]; if (a.state !== 'drive' || a.ghostT > 0) continue;
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j]; if (b.state !== 'drive' || b.ghostT > 0) continue;
        const dx = b.x - a.x, dy = b.y - a.y; if (Math.abs(dx) > 8 || Math.abs(dy) > 8) continue;
        if (Math.hypot(dx, dy) > (a.L + b.L) / 2 + 1.2 || Math.abs(a.speed) > 1 || Math.abs(b.speed) > 1 || (a.holdT > 0 && b.holdT > 0)) continue;
        const k = i * 64 + j; seen.add(k); const t = (W.get(k) || 0) + dt;
        if (t > .8) { W.delete(k); a.ghostT = b.ghostT = .5; a.ghostTot = b.ghostTot = 0; a.ghostWith = b; b.ghostWith = a; if (this.stats) this.stats.ghosts = (this.stats.ghosts || 0) + 1; }
        else W.set(k, t);
      }
    }
    for (const k of W.keys()) if (!seen.has(k)) W.delete(k);
  }
  impact(c, other, speed, x, y) {
    if (speed < 2.5) return;
    const now = performance.now(); if (c._lastHit && now - c._lastHit < 250) return; c._lastHit = now;
    const P = this.player, involved = c === P || other === P;
    const d = P ? Math.hypot(x - P.x, y - P.y) : 40;
    this.audio.sfx('crash', { vol: Math.min(1, speed / 10) * (involved ? 1 : Math.max(0, .8 - d / 60)) });
    this.fx.sparks(x, y, Math.min(20, 4 + speed * 1.5));
    if (other && other.a && speed > 4) this.residentAlarm(other.a, c === P); // whack a resident's car: alarm!
    if (other instanceof Car && speed > 3) { if (other.jump === undefined || other.jump <= 0) other.jump = Math.min(.4, speed / 22); }
    if (involved) {
      this.shake = Math.min(1, (this.shake || 0) + speed / 12);
      if (speed > 4) { if (this.stats) { this.stats.bumps++; pev('bump'); } if (!this._bumpLine || now - this._bumpLine > 9000) { this._bumpLine = now; this.audio.say('bump', { interrupt: false, priority: 1 }); } }
      if (other && other.ai && Math.random() < .5) this.honk(other);
    }
    if (c.jump === undefined || c.jump <= 0) c.jump = Math.min(.4, speed / 25);
  }

  // ------------------------------------------------------------------ v2 fun: score, coins, items, drift, fast-forward
  resetFun() {
    this.toys?.clear(); this.juice?.clear(); this.flying = []; this.stopFF(); this.slowT = 0; this.rollT = 0; this._speedOn = false;
    $('speedlines').classList.remove('on'); $('skipHint').classList.add('hidden'); $('styleStack').classList.add('hidden');
    this.introSkip = false;
  }
  resetRound() { // between rounds: tidy up items in flight, cones, clamps; keep held items
    for (const f of this.flying || []) this.toys.freeClamp(f.m);
    this.flying = [];
    for (const q of this.toys.cones) { q.on = false; q.o.visible = false; }
    for (const c of this.cars) { if (c.clampObj) { this.toys.freeClamp(c.clampObj); c.clampObj = null; } }
    this.toys.alarms.length = 0;
    this.stopFF(); this._parkedAt = 0; this.playerTarget = null; this.slowT = 0; this._cfBay = null; this._parkReal = 0; this._loser = null;
    if (this._cfs) this._cfs.on = false;
  }
  distToPlayer(c) { const P = this.player; return P && P.state !== 'out' ? Math.hypot(c.x - P.x, c.y - P.y) : 40; }
  // cat: where the points came from, for the results breakdown (parks | survive | win | coins | stunts | fines)
  addScore(n, x, y, label = '', cls = '', cat = null) {
    if (!this.player || !this.stats) return;
    this.score = Math.max(0, (this.score || 0) + n);
    if (this.pts) { const k = cat || (n < 0 ? 'fines' : 'stunts'); this.pts[k] = (this.pts[k] || 0) + n; }
    if (x != null) this.juice.pop(x, y, label ? `${label} ${n > 0 ? '+' : ''}${n}` : `${n > 0 ? '+' : ''}${n}`, cls || (n < 0 ? 'neg' : ''));
  }
  coinTick(dt) {
    this.comboT += dt;
    if (this.combo && this.comboT > 1.5) { this.combo = 0; this._lastMult = 1; $('combo').classList.add('hidden'); }
    const P = this.player; if (!P || P.state !== 'drive' || !this.toys.cn) return;
    const got = this.toys.collectCoins(P.x + Math.cos(P.h) * .9, P.y + Math.sin(P.h) * .9, 2.4);
    if (!got) return;
    this.combo += got; this.comboT = 0; this.stats.bestCombo = Math.max(this.stats.bestCombo, this.combo);
    const mult = Math.min(5, 1 + Math.floor((this.combo - 1) / 5));
    const em = this.events.coinMul; // market day: coins worth double
    this.coinsThisGame += got * em; this.stats.coins += got;
    this.addScore(COIN_PTS * mult * got * em, this.toys.lastX, this.toys.lastY, '', 'coin', 'coins'); // coins are the wallet, not the score
    this.fx.sparkle(this.toys.lastX, this.toys.lastY);
    this.audio.sfx('coin', { vol: .7, rate: 1 + Math.min(.7, this.combo * .035) });
    $('coinsLbl').textContent = '£' + this.coinsThisGame;
    pev('coin', { n: got, total: this.coinsThisGame });
    if (mult > (this._lastMult || 1)) {
      this.audio.sfx('combo_up', { vol: .7, rate: 1 + mult * .08 });
      if (mult >= 3 && (!this._comboSaid || performance.now() - this._comboSaid > 15000)) { this._comboSaid = performance.now(); this.audio.say('combo', { interrupt: false }); }
    }
    this._lastMult = mult;
    if (this.combo >= 3) { const el = $('combo'); el.textContent = `${this.combo} COIN COMBO${mult > 1 ? ' ×' + mult : ''}`; el.classList.remove('hidden'); }
  }
  boxTick() {
    for (const c of this.cars) {
      if (c.state !== 'drive' || c.item || (c === this.player && this.rollT > 0)) continue;
      if (this.toys.takeBox(c.x, c.y, c === this.player ? 2.7 : 2.9) < 0) continue;
      // rubber band: trailing cars in the final rounds get the nastier items more often
      const it = ITEM_KEYS[Math.floor(Math.random() * ITEM_KEYS.length)];
      this.giveItem(c, it);
    }
  }
  giveItem(c, it) {
    if (!c) return;
    c.item = it; c.itemHold = 0; c.itemCd = 0;
    this.fx.poof(c.x, c.y, 1, 0x7fc4ff, 10);
    if (c === this.player) {
      this.audio.sfx('pickup'); this.stats.pickups++; pev('pickup', { item: it });
      this.rollT = .7; this._rollI = 0; this._rollTick = 0; $('bItem').classList.add('roll');
    } else if (this.distToPlayer(c) < 30) this.audio.sfx('pickup', { vol: .35 });
  }
  updateItemBtn() {
    const b = $('bItem'), it = this.player && this.player.state !== 'out' ? this.player.item : null;
    b.classList.remove('roll'); b.classList.toggle('has', !!it);
    b.querySelector('.ic').textContent = it ? ITEMS[it].icon : '';
    b.querySelector('.lb').textContent = it ? ITEMS[it].name : 'HONK';
  }
  itemOrHonk() {
    if (!this.playing()) return;
    const P = this.player;
    if (P.item && !(this.rollT > 0) && P.state === 'drive' && (this.state === 'music' || this.state === 'scramble')) this.useItem(P);
    else this.honk(P);
  }
  djItem(it, mine) {
    const now = performance.now(); if (now - (this._djItemT || 0) < (mine ? 3000 : 8000)) return;
    this._djItemT = now; this.audio.say('item_' + it, { interrupt: false, priority: 1 });
  }
  useItem(c) {
    const it = c.item; if (!it) return; c.item = null; c.itemHold = 0;
    const mine = c === this.player, d = this.distToPlayer(c);
    if (mine) { this.stats.items++; this.updateItemBtn(); }
    if (mine || (d < 45 && Math.random() < .5)) this.djItem(it, mine);
    if (it === 'espresso') {
      c.boostT = 2.5; c.boostMul = 1.6; c.ai && (c.ai.react = 0);
      this.audio.sfx('espresso_boost', { vol: mine ? 1 : Math.max(0, .6 - d / 70) });
      this.fx.poof(c.x - Math.cos(c.h) * c.L / 2, c.y - Math.sin(c.h) * c.L / 2, .8, 0x8a5a2b, 10);
      if (mine) this.juice.pop(c.x, c.y, 'DOUBLE ESPRESSO!', 'turbo', 3.5, 1.2);
    } else if (it === 'clamp') this.fireClamp(c);
    else if (it === 'alarm') this.blastAlarm(c);
    else if (it === 'cones') this.dropCones(c);
  }
  clampTarget(c, cone, maxD = 40) {
    const P = this.player; // WhatsApp: hunting rivals aim at you if you're anywhere near
    if (c.huntT > 0 && P && P !== c && P.state === 'drive' && !(P.clampT > 0) && Math.hypot(P.x - c.x, P.y - c.y) < maxD) return P;
    let best = null, bd = maxD; const fx = Math.cos(c.h), fy = Math.sin(c.h);
    for (const o of this.cars) {
      if (o === c || o.state !== 'drive' || o.clampT > 0) continue;
      const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy); if (d > bd || d < .1) continue;
      if (cone && (dx * fx + dy * fy) / d < .78) continue; // ~40 degree cone ahead
      bd = d; best = o;
    }
    return best;
  }
  fireClamp(c) {
    const tgt = this.clampTarget(c, true) || this.clampTarget(c, false, 22), m = this.toys.clampMesh(); if (!m) return;
    this.flying.push({ m, src: c, tgt, t: 0, x: c.x, y: c.y, fx: Math.cos(c.h), fy: Math.sin(c.h) });
    this.audio.sfx('whoosh', { vol: c === this.player ? .9 : Math.max(0, .5 - this.distToPlayer(c) / 80), rate: 1.4 });
  }
  updateFlying(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i]; f.t += dt;
      if (f.tgt && f.tgt.state !== 'drive') f.tgt = null;
      if (f.tgt) {
        const dx = f.tgt.x - f.x, dy = f.tgt.y - f.y, d = Math.hypot(dx, dy), step = 36 * dt;
        if (d < 1.8 || f.t > 1.8) { this.applyClamp(f.tgt, f.src, f.m); this.flying.splice(i, 1); continue; }
        f.x += dx / d * Math.min(step, d); f.y += dy / d * Math.min(step, d);
      } else {
        f.x += f.fx * 30 * dt; f.y += f.fy * 30 * dt;
        if (f.t > .8) { this.fx.poof(f.x, f.y, .6, 0xffd400, 8); this.toys.freeClamp(f.m); this.flying.splice(i, 1); continue; }
      }
      f.m.m.position.set(f.x, 1.3 + Math.sin(Math.min(1, f.t / .7) * Math.PI) * 2.4, -f.y); f.m.m.rotation.set(f.t * 13, f.t * 9, 0);
    }
  }
  applyClamp(o, src, m) {
    if (o.immuneT > 0) { this.toys.freeClamp(m); this.fx.sparks(o.x, o.y, 10); this.juice.pop(o.x, o.y, 'PERMIT HOLDER!', 'turbo', 3, 1); return; } // residents' permit
    if (o.clampObj) this.toys.freeClamp(o.clampObj);
    o.clampT = 3; o.clampObj = m; o.vx *= .1; o.vy *= .1; o.jump = .4; o.drift = false; o.driftT = 0; o.boostT = 0;
    const d = this.distToPlayer(o);
    this.audio.sfx('clamp', { vol: o.isPlayer || src === this.player ? 1 : Math.max(.1, .6 - d / 80) });
    this.fx.sparks(o.x, o.y, 14);
    if (o === this.player) {
      this.banner('CLAMPED!', 'red', 1.3); this.audio.say('player_clamped', { priority: 2 }); this.shake = 1; this.noteRival('clamped', src); // UI
      this.juice.bubble(src, rivalLine(src.name, 'steal'), 1.8);
    } else this.juice.bubble(o, rivalLine(o.name, 'clamped'));
    if (src === this.player) { this.addScore(HIT_PTS.clamp, o.x, o.y, 'CLAMPED!', 'hit'); pev('item_hit', { item: 'clamp' }); this.stats.itemHits++; }
  }
  blastAlarm(c) {
    const mine = c === this.player;
    this.toys.ring(c.x, c.y); this.fx.poof(c.x, c.y, 2, 0xfff0a0, 16);
    this.audio.sfx('car_alarm', { vol: mine ? .9 : Math.max(0, .6 - this.distToPlayer(c) / 70) });
    if (mine || this.distToPlayer(c) < 14) this.shake = Math.max(this.shake || 0, .6);
    for (const o of this.cars) {
      if (o === c || o.state !== 'drive' || o.immuneT > 0) continue;
      const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy); if (d > 10 || d < .01) continue;
      const k = 1 - d / 10, nx = dx / d, ny = dy / d;
      o.vx += nx * (5 + 11 * k); o.vy += ny * (5 + 11 * k); o.jump = .4;
      this.spinOut(o, .6 + k * .5);
      if (o === this.player) this.shake = 1; else if (Math.random() < .6) this.juice.bubble(o, rivalLine(o.name, 'hit'), 1.8);
      if (mine) { this.addScore(HIT_PTS.alarm, o.x, o.y, 'BLASTED!', 'hit'); pev('item_hit', { item: 'alarm' }); this.stats.itemHits++; }
    }
    let n = 0;
    for (const a of this.residents.assign) {
      if (a.open || n >= 6) continue;
      if (Math.abs(a.sl.x - c.x) > 14 || Math.abs(a.sl.y - c.y) > 14 || Math.hypot(a.sl.x - c.x, a.sl.y - c.y) > 14) continue;
      if (this.residentAlarm(a, mine, false)) n++;
    }
    if (mine && n) this.addScore(HIT_PTS.resAlarm * n, c.x, c.y, n > 1 ? `${n} CAR ALARMS!` : 'CAR ALARM!', 'hit');
  }
  residentAlarm(a, byPlayer, pop = true) {
    const sx = a.sl.x + Math.cos(a.sl.h) * a.shift, sy = a.sl.y + Math.sin(a.sl.h) * a.shift;
    if (!this.toys.startAlarm(sx, sy, a.h, a.L, a.W, 3.2, a)) return false;
    const now = performance.now();
    if (!this._alarmSfx || now - this._alarmSfx > 600) { this._alarmSfx = now; this.audio.sfx('car_alarm', { vol: byPlayer ? .6 : Math.max(0, .45 - Math.hypot(sx - (this.player?.x ?? 1e4), sy - (this.player?.y ?? 1e4)) / 80) }); }
    if (byPlayer) { this.stats.alarms++; pev('alarm'); if (pop) this.addScore(HIT_PTS.resAlarm, sx, sy, 'CAR ALARM!', 'hit'); }
    return true;
  }
  dropCones(c) {
    const fx = Math.cos(c.h), fy = Math.sin(c.h), back = c.L / 2 + 1.3;
    for (let k = 0; k < 3; k++) {
      const lat = (k - 1) * 1.3, bk = back + (k === 1 ? 1.1 : 0), q = this.toys.cone();
      Object.assign(q, { x: c.x - fx * bk - fy * lat, y: c.y - fy * bk + fx * lat, z: 1.3, vx: c.vx * .25, vy: c.vy * .25, vz: 1.5, rot: 0, fly: false, drop: true, age: 0, owner: c, immune: 1.2 });
    }
    this.audio.sfx('cone_hit', { vol: c === this.player ? .6 : Math.max(0, .4 - this.distToPlayer(c) / 70), rate: .8 });
  }
  updateCones(dt) {
    for (const q of this.toys.cones) {
      if (!q.on) continue;
      q.age += dt; q.immune -= dt;
      if (q.drop || q.fly) {
        q.vz -= 20 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt; if (q.fly) q.rot += dt * 10;
        if (q.z <= 0) { q.z = 0; if (q.fly && Math.abs(q.vz) > 2.5) { q.vz = -q.vz * .35; q.vx *= .6; q.vy *= .6; } else { q.vz = 0; q.drop = false; q.vx = q.vy = 0; } }
      }
      if ((q.fly && q.age > q.flyEnd) || q.age > 30) { if (!q.fly) this.fx.poof(q.x, q.y, .5, 0xffffff, 5); q.on = false; q.o.visible = false; continue; }
      if (!q.fly) for (const c of this.cars) {
        if (c.state !== 'drive' || (c === q.owner && q.immune > 0)) continue;
        const dx = q.x - c.x, dy = q.y - c.y; if (dx > 4 || dx < -4 || dy > 4 || dy < -4) continue;
        const fx = Math.cos(c.h), fy = Math.sin(c.h), lo = Math.max(-c.L / 2, Math.min(c.L / 2, dx * fx + dy * fy)), px = dx - fx * lo, py = dy - fy * lo, r = c.W / 2 + .45;
        if (px * px + py * py < r * r) { this.coneHit(q, c); break; }
      }
      q.o.position.set(q.x, q.z, -q.y); q.o.rotation.set(q.fly ? q.rot : 0, q.rot * .3, q.fly ? q.rot * .6 : 0);
    }
  }
  coneHit(q, c) {
    const sp = Math.hypot(c.vx, c.vy);
    q.fly = true; q.flyEnd = q.age + 1.6; q.vx = c.vx * 1.2 + (q.x - c.x) * 2; q.vy = c.vy * 1.2 + (q.y - c.y) * 2; q.vz = 6 + sp * .4;
    if (!(c.immuneT > 0)) { c.vx *= .55; c.vy *= .55; } this.spinOut(c, .8);
    this.audio.sfx('cone_hit', { vol: c === this.player ? 1 : Math.max(0, .6 - this.distToPlayer(c) / 70) });
    this.fx.poof(q.x, q.y, .6, 0xff7a1a, 8);
    if (c === this.player) this.shake = Math.max(this.shake || 0, .7);
    else if (Math.random() < .5) this.juice.bubble(c, rivalLine(c.name, 'hit'), 1.8);
    if (q.owner === this.player && c !== this.player) { this.addScore(HIT_PTS.cones, c.x, c.y, 'CONED!', 'hit'); pev('item_hit', { item: 'cones' }); this.stats.itemHits++; }
  }
  spinOut(c, secs) {
    if (c.immuneT > 0) return; // residents' permit
    c.spinT = secs; c.spinV = (Math.random() < .5 ? -1 : 1) * (8 + Math.random() * 4); c.drift = false; c.driftT = 0;
    if (c.ai) c.ai.stuck = 0;
    this.audio.sfx('spin_out', { vol: c === this.player ? .8 : Math.max(0, .5 - this.distToPlayer(c) / 70) });
  }
  // simple AI item rules: turbo on straights to the target, clamp a rival near the same space, alarm when crowded, cones when followed
  aiItem(c, dt) {
    if (c.state !== 'drive' || c.clampT > 0 || c.spinT > 0) return;
    c.itemHold = (c.itemHold || 0) + dt; if (c.itemHold < (c.huntT > 0 ? .4 : 1.2)) return;
    if ((c.itemCd = (c.itemCd || 0) - dt) > 0) return; c.itemCd = this.aggro ? .25 : .5;
    const scr = this.state === 'scramble', ag = this.aggro, impatient = c.itemHold > (ag ? 5 : 10), tg = c.ai.target;
    let use = false;
    if (c.item === 'espresso') {
      if (scr && c.ai.mode === 'seek' && tg) use = Math.hypot(tg.x - c.x, tg.y - c.y) > 22 && Math.abs(c.yawRate) < .08 && c.speed > 4;
      else use = !scr && impatient && Math.abs(c.yawRate) < .06 && c.speed > 5;
    } else if (c.item === 'clamp') {
      const o = this.clampTarget(c, true, 40);
      if (o) use = scr ? (!tg || o.ai?.target === tg || Math.hypot(o.x - tg.x, o.y - tg.y) < 25 || ag || (o === this.player && Math.random() < .5)) : impatient || (ag && Math.random() < .3);
    } else if (c.item === 'alarm') {
      let n = 0;
      for (const o of this.cars) if (o !== c && o.state === 'drive' && Math.abs(o.x - c.x) < 9 && Math.abs(o.y - c.y) < 9 && Math.hypot(o.x - c.x, o.y - c.y) < 9) n++;
      use = n >= (ag || scr ? 1 : 2) || (impatient && n >= 1);
    } else if (c.item === 'cones') {
      const fx = Math.cos(c.h), fy = Math.sin(c.h);
      for (const o of this.cars) {
        if (o === c || o.state !== 'drive') continue;
        const dx = o.x - c.x, dy = o.y - c.y, d = Math.hypot(dx, dy);
        if (d < 16 && d > 3 && (dx * fx + dy * fy) / d < -.75) { use = true; break; }
      }
      if (!use && c.itemHold > (ag ? 8 : 16)) use = true;
    }
    if (use) this.useItem(c);
  }
  driftTick(c) {
    if (c.drift && c.driftT > .12) {
      const col = c.driftT > 1.1 ? 0xff8a1a : c.driftT > .45 ? 0x3fa9ff : 0xfff6d0, fx = Math.cos(c.h), fy = Math.sin(c.h), back = c.L * .33, side = c.W * .4;
      if (Math.random() < .8) { this.fx.driftSpark(c.x - fx * back - fy * side, c.y - fy * back + fx * side, col); this.fx.driftSpark(c.x - fx * back + fy * side, c.y - fy * back - fx * side, col); }
    }
    if (c.driftDone) {
      const s = c.driftDone; c.driftDone = 0;
      if (s >= .45) {
        const big = s >= 1.1, mul = big ? 1.4 : 1.25;
        c.boostMul = c.boostT > 0 ? Math.max(c.boostMul, mul) : mul; c.boostT = Math.max(c.boostT, big ? 1.1 : .6);
        this.audio.sfx('boost', { vol: .7, rate: big ? 1.1 : 1 });
        this.juice.pop(c.x, c.y, big ? 'SUPER MINI-TURBO!' : 'MINI-TURBO!', big ? 'turbo big' : 'turbo', 3, 1);
        this.addScore(DRIFT_PTS[big ? 1 : 0]); this.stats.drifts++;
        pev('drift', { secs: Math.round(s * 100) / 100 });
      }
    }
  }
  emitEnd(won, quit = false) {
    if (this._ended || !this.stats) return; this._ended = true;
    const place = won ? 1 : this.stats.place || this.alive().length + (this.player?.state === 'out' ? 1 : 0);
    pev('game_end', { gid: this.gen, won: !!won, quit, round: this.round, score: this.score, coins: this.coinsThisGame, breakdown: { ...this.pts }, carId: PLAYER_CARS[this.pickIdx]?.id, stats: { ...this.stats, place, secs: Math.round((performance.now() - this.stats.start) / 1000) } });
  }
  endGame(won, winner) { this.emitEnd(won); this.gameOver(won, winner); }
  startFF() {
    if (this.ff !== 1 || !['scramble', 'music'].includes(this.state)) return;
    // once you're in (or out), the rest of the scramble plays out in ~FF_REAL real seconds, however long is left
    this.ff = this.state === 'scramble' ? Math.max(FF_SCALE, Math.min(FF_MAX, this.timer / FF_REAL)) : FF_SCALE;
    $('ffBadge').textContent = `⏩ ${Math.round(this.ff)}×`; $('ffBadge').classList.remove('hidden'); $('bFF').classList.add('hidden');
    this.audio.sfx('fast_forward', { vol: .7 });
    if (this.state === 'scramble' && this._ffSaid++ % 3 === 0) this.audio.say('fast_forward', { interrupt: false, priority: 1 });
  }
  stopFF() { this.ff = 1; this.ffWait = 0; $('ffBadge').classList.add('hidden'); $('bFF').classList.add('hidden'); }
  // per-frame, real time (not scaled by fast-forward / slow-mo)
  realTick(dt) {
    if (this.slowT > 0) this.slowT -= dt;
    const P = this.player, st = this.state;
    const idle = st === 'scramble' && (!P || P.state !== 'drive' || this.watching), watchMusic = this.watching && st === 'music';
    if (idle || watchMusic) { this.ffWait += dt; if (this.ff === 1 && this.ffWait > (watchMusic ? .5 : FF_DELAY)) this.startFF(); }
    else if (this.ff !== 1 && st !== 'resolve') this.stopFF();
    this.juice.update(dt);
    // score tick-up
    if (this.scoreShown !== this.score) {
      const d = this.score - this.scoreShown, step = Math.min(Math.abs(d), Math.max(1, Math.ceil(Math.abs(d) * Math.min(1, dt * 7))));
      this.scoreShown += Math.sign(d) * step; $('score').textContent = this.scoreShown; this._sPulse = 1;
    }
    if (this._sPulse > 0) { this._sPulse = Math.max(0, this._sPulse - dt * 5); $('scoreBox').style.transform = `scale(${(1 + this._sPulse * .14).toFixed(3)})`; }
    // item roulette on the button
    if (this.rollT > 0) {
      this.rollT -= dt; this._rollTick -= dt;
      if (this._rollTick <= 0) { this._rollTick = .07; const k = ITEM_KEYS[this._rollI++ % ITEM_KEYS.length]; const b = $('bItem'); b.querySelector('.ic').textContent = ITEMS[k].icon; b.querySelector('.lb').textContent = '…'; }
      if (this.rollT <= 0) { this.updateItemBtn(); this.audio.sfx('item_ready', { vol: .8 }); }
    }
    const sp = !!(P && P.state === 'drive' && P.boostT > 0 && P.boostMul > 1.3);
    if (sp !== this._speedOn) { this._speedOn = sp; $('speedlines').classList.toggle('on', sp); }
  }
  // "last space" cinematic once you're parked: frame the empty spaces and the rivals nearest to them.
  // Holds on your own park for CINE_HOLD (the style stack), then cuts. During the resolve hold it stays on the fight.
  cineFocus() {
    if (this.state === 'resolve' && this._cfs?.on) return this._cfs;
    if (this.state !== 'scramble') return null;
    const P = this.player;
    if (P && P.state === 'drive' && !this.watching) return null;
    if (P && P.state !== 'out' && !this.watching) { if (!this._parkReal || (performance.now() - this._parkReal) / 1000 < CINE_HOLD) return null; }
    else if (this.ffWait < .9) return null;
    // the most contested free space = the one with a driving car closest to it; frame it and the rivals near it
    // (sticky: we stay on one space until it's taken, so the camera doesn't ping-pong)
    let fb = this._cfBay && !this._cfBay.taken && this.bays.includes(this._cfBay) ? this._cfBay : null, fd = 1e9;
    if (!fb) for (const b of this.bays) {
      if (b.taken) continue;
      if (!fb) fb = b;
      for (const c of this.cars) if (c.state === 'drive') { const d = Math.hypot(c.x - b.x, c.y - b.y); if (d < fd) { fd = d; fb = b; } }
    }
    if (!fb) return null;
    this._cfBay = fb;
    if (fd > 1e8) for (const c of this.cars) if (c.state === 'drive') fd = Math.min(fd, Math.hypot(c.x - fb.x, c.y - fb.y));
    let x0 = fb.x, x1 = fb.x, y0 = fb.y, y1 = fb.y;
    for (const c of this.cars) {
      if (c.state !== 'drive') continue;
      const d = Math.hypot(c.x - fb.x, c.y - fb.y); if (d > Math.max(30, fd + 8) || d > 75) continue;
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x); y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y);
    }
    const f = this._cf ||= {}; f.x = (x0 + x1) / 2; f.y = (y0 + y1) / 2; f.r = Math.max(x1 - x0, (y1 - y0) * (this.aspect || 1)) / 2;
    return f;
  }
  // camera height so that every point (dx, dy) relative to the look-at target is on screen with a margin
  fitH(pts, k) {
    const s2 = 1 + k * k, s = Math.sqrt(s2), tv = Math.tan(this.camera.fov * Math.PI / 360), th = tv * (this.aspect || 1);
    let H = 0;
    for (const [dx, dy] of pts) {
      H = Math.max(H, (s * Math.abs(dx) / (.74 * th) - k * dy) / s2, (Math.abs(dy) / ((dy > 0 ? .55 : .5) * tv) - k * dy) / s2);
    }
    return H;
  }

  // ------------------------------------------------------------------ camera & render
  updateCamera(dt, t) {
    let tx, ty, H;
    const portrait = this.aspect < 1, V = this._cv ||= { a: new THREE.Vector3(), b: new THREE.Vector3() };
    this.camPos ||= new THREE.Vector3();
    if (this.state === 'attract') {
      const c = this.attractCar; tx = c.x; ty = c.y; H = 30;
      const a = t * .07, R = 34;
      const target = V.a.set(tx, 0, -ty);
      this.camPos.lerp(V.b.set(tx + Math.cos(a) * R, H, -ty + Math.sin(a) * R), Math.min(1, dt * 2));
      this.camera.position.copy(this.camPos); this.camLook ||= target.clone(); this.camLook.lerp(target, Math.min(1, dt * 3)); this.camera.lookAt(this.camLook);
      return;
    }
    const P = this.player, st = this.state, k = portrait ? .45 : .62;
    let focus = P && P.state !== 'out' ? P : null;
    if (!focus && P && !this.watching && (st === 'resolve' || st === 'over')) focus = P; // stay with your car as it's sent to the Park & Ride
    if (!focus || this.watching) {
      if (!this.watchCar || this.watchCar.state === 'out') this.watchCar = this.alive().find(c => !c.isPlayer) || this.cars[0];
      focus = focus && !this.watching ? focus : this.watchCar;
    }
    const cine = this.cineFocus(); let rate = 4, hRate = 1.5;
    if (cine) { // parked: CUT to the fight for the last spaces (focus smoothed, but a big jump is a cut, never a long pan)
      const s = this._cfs ||= { x: cine.x, y: cine.y, r: cine.r, on: false };
      if (cine !== s) {
        if (!s.on || Math.hypot(cine.x - s.x, cine.y - s.y) > 30) { s.x = cine.x; s.y = cine.y; s.r = cine.r; s.on = true; }
        const kk = Math.min(1, dt * 5); s.x += (cine.x - s.x) * kk; s.y += (cine.y - s.y) * kk; s.r += (cine.r - s.r) * kk;
      }
      tx = s.x; ty = s.y; H = Math.max(30, Math.min(80, s.r * 1.1 + 20)) * (portrait ? 1.3 : 1); rate = 6; hRate = 3;
    } else {
      if (this._cfs && st !== 'resolve') this._cfs.on = false;
      const lead = .55;
      tx = focus.x + focus.vx * lead; ty = focus.y + focus.vy * lead;
      H = (st === 'scramble' ? 38 : 34) * (portrait ? 1.3 : 1);
      // B15: in the scramble pull back so your nearest free space is on screen too, then ease back in once you're parked
      if (st === 'scramble' && focus === P && P.state === 'drive' && !this.watching) {
        let b = null, bd = 95;
        for (const q of this.bays) if (!q.taken && !(q.reservedFor && q.reservedFor !== P)) { const d = Math.hypot(q.x - P.x, q.y - P.y); if (d < bd) { bd = d; b = q; } }
        if (b) {
          tx += (b.x - tx) * .4; ty += (b.y - ty) * .4;
          H = Math.min(portrait ? 92 : 68, Math.max(H, this.fitH([[P.x - tx, P.y - ty], [b.x - tx, b.y - ty]], k)));
          hRate = 2.6;
        }
      }
    }
    this.camH ??= H;
    let goal = V.a.set(tx, this.camH, -ty + this.camH * k);
    if (Math.hypot(goal.x - this.camPos.x, goal.z - this.camPos.z) > 35 + Math.abs(H - this.camH) * k) { // a cut, not a sweep across the rooftops
      this.camH = H; goal.set(tx, H, -ty + H * k); this.camPos.copy(goal);
    } else {
      this.camH += (H - this.camH) * Math.min(1, dt * hRate);
      goal.set(tx, this.camH, -ty + this.camH * k);
      this.camPos.lerp(goal, Math.min(1, dt * rate));
    }
    // FOV kick while boosting
    const fovT = 42 + (P && P.state === 'drive' && P.boostT > 0 ? (P.boostMul > 1.5 ? 11 : 6) : 0);
    if (Math.abs(this.camera.fov - fovT) > .05) { this.camera.fov += (fovT - this.camera.fov) * Math.min(1, dt * (fovT > this.camera.fov ? 9 : 3)); this.camera.updateProjectionMatrix(); }
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) { this.camera.position.x += (Math.random() - .5) * this.shake; this.camera.position.z += (Math.random() - .5) * this.shake; this.shake = Math.max(0, this.shake - dt * 2.5); }
    this.camera.lookAt(this.camPos.x, 0, this.camPos.z - this.camH * k);
  }
  syncVisuals(dt, t) {
    for (const c of this.cars) {
      if (c.state !== 'out') c.sync(dt);
      if (c.jump > 0) { c.jump -= dt; c.tilt.position.y = Math.max(0, Math.sin((.4 - c.jump) * 8)) * .35; } else c.tilt.position.y = 0;
      c.label.position.set(c.x, (c.root.position.y || 0) + c.model.H + 2.2, -c.y);
      c.tilt.visible = !(c.ghostT > 0) || Math.floor(t * 18) % 2 === 0; // ghosting: flicker
      c.label.visible = this.state !== 'attract' && c.root.visible && (c.isPlayer || !this._lblNear || this._lblNear.has(c)); // UI: names on the 2 nearest rivals only
    }
    // bays
    const s = .5 + Math.sin(t * 6) * .25;
    this.bayGlowMat.opacity = .25 + s * .5;
    this.bayObjs.forEach((b, i) => { b.p.position.y = 5 + Math.sin(t * 3 + i) * .5; });
    this.toys.update(dt, t);
    this.events.sync(dt, t);
    // wheel clamps sit on the front right wheel
    for (const c of this.cars) {
      const m = c.clampObj; if (!m) continue;
      if (!(c.clampT > 0) || c.state !== 'drive') { this.toys.freeClamp(m); c.clampObj = null; continue; }
      // on whichever front wheel faces the camera (camera looks north), plate facing out
      const fx = Math.cos(c.h), fy = Math.sin(c.h), lo = c.L * .3, side = fx >= 0 ? 1 : -1, la = (c.W / 2 + .15) * side;
      m.m.position.set(c.x + fx * lo + fy * la, .5 + (c.tilt.position.y || 0), -(c.y + fy * lo - fx * la)); m.m.rotation.set(0, c.h + (side < 0 ? Math.PI : 0), 0);
    }
    // sun follows the camera target
    const cx = this.camera.position.x, cz = this.camera.position.z - (this.camH || 30) * .62;
    this.sun.target.position.set(cx, 0, cz); this.sun.position.set(cx - 60, 110, cz + 50);
    this.fx.update(dt);
  }
  updateArrow() { // UI: an edge arrow for every free space that's off screen; the nearest is big, pulses and shows its distance
    const P = this.player, A = this._arrows;
    const hideAll = () => { for (const r of A) if (r.on) { r.on = false; r.d.style.display = 'none'; } };
    if (this.state !== 'scramble' || !P || P.state !== 'drive') { hideAll(); return; }
    let best = null, bd = 1e9;
    for (const b of this.bays) if (!b.taken) { const d = Math.hypot(b.x - P.x, b.y - P.y); if (d < bd) { bd = d; best = b; } }
    this.playerTarget = best; // the space you're going for (for STOLEN!)
    const W = innerWidth, H = innerHeight, land = W > H, v = this._av ||= new THREE.Vector3();
    // keep arrows clear of the top bar and of the thumbs (stick + REV live in the bottom ~40%)
    const x0 = 30, x1 = W - 30, y0 = land ? 70 : 96, y1 = H * (land ? .55 : .6), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const list = (this._arrBays ||= []); list.length = 0;
    for (const b of this.bays) if (!b.taken) list.push(b);
    if (list.length > 1) list.sort((p, q) => Math.hypot(p.x - P.x, p.y - P.y) - Math.hypot(q.x - P.x, q.y - P.y)); // the 4 nearest at most
    let k = 0;
    for (const b of list) {
      if (k >= 4) break;
      v.set(b.x, 4, -b.y).project(this.camera);
      let sx = (v.x * .5 + .5) * W, sy = (-v.y * .5 + .5) * H;
      if (v.z < 1 && sx > 20 && sx < W - 20 && sy > y0 && sy < H - 20) continue; // on screen: the beam does the job
      let dx = sx - cx, dy = sy - cy; if (v.z > 1) { dx = -dx; dy = -dy; }
      const m = Math.max(Math.abs(dx) / (cx - x0), Math.abs(dy) / (cy - y0)) || 1;
      sx = cx + dx / m; sy = cy + dy / m;
      let dup = false; for (let j = 0; j < k; j++) if (Math.abs(A[j].x - sx) < 36 && Math.abs(A[j].y - sy) < 36) dup = true;
      if (dup) continue; // spaces in the same direction share one arrow (the nearest comes first)
      const r = A[k++]; r.x = sx; r.y = sy; const near = b === best, cls = 'parrow ' + (near ? 'near' : 'far'), txt = near ? Math.round(bd) + 'm' : '';
      if (!r.on) { r.on = true; r.d.style.display = 'block'; }
      if (r.cls !== cls) { r.cls = cls; r.d.className = cls; }
      if (r.txt !== txt) { r.txt = txt; r.em.textContent = txt; }
      r.d.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px)`;
      r.svg.style.transform = `rotate(${(Math.atan2(dy, dx) + Math.PI / 2).toFixed(3)}rad)`;
    }
    for (; k < A.length; k++) if (A[k].on) { A[k].on = false; A[k].d.style.display = 'none'; }
  }
  loop() {
    const frame = () => {
      requestAnimationFrame(frame);
      let dt = Math.min(this.clock.getDelta(), 1 / 20); const t = this.clock.elapsedTime;
      if (!this.paused) {
        this.realTick(dt);
        // sim speed: test timeScale x (slow-mo at the music stop | fast-forward once you're parked)
        const sc = (this.timeScale || 1) * (this.slowT > 0 ? SLOWMO_SCALE : this.ff || 1);
        const steps = Math.max(1, Math.ceil((dt > 1 / 45 ? 2 : 1) * sc)), h = dt * sc / steps;
        for (let i = 0; i < steps; i++) this.update(h, t);
        this.syncVisuals(dt * sc, t);
      }
      this.updateCamera(dt, t);
      if (!this.noRender) this.renderer.render(this.scene, this.camera);
      if (this.state !== 'attract') { this.drawMinimap(t); this.updateArrow(); this.hudTick(dt); }
      this.perf(dt);
    };
    frame();
  }
  perf(dt) { // adaptive resolution
    this._ft = (this._ft ?? 1 / 60) * .95 + dt * .05; this._pc = (this._pc || 0) + 1;
    if (this._pc % 120 === 0 && this._ft > 1 / 38 && this.state !== 'attract' && !this.noRender) {
      if (this.dpr > 1) { this.dpr = Math.max(1, this.dpr - .25); this.renderer.setPixelRatio(this.dpr); this.resize(); }
      else if (this.sun.castShadow) { this.sun.castShadow = false; }
    }
  }
}

const game = new Game();
window.__game = game;
window.__autopilot = () => { const c = game.player; c.ai = new AIDriver(c, game.world, { cruise: 10, race: 14, react: [.2, .5] }); c.ai.setCruise(); c.canDrift = false; };
window.__event = (id) => game.events.force(id); // debug: force a random event by id (see EVENTS in events.js)
window.__give = (item) => { if (game.player) { game.giveItem(game.player, item || ITEM_KEYS[0]); game.rollT = 0; game.updateItemBtn(); } }; // debug
game.boot().catch(err => {
  console.error(err);
  $('fatal').classList.remove('hidden'); $('fatalTxt').textContent = 'Something went wrong loading the game: ' + (err?.message || err);
});
