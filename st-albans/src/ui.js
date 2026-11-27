// HUD: clock & weather, time controls, live statistics, places, inspector, labels, minimap.
import * as THREE from 'three';
import { DOW, MONTH, ukLocal, sunTimes, moonIllumination } from './world.js';
import { fmtTime, clamp, polyCentroid, Grid } from './util.js';
import { BODY } from './traffic.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const ICONS = {
  sun: '<circle cx="12" cy="12" r="4.5"/><g stroke-linecap="round">' + [...Array(8)].map((_, i) => { const a = i * Math.PI / 4; return `<line x1="${12 + Math.cos(a) * 7.5}" y1="${12 + Math.sin(a) * 7.5}" x2="${12 + Math.cos(a) * 10}" y2="${12 + Math.sin(a) * 10}"/>`; }).join('') + '</g>',
  moon: '<path d="M15.5 3.5a8.5 8.5 0 1 0 5 15.2A7 7 0 0 1 15.5 3.5z"/>',
  cloud: '<path d="M7 18h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.2 9.1 4.5 4.5 0 0 0 7 18z"/>',
  rain: '<path d="M7 15h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.2 6.1 4.5 4.5 0 0 0 7 15z"/><g stroke-linecap="round"><line x1="8" y1="18" x2="7" y2="21"/><line x1="12" y1="18" x2="11" y2="21"/><line x1="16" y1="18" x2="15" y2="21"/></g>',
  fog: '<g stroke-linecap="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="6" y1="13" x2="18" y2="13"/><line x1="4" y1="17" x2="20" y2="17"/></g>',
  snow: '<path d="M7 15h10a4 4 0 0 0 .6-7.95A5.5 5.5 0 0 0 7.2 6.1 4.5 4.5 0 0 0 7 15z"/><g><circle cx="8" cy="19" r="1"/><circle cx="12" cy="20" r="1"/><circle cx="16" cy="19" r="1"/></g>',
  part: '<circle cx="8.5" cy="8.5" r="3.5"/><path d="M9 19h9a3.5 3.5 0 0 0 .5-6.96A4.8 4.8 0 0 0 9.2 11.2 3.9 3.9 0 0 0 9 19z"/>',
};
const icon = (k, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;

export class UI {
  constructor(app) {
    this.app = app;
    this.labelsOn = true;
    this.sel = null;
    this.build();
  }

  build() {
    const app = this.app;
    const root = document.createElement('div'); root.id = 'hud';
    root.innerHTML = `
      <section class="panel head" id="head">
        <div class="place"><span class="town">St Albans</span><span class="county">Hertfordshire · 51.75°N 0.34°W</span></div>
        <div class="clock"><span id="clk">--:--</span><span id="sec">:--</span></div>
        <div class="date" id="date">—</div>
        <div class="wx"><span id="wxi"></span><span id="wxt">—</span></div>
        <div class="sun" id="sun">—</div>
      </section>
      <section class="panel timebar" id="timebar">
        <button class="tb" id="pp" aria-label="Pause">❚❚</button>
        <div class="speeds" role="group" aria-label="Simulation speed">
          ${[1, 10, 60, 300, 1200].map((s) => `<button class="sp" data-s="${s}">${s === 1 ? (innerWidth < 760 ? '1×' : 'Real time') : s + '×'}</button>`).join('')}
        </div>
        <button class="tb" id="dprev" aria-label="Previous day">‹</button>
        <input id="tslider" type="range" min="0" max="1439" step="1" aria-label="Time of day">
        <button class="tb" id="dnext" aria-label="Next day">›</button>
        <button class="tb now" id="nowb">Now</button>
      </section>
      <section class="panel side" id="side">
        <nav class="tabs" role="tablist">
          <button data-t="town" class="on">Town</button><button data-t="places">Places</button><button data-t="weather">Weather</button><button data-t="view">View</button>
        </nav>
        <div class="tab" id="t-town"></div>
        <div class="tab" id="t-places" hidden></div>
        <div class="tab" id="t-weather" hidden></div>
        <div class="tab" id="t-view" hidden></div>
        <button class="collapse" id="collapse" aria-label="Hide panel">–</button>
      </section>
      <section class="panel insp" id="insp" hidden></section>
      <canvas id="minimap" width="220" height="180" aria-label="Map of St Albans"></canvas>
      <div id="labels"></div>
      <div class="hint" id="hint">Drag to pan · right-drag or two fingers to turn · scroll to zoom · click anyone or anything to inspect · <b>V</b> walk · <b>T</b> tour</div>
    `;
    document.body.appendChild(root);
    this.labelsEl = $('#labels');
    // time controls
    $('#pp').onclick = () => { app.paused = !app.paused; this.syncSpeed(); };
    root.querySelectorAll('.sp').forEach((b) => b.onclick = () => { app.speed = +b.dataset.s; app.paused = false; this.syncSpeed(); });
    $('#tslider').onchange = (e) => this.jumpTo(+e.target.value);
    $('#dprev').onclick = () => this.shiftDay(-1);
    $('#dnext').onclick = () => this.shiftDay(1);
    $('#nowb').onclick = () => { app.jumpToMs(Date.now()); };
    root.querySelectorAll('.tabs button').forEach((b) => b.onclick = () => this.tab(b.dataset.t));
    const syncCol = () => { const m = $('#side').classList.contains('min'); $('#collapse').textContent = m ? 'Town stats' : '–'; $('#collapse').setAttribute('aria-label', m ? 'Show panel' : 'Hide panel'); };
    $('#collapse').onclick = () => { $('#side').classList.toggle('min'); syncCol(); };
    this.syncCol = syncCol;
    this.syncSpeed();
    if (innerWidth < 760) $('#side').classList.add('min');
    this.syncCol();
    this.buildPlaces();
    this.buildWeather();
    this.buildView();
    // minimap
    this.mini = $('#minimap'); this.miniCtx = this.mini.getContext('2d');
    const mc = document.createElement('canvas'); mc.width = 220; mc.height = 180;
    const g = mc.getContext('2d');
    g.drawImage(app.landcover.canvas, 0, 0, 220, 180);
    g.fillStyle = 'rgba(10,14,18,0.35)'; g.fillRect(0, 0, 220, 180);
    this.miniBase = mc;
    this.mini.onclick = (e) => {
      const r = this.mini.getBoundingClientRect(); const w = app.world;
      const x = w.minX + (e.clientX - r.left) / r.width * (w.maxX - w.minX), z = w.minZ + (e.clientY - r.top) / r.height * (w.maxZ - w.minZ);
      app.rig.flyTo(x, z, Math.min(app.rig.goal.dist, 500));
    };
    // picking
    app.rig.onPick = (x, y) => this.pick(x, y);
    app.rig.onMode = () => this.syncView();
    addEventListener('keydown', (e) => {
      if (e.target.tagName === 'INPUT') return;
      if (e.code === 'KeyV') app.rig.setMode(app.rig.mode === 'walk' ? 'orbit' : 'walk');
      if (e.code === 'KeyT') this.tour();
      if (e.code === 'Space') { app.paused = !app.paused; this.syncSpeed(); e.preventDefault(); }
      if (e.code === 'Escape') { this.closeInsp(); if (app.rig.mode !== 'orbit') app.rig.setMode('orbit'); }
      if (e.code === 'KeyL') { this.labelsOn = !this.labelsOn; }
      if (e.code === 'KeyH') { root.classList.toggle('hide'); this.hidden = root.classList.contains('hide'); }
    });
    this.prepLabels();
    setTimeout(() => $('#hint')?.classList.add('fade'), 14000);
  }

  syncSpeed() {
    const app = this.app;
    $('#pp').textContent = app.paused ? '▶' : '❚❚';
    $('#pp').setAttribute('aria-label', app.paused ? 'Play' : 'Pause');
    document.querySelectorAll('.sp').forEach((b) => b.classList.toggle('on', !app.paused && +b.dataset.s === app.speed));
  }
  jumpTo(min) {
    const app = this.app; const L = ukLocal(app.simMs);
    app.jumpToMs(L.dayStartUtc + min * 60e3);
  }
  shiftDay(d) { this.app.jumpToMs(this.app.simMs + d * 86400e3); }
  tab(t) {
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    for (const k of ['town', 'places', 'weather', 'view']) $('#t-' + k).hidden = k !== t;
  }

  buildPlaces() {
    const app = this.app, B = app.buildings.list, sim = app.sim;
    const bn = (n) => B.find((b) => b.name === n);
    const pl = [];
    const add = (name, sub, x, z, dist = 260, pitch = 0.5, yaw = null) => { if (x !== undefined && isFinite(x)) pl.push({ name, sub, x, z, dist, pitch, yaw }); };
    const c = app.landmarks.info;
    if (c.cathedral) add('St Albans Cathedral', 'Norman tower of Roman brick, 1077', c.cathedral.x, c.cathedral.z, 230, 0.42, 2.4);
    if (c.clock) add('The Clock Tower', 'Medieval curfew tower, 1405', c.clock.x, c.clock.z, 90, 0.35, -2.6);
    const sp = sim.marketEdges[Math.floor(sim.marketEdges.length / 2)];
    if (sp) add("St Peter's Street", 'Charter market, Wednesdays & Saturdays', sp.pts[0][0], sp.pts[0][1], 160, 0.38, 0.2);
    const lake = app.water.lakes.find((l) => /Verulamium/.test(l.name || ''));
    if (lake) { const cc = polyCentroid(lake.pts); add('Verulamium Lake', 'Swans, geese and the Ver', cc[0], cc[1], 330, 0.45, -1.0); }
    const fc = bn('Ye Olde Fighting Cocks'); if (fc) add('Ye Olde Fighting Cocks', 'One of England’s oldest pubs', fc.cx, fc.cz, 110, 0.32, 1.5);
    const vm = bn('Verulamium Museum'); if (vm) add('Verulamium Museum', 'Roman city of Verulamium', vm.cx, vm.cz, 200, 0.45);
    add('St Albans City station', 'Thameslink & the Midland Main Line', sim.station.x, sim.station.z, 260, 0.38, 0.9);
    if (sim.abbey) add('St Albans Abbey station', 'The Abbey Line to Watford', sim.abbey.x, sim.abbey.z, 220, 0.45);
    const mal = bn('The Maltings'); if (mal) add('The Maltings', 'Shopping centre', mal.cx, mal.cz, 200, 0.5);
    const kw = bn('Kingsbury Water Mill'); if (kw) add('Kingsbury Water Mill', 'On the River Ver', kw.cx, kw.cz, 140, 0.38);
    const fish = app.net.edges.find((e) => e.name === 'Fishpool Street'); if (fish) add('Fishpool Street', 'Georgian & timber-framed houses', fish.pts[0][0], fish.pts[0][1], 120, 0.3);
    const hh = app.net.edges.find((e) => e.name === 'Holywell Hill'); if (hh) add('Holywell Hill', 'Coaching inns down to the Ver', hh.pts[0][0], hh.pts[0][1], 160, 0.35);
    if (sim.clarence) add('Clarence Park', 'Home of St Albans City FC', sim.clarence.cx, sim.clarence.cz, 280, 0.5);
    const od = bn('The Odyssey Cinema'); if (od) add('The Odyssey', 'Art deco cinema on London Road', od.cx, od.cz, 140, 0.4);
    const ar = bn('The Alban Arena'); if (ar) add('Alban Arena', 'Civic centre', ar.cx, ar.cz, 160, 0.45);
    add('Whole town', 'From above the Ver valley', app.world.cx * 0.3, app.world.cz * 0.3, 2400, 0.85, -0.5);
    this.places = pl;
    $('#t-places').innerHTML = `<ul class="places">${pl.map((p, i) => `<li><button data-i="${i}"><span class="pn">${esc(p.name)}</span><span class="ps">${esc(p.sub)}</span></button></li>`).join('')}</ul>
      <div class="row"><button class="wide" id="tourb">Start the grand tour</button></div>`;
    $('#t-places').querySelectorAll('button[data-i]').forEach((b) => b.onclick = () => { const p = pl[+b.dataset.i]; this.app.rig.flyTo(p.x, p.z, p.dist, p.yaw, p.pitch); });
    $('#tourb').onclick = () => this.tour();
  }
  tour() {
    const rig = this.app.rig; const pl = this.places.filter((p) => p.dist < 1000);
    let k = -1, t = 99;
    rig.tourFn = (dt, g) => {
      t += dt;
      if (t > 16) { t = 0; k = (k + 1) % pl.length; const p = pl[k]; g.target.set(p.x, this.app.world.heightAt(p.x, p.z), p.z); g.dist = p.dist * 1.15; g.pitch = p.pitch; this.toast(p.name, p.sub); }
      g.yaw += dt * 0.06; g.dist *= 1 - dt * 0.012;
    };
    rig.setMode('tour');
  }
  toast(a, b) {
    let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
    el.innerHTML = `<div class="tt">${esc(a)}</div><div class="ts">${esc(b)}</div>`; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }

  buildWeather() {
    const opts = [['auto', 'Live (simulated)'], ['clear', 'Clear'], ['fair', 'Sunny intervals'], ['cloudy', 'Cloudy'], ['overcast', 'Overcast'], ['drizzle', 'Drizzle'], ['rain', 'Rain'], ['showers', 'Heavy showers'], ['fog', 'Fog'], ['snow', 'Snow']];
    $('#t-weather').innerHTML = `<div class="wxgrid">${opts.map(([k, l]) => `<button data-w="${k}" class="${k === 'auto' ? 'on' : ''}">${l}</button>`).join('')}</div>
      <dl class="kv" id="wxkv"></dl><p class="note">Weather evolves on its own, following Hertfordshire's climate for the month. Pick a preset to force it.</p>`;
    $('#t-weather').querySelectorAll('button[data-w]').forEach((b) => b.onclick = () => {
      this.app.wx.force(b.dataset.w);
      if (b.dataset.w === 'snow') { this.app.wx.cur.temp = Math.min(this.app.wx.cur.temp, -0.5); }
      $('#t-weather').querySelectorAll('button[data-w]').forEach((x) => x.classList.toggle('on', x === b));
    });
  }
  buildView() {
    const app = this.app;
    $('#t-view').innerHTML = `
      <div class="seg" role="group" aria-label="Camera">
        <button data-m="orbit">Fly</button><button data-m="walk">Walk</button><button data-m="tour">Tour</button>
      </div>
      <label class="tog"><input type="checkbox" id="optLabels" checked> Street & place names</label>
      <label class="tog"><input type="checkbox" id="optSound"> Sound (bells, birds, rain, traffic)</label>
      <label class="tog"><input type="checkbox" id="optShadow" checked> Shadows</label>
      <div class="seg" role="group" aria-label="Quality"><button data-q="low">Low</button><button data-q="med">Medium</button><button data-q="high">High</button></div>
      <p class="note">Keys: WASD/arrows pan · Q/E turn · R/F tilt · V walk at street level · T tour · Space pause · H hide panels · L labels.</p>`;
    $('#t-view').querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { if (b.dataset.m === 'tour') this.tour(); else app.rig.setMode(b.dataset.m); });
    $('#t-view').querySelectorAll('[data-q]').forEach((b) => b.onclick = () => { app.setQuality(b.dataset.q); this.syncView(); });
    $('#optLabels').onchange = (e) => { this.labelsOn = e.target.checked; };
    $('#optSound').onchange = (e) => { app.audio?.enable(e.target.checked); };
    $('#optShadow').onchange = (e) => { app.env.shadowsOn = e.target.checked; };
    this.syncView();
  }
  syncView() {
    const app = this.app;
    document.querySelectorAll('#t-view [data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === app.rig.mode));
    document.querySelectorAll('#t-view [data-q]').forEach((b) => b.classList.toggle('on', b.dataset.q === app.quality));
  }

  // ------------------------------------------------------------------ labels
  prepLabels() {
    const app = this.app;
    const L = [];
    for (const p of this.places) if (p.dist < 1000) L.push({ text: p.name, x: p.x, z: p.z, y: 0, k: 'land', min: 0, max: 2400 });
    // street names: longest edge per name
    const best = new Map();
    for (const e of app.net.edges) {
      if (!e.name || !e.car || e.rank < 1) continue;
      const cur = best.get(e.name); if (!cur || e.len > cur.len) best.set(e.name, e);
    }
    for (const [name, e] of best) { const m = e.pts[Math.floor(e.pts.length / 2)]; L.push({ text: name, x: m[0], z: m[1], y: 0, k: 'street', min: 0, max: e.rank >= 3 ? 900 : 450 }); }
    for (const pb of app.sim.pubs) if (pb.name) L.push({ text: pb.name, x: pb.cx, z: pb.cz, y: 0, k: 'pub', min: 0, max: 300 });
    for (const l of L) l.y = app.world.heightAt(l.x, l.z) + (l.k === 'land' ? 30 : l.k === 'pub' ? 9 : 3);
    this.labels = L;
    this.labelEls = L.map((l) => { const d = document.createElement('div'); d.className = 'lbl ' + l.k; d.textContent = l.text; d.hidden = true; this.labelsEl.appendChild(d); return d; });
  }
  updateLabels() {
    const app = this.app, cam = app.camera; const v = new THREE.Vector3();
    const W = innerWidth, H = innerHeight;
    let shown = 0;
    const rects = [];
    const camH = cam.position.y - app.world.heightAt(cam.position.x, cam.position.z);
    for (let i = 0; i < this.labels.length; i++) {
      const l = this.labels[i], el = this.labelEls[i];
      const d = Math.hypot(l.x - cam.position.x, l.z - cam.position.z, l.y - cam.position.y);
      const lim = camH < 60 ? Math.min(l.max, l.k === 'land' ? 260 : 140) : l.k === 'land' ? Math.min(l.max, 1300) : l.max;
      if (!this.labelsOn || this.hidden || d > lim || shown > 60) { el.hidden = true; continue; }
      v.set(l.x, l.y, l.z).project(cam);
      if (v.z > 1 || v.x < -1.1 || v.x > 1.1 || v.y < -1.1 || v.y > 1.1) { el.hidden = true; continue; }
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * H;
      const w = l.text.length * 7 + 16;
      if (rects.some((r) => Math.abs(r[0] - x) < (r[2] + w) / 2 && Math.abs(r[1] - y) < 18)) { el.hidden = true; continue; }
      rects.push([x, y, w]);
      el.hidden = false; shown++;
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      el.style.opacity = clamp(1.4 - d / lim, 0, 1).toFixed(2);
    }
  }

  // ------------------------------------------------------------------ picking & inspector
  pick(cx, cy) {
    const app = this.app; const r = app.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster(); ray.setFromCamera(ndc, app.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    const distTo = (x, y, z) => { const vx = x - o.x, vy = y - o.y, vz = z - o.z; const t = vx * d.x + vy * d.y + vz * d.z; if (t < 0) return [1e9, t]; return [Math.hypot(vx - d.x * t, vy - d.y * t, vz - d.z * t), t]; };
    let best = null, bd = 1e9;
    const consider = (obj, x, y, z, rad) => { const [dd, t] = distTo(x, y, z); const k = dd / (rad + t * 0.004); if (dd < rad + t * 0.004 && k < bd) { bd = k; best = obj; } };
    for (const a of app.sim.peds) if (a.alive) consider({ type: 'ped', a }, a.x, a.y + 0.9, a.z, 0.9);
    for (const v of app.traffic.vehicles) if (!v.done) consider({ type: 'veh', v }, v.x, v.y + 1, v.z, v.body >= BODY.bus && v.body <= BODY.dd ? 4 : 2.4);
    for (const t of app.transit.trains) if (!t.hidden) for (const p of t.pos) if (p) consider({ type: 'train', t }, p.x, p.y + 2, p.z, 9);
    if (!best) {
      // march the ray through building footprints (cheap, no CPU copy of the meshes needed)
      for (let t = 1; t < 3500; t += t < 300 ? 0.75 : 2.5) {
        const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
        const b = app.buildings.at(x, z);
        if (b && y >= (b.base ?? -1e9) && y <= (b.top ?? 0) + (b.cat === 'cathedral' ? 30 : b.cat === 'clocktower' || b.cat === 'church' ? 12 : 5)) { best = { type: 'bld', b }; break; }
        if (y < app.world.heightAt(x, z) - 1) break;
      }
    }
    if (!best) return this.closeInsp();
    this.sel = best; this.renderInsp(true);
  }
  closeInsp() { this.sel = null; $('#insp').hidden = true; if (this.app.rig.mode === 'follow') this.app.rig.setMode('orbit'); }
  follow() {
    const s = this.sel; if (!s) return;
    const app = this.app;
    let fn;
    if (s.type === 'ped') { const P = s.a.P; fn = () => { const a = P ? P.agent : s.a; if (P && P.agent && P.agent.x !== undefined) return new THREE.Vector3(P.agent.x, P.agent.y, P.agent.z); if (!P && s.a.alive) return new THREE.Vector3(s.a.x, s.a.y, s.a.z); if (P && (P.loc === 'home' || P.loc === 'place') && P.at) return new THREE.Vector3(P.at.cx, app.world.heightAt(P.at.cx, P.at.cz), P.at.cz); return null; }; }
    if (s.type === 'veh') fn = () => (s.v.done ? null : new THREE.Vector3(s.v.x, s.v.y, s.v.z));
    if (s.type === 'train') fn = () => { const p = s.t.pos.find((q) => q); return p && !s.t.hidden && app.transit.trains.includes(s.t) ? new THREE.Vector3(p.x, p.y, p.z) : null; };
    if (s.type === 'bld') { app.rig.flyTo(s.b.cx, s.b.cz, 80, null, 0.45); return; }
    app.rig.setMode('follow', { target: { pos: fn }, dist: s.type === 'train' ? 120 : 40 });
  }
  renderInsp(first) {
    const s = this.sel, el = $('#insp'), app = this.app;
    if (!s) return;
    let h = '';
    const now = app.simMs;
    if (s.type === 'ped') {
      const P = s.a.P || s.a.ghostPerson;
      if (P) {
        const role = { commuter: 'Commutes to London', local: 'Works in St Albans', outdrive: 'Drives out to work', wfh: 'Works from home', carer: 'Carer / at home', retired: 'Retired', student: 'Student', primary: 'Primary school', secondary: 'Secondary school', toddler: 'Toddler' }[P.role] || '';
        const home = P.home.addr || (P.home.name ? P.home.name : nearestStreet(app, P.home));
        h = `<header><div class="k">Resident</div><h2>${esc(P.first)} ${esc(P.last)}, ${P.age}</h2><div class="sub">${esc(role)}${P.job ? ' · ' + esc(P.job) : ''}</div></header>
          <dl class="kv"><dt>Now</dt><dd>${esc(P.act)}</dd><dt>Home</dt><dd>${esc(home)}</dd>
          ${P.school ? `<dt>School</dt><dd>${esc(P.school.name)}</dd>` : ''}
          <dt>Household</dt><dd>${P.hh.members.length} ${P.hh.members.length === 1 ? 'person' : 'people'}${P.hh.dog ? ' and a dog' : ''}${P.hh.cars ? ` · ${P.hh.cars} car${P.hh.cars > 1 ? 's' : ''}` : ' · no car'}</dd></dl>
          <div class="k">Today</div><ol class="day">${P.today.map((it) => `<li class="${it.t <= now ? 'past' : ''}"><span>${fmtTime(ukLocal(it.t).minOfDay)}</span>${esc(it.act)}</li>`).join('') || '<li>A quiet day at home</li>'}</ol>`;
      } else h = `<header><div class="k">Passer-by</div><h2>Visitor</h2><div class="sub">Day-tripper exploring the city</div></header>`;
    } else if (s.type === 'veh') {
      const v = s.v; const P = v.person;
      const kind = v.kind === 'bus' ? 'Bus' : v.kind === 'taxi' ? 'Taxi' : v.body === BODY.bike ? 'Bicycle' : v.body === BODY.van ? 'Van' : v.body === BODY.lorry ? 'Lorry' : 'Car';
      const e = v.path[v.pi]?.e;
      h = `<header><div class="k">${kind}</div><h2>${esc(v.kind === 'bus' ? 'Route ' + v.label : P ? P.first + ' ' + P.last : v.label || 'Through traffic')}</h2><div class="sub">${esc(v.kind === 'bus' ? v.route.op : P ? P.act : v.label || '')}</div></header>
        <dl class="kv"><dt>Speed</dt><dd>${Math.round(v.v * 2.237)} mph</dd><dt>On</dt><dd>${esc(e?.name || 'unnamed road')}</dd>
        ${v.kind === 'bus' ? `<dt>Passengers</dt><dd>${(v.pax?.length || 0) + (v.ghostPax || 0)}</dd><dt>Next stop</dt><dd>${esc(v.stops[v.stopIdx]?.name || '—')}</dd>` : ''}
        ${v.wait > 2 ? `<dt>Waiting</dt><dd>${Math.round(v.wait)} s at the junction</dd>` : ''}</dl>`;
    } else if (s.type === 'train') {
      const t = s.t;
      const speed = Math.round(Math.abs(t.v) * 2.237);
      h = `<header><div class="k">Train</div><h2>${esc(t.label)}</h2><div class="sub">${t.cars} carriages · ${t.stopping ? 'calls at ' + (t.kind === 'abbey' ? 'St Albans Abbey' : 'St Albans City') : 'non-stop through St Albans'}</div></header>
        <dl class="kv"><dt>Speed</dt><dd>${speed} mph</dd><dt>Passengers</dt><dd>${t.pax.toLocaleString()}</dd>
        ${t.boardedN ? `<dt>Boarded here</dt><dd>${t.boardedN} commuter${t.boardedN === 1 ? '' : 's'}</dd>` : ''}${t.alightN ? `<dt>Got off here</dt><dd>${t.alightN}</dd>` : ''}
        <dt>Scheduled</dt><dd>${fmtTime(ukLocal(t.at).minOfDay)}</dd></dl>`;
    } else if (s.type === 'bld') {
      const b = s.b;
      const residents = app.sim.persons.filter((p) => p.home === b);
      const inside = app.sim.persons.filter((p) => p.at === b && (p.loc === 'home' || p.loc === 'place'));
      const catName = { house: b.type === 'semidetached_house' ? 'Semi-detached house' : b.type === 'terrace' ? 'Terraced house' : b.type === 'detached' ? 'Detached house' : b.type === 'bungalow' ? 'Bungalow' : 'House', flats: 'Flats', shop: 'Shop', bigshop: 'Store', office: 'Offices', pub: 'Pub', food: 'Café / restaurant', school: 'School', church: 'Church', cathedral: 'Cathedral', clocktower: 'Clock tower', civic: 'Civic building', industrial: 'Industrial', shed: 'Outbuilding', station: 'Station', hotel: 'Hotel', other: 'Building' }[b.cat] || 'Building';
      const title = b.name || b.schoolName || b.addr || catName;
      const asleep = inside.filter((p) => { const m = ukLocal(now).minOfDay / 60; return p.loc === 'home' && (p.bed > p.wake ? (m >= p.bed || m < p.wake) : (m >= p.bed && m < p.wake)); }).length;
      h = `<header><div class="k">${esc(catName)}${b.heritage ? ' · listed' : ''}</div><h2>${esc(title)}</h2><div class="sub">${esc(b.addr && b.addr !== title ? b.addr : nearestStreet(app, b))}${b.year ? ' · built ' + b.year : ''}</div></header>
        <dl class="kv"><dt>Footprint</dt><dd>${Math.round(b.area)} m² · ${b.levels} storey${b.levels !== 1 ? 's' : ''}</dd>
        ${residents.length ? `<dt>Residents</dt><dd>${residents.slice(0, 6).map((p) => esc(p.first) + ' (' + p.age + ')').join(', ')}${residents.length > 6 ? ' +' + (residents.length - 6) : ''}</dd>` : ''}
        <dt>Inside now</dt><dd>${inside.length + (b.occ && !residents.length ? 0 : 0)}${asleep ? ` (${asleep} asleep)` : ''}</dd>
        ${b.poi ? `<dt>Use</dt><dd>${esc(b.poi.split(':')[1].replace(/_/g, ' '))}</dd>` : ''}</dl>`;
    }
    h += `<div class="row"><button class="wide" id="followb">${s.type === 'bld' ? 'Fly here' : 'Follow'}</button><button id="closeb" aria-label="Close">Close</button></div>`;
    el.innerHTML = h; el.hidden = false;
    $('#followb').onclick = () => this.follow();
    $('#closeb').onclick = () => this.closeInsp();
  }

  // ------------------------------------------------------------------ per-frame
  update(dt) {
    const app = this.app; const L = app.local;
    this._t = (this._t || 0) + dt;
    this.updateLabels();
    if (this._t < 0.25) return;
    this._t = 0;
    $('#clk').textContent = fmtTime(L.minOfDay);
    $('#sec').textContent = ':' + String(Math.floor(L.s)).padStart(2, '0');
    $('#date').textContent = `${DOW[L.dow]} ${L.d} ${MONTH[L.mo]} ${L.y}`;
    const wd = app.wx.describe();
    const night = app.env.state.night > 0.5;
    const ik = wd.name === 'Snow' ? 'snow' : /Fog|Mist/.test(wd.name) ? 'fog' : /rain|Rain|Drizzle|showers/.test(wd.name) ? 'rain' : wd.name === 'Overcast' || wd.name === 'Cloudy' ? 'cloud' : wd.name === 'Sunny intervals' ? (night ? 'moon' : 'part') : night ? 'moon' : 'sun';
    if (this._ik !== ik) { $('#wxi').innerHTML = icon(ik); this._ik = ik; }
    $('#wxt').textContent = `${wd.name} · ${Math.round(wd.temp)}°C · ${wd.from} ${Math.round(wd.windMph)} mph${wd.frost ? ' · frost' : ''}`;
    if (this._day !== L.doy) {
      this._day = L.doy;
      const st = sunTimes(L.dayStartUtc, app.world.meta.lat0, app.world.meta.lon0);
      const mi = moonIllumination(app.simMs);
      const ph = mi.phase < 0.03 || mi.phase > 0.97 ? 'New moon' : mi.phase < 0.22 ? 'Waxing crescent' : mi.phase < 0.28 ? 'First quarter' : mi.phase < 0.47 ? 'Waxing gibbous' : mi.phase < 0.53 ? 'Full moon' : mi.phase < 0.72 ? 'Waning gibbous' : mi.phase < 0.78 ? 'Last quarter' : 'Waning crescent';
      $('#sun').textContent = `Sunrise ${fmtTime(st.rise)} · Sunset ${fmtTime(st.set)} · ${ph}`;
    }
    if (document.activeElement !== $('#tslider')) $('#tslider').value = Math.floor(L.minOfDay);
    this.updateTown();
    if (this.sel) this.renderInsp(false);
    this.drawMini();
  }
  updateTown() {
    const app = this.app; const st = app.sim.stats; const tr = app.traffic.stats;
    if (!st.total) return;
    const bar = (label, n, max, cls = '') => `<div class="bar ${cls}"><span class="bl">${label}</span><span class="bv">${n.toLocaleString()}</span><i style="width:${clamp(n / max * 100, 0, 100).toFixed(1)}%"></i></div>`;
    const tot = st.total;
    const trains = app.transit.trains.filter((t) => !t.hidden);
    const next = app.transit.nextDepartures(app.simMs, 3);
    const L = app.local;
    const market = app.props.marketOn > 0.5;
    const busy = app.sim.pubs.filter((p) => p.occ > 0).sort((a, b) => b.occ - a.occ).slice(0, 3);
    const quick = `<div class="row quick"><button id="qPerson">Follow someone</button><button id="qTrain">Ride a train</button><button id="qBus">Catch a bus</button></div>`;
    $('#t-town').innerHTML = quick + `
      <div class="big"><div><b>${(tot - st.away - st.london).toLocaleString()}</b><span>in town now</span></div><div><b>${(st.travelling + st.platform).toLocaleString()}</b><span>out and about</span></div><div><b>${tr.moving.toLocaleString()}</b><span>vehicles moving</span></div></div>
      ${bar('At home', st.home, tot)}${bar('Asleep', st.asleep, tot, 'dim')}${bar('At work in town', st.work, tot * 0.25)}${bar('At school', st.school, tot * 0.2)}
      ${bar('Working in London', st.london, tot * 0.2, 'acc')}${bar('Away (work / uni)', st.away, tot * 0.25)}${bar('Shopping', st.shops, 2000)}${bar('Pubs, cafés & restaurants', st.pub, 2500)}${bar('In the parks', st.park, 1500)}
      <div class="sub2">Travelling: ${st.walking.toLocaleString()} walking · ${st.driving.toLocaleString()} driving · ${st.cycling} cycling · ${st.bus} on buses · ${st.platform} on platforms</div>
      <div class="sub2">Traffic: average ${Math.round(tr.avgSpeed * 2.237)} mph · ${tr.waiting} queuing · ${app.traffic.parked.length.toLocaleString()} parked</div>
      <div class="sub2">Trains in view: ${trains.length}${next.length ? ' · next London trains ' + next.map((s) => fmtTime(ukLocal(s.at).minOfDay)).join(', ') : ''}</div>
      ${market ? '<div class="pill">Market day on St Peter’s Street</div>' : ''}
      ${busy.length ? `<div class="sub2">Busiest pubs: ${busy.map((p) => esc(p.name || 'pub') + ' (' + p.occ + ')').join(', ')}</div>` : ''}
      <canvas id="spark" width="300" height="54" aria-label="People out and about, last 24 hours"></canvas>`;
    $('#qPerson').onclick = () => {
      const cand = app.sim.peds.filter((a) => a.alive && a.P && a.state === 'walk' && a.path && a.path.length - a.pi > 4);
      if (!cand.length) return; const a = cand[Math.floor(Math.random() * cand.length)];
      this.sel = { type: 'ped', a }; this.renderInsp(true); this.follow();
    };
    $('#qTrain').onclick = () => {
      const t = app.transit.trains.filter((x) => !x.hidden && x.pos.some((p) => p)).sort((a, b) => b.cars - a.cars)[0];
      if (!t) { this.toast('No trains in view', 'The next one is due within a few minutes'); return; }
      this.sel = { type: 'train', t }; this.renderInsp(true); this.follow();
    };
    $('#qBus').onclick = () => {
      const b = app.traffic.vehicles.filter((v) => v.kind === 'bus' && !v.done);
      if (!b.length) { this.toast('No buses running', 'Services run from about 6am to 11pm'); return; }
      this.sel = { type: 'veh', v: b[Math.floor(Math.random() * b.length)] }; this.renderInsp(true); this.follow();
    };
    const c = $('#spark'); if (!c) return; const g = c.getContext('2d'); const hist = app.sim.history;
    g.clearRect(0, 0, 300, 54);
    if (hist.length > 2) {
      const mx = Math.max(...hist.map((h) => h.out), 10);
      g.beginPath(); hist.forEach((h, i) => { const x = i / (hist.length - 1) * 300, y = 50 - h.out / mx * 44; i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.strokeStyle = '#d0694a'; g.lineWidth = 1.5; g.stroke();
      g.lineTo(300, 54); g.lineTo(0, 54); g.closePath(); g.fillStyle = 'rgba(208,105,74,0.15)'; g.fill();
      g.fillStyle = '#9aa6ae'; g.font = '10px JetBrains Mono, monospace'; g.fillText('out and about', 4, 11);
    }
  }
  drawMini() {
    const app = this.app, g = this.miniCtx, w = app.world;
    g.drawImage(this.miniBase, 0, 0);
    const sx = 220 / (w.maxX - w.minX), sz = 180 / (w.maxZ - w.minZ);
    g.fillStyle = '#e9ecee';
    for (const t of app.transit.trains) if (!t.hidden) { const p = t.pos.find((q) => q); if (p) { g.fillStyle = t.kind === 'tl' ? '#ee4b95' : t.kind === 'emr' ? '#9b6bd6' : '#4fbf6a'; g.fillRect((p.x - w.minX) * sx - 2, (p.z - w.minZ) * sz - 2, 4, 4); } }
    g.fillStyle = '#6fb3b8';
    for (const v of app.traffic.vehicles) if (v.kind === 'bus' && !v.done) g.fillRect((v.x - w.minX) * sx - 1.5, (v.z - w.minZ) * sz - 1.5, 3, 3);
    // view marker
    const t = app.rig.target; const x = (t.x - w.minX) * sx, z = (t.z - w.minZ) * sz;
    g.save(); g.translate(x, z); g.rotate(-app.rig.yaw + Math.PI);
    g.strokeStyle = '#d0694a'; g.lineWidth = 2; g.beginPath(); g.moveTo(-7, -10); g.lineTo(0, 0); g.lineTo(7, -10); g.stroke();
    g.restore();
    g.fillStyle = '#d0694a'; g.beginPath(); g.arc(x, z, 2.5, 0, 6.3); g.fill();
  }
}

function nearestStreet(app, b) {
  const ne = app.net.nearestEdge(b.cx, b.cz, (e) => !!e.name && e.car, 200);
  return ne ? ne.e.name : 'St Albans';
}
