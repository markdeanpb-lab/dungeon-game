// Procedural canvas textures: brick facades, slate, grass, asphalt, paving, signs, particles.
import * as THREE from 'three';

let maxAniso = 4;
export function setAniso(a) { maxAniso = a; }

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function tex(c, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAniso;
  t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function noise(ctx, w, h, amt, r, n = 4000, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = (r() - .5) * amt;
    ctx.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    ctx.fillRect(r() * w, r() * h, size * r() + .5, size * r() + .5);
  }
}

// ---------------------------------------------------------------------------------------------
// Town atlas: one 2048x2048 canvas, 8x8 cells of 256 px, shared by every house, wall, roof, fence
// and garden so the whole town renders with a single material (vertex colours tint each piece).
//   rows 0-3, cols 0-6: front facade for material m (col) and layout l (row), door on the left
//   row 4: plain wall per material        row 5: back wall per material
//   col 7: shopfronts (up to 8)
//   row 6: slate, slate+rooflight, concrete tiles, lawn, rough lawn, patio, fence boards
//   row 7: white (tint carrier), bay window, front door, gravel, shed boards, flower bed, hedge
// A facade cell is 5.0 m wide x 5.6 m tall (ground to eaves).
// ---------------------------------------------------------------------------------------------
export const ATLAS = {
  N: 8, PX: 2048,
  facade: (m, l) => [m, l], wall: m => [m, 4], back: m => [m, 5], shop: i => [7, i],
  slate: [0, 6], rooflight: [1, 6], tiles: [2, 6], lawn: [3, 6], rough: [4, 6], patio: [5, 6], fence: [6, 6],
  white: [0, 7], bay: [1, 7], door: [2, 7], gravel: [3, 7], shed: [4, 7], bed: [5, 7], hedge: [6, 7],
};
export const MATERIALS = [ // brick/base colour, mortar; tint=true: painted (vertex colour = paint)
  { base: '#9a4a33', mortar: '#cbb9a2' }, { base: '#6e3428', mortar: '#b5a38d' }, { base: '#c6a36c', mortar: '#e4d8c2', stock: true },
  { base: '#b5603e', mortar: '#dacab1' }, { base: '#f3f0ea', render: true }, { base: '#e6dfd0', dash: true }, { base: '#efede7', painted: true },
];
// UV rectangle of a cell (u0, v0, u1, v1), inset by 3 px against mip bleeding
export function cellUV([c, r]) {
  const g = 3 / 2048;
  return [c / 8 + g, 1 - (r + 1) / 8 + g, (c + 1) / 8 - g, 1 - r / 8 - g];
}

