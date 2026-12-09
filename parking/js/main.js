// Kerb Your Enthusiasm: musical parking spaces in St Albans.
import * as THREE from 'three';
import { World } from './world.js';
import { Garage, Residents, Car, AIDriver, K, wrap } from './cars.js';
import { Audio } from './audio.js';
import * as TX from './textures.js';
import { FX } from './fx.js';

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const store = {
  get(k, d) { try { const v = localStorage.getItem('kye_' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('kye_' + k, JSON.stringify(v)); } catch { } },
};

const PLAYER_CARS = [
  { id: 'tank', name: 'The School-Run Tank', desc: 'Massive. Slow to turn. Wins arguments.', role: 'suv_luxury', colour: 'royal_blue', stats: { speed: 14.5, accel: 7.5, turn: .55, mass: 1.7 } },
  { id: 'hatch', name: 'The Hot Hatch', desc: 'Nippy, cheeky, slightly dented.', role: 'hatch', colour: 'orange', stats: { speed: 16, accel: 9.5, turn: .62, mass: 1.0 } },
  { id: 'crisis', name: 'The Mid-Life Crisis', desc: 'Very fast. Very red. Very loud.', role: 'sports', colour: 'red', stats: { speed: 18.5, accel: 11, turn: .52, mass: .9 } },
  { id: 'cab', name: 'The Black Cab', desc: 'Turns on a sixpence. Knows a shortcut.', role: 'taxi', colour: 'black', stats: { speed: 15, accel: 8.5, turn: .75, mass: 1.2 } },
  { id: 'van', name: 'White Van Man', desc: 'Heavy. Pushy. Parks wherever he likes.', role: 'delivery_van', colour: 'white', stats: { speed: 13.5, accel: 7, turn: .5, mass: 2.2 } },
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
const CSS_COL = { black: '#222', white: '#f4f4f4', royal_blue: '#2f5bd8', orange: '#ff8a2a', red: '#e8402f', lavender: '#b9a6ff', yellow: '#ffd23f', bright_yellow: '#ffe14d', crimson: '#b0213a', pink: '#ff7fbf', silver: '#c0c4cc' };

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
    this.buildMinimap();
    this.setupInput();
    this.setupUI();
    prog(1, 'Ready. Mind the bollards.');
    $('bTune').classList.remove('hidden');
    this.state = 'attract'; this.attract();
    this.clock = new THREE.Clock(); this.loop();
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
    const { ctx, cv, tp, base } = this.mm; ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(base, 0, 0);
    for (const b of this.bays || []) {
      if (b.taken) continue; const [x, y] = tp(b.x, b.y);
      ctx.fillStyle = this.state === 'scramble' ? '#2fd27a' : '#ff9d2a';
      const r = this.state === 'scramble' ? 6 + Math.sin(t * 8) * 1.5 : 4; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
    if (this.van) { const [x, y] = tp(this.van.x, this.van.y); ctx.fillStyle = '#ff4d4d'; ctx.font = '900 14px Nunito'; ctx.fillText('!', x - 3, y + 5); }
    for (const c of this.cars) {
      if (c.state === 'out') continue; const [x, y] = tp(c.x, c.y);
      ctx.save(); ctx.translate(x, y); ctx.rotate(-c.h);
      ctx.fillStyle = CSS_COL[c.colour] || '#ccc'; ctx.strokeStyle = c.isPlayer ? '#ffd23f' : '#0b1030'; ctx.lineWidth = c.isPlayer ? 3 : 1.5;
      ctx.beginPath(); if (c.isPlayer) { ctx.moveTo(9, 0); ctx.lineTo(-6, 6); ctx.lineTo(-6, -6); } else ctx.rect(-5, -3.5, 10, 7);
      ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    }
  }

  // ------------------------------------------------------------------ input
  setupInput() {
    this.keys = {}; this.stick = { id: null, x: 0, y: 0, dx: 0, dy: 0 }; this.revBtn = false;
    addEventListener('keydown', e => { this.keys[e.code] = true; if (e.code === 'Space' && this.playing()) this.honk(this.player); if (e.code === 'Escape' || e.code === 'KeyP') this.togglePause(); });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    const stickEl = $('stick'), knob = $('knob');
    addEventListener('pointerdown', e => {
      if (this.audio?.ctx && this.audio.ctx.state !== 'running') this.audio.ctx.resume();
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
    hold($('bHorn'), v => { if (v && this.playing()) this.honk(this.player); });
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
    if (c.isPlayer) for (const o of this.cars) { // startle cars in front
      if (o === c || !o.ai) continue; const dx = o.x - c.x, dy = o.y - c.y, f = dx * Math.cos(c.h) + dy * Math.sin(c.h);
      if (f > 0 && f < 18 && Math.hypot(dx, dy) < 20) { o.jump = .35; o.ai.react = Math.max(o.ai.react, .4); }
    }
  }

  // ------------------------------------------------------------------ UI
  setupUI() {
    this.pickIdx = store.get('car', 0) % PLAYER_CARS.length;
    const showPick = () => {
      const p = PLAYER_CARS[this.pickIdx]; $('pName').textContent = p.name; $('pDesc').textContent = p.desc;
      const bars = [['Speed', (p.stats.speed - 12) / 7], ['Turning', (p.stats.turn - .45) / .32], ['Weight', (p.stats.mass - .8) / 1.5]];
      $('pStats').innerHTML = bars.map(([n, v]) => `<span>${n}</span><i style="width:${Math.round(15 + v * 85)}%"></i>`).join('');
      store.set('car', this.pickIdx);
      if (this.state === 'attract' && this.cars?.[0]) this.attract();
    };
    $('pPrev').onclick = () => { this.pickIdx = (this.pickIdx + PLAYER_CARS.length - 1) % PLAYER_CARS.length; this.audio.sfx('click'); showPick(); };
    $('pNext').onclick = () => { this.pickIdx = (this.pickIdx + 1) % PLAYER_CARS.length; this.audio.sfx('click'); showPick(); };
    showPick();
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
    $('bMute').onclick = () => { const m = !this.audio.muted; this.audio.setMuted(m); $('bMute').textContent = 'Sound: ' + (m ? 'off' : 'on'); };
    $('bPause').onclick = () => this.togglePause();
    $('bResume').onclick = () => this.togglePause(false);
    $('bQuit').onclick = () => { this.paused = false; this.toMenu(); };
    $('bAgain').onclick = () => { this.audio.sfx('click'); this.newGame(); };
    $('bMenu').onclick = () => { this.audio.sfx('click'); this.toMenu(); };
    $('bWatch').onclick = () => {
      this.audio.sfx('click'); show(null); this.watching = true; $('hud').classList.add('watch');
      this.audio.stopMusic(); if (this.alive().length > 1) this.nextRound(); };
    const wins = store.get('wins', 0); $('best').textContent = wins ? `Spaces won: ${wins} 🏆`.replace(' 🏆', '') : '';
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
  subtitle(text, who) {
    clearTimeout(this._subT);
    document.querySelector('#sub b').textContent = who || 'DJ Double Yellow';
    if (!text) { this._subT = setTimeout(() => $('sub').classList.add('hidden'), 400); return; }
    $('subTxt').textContent = text; $('sub').classList.remove('hidden');
  }
  banner(html, cls = '', dur = 1.6) {
    const b = $('banner'); b.className = cls; b.innerHTML = html; void b.offsetWidth; b.classList.remove('hidden');
    clearTimeout(this._banT); this._banT = setTimeout(() => b.classList.add('hidden'), dur * 1000);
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
    while (spots.length < specs.length && tries++ < 500) {
      const e = pick(loopEdges), s = rand(14, e.len - 14), p = this.world.pointAt(e, s), dir = Math.random() < .5 ? 1 : -1;
      const tx = p.tx * dir, ty = p.ty * dir, x = p.x - ty * 1.05, y = p.y + tx * 1.05;
      if (spots.some(q => Math.hypot(q.x - x, q.y - y) < 22)) continue;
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
    this.player = null; this.bays = []; this.showBays(); this.removeHazards();
    this.residents.setOpen(new Set());
    this.attractCar = this.cars[0];
    $('hud').classList.add('hidden');
  }
  toMenu() {
    clearTimeout(this._roundT); this.audio.ctx?.resume();
    this.show('menu'); this.attract();
    this.audio.stopMusic(); this.audio.playMusic(this.audio.track('menu', 0), { loop: true, vol: .6 }); this.audio.engineSet(0, false);
  }
  newGame() {
    clearTimeout(this._roundT); clearTimeout(this._tuneT); this.gen = (this.gen || 0) + 1; this.resetInput();
    this.audio.ctx?.resume(); this.audio.speaking?.s.stop?.();
    this.show(null); $('hud').classList.remove('hidden', 'watch'); this.watching = false; this.paused = false;
    const pc = PLAYER_CARS[this.pickIdx];
    const rivals = RIVALS.filter(r => r.role !== pc.role || r.colour !== pc.colour).sort(() => Math.random() - .5).slice(0, 7);
    this.spawnCars([{ ...pc, name: 'You', isPlayer: true }, ...rivals.map(r => ({ ...r }))]);
    this.round = 0; this.stats = { bumps: 0, rounds: 0, start: performance.now() };
    this.trackOrder = (this.audio.am.music?.round || []).map((_, i) => i).sort(() => Math.random() - .5);
    this.audio.stopMusic(); this.audio.engineStart();
    this.renderRivals();
    this.nextRound(true);
  }
  alive() { return this.cars.filter(c => c.state !== 'out'); }
  chooseBays(n) {
    const alive = this.alive(), out = [];
    const ok = (s, minD) => !alive.some(c => Math.hypot(c.x - s.x, c.y - s.y) < 14) && !out.some(o => o.id === s.id || Math.hypot(o.x - s.x, o.y - s.y) < minD);
    for (const [near, minD] of [[110, 35], [150, 25], [220, 12], [1e4, 0]]) {
      let guard = 0;
      while (out.length < n && guard++ < 300) {
        const c = alive[(out.length + guard) % alive.length];
        const cand = this.world.slots.filter(s => Math.hypot(c.x - s.x, c.y - s.y) < near && ok(s, minD));
        if (cand.length) out.push(pick(cand));
      }
    }
    return out.map(s => ({ ...s, slot: s, taken: null }));
  }
  nextRound(first = false) {
    this.round++; const alive = this.alive(), n = alive.length - 1;
    this.state = 'countdown'; this.removeHazards();
    // unpark everyone onto the road
    for (const c of alive) {
      if (c.state === 'parked' || c.state === 'parking') {
        const p = this.world.pointAt(c.bay.e, c.bay.s), dir = Math.cos(c.h) * p.tx + Math.sin(c.h) * p.ty >= 0 ? 1 : -1;
        const tx = p.tx * dir, ty = p.ty * dir;
        c.place(p.x - ty * 1.05, p.y + tx * 1.05, Math.atan2(ty, tx));
      }
      c.state = 'drive'; c.bay = null; c.clamped = 0; c.still = 0; c.ai?.setCruise();
    }
    this.bays = this.chooseBays(n);
    this.residents.setOpen(new Set(this.bays.map(b => b.id)));
    this.showBays();
    this.renderRivals();
    $('roundLbl').textContent = n === 1 ? 'THE FINAL' : 'Round ' + this.round;
    $('countLbl').textContent = `${alive.length} cars · ${n} space${n > 1 ? 's' : ''}`;
    this.setPhase('GET READY', '');
    this.timer = 0; this.warned = false;
    const go = async () => {
      let wait = 0;
      if (first) {
        const seen = store.get('seenIntro', false);
        wait = await this.audio.say(seen ? 'ident' : 'intro') || 0; store.set('seenIntro', true);
        wait = Math.min(wait, seen ? 4 : 30);
      } else wait = Math.min(4, await this.audio.say(n === 1 ? 'final_round' : 'round_start') || 0);
      this.banner(n === 1 ? 'THE FINAL<small>2 cars · 1 space</small>' : `ROUND ${this.round}<small>${alive.length} cars · ${n} space${n > 1 ? 's' : ''}</small>`, '', 2.2);
      this._roundT = this.after(() => this.countdown(), Math.max(1800, wait * 1000 * (first ? .9 : .6)));
    };
    go();
  }
  countdown() {
    if (this.state !== 'countdown') return;
    let k = 3;
    const tick = () => {
      if (this.state !== 'countdown') return;
      if (this.paused) { this._roundT = this.after(tick, 300); return; }
      const voice = this.round === 1 && this.audio.has('count_go');
      if (k > 0) { this.banner(String(k), '', .8); voice ? this.audio.say('count_' + k, { priority: 3 }) : this.audio.sfx('countdown_beep'); k--; this._roundT = this.after(tick, 800); }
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
    this.musicLeft = this.round === 1 ? rand(20, 30) : rand(12, 27);
    this.setPhase('KEEP DRIVING', '');
    this.chatterAt = this.musicLeft > 17 && Math.random() < .55 ? rand(3, 6) : -1;
    // hazards from round 2
    if (this.round >= 2 && this.bays.length > 1 && Math.random() < .65) this.spawnHazard(Math.random() < .55 ? 'bin' : 'van');
  }
  stopMusic() {
    this.state = 'scramble'; this.timer = 60; this._shownT = null;
    this.audio.stopMusic(); this.audio.sfx('record_scratch', { vol: 1 });
    this.after(() => this.audio.say('music_stop', { priority: 3 }), 350);
    $('np').textContent = '— music stopped —'; $('eq').classList.add('off'); $('onair').classList.add('off');
    this.banner('PARK!', 'grn', 1.3); this.setPhase('PARK! PARK! PARK!', 'park');
    for (const b of this.bays) this.bayObjs[this.bays.indexOf(b)].cones.forEach(c => this.fx.poof(b.x, b.y, 1.2, 0xffffff, 10));
    this.showBays();
    for (const c of this.cars) if (c.ai && c.state === 'drive') { c.ai.react = rand(...c.ai.p.react); c.ai.pending = true; }
  }
  aiPick(c) {
    const free = this.bays.filter(b => !b.taken);
    if (!free.length) { c.ai.mode = 'cruise'; c.ai.repath(); return; }
    const pr = this.world.project(c.x, c.y);
    let best = null;
    for (const b of free) {
      const r = this.world.route(pr, c.h, b.e, b.s); if (!r) continue;
      let cost = r.cost + rand(0, 25);
      for (const o of this.cars) if (o !== c && o.ai?.target === b) cost += 18; // someone's already heading there
      if (this.player && this.player.state === 'drive') { const dp = Math.hypot(this.player.x - b.x, this.player.y - b.y); if (dp < 12) cost += 10; }
      if (!best || cost < best.cost) best = { cost, b };
    }
    c.ai.target = best ? best.b : null; c.ai.repath();
  }
  setPhase(t, cls) { const p = $('phaseLbl'); p.textContent = t; p.className = cls; }

  // ------------------------------------------------------------------ hazards
  spawnHazard(kind) {
    if (kind === 'bin') {
      const b = pick(this.bays); if (!b) return;
      const obj = this.garage.prop('wheelie_bin', pick(['green', 'royal_blue', 'black', 'brown']));
      this.scene.add(obj);
      this.bin = { obj, x: b.x + Math.cos(b.h) * .6, y: b.y + Math.sin(b.h) * .6, vx: 0, vy: 0, z: 0, vz: 0, rot: 0, fly: false, bay: b, t: 0 };
      b.blockedByBin = true;
      this.after(() => this.audio.say('hazard_bin', { interrupt: false }), 2500);
    } else {
      const cand = this.world.edges.filter(e => !e.deadEnd && e.len > 60 && !this.bays.some(b => b.e === e) && !this.alive().some(c => { const m = this.world.pointAt(e, e.len / 2); return Math.hypot(c.x - m.x, c.y - m.y) < 25; }));
      if (!cand.length) return;
      const e = pick(cand), s = e.len / 2, p = this.world.pointAt(e, s);
      const obj = this.garage.prop('delivery_van', 'red'); this.scene.add(obj);
      const h = Math.atan2(p.ty, p.tx); obj.position.set(p.x, 0, -p.y); obj.rotation.y = h + Math.PI / 2;
      const lights = this.vanLight; lights.position.set(p.x, 2.5, -p.y);
      const L = 3.25 * K, r = 1.15, circles = [-1, 0, 1].map(k => ({ x: p.x + p.tx * k * (L / 2 - r), y: p.y + p.ty * k * (L / 2 - r), r }));
      this.van = { obj, lights, e, x: p.x, y: p.y, circles };
      this.world.blocked.add(e.i);
      for (const c of this.cars) if (c.ai) c.ai.repath();
      this.after(() => this.audio.say('hazard_van', { interrupt: false }), 1500);
    }
  }
  removeHazards() {
    if (this.bin) { this.scene.remove(this.bin.obj); if (this.bin.bay) this.bin.bay.blockedByBin = false; this.bin = null; }
    if (this.van) { this.scene.remove(this.van.obj); this.van.lights.intensity = 0; this.world.blocked.delete(this.van.e.i); this.van = null; }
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
      this.musicLeft -= dt;
      if (this.chatterAt > 0 && (this.chatterAt -= dt) <= 0) { this.chatterAt = -1; this.audio.say('chatter', { interrupt: false, priority: 0 }); }
      if (this.musicLeft <= 0) this.stopMusic();
    }
    if (st === 'scramble') {
      this.timer -= dt;
      const sec = Math.max(0, Math.ceil(this.timer));
      if (sec !== this._shownT) { this._shownT = sec; $('phaseLbl').textContent = this.player?.state === 'parked' ? 'PARKED ✓' : sec <= 25 ? `PARK! ${sec}s` : 'PARK! PARK! PARK!'; }
      if (this.timer <= 0) this.resolve();
    }
    const frozen = st === 'countdown' || st === 'attract' && false;
    // controls
    for (const c of this.cars) {
      if (c.state === 'out') { this.updateOut(c, dt); continue; }
      if (c.state === 'parked') { c.vx = c.vy = 0; continue; }
      if (c.state === 'parking') { this.updateParking(c, dt); continue; }
      let ctl;
      if (frozen) ctl = { throttle: 0, steer: 0, brake: 1 };
      else if (c.clampT > 0) { c.clampT -= dt; ctl = { throttle: 0, steer: 0, brake: 1 }; }
      else if (c.isPlayer && !c.ai) ctl = this.playerControl(dt);
      else ctl = c.ai.control(dt, this);
      c.physics(dt, ctl);
      if (c.isPlayer) this.audio.engineSet(c.speed, true);
    }
    this.collide(dt);
    // keep-moving rule & claims
    for (const c of this.cars) {
      if (c.state !== 'drive') continue;
      if (st === 'music' && c.isPlayer) {
        c.still = Math.abs(c.speed) < 1.2 ? c.still + dt : 0;
        $('warn').classList.toggle('hidden', c.still < 2.2);
        if (c.still > 2.2 && !this.warned) { this.warned = true; this.audio.say(Math.random() < .5 ? 'cheat' : 'hazard_warden', { interrupt: false }); }
        if (c.still > 5) { c.still = 0; c.clampNext = true; this.banner('CLAMPED!', 'red', 1.4); this.audio.sfx('warden_whistle'); }
      } else if (c.isPlayer) $('warn').classList.add('hidden');
      if (st === 'scramble') this.tryClaim(c);
    }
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
  tryClaim(c) {
    if (c.isPlayer && c.clampNext) { c.clampNext = false; c.clampT = 2.5; }
    for (const b of this.bays) {
      if (b.taken || b.blockedByBin) continue;
      const dx = c.x - b.x, dy = c.y - b.y, fx = Math.cos(b.h), fy = Math.sin(b.h);
      const lon = Math.abs(dx * fx + dy * fy), lat = Math.abs(-dx * fy + dy * fx);
      if (lon < 2.8 && lat < 1.7 && Math.abs(c.speed) < 6) { this.claim(c, b); return; }
    }
  }
  claim(c, b) {
    b.taken = c; c.bay = b; c.state = 'parking'; c.parkT = 0;
    c.from = { x: c.x, y: c.y, h: c.h };
    const alt = wrap(b.h + Math.PI); c.toH = Math.abs(wrap(b.h - c.h)) < Math.abs(wrap(alt - c.h)) ? b.h : alt;
    c.vx = c.vy = 0;
    this.showBays();
    this.fx.poof(b.x, b.y, 1.5, 0x36ff8f, 16);
    if (c.isPlayer) {
      this.audio.sfx('park_ding'); this.audio.say('player_parked', { priority: 2 }); this.banner('PARKED!', 'grn', 1.4); this.setPhase('PARKED ✓', 'park');
      this.audio.engineSet(0, false);
    } else {
      const d = this.player ? Math.hypot(c.x - this.player.x, c.y - this.player.y) : 99;
      this.audio.sfx('park_ding', { vol: Math.max(.15, .6 - d / 120), rate: 1.15 });
    }
    this.renderRivals();
    const left = this.bays.filter(x => !x.taken).length;
    $('countLbl').textContent = left ? `${left} space${left > 1 ? 's' : ''} left!` : 'All spaces gone!';
    if (left === 1) this.timer = Math.min(this.timer, 25);
    if (!left) this.after(() => this.resolve(), 600);
  }
  updateParking(c, dt) {
    c.parkT = Math.min(1, c.parkT + dt * 2.2); const k = c.parkT * c.parkT * (3 - 2 * c.parkT);
    c.x = c.from.x + (c.bay.x - c.from.x) * k; c.y = c.from.y + (c.bay.y - c.from.y) * k; c.h = c.from.h + wrap(c.toH - c.from.h) * k;
    if (c.parkT >= 1) c.state = 'parked';
  }
  resolve() {
    if (this.state !== 'scramble') return;
    this.state = 'resolve';
    const losers = this.cars.filter(c => c.state === 'drive');
    for (const c of losers) { c.state = 'out'; c.outT = 0; c.ai && (c.ai.target = null); this.fx.poof(c.x, c.y, 2, 0xffffff, 20); }
    this.audio.sfx('eliminated');
    this.renderRivals();
    const pOut = losers.includes(this.player);
    if (pOut) {
      this.audio.engineSet(0, false);
      this.banner('NO SPACE!<small>Off to the Park &amp; Ride</small>', 'red', 2.6); this.setPhase('YOU\'RE OUT', 'out');
      this.after(() => this.audio.say('player_out', { priority: 3 }), 500);
      this.stats.place = this.alive().length + 1;
    } else if (losers.length) {
      const names = losers.map(c => c.name).join(' & ');
      this.banner(`${names.toUpperCase()}<small>is off to the Park &amp; Ride</small>`, 'red', 2.4);
      this.after(() => this.audio.say('rival_out', { priority: 2 }), 500);
    }
    if (!pOut && this.player?.state !== 'out') this.stats.rounds++;
    const alive = this.alive();
    this.after(() => {
      if (this.state !== 'resolve') return;
      if (pOut && !this.watching) { this.gameOver(false); return; }
      if (alive.length <= 1) { this.finish(alive[0]); return; }
      this.nextRound();
    }, 3600);
  }
  finish(winner) {
    this.state = 'over';
    const won = winner && winner.isPlayer;
    if (won) {
      this.audio.playMusic(this.audio.track('win', 0), { vol: .85 }); this.audio.sfx('crowd_cheer');
      this.after(() => this.audio.say('win', { priority: 3 }), 900);
      this.fx.confetti(winner.x, winner.y);
      store.set('wins', store.get('wins', 0) + 1);
      this.stats.place = 1;
    }
    this.after(() => this.gameOver(won, winner), won ? 2600 : 800);
  }
  gameOver(won, winner) {
    this.state = 'over';
    if (!won && !winner) { this.after(() => this.audio.say('game_over', { interrupt: false }), 2500); this.audio.playMusic(this.audio.track('lose', 0), { vol: .8 }); }
    const n = this.cars.length, place = this.stats.place || 1;
    const ord = (p) => p + (p % 10 === 1 && p !== 11 ? 'st' : p % 10 === 2 && p !== 12 ? 'nd' : p % 10 === 3 && p !== 13 ? 'rd' : 'th');
    $('resIcon').textContent = won ? 'P' : 'X'; $('resIcon').className = won ? '' : 'lose';
    $('resTitle').textContent = won ? 'You got the space!' : winner ? `${winner.name} wins` : 'You\'re out!';
    $('resText').textContent = won ? 'Champion of AL3. The neighbours are furious.' : winner ? `${winner.name} bagged the last space on the street.` : `You finished ${ord(place)} of ${n}. The Park & Ride bus leaves every 20 minutes.`;
    const secs = Math.round((performance.now() - this.stats.start) / 1000);
    $('resStats').innerHTML = [['Finish', ord(this.player?.state === 'out' ? place : 1) + ' of ' + n], ['Rounds survived', this.stats.rounds], ['Bumps', this.stats.bumps], ['Time', `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`]]
      .map(([a, b]) => `<span>${a}</span><span>${b}</span>`).join('');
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
          if (b.bay) { b.bay.blockedByBin = false; b.bay = null; }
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
            const vn = c.vx * nx + c.vy * ny; if (vn < 0) { c.vx -= vn * nx * 1.3; c.vy -= vn * ny * 1.3; this.impact(c, 'static', -vn, o.x + nx * o.r, o.y + ny * o.r); }
          }
        }
      }
    }
    // car vs car
    for (let i = 0; i < cars.length; i++) for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i], b = cars[j];
      if (Math.abs(a.x - b.x) > 7 || Math.abs(a.y - b.y) > 7) continue;
      const ma = a.state === 'drive' ? a.mass : 1e3, mb = b.state === 'drive' ? b.mass : 1e3;
      if (ma >= 1e3 && mb >= 1e3) continue;
      for (const p of a.circles()) for (const q of b.circles()) {
        const dx = p.x - q.x, dy = p.y - q.y, dd = Math.hypot(dx, dy), m = p.r + q.r;
        if (dd >= m || dd < 1e-4) continue;
        const nx = dx / dd, ny = dy / dd, pen = m - dd, wa = mb / (ma + mb), wb = ma / (ma + mb);
        if (ma < 1e3) { a.x += nx * pen * wa; a.y += ny * pen * wa; }
        if (mb < 1e3) { b.x -= nx * pen * wb; b.y -= ny * pen * wb; }
        const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rv < 0) {
          const jimp = -(1.35) * rv / (1 / ma + 1 / mb);
          if (ma < 1e3) { a.vx += jimp * nx / ma; a.vy += jimp * ny / ma; }
          if (mb < 1e3) { b.vx -= jimp * nx / mb; b.vy -= jimp * ny / mb; }
          this.impact(a, b, -rv, (p.x + q.x) / 2, (p.y + q.y) / 2);
        }
      }
    }
  }
  impact(c, other, speed, x, y) {
    if (speed < 2.5) return;
    const now = performance.now(); if (c._lastHit && now - c._lastHit < 250) return; c._lastHit = now;
    const P = this.player, involved = c === P || other === P;
    const d = P ? Math.hypot(x - P.x, y - P.y) : 40;
    this.audio.sfx('crash', { vol: Math.min(1, speed / 10) * (involved ? 1 : Math.max(0, .8 - d / 60)) });
    this.fx.sparks(x, y, Math.min(20, 4 + speed * 1.5));
    if (involved) {
      this.shake = Math.min(1, (this.shake || 0) + speed / 12);
      if (speed > 4) { this.stats && this.stats.bumps++; if (!this._bumpLine || now - this._bumpLine > 9000) { this._bumpLine = now; this.audio.say('bump', { interrupt: false, priority: 1 }); } }
      if (other && other.ai && Math.random() < .5) this.honk(other);
    }
    if (c.jump === undefined || c.jump <= 0) c.jump = Math.min(.4, speed / 25);
  }

  // ------------------------------------------------------------------ camera & render
  updateCamera(dt, t) {
    let tx, ty, H;
    const portrait = this.aspect < 1;
    if (this.state === 'attract') {
      const c = this.attractCar; tx = c.x; ty = c.y; H = 30;
      const a = t * .07, R = 34;
      const target = new THREE.Vector3(tx, 0, -ty);
      this.camPos ||= new THREE.Vector3(); this.camPos.lerp(new THREE.Vector3(tx + Math.cos(a) * R, H, -ty + Math.sin(a) * R), Math.min(1, dt * 2));
      this.camera.position.copy(this.camPos); this.camLook ||= target.clone(); this.camLook.lerp(target, Math.min(1, dt * 3)); this.camera.lookAt(this.camLook);
      return;
    }
    let focus = this.player && this.player.state !== 'out' ? this.player : null;
    if (!focus || this.watching) {
      if (!this.watchCar || this.watchCar.state === 'out') this.watchCar = this.alive().find(c => !c.isPlayer) || this.cars[0];
      focus = focus && !this.watching ? focus : this.watchCar;
    }
    const lead = .55;
    tx = focus.x + focus.vx * lead; ty = focus.y + focus.vy * lead;
    H = (this.state === 'scramble' ? 40 : 34) * (portrait ? 1.3 : 1);
    this.camH ??= H; this.camH += (H - this.camH) * Math.min(1, dt * 1.5);
    const goal = new THREE.Vector3(tx, this.camH, -ty + this.camH * .62);
    this.camPos ||= goal.clone(); this.camPos.lerp(goal, Math.min(1, dt * 4));
    this.camera.position.copy(this.camPos);
    if (this.shake > 0) { this.camera.position.x += (Math.random() - .5) * this.shake; this.camera.position.z += (Math.random() - .5) * this.shake; this.shake = Math.max(0, this.shake - dt * 2.5); }
    this.camera.lookAt(this.camPos.x, 0, this.camPos.z - this.camH * .62);
  }
  syncVisuals(dt, t) {
    for (const c of this.cars) {
      if (c.state !== 'out') c.sync(dt);
      if (c.jump > 0) { c.jump -= dt; c.tilt.position.y = Math.max(0, Math.sin((.4 - c.jump) * 8)) * .35; } else c.tilt.position.y = 0;
      c.label.position.set(c.x, (c.root.position.y || 0) + c.model.H + 2.2, -c.y);
      c.label.visible = this.state !== 'attract' && c.root.visible;
    }
    // bays
    const s = .5 + Math.sin(t * 6) * .25;
    this.bayGlowMat.opacity = .25 + s * .5;
    this.bayObjs.forEach((b, i) => { b.p.position.y = 5 + Math.sin(t * 3 + i) * .5; });
    // sun follows the camera target
    const f = this.camLook || this.camPos || new THREE.Vector3();
    const cx = this.camera.position.x, cz = this.camera.position.z - (this.camH || 30) * .62;
    this.sun.target.position.set(cx, 0, cz); this.sun.position.set(cx - 60, 110, cz + 50);
    this.fx.update(dt);
  }
  updateArrow() {
    const a = $('arrow');
    if (this.state !== 'scramble' || !this.player || this.player.state !== 'drive') { a.classList.add('hidden'); return; }
    let best = null;
    for (const b of this.bays) if (!b.taken) { const d = Math.hypot(b.x - this.player.x, b.y - this.player.y); if (!best || d < best.d) best = { b, d }; }
    if (!best) { a.classList.add('hidden'); return; }
    const v = new THREE.Vector3(best.b.x, 4, -best.b.y).project(this.camera);
    const W = innerWidth, H = innerHeight;
    let sx = (v.x * .5 + .5) * W, sy = (-v.y * .5 + .5) * H;
    const on = v.z < 1 && sx > 30 && sx < W - 30 && sy > 90 && sy < H - 60;
    if (on) { a.classList.add('hidden'); return; }
    const cx = W / 2, cy = H / 2; let dx = sx - cx, dy = sy - cy; if (v.z > 1) { dx = -dx; dy = -dy; }
    const m = Math.max(Math.abs(dx) / (W / 2 - 40), Math.abs(dy) / (H / 2 - 80));
    sx = cx + dx / m; sy = cy + dy / m;
    a.style.left = sx + 'px'; a.style.top = sy + 'px';
    a.querySelector('svg').style.transform = `rotate(${Math.atan2(dy, dx) + Math.PI / 2}rad)`;
    a.classList.remove('hidden');
  }
  loop() {
    const frame = () => {
      requestAnimationFrame(frame);
      let dt = Math.min(this.clock.getDelta(), 1 / 20); const t = this.clock.elapsedTime;
      if (!this.paused) {
        const sc = this.timeScale || 1, steps = (dt > 1 / 45 ? 2 : 1) * sc;
        for (let i = 0; i < steps; i++) this.update(dt * sc / steps, t);
        this.syncVisuals(dt, t);
      }
      this.updateCamera(dt, t);
      if (!this.noRender) this.renderer.render(this.scene, this.camera);
      if (this.state !== 'attract') { this.drawMinimap(t); this.updateArrow(); }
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
window.__autopilot = () => { const c = game.player; c.ai = new AIDriver(c, game.world, { cruise: 10, race: 14, react: [.2, .5] }); c.ai.setCruise(); };
game.boot().catch(err => {
  console.error(err);
  $('fatal').classList.remove('hidden'); $('fatalTxt').textContent = 'Something went wrong loading the game: ' + (err?.message || err);
});
