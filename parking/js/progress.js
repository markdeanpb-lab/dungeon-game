// Progression and meta: wallet, garage unlocks, missions, rank/XP, daily bonus, best score and wins.
// Everything lives in one versioned localStorage blob (`kye_progress`). No DOM in here: the menu and
// results UI (metaui.js) only call the query methods below, and gameplay only calls `progress.event()`.

const KEY = 'kye_progress', VERSION = 1;

// ------------------------------------------------------------------ ranks
export const RANKS = [ // [first level of this rank, title]
  [1, 'Learner Driver'], [3, 'Kerb Crawler'], [6, 'Space Botherer'], [10, 'Double-Yellow Dodger'],
  [15, "Residents' Permit Holder"], [22, 'Parking Legend'], [30, 'Lord of Bernard Street'],
];
const xpNeed = (lv) => 200 + (lv - 1) * 110; // XP to go from `lv` to `lv + 1`
const levelUpCoins = (lv) => 40 + lv * 10;   // paid when you reach `lv`

// ------------------------------------------------------------------ daily bonus
export const DAILY = [50, 75, 100, 150, 200, 250, 500]; // by streak day 1..7 (day 7+ repeats the top)

// ------------------------------------------------------------------ missions
// v4: tiers sized for 6-car, ~3-minute games (5 rounds).
// kind: 'count' adds up over all games; 'game' must be done within one game (resets each game);
// 'max' keeps the best single value. `tiers` = goals for rank tiers 0..3; rewards scale with tier.
const style = (d, re) => (d?.styles || []).some(s => re.test(String(s)));
const POOL = [
  { id: 'steal', ev: 'steal', kind: 'count', tiers: [1, 2, 4, 6], txt: n => `Steal ${n} space${n > 1 ? 's' : ''} from a rival`, icon: '🦹' },
  { id: 'coins_game', ev: 'coin', kind: 'game', amt: d => d?.n ?? 1, tiers: [20, 30, 45, 60], txt: n => `Collect ${n} coins in one game`, icon: '🪙' },
  { id: 'coins_total', ev: 'coin', kind: 'count', amt: d => d?.n ?? 1, tiers: [60, 150, 300, 600], txt: n => `Collect ${n} coins`, icon: '💰' },
  { id: 'clamp', ev: 'item_hit', kind: 'count', when: d => /clamp/i.test(d?.item), tiers: [1, 2, 3, 5], txt: n => `Clamp ${n} rival${n > 1 ? 's' : ''}`, icon: '🔒' },
  { id: 'alarm_hit', ev: 'item_hit', kind: 'count', when: d => /alarm/i.test(d?.item), tiers: [1, 3, 5, 8], txt: n => `Blast ${n} rival${n > 1 ? 's' : ''} with a Car Alarm`, icon: '📢' },
  { id: 'cones', ev: 'item_hit', kind: 'count', when: d => /cone/i.test(d?.item), tiers: [1, 2, 4, 6], txt: n => `Spin out ${n} rival${n > 1 ? 's' : ''} with cones`, icon: '🚧' },
  { id: 'items', ev: 'item_hit', kind: 'count', tiers: [2, 4, 8, 12], txt: n => `Hit rivals with items ${n} times`, icon: '🎯' },
  { id: 'pickups', ev: 'pickup', kind: 'count', tiers: [2, 4, 8, 12], txt: n => `Grab ${n} Parking Permit boxes`, icon: '🎁' },
  { id: 'espresso', ev: 'pickup', kind: 'count', when: d => /espresso|turbo/i.test(d?.item), tiers: [1, 2, 3, 5], txt: n => `Find ${n} Double Espresso${n > 1 ? 's' : ''}`, icon: '☕' },
  { id: 'win', ev: 'game_end', kind: 'count', when: d => d?.won, tiers: [1, 1, 2, 3], txt: n => n > 1 ? `Win ${n} games` : 'Win a game', icon: '🏆' },
  { id: 'survive', ev: 'round_survived', kind: 'max', val: d => d?.round ?? 0, tiers: [2, 3, 4, 4], txt: n => n >= 4 ? 'Make it to the final' : `Survive to round ${n + 1}`, icon: '🛡️' }, // 6 cars = 5 rounds
  { id: 'rounds', ev: 'round_survived', kind: 'count', tiers: [4, 8, 15, 25], txt: n => `Survive ${n} rounds`, icon: '⏱️' },
  { id: 'top3', ev: 'game_end', kind: 'count', when: d => d?.place && d.place <= 3, tiers: [1, 2, 3, 4], txt: n => n > 1 ? `Finish top 3 in ${n} games` : 'Finish in the top 3', icon: '🥉' },
  { id: 'handbrake', ev: 'park', kind: 'count', when: d => style(d, /hand ?brake/i), tiers: [1, 2, 3, 5], txt: n => `Do ${n} handbrake park${n > 1 ? 's' : ''}`, icon: '🌀' },
  { id: 'reverse', ev: 'park', kind: 'count', when: d => style(d, /revers/i), tiers: [1, 2, 3, 5], txt: n => `Do ${n} reverse park${n > 1 ? 's' : ''}`, icon: '↩️' },
  { id: 'first_in', ev: 'park', kind: 'count', when: d => style(d, /first/i), tiers: [1, 2, 4, 6], txt: n => n > 1 ? `Be FIRST IN ${n} times` : 'Be FIRST IN to a space', icon: '🥇' },
  { id: 'last_space', ev: 'park', kind: 'count', when: d => style(d, /last/i), tiers: [1, 1, 2, 3], txt: n => n > 1 ? `Grab the LAST SPACE ${n} times` : 'Grab the LAST SPACE', icon: '🅿️' },
  { id: 'combo_park', ev: 'park', kind: 'count', when: d => (d?.styles?.length || 0) >= 2, tiers: [1, 2, 3, 5], txt: n => n > 1 ? `Land ${n} double-style parks` : 'Land a double-style park', icon: '✨' },
  { id: 'parks', ev: 'park', kind: 'count', tiers: [3, 6, 12, 20], txt: n => `Park ${n} times`, icon: '🚗' },
  { id: 'style_pts', ev: 'park', kind: 'game', amt: d => d?.points ?? 0, tiers: [300, 600, 1000, 1500], txt: n => `Score ${n.toLocaleString('en-GB')} park points in a game`, icon: '💯' },
  { id: 'alarms', ev: 'alarm', kind: 'count', tiers: [2, 4, 6, 10], txt: n => `Set off ${n} car alarms`, icon: '🚨' },
  { id: 'bumps', ev: 'bump', kind: 'game', tiers: [3, 6, 10, 15], txt: n => `Bump rivals ${n} times in one game`, icon: '💥' },
  { id: 'drift', ev: 'drift', kind: 'count', amt: d => d?.secs ?? 0, tiers: [6, 15, 30, 50], txt: n => `Drift for ${n} seconds`, icon: '🔥' },
  { id: 'drift_long', ev: 'drift', kind: 'max', val: d => d?.secs ?? 0, tiers: [1.5, 2, 2.5, 3.5], txt: n => `Hold a ${n}-second drift`, icon: '🏎️' },
  { id: 'score', ev: 'game_end', kind: 'max', val: d => d?.score ?? 0, tiers: [800, 1500, 2500, 3500], txt: n => `Score ${n.toLocaleString('en-GB')} in one game`, icon: '⭐' },
  { id: 'games', ev: 'game_end', kind: 'count', tiers: [2, 3, 4, 5], txt: n => `Play ${n} games`, icon: '🎮' },
  { id: 'win_car', ev: 'game_end', kind: 'count', car: true, when: (d, m) => d?.won && d.carId === m.car, tiers: [1, 1, 1, 2], txt: (n, m, name) => `Win with ${name || 'your new motor'}`, icon: '🚚' },
];
const REWARD = [60, 100, 160, 240]; // coins per mission, by tier

