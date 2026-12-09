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

// Facade: 512x512 covers 5.2 m wide x 6 m high (two window bays, two storeys).
export function facade(style, seed = 1) {
  const W = 512, H = 512, [c, x] = canvas(W, H), r = rnd(seed);
  const base = style.brick;
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  if (style.render) { // painted render
    noise(x, W, H, .05, r, 3000, 3);
  } else {
    const bh = 9, bw = 26;
    for (let row = 0; row * bh < H; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let col = -1; col * bw < W; col++) {
        const v = (r() - .5) * .22;
        x.fillStyle = v > 0 ? `rgba(255,240,220,${v})` : `rgba(30,10,0,${-v})`;
        x.fillRect(col * bw + off + 1, row * bh + 1, bw - 2, bh - 2);
      }
      x.fillStyle = style.mortar; x.fillRect(0, row * bh, W, 1.6);
      for (let col = -1; col * bw < W; col++) x.fillRect(col * bw + off, row * bh, 1.6, bh);
    }
    noise(x, W, H, .08, r, 2500, 2);
  }
  // string course between storeys
  x.fillStyle = style.trim; x.fillRect(0, H / 2 - 6, W, 9);
  // windows: 2 bays x 2 floors
  for (let b = 0; b < 2; b++) for (let f = 0; f < 2; f++) {
    const cx = b * W / 2 + W / 4, top = f === 0 ? 40 : H / 2 + 40, ww = 96, wh = 150;
    const lx = cx - ww / 2;
    x.fillStyle = style.trim; x.fillRect(lx - 8, top - 14, ww + 16, 14); // lintel
    x.fillRect(lx - 10, top + wh, ww + 20, 10); // sill
    x.fillStyle = '#f4f1ea'; x.fillRect(lx, top, ww, wh); // frame
    const g = x.createLinearGradient(lx, top, lx + ww, top + wh);
    g.addColorStop(0, '#3d5d7a'); g.addColorStop(.45, '#8fb4cf'); g.addColorStop(.55, '#2e4a63'); g.addColorStop(1, '#1d3044');
    x.fillStyle = g; x.fillRect(lx + 7, top + 7, ww - 14, wh / 2 - 9); x.fillRect(lx + 7, top + wh / 2 + 2, ww - 14, wh / 2 - 9);
    x.fillStyle = '#f4f1ea'; x.fillRect(cx - 2, top + 7, 4, wh - 14);
    if (r() < .5) { x.fillStyle = 'rgba(255,255,255,.5)'; x.fillRect(lx + 10, top + 10, ww - 20, 28); } // net curtain
    if (f === 1 && r() < .35) { x.fillStyle = 'rgba(255,214,130,.35)'; x.fillRect(lx + 7, top + wh / 2 + 2, ww - 14, wh / 2 - 9); }
  }
  // plinth
  x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, H - 14, W, 14);
  return tex(c);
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
  x.fillStyle = '#6fae4b'; x.fillRect(0, 0, W, H);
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