export function townAtlas(shops = []) {
  const S = 256, [cv, x] = canvas(2048, 2048), r = rnd(1887);
  const MX = S / 5, MY = S / 5.6; // px per metre
  const brickTile = (m) => { // 128x120 seamless brick pattern
    const [c, t] = canvas(128, 120), M = MATERIALS[m], rr = rnd(31 + m);
    t.fillStyle = M.mortar || M.base; t.fillRect(0, 0, 128, 120);
    for (let row = 0; row < 24; row++) for (let col = -1; col < 8; col++) {
      const off = row % 2 ? 8 : 0, v = (rr() - .5) * (M.painted ? .06 : .3);
      t.fillStyle = M.base; t.fillRect(col * 16 + off + 1, row * 5 + 1, 15, 4);
      t.fillStyle = v > 0 ? `rgba(255,235,210,${v})` : `rgba(25,8,0,${-v})`; t.fillRect(col * 16 + off + 1, row * 5 + 1, 15, 4);
      if (M.stock && rr() < .25) { t.fillStyle = `rgba(${rr() < .5 ? '90,70,50' : '150,60,30'},.35)`; t.fillRect(col * 16 + off + 1, row * 5 + 1, 15, 4); }
    }
    return x.createPattern(c, 'repeat');
  };
  const fillMat = (m, X0, Y0, W = S, H = S) => {
    const M = MATERIALS[m];
    x.save(); x.beginPath(); x.rect(X0, Y0, W, H); x.clip();
    if (M.render || M.dash) {
      x.fillStyle = M.base; x.fillRect(X0, Y0, W, H);
      const rr = rnd(77 + m);
      for (let i = 0; i < (M.dash ? 9000 : 1500); i++) {
        const v = (rr() - .5) * (M.dash ? .5 : .08);
        x.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(60,50,40,${-v})`;
        x.fillRect(X0 + rr() * W, Y0 + rr() * H, M.dash ? 1.6 : 3, M.dash ? 1.6 : 3);
      }
    } else {
      x.translate(X0, Y0); x.fillStyle = brickTile(m); x.fillRect(0, 0, W, H); x.translate(-X0, -Y0);
      const rr = rnd(5 + m);
      for (let i = 0; i < 40; i++) { // weathering patches
        x.fillStyle = `rgba(${rr() < .5 ? '0,0,0' : '255,240,220'},${.03 + rr() * .05})`;
        x.fillRect(X0 + rr() * W, Y0 + rr() * H, 10 + rr() * 50, 6 + rr() * 30);
      }
    }
    // grime at the base
    const g = x.createLinearGradient(0, Y0 + H - 30, 0, Y0 + H); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(30,25,20,.25)');
    x.fillStyle = g; x.fillRect(X0, Y0 + H - 30, W, 30);
    x.restore();
  };
  const glass = (px, py, w, h, rr) => {
    const g = x.createLinearGradient(px, py, px + w * .6, py + h);
    g.addColorStop(0, '#a9c2d4'); g.addColorStop(.35, '#5d7488'); g.addColorStop(1, '#27323d');
    x.fillStyle = g; x.fillRect(px, py, w, h);
    const k = rr();
    if (k < .35) { x.fillStyle = 'rgba(245,245,240,.55)'; x.fillRect(px, py + h * .45, w, h * .55); } // nets
    else if (k < .55) { x.fillStyle = 'rgba(230,220,200,.7)'; x.fillRect(px, py, w, h * (.2 + rr() * .3)); } // blind
    else if (k < .7) { x.fillStyle = 'rgba(140,40,40,.45)'; x.fillRect(px, py, w * .22, h); x.fillRect(px + w * .78, py, w * .22, h); } // curtains
  };
  // window in metres (x0..x1 along the facade, h0..h1 up), on a cell at X0,Y0
  const win = (X0, Y0, x0, x1, h0, h1, o) => {
    const rr = o.rr, px = X0 + x0 * MX, w = (x1 - x0) * MX, py = Y0 + S - h1 * MY, h = (h1 - h0) * MY;
    const trim = o.trim || '#f4f2ec';
    if (o.arch === 'brick') { // segmental gauged-brick arch with keystone
      x.fillStyle = o.archCol || '#7d3324'; x.beginPath(); x.ellipse(px + w / 2, py + 2, w / 2 + 5, 13, 0, Math.PI, 0); x.lineTo(px + w + 5, py + 4); x.lineTo(px - 5, py + 4); x.fill();
      x.fillStyle = trim; x.fillRect(px + w / 2 - 3, py - 11, 6, 12);
    } else if (o.arch === 'surround') { x.fillStyle = trim; x.fillRect(px - 6, py - 10, w + 12, h + 14); x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(px - 6, py - 10, w + 12, 3); }
    else { x.fillStyle = trim; x.fillRect(px - 5, py - 8, w + 10, 8); } // flat lintel
    x.fillStyle = trim; x.fillRect(px - 6, py + h, w + 12, 5); // sill
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(px - 5, py + h + 5, w + 10, 2);
    x.fillStyle = '#f6f5f0'; x.fillRect(px, py, w, h); // frame
    const f = 3, lights = o.lights || 1;
    for (let k = 0; k < lights; k++) {
      const lx = px + f + k * (w - f) / lights, lw = (w - f) / lights - f;
      glass(lx, py + f, lw, h / 2 - f * 1.5, rr); glass(lx, py + h / 2 + f * .5, lw, h / 2 - f * 1.5, rr);
      if (o.bars) { x.fillStyle = '#f6f5f0'; x.fillRect(lx + lw / 2 - 1, py + f, 2, h - 2 * f); }
    }
    x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(px, py + h / 2 - 1, w, 1);
  };
  const doorway = (X0, Y0, o) => {
    const x0 = .5, x1 = 1.4, px = X0 + x0 * MX, w = (x1 - x0) * MX, top = Y0 + S - 2.2 * MY, bot = Y0 + S - .15 * MY;
    if (o.surround) { x.fillStyle = o.trim; x.fillRect(px - 10, Y0 + S - 2.95 * MY, w + 20, bot - (Y0 + S - 2.95 * MY)); x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(px - 12, Y0 + S - 2.95 * MY, w + 24, 4); }
    if (o.arched) {
      const cx = px + w / 2, cy = top, rad = w / 2;
      x.fillStyle = o.archCol || o.trim; x.beginPath(); x.arc(cx, cy, rad + 6, Math.PI, 0); x.lineTo(cx + rad + 6, bot); x.lineTo(cx - rad - 6, bot); x.fill();
      x.fillStyle = '#2b2622'; x.beginPath(); x.arc(cx, cy, rad, Math.PI, 0); x.lineTo(cx + rad, bot); x.lineTo(cx - rad, bot); x.fill();
      const g = x.createLinearGradient(0, cy - rad, 0, cy); g.addColorStop(0, '#9fb3c3'); g.addColorStop(1, '#3a4652');
      x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rad - 3, Math.PI, 0); x.closePath(); x.fill();
    } else {
      x.fillStyle = '#2b2622'; x.fillRect(px, top - .45 * MY, w, bot - top + .45 * MY);
      const g = x.createLinearGradient(0, top - .4 * MY, 0, top); g.addColorStop(0, '#9fb3c3'); g.addColorStop(1, '#3a4652');
      x.fillStyle = g; x.fillRect(px + 3, top - .4 * MY, w - 6, .35 * MY);
    }
  };
  const eaves = (X0, Y0, dentil) => {
    const g = x.createLinearGradient(0, Y0, 0, Y0 + 12); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(X0, Y0, S, 12);
    if (dentil) { x.fillStyle = 'rgba(245,240,230,.9)'; for (let i = 0; i < S; i += 8) x.fillRect(X0 + i, Y0 + 9, 5, 5); }
  };
  const downpipe = (X0, Y0) => { x.fillStyle = '#26282b'; x.fillRect(X0 + S - 5, Y0 + 6, 3, S - 6); x.fillRect(X0 + S - 9, Y0 + 4, 9, 5); };

  // ---- facades
  for (let m = 0; m < 7; m++) for (let l = 0; l < 4; l++) {
    const X0 = m * S, Y0 = l * S, M = MATERIALS[m], rr = rnd(100 + m * 10 + l);
    const brick = !(M.render || M.dash), trim = '#f4f2ec';
    fillMat(m, X0, Y0);
    x.fillStyle = M.render || M.dash ? 'rgba(40,40,40,.22)' : 'rgba(30,10,5,.25)'; x.fillRect(X0, Y0 + S - .32 * MY, S, .32 * MY); // plinth
    if (l === 2 || l === 3) { x.fillStyle = brick ? (m === 2 ? '#9a4a33' : '#d9c59a') : '#e0ddd5'; x.fillRect(X0, Y0 + S - 3.0 * MY, S, 5); x.fillRect(X0, Y0 + S - 3.0 * MY + 8, S, 3); }
    const arch = l === 2 && brick ? 'brick' : l === 1 ? 'surround' : 'flat';
    const archCol = m === 2 ? '#a4472e' : m === 1 ? '#c59a6a' : '#7d3324';
    doorway(X0, Y0, { arched: l !== 1, trim, surround: l === 1, archCol: brick ? archCol : trim });
    if (l === 3) win(X0, Y0, 2.15, 4.35, .8, 2.45, { rr, arch: 'flat', lights: 3, bars: false, trim });
    else win(X0, Y0, 2.55, 3.95, .85, 2.45, { rr, arch, archCol, bars: l !== 1, trim });
    if (l === 1) { win(X0, Y0, 2.65, 3.85, 3.35, 4.85, { rr, arch, bars: false, trim }); win(X0, Y0, .65, 1.25, 3.6, 4.6, { rr, arch, trim }); }
    else { win(X0, Y0, .55, 1.35, 3.35, 4.85, { rr, arch, archCol, bars: l !== 3, trim }); win(X0, Y0, 2.65, 3.85, 3.35, 4.85, { rr, arch, archCol, bars: l !== 3, trim }); }
    eaves(X0, Y0, l === 3 && brick);
    downpipe(X0, Y0);
  }
  // ---- plain walls and back walls
  for (let m = 0; m < 7; m++) {
    fillMat(m, m * S, 4 * S);
    const X0 = m * S, Y0 = 5 * S, rr = rnd(300 + m);
    fillMat(m, X0, Y0);
    win(X0, Y0, .6, 1.6, .9, 2.2, { rr, arch: 'flat', trim: '#f4f2ec' }); // kitchen
    x.fillStyle = '#e9e6de'; x.fillRect(X0 + 3.1 * MX, Y0 + S - 2.1 * MY, .85 * MX, 1.95 * MY); // back door
    glass(X0 + 3.2 * MX, Y0 + S - 2.0 * MY, .65 * MX, .8 * MY, rr);
    win(X0, Y0, .7, 1.5, 3.4, 4.6, { rr, arch: 'flat', trim: '#f4f2ec' });
    win(X0, Y0, 3.1, 3.9, 3.6, 4.5, { rr, arch: 'flat', trim: '#f4f2ec' });
    eaves(X0, Y0); downpipe(X0, Y0);
  }
  // ---- shopfronts (Catherine Street and friends)
  const fascias = ['#1d2a4a', '#24452f', '#5a1d2b', '#1b1b1b', '#3b2a5a', '#1f5a5a', '#6b3a1a', '#2a3a6a'];
  for (let i = 0; i < 8; i++) {
    const X0 = 7 * S, Y0 = i * S, rr = rnd(500 + i), m = [4, 0, 2, 4, 3, 0, 4, 1][i];
    fillMat(m, X0, Y0);
    if (MATERIALS[m].render) { x.fillStyle = 'rgba(235,225,200,.5)'; x.fillRect(X0, Y0, S, S); }
    win(X0, Y0, .55, 1.6, 3.5, 4.9, { rr, arch: 'flat', bars: true, trim: '#f4f2ec' }); win(X0, Y0, 3.0, 4.05, 3.5, 4.9, { rr, arch: 'flat', bars: true, trim: '#f4f2ec' });
    const top = Y0 + S - 3.15 * MY;
    x.fillStyle = '#efece4'; x.fillRect(X0, top - 4, S, S - (top - 4 - Y0)); // pilasters / frame
    x.fillStyle = fascias[i]; x.fillRect(X0 + 6, top, S - 12, .55 * MY); // fascia
    x.fillStyle = '#d9b45a'; x.fillRect(X0 + 6, top + .55 * MY - 2, S - 12, 2);
    const g = x.createLinearGradient(0, top + .6 * MY, 0, Y0 + S); g.addColorStop(0, '#b8cbd8'); g.addColorStop(.5, '#6b8091'); g.addColorStop(1, '#3a4652');
    x.fillStyle = g; x.fillRect(X0 + 12, top + .7 * MY, 3.2 * MX, 2.0 * MY); // window
    for (let k = 0; k < 7; k++) { x.fillStyle = `hsl(${rr() * 360},45%,${45 + rr() * 25}%)`; x.fillRect(X0 + 18 + rr() * 2.8 * MX, Y0 + S - (.6 + rr() * .8) * MY, 6 + rr() * 10, 8 + rr() * 16); }
    x.fillStyle = '#efece4'; x.fillRect(X0 + 12 + 1.6 * MX - 2, top + .7 * MY, 4, 2.0 * MY);
    x.fillStyle = fascias[i]; x.fillRect(X0 + 12, Y0 + S - .45 * MY, 3.2 * MX, .32 * MY); // stall riser
    x.fillStyle = '#2b2622'; x.fillRect(X0 + 3.75 * MX, top + .7 * MY, .9 * MX, 2.35 * MY); // door
    glass(X0 + 3.82 * MX, top + .8 * MY, .76 * MX, 1.3 * MY, () => .9);
    const name = (shops[i] || ['THE CORNER SHOP', 'LAUNDERETTE', 'BOOKS', 'NEWSAGENT', 'BAKERY', 'DELI', 'BARBER', 'FLORIST'][i]).toUpperCase();
    x.fillStyle = '#fff6dc'; x.textAlign = 'center'; x.textBaseline = 'middle';
    let fs = 22; x.font = `800 ${fs}px Georgia, serif`;
    while (x.measureText(name).width > S - 30 && fs > 9) { fs--; x.font = `800 ${fs}px Georgia, serif`; }
    x.fillText(name, X0 + S / 2, top + .29 * MY);
    eaves(X0, Y0); downpipe(X0, Y0);
  }
  // ---- roofs: slate (5 m wide x 5 m up the slope), slate with a rooflight, concrete tiles
  const slateCell = (X0, Y0, seed, tiles) => {
    const rr = rnd(seed);
    x.fillStyle = tiles ? '#8a5444' : '#6e7581'; x.fillRect(X0, Y0, S, S);
    const ch = tiles ? 14 : 11, cw = tiles ? 22 : 15;
    for (let row = 0; row * ch < S; row++) {
      const off = row % 2 ? cw / 2 : 0;
      for (let col = -1; col * cw < S; col++) {
        const v = (rr() - .5) * (tiles ? .16 : .14);
        x.fillStyle = v > 0 ? `rgba(200,210,230,${v})` : `rgba(0,0,10,${-v})`;
        x.fillRect(X0 + col * cw + off + 1, Y0 + row * ch, cw - 1.5, ch - 1);
      }
      x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(X0, Y0 + row * ch + ch - 2, S, 2);
      if (tiles) { x.fillStyle = 'rgba(255,220,200,.12)'; x.fillRect(X0, Y0 + row * ch, S, 3); }
    }
    for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(${rr() < .5 ? '170,170,120' : '40,40,45'},${.04 + rr() * .06})`; x.beginPath(); x.arc(X0 + rr() * S, Y0 + rr() * S, 1.5 + rr() * 4, 0, 7); x.fill(); }
  };
  slateCell(0, 6 * S, 41); slateCell(S, 6 * S, 42); slateCell(2 * S, 6 * S, 43, true);
  { // rooflight
    const X0 = S + 1.8 * MX, Y0 = 6 * S + 60; x.fillStyle = '#2c2f33'; x.fillRect(X0, Y0, 1.1 * MX, 70);
    const g = x.createLinearGradient(X0, Y0, X0 + 50, Y0 + 70); g.addColorStop(0, '#c9dbe8'); g.addColorStop(1, '#4b5d6c');
    x.fillStyle = g; x.fillRect(X0 + 4, Y0 + 4, 1.1 * MX - 8, 62);
  }
  { // lawn: mown stripes
    const X0 = 3 * S, Y0 = 6 * S, rr = rnd(61);
    for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#668f45' : '#6f984c'; x.fillRect(X0 + i * 32, Y0, 32, S); }
    for (let i = 0; i < 2500; i++) { x.fillStyle = rr() < .5 ? 'rgba(40,90,30,.3)' : 'rgba(190,230,120,.25)'; x.fillRect(X0 + rr() * S, Y0 + rr() * S, 1.5, 3); }
  }
  { // rough lawn with bare patches
    const X0 = 4 * S, Y0 = 6 * S, rr = rnd(62);
    x.fillStyle = '#6a8a42'; x.fillRect(X0, Y0, S, S);
    for (let i = 0; i < 30; i++) { x.fillStyle = `rgba(${rr() < .4 ? '140,120,80' : '60,110,40'},.35)`; x.beginPath(); x.arc(X0 + rr() * S, Y0 + rr() * S, 6 + rr() * 26, 0, 7); x.fill(); }
    for (let i = 0; i < 3000; i++) { x.fillStyle = rr() < .5 ? 'rgba(40,80,30,.35)' : 'rgba(170,200,110,.3)'; x.fillRect(X0 + rr() * S, Y0 + rr() * S, 1.5, 3); }
  }
  { // patio slabs
    const X0 = 5 * S, Y0 = 6 * S, rr = rnd(63);
    x.fillStyle = '#9d988d'; x.fillRect(X0, Y0, S, S);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) { const v = (rr() - .5) * .2; x.fillStyle = v > 0 ? `rgba(255,250,240,${v})` : `rgba(0,0,0,${-v})`; x.fillRect(X0 + i * 32 + 1, Y0 + j * 32 + 1, 30, 30); }
    for (let i = 0; i < 12; i++) { x.fillStyle = `hsl(${rr() * 360},40%,45%)`; x.beginPath(); x.arc(X0 + rr() * S, Y0 + rr() * S, 6 + rr() * 6, 0, 7); x.fill(); } // pots
  }
  { // close-board fence: 5 m long x 1.8 m tall, posts every 1.8 m
    const X0 = 6 * S, Y0 = 6 * S, rr = rnd(64);
    x.fillStyle = '#7a5a3e'; x.fillRect(X0, Y0, S, S);
    for (let i = 0; i < S; i += 6) { const v = (rr() - .5) * .25; x.fillStyle = v > 0 ? `rgba(255,230,200,${v})` : `rgba(0,0,0,${-v})`; x.fillRect(X0 + i, Y0, 5, S); x.fillStyle = 'rgba(0,0,0,.3)'; x.fillRect(X0 + i + 5, Y0, 1, S); }
    x.fillStyle = 'rgba(0,0,0,.25)'; for (let k = 0; k < 3; k++) x.fillRect(X0 + k * 92, Y0, 10, S);
    x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(X0, Y0 + 40, S, 6); x.fillRect(X0, Y0 + S - 60, S, 6);
  }
  { // white: vertex colour carrier
    x.fillStyle = '#ffffff'; x.fillRect(0, 7 * S, S, S);
    const rr = rnd(65); for (let i = 0; i < 1200; i++) { x.fillStyle = 'rgba(0,0,0,.04)'; x.fillRect(rr() * S, 7 * S + rr() * S, 3, 3); }
  }
  { // bay window: one canted face, 0..2.8 m tall
    const X0 = S, Y0 = 7 * S, rr = rnd(66), my = S / 2.8;
    x.fillStyle = '#f4f2ec'; x.fillRect(X0, Y0, S, S);
    x.fillStyle = '#e4e0d6'; x.fillRect(X0, Y0 + S - .75 * my, S, .75 * my);
    x.fillStyle = 'rgba(0,0,0,.15)'; x.fillRect(X0 + 20, Y0 + S - .6 * my, S - 40, .4 * my);
    glass(X0 + 18, Y0 + .25 * my, S - 36, 1.85 * my, rr);
    x.fillStyle = '#f4f2ec'; x.fillRect(X0 + 18, Y0 + .25 * my + .9 * my, S - 36, 8); x.fillRect(X0 + S / 2 - 3, Y0 + .25 * my, 6, 1.85 * my);
    x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(X0, Y0, S, 6);
  }
  { // front door: light panels, tinted per house
    const X0 = 2 * S, Y0 = 7 * S;
    x.fillStyle = '#ffffff'; x.fillRect(X0, Y0, S, S);
    x.fillStyle = 'rgba(0,0,0,.14)';
    for (const [a, b, c, d] of [[.14, .08, .34, .36], [.52, .08, .34, .36], [.14, .52, .34, .4], [.52, .52, .34, .4]]) x.fillRect(X0 + a * S, Y0 + b * S, c * S, d * S);
    x.fillStyle = 'rgba(255,255,255,.4)'; x.fillRect(X0 + .14 * S, Y0 + .08 * S, .34 * S, 4);
    x.fillStyle = '#c9a240'; x.fillRect(X0 + .38 * S, Y0 + .47 * S, .24 * S, 8); x.beginPath(); x.arc(X0 + .8 * S, Y0 + .5 * S, 7, 0, 7); x.fill();
    x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(X0, Y0, 6, S); x.fillRect(X0 + S - 6, Y0, 6, S); x.fillRect(X0, Y0, S, 6);
  }
  { // gravel
    const X0 = 3 * S, Y0 = 7 * S, rr = rnd(67); x.fillStyle = '#b3aa98'; x.fillRect(X0, Y0, S, S);
    for (let i = 0; i < 9000; i++) { const v = rr(); x.fillStyle = v < .5 ? 'rgba(90,80,70,.35)' : 'rgba(250,245,235,.4)'; x.fillRect(X0 + rr() * S, Y0 + rr() * S, 2, 2); }
  }
  { // shed boards (horizontal shiplap)
    const X0 = 4 * S, Y0 = 7 * S, rr = rnd(68); x.fillStyle = '#86603f'; x.fillRect(X0, Y0, S, S);
    for (let j = 0; j < S; j += 12) { x.fillStyle = 'rgba(0,0,0,.28)'; x.fillRect(X0, Y0 + j, S, 2); x.fillStyle = `rgba(255,230,200,${rr() * .12})`; x.fillRect(X0, Y0 + j + 2, S, 10); }
  }
  { // flower bed / front-garden planting
    const X0 = 5 * S, Y0 = 7 * S, rr = rnd(69); x.fillStyle = '#4d3b2a'; x.fillRect(X0, Y0, S, S);
    for (let i = 0; i < 260; i++) { x.fillStyle = rr() < .7 ? `rgba(${50 + rr() * 40},${100 + rr() * 60},${40 + rr() * 30},.9)` : `hsl(${[0, 330, 50, 280, 20][Math.floor(rr() * 5)]},70%,60%)`; x.beginPath(); x.arc(X0 + rr() * S, Y0 + rr() * S, 3 + rr() * 9, 0, 7); x.fill(); }
  }
  { // hedge
    const X0 = 6 * S, Y0 = 7 * S, rr = rnd(70); x.fillStyle = '#3d6b2e'; x.fillRect(X0, Y0, S, S);
    for (let i = 0; i < 1600; i++) { x.fillStyle = rr() < .5 ? 'rgba(20,50,15,.45)' : 'rgba(120,170,80,.4)'; x.beginPath(); x.arc(X0 + rr() * S, Y0 + rr() * S, 2 + rr() * 4, 0, 7); x.fill(); }
  }
  const t = tex(cv, false);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function slate(seed = 3) {
  const W = 256, H = 256, [c, x] = canvas(W, H), r = rnd(seed);
  x.fillStyle = '#5b6170'; x.fillRect(0, 0, W, H);
  const th = 16, tw = 22;
  for (let row = 0; row * th < H; row++) {
    for (let col = -1; col * tw < W; col++) {
      const off = row % 2 ? tw / 2 : 0, v = (r() - .5) * .25;
      x.fillStyle = v > 0 ? `rgba(200,210,230,${v})` : `rgba(0,0,10,${-v})`;
      x.fillRect(col * tw + off + 1, row * th + 1, tw - 2, th - 2);
    }
    x.fillStyle = 'rgba(0,0,0,.35)'; x.fillRect(0, row * th + th - 2, W, 2);
  }
  return tex(c);
}

export function grass(seed = 5) {
  const W = 512, H = 512, [c, x] = canvas(W, H), r = rnd(seed);
  x.fillStyle = '#5f8a42'; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { // soft patches
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 60), px = r() * W, py = r() * H;
    const col = r() < .5 ? '120,180,80' : '80,140,60';
    g.addColorStop(0, `rgba(${col},.35)`); g.addColorStop(1, `rgba(${col},0)`);
    x.save(); x.translate(px, py); x.fillStyle = g; x.fillRect(-60, -60, 120, 120); x.restore();
  }
  for (let i = 0; i < 9000; i++) {
    const v = r();
    x.strokeStyle = v < .5 ? 'rgba(40,90,30,.35)' : 'rgba(190,230,120,.3)';
    const px = r() * W, py = r() * H; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (r() - .5) * 3, py - 2 - r() * 4); x.stroke();
  }
  return tex(c);
}

