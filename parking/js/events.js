// Random events (v3): 20 bits of St Albans chaos, 10 good and 10 bad for the player. v4: at most ONE per round, none in
// round 1 (the tutorial); bad ones only while the music plays (they pack up when it stops), only good ones in the scramble
// (plus "bay suspended", which keeps a space near you).
// Each event has an announcement card (icon / title / effect), a DJ line (`ev_<id>`), a sound, a 3D presence
// and a minimap dot. Every prop, material and texture is built once at boot and pooled: per-frame code only
// moves things. Hooks in main.js / cars.js are small and read flags this file sets on cars:
//   holdT/holdMode (Ocado call, pulled over), wobbleT (bells), huntT (WhatsApp), immuneT (permit), speedMul (sat-nav),
//   bay.reservedFor (camper van), events.stops (AI stop lines), events.statics (prop colliders), coinMul (market).
import * as THREE from 'three';
import { mergeGeometries } from './lib/BufferGeometryUtils.js';
import { Car, AIDriver, K } from './cars.js';
import * as TX from './textures.js';

const $ = (id) => document.getElementById(id);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

// ph: phases it can fire in (m = music, s = scramble). gentle: allowed in round 1. dur: effect length (s).
// dj: subtitle shown only while the voice line `ev_<id>` is missing.
export const EVENTS = {
  // ---------------- bad for the player
  dog: { icon: '🐕', title: 'Cockapoo crossing!', fx: 'Wait for it…', good: false, ph: 'ms', gentle: true, dur: 5.6, dj: "Gilet, phone, cockapoo. She is NOT looking up. Wait for it…" },
  ducks: { icon: '🦆', title: 'Verulamium ducks!', fx: 'Honk to shoo', good: false, ph: 'ms', gentle: true, dur: 6, dj: "Ducks off the lake! Give 'em a honk!" },
  binday: { icon: '🚛', title: "It's bin day!", fx: 'Street blocked', good: false, ph: 'ms', dur: 16.5, dj: 'Bin lorry has the whole street. Find another way round.' },
  pothole: { icon: '🕳️', title: 'Pothole!', fx: 'Mind the crater', good: false, ph: 'ms', dur: 3, dj: "Another Hertfordshire pothole. You could lose a Fiesta in that." },
  roadworks: { icon: '🚦', title: 'Roadworks!', fx: 'Red light 6s', good: false, ph: 'ms', dur: 9.5, dj: 'Affinity Water are digging again. Temporary lights. Behave.' },
  schoolrun: { icon: '🚙', title: '3:15 school run!', fx: 'Range Rovers incoming', good: false, ph: 'ms', dur: 20, dj: "It's quarter past three. Range Rovers, everywhere." },
  speedcam: { icon: '📸', title: 'Speed camera van!', fx: '20 mph zone', good: false, ph: 'ms', dur: 8, dj: "Twenty's plenty! Camera van's out. Ease off!" },
  fog: { icon: '🌫️', title: 'Fog off the lake!', fx: "Can't see a thing", good: false, ph: 'ms', dur: 10, dj: 'Fog rolling in off Verulamium lake. Lights on!' },
  whatsapp: { icon: '📱', title: "You're on WhatsApp!", fx: 'Rivals want revenge', good: false, ph: 'ms', dur: 10, dj: "Your number plate's on the neighbourhood WhatsApp. They're coming for you." },
  suspended: { icon: '🚧', title: 'Bay suspended!', fx: 'Space moved', good: false, ph: 's', dj: 'Council has suspended that bay. Of course they have.' },
  // ---------------- good for the player
  campervan: { icon: '🚐', title: "Camper van's moved!", fx: 'Secret space for you', good: true, ph: 'ms', dj: "That camper van's been there since 2019. It's moving! Space is yours!" },
  detector: { icon: '🧲', title: 'Metal detectorist!', fx: 'Coin magnet 10s', good: true, ph: 'm', gentle: true, dur: 10, dj: "A detectorist from Verulamium Park lent you his kit. Roman hoard!" },
  coffee: { icon: '☕', title: 'Free coffee!', fx: 'Espresso ready', good: true, ph: 'ms', gentle: true, dur: 1.8, dj: 'Free double espresso from the café on Catherine Street!' },
  permit: { icon: '🪪', title: "Residents' permit!", fx: 'Untouchable 10s', good: true, ph: 'ms', dur: 10, dj: "Residents' permit! Nobody can touch you." },
  bluelights: { icon: '🚑', title: 'Blue lights!', fx: 'Everyone pulls over', good: true, ph: 'ms', dur: 9, dj: 'Blue lights! Everybody pull over! Except you, apparently.' },
  ocado: { icon: '🛒', title: "Ocado's arrived!", fx: 'Rival goes home', good: true, ph: 'ms', dur: 8, dj: "Ding dong, it's Ocado! Somebody's got to go and sign for it." },
  bells: { icon: '🔔', title: 'Cathedral bells!', fx: 'Rivals distracted', good: true, ph: 'ms', dur: 8, dj: "Bell practice at the Cathedral. Lovely. Very distracting." },
  market: { icon: '💷', title: 'Market day!', fx: 'Double coins 12s', good: true, ph: 'm', gentle: true, dur: 12, dj: "Charter Market's on! Everything's double!" },
  satnav: { icon: '🗺️', title: 'Sat-nav to the rescue!', fx: 'Fast route shown', good: true, ph: 's', dur: 8, dj: 'Sat-nav says: follow the line. Go go go!' },
  evri: { icon: '📦', title: "Evri van's been!", fx: 'Parcels everywhere', good: true, ph: 'ms', gentle: true, dur: 2, dj: "Evri's been. Parcels all over the road. Help yourself!" },
};
const IDS = Object.keys(EVENTS);
const RECENT_N = 8, SPEED_LIMIT = 9, MAX_HOLES = 3;
const LINES = {
  ocado: ['My Ocado slot!', 'The Ocado man is HERE?!', 'Not now, Ocado!'],
  bells: ['Lovely peal, that.', 'Is that the Abbey?', 'I can\'t hear myself think!'],
  whatsapp: ['That\'s the one from WhatsApp!', 'Screenshot that plate!', 'Get them!'],
  blue: ['Pulling over, officer!', 'After you, ambulance!'],
  school: ['Typical. School run.', 'Every. Single. Day.'],
  speed: ['Was that a FLASH?!', 'I was doing 19!'],
  red: ['It was amber!', 'I didn\'t see a light!'],
  bin: ['Not bin day AGAIN!'],
};

