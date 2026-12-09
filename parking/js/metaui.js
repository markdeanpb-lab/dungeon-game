// Menu garage / missions / rank / wallet / daily bonus, and the results screen. Agent P.
// Talks to the game only through: game.pickIdx, game.state, game.cars, game.attract(), game.audio.
import { progress, DAILY, RANKS } from './progress.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-GB');
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
// stat bar ranges across the whole garage
const STAT_BARS = [['Speed', 'speed', 12.5, 19], ['Accel', 'accel', 6, 11.5], ['Grip', 'turn', .45, .8], ['Weight', 'mass', .8, 3.3]];

export class MetaUI {
  constructor(game, cars) {
    this.g = game; this.cars = cars;
    // a car whose model this build didn't load drives a stand-in instead of crashing (see PLAYER_CARS[].alt)
    for (const c of cars) if (game.garage?.models && !game.garage.models[c.role] && c.alt) c.role = c.alt;
    progress.setCars(cars);
    this.view = Math.max(0, this.idxOf(progress.selected)); game.pickIdx = this.view;
    this.shownCoins = progress.coins;
    this.setupPicker();
    $('mDaily').onclick = () => { this.click(); this.openDaily(); };
    $('mRank').onclick = () => { // tap the rank badge: peek at the next rank
      const r = progress.rank(); this.click(); clearTimeout(this._rankT);
      $('mXpT').textContent = r.nextTitle ? `Next: ${r.nextTitle} at Lv ${r.nextAt}` : 'Top rank. Bow down.';
      this._rankT = setTimeout(() => this.renderTop(), 2500);
    };
    $('dpClaim').onclick = () => this.claimDaily();
    $('dailyPop').addEventListener('pointerdown', e => { if (e.target === $('dailyPop')) this.closeDaily(); });
    $('result').addEventListener('pointerdown', e => { if (this.resAnim && !e.target.closest('button')) this.skip = true; });
    // refresh whenever the menu becomes visible (toMenu, back buttons, tune-in)
    new MutationObserver(() => { if (!$('menu').classList.contains('hidden')) this.onMenu(); })
      .observe($('menu'), { attributes: true, attributeFilter: ['class'] });
    progress.on((type) => { if (type === 'reset') { this.view = this.idxOf(progress.selected); this.g.pickIdx = this.view; this.renderMenu(); } });
    this.renderMenu();
  }
  get fast() { return this.resAnim && this.skip; } // results animation being skipped
  idxOf(id) { return Math.max(0, this.cars.findIndex(c => c.id === id)); }

  // ---------------------------------------------------------------- audio (guarded: keys may not exist yet)
  sfx(key, fallback, opts) {
    const a = this.g.audio; if (!a?.sfx || this.fast) return;
    const k = a.am?.sfx?.[key] ? key : fallback; if (k) a.sfx(k, opts || {});
  }
  say(key, opts) { try { this.g.audio?.say?.(key, opts); } catch { } }
  click() { this.sfx('click'); }
  tick(rate = 1) {
    const now = performance.now(); if (now - (this._tickT || 0) < 65) return; this._tickT = now;
    this.sfx('coin', 'click', { vol: .35, rate });
  }