export function asphalt(seed = 9) {
  const W = 512, H = 512, [c, x] = canvas(W, H), r = rnd(seed);
  x.fillStyle = '#4b4f57'; x.fillRect(0, 0, W, H);
  noise(x, W, H, .16, r, 26000, 2);
  for (let i = 0; i < 14; i++) { // patches & repairs
    x.fillStyle = r() < .5 ? 'rgba(0,0,0,.08)' : 'rgba(255,255,255,.04)';
    x.fillRect(r() * W, r() * H, 30 + r() * 120, 20 + r() * 70);
  }
  x.strokeStyle = 'rgba(20,20,20,.35)'; x.lineWidth = 1.2;
  for (let i = 0; i < 6; i++) { x.beginPath(); let px = r() * W, py = r() * H; x.moveTo(px, py); for (let k = 0; k < 6; k++) { px += (r() - .5) * 40; py += (r() - .5) * 40; x.lineTo(px, py); } x.stroke(); }
  return tex(c);
}

export function paving(seed = 11) {
  const W = 256, H = 256, [c, x] = canvas(W, H), r = rnd(seed);
  x.fillStyle = '#b9b5ad'; x.fillRect(0, 0, W, H);
  const s = 64;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = (r() - .5) * .14; x.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    x.fillRect(i * s + 1, j * s + 1, s - 2, s - 2);
  }
  noise(x, W, H, .1, r, 5000, 2);
  x.fillStyle = 'rgba(60,55,50,.45)';
  for (let i = 0; i <= 4; i++) { x.fillRect(i * s - 1, 0, 2, H); x.fillRect(0, i * s - 1, W, 2); }
  return tex(c);
}