// ------------------------------------------------------------------ geometry helpers (boot only)
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _eu = new THREE.Euler(), _sv = new THREE.Vector3(), _pv = new THREE.Vector3();
function P(geo, col, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) { // vertex-coloured, transformed part
  const g = geo.index ? geo.toNonIndexed() : geo;
  _m4.compose(_pv.set(x, y, z), _q.setFromEuler(_eu.set(rx, ry, rz)), _sv.set(sx, sy, sz)); g.applyMatrix4(_m4);
  const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const merge = (parts) => mergeGeometries(parts);
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const ball = (r, det = 1) => new THREE.IcosahedronGeometry(r, det);
const cyl = (rt, rb, h, n = 10) => new THREE.CylinderGeometry(rt, rb, h, n);
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
function badgeTex(emoji, ring) { // round white badge with an emoji, for icons above cars and props
  return canvasTex(128, 128, (x) => {
    x.fillStyle = '#ffffff'; x.beginPath(); x.arc(64, 64, 56, 0, 7); x.fill();
    x.lineWidth = 9; x.strokeStyle = ring; x.stroke();
    x.font = `64px ${EMOJI_FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(emoji, 64, 70);
  });
}
function wrapFwd(obj) { const g = new THREE.Group(); obj.rotation.y = Math.PI / 2; g.add(obj); return g; } // model faces +z -> group +x = heading
function shadows(o) { o.traverse(m => { if (m.isMesh) m.castShadow = true; }); return o; }

export class Events {
  constructor(game) {
    this.g = game; this.scene = game.scene; this.world = game.world; this.garage = game.garage;
    this.active = []; this.recent = []; this.plan = []; this.scrPlan = -1;
    this.stops = []; this.statics = []; this.coinMul = 1; this.mood = 0; this.npcOn = false;
    this.cardQ = []; this.cardOn = false; this.parkN = 0; this.pOrder = 0;
    this._ctl = { throttle: 0, steer: 0, brake: 1 };
    this.buildMaterials(); this.buildProps(); this.buildUI();
    this.binBlock = null; this.wrapRoute();
  }

  // =================================================================== boot: materials, textures, props
  buildMaterials() {
    this.vc = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const basic = (c) => new THREE.MeshBasicMaterial({ color: c });
    this.lampOff = basic('#34363c'); this.lampR = basic('#ff2a2a'); this.lampA = basic('#ffb000'); this.lampG = basic('#25e06c');
    this.blueOn = basic('#4a90ff'); this.blueOff = basic('#14224a');
    this.dotTex = TX.softDot();
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.ringGood = new THREE.MeshBasicMaterial({ color: '#36ff8f', side: THREE.DoubleSide, opacity: .8, ...add });
    this.ringBad = new THREE.MeshBasicMaterial({ color: '#ff4d4d', side: THREE.DoubleSide, opacity: .8, ...add });
    this.magnetMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', side: THREE.DoubleSide, opacity: .5, ...add });
    const shield = canvasTex(128, 128, (x) => { // residents' permit: a glowing gold ring round the car
      const g = x.createRadialGradient(64, 64, 30, 64, 64, 63); g.addColorStop(0, 'rgba(255,200,40,0)'); g.addColorStop(.55, 'rgba(255,200,40,.35)'); g.addColorStop(.8, 'rgba(255,230,120,1)'); g.addColorStop(.88, 'rgba(255,190,30,.9)'); g.addColorStop(1, 'rgba(255,190,30,0)');
      x.fillStyle = g; x.fillRect(0, 0, 128, 128);
      x.fillStyle = '#fff8d0'; for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; x.beginPath(); x.arc(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52, 4, 0, 7); x.fill(); }
    });
    this.haloMat = new THREE.MeshBasicMaterial({ map: shield, opacity: .9, ...add });
    // campervan's gold reserved bay (swapped onto a bay object by decorateBay)
    this.goldGlow = new THREE.MeshBasicMaterial({ color: '#ffd23f', opacity: .7, ...add });
    const gb = canvasTex(4, 64, (x) => { const gr = x.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,210,63,0)'); gr.addColorStop(1, 'rgba(255,210,63,.75)'); x.fillStyle = gr; x.fillRect(0, 0, 4, 64); });
    this.goldBeam = new THREE.MeshBasicMaterial({ map: gb, side: THREE.DoubleSide, ...add });
    // icon badges
    this.tex = {};
    for (const id of IDS) this.tex[id] = badgeTex(EVENTS[id].icon, EVENTS[id].good ? '#2fd27a' : '#ff4d4d');
    this.tex.note = badgeTex('🎵', '#2fd27a'); this.tex.star = badgeTex('⭐', '#ffb000'); this.tex.bin = badgeTex('🗑️', '#ff4d4d');
    this.starMat = new THREE.SpriteMaterial({ map: this.tex.star, depthTest: false });
    // a wheelie bin in a space: red glow and beam with a bin badge until someone rams it out
    this.binMat = new THREE.SpriteMaterial({ map: this.tex.bin, depthTest: false });
    this.redGlow = new THREE.MeshBasicMaterial({ color: '#ff4d4d', opacity: .6, ...add });
    const rb = canvasTex(4, 64, (x) => { const gr = x.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,77,77,0)'); gr.addColorStop(1, 'rgba(255,77,77,.7)'); x.fillStyle = gr; x.fillRect(0, 0, 4, 64); });
    this.redBeam = new THREE.MeshBasicMaterial({ map: rb, side: THREE.DoubleSide, ...add });
    // pothole decal: dark crater, broken rim, cracks
    this.holeTex = canvasTex(256, 256, (x, W) => {
      const c = W / 2, pts = [];
      for (let i = 0; i < 18; i++) { const a = i / 18 * Math.PI * 2, r = W * (.36 + Math.random() * .1); pts.push([c + Math.cos(a) * r, c + Math.sin(a) * r * .85]); }
      x.strokeStyle = 'rgba(20,20,22,.85)'; x.lineWidth = 3; // cracks
      for (let i = 0; i < 9; i++) { const a = Math.random() * 6.28; let px = c + Math.cos(a) * W * .3, py = c + Math.sin(a) * W * .27; x.beginPath(); x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += Math.cos(a + (Math.random() - .5)) * 12; py += Math.sin(a + (Math.random() - .5)) * 12; x.lineTo(px, py); } x.stroke(); }
      const poly = (s, col) => { x.fillStyle = col; x.beginPath(); pts.forEach(([px, py], i) => { const X = c + (px - c) * s, Y = c + (py - c) * s; i ? x.lineTo(X, Y) : x.moveTo(X, Y); }); x.closePath(); x.fill(); };
      poly(1, '#5d5a55'); poly(.86, '#2b2926');
      const gr = x.createRadialGradient(c, c + 8, 4, c, c, W * .33); gr.addColorStop(0, '#050505'); gr.addColorStop(1, 'rgba(10,10,10,.2)');
      x.fillStyle = gr; x.beginPath(); x.ellipse(c, c + 4, W * .3, W * .25, 0, 0, 7); x.fill();
      for (let i = 0; i < 14; i++) { x.fillStyle = Math.random() < .5 ? '#77736c' : '#3e3b37'; x.beginPath(); x.arc(c + (Math.random() - .5) * W * .5, c + (Math.random() - .5) * W * .4, 2 + Math.random() * 5, 0, 7); x.fill(); }
      x.fillStyle = 'rgba(70,110,160,.55)'; x.beginPath(); x.ellipse(c + 6, c + 18, W * .12, W * .05, 0, 0, 7); x.fill(); // puddle
    });
    this.holeMat = new THREE.MeshLambertMaterial({ map: this.holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    // signs (sprites always face the camera, so they read from the high camera)
    const sign = (w, h, draw) => new THREE.SpriteMaterial({ map: canvasTex(w, h, draw) });
    const rr = (x, X, Y, W, H, R, fill, stroke, lw) => { x.beginPath(); x.roundRect(X, Y, W, H, R); x.fillStyle = fill; x.fill(); if (stroke) { x.lineWidth = lw; x.strokeStyle = stroke; x.stroke(); } };
    this.camSignMat = sign(256, 96, (x) => {
      rr(x, 4, 4, 248, 88, 12, '#ffd23f', '#111', 6);
      x.font = `42px ${EMOJI_FONT}`; x.textBaseline = 'middle'; x.fillText('📸', 14, 50);
      x.fillStyle = '#111'; x.font = '900 28px Nunito, Arial, sans-serif'; x.fillText('SPEED', 72, 34); x.fillText('CAMERA', 72, 64);
      x.beginPath(); x.arc(214, 48, 30, 0, 7); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 8; x.strokeStyle = '#e0201c'; x.stroke();
      x.fillStyle = '#111'; x.font = '900 28px Nunito, Arial, sans-serif'; x.textAlign = 'center'; x.fillText('20', 214, 50);
    });
    this.affSignMat = sign(256, 112, (x) => {
      rr(x, 4, 4, 248, 104, 12, '#0072ce', '#fff', 6);
      x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '900 30px Nunito, Arial, sans-serif'; x.fillText('Affinity Water', 128, 44);
      x.font = '800 19px Nunito, Arial, sans-serif'; x.fillText('Sorry for any inconvenience', 128, 80);
    });
    this.susSignMat = sign(256, 96, (x) => {
      rr(x, 4, 4, 248, 88, 12, '#ffd23f', '#111', 6);
      x.fillStyle = '#111'; x.textAlign = 'center'; x.font = '900 36px Nunito, Arial, sans-serif'; x.fillText('SUSPENDED', 128, 46);
      x.font = '800 16px Nunito, Arial, sans-serif'; x.fillText('By order of the council', 128, 76);
    });
    this.mumMat = sign(256, 64, (x) => {
      rr(x, 30, 6, 196, 52, 8, '#ffd23f', '#111', 4);
      x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 34px "Arial Black", Nunito, sans-serif'; x.fillText('MUM 1', 128, 34);
    });
    // sat-nav ribbon: scrolling chevrons
    this.navTex = canvasTex(64, 64, (x) => {
      x.fillStyle = 'rgba(40,170,255,.55)'; x.fillRect(0, 0, 64, 64);
      x.strokeStyle = '#ffffff'; x.lineWidth = 9; x.lineCap = 'round'; x.lineJoin = 'round';
      x.beginPath(); x.moveTo(14, 46); x.lineTo(32, 18); x.lineTo(50, 46); x.stroke();
    });
    this.navTex.wrapT = THREE.RepeatWrapping;
    this.navMat = new THREE.MeshBasicMaterial({ map: this.navTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  }

  // a person from primitives: legs swing (userData.L/R), everything else is one merged mesh
  person(o) {
    const parts = [
      P(box(.6, .74, .34), o.shirt, 0, 1.33, 0),
      P(box(.68, .6, .42), o.gilet, 0, 1.37, 0), // the gilet
      P(box(.18, .62, .2), o.shirt, -.42, 1.36, 0, 0, 0, .08),
      P(box(.12, .13, .14), o.skin, -.45, 1.0, 0),
      P(ball(.2), o.skin, 0, 1.92, 0),
      P(ball(.21), o.hair, 0, 1.99, -.04, 0, 0, 0, 1.05, .72, 1.05),
    ];
    if (o.phone) parts.push(P(box(.18, .5, .2), o.shirt, .38, 1.66, .12, -1.0, 0, -.35), P(box(.1, .19, .035), '#121212', .22, 1.9, .26, -.2, .5, 0));
    else parts.push(P(box(.18, .62, .2), o.shirt, .42, 1.36, 0, 0, 0, -.08), P(box(.12, .13, .14), o.skin, .45, 1.0, 0));
    if (o.stripes) parts.push(P(box(.7, .07, .44), '#dfe6e6', 0, 1.22, 0), P(box(.7, .07, .44), '#dfe6e6', 0, 1.5, 0));
    const body = new THREE.Mesh(merge(parts), this.vc);
    const legG = merge([P(box(.22, .86, .24), o.legs, 0, -.43, 0), P(box(.24, .12, .34), '#2a211b', 0, -.88, .05)]);
    const L = new THREE.Mesh(legG, this.vc), R = new THREE.Mesh(legG, this.vc); L.position.set(-.13, .98, 0); R.position.set(.13, .98, 0);
    const inner = new THREE.Group(); inner.add(body, L, R); inner.scale.setScalar(1.45);
    const g = wrapFwd(inner); g.userData = { L, R, inner }; g.visible = false; this.scene.add(shadows(g)); return g;
  }
  walkAnim(p, t, moving, speed = 9) {
    const u = p.userData, a = moving ? Math.sin(t * speed) * .55 : 0;
    u.L.rotation.x = a; u.R.rotation.x = -a; u.inner.position.y = moving ? Math.abs(Math.cos(t * speed)) * .06 : 0;
  }

  buildProps() {
    const S = this.scene, G = this.garage;
    // ---------- icon sprites over cars / props, and pulsing ground rings
    this.icons = [];
    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex.dog, depthTest: false, transparent: true }));
      s.renderOrder = 9; s.visible = false; S.add(s); this.icons.push({ s, on: false, car: null, x: 0, y: 0, h: 0, ph: i });
    }
    const ringG = new THREE.RingGeometry(.86, 1, 48); ringG.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(ringG, this.ringBad); m.visible = false; m.renderOrder = 4; S.add(m); this.rings.push({ m, on: false, r: 4, t: 0 }); }
    // ---------- dog walker + cockapoo + lead
    this.walker = this.person({ shirt: '#f2f2f2', gilet: '#1d2b53', legs: '#c7b48c', skin: '#f1c7a0', hair: '#8a5a2b', phone: true });
    const A = '#e3b17c', D = '#c48a55';
    const dogParts = [
      P(ball(.3), A, 0, .52, 0, 0, 0, 0, .95, .85, 1.45), P(ball(.25), A, 0, .78, .42),
      P(ball(.12), D, -.21, .66, .42, 0, 0, .35, .6, 1.5, .9), P(ball(.12), D, .21, .66, .42, 0, 0, -.35, .6, 1.5, .9),
      P(ball(.11), A, 0, .7, .64), P(ball(.05, 0), '#1a1a1a', 0, .74, .75), P(ball(.035, 0), '#1a1a1a', -.09, .85, .62), P(ball(.035, 0), '#1a1a1a', .09, .85, .62),
      P(ball(.13), A, 0, .78, -.44), P(cyl(.17, .17, .06, 10), '#d02a3a', 0, .66, .3, 1.2, 0, 0),
    ];
    for (const [x, z] of [[-.14, .25], [.14, .25], [-.14, -.25], [.14, -.25]]) dogParts.push(P(cyl(.075, .06, .38, 6), A, x, .19, z));
    const dogInner = new THREE.Mesh(merge(dogParts), this.vc); dogInner.scale.setScalar(1.9);
    this.dog = shadows(wrapFwd(dogInner)); this.dog.userData.inner = dogInner; this.dog.visible = false; S.add(this.dog);
    const leadG = cyl(.035, .035, 1, 5); leadG.rotateX(Math.PI / 2);
    this.lead = new THREE.Mesh(P(leadG, '#d02a3a'), this.vc); this.lead.visible = false; S.add(this.lead);
    // ---------- ducks: a mallard mum and four ducklings
    const mum = merge([
      P(ball(.32), '#8a6a48', 0, .4, 0, 0, 0, 0, 1, .72, 1.4), P(ball(.2), '#6e5238', -.22, .44, -.02, 0, 0, 0, .45, .6, 1.1), P(ball(.2), '#6e5238', .22, .44, -.02, 0, 0, 0, .45, .6, 1.1),
      P(cyl(.1, .13, .16, 8), '#f4f4f4', 0, .58, .3), P(ball(.19), '#1f7a3e', 0, .72, .38), P(box(.15, .06, .22), '#f2a12b', 0, .68, .6),
      P(ball(.03, 0), '#111', -.12, .78, .46), P(ball(.03, 0), '#111', .12, .78, .46), P(ball(.13, 0), '#4a3a2a', 0, .48, -.46, .6, 0, 0, 1, .6, 1.2),
      P(box(.12, .04, .16), '#f2a12b', -.1, .03, .05), P(box(.12, .04, .16), '#f2a12b', .1, .03, .05),
    ]);
    const kid = merge([
      P(ball(.19), '#ffd84a', 0, .22, 0, 0, 0, 0, 1, .85, 1.25), P(ball(.13), '#ffe46a', 0, .42, .17), P(box(.09, .045, .12), '#f28c1b', 0, .4, .31),
      P(ball(.025, 0), '#111', -.07, .46, .26), P(ball(.025, 0), '#111', .07, .46, .26),
    ]);
    this.ducks = [];
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(i ? kid : mum, this.vc); m.scale.setScalar(i ? 2.4 : 2.2);
      const g = shadows(wrapFwd(m)); g.userData.inner = m; g.visible = false; S.add(g); this.ducks.push(g);
    }
    // ---------- bin day: the lorry, two binmen, some wheelie bins
    this.lorry = shadows(wrapFwd(G.prop('bin_lorry', 'green'))); this.lorry.visible = false; S.add(this.lorry);
    this.binmen = [0, 1].map(() => this.person({ shirt: '#ff7a1a', gilet: '#ff7a1a', legs: '#2d3340', skin: '#e9b58f', hair: '#2a2a2a', stripes: true }));
    this.bins = ['green', 'black', 'royal_blue', 'brown'].map(c => { const o = G.prop('wheelie_bin', c); o.visible = false; S.add(o); return o; });
    // ---------- roadworks: two temporary lights, stop line, barriers, Affinity Water board
    const poleG = merge([P(cyl(.08, .08, 3.2, 8), '#5a616b', 0, 1.6, 0), P(box(.44, 1.12, .36), '#1b1d22', 0, 3.0, 0), P(box(.56, 1.26, .06), '#ffd23f', 0, 3.0, -.21), P(box(.5, .12, .5), '#30343a', 0, .06, 0)]);
    this.tlights = [0, 1].map(() => {
      const g = new THREE.Group(); g.add(new THREE.Mesh(poleG, this.vc));
      const lamps = [3.36, 3.0, 2.64].map(y => { const m = new THREE.Mesh(ball(.15, 1), this.lampOff); m.position.set(0, y, .18); g.add(m); return m; });
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color: '#ff2a2a', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.set(3.4, 3.4, 1); glow.position.set(0, 3.0, .3); g.add(glow);
      g.scale.setScalar(1.35); // a touch oversized so they read from the chase cam
      g.userData = { lamps, glow }; g.visible = false; S.add(shadows(g)); return g;
    });
    const barParts = [];
    for (let i = 0; i < 5; i++) barParts.push(P(box(.42, .3, .06), i % 2 ? '#f4f4f4' : '#e02020', -.84 + i * .42, .9, 0));
    for (const x of [-.85, .85]) barParts.push(P(box(.07, .95, .07), '#d8d8d8', x, .48, 0), P(box(.12, .06, .55), '#222', x, .03, 0));
    const barG = merge(barParts);
    this.barriers = [0, 1, 2].map(() => { const m = new THREE.Mesh(barG, this.vc); m.visible = false; S.add(shadows(m)); return m; });
    this.stopLine = new THREE.Mesh(P(box(.45, .03, 1), '#f4f4f0'), this.vc); this.stopLine.visible = false; S.add(this.stopLine);
    this.affSign = new THREE.Sprite(this.affSignMat); this.affSign.scale.set(4.4, 1.9, 1); this.affSign.visible = false; S.add(this.affSign);
    this.signPost = new THREE.Mesh(P(cyl(.06, .06, 2.4, 6), '#5a616b', 0, 1.2, 0), this.vc); this.signPost.visible = false; S.add(this.signPost);
    // ---------- potholes (persist for the game, max 3)
    const holeG = new THREE.PlaneGeometry(3.6, 3.6); holeG.rotateX(-Math.PI / 2);
    this.holes = [0, 1, 2].map(() => { const m = new THREE.Mesh(holeG, this.holeMat); m.visible = false; m.renderOrder = 1; S.add(m); return { m, on: false, x: 0, y: 0 }; });
    // ---------- speed camera van
    const camVan = G.prop('delivery_van', 'white');
    const camBits = new THREE.Mesh(merge([P(box(.55, .5, .8), '#1d1d22', 0, 2.62, -1.3), P(cyl(.16, .16, .22, 10), '#0a0a0a', 0, 2.62, -.82, Math.PI / 2, 0, 0),
      P(box(2.24, .32, 3.2), '#ffd23f', 0, 1.05, -.2), P(box(2.25, .16, 3.21), '#1f4fd8', 0, 1.05, -.2)]), this.vc);
    const cv = new THREE.Group(); cv.add(camVan, camBits); this.camVan = shadows(wrapFwd(cv)); this.camVan.visible = false; S.add(this.camVan);
    this.camSign = new THREE.Sprite(this.camSignMat); this.camSign.scale.set(5.2, 1.95, 1); this.camSign.visible = false; S.add(this.camSign);
    this.camFlashS = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.camFlashS.scale.set(9, 9, 1); this.camFlashS.visible = false; S.add(this.camFlashS);
    // ---------- school run: two pooled Range Rovers with "MUM" plates
    this.npcs = ['black', 'white'].map((col, i) => {
      const car = new Car(G, { name: '', role: 'suv_luxury', colour: col, stats: { speed: 9.5, accel: 5.5, turn: .5, mass: 2.6 } });
      car.root.visible = false; car.state = 'drive'; S.add(car.root);
      car.ai = new AIDriver(car, this.world, { cruise: 6.5, race: 7.5, react: [.3, .6], rude: true });
      const label = new THREE.Sprite(i ? this.mumMat.clone() : this.mumMat); label.scale.set(5, 1.25, 1); label.renderOrder = 10; label.visible = false; S.add(label);
      if (i) label.material.map = canvasTex(256, 64, (x) => { x.beginPath(); x.roundRect(30, 6, 196, 52, 8); x.fillStyle = '#ffd23f'; x.fill(); x.lineWidth = 4; x.strokeStyle = '#111'; x.stroke(); x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '900 34px "Arial Black", Nunito, sans-serif'; x.fillText('MUM 2', 128, 34); });
      return { car, label, on: false, lure: { e: null, s: 0 }, lureT: 0 };
    });
    // ---------- ambulance with a blue light bar
    const amb = G.prop('ambulance');
    const bar = new THREE.Group(); bar.position.set(0, 2.62, .5);
    bar.add(new THREE.Mesh(P(box(1.5, .14, .34), '#202024'), this.vc));
    this.ambLamps = [-.45, .45].map(x => { const m = new THREE.Mesh(box(.5, .2, .3), this.blueOff); m.position.set(x, .14, 0); bar.add(m); return m; });
    this.ambGlows = [-.45, .45].map(x => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.dotTex, color: '#3d7dff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); s.position.set(x, .4, 0); s.scale.set(4, 4, 1); bar.add(s); return s; });
    const ag = new THREE.Group(); ag.add(amb, bar); this.amb = shadows(wrapFwd(ag)); this.amb.visible = false; S.add(this.amb);
    // ---------- the camper van that's been there since 2019
    const camper = new THREE.Group(); camper.add(G.prop('van', 'cream'));
    camper.add(new THREE.Mesh(merge([P(box(1.85, .36, 2.3), '#f5f1e6', 0, 2.12, -.25), P(box(2.24, .26, 3.9), '#e0763a', 0, .95, 0), P(box(.5, .08, 2.5), '#3fb6c8', .45, 2.34, -.2), P(box(1.5, .3, .05), '#a9d6e5', 0, 1.6, -1.96)]), this.vc));
    this.camper = shadows(wrapFwd(camper)); this.camper.visible = false; S.add(this.camper);
    // ---------- the Ocado van (green, with a big O on the roof so it reads from above)
    const ov = new THREE.Group(); ov.add(G.prop('delivery_van', 'green'));
    ov.add(new THREE.Mesh(merge([P(cyl(.75, .75, .06, 20), '#ffffff', 0, 2.66, -.2), P(cyl(.5, .5, .08, 20), '#4b9b3a', 0, 2.67, -.2), P(box(2.26, .4, 3.4), '#7bbf3a', 0, 1.25, -.2)]), this.vc));
    this.ocadoVan = shadows(wrapFwd(ov)); this.ocadoVan.visible = false; S.add(this.ocadoVan);
    // ---------- coffee cup
    this.cup = new THREE.Mesh(merge([P(cyl(.62, .46, 1.25, 14), '#ffffff', 0, .62, 0), P(cyl(.64, .56, .48, 14), '#b07a45', 0, .62, 0), P(cyl(.68, .64, .16, 14), '#3a2a20', 0, 1.3, 0), P(box(.14, .1, .1), '#3a2a20', .3, 1.42, 0)]), this.vc);
    this.cup.visible = false; S.add(this.cup);
    // ---------- metal detector on the player's bonnet + magnet field
    this.detector = new THREE.Group();
    const stick = new THREE.Mesh(P(cyl(.05, .05, 1, 6), '#3b3f46'), this.vc); this.detector.add(stick);
    const disc = new THREE.Mesh(merge([P(cyl(.5, .5, .07, 16), '#151515'), P(new THREE.TorusGeometry(.5, .06, 6, 18), '#ffd23f', 0, 0, 0, Math.PI / 2, 0, 0)]), this.vc); this.detector.add(disc);
    this.detector.userData = { stick, disc }; this.detector.visible = false; S.add(this.detector);
    const magG = new THREE.RingGeometry(11.4, 12, 64); magG.rotateX(-Math.PI / 2);
    this.magnet = [0, 1].map(() => { const m = new THREE.Mesh(magG, this.magnetMat); m.visible = false; m.renderOrder = 4; S.add(m); return m; });
    // ---------- residents' permit: gold halo under the car
    const haloG = new THREE.PlaneGeometry(1, 1); haloG.rotateX(-Math.PI / 2);
    this.halo = new THREE.Mesh(haloG, this.haloMat); this.halo.visible = false; this.halo.renderOrder = 2; S.add(this.halo);
    // ---------- Evri parcels
    const parcelG = merge([P(box(.8, .55, .62), '#b98a55'), P(box(.82, .02, .16), '#e9d9b0', 0, .28, 0), P(box(.26, .02, .3), '#1a6fd6', .2, .285, .12)]);
    this.parcels = [];
    for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(parcelG, this.vc); m.scale.setScalar(1.25); m.visible = false; S.add(shadows(m)); this.parcels.push({ m, on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, r: 0 }); }
    // ---------- bay suspended: cones and a council sign
    this.susCones = [0, 1, 2].map(() => { const o = G.prop('cone'); o.scale.multiplyScalar(1.6); o.visible = false; S.add(o); return o; });
    this.susSign = new THREE.Sprite(this.susSignMat); this.susSign.scale.set(5, 1.9, 1); this.susSign.visible = false; S.add(this.susSign);
    this.susPost = new THREE.Mesh(P(cyl(.06, .06, 2.6, 6), '#5a616b', 0, 1.3, 0), this.vc); this.susPost.visible = false; S.add(this.susPost);
    // ---------- sat-nav ribbon (fixed-capacity strip, rewritten in place)
    const NP = this.navMax = 260, pos = new Float32Array(NP * 2 * 3), uv = new Float32Array(NP * 2 * 2), idx = [];
    for (let i = 0; i < NP - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    const ng = new THREE.BufferGeometry(); ng.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); ng.setAttribute('uv', new THREE.BufferAttribute(uv, 2).setUsage(THREE.DynamicDrawUsage)); ng.setIndex(idx);
    this.nav = new THREE.Mesh(ng, this.navMat); this.nav.frustumCulled = false; this.nav.renderOrder = 3; this.nav.visible = false; S.add(this.nav);
    // pooled stop-line / collider records
    this.stopPool = []; for (let i = 0; i < 24; i++) this.stopPool.push({ x: 0, y: 0, r: .95, wait: true, skip: null, used: false });
    this.statPool = []; for (let i = 0; i < 24; i++) this.statPool.push({ x: 0, y: 0, r: 1, kind: null, a: null, used: false });
  }

  buildUI() {
    this.card = $('evCard'); this.cardIc = this.card.querySelector('.ev-ic'); this.cardT = this.card.querySelector('.ev-t b'); this.cardFx = this.card.querySelector('.ev-t span');
    this.chips = [];
    const box = $('evChips');
    for (let i = 0; i < 4; i++) {
      const d = document.createElement('div'); d.className = 'evchip hidden'; d.innerHTML = '<i></i><b></b>'; box.appendChild(d);
      this.chips.push({ d, i: d.querySelector('i'), b: d.querySelector('b'), a: null, shown: '' });
    }
    this.flashEl = $('camFlash');
    // minimap static for the fog (two frames, drawn at boot)
    this.noise = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = c.height = 110; const x = c.getContext('2d'), im = x.createImageData(110, 110); for (let i = 0; i < im.data.length; i += 4) { const v = 120 + Math.random() * 135; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; } x.putImageData(im, 0, 0); return c; });
  }

  // show one of everything for renderer.compile() so no shader compiles mid-game
  warm(on) {
    const list = [this.walker, this.dog, this.lead, ...this.ducks, this.lorry, ...this.binmen, ...this.bins, ...this.tlights, ...this.barriers, this.stopLine, this.affSign, this.signPost,
      this.holes[0].m, this.camVan, this.camSign, this.camFlashS, this.amb, this.camper, this.ocadoVan, this.cup, this.detector, this.magnet[0], this.halo, this.parcels[0].m, ...this.susCones, this.susSign, this.susPost, this.nav,
      this.icons[0].s, this.rings[0].m, ...this.npcs.map(n => n.car.root), ...this.npcs.map(n => n.label)];
    for (const o of list) o.visible = on;
    if (on) {
      const r = this.g.renderer; for (const t of Object.values(this.tex)) r.initTexture(t);
      this.rings[1].m.material = this.ringGood; this.rings[1].m.visible = true;
      this.tlights[0].userData.lamps.forEach((m, i) => m.material = [this.lampR, this.lampA, this.lampG][i]);
      this.ambLamps[0].material = this.blueOn; this.nav.geometry.setDrawRange(0, 6);
    } else { this.rings[1].m.visible = false; this.tlights[0].userData.lamps.forEach(m => m.material = this.lampOff); this.ambLamps[0].material = this.blueOff; }
  }

  // Bin day blocks one street (world.blocked, so through traffic goes round) but the spaces on it stay reachable from
  // the open end: a route whose last leg would drive through the lorry is re-planned to come in from the other junction.
  wrapRoute() {
    const W = this.world, route0 = W.route.bind(W);
    W.route = (from, heading, toE, toS) => {
      const r = route0(from, heading, toE, toS), bb = this.binBlock;
      if (!r || !bb || toE !== bb.e || from.e === bb.e) return r;
      const last = r.steps[r.steps.length - 1];
      if (Math.min(last.s0, last.s1) > bb.s + 5 || Math.max(last.s0, last.s1) < bb.s - 5) return r; // never passes it
      const node = toS < bb.s ? toE.a : toE.b, sN = node === toE.a ? 0 : toE.len;
      let best = null;
      for (const ei of W.nodes[node].edges) {
        if (ei === toE.i || W.blocked.has(ei)) continue;
        const e = W.edges[ei], r2 = route0(from, heading, e, node === e.a ? 0 : e.len);
        if (r2 && (!best || r2.cost < best.cost)) best = r2;
      }
      return best && { cost: best.cost + Math.abs(toS - sN), steps: [...best.steps, { e: toE, s0: sN, s1: toS }] };
    };
  }

  // =================================================================== game flow hooks
  reset() { // new game / menu: everything off, potholes filled in
    this.endRound(); this.recent.length = 0; this.mood = 0;
    for (const h of this.holes) { h.on = false; h.m.visible = false; }
    this.cardQ.length = 0; this.cardOn = false; this.card.className = 'hidden';
    this.flashEl.classList.remove('go');
  }
  focus() { const p = this.g.player; return p && p.state === 'drive' && !this.g.watching ? p : null; }
  planRound(allow = true) {
    const g = this.g, ml = g.musicLeft; this.plan.length = 0; this.scrPlan = -1; this.roundLive = true;
    this.parkN = 0; this.pOrder = 0; this.finesAt = g.stats?.fines || 0;
    if (g.round === 1 || !allow || Math.random() > .78) return; // round 1 is the tutorial: no events
    if (Math.random() < .3) this.scrPlan = rand(.5, 1.6); // a good one in the scramble...
    else this.plan.push(rand(2.5, Math.max(3, Math.min(ml * .6, ml - 4)))); // ...or one while the music plays
  }
  // music has stopped: bad events pack up (fog lifts over 2 s), so the scramble is a clean race
  preScramble() {
    this.plan.length = 0;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i]; if (a.d.good || a.id === 'pothole') continue;
      if (a.id === 'fog') { a.dur = Math.min(a.dur, a.t + 2.2); continue; }
      this.end(a); this.active.splice(i, 1);
    }
    this.cardQ = this.cardQ.filter(a => a.d.good);
  }
  // can a space go here? (not under an event prop)
  slotClear(s) {
    for (const o of this.statics) if (Math.abs(o.x - s.x) < 5 && Math.abs(o.y - s.y) < 5) return false;
    return true;
  }
  onScramble() {
    for (const a of this.active) if (a.id === 'campervan' && a.pending) { a.pending = false; if (!this.campApply(a)) a.done = true; }
  }
  onClaim(c, b) {
    this.parkN++; if (c === this.g.player) this.pOrder = this.parkN;
    if (b.reservedFor && b.reservedFor !== c) b.reservedFor = null;
  }
  endRound() {
    for (const a of this.active) this.end(a);
    this.active.length = 0; this.plan.length = 0; this.scrPlan = -1;
    for (const c of this.g.cars || []) { c.holdT = 0; c.wobbleT = 0; c.huntT = 0; c.immuneT = 0; c.speedMul = 1; }
    this.stops.length = 0; this.statics.length = 0; for (const s of this.stopPool) s.used = false; for (const s of this.statPool) s.used = false;
    for (const i of this.icons) { i.on = false; i.s.visible = false; i.car = null; }
    for (const r of this.rings) { r.on = false; r.m.visible = false; }
    for (const c of this.chips) { c.a = null; c.d.classList.add('hidden'); }
    this.coinMul = 1; if (this.g.toys) this.g.toys.coinScale = 1;
    if (this.roundLive && this.g.stats) { // how's the player doing? biases the next round's good/bad pick
      const n = this.g.bays?.length || 1, fined = (this.g.stats.fines || 0) > this.finesAt;
      this.mood = fined || (this.pOrder && this.pOrder >= n) ? -1 : this.pOrder === 1 ? 1 : 0;
    }
    this.roundLive = false;
  }

  // =================================================================== picking & firing
  isActive(id) { for (const a of this.active) if (a.id === id) return true; return false; }
  pickAndFire(phase) {
    const g = this.g; if (!this.focus()) return false;
    let pGood = this.mood < 0 ? .66 : this.mood > 0 ? .36 : .5;
    if ((g.combo || 0) >= 10) pGood = Math.min(pGood, .34);
    const R = g.rng || Math.random; // UI hook: seeded on the Daily Street so everyone gets the same events
    const wantGood = phase === 's' ? R() < .85 : R() < pGood;
    for (const good of [wantGood, !wantGood]) {
      const ids = IDS.filter(id => { const d = EVENTS[id]; return d.good === good && d.ph.includes(phase) && !this.recent.includes(id) && !this.isActive(id) && (g.round > 1 || d.gentle) && (phase !== 's' || good || id === 'suspended'); });
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      for (const id of ids) if (this.fire(id, false)) return true;
    }
    return false;
  }
  force(id) { // window.__event(id)
    if (!EVENTS[id]) { console.warn('unknown event', id, IDS); return false; }
    if (!['music', 'scramble'].includes(this.g.state) || !this.focus()) { console.warn('events fire during a round, with the player driving'); return false; }
    if (this.isActive(id)) this.endOne(id);
    return this.fire(id, true);
  }
  endOne(id) { const i = this.active.findIndex(a => a.id === id); if (i >= 0) { this.end(this.active[i]); this.active.splice(i, 1); } }
  fire(id, forced) {
    const d = EVENTS[id], a = { id, d, t: 0, dur: d.dur || 0, forced, done: false, mx: null, my: null, chip: null };
    if (H[id].start.call(this, a, forced) === false) { this.end(a); return false; }
    this.active.push(a);
    this.recent.push(id); if (this.recent.length > RECENT_N) this.recent.shift();
    this.announce(a);
    return true;
  }
  end(a) {
    if (a.ended) return; a.ended = true;
    H[a.id].end?.call(this, a);
    this.dropStops(a); this.dropStatics(a);
    if (a.icons) for (const i of a.icons) { i.on = false; i.s.visible = false; i.car = null; }
    if (a.ring) { a.ring.on = false; a.ring.m.visible = false; }
    if (a.chip) { a.chip.a = null; a.chip.d.classList.add('hidden'); a.chip = null; }
  }

  // =================================================================== card, chips, DJ
  announce(a) {
    const g = this.g, d = a.d, key = 'ev_' + a.id;
    this.cardQ.push(a); if (!this.cardOn) this.nextCard();
    g.audio.sfx(d.good ? 'ev_good' : 'ev_bad', { vol: .85 });
    if (g.audio.has(key)) g.audio.say(key, { priority: 2 });
    else { // no voice file yet: still show what the DJ would say
      g.subtitle(d.dj); clearTimeout(this._subT);
      this._subT = setTimeout(() => { if (!g.audio.speaking) g.subtitle(null); }, 2800);
    }
  }
  nextCard() {
    const a = this.cardQ.shift(), el = this.card;
    if (!a) { this.cardOn = false; el.className = 'hidden'; return; }
    this.cardOn = true;
    this.cardIc.textContent = a.d.icon; this.cardT.textContent = a.d.title; this.cardFx.textContent = a.d.fx;
    el.className = a.d.good ? 'good' : 'bad'; void el.offsetWidth; el.classList.add('in');
    this.g.after(() => {
      el.classList.add('out');
      if (!a.ended && !a.done && this.chipLabel(a) !== null) this.showChip(a);
      this.g.after(() => this.nextCard(), 330);
    }, 2000); // UI: the card is the one channel for an event; ~2 s, then a tiny ring icon if the effect lasts
  }
  chipLabel(a) { // null = no chip
    if (a.id === 'campervan') return a.pending ? 'AT STOP' : a.bay && a.bay.reservedFor ? 'YOURS' : null;
    if (a.id === 'roadworks') return a.t < 7.2 ? Math.ceil(7.2 - a.t) + 's' : null;
    if (a.id === 'binday') return a.t < 15 ? Math.ceil(15 - a.t) + 's' : null;
    if (a.id === 'bluelights') return a.t < 5 ? Math.ceil(5 - a.t) + 's' : null;
    if (!a.dur || a.d.dur < 4) return null;
    const left = a.dur - a.t; return left > .6 ? Math.ceil(left) + 's' : null;
  }
  showChip(a) {
    if (a.chip) return; const c = this.chips.find(c => !c.a); if (!c) return;
    c.a = a; a.chip = c; c.shown = '';
    c.d.className = 'evchip ' + (a.d.good ? 'good' : 'bad') + (a.id === 'speedcam' ? ' cam' : '');
    if (a.id === 'speedcam') c.i.innerHTML = '<s>20</s>'; else c.i.textContent = a.d.icon;
  }
  flash() { const f = this.flashEl; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }

  // =================================================================== pools & helpers
  icon(key, car, x = 0, y = 0, h = 5) {
    const i = this.icons.find(i => !i.on); if (!i) return null;
    i.on = true; i.car = car; i.x = x; i.y = y; i.h = h; i.s.material.map = this.tex[key]; i.s.visible = true;
    return i;
  }
  addIcon(a, key, car, x, y, h) { const i = this.icon(key, car, x, y, h); if (i) (a.icons ||= []).push(i); return i; }
  ring(a, x, y, r) {
    const R = this.rings.find(r => !r.on); if (!R) return;
    R.on = true; R.r = r; R.t = 0; R.m.material = a.d.good ? this.ringGood : this.ringBad; R.m.position.set(x, .12, -y); R.m.visible = true; a.ring = R;
  }
  addStop(a, x, y, r, wait, skip = null) {
    const s = this.stopPool.find(s => !s.used); if (!s) return;
    s.used = true; s.x = x; s.y = y; s.r = r; s.wait = wait; s.skip = skip; (a.stops ||= []).push(s); this.stops.push(s);
  }
  stopLineAcross(a, q, wait, skip) { // a row of AI stop circles across the road at q
    const w = q.e.w; for (let o = -w / 2 + .7; o <= w / 2 - .5; o += 1.5) this.addStop(a, q.x - q.ty * o, q.y + q.tx * o, .95, wait, skip);
  }
  dropStops(a) { if (!a.stops) return; for (const s of a.stops) { s.used = false; const i = this.stops.indexOf(s); if (i >= 0) this.stops.splice(i, 1); } a.stops = null; }
  addStatic(a, x, y, r, kind = null) {
    const s = this.statPool.find(s => !s.used); if (!s) return null;
    s.used = true; s.x = x; s.y = y; s.r = r; s.kind = kind; s.a = a; (a.statics ||= []).push(s); this.statics.push(s); return s;
  }
  dropStatics(a) { if (!a.statics) return; for (const s of a.statics) { s.used = false; const i = this.statics.indexOf(s); if (i >= 0) this.statics.splice(i, 1); } a.statics = null; }
  traffic() { // cars the AI should avoid: the field plus any school-run NPCs
    const cars = this.g.cars; if (!this.npcOn) return cars;
    if (this._tc !== cars || this._tDirty) { this._tc = cars; this._tDirty = false; this._tl = cars.concat(this.npcs.filter(n => n.on).map(n => n.car)); }
    return this._tl;
  }
  addNpcs(list) { if (this.npcOn) for (const n of this.npcs) if (n.on) list.push(n.car); }
  rivals() { return this.g.cars.filter(c => !c.isPlayer && c.state === 'drive'); }
  distP(x, y) { const p = this.g.player; return p && p.state !== 'out' ? Math.hypot(x - p.x, y - p.y) : 60; }
  vol(x, y, base = 1) { return Math.max(.08, base - this.distP(x, y) / 90); }
  // a point on the road `dist` metres ahead of car c along its street (following the straightest turn at junctions)
  ahead(c, dist, h = c.h) {
    const W = this.world, pr = W.project(c.x, c.y);
    let e = pr.e, dir = Math.cos(h) * pr.tx + Math.sin(h) * pr.ty >= 0 ? 1 : -1, s = pr.s, left = dist;
    for (let k = 0; k < 5; k++) {
      const room = dir > 0 ? e.len - s : s;
      if ((left <= room - 8 && e.len >= 20) || k === 4) { s = clamp(s + dir * Math.min(left, Math.max(0, room - 8)), Math.min(8, e.len / 2), Math.max(e.len / 2, e.len - 8)); break; }
      left -= room; const node = dir > 0 ? e.b : e.a, pe = W.pointAt(e, dir > 0 ? e.len : 0), hx = pe.tx * dir, hy = pe.ty * dir;
      let best = null, bd = -2;
      for (const ei of W.nodes[node].edges) {
        if (ei === e.i) continue; const n = W.edges[ei], out = node === n.a ? 1 : -1, q = W.pointAt(n, out > 0 ? 0 : n.len);
        const dd = (q.tx * hx + q.ty * hy) * out - (n.deadEnd ? .6 : 0); if (dd > bd) { bd = dd; best = [n, out]; }
      }
      if (!best) { s = dir > 0 ? e.len - 9 : 9; break; }
      e = best[0]; dir = best[1]; s = dir > 0 ? 0 : e.len;
    }
    const p = W.pointAt(e, s);
    return { e, s, dir, x: p.x, y: p.y, tx: p.tx * dir, ty: p.ty * dir, ex: p.tx, ey: p.ty };
  }
  // is (x, y) comfortably on screen, clear of the HUD bands? (portrait only shows ~10 m either side of the car)
  vis(x, y, h = 1, top = .38) {
    const v = (this._v ||= new THREE.Vector3()).set(x, h, -y).project(this.g.camera);
    return v.z < 1 && Math.abs(v.x) < .8 && v.y < top && v.y > -.5; // top edge kept clear of the event card
  }
  // furthest point ahead (dMax..dMin, then a little closer) that's on screen right now. Portrait only shows ~10 m
  // either side, so heading east/west there may be none: null (the event declines and another is picked) unless forced.
  aheadVis(c, dMin, dMax, forced, h = 2, top = .3) { // (h, top): the prop's height, and keep it below the card
    for (let d = dMax; d >= Math.min(dMin, 10); d -= 2) { const q = this.ahead(c, d); if (this.vis(q.x, q.y, h, top)) return q; }
    // nothing on screen right now (portrait only shows ~10 m either side): put it on your road just ahead, where
    // you'll be in a second or two, rather than not firing at all
    return this.ahead(c, Math.max(dMin, Math.min(dMax, 6 + Math.abs(c.speed) * 1.6)));
  }
  clearOfCars(x, y, r) {
    for (const c of this.g.cars) if (c.state !== 'out' && Math.abs(c.x - x) < r && Math.abs(c.y - y) < r && Math.hypot(c.x - x, c.y - y) < r) return false;
    for (const n of this.npcs) if (n.on && Math.hypot(n.car.x - x, n.car.y - y) < r) return false;
    return true;
  }
  // is (x, y) on a pavement polygon? (the camera van parks up on the kerb)
  onPave(x, y) {
    const m = this.world.map, polys = (this._pave ||= m.pavePoly.concat(m.town ? m.town.pavePoly : []));
    const inR = (r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
    for (const p of polys) if (inR(p.o) && !p.h.some(inR)) return true;
    return false;
  }
  // lamp posts, telegraph poles and bollards to keep pavement props clear of (built once)
  furniture() {
    if (this._furn) return this._furn;
    const W = this.world, T = W.map.town || {}, f = [];
    for (const e of W.edges) for (let s = 8, k = 0; s < e.len - 4; s += 30, k++) { const p = W.pointAt(e, s), off = (e.w / 2 + .5) * (k % 2 ? 1 : -1); f.push(p.x - p.ty * off, p.y + p.tx * off); }
    for (const [x, y] of (T.poles || [])) f.push(x, y);
    for (const [x, y] of (T.bollards || [])) f.push(x, y);
    return (this._furn = f);
  }
  clearOfFurniture(x, y, r) { const f = this.furniture(); for (let i = 0; i < f.length; i += 2) if (Math.abs(f[i] - x) < r && Math.abs(f[i + 1] - y) < r && Math.hypot(f[i] - x, f[i + 1] - y) < r) return false; return true; }
  connected() { // every through-junction (degree > 1) still reachable from every other with the current world.blocked set
    const W = this.world, seen = new Uint8Array(W.nodes.length), st = [], need = W.nodes.filter(n => n.edges.length > 1);
    if (!need.length) return true;
    st.push(need[0].i); seen[need[0].i] = 1;
    while (st.length) { const a = st.pop(); for (const ei of W.nodes[a].edges) { if (W.blocked.has(ei)) continue; const b = W.other(W.edges[ei], a); if (!seen[b]) { seen[b] = 1; st.push(b); } } }
    return need.every(n => seen[n.i]);
  }
  bayFree(b) { return !b.taken && !b.blockedByBin && !b.reservedFor; }
  // swap bays[i] for a new bay on `slot`; keeps the total. Old slot stays empty if keepOld.
  swapBay(old, slot, keepOld) {
    const g = this.g, i = g.bays.indexOf(old); if (i < 0) return null;
    const nb = { ...slot, slot, taken: null }; g.bays[i] = nb;
    const open = new Set(g.bays.map(b => b.id)); if (keepOld) open.add(old.id);
    g.residents.setOpen(open);
    for (const c of g.cars) if (c.ai && c.ai.target === old) { c.ai.target = null; if (g.state === 'scramble' && c.state === 'drive') g.aiPick(c); }
    g.playerTarget = null; g.showBays();
    return nb;
  }
  freeSlot(nearX, nearY, minD, maxD, wantAheadOf = null, preferVis = false) {
    const g = this.g, W = this.world, used = new Set(g.bays.map(b => b.id)); let best = null, bs = 1e9;
    for (const s of W.slots) {
      if (used.has(s.id) || W.blocked.has(s.e.i)) continue;
      const d = Math.hypot(s.x - nearX, s.y - nearY); if (d < minD || d > maxD) continue;
      if (g.bays.some(b => Math.hypot(b.x - s.x, b.y - s.y) < 8)) continue;
      let ok = true; for (const c of g.cars) if (c !== wantAheadOf && c.state !== 'out' && Math.hypot(c.x - s.x, c.y - s.y) < 10) { ok = false; break; }
      if (!ok) continue;
      let sc = Math.abs(d - (minD + maxD) / 2) + Math.random() * 12;
      if (wantAheadOf) { const fx = Math.cos(wantAheadOf.h), fy = Math.sin(wantAheadOf.h); if ((s.x - nearX) * fx + (s.y - nearY) * fy < 0) sc += 25; }
      if (preferVis && !this.vis(s.x, s.y, 1, .3)) sc += 30; // the campervan pulling out should be seen
      if (sc < bs) { bs = sc; best = s; }
    }
    return best;
  }

  // =================================================================== per-step simulation
  update(dt) {
    const g = this.g, st = g.state;
    // scheduled events
    if (st === 'music' && this.plan.length && g.musicT >= this.plan[0] && !g.faking) { this.plan.shift(); this.pickAndFire('m'); }
    if (st === 'scramble' && this.scrPlan >= 0 && g.scrT >= this.scrPlan) { this.scrPlan = -1; if (g.timer > 4) this.pickAndFire('s'); }
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i]; a.t += dt;
      H[a.id].tick?.call(this, a, dt);
      if (a.done || (a.dur && a.t >= a.dur && !a.persist)) { this.end(a); this.active.splice(i, 1); }
    }
    // potholes: BOING (persist all game)
    this.simT = (this.simT || 0) + dt;
    for (const h of this.holes) {
      if (!h.on) continue;
      for (const c of this.g.cars) this.holeHit(h, c);
      if (this.npcOn) for (const n of this.npcs) if (n.on) this.holeHit(h, n.car);
    }
  }
  holeHit(h, c) {
    const inside = c.state === 'drive' && Math.abs(c.x - h.x) < 2.2 && Math.abs(c.y - h.y) < 2.2 && Math.hypot(c.x - h.x, c.y - h.y) < 1.7;
    if (!inside) { if (c.potIn === h) c.potIn = null; return; }
    if (c.potIn === h) return; c.potIn = h; // only on the way in
    if (c.potT > this.simT || Math.hypot(c.vx, c.vy) < 3) return;
    const g = this.g, mine = c === g.player;
    c.potT = this.simT + 1.4; c.boingT = .9; c.vx *= .45; c.vy *= .45; c.jump = .4;
    g.spinOut(c, .5); g.fx.poof(h.x, h.y, 1.4, 0x8a8278, 14);
    g.audio.sfx('boing', { vol: mine ? 1 : this.vol(c.x, c.y, .7) });
    g.juice.pop(c.x, c.y, 'BOING!', mine ? 'neg' : 'hit', 4.5, 1.1);
    if (mine) g.shake = Math.max(g.shake || 0, .9);
  }
  holdControl(c, dt) { // Ocado call: stop dead. Blue lights: steer to the kerb, then stop.
    c.holdT -= dt; const o = this._ctl; o.throttle = 0; o.steer = 0; o.brake = 1;
    if (c.holdMode === 'pull' && c.holdT > (c.holdDur || 5) - 1.2 && c.speed > 1.5) { o.brake = .3; o.steer = c.holdT > (c.holdDur || 5) - .75 ? .6 : -.5; }
    if (c.holdT <= 0) { c.holdT = 0; c.ai?.repath(); }
    return o;
  }
  onHonk(c) {
    for (const a of this.active) if (a.id === 'ducks' && !a.scatter && Math.hypot(c.x - a.x, c.y - a.y) < 30) H.ducks.scatter.call(this, a, c);
  }
  touch(c, o, sp) { // a car bumped an event prop with a `kind`
    const g = this.g, a = o.a, now = performance.now();
    if (o.kind === 'dog') {
      if (!a.barkT || now - a.barkT > 700) { a.barkT = now; g.audio.sfx('dog_bark', { vol: this.vol(o.x, o.y) }); }
      if (c === g.player && sp > .8 && (!a.hitT || now - a.hitT > 1500)) {
        a.hitT = now; c.jump = .4; g.shake = Math.max(g.shake || 0, .9); g.stats && g.stats.bumps++;
        g.addScore(-50, o.x, o.y, 'MIND THE DOG!');
      }
    } else if (o.kind === 'duck') {
      if (!a.qT || now - a.qT > 600) { a.qT = now; g.audio.sfx('duck_quack', { vol: this.vol(o.x, o.y) }); g.fx.poof(o.x, o.y, .5, 0xffffff, 5); }
      if (c === g.player && sp > .8 && (!a.hitT || now - a.hitT > 1500)) { a.hitT = now; c.jump = .35; g.shake = Math.max(g.shake || 0, .6); g.juice.pop(o.x, o.y, 'QUACK!', 'hit', 2.5, 1); }
    }
  }

  // =================================================================== visuals (once per frame)
  sync(dt, t) {
    for (const a of this.active) H[a.id].sync?.call(this, a, dt, t);
    // icons above cars / props
    for (const i of this.icons) {
      if (!i.on) continue;
      const c = i.car;
      if (c && (c.state === 'out' || !c.root.visible)) { i.s.visible = false; continue; }
      i.s.visible = true;
      const x = c ? c.x : i.x, y = c ? c.y : i.y, h = c ? (c.root.position.y || 0) + c.model.H + 4.4 : i.h;
      const k = 2.6 + Math.sin(t * 5 + i.ph) * .18; i.s.scale.set(k, k, 1); i.s.position.set(x, h + Math.sin(t * 3 + i.ph) * .25, -y);
    }
    for (const r of this.rings) {
      if (!r.on) continue; r.t += dt;
      const k = r.r * (1 + (r.t * 1.4 % 1) * .35); r.m.scale.set(k, 1, k); r.m.material.opacity = .85 - (r.t * 1.4 % 1) * .6;
    }
    // school-run NPCs
    if (this.npcOn) for (const n of this.npcs) {
      if (!n.on) continue; const c = n.car; c.sync(dt);
      if (c.jump > 0) { c.jump -= dt; c.tilt.position.y = Math.max(0, Math.sin((.4 - c.jump) * 8)) * .35; } else c.tilt.position.y = 0;
      n.label.position.set(c.x, c.model.H + 2.3, -c.y);
    }
    // pothole BOING: a big comedy bounce on top of the normal suspension hop
    for (const c of this.g.cars) this.boing(c, dt);
    if (this.npcOn) for (const n of this.npcs) if (n.on) this.boing(n.car, dt);
    // chips
    for (const c of this.chips) {
      if (!c.a) continue; const lb = this.chipLabel(c.a);
      if (lb === null) { c.a.chip = null; c.a = null; c.d.classList.add('hidden'); continue; }
      if (lb !== c.shown) { c.shown = lb; c.b.textContent = lb; }
      if (c.a.id === 'speedcam') { const P = this.g.player, over = !!(P && P.state === 'drive' && Math.abs(P.speed) > SPEED_LIMIT); if (over !== c.over) { c.over = over; c.d.classList.toggle('over', over); } }
    }
  }
  boing(c, dt) {
    if (!(c.boingT > 0)) return;
    c.boingT -= dt; const k = 1 - Math.max(0, c.boingT) / .9;
    c.tilt.position.y += Math.sin(Math.min(1, k * 1.25) * Math.PI) * 2.2 * (1 - k * .3);
    c.tilt.rotation.x += Math.sin(k * Math.PI * 3) * .25 * (1 - k);
  }

  // =================================================================== minimap
  drawMinimap(ctx, tp, t, top) {
    if (top) { // fog: static over the whole map
      const f = this.fogK || 0; if (f <= .01) return;
      ctx.save(); ctx.globalAlpha = f * .8; const n = this.noise[(t * 14 | 0) % 2], W = ctx.canvas.width;
      ctx.drawImage(n, (t * 37 % 30) - 30, (t * 53 % 30) - 30, W + 60, W + 60); ctx.globalAlpha = f * .5; ctx.fillStyle = '#c9d3da'; ctx.fillRect(0, 0, W, W); ctx.restore();
      return;
    }
    for (const a of this.active) {
      if (a.mx === null || a.mx === undefined) continue;
      const [x, y] = tp(a.mx, a.my), r = 5 + Math.sin(t * 9) * 1.5;
      ctx.fillStyle = a.d.good ? '#2fd27a' : '#ff4d4d'; ctx.strokeStyle = '#0b1030'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
    }
    if (this.npcOn) for (const n of this.npcs) if (n.on) { const [x, y] = tp(n.car.x, n.car.y); ctx.fillStyle = '#ff4d4d'; ctx.strokeStyle = '#0b1030'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 4.5, 0, 7); ctx.fill(); ctx.stroke(); }
    for (const b of this.g.bays || []) if (b.reservedFor && !b.taken) { const [x, y] = tp(b.x, b.y); ctx.strokeStyle = '#ffd23f'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y, 9 + Math.sin(t * 8) * 2, 0, 7); ctx.stroke(); }
  }
  decorateBay(o, bay) { // campervan: the reserved space glows gold with a star. A bin in the bay: red with a bin badge
    const mode = bay && bay.reservedFor ? 'gold' : bay && bay.blockedByBin ? 'bin' : 'std';
    if (o._mode === mode) return; o._mode = mode;
    const g = this.g, gold = mode === 'gold', bin = mode === 'bin';
    o.glow.material = gold ? this.goldGlow : bin ? this.redGlow : g.bayGlowMat; o.beam.material = gold ? this.goldBeam : bin ? this.redBeam : g.beamMat; o.p.material = gold ? this.starMat : bin ? this.binMat : g.pMat;
  }

  // =================================================================== campervan helpers
  campApply(a) {
    const g = this.g, P = this.focus(); if (!P) return false;
    const free = g.bays.filter(b => this.bayFree(b)); if (!free.length) return false;
    const slot = this.freeSlot(P.x, P.y, 10, 36, P, true) || this.freeSlot(P.x, P.y, 8, 90, P); if (!slot) return false;
    let far = free[0]; for (const b of free) if (Math.hypot(b.x - P.x, b.y - P.y) > Math.hypot(far.x - P.x, far.y - P.y)) far = b;
    const nb = this.swapBay(far, slot, false); if (!nb) return false;
    nb.reservedFor = P; a.bay = nb; a.mx = nb.x; a.my = nb.y; g.showBays();
    g.fx.poof(far.x, far.y, 2, 0xffffff, 12); g.fx.poof(nb.x, nb.y, 2, 0xffd23f, 18);
    // the camper pulls out of the space and drives off
    const ex = Math.cos(slot.h), ey = Math.sin(slot.h), away = (slot.x - P.x) * ex + (slot.y - P.y) * ey >= 0 ? 1 : -1;
    a.cx = slot.x; a.cy = slot.y; a.ch = Math.atan2(ey * away, ex * away); a.cv = 0; a.ct = 0; a.cOff = 0;
    this.camper.visible = true; g.audio.sfx('horn', { vol: this.vol(slot.x, slot.y, .8), rate: .75 });
    this.addIcon(a, 'star', null, nb.x, nb.y, 7);
    if (!a.chip && !this.cardOn) this.showChip(a);
    return true;
  }
}

// ===================================================================== the 20 handlers
// start(a, forced) -> false if it can't happen right now; tick(a, dt) sim; sync(a, dt, t) visuals; end(a) cleanup.
const H = {
  // ------------------------------------------------------------------ BAD
  dog: {
    start(a, forced) {
      const P = this.focus(), q = this.aheadVis(P, 14, 32, forced); if (!q) return false;
      const w = q.e.w, side = Math.random() < .5 ? 1 : -1;
      Object.assign(a, { q, side, L0: -side * (w / 2 - .2), L1: side * (w / 2 + 1.4), x: q.x, y: q.y, mx: q.x, my: q.y });
      this.stopLineAcross(a, q, true);
      a.sw = this.addStatic(a, q.x, q.y, .65, 'dog'); a.sd = this.addStatic(a, q.x, q.y, .7, 'dog');
      this.walker.visible = this.dog.visible = this.lead.visible = true;
      this.ring(a, q.x, q.y, 5); this.addIcon(a, 'dog', null, q.x, q.y, 8.2);
      this.g.audio.sfx('dog_bark', { vol: this.vol(q.x, q.y) });
      H.dog.place.call(this, a);
    },
    // walker progress: walks, stops while the dog has a sniff mid-road, walks on (looking at her phone throughout)
    u(t) { return t < 2.1 ? t / 4.4 : t < 3.0 ? 2.1 / 4.4 : Math.min(1, (t - .9) / 4.4); },
    place(a) {
      const q = a.q, u = H.dog.u(a.t), lw = a.L0 + (a.L1 - a.L0) * u, sniff = a.t > 2.1 && a.t < 3.0;
      const ld = lw + a.side * (sniff ? .4 : 1.3), wob = Math.sin(a.t * 6) * .35;
      const nx = -q.ty, ny = q.tx, along = sniff ? .6 : wob;
      a.wx = q.x + nx * lw; a.wy = q.y + ny * lw; a.dx = q.x + nx * ld + q.tx * along; a.dy = q.y + ny * ld + q.ty * along;
      a.sw.x = a.wx; a.sw.y = a.wy; a.sd.x = a.dx; a.sd.y = a.dy;
      a.hd = Math.atan2(ny * a.side, nx * a.side); a.moving = !(sniff || u >= 1);
    },
    tick(a) {
      H.dog.place.call(this, a);
      const P = this.g.player; if (P && Math.hypot(P.x - a.dx, P.y - a.dy) < 9 && Math.abs(P.speed) > 3 && (!a.barkT || performance.now() - a.barkT > 900)) { a.barkT = performance.now(); this.g.audio.sfx('dog_bark', { vol: .8 }); }
      if (a.t > 4.9 && a.stops) this.dropStops(a); // she's on the far pavement: road's clear
    },
    sync(a, dt, t) {
      const W = this.walker, D = this.dog;
      W.position.set(a.wx, .1, -a.wy); W.rotation.y = a.hd; this.walkAnim(W, t, a.moving, 8);
      D.position.set(a.dx, .1, -a.dy); D.rotation.y = a.moving ? a.hd : a.hd + Math.sin(t * 3) * .6;
      const di = D.userData.inner; di.position.y = Math.abs(Math.sin(t * 13)) * (a.moving ? .14 : .04); di.rotation.z = Math.sin(t * 13) * .06;
      // the lead: from her left hand to the collar
      const hx = a.wx + Math.cos(a.hd - Math.PI / 2) * .58, hy = a.wy + Math.sin(a.hd - Math.PI / 2) * .58;
      const cx = a.dx + Math.cos(D.rotation.y) * .65, cy = a.dy + Math.sin(D.rotation.y) * .65;
      const L = this.lead, len = Math.hypot(cx - hx, cy - hy, .4) || .1;
      L.position.set((hx + cx) / 2, 1.2, -(hy + cy) / 2); L.lookAt(cx, 1.15, -cy); L.scale.set(1, 1, len);
    },
    end() { this.walker.visible = this.dog.visible = this.lead.visible = false; },
  },

  ducks: {
    start(a, forced) {
      const P = this.focus(), q = this.aheadVis(P, 14, 32, forced); if (!q) return false;
      const w = q.e.w, side = Math.random() < .5 ? 1 : -1;
      Object.assign(a, { q, side, x: q.x, y: q.y, mx: q.x, my: q.y, L0: -side * (w / 2 - 1.5), span: w + 4.2, ds: [] });
      this.stopLineAcross(a, q, true);
      for (let k = 0; k < 5; k++) { a.ds.push({ x: q.x, y: q.y, h: 0, vx: 0, vy: 0, z: 0, st: this.addStatic(a, q.x, q.y, k ? .55 : .75, 'duck') }); this.ducks[k].visible = true; }
      this.ring(a, q.x, q.y, 5); this.addIcon(a, 'ducks', null, q.x, q.y, 7.5);
      this.g.audio.sfx('duck_quack', { vol: this.vol(q.x, q.y) });
      H.ducks.tick.call(this, a, 0);
    },
    scatter(a, by) {
      a.scatter = true; a.dur = Math.min(a.dur, a.t + 2); a.sct = a.t;
      this.dropStops(a);
      for (const d of a.ds) { const ang = Math.atan2(a.q.tx, -a.q.ty) + (Math.random() < .5 ? 0 : Math.PI) + rand(-.7, .7); d.vx = Math.cos(ang) * rand(5, 8); d.vy = Math.sin(ang) * rand(5, 8); d.h = ang; }
      this.g.audio.sfx('duck_quack', { vol: this.vol(a.x, a.y, 1), rate: 1.2 });
      this.g.juice.pop(a.x, a.y, 'QUACK! QUACK!', 'hit', 4, 1.2); this.g.fx.poof(a.x, a.y, 2.5, 0xffffff, 16);
      if (by === this.g.player) this.g.addScore(25, a.x, a.y, 'SHOOED!');
    },
    tick(a, dt) {
      const q = a.q, nx = -q.ty, ny = q.tx;
      if (!a.scatter) {
        const v = a.span / 5.8;
        a.ds.forEach((d, k) => { const lat = a.L0 + a.side * (v * a.t - k * 1.25); d.x = q.x + nx * lat; d.y = q.y + ny * lat; d.h = Math.atan2(ny * a.side, nx * a.side); });
        // rivals stuck behind them lean on the horn
        if (a.t > 1.6) for (const c of this.g.cars) if (c.ai && !c.isPlayer && c.state === 'drive' && Math.abs(c.speed) < 1 && Math.hypot(c.x - a.x, c.y - a.y) < 16 && Math.random() < dt * .5) { this.g.honk(c); break; }
      } else {
        for (const d of a.ds) { d.x += d.vx * dt; d.y += d.vy * dt; }
        if (a.t - a.sct > .35 && a.statics) this.dropStatics(a);
      }
      for (const d of a.ds) if (d.st) { d.st.x = d.x; d.st.y = d.y; }
    },
    sync(a, dt, t) {
      a.ds.forEach((d, k) => {
        const g = this.ducks[k], m = g.userData.inner;
        g.position.set(d.x, .1, -d.y); g.rotation.y = d.h;
        if (a.scatter) { m.position.y = Math.abs(Math.sin(t * 16 + k)) * .6; m.rotation.z = Math.sin(t * 30 + k) * .3; }
        else { m.position.y = Math.abs(Math.sin(t * 11 + k)) * .08; m.rotation.z = Math.sin(t * 11 + k) * .18; }
      });
    },
    end(a) { this.ducks.forEach(d => d.visible = false); if (a.scatter && a.ds) for (const d of a.ds) this.g.fx.poof(d.x, d.y, .5, 0xffffff, 3); },
  },

  binday: {
    start(a, forced) {
      const g = this.g, W = this.world, P = this.focus(); let best = null, bs = 1e9;
      const freeBays = g.bays.filter(b => !b.taken); // never park the lorry on a free space, or wall one off down a cul-de-sac
      const movers = [...g.cars, ...this.npcs.filter(n => n.on).map(n => n.car)].filter(c => c.state === 'drive');
      const fx = Math.cos(P.h), fy = Math.sin(P.h);
      const edgeOk = (e) => { // the lorry may block e: everything stays connected, nobody gets walled into a cul-de-sac
        if (e.len < 30 || W.blocked.has(e.i) || (e.deadEnd && freeBays.some(b => b.e === e))) return null;
        const on = movers.filter(c => !c.isPlayer && W.project(c.x, c.y).e === e);
        if (e.deadEnd && on.length) return null;
        W.blocked.add(e.i); const ok = this.connected(); W.blocked.delete(e.i); return ok ? on : null;
      };
      // first choice: on your road (or the next one) 18-45 m ahead, so you see it and have to go round
      for (let dd = 18; dd <= 45 && !best; dd += 3) {
        const q = this.ahead(P, dd), e = q.e, on = edgeOk(e); if (!on) continue;
        const s = clamp(q.s, 7.5, e.len - 7.5), mouth = s < 10 ? e.a : s > e.len - 10 ? e.b : -1;
        if (mouth >= 0 && W.nodes[mouth].edges.length < 2) continue;
        const p = W.pointAt(e, s); if (!this.clearOfCars(p.x, p.y, 6.5) || Math.hypot(p.x - P.x, p.y - P.y) < 9) continue;
        if (on.some(c => (c.x - p.x) * Math.cos(c.h) + (c.y - p.y) * Math.sin(c.h) < 0 || Math.hypot(c.x - p.x, c.y - p.y) < 22)) continue;
        best = { e, s, p, mouth };
      }
      if (!best) for (const e of W.edges) {
        if (e.len < 30 || W.blocked.has(e.i) || (e.deadEnd && freeBays.some(b => b.e === e))) continue;
        // nobody (bar the player, who can turn round) may be heading into the lorry or stuck down a cul-de-sac behind it
        const on = movers.filter(c => !c.isPlayer && W.project(c.x, c.y).e === e);
        if (e.deadEnd && on.length) continue;
        W.blocked.add(e.i); const ok = this.connected(); W.blocked.delete(e.i); if (!ok) continue;
        // junction mouths, or anywhere along the street (bin lorries stop wherever they like)
        for (let s = 7.5; s <= e.len - 7.5; s += 3) {
          const mouth = s < 10 ? e.a : s > e.len - 10 ? e.b : -1;
          if (mouth >= 0 && W.nodes[mouth].edges.length < 2) continue;
          if (freeBays.some(b => b.e === e && Math.abs(b.s - s) < 8)) continue;
          const p = W.pointAt(e, s), d = Math.hypot(p.x - P.x, p.y - P.y);
          if (d < 9 || d > (forced ? 500 : 120) || !this.clearOfCars(p.x, p.y, 6.5)) continue;
          if (on.some(c => (c.x - p.x) * Math.cos(c.h) + (c.y - p.y) * Math.sin(c.h) < 0 || Math.hypot(c.x - p.x, c.y - p.y) < 22)) continue;
          const ahead = (p.x - P.x) * fx + (p.y - P.y) * fy > 0;
          const v = this.vis(p.x, p.y, 3, .3); if (!v && d > 80) continue;
          const sc = Math.abs(d - 15) + (v ? 0 : 45) + (ahead ? 0 : 6) + Math.random() * 4;
          if (sc < bs) { bs = sc; best = { e, s, p, mouth }; }
        }
      }
      if (!best) return false;
      const { e, s, p, mouth } = best, h = Math.atan2(p.ty, p.tx), w = e.w;
      // inward: the lorry backs in along -inward. From the junction at a mouth; mid-street, from the far side (away from the player)
      const inward = mouth === e.a ? 1 : mouth === e.b ? -1 : Math.sign((P.x - p.x) * p.tx + (P.y - p.y) * p.ty) || 1;
      Object.assign(a, { e, x: p.x, y: p.y, mx: p.x, my: p.y, tx: p.tx, ty: p.ty, lh: h + (Math.random() < .5 ? 1 : -1) * (Math.PI / 2 - .35), inward, offDir: mouth >= 0 ? inward : -inward, w, gone: false });
      W.blocked.add(e.i); a.blocked = true; this.binBlock = { e, s };
      for (const c of g.cars) if (c.ai && c.state === 'drive') c.ai.repath();
      for (const n of this.npcs) if (n.on) n.car.ai.repath();
      // a wall across the street: lorry in the middle, bins and binmen in the gaps
      const nx = -p.ty, ny = p.tx;
      for (let o = -w / 2 + .5; o <= w / 2 - .4; o += 1.3) this.addStatic(a, p.x + nx * o, p.y + ny * o, .85);
      this.lorry.visible = true; this.binmen.forEach(b => b.visible = true); this.bins.forEach(b => b.visible = true);
      const pv = w / 2 + .65; // wheelie bins out on both pavements; the binmen fetch them
      [[-pv, .6], [-pv, -.8], [pv, .7], [pv, -.6]].forEach(([o, al], i) => { const b = this.bins[i]; b.position.set(p.x + nx * o + p.tx * al, .15, -(p.y + ny * o + p.ty * al)); b.rotation.set(0, Math.random() * 6, 0); });
      a.men = [[-1, 1.9], [1, -1.8]];
      this.ring(a, p.x, p.y, 5.5); this.addIcon(a, 'binday', null, p.x, p.y, 8);
      g.audio.sfx('reverse_beep', { vol: this.vol(p.x, p.y, 1) });
      const near = g.cars.find(c => c.ai && !c.isPlayer && c.state === 'drive' && Math.hypot(c.x - p.x, c.y - p.y) < 50);
      if (near && Math.random() < .6) g.juice.bubble(near, pick(LINES.bin));
    },
    tick(a) {
      if (a.t >= 15 && !a.gone) { // collected: lorry pulls away, street reopens
        a.gone = true; this.dropStatics(a); this.world.blocked.delete(a.e.i); a.blocked = false; this.binBlock = null; a.mx = null;
        for (const c of this.g.cars) if (c.ai && c.state === 'drive' && c.ai.mode === 'seek') c.ai.repath();
        this.binmen.forEach(b => b.visible = false); this.bins.forEach(b => b.visible = false);
        this.g.fx.poof(a.x, a.y, 2.5, 0xffffff, 14); this.g.audio.sfx('reverse_beep', { vol: this.vol(a.x, a.y, .6), rate: 1.1 });
        if (a.icons) for (const i of a.icons) { i.on = false; i.s.visible = false; } if (a.ring) { a.ring.on = false; a.ring.m.visible = false; }
      }
    },
    sync(a, dt, t) {
      // reverses in over 1.6 s, sits there, drives off at 15 s
      const k = a.t < 1.6 ? 1 - smooth(a.t / 1.6) : 0, go = a.t > 15 ? Math.min(1, (a.t - 15) / 1.5) : 0;
      const along = -a.inward * k * 11 + a.offDir * go * go * 16; // backs in, sits there, drives off
      this.lorry.position.set(a.x + a.tx * along, 0, -(a.y + a.ty * along)); this.lorry.rotation.y = a.lh - (k + go) * .9;
      // binmen shuttle between the pavement and the back of the lorry
      if (!a.gone) a.men.forEach(([sd, al], i) => {
        const m = this.binmen[i], ph = t * 1.1 + i * 2, o = sd * (1.6 + (a.w / 2 - 1.1) * (.5 - .5 * Math.cos(ph)));
        m.position.set(a.x - a.ty * o + a.tx * al, .1, -(a.y + a.tx * o + a.ty * al)); m.rotation.y = Math.atan2(a.tx * sd, -a.ty * sd) + (Math.sin(ph) > 0 ? 0 : Math.PI);
        this.walkAnim(m, t, true, 7);
      });
    },
    end(a) {
      this.binBlock = null;
      if (a.blocked) { this.world.blocked.delete(a.e.i); for (const c of this.g.cars) if (c.ai && c.state === 'drive') c.ai.repath(); }
      this.lorry.visible = false; this.binmen.forEach(b => b.visible = false); this.bins.forEach(b => b.visible = false);
    },
  },

  pothole: {
    start(a, forced) {
      const h = this.holes.find(h => !h.on); if (!h) return false;
      const P = this.focus(), q = this.aheadVis(P, 12, 28, forced); if (!q) return false;
      const lane = Math.min(1.05, q.e.w / 2 - 2);
      const x = q.x - q.ty * lane, y = q.y + q.tx * lane;
      if (this.world.sd(x, y) < 1.6) return false;
      h.on = true; h.x = x; h.y = y; h.m.position.set(x, .072, -y); h.m.rotation.y = Math.random() * 6; h.m.visible = true; h.t = 0;
      Object.assign(a, { x, y, mx: x, my: y, h });
      this.ring(a, x, y, 3); this.addIcon(a, 'pothole', null, x, y, 5);
      this.g.fx.poof(x, y, 1.6, 0x6b655d, 16); this.g.audio.sfx('bin_crash', { vol: this.vol(x, y, .6), rate: .6 });
    },
    sync(a) { const k = Math.min(1, a.t / .35); a.h.m.scale.setScalar(.2 + .8 * (1 - (1 - k) * (1 - k))); },
  },
  // (pothole hits are handled in Events.update so they last the whole game)

  roadworks: {
    start(a, forced) {
      const g = this.g, P = this.focus(), q = this.aheadVis(P, 15, 36, forced, 4.5, .3); if (!q) return false;
      const w = q.e.w, nx = -q.ty, ny = q.tx;
      Object.assign(a, { q, x: q.x, y: q.y, mx: q.x, my: q.y, phase: -1, side: new Map(), fined: new Set(), skip: new Set() });
      for (const c of g.cars) if (c.ai && !c.isPlayer && c.p.rude && Math.random() < .35) a.skip.add(c); // some rivals just go for it
      this.stopLineAcross(a, q, true, a.skip);
      // lights on both pavements, white stop line, barriers + Affinity board along the left pavement past the line
      const hd = Math.atan2(q.ty, q.tx);
      [1, -1].forEach((sd, i) => { const L = this.tlights[i], o = sd * (w / 2 + .7); L.position.set(q.x + nx * o, .1, -(q.y + ny * o)); L.rotation.y = Math.atan2(-q.tx, q.ty); L.visible = true; }); // lamps face oncoming traffic
      this.stopLine.position.set(q.x, .075, -q.y); this.stopLine.rotation.y = hd; this.stopLine.scale.set(1, 1, w - .4); this.stopLine.visible = true;
      // barriers round the dig on the near pavement, either side of the left light; Affinity board on a post just past it
      const bo = w / 2 + .55;
      this.barriers.forEach((b, i) => { const al = [-2.3, 2.3, 4.6][i]; b.position.set(q.x + q.tx * al + nx * bo, .15, -(q.y + q.ty * al + ny * bo)); b.rotation.y = hd; b.visible = true; });
      const sx = q.x + q.tx * 3.4 + nx * (w / 2 + 1.2), sy = q.y + q.ty * 3.4 + ny * (w / 2 + 1.2);
      this.signPost.position.set(sx, .15, -sy); this.affSign.position.set(sx, 3.1, -sy); this.signPost.visible = this.affSign.visible = true;
      for (const c of g.cars) if (c.state === 'drive') a.side.set(c, Math.sign((c.x - q.x) * q.tx + (c.y - q.y) * q.ty) || 1);
      H.roadworks.setLight.call(this, a, 0);
    },
    setLight(a, ph) {
      if (a.phase === ph) return; a.phase = ph;
      const on = [this.lampA, this.lampR, this.lampG][ph], col = ['#ffb000', '#ff2a2a', '#25e06c'][ph], slot = [1, 0, 2][ph];
      for (const L of this.tlights) { L.userData.lamps.forEach((m, i) => m.material = i === slot ? on : this.lampOff); L.userData.glow.material.color.set(col); }
      this.g.audio.sfx('traffic_light', { vol: this.vol(a.x, a.y, .9), rate: ph === 2 ? 1.25 : 1 });
      if (ph === 2) { this.dropStops(a); a.good = true; }
    },
    tick(a) {
      const ph = a.t < 1.2 ? 0 : a.t < 7.2 ? 1 : 2; H.roadworks.setLight.call(this, a, ph);
      const g = this.g, q = a.q;
      for (const c of g.cars) {
        if (c.state !== 'drive') continue;
        const s = Math.sign((c.x - q.x) * q.tx + (c.y - q.y) * q.ty) || 1, was = a.side.get(c); a.side.set(c, s);
        if (ph !== 1 || was === undefined || was === s || a.fined.has(c)) continue;
        if (Math.abs((c.x - q.x) * -q.ty + (c.y - q.y) * q.tx) > q.e.w / 2 + 1) continue;
        a.fined.add(c); g.audio.sfx('camera_flash', { vol: this.vol(c.x, c.y, 1) }); g.fx.poof(c.x, c.y, 1.4, 0xffffff, 14);
        if (c === g.player) { this.flash(); g.addScore(-100, c.x, c.y, 'RED LIGHT!'); g.shake = Math.max(g.shake || 0, .5); g.stats && g.stats.fines++; }
        else { g.juice.pop(c.x, c.y, 'FINED £100', 'neg', 4, 1.3); if (Math.random() < .6) g.juice.bubble(c, pick(LINES.red)); }
      }
    },
    sync(a, dt, t) { const s = 3.4 + Math.sin(t * 6) * .5; for (const L of this.tlights) L.userData.glow.scale.set(s, s, 1); },
    end() { this.tlights.forEach(L => L.visible = false); this.barriers.forEach(b => b.visible = false); this.stopLine.visible = this.signPost.visible = this.affSign.visible = false; },
  },

  schoolrun: {
    start(a) {
      const g = this.g, P = this.focus(), W = this.world; let n = 0;
      const tries = [[P.h, 24], [P.h, 18], [P.h + Math.PI, 18], [P.h + Math.PI, 36], [P.h, 42], [P.h, 60], [P.h + Math.PI, 55]];
      for (const [hh, dist] of tries) {
        if (n >= 2) break;
        const q = this.ahead(P, dist, hh), lane = 1.05, toward = hh === P.h ? -1 : 1; // one oncoming, one following
        const tx = q.tx * toward, ty = q.ty * toward, x = q.x - ty * lane, y = q.y + tx * lane;
        if (W.sd(x, y) < 1.6 || !this.clearOfCars(x, y, 10)) continue;
        const N = this.npcs[n++], c = N.car;
        c.place(x, y, Math.atan2(ty, tx)); c.state = 'drive'; c.jump = 0; c.spinT = 0; c.holdT = 0; c.boingT = 0; c.root.visible = true; N.label.visible = true; N.on = true;
        c.ai.lure = null; c.ai.setCruise(); N.lureT = 0; g.fx.poof(x, y, 2, 0xffffff, 14);
      }
      if (!n) return false;
      this.npcOn = true; this._tDirty = true;
      a.mx = null; // NPC dots are drawn live
      for (const N of this.npcs) if (N.on) (a.icons ||= []).push(this.icon('schoolrun', N.car));
      g.audio.sfx('horn', { vol: .5, rate: .8 });
      const near = g.cars.find(c => c.ai && !c.isPlayer && c.state === 'drive' && this.distP(c.x, c.y) < 40); if (near) g.juice.bubble(near, pick(LINES.school));
    },
    tick(a, dt) {
      const g = this.g, P = g.player;
      for (const N of this.npcs) {
        if (!N.on) continue; const c = N.car;
        // keep crawling round near the player
        if ((N.lureT -= dt) <= 0 && P && P.state !== 'out') { N.lureT = 3; const pr = this.world.project(P.x, P.y); N.lure.e = pr.e; N.lure.s = pr.s; c.ai.lure = [N.lure]; if (Math.hypot(c.x - P.x, c.y - P.y) > 35) c.ai.repath(); }
        let ctl;
        if (c.holdT > 0) ctl = this.holdControl(c, dt); else if (c.spinT > 0) ctl = { throttle: 0, steer: 0, brake: .25 }; else ctl = c.ai.control(dt, g);
        c.physics(dt, ctl);
      }
    },
    end() {
      for (const N of this.npcs) { if (N.on) this.g.fx.poof(N.car.x, N.car.y, 2.2, 0xffffff, 16); N.on = false; N.car.root.visible = false; N.label.visible = false; N.car.holdT = 0; }
      this.npcOn = false; this._tDirty = true;
    },
  },

  speedcam: {
    start(a, forced) {
      const g = this.g, W = this.world, P = this.focus(); let best = null, bs = 1e9;
      // parked up on the pavement beside the road, near the player and on screen
      const L = 3.25 * K;
      for (const [hh, ds] of [[P.h, [3, 6, 9, 12, 15, 18, 22, 26]], [P.h + Math.PI, [3, 6, 9, 12]]]) for (const dist of ds) {
        const q = this.ahead(P, dist, hh), e = q.e;
        for (const side of [1, -1]) for (const lat of [1.35, 1.6, 1.15]) {
          const off = (e.w / 2 + lat) * side, x = q.x - q.ty * off, y = q.y + q.tx * off;
          const ok = this.onPave(x, y) && [-1, 1].every(k => this.onPave(x + q.tx * k * (L / 2 - .2) + q.ty * side * .8, y + q.ty * k * (L / 2 - .2) - q.tx * side * .8) && this.onPave(x + q.tx * k * (L / 2 - .2) - q.ty * side * .8, y + q.ty * k * (L / 2 - .2) + q.tx * side * .8))
            && [-1, 0, 1].every(k => this.clearOfFurniture(x + q.tx * k * 1.2, y + q.ty * k * 1.2, 1.5));
          if (!ok) continue;
          const v = this.vis(x, y, 2.5, .3); if (!v && !forced) continue;
          // the camera looks north: a van on a south-side pavement hides behind the houses in front of it
          const sc = Math.abs(dist - 13) * (hh === P.h ? 1 : 2) + (v ? 0 : 60) + (y < q.y - .5 ? 14 : 0) + Math.random() * 3;
          if (sc < bs) bs = sc, best = { x, y, h: Math.atan2(q.ty, q.tx) + (Math.random() < .5 ? Math.PI : 0) };
          break;
        }
      }
      if (!best) return false;
      const { x, y, h } = best; Object.assign(a, { x, y, mx: x, my: y, cd: 0, rcd: new Map(), fl: 0 });
      this.camVan.position.set(x, .15, -y); this.camVan.rotation.y = h; this.camVan.visible = true;
      this.camSign.position.set(x, 4.6, -y); this.camSign.visible = true;
      for (const k of [-1, 0, 1]) this.addStatic(a, x + Math.cos(h) * k * (L / 2 - 1.1), y + Math.sin(h) * k * (L / 2 - 1.1), 1);
      this.ring(a, x, y, 4.5);
      g.audio.sfx('camera_flash', { vol: this.vol(x, y, .7) });
    },
    tick(a, dt) {
      const g = this.g, P = g.player; a.cd -= dt;
      if (P && P.state === 'drive' && Math.abs(P.speed) > SPEED_LIMIT && a.cd <= 0) {
        a.cd = 1; this.flash(); a.fl = .25; g.audio.sfx('camera_flash', { vol: 1 }); g.addScore(-50, P.x, P.y, 'FLASHED!'); g.stats && g.stats.fines++;
      }
      for (const c of g.cars) {
        if (c.isPlayer || c.state !== 'drive' || Math.abs(c.speed) <= SPEED_LIMIT) continue;
        const cd = a.rcd.get(c) || 0; if (performance.now() - cd < 1600) continue;
        a.rcd.set(c, performance.now()); g.fx.poof(c.x, c.y, 1.2, 0xffffff, 10);
        if (this.distP(c.x, c.y) < 45) { g.audio.sfx('camera_flash', { vol: this.vol(c.x, c.y, .5) }); if (Math.random() < .25) g.juice.bubble(c, pick(LINES.speed), 1.8); }
      }
      if (a.fl > 0) a.fl -= dt;
    },
    sync(a, dt, t) { const s = this.camFlashS; s.visible = a.fl > 0 || Math.sin(t * 4) > .96; s.position.set(a.x, 3.2, -a.y); },
    end() { this.camVan.visible = this.camSign.visible = this.camFlashS.visible = false; },
  },

  fog: {
    start(a) {
      const S = this.scene; a.n0 = S.fog.near; a.f0 = S.fog.far; a.c0 = S.fog.color.clone(); a.b0 = S.background.clone(); a.fc = new THREE.Color('#d3dadf'); a.pT = 0;
      this.g.audio.sfx('whoosh', { vol: .6, rate: .5 });
    },
    tick(a, dt) {
      const k = a.t < 1.8 ? smooth(a.t / 1.8) : a.t > a.dur - 2.2 ? smooth((a.dur - a.t) / 2.2) : 1;
      this.fogK = k; const S = this.scene;
      S.fog.near = a.n0 + (16 - a.n0) * k; S.fog.far = a.f0 + (78 - a.f0) * k;
      S.fog.color.copy(a.c0).lerp(a.fc, k); S.background.copy(a.b0).lerp(a.fc, k);
      const P = this.g.player; // banks of mist drifting past
      if (P && (a.pT -= dt) <= 0) { a.pT = .18; const ang = Math.random() * 6.28, r = rand(6, 26); this.g.fx.emit(P.x + Math.cos(ang) * r, P.y + Math.sin(ang) * r, rand(1, 4), rand(-.6, .6), rand(-.6, .6), .1, 0xeef2f5, .3 * k, rand(9, 15), 2.6, { grow: 3 }); }
    },
    end(a) { if (a.n0 !== undefined) { const S = this.scene; S.fog.near = a.n0; S.fog.far = a.f0; S.fog.color.copy(a.c0); S.background.copy(a.b0); } this.fogK = 0; },
  },

  whatsapp: {
    start(a) {
      const g = this.g, P = g.player; let R = this.rivals(); if (!R.length || !P) return false;
      R = R.sort((p, q) => Math.hypot(p.x - P.x, p.y - P.y) - Math.hypot(q.x - P.x, q.y - P.y)).slice(0, 2); // the two nearest come for you
      for (const c of R) { c.huntT = a.dur; this.addIcon(a, 'whatsapp', c); c.ai.anchor = P; if (Math.hypot(c.x - P.x, c.y - P.y) > 40) c.ai.repath(); if (g.state === 'scramble' && c.ai.mode === 'seek') g.aiPick(c); }
      g.audio.sfx('phone_ping', { vol: .9 }); g.after(() => g.audio.sfx('phone_ping', { vol: .7, rate: 1.12 }), 260);
      g.juice.bubble(R[0], pick(LINES.whatsapp));
    },
    tick(a) { for (const c of this.g.cars) if (c.huntT > 0) c.huntT = Math.max(0, a.dur - a.t); },
    end() { for (const c of this.g.cars) if (c.huntT > 0 || c.ai) { c.huntT = 0; if (c.ai && c.state === 'drive' && c.ai.mode === 'cruise') c.ai.repath(); } },
  },

  suspended: {
    start(a) {
      const g = this.g, P = this.focus(); let old = null, bd = 1e9;
      for (const b of g.bays) if (this.bayFree(b)) { const d = Math.hypot(b.x - P.x, b.y - P.y); if (d < bd) { bd = d; old = b; } }
      if (!old) return false;
      const slot = this.freeSlot(P.x, P.y, 20, 45) || this.freeSlot(P.x, P.y, 15, 55); if (!slot) return false; // still a space reasonably near
      const nb = this.swapBay(old, slot, true); if (!nb) return false;
      Object.assign(a, { x: old.x, y: old.y, mx: nb.x, my: nb.y, persist: true });
      const fx = Math.cos(old.h), fy = Math.sin(old.h);
      this.susCones.forEach((c, i) => { const k = (i - 1) * 2.2; c.position.set(old.x + fx * k, .1, -(old.y + fy * k)); c.visible = true; });
      const o = .9 * old.side, px = old.x + fy * o, py = old.y - fx * o; // on the kerb side of the bay
      this.susPost.position.set(px, .1, -py); this.susSign.position.set(px, 3.4, -py); this.susPost.visible = this.susSign.visible = true;
      g.fx.poof(old.x, old.y, 2.5, 0xffd23f, 18); g.fx.poof(nb.x, nb.y, 2, 0x36ff8f, 16);
      g.audio.sfx('whistle_warden', { vol: .8 });
      this.ring(a, old.x, old.y, 4.5); this.addIcon(a, 'suspended', null, old.x, old.y, 7);
    },
    tick(a) { if (a.t > 4 && a.ring) { a.ring.on = false; a.ring.m.visible = false; a.ring = null; } },
    end() { this.susCones.forEach(c => c.visible = false); this.susPost.visible = this.susSign.visible = false; },
  },

  // ------------------------------------------------------------------ GOOD
  campervan: {
    start(a) {
      a.persist = true;
      if (this.g.state === 'music') { a.pending = true; return; }
      if (!this.campApply(a)) return false;
    },
    tick(a, dt) {
      const P = this.g.player;
      if (a.bay && a.bay.reservedFor && (!P || P.state !== 'drive')) { a.bay.reservedFor = null; this.g.showBays(); a.mx = null; if (a.icons) for (const i of a.icons) { i.on = false; i.s.visible = false; } }
      if (a.cx !== undefined && this.camper.visible) {
        a.ct += dt; a.cv = Math.min(13, a.cv + dt * 7); a.cOff += a.cv * dt;
        if (a.ct > 2.6) { this.g.fx.poof(a.cx + Math.cos(a.ch) * a.cOff, a.cy + Math.sin(a.ch) * a.cOff, 2.4, 0xffffff, 14); this.camper.visible = false; }
      }
    },
    sync(a) {
      if (!this.camper.visible) return;
      const x = a.cx + Math.cos(a.ch) * a.cOff, y = a.cy + Math.sin(a.ch) * a.cOff;
      this.camper.position.set(x, .1, -y); this.camper.rotation.y = a.ch;
    },
    end(a) { this.camper.visible = false; if (a.bay && a.bay.reservedFor) { a.bay.reservedFor = null; this.g.showBays(); } },
  },

  detector: {
    start(a) {
      const g = this.g, P = this.focus(); a.car = P;
      const d = this.detector, { stick, disc } = d.userData, x0 = P.L / 2 - .6, y0 = P.model.H * .85, x1 = P.L / 2 + 1.6, y1 = .3, len = Math.hypot(x1 - x0, y1 - y0);
      stick.scale.set(1, len, 1); stick.position.set((x0 + x1) / 2, (y0 + y1) / 2, 0); stick.rotation.set(0, 0, Math.atan2(-(x1 - x0), y1 - y0));
      disc.position.set(x1 + .2, y1, 0); d.visible = true; this.magnet.forEach(m => m.visible = true);
      g.toys.layCoins(P.x + Math.cos(P.h) * 30, P.y + Math.sin(P.h) * 30, 2, 0, 80);
      g.audio.sfx('magnet', { vol: .9 });
    },
    tick(a, dt) {
      const P = a.car, T = this.g.toys; if (!P || P.state !== 'drive') return;
      for (let i = 0; i < T.cn; i++) {
        const dx = P.x - T.cx[i], dy = P.y - T.cy[i]; if (dx > 12 || dx < -12 || dy > 12 || dy < -12) continue;
        const d = Math.hypot(dx, dy); if (d > 12 || d < .2) continue;
        const step = Math.min(d, (14 + (12 - d) * 2.5) * dt); T.cx[i] += dx / d * step; T.cy[i] += dy / d * step;
      }
    },
    sync(a, dt, t) {
      const P = a.car, d = this.detector;
      if (!P || P.state !== 'drive') { d.visible = false; this.magnet.forEach(m => m.visible = false); return; }
      d.position.set(P.x, (P.tilt.position.y || 0), -P.y); d.rotation.y = P.h + Math.sin(t * 5) * .35;
      this.magnet.forEach((m, i) => { const k = i ? .25 + ((t * .9) % 1) * .75 : 1; m.position.set(P.x, .14, -P.y); m.scale.set(k, 1, k); m.material.opacity = i ? .5 * (1 - (t * .9) % 1) : .28 + Math.sin(t * 6) * .08; });
    },
    end() { this.detector.visible = false; this.magnet.forEach(m => m.visible = false); },
  },

  coffee: {
    start(a) {
      const g = this.g, P = this.focus(); a.car = P;
      if (!P.item) { g.giveItem(P, 'espresso'); g.rollT = 0; g.updateItemBtn(); g.audio.sfx('item_ready', { vol: .8 }); }
      else { P.boostT = 2.5; P.boostMul = 1.6; g.audio.sfx('espresso_boost'); g.juice.pop(P.x, P.y, 'DOUBLE ESPRESSO!', 'turbo', 3.5, 1.2); }
      this.cup.visible = true; a.pT = 0;
    },
    tick(a, dt) { const P = a.car; if ((a.pT -= dt) <= 0 && P) { a.pT = .12; this.g.fx.puff(P.x, P.y, P.model.H + 3.6 + a.t * 1.5, 0xffffff, 1); } },
    sync(a, dt, t) {
      const P = a.car; if (!P) return;
      const k = a.t / a.dur, s = k < .2 ? smooth(k / .2) * 1.6 : k > .78 ? (1 - smooth((k - .78) / .22)) * 1.6 : 1.6;
      this.cup.position.set(P.x, P.model.H + 1.6 + Math.min(1, k * 3) * 1.6 - (k > .78 ? (k - .78) * 8 : 0), -P.y); this.cup.rotation.set(-.75 + Math.sin(t * 4) * .12, t * 2.5, 0); this.cup.scale.setScalar(Math.max(.01, s * 1.15));
    },
    end() { this.cup.visible = false; },
  },

  permit: {
    start(a) {
      const g = this.g, P = this.focus(); a.car = P; P.immuneT = a.dur; P.clampT = 0; P.spinT = 0;
      this.halo.visible = true; this.addIcon(a, 'permit', P); a.sT = 0;
      g.audio.sfx('level_up', { vol: .6 }); g.fx.poof(P.x, P.y, 2, 0xffd23f, 18);
    },
    tick(a, dt) {
      const P = a.car; if (!P) return; P.immuneT = Math.max(0, a.dur - a.t);
      if ((a.sT -= dt) <= 0 && P.state === 'drive') { a.sT = .07; this.g.fx.sparkle(P.x + rand(-1.4, 1.4), P.y + rand(-1.4, 1.4)); }
    },
    sync(a, dt, t) { const P = a.car; if (!P || P.state !== 'drive') { this.halo.visible = false; return; } this.halo.visible = true; const s = P.L * 1.55 + Math.sin(t * 7) * .35; this.halo.position.set(P.x, .2, -P.y); this.halo.rotation.y = t * 1.5; this.halo.scale.set(s, 1, s); this.haloMat.opacity = .75 + Math.sin(t * 9) * .2; },
    end(a) { if (a.car) a.car.immuneT = 0; this.halo.visible = false; },
  },

  bluelights: {
    start(a) {
      // from ~40 m ahead of the player, down their street past them, and on to ~45 m behind
      const g = this.g, W = this.world, P = this.focus(), q = this.ahead(P, 40), pt = W.pointAt(q.e, q.s), back = this.ahead(P, 45, P.h + Math.PI);
      const from = { e: q.e, s: q.s, tx: pt.tx, ty: pt.ty }, hd = Math.atan2(-q.ty, -q.tx);
      const r = W.route(from, hd, back.e, back.s), steps = r && r.cost < 160 ? r.steps : W.cruise(from, hd);
      const pts = W.sampleSteps(steps, 1.2, 2); if (pts.length < 12) return false;
      a.path = pts; a.pi = 0; a.pd = 0; a.x = pts[0].x; a.y = pts[0].y; a.h = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x); a.gone = false;
      const hold = g.state === 'scramble' ? 2.6 : 5;
      for (const c of g.cars) if (!c.isPlayer && c.state === 'drive') { c.holdT = hold; c.holdDur = hold; c.holdMode = 'pull'; }
      for (const N of this.npcs) if (N.on) { N.car.holdT = hold; N.car.holdDur = hold; N.car.holdMode = 'pull'; }
      const L = 3.25 * K; a.cs = [-1, 0, 1].map(k => ({ k: k * (L / 2 - 1.1), s: this.addStatic(a, a.x, a.y, 1.1) }));
      this.amb.visible = true; this.amb.position.set(a.x, 0, -a.y);
      g.audio.sfx('siren', { vol: .75 }).then(s => { if (!s) return; if (a.ended) { try { s.stop(); } catch { } return; } s.loop = true; a.siren = s; });
      const near = this.rivals().sort((p, q2) => this.distP(p.x, p.y) - this.distP(q2.x, q2.y))[0]; if (near) g.juice.bubble(near, pick(LINES.blue));
    },
    tick(a, dt) {
      if (a.gone) return;
      const pts = a.path; let step = 15 * dt;
      while (step > 0 && a.pi < pts.length - 1) {
        const p = pts[a.pi + 1], dx = p.x - a.x, dy = p.y - a.y, d = Math.hypot(dx, dy);
        if (d <= step) { a.x = p.x; a.y = p.y; a.pi++; step -= d; } else { a.x += dx / d * step; a.y += dy / d * step; step = 0; }
      }
      const la = pts[Math.min(pts.length - 1, a.pi + 3)], want = Math.atan2(la.y - a.y, la.x - a.x);
      let dh = want - a.h; while (dh > Math.PI) dh -= 2 * Math.PI; while (dh < -Math.PI) dh += 2 * Math.PI; a.h += dh * Math.min(1, dt * 6);
      for (const c of a.cs) if (c.s) { c.s.x = a.x + Math.cos(a.h) * c.k; c.s.y = a.y + Math.sin(a.h) * c.k; }
      a.mx = a.x; a.my = a.y;
      if (a.pi >= pts.length - 1 || a.t > a.dur - .1) { a.gone = true; this.g.fx.poof(a.x, a.y, 2.5, 0xffffff, 16); this.amb.visible = false; this.dropStatics(a); a.mx = null; if (a.siren) { try { a.siren.stop(); } catch { } a.siren = null; } }
    },
    sync(a, dt, t) {
      if (a.gone) return;
      this.amb.position.set(a.x, 0, -a.y); this.amb.rotation.y = a.h;
      const on = Math.sin(t * 22) > 0; this.ambLamps[0].material = on ? this.blueOn : this.blueOff; this.ambLamps[1].material = on ? this.blueOff : this.blueOn;
      this.ambGlows[0].visible = on; this.ambGlows[1].visible = !on;
    },
    end(a) { this.amb.visible = false; if (a.siren) { try { a.siren.stop(); } catch { } a.siren = null; } },
  },

  ocado: {
    start(a) {
      const g = this.g, R = this.rivals(), P = this.focus(); if (!R.length || !P) return false;
      // the rival nearest you (on screen if possible) stops dead to sign for the shopping; the van pulls up beside them
      let best = null, bd = 1e9;
      for (const c of R) { const d = Math.hypot(c.x - P.x, c.y - P.y) + (this.vis(c.x, c.y, 1, .3) ? 0 : 25); if (d < bd) { bd = d; best = c; } }
      if (g.state === 'scramble') a.dur = 4;
      a.car = best; best.holdT = a.dur; best.holdDur = a.dur; best.holdMode = 'stop'; best.vx *= .3; best.vy *= .3;
      this.addIcon(a, 'ocado', best); g.juice.bubble(best, pick(LINES.ocado), 3);
      g.audio.sfx('phone_ping', { vol: this.vol(best.x, best.y, 1), rate: .9 }); g.audio.sfx('horn', { vol: this.vol(best.x, best.y, .6), rate: 1.2 });
      a.mx = best.x; a.my = best.y; a.vt = 0;
      // the van pulls up right in front of them (decor only: no collider, so nobody gets stuck behind it)
      const fx = Math.cos(best.h), fy = Math.sin(best.h), off = best.L * .5 + 3.25 * K * .5 + .9;
      a.vx = best.x + fx * off; a.vy = best.y + fy * off; a.vh = best.h;
      this.ocadoVan.visible = true; g.fx.poof(a.vx, a.vy, 2, 0xffffff, 14);
    },
    tick(a) { const c = a.car; if (c.state !== 'drive') { a.done = true; return; } c.holdT = Math.max(c.holdT, .05); a.mx = c.x; a.my = c.y; },
    sync(a, dt, t) { this.ocadoVan.position.set(a.vx, 0, -a.vy); this.ocadoVan.rotation.y = a.vh; this.ocadoVan.children[0].position.y = Math.abs(Math.sin(t * 3)) * .02; },
    end(a) { this.ocadoVan.visible = false; if (a.vx !== undefined) this.g.fx.poof(a.vx, a.vy, 1.6, 0xffffff, 10); if (a.car) { a.car.holdT = 0; a.car.ai?.repath(); } },
  },

  bells: {
    start(a) {
      const g = this.g, R = this.rivals(); if (!R.length) return false;
      for (const c of R) { c.wobbleT = a.dur; this.addIcon(a, 'note', c); }
      g.audio.sfx('bells', { vol: .9 });
      const P = g.player, near = R.sort((p, q) => Math.hypot(p.x - P.x, p.y - P.y) - Math.hypot(q.x - P.x, q.y - P.y))[0]; g.juice.bubble(near, pick(LINES.bells));
    },
    tick(a) { for (const c of this.g.cars) if (c.wobbleT > 0) c.wobbleT = Math.max(0, a.dur - a.t); },
    end() { for (const c of this.g.cars) c.wobbleT = 0; },
  },

  market: {
    start(a) {
      const g = this.g, P = this.focus(); this.coinMul = 2; g.toys.coinScale = 1.35;
      g.toys.layCoins(P.x, P.y, 4, 0, 130); g.audio.sfx('cash_register', { vol: .9 });
    },
    end() { this.coinMul = 1; this.g.toys.coinScale = 1; },
  },

  satnav: {
    start(a) {
      const g = this.g, P = this.focus(); a.car = P; a.rT = 0;
      if (!g.bays.some(b => !b.taken && !b.blockedByBin && (!b.reservedFor || b.reservedFor === P))) return false;
      P.speedMul = 1.2; this.nav.visible = true; H.satnav.route.call(this, a);
      g.audio.sfx('item_ready', { vol: .9, rate: 1.2 });
    },
    route(a) { // shortest route to the best free space, written into the ribbon
      const g = this.g, W = this.world, P = a.car, pr = W.project(P.x, P.y); let best = null;
      for (const b of g.bays) {
        if (b.taken || b.blockedByBin || (b.reservedFor && b.reservedFor !== P)) continue;
        const r = W.route(pr, P.h, b.e, b.s); if (r && (!best || r.cost < best.r.cost)) best = { r, b };
      }
      if (!best) { this.nav.geometry.setDrawRange(0, 0); return; }
      const pts = W.sampleSteps(best.r.steps, 0, 2); pts.unshift({ x: P.x, y: P.y }); pts.push({ x: best.b.x, y: best.b.y });
      a.mx = best.b.x; a.my = best.b.y;
      const geo = this.nav.geometry, pos = geo.attributes.position.array, uv = geo.attributes.uv.array, n = Math.min(this.navMax, pts.length);
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const p = pts[i], q = pts[Math.min(n - 1, i + 1)], o = pts[Math.max(0, i - 1)];
        let tx = q.x - o.x, ty = q.y - o.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
        if (i) acc += Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y);
        const hw = .8, k = i * 6;
        pos[k] = p.x - ty * hw; pos[k + 1] = .14; pos[k + 2] = -(p.y + tx * hw); pos[k + 3] = p.x + ty * hw; pos[k + 4] = .14; pos[k + 5] = -(p.y - tx * hw);
        uv[i * 4] = 0; uv[i * 4 + 1] = -acc / 1.6; uv[i * 4 + 2] = 1; uv[i * 4 + 3] = -acc / 1.6;
      }
      geo.attributes.position.needsUpdate = geo.attributes.uv.needsUpdate = true; geo.setDrawRange(0, Math.max(0, n - 1) * 6);
    },
    tick(a, dt) {
      const P = a.car; if (!P || P.state !== 'drive') { this.nav.visible = false; if (P) P.speedMul = 1; return; }
      if ((a.rT += dt) > .35) { a.rT = 0; H.satnav.route.call(this, a); }
    },
    sync(a, dt) { this.navTex.offset.y -= dt * 2.2; },
    end(a) { this.nav.visible = false; if (a.car) a.car.speedMul = 1; },
  },

  evri: {
    start(a) {
      const g = this.g, P = this.focus(), W = this.world; let n = 0;
      a.persist = true;
      for (const [dist, lat] of [[16, 1.3], [28, -1.3], [40, 1.1], [52, -1.1]]) {
        const q = this.ahead(P, dist); let x = q.x - q.ty * lat, y = q.y + q.tx * lat;
        if (W.sd(x, y) < 1.4) { x = q.x; y = q.y; }
        if (g.toys.addBox(x, y)) { n++; g.fx.poof(x, y, 1.2, 0xb98a55, 10); }
      }
      if (!n) return false;
      // parcels chucked onto the pavements along the way
      this.parcels.forEach((p, i) => {
        const q = this.ahead(P, 14 + i * 8), side = i % 2 ? 1 : -1, o = side * (q.e.w / 2 + .7);
        Object.assign(p, { on: true, x: q.x, y: q.y, tx: q.x - q.ty * o, ty: q.y + q.tx * o, z: 3 + Math.random() * 2, r: Math.random() * 6, delay: i * .12 });
        const T = (4 + Math.sqrt(16 + 28 * p.z)) / 14; p.vx = (p.tx - p.x) / T; p.vy = (p.ty - p.y) / T; p.vz = 4; p.m.visible = false;
      });
      a.mx = null; g.audio.sfx('pickup', { vol: .9, rate: .8 });
    },
    tick(a, dt) {
      for (const p of this.parcels) {
        if (!p.on) continue; if (p.delay > 0) { p.delay -= dt; continue; } p.m.visible = true;
        if (p.z > 0 || p.vz > 0) { p.vz -= 14 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z = Math.max(0, p.z + p.vz * dt); p.r += dt * 7; if (p.z === 0 && p.vz < 0) { p.vz = 0; p.vx = p.vy = 0; p.r = Math.round(p.r / (Math.PI / 2)) * Math.PI / 2 + .3; } }
      }
    },
    sync() { for (const p of this.parcels) if (p.on) { p.m.position.set(p.x, .1 + p.z, -p.y); p.m.rotation.set(p.z > 0 ? p.r : 0, p.r, 0); } },
    end() { for (const p of this.parcels) { p.on = false; p.m.visible = false; } },
  },
};
