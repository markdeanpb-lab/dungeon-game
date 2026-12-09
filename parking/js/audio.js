// Audio: one streamed music element (radio), decoded voice + SFX buffers, engine loop, ducking.

// New v2 SFX keys fall back to an existing sound (key, rate, vol) until their own files exist in audio.json.
const SFX_FALLBACK = {
  coin: ['click', 1.9, .55], pickup: ['whoosh', 1.4, .8], item_ready: ['click', 1.3, .7], espresso_boost: ['boost', 1, 1],
  clamp: ['bin_crash', 1.7, .8], car_alarm: ['horn', .78, .55], cone_hit: ['bin_crash', 2.1, .6], spin_out: ['tyre_screech', 1.1, .7],
  snap_park: ['park_ding', .8, .8], style_bonus: ['go_beep', 1.35, .5], combo_up: ['countdown_beep', 1.6, .5],
  fast_forward: ['whoosh', .6, .9], whistle_warden: ['warden_whistle', 1, 1], level_up: ['crowd_cheer', 1, .6],
  unlock: ['go_beep', 1, .7], cash_register: ['click', 1.5, .6], ui_buy: ['click', 1.2, .8],
};
// New v2 voice keys fall back to an existing line set while Agent A's files are missing.
const VOICE_FALLBACK = { music_stopped_big: 'music_stop', handbrake_park: 'player_parked', player_clamped: 'hazard_warden' };

export class Audio {
  constructor(base) {
    this.base = base; this.muted = false; this.voiceBufs = {}; this.sfxBufs = {}; this.raw = {};
    this.lastLine = {}; this.onSub = null; this.speaking = null; this.bad = new Set();
  }
  async loadManifests() {
    const j = async (u) => { try { return await (await fetch(this.base + u)).json(); } catch { return null; } };
    this.am = (await j('audio.json')) || { music: {}, sfx: {} };
    this.vm = (await j('voice/voice.json')) || { lines: {} };
  }
  // fetch compressed bytes for every SFX and voice clip (small), decode later
  async prefetch(onProgress) {
    const files = [];
    for (const [k, v] of Object.entries(this.am.sfx || {})) (Array.isArray(v) ? v : [v]).forEach(f => files.push(typeof f === 'string' ? f : f.file));
    for (const arr of Object.values(this.vm.lines || {})) arr.forEach(l => files.push('voice/' + l.file));
    let n = 0;
    await Promise.all(files.map(async f => {
      try { const r = await fetch(this.base + f); if (r.ok) this.raw[f] = await r.arrayBuffer(); else this.bad.add(f); } catch { }
      onProgress?.(++n / files.length);
    }));
  }
  unlock() { // must run inside a user gesture
    if (!this.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      this.ctx = new C();
      const c = this.ctx;
      this.master = c.createGain(); this.master.connect(c.destination);
      this.comp = c.createDynamicsCompressor(); this.comp.threshold.value = -10; this.comp.ratio.value = 3; this.comp.connect(this.master);
      this.musicG = c.createGain(); this.musicG.gain.value = .8; this.musicG.connect(this.comp);
      this.voiceG = c.createGain(); this.voiceG.gain.value = 1.0; this.voiceG.connect(this.comp);
      this.sfxG = c.createGain(); this.sfxG.gain.value = .8; this.sfxG.connect(this.comp);
      this.el = document.createElement('audio'); this.el.preload = 'auto'; this.el.loop = false; this.el.crossOrigin = 'anonymous';
      this.el.setAttribute('playsinline', '');
      try { this.elSrc = c.createMediaElementSource(this.el); this.elSrc.connect(this.musicG); } catch { this.elSrc = null; }
      // silent tick to unlock iOS
      const b = c.createBuffer(1, 1, 22050), s = c.createBufferSource(); s.buffer = b; s.connect(c.destination); s.start(0);
    }
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { } // play even with the iPhone silent switch on
    this.ctx.resume?.();
    this.el.play().catch(() => { }); this.el.pause();
    this.decodeAll();
  }
  async decodeAll() {
    for (const k of Object.keys(this.am.sfx || {})) this.sfx(k, null, true);
  }
  async buf(f) {
    if (this.sfxBufs[f]) return this.sfxBufs[f];
    if (this.bad.has(f) || !this.ctx) return null;
    let raw = this.raw[f];
    if (!raw) { try { const r = await fetch(this.base + f); if (!r.ok) throw 0; raw = await r.arrayBuffer(); } catch { this.bad.add(f); return null; } }
    try {
      const b = await new Promise((res, rej) => { const pr = this.ctx.decodeAudioData(raw.slice(0), res, rej); pr?.catch?.(rej); });
      return (this.sfxBufs[f] = b);
    } catch (e) { if (!this.bad.has(f)) console.warn('audio decode failed', f); this.bad.add(f); return null; }
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 1; if (this.el) this.el.muted = m; }