  // ---------------------------------------------------------------- menu
  onMenu() {
    progress.refillMissions();
    this.view = this.g.pickIdx; this.shownCoins = progress.coins;
    this.renderMenu();
    clearTimeout(this._dailyT);
    if (progress.daily().can && !this._dailyAuto) { this._dailyAuto = true; this._dailyT = setTimeout(() => { if (!$('menu').classList.contains('hidden')) this.openDaily(); }, 700); }
  }
  renderMenu() { this.renderTop(); this.renderPick(); this.renderMissions($('mMissions'), progress.missions(), true); }
  renderTop() {
    const r = progress.rank();
    $('mLv').textContent = r.level; $('mRankT').textContent = r.title;
    $('mXp').style.width = (r.frac * 100).toFixed(1) + '%';
    $('mXpT').textContent = `${fmt(r.xp)} / ${fmt(r.need)} XP`;
    $('mRank').title = r.nextTitle ? `Next rank: ${r.nextTitle} at level ${r.nextAt}` : 'Top rank!';
    $('mCoinN').textContent = fmt(this.shownCoins);
    const d = progress.daily();
    $('mDaily').classList.toggle('ready', d.can);
    $('mDailyT').textContent = d.can ? 'Bonus!' : `🔥${d.streak}`;
    $('mDaily').setAttribute('aria-label', d.can ? 'Daily bonus ready' : `Daily streak ${d.streak} days`);
  }
  countCoins(el, from, to, ms = 700, pill) {
    const t0 = performance.now(); pill?.classList.remove('bump'); void pill?.offsetWidth; pill?.classList.add('bump');
    return new Promise(res => {
      const step = () => {
        const k = this.fast ? 1 : clamp01((performance.now() - t0) / ms), v = from + (to - from) * easeOut(k);
        el.textContent = fmt(v); if (k < 1) { if (to !== from) this.tick(1 + k * .5); requestAnimationFrame(step); } else res();
      };
      step();
    });
  }
  // coins fly from an element to the wallet pill
  flyCoins(fromEl, toEl, n = 8, layer = $('flyLayer')) {
    if (!fromEl || !toEl || matchMedia('(prefers-reduced-motion:reduce)').matches) return Promise.resolve();
    const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
    const x0 = a.left + a.width / 2, y0 = a.top + a.height / 2, x1 = b.left + 16, y1 = b.top + b.height / 2;
    const all = [];
    for (let i = 0; i < n; i++) {
      const c = document.createElement('span'); c.className = 'coin flycoin'; c.textContent = '£'; layer.appendChild(c);
      const sx = x0 + (Math.random() - .5) * 90, sy = y0 + (Math.random() - .5) * 40, mx = (sx + x1) / 2 + (Math.random() - .5) * 120, my = Math.min(sy, y1) - 60 - Math.random() * 80;
      const anim = c.animate([
        { transform: `translate(${x0 - 13}px,${y0 - 13}px) scale(.4)`, opacity: 0 },
        { transform: `translate(${sx - 13}px,${sy - 13}px) scale(1.2)`, opacity: 1, offset: .25 },
        { transform: `translate(${mx - 13}px,${my - 13}px) scale(1)`, offset: .6 },
        { transform: `translate(${x1 - 13}px,${y1 - 13}px) scale(.7)`, opacity: 1 },
      ], { duration: 650 + i * 45, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'forwards' });
      all.push(anim.finished.then(() => { c.remove(); this.tick(1.3); }).catch(() => c.remove()));
    }
    return Promise.all(all);
  }