export function softDot() {
  const [c, x] = canvas(64, 64), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.4, 'rgba(255,255,255,.6)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64); return tex(c, false);
}

export function blobShadow() {
  const [c, x] = canvas(64, 128), g = x.createRadialGradient(32, 64, 4, 32, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.save(); x.scale(1, 2); x.fillStyle = g; x.restore();
  x.fillStyle = g; x.fillRect(0, 0, 64, 128); return tex(c, false, false);
}

// White British street-name plate, e.g. "DALTON STREET" / "AL3"
export function streetSign(name) {
  const [c, x] = canvas(512, 128);
  x.fillStyle = '#fff'; x.fillRect(0, 0, 512, 128);
  x.strokeStyle = '#111'; x.lineWidth = 6; x.strokeRect(8, 8, 496, 112);
  x.fillStyle = '#111'; x.textAlign = 'center'; x.textBaseline = 'middle';
  let fs = 58; x.font = `800 ${fs}px Nunito, Arial, sans-serif`;
  while (x.measureText(name.toUpperCase()).width > 400 && fs > 20) { fs -= 2; x.font = `800 ${fs}px Nunito, Arial, sans-serif`; }
  x.fillText(name.toUpperCase(), 236, 66);
  x.fillStyle = '#d4202a'; x.font = '800 30px Nunito, Arial, sans-serif'; x.fillText('AL3', 466, 66);
  return tex(c, false);
}

export function roadSign(lines, bg = '#d4202a', fg = '#fff') {
  const [c, x] = canvas(512, 256);
  x.fillStyle = bg; x.fillRect(0, 0, 512, 256);
  x.strokeStyle = fg; x.lineWidth = 10; x.strokeRect(14, 14, 484, 228);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  const n = lines.length;
  lines.forEach((l, i) => { x.font = `900 ${i === 0 ? 70 : 40}px Nunito, Arial, sans-serif`; x.fillText(l, 256, 128 + (i - (n - 1) / 2) * 74); });
  return tex(c, false);
}

export function pSign() {
  const [c, x] = canvas(128, 128);
  x.fillStyle = '#1f4fd8'; x.beginPath(); x.roundRect(6, 6, 116, 116, 18); x.fill();
  x.strokeStyle = '#fff'; x.lineWidth = 8; x.stroke();
  x.fillStyle = '#fff'; x.font = '900 92px Nunito, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('P', 64, 70);
  return tex(c, false);
}

export function labelTex(text, bg = '#101b45', fg = '#fff') {
  const [c, x] = canvas(256, 64);
  x.font = '900 34px Nunito, Arial, sans-serif';
  const w = Math.min(248, x.measureText(text).width + 28);
  x.fillStyle = bg; x.beginPath(); x.roundRect(128 - w / 2, 6, w, 52, 14); x.fill();
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 128, 34);
  return tex(c, false);
}

export function stripes() {
  const [c, x] = canvas(128, 32);
  for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? '#fff' : '#e02020'; x.fillRect(i * 16, 0, 16, 32); }
  return tex(c);
}
