// HUD juice: world-anchored score pop-ups, rival speech bubbles and the big style-bonus stack.
// DOM nodes are pooled; per frame we only write transforms/opacity.
// Declutter rules: at most one "big" (worded) pop on screen at a time (the rest queue up, briefly),
// small "+10" coin pops are free; at most two rival bubbles at once; nothing big while the style stack shows.
import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const v = new THREE.Vector3();

export const RIVAL_LINES = {
  Rupert: { steal: ['Do you know who I am?', "Daddy's space now.", 'Terribly sorry. Not sorry.'], stolen: ["I'll be writing to the council!", 'Do you know who I AM?!'], out: ['My solicitor will hear of this!', 'Fetch my driver.'], clamped: ['This is a RANGE ROVER!', 'I play golf with the chief constable!'] },
  Tamsin: { steal: ['Mummy needs this one, darling.', 'Pilates starts in five!'], stolen: ['Rude! I have a Peloton class!', 'Going on the village Facebook group.'], out: ['Ugh. Fine. Ocado it is.'], clamped: ['Unbelievable. UNBELIEVABLE.'] },
  Gaz: { steal: ['Oi oi!', 'Have that, son!', 'Get in!'], stolen: ["You're having a laugh!", 'Oi! That was mine!'], out: ['Spoons it is then.'], clamped: ["Who's done that?!", 'That\'s well out of order.'] },
  'Nana Pat': { steal: ["I've been parking here since 1962!", 'Manners cost nothing, dear.'], stolen: ['Well I never!', "I'm telling your mother."], out: ["I'll get the bus, then."], clamped: ["My Werther's are in there!"] },
  Dev: { steal: ['Too slow, bruv!', 'Zero to parked in 3.2!'], stolen: ['That was MY gap!', 'Bruv. BRUV.'], out: ['Gonna need a bigger exhaust.'], clamped: ['Not the alloys!'] },
  'Kev the Cab': { steal: ['Know a shortcut, don\'t I?', 'Meter\'s running, mate!'], stolen: ["I've had Rod Stewart in the back of this!", 'Unbelievable, guv.'], out: ["I don't go south of the river anyway."], clamped: ["That's my livelihood, that!"] },
  'The Vicar': { steal: ['Forgive me!', 'The Lord provides!'], stolen: ['Thou shalt not steal!', 'Bless you. Through gritted teeth.'], out: ['I shall pray for you all.'], clamped: ['Lord, give me strength.'] },
  Barbara: { steal: ['Coming through, love!', 'Mine! Ta-ra!'], stolen: ["I'm telling Sandra about you.", 'Going on Nextdoor, that.'], out: ['This is going on Nextdoor.'], clamped: ['Oh, for crying out loud!'] },
  _: { steal: ['Mine!', 'Ha! Too slow!'], stolen: ['Oi! That was mine!'], out: ['Not the Park & Ride!'], clamped: ['Oh, come ON!'], hit: ['Oi!', 'WHAT was that?!', 'My hair!', 'Watch it!'] },
};
// "Your mates as rivals": a mate's name borrows the personality (bubble lines) of the rival it replaced.
const ALIAS = {};
export function setRivalAliases(map) { for (const k in ALIAS) delete ALIAS[k]; Object.assign(ALIAS, map || {}); }
export function rivalLine(name, kind) {
  const L = (RIVAL_LINES[ALIAS[name] || name] || RIVAL_LINES._)[kind] || RIVAL_LINES._[kind];
  return L[Math.floor(Math.random() * L.length)];
}