  // ---------------------------------------------------------------- garage picker
  setupPicker() {
    const go = (d) => { this.click(); this.view = (this.view + d + this.cars.length) % this.cars.length; this.onView(d); };
    $('pPrev').onclick = () => go(-1); $('pNext').onclick = () => go(1);
    // swipe the card
    const card = $('pCard'); let sx = null, sy = 0;
    card.addEventListener('pointerdown', e => { if (!e.target.closest('button')) { sx = e.clientX; sy = e.clientY; } });
    card.addEventListener('pointerup', e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1); });
    card.addEventListener('pointercancel', () => sx = null);
  }
  onView(dir) {
    const c = this.cars[this.view];
    if (progress.owns(c.id)) { progress.select(c.id); this.g.pickIdx = this.view; }
    this.renderPick(dir);
    this.preview();
  }
  // show the viewed car (owned or not) driving round the menu backdrop; pickIdx stays on an owned car
  preview() {
    const g = this.g; if (g.state !== 'attract' || !g.cars?.[0]) return;
    const keep = g.pickIdx; g.pickIdx = this.view;
    try { g.attract(); } finally { g.pickIdx = keep; }
  }
  renderPick(dir = 0) {
    const c = this.cars[this.view], own = progress.owns(c.id), card = $('pCard');
    card.classList.toggle('locked', !own);
    if (dir) { card.classList.remove('swap', 'l'); void card.offsetWidth; card.classList.add('swap'); if (dir < 0) card.classList.add('l'); }
    $('pName').textContent = c.name; $('pDesc').textContent = c.desc;
    $('pIdx').textContent = `${this.view + 1}/${this.cars.length}`;
    const tag = $('pTag'); tag.className = 'pk-tag' + (own ? '' : ' lock'); tag.textContent = own ? (c.price ? 'OWNED' : 'FREE') : `🔒 £${fmt(c.price)}`;
    $('pStats').innerHTML = STAT_BARS.map(([n, k, lo, hi]) => {
      const v = c.stats[k], f = clamp01((v - lo) / (hi - lo));
      return `<span>${n}</span><div class="sb"><i style="width:${Math.round(8 + f * 92)}%"></i></div><span class="sv">${Math.round(1 + f * 9)}</span>`;
    }).join('') + (c.perk ? `<div class="pk-perk" style="grid-column:1/-1">★ ${esc(c.perk)}</div>` : '');
    const foot = $('pFoot');
    if (own) foot.innerHTML = `<div class="pk-own">✔ ${progress.selected === c.id ? 'Selected: ready to drive' : 'In your garage'}</div>`;
    else if (progress.canAfford(c.id)) {
      foot.innerHTML = `<span class="pk-lockic">🔓</span><button class="pk-buy wide" id="pBuy"><span class="coin">£</span>BUY ${fmt(c.price)}</button>`;
      $('pBuy').onclick = (e) => { e.stopPropagation(); this.buy(c.id, $('pBuy')); };
    } else {
      const f = clamp01(progress.coins / c.price);
      foot.innerHTML = `<span class="pk-lockic">🔒</span><div class="pk-need"><div class="nt"><span>£${fmt(progress.coins)} of <b>£${fmt(c.price)}</b></span><span>£${fmt(c.price - progress.coins)} to go</span></div><div class="nb"><i style="width:${(f * 100).toFixed(1)}%"></i></div></div>`;
    }
    $('pDots').innerHTML = this.cars.map((x, i) => `<i class="${i === this.view ? 'on' : progress.owns(x.id) ? 'ok' : 'lk'}"></i>`).join('');
    const sel = this.cars[this.g.pickIdx];
    const st = progress.stats();
    $('bPlay').innerHTML = !own ? `PLAY<small>in ${esc(sel.name)}</small>` : st.games ? `PLAY<small>Best ${fmt(st.best)} · ${st.wins} win${st.wins === 1 ? '' : 's'}</small>` : 'PLAY';
  }
  buy(id, btn) {
    const before = progress.coins;
    if (!progress.buy(id)) { this.sfx('bump', 'click'); return false; }
    this.sfx('ui_buy', 'park_ding'); setTimeout(() => this.sfx('unlock', 'crowd_cheer', { vol: .7 }), 250);
    this.say('unlock', { priority: 2 });
    const i = this.idxOf(id); this.g.pickIdx = i;
    this.confetti(btn);
    if (!$('menu').classList.contains('hidden')) {
      this.view = i; this.countCoins($('mCoinN'), before, progress.coins, 600, $('mWallet')); this.shownCoins = progress.coins;
      this.renderTop(); this.renderPick(); this.renderMissions($('mMissions'), progress.missions(), true);
    }
    return true;
  }
  confetti(el) {
    if (!el || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, cols = ['#ffd23f', '#2fd27a', '#ff4d4d', '#5fd0ff', '#fff'];
    for (let i = 0; i < 26; i++) {
      const s = document.createElement('i'); s.className = 'sparkle'; s.style.background = cols[i % cols.length]; document.body.appendChild(s);
      const a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 120;
      s.animate([{ transform: `translate(${x}px,${y}px) rotate(0)`, opacity: 1 }, { transform: `translate(${x + Math.cos(a) * d}px,${y + Math.sin(a) * d + 60}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }],
        { duration: 700 + Math.random() * 500, easing: 'cubic-bezier(.1,.7,.4,1)', fill: 'forwards' }).finished.then(() => s.remove()).catch(() => s.remove());
    }
  }

  // ---------------------------------------------------------------- missions list
  missionRow(m, frac = m.frac, have = m.have) {
    const near = !m.done && frac >= .6;
    const show = (v) => Number.isInteger(v) ? fmt(v) : v.toFixed(1);
    return `<div class="mrow${m.done ? ' done' : ''}${near ? ' near' : ''}" data-uid="${m.uid}"><span class="m-ic">${m.done ? '<i class="tick"></i>' : m.icon}</span>
      <div class="m-body"><div class="m-txt">${esc(m.text)}</div><div class="m-bar"><i style="width:${(frac * 100).toFixed(1)}%"></i><span>${show(Math.min(have, m.goal))} / ${show(m.goal)}</span></div></div>
      <span class="m-rw"><span class="coin">£</span>${m.reward}</span></div>`;
  }
  renderMissions(el, list, header) {
    el.innerHTML = (header ? `<div class="cardh">MISSIONS <span>Complete them for coins</span></div>` : '') + list.map(m => this.missionRow(m)).join('');
  }

  // ---------------------------------------------------------------- daily bonus
  openDaily() {
    const d = progress.daily(), pop = $('dailyPop');
    $('dpStreak').textContent = d.can ? (d.streak > 1 ? `🔥 ${d.streak}-day streak!` : 'Welcome back to AL3!') : `🔥 ${d.streak}-day streak`;
    $('dpDays').innerHTML = DAILY.map((amt, i) => {
      const day = i + 1, cls = day < d.day || (!d.can && day === d.day) ? 'past' : day === d.day && d.can ? 'today' : '';
      return `<div class="dp-day ${cls}${day === 7 ? ' d7' : ''}">Day ${day}${day === 7 ? '+' : ''}<span class="coin">£</span><b>${amt}</b></div>`;
    }).join('');
    const nextAmt = DAILY[Math.min(DAILY.length, d.streak + (d.can ? 1 : 1)) - 1];
    if (d.can) { $('dpClaim').innerHTML = `CLAIM £${d.amount}`; $('dpClaim').disabled = false; $('dpNote').textContent = `Come back tomorrow for £${nextAmt}. Miss a day and the streak starts again.`; }
    else { $('dpClaim').innerHTML = 'SEE YOU TOMORROW'; $('dpClaim').disabled = false; $('dpNote').textContent = `Tomorrow's bonus: £${nextAmt}. Keep the streak going!`; }
    pop.classList.remove('hidden');
  }
  closeDaily() { $('dailyPop').classList.add('hidden'); }
  async claimDaily() {
    const btn = $('dpClaim');
    if (!progress.daily().can) { this.click(); this.closeDaily(); return; }
    const before = progress.coins, d = progress.claimDaily(); if (!d) return;
    btn.disabled = true; btn.innerHTML = `+£${d.amount}!`;
    this.sfx('daily_bonus', 'park_ding'); this.say('daily_bonus', { priority: 2 });
    this.confetti(btn);
    const today = $('dpDays').querySelector('.today'); today?.classList.replace('today', 'past');
    await this.flyCoins(btn, $('mWallet'), 10);
    this.sfx('cash_register', 'park_ding', { vol: .7 });
    await this.countCoins($('mCoinN'), before, progress.coins, 500, $('mWallet')); this.shownCoins = progress.coins;
    setTimeout(() => { this.closeDaily(); this.renderTop(); this.renderPick(); }, 350);
  }

  // ---------------------------------------------------------------- results
  /** Fill and animate the results screen. `s` = summary from progress.event('game_end'). */
  showResults(s, { won, winner, place, n }) {
    const replay = this._lastSummary === s; this._lastSummary = s;
    const ord = (p) => p + (p % 10 === 1 && p !== 11 ? 'st' : p % 10 === 2 && p !== 12 ? 'nd' : p % 10 === 3 && p !== 13 ? 'rd' : 'th');
    $('resIcon').textContent = won ? 'P' : winner ? ord(place) : 'X'; $('resIcon').className = won ? '' : 'lose';
    if (!won && winner) $('resIcon').style.fontSize = '30px'; else $('resIcon').style.fontSize = '';
    $('resTitle').textContent = won ? 'You got the space!' : winner ? `${winner.name} wins` : 'You\'re out!';
    $('resText').textContent = won ? 'Champion of AL3. The neighbours are furious.' : winner ? `${winner.name} bagged the last space. You finished ${ord(place)} of ${n}.` : `You finished ${ord(place)} of ${n}. The Park & Ride bus leaves every 20 minutes.`;
    $('rSub').textContent = `Best ${fmt(s.best)} · ${s.wins} win${s.wins === 1 ? '' : 's'} · ${s.games} game${s.games === 1 ? '' : 's'}`;
    $('rBest').classList.add('hidden'); $('rNudge').classList.add('hidden'); $('lvlPop').classList.add('hidden');
    this.skip = replay; // second showing (after "Watch the rest") jumps straight to the end
    this._run = (this._run || 0) + 1; const run = this._run;
    this.resAnim = true;
    this.animateResults(s, run).catch(e => console.error(e)).finally(() => { if (this._run === run) { this.resAnim = false; this.skip = false; } });
  }
  wait(ms, run) { return new Promise(r => { if (this.skip) return r(); const t0 = performance.now(); const f = () => (this.skip || this._run !== run || performance.now() - t0 >= ms) ? r() : requestAnimationFrame(f); f(); }); }
  async animateResults(s, run) {
    const live = () => this._run === run;
    // score lines
    const lines = s.lines.length ? s.lines : [{ label: 'Rounds survived', v: 0 }];
    $('rLines').innerHTML = ''; $('rScore').textContent = '0';
    $('rCoinN').textContent = fmt(s.coinsBefore); $('rBank').textContent = '+0'; $('rBankL').innerHTML = '';
    // XP: start from the pre-game state
    $('rLv').textContent = s.xpBefore.level; $('rRankT').textContent = this.rankTitle(s.xpBefore.level);
    $('rXp').style.transition = 'none'; $('rXp').style.width = (s.xpBefore.xp / s.xpBefore.need * 100) + '%'; $('rXpGain').textContent = `+${s.xpGain} XP`;
    // missions: show pre-game progress first (or the end state if skipping)
    const after = s.missionsAfter, beforeMap = new Map(s.missionsBefore.map(m => [m.uid, m]));
    $('rMissions').innerHTML = after.map(m => { const b = beforeMap.get(m.uid); return this.missionRow({ ...m, done: false }, b ? b.frac : 0, b ? b.have : 0); }).join('');
    await this.wait(250, run);
    let total = 0;
    for (const l of lines) {
      if (!live()) return;
      const row = document.createElement('div'); row.className = 'res-line'; row.innerHTML = `<span>${esc(l.label)}</span><b>+0</b>`; $('rLines').appendChild(row);
      const b = row.querySelector('b'), from = total; total += l.v;
      await this.countUp(b, 0, l.v, 300, '+');
      this.countUp($('rScore'), from, total, 260);
      await this.wait(110, run);
    }
    await this.countUp($('rScore'), total, s.score, 250);
    $('rScore').textContent = fmt(s.score);
    if (s.newBest && live()) { $('rBest').classList.remove('hidden'); this.sfx('style_bonus', 'park_ding'); if (!this.skip) this.say('new_record', { interrupt: false, priority: 2 }); }
    await this.wait(300, run); if (!live()) return;
    // coins banked
    let wallet = s.coinsBefore;
    $('rBankL').innerHTML = s.bank.map(b => `<div>${esc(b.label)} <b>+${fmt(b.v)}</b></div>`).join('');
    if (s.banked) { this.sfx('cash_register', 'park_ding', { vol: .8 }); this.flyCoins($('rBank'), $('rWallet'), Math.min(12, 3 + Math.round(s.banked / 25)), $('rFly')); }
    this.countUp($('rBank'), 0, s.banked, 700, '+');
    await this.countCoins($('rCoinN'), wallet, wallet + s.banked, 800, $('rWallet')); wallet += s.banked;
    await this.wait(200, run); if (!live()) return;
    // XP bar (with level-ups)
    let lv = s.xpBefore.level, xp = s.xpBefore.xp, gain = s.xpGain;
    while (gain > 0 && live()) {
      const need = progress.xpNeed(lv), room = need - xp, step = Math.min(gain, room);
      await this.fillXP(xp / need, (xp + step) / need, 250 + 550 * step / need, run);
      xp += step; gain -= step;
      if (xp >= need) {
        lv++; xp = 0;
        const up = s.levelUps.find(u => u.level === lv);
        await this.levelUp(lv, up, run);
        if (up) { await this.countCoins($('rCoinN'), wallet, wallet + up.coins, 400, $('rWallet')); wallet += up.coins; }
        $('rXp').style.width = '0%';
      }
    }
    $('rLv').textContent = s.xpAfter.level; $('rRankT').textContent = this.rankTitle(s.xpAfter.level);
    $('rXp').style.width = (s.xpAfter.xp / s.xpAfter.need * 100) + '%';
    if (!live()) return;
    await this.wait(150, run);
    // missions: fill bars, stamp completed ones, pay, then slide in replacements
    const rows = [...$('rMissions').querySelectorAll('.mrow')];
    after.forEach((m, i) => { const bar = rows[i]?.querySelector('.m-bar i'); if (bar) { bar.style.transition = this.skip ? 'none' : 'width .6s cubic-bezier(.2,1,.4,1)'; bar.style.width = (m.frac * 100) + '%'; const sp = rows[i].querySelector('.m-bar span'); if (sp) sp.textContent = `${Number.isInteger(m.have) ? fmt(m.have) : m.have.toFixed(1)} / ${fmt(m.goal)}`; rows[i].classList.toggle('near', !m.done && m.frac >= .6); } });
    await this.wait(650, run);
    for (const [i, m] of after.entries()) {
      if (!m.done || !live()) continue;
      const row = rows[i]; row.classList.add('done', 'stamped'); row.querySelector('.m-ic').innerHTML = '<i class="tick"></i>';
      this.sfx('style_bonus', 'park_ding');
      this.flyCoins(row.querySelector('.m-rw'), $('rWallet'), 5, $('rFly'));
      await this.countCoins($('rCoinN'), wallet, wallet + m.reward, 500, $('rWallet')); wallet += m.reward;
      await this.wait(350, run);
    }
    $('rCoinN').textContent = fmt(s.coinsAfter);
    if (s.missionsNew.length && live()) {
      await this.wait(500, run);
      const cur = progress.missions(), newIds = new Set(s.missionsNew.map(m => m.uid));
      $('rMissions').innerHTML = cur.map(m => this.missionRow(m)).join('');
      [...$('rMissions').querySelectorAll('.mrow')].forEach(r => { if (newIds.has(+r.dataset.uid)) { r.classList.add('slidein'); r.insertAdjacentHTML('beforeend', '<span class="m-new">NEW</span>'); } });
    }
    if (!live()) return;
    await this.wait(250, run);
    this.showNudge();
  }
  rankTitle(lv) { return RANKS[progress.rankOf(lv)][1]; }
  countUp(el, from, to, ms, prefix = '') {
    const t0 = performance.now();
    return new Promise(res => {
      const f = () => {
        const k = this.fast ? 1 : clamp01((performance.now() - t0) / ms);
        el.textContent = prefix + fmt(from + (to - from) * easeOut(k));
        if (k < 1) { if (to !== from) this.tick(1 + k * .6); requestAnimationFrame(f); } else res();
      };
      f();
    });
  }
  fillXP(a, b, ms, run) {
    const el = $('rXp'), t0 = performance.now();
    return new Promise(res => {
      const f = () => {
        const k = this.skip || this._run !== run ? 1 : clamp01((performance.now() - t0) / ms);
        el.style.width = ((a + (b - a) * easeOut(k)) * 100) + '%';
        if (k < 1) { this.tick(1.2 + b * .6); requestAnimationFrame(f); } else res();
      };
      f();
    });
  }
  async levelUp(lv, up, run) {
    $('rLv').textContent = lv; $('rRankT').textContent = this.rankTitle(lv);
    const badge = $('rBadge'); badge.classList.remove('pop'); void badge.offsetWidth; badge.classList.add('pop');
    this.sfx('level_up', 'crowd_cheer');
    if (this.skip) return;
    this.say('level_up', { priority: 2 });
    $('lpLv').textContent = lv; $('lpTitle').textContent = up?.newRank ? `New rank: ${up.title}` : this.rankTitle(lv); $('lpCoins').textContent = up ? `+£${up.coins}` : '';
    const pop = $('lvlPop'); pop.classList.add('hidden'); void pop.offsetWidth; pop.classList.remove('hidden');
    this.confetti($('rBadge'));
    await this.wait(1100, run);
    pop.classList.add('hidden');
  }
  showNudge() {
    const g = progress.nextGoal(), el = $('rNudge');
    if (!g) { el.classList.add('hidden'); return; }
    const c = g.car;
    el.classList.toggle('can', g.affordable);
    if (g.affordable) {
      el.innerHTML = `<span class="nu-ic">🔓</span><div class="nu-b"><small>NEW CAR UNLOCKABLE!</small><div class="nu-n">${esc(c.name)}</div></div><button class="pk-buy" id="rBuy"><span class="coin">£</span>BUY ${fmt(c.price)}</button>`;
      $('rBuy').onclick = () => {
        const before = progress.coins;
        if (this.buy(c.id, $('rBuy'))) {
          this.countCoins($('rCoinN'), before, progress.coins, 500, $('rWallet'));
          el.classList.remove('can');
          el.innerHTML = `<span class="nu-ic">🚗</span><div class="nu-b"><small>IT'S YOURS!</small><div class="nu-n">${esc(c.name)} is in the garage. Take it for a spin!</div></div>`;
          $('bAgain').innerHTML = 'PLAY AGAIN';
        }
      };
      this.sfx('unlock', 'park_ding', { vol: .8 });
    } else {
      const f = clamp01(progress.coins / c.price);
      el.innerHTML = `<span class="nu-ic">🔒</span><div class="nu-b"><small>NEXT IN THE GARAGE</small><div class="nu-n">${esc(c.name)}: £${fmt(g.need)} to go</div><div class="pk-need"><div class="nb"><i style="width:${(f * 100).toFixed(1)}%"></i></div></div></div>`;
    }
    el.classList.remove('hidden');
  }
}