  // ---------- SFX ----------
  hasSfx(key) { return !!this.am.sfx?.[key]; }
  // Plays an SFX by key. Missing keys, missing files and undecodable files are all silent no-ops.
  async sfx(key, opts = {}, preload = false) {
    try {
      if (!this.ctx || !this.am) return;
      let v = this.am.sfx?.[key], rm = 1, vm = 1;
      if (!v && !preload && SFX_FALLBACK[key]) { const [k2, r2, v2] = SFX_FALLBACK[key]; v = this.am.sfx?.[k2]; rm = r2; vm = v2; }
      if (!v) return;
      const list = (Array.isArray(v) ? v : [v]).map(f => typeof f === 'string' ? f : f?.file).filter(Boolean);
      if (!list.length) return;
      if (preload) { list.forEach(f => this.buf(f)); return; }
      const f = list[Math.floor(Math.random() * list.length)], b = await this.buf(f); if (!b) return;
      const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
      s.buffer = b; s.playbackRate.value = (opts?.rate ?? (1 + (Math.random() - .5) * .08)) * rm;
      g.gain.value = Math.max(0, (opts?.vol ?? 1) * vm); s.connect(g); g.connect(this.sfxG); s.start();
      return s;
    } catch { return; }
  }
  // ---------- engine ----------
  async engineStart() {
    if (!this.ctx || this.engine) return;
    const v = this.am.sfx?.engine_loop; if (!v) return;
    const f = (Array.isArray(v) ? v[0] : v); const file = typeof f === 'string' ? f : f.file;
    const b = await this.buf(file); if (!b || this.engine) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = b; s.loop = true; g.gain.value = 0; s.connect(g); g.connect(this.sfxG); s.start();
    this.engine = { s, g };
  }
  engineSet(speed, on) {
    if (!this.engine) return;
    const t = this.ctx.currentTime, a = Math.min(1, Math.abs(speed) / 16);
    this.engine.s.playbackRate.setTargetAtTime(.75 + a * .9, t, .08);
    this.engine.g.gain.setTargetAtTime(on ? .16 + a * .22 : 0, t, .1);
  }
  // ---------- music (the radio) ----------
  track(kind, i) { const m = this.am.music?.[kind]; if (!m) return null; return Array.isArray(m) ? m[i % m.length] : m; }
  playMusic(t, { offset = 0, loop = false, vol = .8 } = {}) {
    if (!this.el || !t) return;
    const url = this.base + t.file;
    if (!this.el.src.endsWith(encodeURI(t.file)) && !this.el.src.endsWith(t.file)) this.el.src = url;
    this.el.loop = loop;
    const gen = this.mgen = (this.mgen || 0) + 1;
    const go = () => { if (gen !== this.mgen) return; try { this.el.currentTime = offset; } catch { } this.el.play().catch(() => { }); };
    if (this.el.readyState >= 1 && this.el.src.endsWith(t.file)) go(); else { this.el.addEventListener('loadedmetadata', go, { once: true }); this.el.load(); }
    this.musicG.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicG.gain.setValueAtTime(vol, this.ctx.currentTime);
    this.musicVol = vol; this.current = t;
    if (!this.elSrc) this.el.volume = Math.min(1, vol);
  }
  stopMusic(fade = 0) {
    if (!this.el) return; this.mgen = (this.mgen || 0) + 1;
    if (fade) { this.musicG.gain.setTargetAtTime(0, this.ctx.currentTime, fade / 3); setTimeout(() => this.el.pause(), fade * 1000); }
    else this.el.pause();
    this.current = null;
  }
  duck(on) {
    if (!this.musicG) return;
    const v = on ? (this.musicVol ?? .8) * .32 : (this.musicVol ?? .8);
    this.musicG.gain.setTargetAtTime(v, this.ctx.currentTime, .12);
  }
  // ---------- DJ voice ----------
  has(key) { return !!this.vm.lines?.[key]?.length; }
  stopVoice() { if (this.speaking) { try { this.speaking.s.stop(); } catch { } } }
  async say(key, { interrupt = true, priority = 1 } = {}) {
    if (!this.has(key) && VOICE_FALLBACK[key]) key = VOICE_FALLBACK[key];
    const lines = this.vm.lines?.[key]; if (!lines?.length || !this.ctx) return 0;
    if (this.speaking && !interrupt) return 0;
    if (this.speaking && this.speaking.priority > priority) return 0;
    let i = Math.floor(Math.random() * lines.length);
    if (lines.length > 1 && i === this.lastLine[key]) i = (i + 1) % lines.length;
    this.lastLine[key] = i;
    const l = lines[i], b = await Promise.race([this.buf('voice/' + l.file), new Promise(r => setTimeout(() => r(null), 2500))]); if (!b) return 0;
    if (this.speaking) { try { this.speaking.s.stop(); } catch { } }
    const s = this.ctx.createBufferSource(); s.buffer = b; s.connect(this.voiceG);
    const me = { s, priority }; this.speaking = me;
    this.duck(true); this.onSub?.(l.text, b.duration, l.speaker);
    s.onended = () => { if (this.speaking === me) { this.speaking = null; this.duck(false); this.onSub?.(null); } };
    s.start();
    return b.duration;
  }
}