const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayDiff = (a, b) => Math.round((new Date(b + 'T12:00') - new Date(a + 'T12:00')) / 864e5);
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

function fresh() {
  return {
    v: VERSION, coins: 0, earned: 0, xp: 0, level: 1, owned: [], car: null,
    best: 0, wins: 0, games: 0, daily: { last: null, streak: 0 },
    missions: [], seq: 0, life: {}, lastGame: null,
  };
}

class Progress {
  constructor() {
    this.cars = []; this.cur = null; this.listeners = new Set();
    this.s = this.load();
  }

  // ---------------------------------------------------------------- storage
  load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { s = null; }
    const f = fresh();
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      s = f; // migrate v1-of-the-game keys
      try { s.wins = Math.max(0, parseInt(localStorage.getItem('kye_wins')) || 0); } catch { }
    }
    // sanitise every field: a corrupt or half-written blob must never break the game
    const o = { ...f, ...s, v: VERSION };
    for (const k of ['coins', 'earned', 'xp', 'best', 'wins', 'games', 'seq']) o[k] = Math.max(0, Math.floor(num(o[k])));
    o.level = Math.max(1, Math.floor(num(o.level, 1)));
    o.owned = Array.isArray(o.owned) ? o.owned.filter(x => typeof x === 'string') : [];
    o.car = typeof o.car === 'string' ? o.car : null;
    o.daily = o.daily && typeof o.daily === 'object' ? { last: typeof o.daily.last === 'string' ? o.daily.last : null, streak: Math.max(0, Math.floor(num(o.daily.streak))) } : f.daily;
    o.life = o.life && typeof o.life === 'object' && !Array.isArray(o.life) ? o.life : {};
    o.missions = Array.isArray(o.missions) ? o.missions.filter(m => m && POOL.some(p => p.id === m.id) && num(m.goal) > 0).map(m => ({
      id: m.id, goal: num(m.goal), have: Math.max(0, num(m.have)), reward: Math.max(0, Math.floor(num(m.reward))), tier: num(m.tier), car: m.car || null, done: !!m.done, uid: num(m.uid),
    })) : [];
    o.lastGame = null; // summaries are per-session
    return o;
  }
  save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch { } }
  reset() { this.s = fresh(); this.cur = null; this.ensureOwned(); this.fillMissions(); this.save(); this.emit('reset'); }
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(type, data) { for (const fn of this.listeners) { try { fn(type, data); } catch (e) { console.error(e); } } }

  // ---------------------------------------------------------------- garage
  /** Give progress the car table (PLAYER_CARS: {id, name, price, ...}). Call once at start-up. */
  setCars(cars) {
    this.cars = cars; this.ensureOwned(); this.fillMissions(); this.save();
  }
  ensureOwned() {
    for (const c of this.cars) if (!c.price && !this.s.owned.includes(c.id)) this.s.owned.push(c.id);
    if (!this.cars.some(c => c.id === this.s.car && this.owns(c.id))) this.s.car = this.cars.find(c => this.owns(c.id))?.id || null;
  }
  owns(id) { return this.s.owned.includes(id) || !!this.cars.find(c => c.id === id && !c.price); }
  price(id) { return this.cars.find(c => c.id === id)?.price || 0; }
  canAfford(id) { return !this.owns(id) && this.s.coins >= this.price(id); }
  get coins() { return this.s.coins; }
  get selected() { return this.s.car; }
  select(id) { if (!this.owns(id)) return false; this.s.car = id; this.save(); return true; }
  /** Buy a car. Returns true on success (and selects it). */
  buy(id) {
    const p = this.price(id);
    if (this.owns(id) || !this.cars.some(c => c.id === id) || this.s.coins < p) return false;
    this.s.coins -= p; this.s.owned.push(id); this.s.car = id; this.save();
    this.emit('buy', { id, price: p });
    return true;
  }
  /** Cheapest car you can't afford yet, with how much more you need (null if you own everything). */
  nextGoal() {
    const locked = this.cars.filter(c => !this.owns(c.id)).sort((a, b) => a.price - b.price);
    const can = locked.filter(c => c.price <= this.s.coins);
    if (can.length) return { car: can[can.length - 1], affordable: true, need: 0 };
    return locked.length ? { car: locked[0], affordable: false, need: locked[0].price - this.s.coins } : null;
  }

  // ---------------------------------------------------------------- rank / XP
  rankOf(level) { let r = 0; RANKS.forEach(([lv], i) => { if (level >= lv) r = i; }); return r; }
  rank() {
    const lv = this.s.level, ri = this.rankOf(lv);
    return { level: lv, title: RANKS[ri][1], rankIdx: ri, xp: this.s.xp, need: xpNeed(lv), frac: Math.min(1, this.s.xp / xpNeed(lv)), nextTitle: RANKS[ri + 1]?.[1] || null, nextAt: RANKS[ri + 1]?.[0] || null };
  }
  tier() { return Math.min(3, Math.floor((this.s.level - 1) / 4)); }
  addXP(n) {
    const ups = [];
    this.s.xp += Math.max(0, Math.round(n));
    while (this.s.xp >= xpNeed(this.s.level)) {
      this.s.xp -= xpNeed(this.s.level); this.s.level++;
      const lv = this.s.level, coins = levelUpCoins(lv), newRank = this.rankOf(lv) !== this.rankOf(lv - 1);
      this.s.coins += coins; this.s.earned += coins;
      ups.push({ level: lv, coins, title: RANKS[this.rankOf(lv)][1], newRank });
    }
    return ups;
  }
  /** XP earned for a game: a bit for playing, mostly from score. */
  xpFor({ score = 0, rounds = 0, won = false }) { return Math.round(25 + score / 8 + rounds * 25 + (won ? 150 : 0)); }

  // ---------------------------------------------------------------- daily bonus
  daily() {
    const t = today(), d = this.s.daily, gap = d.last ? dayDiff(d.last, t) : null;
    const can = d.last !== t && this.s.games > 0; // never on the very first launch: first offered after your first results screen
    const streak = can ? (gap === 1 ? d.streak + 1 : 1) : d.streak; // the streak you'd be on if you claimed now
    return { can, streak, day: Math.min(DAILY.length, streak), amount: DAILY[Math.min(DAILY.length, streak) - 1], table: DAILY };
  }
  claimDaily() {
    const d = this.daily(); if (!d.can) return null;
    this.s.daily = { last: today(), streak: d.streak };
    this.s.coins += d.amount; this.s.earned += d.amount; this.save();
    this.emit('daily', d);
    return d;
  }

  // ---------------------------------------------------------------- missions
  missions() {
    return this.s.missions.map(m => {
      const def = POOL.find(p => p.id === m.id), carName = m.car ? this.cars.find(c => c.id === m.car)?.name : null;
      return { ...m, text: def.txt(m.goal, m, carName), icon: def.icon, frac: Math.min(1, m.have / m.goal), scope: def.kind };
    });
  }
  fillMissions(exclude = []) {
    const tier = this.tier();
    while (this.s.missions.length < 3) {
      const active = this.s.missions.map(m => m.id), recent = this.s.life._recent || [];
      const ownedExtra = this.cars.filter(c => c.price && this.owns(c.id));
      let opts = POOL.filter(p => !active.includes(p.id) && !exclude.includes(p.id) && !(p.car && !ownedExtra.length));
      const notRecent = opts.filter(p => !recent.includes(p.id)); if (notRecent.length >= 3) opts = notRecent;
      // until G's item/drift hooks exist in a build, the pool still works: every mission is reachable by events
      const def = opts[Math.floor(Math.random() * opts.length)] || POOL[0];
      const goal = def.tiers[tier];
      this.s.missions.push({ id: def.id, goal, have: 0, reward: REWARD[tier] + (def.id === 'win' || def.car ? 60 : 0), tier, car: def.car ? ownedExtra[Math.floor(Math.random() * ownedExtra.length)].id : null, done: false, uid: ++this.s.seq });
    }
  }
  /** Swap out completed missions (called at game end and when the menu opens). Returns the new ones. */
  refillMissions() {
    const gone = this.s.missions.filter(m => m.done).map(m => m.id);
    if (!gone.length) return [];
    const before = new Set(this.s.missions.map(m => m.uid));
    this.s.missions = this.s.missions.filter(m => !m.done);
    this.s.life._recent = [...gone, ...(this.s.life._recent || [])].slice(0, 6);
    this.fillMissions(gone); this.save();
    return this.missions().filter(m => !before.has(m.uid));
  }
  trackMissions(type, data) {
    const done = [];
    for (const m of this.s.missions) {
      if (m.done) continue;
      const def = POOL.find(p => p.id === m.id); if (def.ev !== type) continue;
      if (def.when && !def.when(data, m)) continue;
      if (def.kind === 'max') m.have = Math.max(m.have, num(def.val(data)));
      else if (def.kind === 'game') {
        const g = this.cur; if (!g) continue;
        g.mission[m.uid] = (g.mission[m.uid] || 0) + num(def.amt ? def.amt(data) : 1);
        m.have = Math.max(m.have, g.mission[m.uid]);
      } else m.have += num(def.amt ? def.amt(data) : 1);
      m.have = Math.round(m.have * 10) / 10;
      if (m.have >= m.goal) {
        m.have = m.goal; m.done = true;
        this.s.coins += m.reward; this.s.earned += m.reward;
        const info = { ...this.missions().find(x => x.uid === m.uid) };
        done.push(info); this.cur?.completed.push(info);
        this.emit('mission', info);
      }
    }
    if (done.length && !this.cur) this.refillMissions();
    return done;
  }

  // ---------------------------------------------------------------- game tracking
  startGame(data = {}) {
    this.cur = {
      gid: data.gid ?? null, carId: data.carId ?? this.s.car, t0: Date.now(), ended: false,
      tally: { coins: 0, parks: 0, parkPts: 0, styles: [], steals: 0, items: 0, pickups: 0, bumps: 0, alarms: 0, drift: 0, rounds: 0 },
      mission: {}, completed: [],
      before: { coins: this.s.coins, level: this.s.level, xp: this.s.xp, missions: this.missions() },
    };
    return this.cur;
  }
  /**
   * The single entry point for gameplay. Returns:
   *  - for 'game_end': the game summary (same object if called twice for one game);
   *  - otherwise: an array of missions completed by this event (often empty).
   */
  event(type, data = {}) {
    try { return this._event(type, data || {}); } catch (e) { console.error('progress.event', type, e); return type === 'game_end' ? this.s.lastGame : []; }
  }
  _event(type, d) {
    const now = Date.now();
    if (type === 'game_start') { this.startGame(d); return []; }
    if (type === 'game_end') {
      const c = this.cur;
      if (c && c.ended) { // duplicate (G and P both send it): same game if ids match, or within a few seconds
        const same = d.gid != null && c.gid != null ? d.gid === c.gid : now - c.endedAt < 15000;
        if (same) { if (c.gid == null && d.gid != null) { c.gid = d.gid; c.summary.gid = d.gid; } return c.summary; }
      }
      if (!c || c.ended) this.startGame(d);
      return this.endGame(d);
    }
    if (!this.cur || this.cur.ended) this.startGame({}); // an in-game event without game_start: open one
    const t = this.cur.tally;
    switch (type) {
      case 'coin': t.coins += num(d.n, 1); break;
      case 'pickup': t.pickups++; break;
      case 'item_hit': t.items++; break;
      case 'park': t.parks++; t.parkPts += num(d.points); if (Array.isArray(d.styles)) t.styles.push(...d.styles.map(String)); break;
      case 'steal': t.steals++; break;
      case 'bump': t.bumps++; break;
      case 'alarm': t.alarms++; break;
      case 'drift': t.drift += num(d.secs); break;
      case 'round_survived': t.rounds = Math.max(t.rounds + 1, num(d.round)); break;
      case 'eliminated': t.outRound = num(d.round); break;
    }
    const life = this.s.life; life[type] = (life[type] || 0) + 1;
    const done = this.trackMissions(type, d);
    this.save();
    return done;
  }
  endGame(d) {
    const c = this.cur, t = c.tally, s = this.s;
    c.gid ??= d.gid ?? null;
    if (d.carId) c.carId = d.carId;
    const won = !!d.won;
    const rounds = Math.max(t.rounds, num(d.rounds, num(d.stats?.rounds, 0)));
    const coinsPicked = Math.max(0, Math.round(num(d.coins, t.coins)));
    const bumps = Math.max(t.bumps, num(d.stats?.bumps));
    // score: G's real score when present; otherwise a stand-in built from what we know
    const hasScore = typeof d.score === 'number' && isFinite(d.score);
    const score = Math.max(0, Math.round(hasScore ? d.score : t.parkPts + coinsPicked * 10 + rounds * 150 + (won ? 500 : 0)));
    const place = num(d.place, num(d.stats?.place, won ? 1 : 0)) || null;
    // the score breakdown shown on the results screen (lines sum to `score`)
    const lines = [], B = d.breakdown && typeof d.breakdown === 'object' ? d.breakdown : null;
    if (hasScore && B) { // gameplay says where every point came from: parking first, coins are a sideshow
      const n = (k) => Math.round(num(B[k]));
      if (n('parks')) lines.push({ k: 'parks', label: `Parking ×${t.parks}`, v: n('parks') });
      if (n('survive')) lines.push({ k: 'rounds', label: `Rounds survived ×${rounds}`, v: n('survive') });
      if (n('win')) lines.push({ k: 'win', label: 'Won the street', v: n('win') });
      if (n('coins')) lines.push({ k: 'coins', label: `Coin combos ×${coinsPicked}`, v: n('coins') });
      const st = n('stunts') + n('fines'); // hits & drifts, less any fines
      if (st > 0) lines.push({ k: 'stunts', label: n('fines') ? 'Hits & drifts, less fines' : 'Hits & drifts', v: st });
      else if (st < 0) lines.push({ k: 'fines', label: 'Fines', v: st });
      const sum = lines.reduce((a, l) => a + l.v, 0); // the score can't go below 0: keep the lines adding up
      if (sum !== score) { const big = lines.reduce((m, l) => (!m || l.v > m.v ? l : m), null); if (big && big.v + score - sum >= 0) big.v += score - sum; else lines.push({ k: 'other', label: 'Other', v: score - sum }); }
    } else {
      if (t.parkPts) lines.push({ k: 'parks', label: `Style parks ×${t.parks}`, v: t.parkPts });
      if (coinsPicked) lines.push({ k: 'coins', label: `Coins ×${coinsPicked}`, v: coinsPicked * 10 });
      const knownPts = lines.reduce((a, l) => a + l.v, 0);
      if (!hasScore) { if (rounds) lines.push({ k: 'rounds', label: `Rounds survived ×${rounds}`, v: rounds * 150 }); if (won) lines.push({ k: 'win', label: 'Won the street', v: 500 }); }
      else if (score - knownPts > 0) lines.push({ k: 'other', label: t.items ? `Items & stunts` : 'Driving & stunts', v: score - knownPts });
    }
    // coins banked
    const bank = [];
    if (coinsPicked) bank.push({ label: 'Coins collected', v: coinsPicked });
    if (rounds) bank.push({ label: `Rounds survived ×${rounds}`, v: rounds * 30 }); // shorter games (6 cars): a bit more per round
    if (won) bank.push({ label: 'Winner bonus', v: 200 });
    const banked = bank.reduce((a, b) => a + b.v, 0);
    s.coins += banked; s.earned += banked;
    // records
    s.games++; if (won) s.wins++;
    const newBest = score > s.best && score > 0; const prevBest = s.best; if (newBest) s.best = score;
    // missions that resolve at game end, then XP
    const endData = { ...d, won, score, place, rounds, carId: c.carId };
    this.trackMissions('game_end', endData);
    const xpGain = this.xpFor({ score, rounds, won });
    const before = c.before, ups = this.addXP(xpGain);
    c.ended = true; c.endedAt = Date.now();
    const missionsAfter = this.missions(); // still holds the completed ones (ticked)
    const fresh = this.refillMissions();
    const summary = {
      gid: c.gid, won, place, round: num(d.round, rounds + 1), rounds, score, lines, newBest, prevBest, best: s.best,
      bumps, coinsPicked, bank, banked, missionCoins: c.completed.reduce((a, m) => a + m.reward, 0), levelCoins: ups.reduce((a, u) => a + u.coins, 0),
      coinsBefore: before.coins, coinsAfter: s.coins,
      xpGain, xpBefore: { level: before.level, xp: before.xp, need: xpNeed(before.level) }, xpAfter: { level: s.level, xp: s.xp, need: xpNeed(s.level) }, levelUps: ups,
      missionsBefore: before.missions, missionsAfter, missionsNew: fresh, completed: c.completed.slice(),
      nextGoal: this.nextGoal(), wins: s.wins, games: s.games, carId: c.carId, secs: Math.round((Date.now() - c.t0) / 1000),
    };
    c.summary = summary; s.lastGame = null; this.lastGame = summary;
    this.save();
    this.emit('game_end', summary);
    return summary;
  }

  // ---------------------------------------------------------------- misc queries
  stats() { return { best: this.s.best, wins: this.s.wins, games: this.s.games, coins: this.s.coins, earned: this.s.earned, level: this.s.level }; }
  xpNeed(lv) { return xpNeed(lv); }
}

export const progress = new Progress();
if (typeof window !== 'undefined') window.__progress = progress;