export class Juice {
  constructor(camera) {
    this.camera = camera;
    const pops = $('pops'), bubs = $('bubbles');
    this.pops = []; this.bubs = [];
    for (let i = 0; i < 12; i++) { const d = document.createElement('div'); d.className = 'pop'; d.style.display = 'none'; pops.appendChild(d); this.pops.push({ d, t: 0, life: 0, x: 0, y: 0, h: 0, on: false }); }
    this.bigQ = []; this.bigOn = null;
    for (let i = 0; i < 2; i++) {
      const d = document.createElement('div'); d.className = 'bub'; d.style.display = 'none'; bubs.appendChild(d);
      this.bubs.push({ d, t: 0, life: 0, car: null, on: false });
    }
    this.stack = $('styleStack');
  }
  // world-space pop-up ("+10", "CAR ALARM! +50")
  pop(x, y, text, cls = '', h = 3, life = 1.1) {
    const big = /[A-Z]{2}/.test(text) || /\b(big|hit|neg|turbo)\b/.test(cls); // worded / coloured pops are "big"
    if (big && (this.bigOn || this.stackOn())) { // queue it (keep the newest 2), shown one at a time
      this.bigQ.push([x, y, text, cls, h, life]); if (this.bigQ.length > 2) this.bigQ.shift(); return;
    }
    this.show(x, y, text, cls, h, life, big);
  }
  stackOn() { return !this.stack.classList.contains('hidden') && !this.stack.classList.contains('fade'); }
  show(x, y, text, cls, h, life, big) {
    let p = this.pops.find(p => !p.on); if (!p) p = this.pops.reduce((a, b) => (a.t > b.t ? a : b));
    if (p === this.bigOn) this.bigOn = null;
    p.big = big; if (big) this.bigOn = p;
    p.on = true; p.t = 0; p.life = life; p.x = x; p.y = y; p.h = h;
    p.d.className = 'pop ' + cls; p.d.textContent = text; p.d.style.display = ''; p.d.style.opacity = 1;
    p.w = p.d.offsetWidth * 1.15; // measured once so long pop-ups can be kept on screen
  }
  bubble(car, text, life = 2.6) {
    if (!car || !car.root?.visible) return;
    let b = this.bubs.find(b => b.car === car) || this.bubs.find(b => !b.on) || this.bubs.reduce((a, b) => (a.t > b.t ? a : b));
    b.on = true; b.t = 0; b.life = life; b.car = car; b.d.textContent = text; b.d.style.display = ''; b.d.style.opacity = 1;
  }
  // style bonuses above the car: the first slams in big, the rest follow as small chips
  styles(lines) {
    const s = this.stack; s.innerHTML = '';
    lines.forEach(([name, pts], i) => {
      const d = document.createElement('div'); d.className = i === 0 ? 'st first' : 'st'; d.style.animationDelay = (i * .22) + 's';
      d.innerHTML = `${name} <b>${pts > 0 ? '+' : ''}${pts}</b>`; s.appendChild(d);
    });
    $('banner')?.classList.add('hidden'); // one big message at a time
    for (const p of this.pops) if (p.on && p.big) { p.on = false; p.d.style.display = 'none'; }
    this.bigOn = null;
    s.classList.remove('hidden', 'fade'); void s.offsetWidth;
    clearTimeout(this._st); this._st = setTimeout(() => s.classList.add('fade'), 1300 + lines.length * 220);
    clearTimeout(this._st2); this._st2 = setTimeout(() => s.classList.add('hidden'), 1900 + lines.length * 220);
  }
  clear() {
    this.bigQ.length = 0; this.bigOn = null;
    for (const p of this.pops) { p.on = false; p.d.style.display = 'none'; }
    for (const b of this.bubs) { b.on = false; b.car = null; b.d.style.display = 'none'; }
    this.stack.classList.add('hidden');
  }
  update(dt) {
    const W = innerWidth, H = innerHeight, cam = this.camera;
    for (const p of this.pops) {
      if (!p.on) continue;
      p.t += dt; if (p.t >= p.life) { p.on = false; p.d.style.display = 'none'; if (p === this.bigOn) this.bigOn = null; continue; }
      v.set(p.x, p.h + p.t * 2.2, -p.y).project(cam);
      if (v.z > 1) { p.d.style.opacity = 0; continue; }
      const k = p.t / p.life, s = k < .15 ? .6 + k / .15 * .55 : 1.15 - Math.min(.15, (k - .15) * .5);
      const hw = Math.min(W / 2, p.w / 2 + 6), sx = Math.max(hw, Math.min(W - hw, (v.x * .5 + .5) * W));
      p.d.style.transform = `translate(${sx}px,${(-v.y * .5 + .5) * H}px) translate(-50%,-50%) scale(${s.toFixed(2)})`;
      p.d.style.opacity = k > .7 ? ((1 - k) / .3).toFixed(2) : 1;
    }
    if (!this.bigOn && this.bigQ.length && !this.stackOn()) { const q = this.bigQ.shift(); this.show(q[0], q[1], q[2], q[3], q[4], Math.min(q[5], .9), true); }
    for (const b of this.bubs) {
      if (!b.on) continue;
      b.t += dt; const c = b.car;
      if (b.t >= b.life || !c || !c.root.visible) { b.on = false; b.car = null; b.d.style.display = 'none'; continue; }
      v.set(c.x, (c.root.position.y || 0) + c.model.H + 3.6, -c.y).project(cam);
      const rx = (v.x * .5 + .5) * W, ry = (-v.y * .5 + .5) * H;
      if (v.z > 1 || rx < -20 || rx > W + 20 || ry < 60 || ry > H) { b.d.style.opacity = 0; continue; } // off screen: hide
      const sx = Math.max(80, Math.min(W - 80, rx)), sy = ry;
      const pop = b.t < .15 ? .5 + b.t / .15 * .5 : 1;
      b.d.style.transform = `translate(${sx}px,${sy}px) translate(-50%,-100%) scale(${pop.toFixed(2)})`;
      b.d.style.opacity = b.t > b.life - .3 ? ((b.life - b.t) / .3).toFixed(2) : 1;
    }
  }
}
