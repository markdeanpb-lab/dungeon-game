/* EWR Mobile - simulation engine.
 * Pure game logic: no DOM access. Works in the browser and under Node (for balance tests). */
(function (root) {
  'use strict';

  // ---------- helpers ----------
  const rnd = (a, b) => a + Math.random() * (b - a);
  const rint = (a, b) => Math.floor(rnd(a, b + 1));
  const chance = p => Math.random() < p;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const avg = a => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const money = n => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');

  // ---------- constants ----------
  const SIZES = ['', 'Global', 'National', 'Cult', 'Regional', 'Small', 'Backyard'];
  const POS = { 1: 'Main Event', 2: 'Upper Midcard', 3: 'Midcard', 4: 'Lower Midcard', 5: 'Opener', 6: 'Jobber', 25: 'Non-Wrestler', 50: 'Manager' };
  const POS_SHORT = { 1: 'ME', 2: 'UM', 3: 'MC', 4: 'LM', 5: 'OP', 6: 'JB', 25: 'NW', 50: 'MGR' };
  const NATS = ['Other', 'American', 'Australian', 'Mexican', 'Canadian', 'British', 'Japanese', 'European'];
  const DISP = { F: 'Face', H: 'Heel', T: 'Tweener' };
  const MONTHS = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const SLOTS = { P: ['Prime Time', 8, 1.0], E: ['Early Evening', 7, 0.75], L: ['Late Evening', 6, 0.6], G: ['Graveyard', 5, 0.4] };
  // per size index (1 Global .. 6 Backyard)
  const CAPACITY = [0, 16000, 7000, 2500, 1100, 500, 180];
  const TICKET = [0, 48, 35, 25, 18, 12, 8];
  const PRODUCTION = [0, 220000, 70000, 15000, 4000, 1200, 300];
  const SPONSOR = [0, 1500000, 400000, 60000, 15000, 4000, 800];
  const PPV_BUYS = [0, 380000, 90000, 9000, 0, 0, 0];
  const EXPECT = [0, 72, 66, 62, 52, 44, 38];      // show rating needed to hold public image
  const OVER_CAP = [0, 100, 92, 80, 66, 52, 38];   // above this, over grows slowly in a fed this size
  const ROSTER_TARGET = [0, 80, 55, 36, 28, 22, 16];
  const OPEN_FEE = 30;      // open-contract wage unit -> $ per appearance
  const WRITTEN_FEE = 1000; // written-contract wage unit -> $ per month

  const MATCH_TYPES = {
    singles: { name: 'Singles', sides: [1, 1] },
    tag: { name: 'Tag Team', sides: [2, 2] },
    triple: { name: 'Triple Threat', sides: [1, 1, 1] },
    four: { name: 'Fatal Four-Way', sides: [1, 1, 1, 1] },
    handicap: { name: 'Handicap (1 v 2)', sides: [1, 2] },
    six: { name: 'Six-Man Tag', sides: [3, 3] },
    eight: { name: 'Eight-Man Tag', sides: [4, 4] },
  };
  // w = style weights (brawl, speed, tech); dmg = injury/condition factor; crowd = heat bonus; risk = min promotion risk
  const STIPS = {
    normal: { name: 'Standard', w: [1, 1, 1], dmg: 1, crowd: 0, risk: 0, dq: true },
    nodq: { name: 'No DQ', w: [2, 1, 1], dmg: 1.3, crowd: 3, risk: 20, dq: false },
    fca: { name: 'Falls Count Anywhere', w: [3, 1, 0.5], dmg: 1.4, crowd: 4, risk: 30, dq: false },
    submission: { name: 'Submission', w: [0.5, 0.5, 3], dmg: 1.1, crowd: 2, risk: 0, dq: true },
    iquit: { name: 'I Quit', w: [2, 0.5, 2], dmg: 1.4, crowd: 5, risk: 35, dq: false },
    lms: { name: 'Last Man Standing', w: [3, 0.5, 1], dmg: 1.5, crowd: 5, risk: 25, dq: false },
    tables: { name: 'Tables', w: [2, 2, 0.5], dmg: 1.5, crowd: 4, risk: 35, dq: false, spots: true },
    ladder: { name: 'Ladder', w: [1, 3, 1], dmg: 1.9, crowd: 7, risk: 40, dq: false, spots: true },
    cage: { name: 'Steel Cage', w: [2, 1, 1], dmg: 1.4, crowd: 6, risk: 20, dq: false },
    ironman: { name: 'Iron Man (30 min)', w: [0.5, 1, 3], dmg: 1.5, crowd: 3, risk: 0, dq: true, long: true },
    firstblood: { name: 'First Blood', w: [3, 0.5, 0.5], dmg: 1.6, crowd: 4, risk: 50, dq: false },
    hiac: { name: 'Hell In A Cell', w: [3, 1, 1], dmg: 2.3, crowd: 10, risk: 60, dq: false, spots: true },
    barbed: { name: 'Barbed Wire', w: [3, 0.5, 0.5], dmg: 2.6, crowd: 8, risk: 75, dq: false },
    death: { name: 'Death Match', w: [3, 1, 0], dmg: 3, crowd: 10, risk: 85, dq: false, spots: true },
  };
  const FINISHES = {
    clean: 'Clean pinfall / submission',
    finisher: 'Hits finisher',
    cheat: 'Cheating (feet on ropes, foreign object)',
    runin: 'Interference (run-in)',
    dq: 'Disqualification',
    countout: 'Count-out',
    draw: 'Draw / no contest',
  };
  const PROMO_TYPES = {
    hype: { name: 'Hype themselves', needsTarget: false },
    callout: { name: 'Call out a rival', needsTarget: true },
    challenge: { name: 'Issue a title challenge', needsTarget: true },
    turn: { name: 'Turn (switch face/heel)', needsTarget: false },
  };
  const ANGLE_TYPES = {
    attack: { name: 'Backstage attack', needsB: true },
    beatdown: { name: 'In-ring beat-down', needsB: true },
    confront: { name: 'Face-to-face confrontation', needsB: true },
    save: { name: 'Run-in save', needsB: true },
    turn: { name: 'Shocking turn', needsB: false },
    celebrate: { name: 'Celebration / segment', needsB: false },
  };

  // ---------- state ----------
  let S = null; // the current game state

  function wById(id) { return S.workers[id]; }
  function pById(id) { return S.promos.find(p => p.id === id); }
  function player() { return pById(S.pid); }
  function weekIndex() { return (S.date.y - 2004) * 48 + (S.date.m - 1) * 4 + (S.date.w - 1); }
  function dateStr(d) { d = d || S.date; return `Week ${d.w}, ${MONTHS[d.m]} ${d.y}`; }

  function newGame(promoId, playerName) {
    const D = root.EWR_DATA;
    S = {
      v: 1, pid: promoId, name: playerName || 'Booker', date: { y: 2004, m: 1, w: 1 },
      workers: {}, promos: [], belts: [], teams: [], feuds: [], inbox: [], news: [], results: [],
      settings: { houseShows: true }, nextId: 10000, gameOver: false, started: Date.now(), monthsInRed: 0,
      booked: {}, history: [],
    };
    for (const p of D.promotions) {
      S.promos.push({
        id: p.id, name: p.name, init: p.init, size: p.size, image: p.image, money: p.money, risk: p.risk,
        prod: Math.max(30, p.prod), region: p.region, alive: true,
        tv: D.tv.filter(t => t.promo === p.id).map(t => ({ ...t, warnings: 0, lastRating: 0 })),
        events: D.events.filter(e => e.promo === p.id).map(e => ({ name: e.name, month: e.month })),
        lastRating: 0, ratings: [], monthIncome: 0, monthCost: 0, ledger: [],
      });
    }
    const alive = new Set(S.promos.map(p => p.id));
    for (const r of D.wrestlers) {
      const w = { ...r };
      w.pos = normPos(w.pos);
      w.emps = (w.emps || []).filter(e => alive.has(e[0])).map(e => [e[0], normPos(e[1])]);
      if (!w.emps.length) w.contract = 'Non';
      if (w.contract === 'Wri' && w.emps.length > 1) w.emps = [w.emps[0]];
      w.months = w.contract === 'Wri' ? rint(4, 30) : 0;
      w.morale = rint(65, 90);
      w.cond = rint(85, 100);
      w.inj = 0;
      w.apps = 0; w.monthApps = 0; w.wins = 0; w.losses = 0; w.streak = 0;
      w.wage = Math.max(1, w.wage);
      w.lastSeen = -99;
      w.retired = false;
      S.workers[w.id] = w;
    }
    let bid = 1;
    for (const b of D.belts) {
      if (!alive.has(b.promo)) continue;
      const belt = { ...b, id: bid++, since: 0, history: [], defended: 0 };
      fixBeltHolders(belt);
      S.belts.push(belt);
    }
    for (const t of D.teams) if (S.workers[t.a] && S.workers[t.b]) S.teams.push({ ...t });
    // trim "Development" / japan tours: workers with Japanese commitments miss week 2 of each month
    inbox(`Welcome to ${player().name}!`, `You have been hired as head booker of ${player().name}. ` +
      `The board expects good shows and a healthy bank balance. Book your shows from the Book tab, ` +
      `sign talent from Roster > Hire, and press "Next Week" when your shows are done. Good luck!`);
    return S;
  }

  function normPos(p) { if (p === 7) return 6; if (p === 75) return 25; return POS[p] ? p : 4; }

  function fixBeltHolders(b) {
    const ok = id => id && S.workers[id] && worksFor(S.workers[id], b.promo);
    if (!ok(b.h1)) b.h1 = 0;
    if (!b.singles && !ok(b.h2)) b.h2 = 0;
    if (!b.singles && (!b.h1 || !b.h2)) { b.h1 = 0; b.h2 = 0; }
    if (b.singles) b.h2 = 0;
  }

  function worksFor(w, pid) { return !w.retired && w.emps.some(e => e[0] === pid); }
  function posFor(w, pid) { const e = w.emps.find(e => e[0] === pid); return e ? e[1] : w.pos; }
  function setPos(w, pid, pos) { const e = w.emps.find(e => e[0] === pid); if (e) e[1] = pos; if (w.emps[0] && w.emps[0][0] === pid) w.pos = pos; }
  function roster(pid) { return Object.values(S.workers).filter(w => worksFor(w, pid)); }
  function onTour(w) { return w.japan && S.date.w === 2; }
  function available(w) { return w.inj <= 0 && !onTour(w) && !w.retired; }
  function canWrestle(w, pid) { const p = posFor(w, pid); return p <= 6 || p === 50 || p === 25; }
  function beltsOf(pid) { return S.belts.filter(b => b.promo === pid); }
  function teamOf(a, b) { return S.teams.find(t => (t.a === a && t.b === b) || (t.a === b && t.b === a)); }
  function feudBetween(pid, sideA, sideB) {
    return S.feuds.find(f => f.promo === pid && (
      (sideA.some(x => f.a.includes(x)) && sideB.some(x => f.b.includes(x))) ||
      (sideA.some(x => f.b.includes(x)) && sideB.some(x => f.a.includes(x)))));
  }
  function feudsOf(pid) { return S.feuds.filter(f => f.promo === pid); }

  function inbox(title, body, kind) {
    S.inbox.unshift({ id: S.nextId++, title, body, date: dateStr(), read: false, kind: kind || 'info' });
    if (S.inbox.length > 80) S.inbox.length = 80;
  }
  function news(text) { S.news.unshift({ text, date: dateStr() }); if (S.news.length > 60) S.news.length = 60; }

  // ---------- weekly schedule ----------
  function eventName(p) {
    const e = p.events.find(e => e.month === S.date.m) || p.events.find(e => e.month === 13);
    return e ? e.name : `${p.init} ${MONTHS[S.date.m]} Supercard`;
  }
  function showsThisWeek(p) {
    const list = [];
    for (const t of p.tv) list.push({ key: `tv:${t.name}`, type: 'tv', name: t.name, slot: t.slot, network: t.network, slots: SLOTS[t.slot] ? SLOTS[t.slot][1] : 6 });
    if (S.date.w === 4) list.push({ key: 'ppv', type: 'ppv', name: eventName(p), slots: 8, ppv: p.size <= 3 });
    else if (p.id === S.pid && !p.tv.length && S.settings.houseShows) list.push({ key: 'house', type: 'house', name: `${p.init} Live`, slots: 5 });
    return list;
  }
  function playerShows() {
    const p = player();
    return showsThisWeek(p).map(s => ({ ...s, done: !!(S.booked[s.key] && S.booked[s.key].done) }));
  }
  function minSegments(show) { return Math.max(3, show.slots - 2); }

  // ---------- ratings ----------
  function workRate(w, stip, pid) {
    const st = STIPS[stip] || STIPS.normal;
    const [bw, sw, tw] = st.w;
    const weighted = (w.brawl * bw + w.speed * sw + w.tech * tw) / (bw + sw + tw);
    let skill = 0.55 * weighted + 0.45 * Math.max(w.brawl, w.speed, w.tech);
    skill *= 0.75 + 0.25 * w.sell / 100;
    skill *= 1 - Math.abs(w.stiff - 55) / 400;
    skill *= 0.6 + 0.4 * w.cond / 100;
    skill *= 0.85 + 0.15 * w.morale / 100;
    if (st.spots && w.highspots) skill += 5;
    if (st.long && w.cond < 80) skill -= 6;
    const p = posFor(w, pid);
    if (p === 25 || p === 50) skill *= 0.85;
    return skill;
  }
  function styleVec(w) { const t = w.brawl + w.speed + w.tech + 1; return [w.brawl / t, w.speed / t, w.tech / t]; }

  function rateMatch(seg, pid, isMain, show) {
    const p = pById(pid);
    const all = seg.sides.flat().map(wById);
    const rates = all.map(w => workRate(w, seg.stip, pid));
    let q = 0.6 * avg(rates) + 0.4 * Math.max(...rates);
    // style chemistry between sides
    const vecs = seg.sides.map(s => { const v = [0, 0, 0]; s.forEach(id => styleVec(wById(id)).forEach((x, i) => v[i] += x / s.length)); return v; });
    let diff = 0; for (let i = 1; i < vecs.length; i++) diff += vecs[0].reduce((s, x, k) => s + Math.abs(x - vecs[i][k]), 0);
    q += 5 - diff / Math.max(1, vecs.length - 1) * 12;
    // tag-team experience
    for (const s of seg.sides) if (s.length === 2) { const t = teamOf(s[0], s[1]); q += t ? Math.min(8, t.exp / 8) : -3; }
    if (all.length > 4) q -= 2;
    // crowd
    const overs = all.map(w => w.over);
    let c = 0.5 * avg(overs) + 0.5 * Math.max(...overs);
    c = c * 0.85 + 8 + (STIPS[seg.stip] || STIPS.normal).crowd;
    const feud = seg.sides.length >= 2 && feudBetween(pid, seg.sides[0], seg.sides[1]);
    if (feud) c += feud.heat * 0.22;
    if (seg.title) { const b = S.belts.find(b => b.id === seg.title); if (b) c += b.prestige * 0.12; }
    const d0 = wById(seg.sides[0][0]).disp, d1 = wById(seg.sides[1][0]).disp;
    if (seg.sides.length === 2) c += (d0 !== d1 && d0 !== 'T' && d1 !== 'T') ? 4 : (d0 === d1 && d0 !== 'T' ? -4 : 0);
    c += avg(all.map(w => w.cha)) * 0.05;
    if (isMain) c += 4;
    // over-exposure: same participants in the previous week
    if (all.every(w => w.lastSeen >= weekIndex() - 1 && w.lastPartners && seg.sides.flat().filter(x => x !== w.id).every(x => w.lastPartners.includes(x)))) c -= 6;
    // finish
    let adj = 0;
    if (seg.finish === 'clean' || seg.finish === 'finisher') adj += isMain ? 2 : 1;
    if (seg.finish === 'draw') adj -= STIPS[seg.stip] && STIPS[seg.stip].long ? 0 : 5;
    if ((seg.finish === 'dq' || seg.finish === 'countout') && show.type === 'ppv' && isMain) adj -= 6;
    if (seg.finish === 'runin' && seg.runin && wById(seg.runin)) adj += wById(seg.runin).over / 40;
    q = clamp(q, 1, 100); c = clamp(c, 1, 100);
    let overall = (q + c) / 2 + adj;
    overall *= 0.9 + 0.1 * p.prod / 100;
    overall += rnd(-4, 4);
    let note = '';
    if (chance(0.04)) { overall -= 8; note = 'The match just never clicked with the crowd.'; }
    return { q: Math.round(q), c: Math.round(c), r: Math.round(clamp(overall, 1, 100)), note, feud };
  }

  function speakerFor(w) {
    // a wrestler with a manager who speaks better gets the manager on the mic
    if (w.manager && S.workers[w.manager] && S.workers[w.manager].cha > w.cha && S.workers[w.manager].speaks) return S.workers[w.manager];
    return w;
  }

  function ratePromo(seg, pid, isMain) {
    const p = pById(pid);
    const w = wById(seg.a);
    const sp = speakerFor(w);
    let r = sp.cha * 0.55 + w.over * 0.35 + 10;
    if (!sp.speaks) r -= 25;
    if (seg.b) { const t = wById(seg.b); r = r * 0.7 + (t.cha * 0.5 + t.over * 0.4) * 0.3; const f = feudBetween(pid, [w.id], [t.id]); if (f) r += f.heat * 0.15; }
    if (seg.style === 'challenge' && seg.b) { const b = S.belts.find(b => b.promo === pid && (b.h1 === seg.b || b.h2 === seg.b)); if (b) r += b.prestige * 0.08; }
    if (seg.style === 'turn') r += w.over > 40 ? 6 : -2;
    if (isMain) r += 2;
    r *= 0.9 + 0.1 * p.prod / 100;
    r += rnd(-6, 6);
    return { r: Math.round(clamp(r, 1, 100)) };
  }

  function rateAngle(seg, pid, isMain) {
    const p = pById(pid);
    const A = seg.a.map(wById), B = (seg.b || []).map(wById);
    const all = A.concat(B);
    let r = avg(all.map(w => w.cha)) * 0.35 + avg(all.map(w => w.over)) * 0.45 + 15 + p.prod / 10;
    if (B.length) {
      const f = feudBetween(pid, seg.a, seg.b); if (f) r += f.heat * 0.12;
      const da = A[0].disp, db = B[0].disp;
      if ((seg.type === 'attack' || seg.type === 'beatdown')) r += (da === 'H' && db === 'F') ? 5 : (da === db ? -8 : 0);
      if (seg.type === 'save') r += (da === 'F' && db === 'H') ? 5 : -6;
    }
    if (seg.type === 'turn') r += A[0].over > 40 ? 8 : 0;
    if (isMain) r += 2;
    r += rnd(-6, 6);
    return { r: Math.round(clamp(r, 1, 100)) };
  }

  // ---------- consequences ----------
  function addOver(w, pid, delta) {
    const p = pById(pid);
    if (delta > 0 && w.over >= OVER_CAP[p.size] + 10) delta *= 0.4;
    if (delta > 0 && w.over > 85) delta *= w.over > 92 ? 0.25 : 0.5;
    w.over = clamp(Math.round((w.over + delta) * 10) / 10, 0, 100);
  }
  function addMorale(w, d) { w.morale = clamp(Math.round(w.morale + d), 0, 100); }

  function applyMatch(seg, res, pid, show, log) {
    const sides = seg.sides;
    const all = sides.flat();
    const W = seg.finish === 'draw' ? -1 : seg.winner;
    const st = STIPS[seg.stip] || STIPS.normal;
    const avgOver = s => avg(s.map(id => wById(id).over));
    if (W >= 0) {
      const lose = sides.filter((_, i) => i !== W).flat();
      const wOver = avgOver(sides[W]), lOver = avg(lose.map(id => wById(id).over));
      const fin = { clean: 1, finisher: 1.3, cheat: 0, runin: 0, dq: -0.5, countout: -0.5 }[seg.finish] || 0;
      const gain = clamp((lOver - wOver) / 12 + (res.r - 50) / 20 + fin * 0.5, 0, 3);
      sides[W].forEach(id => { const w = wById(id); addOver(w, pid, gain); w.wins++; w.streak = Math.max(1, w.streak + 1); addMorale(w, 2); });
      const clean = seg.finish === 'clean' || seg.finish === 'finisher';
      lose.forEach(id => {
        const w = wById(id);
        addOver(w, pid, clean ? -(w.over > wOver + 10 ? 1.5 : 0.5) : -0.2);
        w.losses++; w.streak = Math.min(-1, w.streak - 1);
        const p = posFor(w, pid); if (p <= 2 && clean) addMorale(w, -4); else addMorale(w, -1);
      });
      if (res.r >= 80) all.forEach(id => addOver(wById(id), pid, 0.5));
      // title change
      if (seg.title) {
        const b = S.belts.find(b => b.id === seg.title);
        if (b) {
          const holders = [b.h1, b.h2].filter(Boolean);
          const winHolds = holders.length && sides[W].every(id => holders.includes(id));
          b.prestige = clamp(b.prestige + (res.r - 55) / 10, 1, 100);
          b.defended = weekIndex();
          if (!winHolds && (seg.finish !== 'dq' && seg.finish !== 'countout' || !holders.length)) {
            const old = holders.map(id => wById(id).name).join(' & ') || 'vacant';
            b.h1 = sides[W][0]; b.h2 = b.singles ? 0 : (sides[W][1] || 0);
            b.since = weekIndex();
            const nw = [b.h1, b.h2].filter(Boolean).map(id => wById(id).name).join(' & ');
            b.history.unshift({ who: nw, date: dateStr(), show: show.name });
            log.push(`🏆 NEW CHAMPION! ${nw} won the ${b.name} title (from ${old}).`);
            sides[W].forEach(id => { addOver(wById(id), pid, 3); addMorale(wById(id), 8); });
            if (pid !== S.pid) news(`${pById(pid).init}: ${nw} won the ${b.name} title at ${show.name}.`);
          } else if (winHolds) log.push(`The ${b.name} champion${b.singles ? '' : 's'} retained.`);
          else log.push(`Title doesn't change hands on a ${seg.finish === 'dq' ? 'disqualification' : 'count-out'}.`);
        }
      }
    } else {
      all.forEach(id => addOver(wById(id), pid, (res.r - 60) / 40));
    }
    // run-in
    if (seg.finish === 'runin' && seg.runin && wById(seg.runin)) addOver(wById(seg.runin), pid, 0.5);
    // feuds
    if (res.feud) {
      const f = res.feud;
      f.heat = clamp(f.heat + (res.r - 50) / 5 + 3, 0, 100); f.used = weekIndex(); f.segs++;
      if (W >= 0) { if (sides[W].some(x => f.a.includes(x))) f.tallyA++; else f.tallyB++; }
      if (seg.endFeud && W >= 0) endFeud(f, sides[W], log);
    }
    // condition & injuries
    all.forEach(id => {
      const w = wById(id);
      w.cond = clamp(w.cond - Math.round(4 + st.dmg * 4 + rnd(0, 4)), 5, 100);
      const opp = all.filter(x => x !== id).map(wById);
      let pInj = 0.012 * st.dmg * (1 + (100 - w.cond) / 50);
      if (opp.some(o => o.stiff > 80)) pInj += 0.01;
      if (w.highspots && st.spots) pInj += 0.01;
      if (w.age > 38) pInj += 0.005;
      if (chance(pInj)) {
        w.inj = rint(1, Math.round(3 + st.dmg * 4));
        log.push(`🚑 ${w.name} was injured during the match and will be out for about ${w.inj} week${w.inj > 1 ? 's' : ''}.`);
        if (pid === S.pid) inbox(`${w.name} injured`, `${w.name} picked up an injury at ${show.name} and is expected to miss ${w.inj} week(s).`, 'bad');
      }
    });
    // team experience
    sides.forEach(s => { if (s.length === 2) { const t = teamOf(s[0], s[1]); if (t) t.exp = Math.min(100, t.exp + 1); } });
  }

  function endFeud(f, winners, log) {
    const pid = f.promo;
    const winSideA = winners.some(x => f.a.includes(x));
    const W = winSideA ? f.a : f.b, L = winSideA ? f.b : f.a;
    const length = f.segs;
    const quality = f.heat / 100 * Math.min(1, length / 6);
    W.forEach(id => addOver(wById(id), pid, 2 + quality * 8));
    L.forEach(id => addOver(wById(id), pid, quality * 3 - 1));
    log.push(`🔚 The feud ${feudName(f)} is over (heat ${Math.round(f.heat)}%, ${length} segments).`);
    S.feuds = S.feuds.filter(x => x !== f);
  }
  function feudName(f) { return f.a.map(id => wById(id).short || wById(id).name).join('/') + ' vs ' + f.b.map(id => wById(id).short || wById(id).name).join('/'); }
  function startFeud(pid, a, b, log) {
    if (feudBetween(pid, a, b)) return;
    if (feudsOf(pid).length >= 8) { log && log.push('No free feud slots (max 8) - feud not started.'); return; }
    if (S.feuds.some(f => f.promo === pid && [...f.a, ...f.b].some(x => a.includes(x) || b.includes(x)))) { log && log.push('One of those workers is already in a feud.'); return; }
    S.feuds.push({ id: S.nextId++, promo: pid, a: [...a], b: [...b], heat: 25, started: weekIndex(), used: weekIndex(), segs: 0, tallyA: 0, tallyB: 0 });
    log && log.push(`🔥 A new feud begins: ${feudName(S.feuds[S.feuds.length - 1])}.`);
  }
  function turn(w, pid, rating, log) {
    w.disp = w.disp === 'F' ? 'H' : 'F';
    addOver(w, pid, rating >= 60 ? 3 : -3);
    log.push(`↩️ ${w.name} has turned ${w.disp === 'F' ? 'FACE' : 'HEEL'}!`);
  }

  function applyPromo(seg, res, pid, log) {
    const w = wById(seg.a);
    addOver(w, pid, (res.r - 55) / 30);
    w.cha = clamp(w.cha + (chance(0.05) ? 1 : 0), 0, 100);
    if (seg.b) {
      addOver(wById(seg.b), pid, (res.r - 50) / 40);
      const f = feudBetween(pid, [seg.a], [seg.b]);
      if (f) { f.heat = clamp(f.heat + (res.r - 45) / 6, 0, 100); f.used = weekIndex(); f.segs++; }
      else if (seg.startFeud) startFeud(pid, [seg.a], [seg.b], log);
    }
    if (seg.style === 'turn') turn(w, pid, res.r, log);
  }
  function applyAngle(seg, res, pid, log) {
    const all = seg.a.concat(seg.b || []);
    all.forEach(id => addOver(wById(id), pid, (res.r - 55) / 40));
    if (seg.b && seg.b.length) {
      const f = feudBetween(pid, seg.a, seg.b);
      if (f) { f.heat = clamp(f.heat + (res.r - 45) / 5, 0, 100); f.used = weekIndex(); f.segs++; }
      else if (seg.startFeud) startFeud(pid, seg.a, seg.b, log);
      if (seg.type === 'attack' || seg.type === 'beatdown') seg.b.forEach(id => { const w = wById(id); w.cond = clamp(w.cond - 3, 5, 100); });
    }
    if (seg.type === 'turn') turn(wById(seg.a[0]), pid, res.r, log);
  }

  // ---------- segment descriptions & play-by-play ----------
  function names(ids) { return ids.map(id => wById(id).name).join(' & '); }
  function sideName(ids) {
    if (ids.length === 2) { const t = teamOf(ids[0], ids[1]); if (t) return t.name; }
    return names(ids);
  }
  function describe(seg) {
    if (!seg) return '';
    if (seg.kind === 'match') {
      const t = MATCH_TYPES[seg.type], st = STIPS[seg.stip];
      let s = seg.sides.map(sideName).join(' vs ');
      const b = seg.title && S.belts.find(b => b.id === seg.title);
      const head = (b ? b.name + ' Title ' : '') + (st && seg.stip !== 'normal' ? st.name + ' ' : '') + (t ? t.name : 'Match');
      const res = seg.finish === 'draw' ? 'Draw' : `Winner: ${sideName(seg.sides[seg.winner])} (${FINISHES[seg.finish].split(' (')[0]})`;
      return { head, body: s, res };
    }
    if (seg.kind === 'promo') {
      return { head: 'Interview - ' + PROMO_TYPES[seg.style].name, body: wById(seg.a).name + (seg.b ? ' → ' + wById(seg.b).name : ''), res: seg.startFeud ? 'Starts feud' : '' };
    }
    return { head: 'Angle - ' + ANGLE_TYPES[seg.type].name, body: names(seg.a) + (seg.b && seg.b.length ? ' / ' + names(seg.b) : ''), res: seg.startFeud ? 'Starts feud' : '' };
  }

  const MOVES = {
    brawl: ['traded heavy rights', 'brawled into the crowd', 'hit a stiff clothesline', 'whipped their opponent into the steel steps', 'went to the eyes', 'hit a big spinebuster'],
    speed: ['hit a springboard crossbody', 'flew over the top rope with a tope', 'nailed a hurricanrana', 'hit a running dropkick', 'went coast to coast', 'landed a moonsault to the floor'],
    tech: ['worked over the arm', 'countered into a cross armbreaker', 'hit a beautiful bridging suplex', 'chained together a series of holds', 'reversed into a small package for two', 'locked in a figure four'],
  };
  function style(w) { return w.brawl >= w.speed && w.brawl >= w.tech ? 'brawl' : w.speed >= w.tech ? 'speed' : 'tech'; }
  function playByPlay(seg) {
    const lines = [];
    if (seg.kind === 'match') {
      const all = seg.sides.flat().map(wById);
      lines.push(`${seg.sides.map(sideName).join(' and ')} made their entrances to a ${all.some(w => w.over > 70) ? 'big' : 'mixed'} reaction.`);
      const n = rint(2, 3);
      for (let i = 0; i < n; i++) { const w = pick(all); lines.push(`${w.short || w.name} ${pick(MOVES[style(w)])}.`); }
      if (seg.finish === 'draw') { lines.push('Neither competitor could put the other away and the match ended without a winner.'); return lines; }
      const winners = seg.sides[seg.winner].map(wById), losers = seg.sides.filter((_, i) => i !== seg.winner).flat().map(wById);
      const W = pick(winners), L = pick(losers);
      const fin = W.fin1 || 'their finisher';
      switch (seg.finish) {
        case 'clean': lines.push(`${W.short || W.name} caught ${L.short || L.name} with the ${fin} and got the clean three count.`); break;
        case 'finisher': lines.push(`${W.short || W.name} hit the ${fin}, then hit it again, and pinned ${L.short || L.name}.`); break;
        case 'cheat': lines.push(`Behind the referee's back, ${W.short || W.name} used a foreign object and stole the win over ${L.short || L.name}.`); break;
        case 'runin': { const r = seg.runin && wById(seg.runin); lines.push(`${r ? r.name : 'Someone'} ran in and blasted ${L.short || L.name}, allowing ${W.short || W.name} to score the pin.`); break; }
        case 'dq': lines.push(`${L.short || L.name} lost their cool and was disqualified.`); break;
        case 'countout': lines.push(`${L.short || L.name} couldn't beat the referee's ten count.`); break;
      }
    } else if (seg.kind === 'promo') {
      const w = wById(seg.a), sp = speakerFor(w);
      const t = seg.b && wById(seg.b);
      if (sp !== w) lines.push(`${sp.name} did the talking on behalf of ${w.name}.`);
      if (seg.style === 'hype') lines.push(`${w.name} came out to cut a promo about being the best in ${player() ? 'the company' : 'wrestling'}.`);
      if (seg.style === 'callout') lines.push(`${w.name} called out ${t.name} and promised to make them pay.`);
      if (seg.style === 'challenge') lines.push(`${w.name} challenged ${t.name} for the gold.`);
      if (seg.style === 'turn') lines.push(`${w.name} stunned everyone by announcing a change of attitude.`);
      if (!sp.speaks) lines.push('It was painfully awkward - they really can\'t talk.');
    } else {
      const A = names(seg.a), B = seg.b && seg.b.length ? names(seg.b) : '';
      const T = {
        attack: `${A} jumped ${B} backstage and left them lying.`,
        beatdown: `${A} destroyed ${B} in the middle of the ring.`,
        confront: `${A} and ${B} went nose-to-nose in a heated confrontation.`,
        save: `${A} hit the ring to make the save for ${B}.`,
        turn: `${A} shocked the crowd with a turn!`,
        celebrate: `${A} celebrated in the ring with the fans.`,
      };
      lines.push(T[seg.type]);
    }
    return lines;
  }

  // ---------- running a show ----------
  function validateSegment(seg, pid, show, card, idx) {
    const used = new Set();
    card.forEach((s, i) => { if (i !== idx && s && s.kind === 'match') s.sides.flat().forEach(id => used.add(id)); });
    if (seg.kind === 'match') {
      const ids = seg.sides.flat();
      if (ids.some(x => !x)) return 'Pick every participant.';
      if (new Set(ids).size !== ids.length) return 'Workers cannot fight themselves!';
      if (ids.some(id => used.has(id))) return 'Someone in this match is already wrestling on this show.';
      if (ids.some(id => !available(wById(id)))) return 'Someone in this match is injured or touring Japan.';
      if (show.type === 'tv' && ids.some(id => posFor(wById(id), pid) === 25)) return 'Non-wrestlers only wrestle at big events.';
      const st = STIPS[seg.stip];
      if (st.risk > pById(pid).risk + 10) return `${st.name} is too extreme for your promotion's risk level (${pById(pid).risk}%).`;
      if (!st.dq && (seg.finish === 'dq' || seg.finish === 'countout')) return 'That match type has no disqualifications or count-outs.';
      if (seg.finish !== 'draw' && (seg.winner == null || seg.winner < 0)) return 'Pick a winner.';
      if (seg.finish === 'runin' && !seg.runin) return 'Pick someone to run in.';
      if (seg.finish === 'runin' && ids.includes(seg.runin)) return 'The run-in worker is already in the match.';
      if (seg.title) {
        const b = S.belts.find(b => b.id === seg.title);
        if (b.singles && seg.sides.some(s => s.length !== 1)) return 'Singles titles need a singles / multi-way match.';
        if (!b.singles && seg.sides.some(s => s.length !== 2)) return 'Tag titles need two-man teams.';
        if (b.women && ids.some(id => wById(id).male)) return 'That is a women\'s title.';
        if (b.light && ids.some(id => !wById(id).light)) return 'That title is for lightweights only.';
      }
      // refusals (EWR flavour): low-attitude stars refuse to lose cleanly to people far below them
      if (seg.finish === 'clean' || seg.finish === 'finisher') {
        const winOver = Math.max(...seg.sides[seg.winner].map(id => wById(id).over));
        for (const id of seg.sides.filter((_, i) => i !== seg.winner).flat()) {
          const w = wById(id);
          if (w.attitude < 45 && w.over > winOver + 20) return `${w.name}: "I am not losing this match cleanly." (Try a different finish.)`;
        }
      }
    } else if (seg.kind === 'promo') {
      if (!seg.a) return 'Pick who cuts the promo.';
      if (!available(wById(seg.a))) return 'That worker is not available.';
      if (PROMO_TYPES[seg.style].needsTarget && !seg.b) return 'Pick a target.';
      if (seg.b === seg.a) return 'They can\'t call themselves out.';
    } else {
      if (!seg.a || !seg.a.length || seg.a.some(x => !x)) return 'Pick who is involved.';
      if (ANGLE_TYPES[seg.type].needsB && (!seg.b || !seg.b.length || seg.b.some(x => !x))) return 'Pick the other side.';
      const ids = seg.a.concat(seg.b || []);
      if (new Set(ids).size !== ids.length) return 'Someone is on both sides.';
      if (ids.some(id => !available(wById(id)))) return 'Someone is injured or touring Japan.';
    }
    return null;
  }

  function runShow(pid, show, card) {
    const p = pById(pid);
    const results = [];
    const segs = card.filter(Boolean);
    const lastIdx = card.length - 1 - [...card].reverse().findIndex(Boolean);
    const appear = new Set();
    card.forEach((seg, i) => {
      if (!seg) return;
      const isMain = i === lastIdx;
      const log = [];
      let res;
      if (seg.kind === 'match') { res = rateMatch(seg, pid, isMain, show); applyMatch(seg, res, pid, show, log); }
      else if (seg.kind === 'promo') { res = ratePromo(seg, pid, isMain); applyPromo(seg, res, pid, log); }
      else { res = rateAngle(seg, pid, isMain); applyAngle(seg, res, pid, log); }
      const ids = seg.kind === 'match' ? seg.sides.flat().concat(seg.finish === 'runin' && seg.runin ? [seg.runin] : []) : [].concat(seg.a, seg.b || []).filter(Boolean);
      ids.forEach(id => { appear.add(id); const w = wById(id); w.lastSeen = weekIndex(); w.lastPartners = ids.filter(x => x !== id); });
      results.push({ i, seg, desc: describe(seg), pbp: playByPlay(seg), log: log.concat(res.note ? [res.note] : []), q: res.q, c: res.c, r: res.r, isMain });
    });
    // show rating: main event counts double, empty slots hurt
    let tot = 0, wt = 0;
    results.forEach(x => { const k = x.isMain ? 2 : 1; tot += x.r * k; wt += k; });
    let rating = wt ? tot / wt : 0;
    const filled = segs.length / show.slots;
    if (filled < 1) rating -= (1 - filled) * 15;
    rating = Math.round(clamp(rating, 0, 100));
    appear.forEach(id => { const w = wById(id); w.apps++; w.monthApps++; });

    // finances
    const fin = showFinances(p, show, rating, [...appear].map(wById));
    p.money += fin.net;
    p.monthIncome += fin.income; p.monthCost += fin.cost;
    // public image
    const before = p.image;
    const exp = EXPECT[p.size];
    let dImg = (rating - exp) / (show.type === 'ppv' ? 5 : show.type === 'tv' ? 10 : 20);
    dImg = clamp(dImg, -6, 6);
    p.image = clamp(p.image + dImg, 0, 100.5);
    const sizeMsg = checkSize(p);
    // risk drifts toward the booked level
    const risk = avg(card.filter(s => s && s.kind === 'match').map(s => (STIPS[s.stip] || STIPS.normal).risk));
    if (risk > p.risk) p.risk = clamp(p.risk + 1, 0, 100); else if (chance(0.15)) p.risk = clamp(p.risk - 1, 0, 100);
    p.lastRating = rating; p.ratings.push(rating); if (p.ratings.length > 30) p.ratings.shift();
    if (show.type === 'tv') { const t = p.tv.find(t => t.name === show.name); if (t) t.lastRating = fin.tvRating; }
    const summary = { pid, show: { ...show }, rating, date: dateStr(), results, fin, imageBefore: before, imageAfter: p.image, sizeMsg };
    if (pid === S.pid) { S.results.unshift({ name: show.name, date: dateStr(), rating, net: fin.net, att: fin.attendance }); if (S.results.length > 40) S.results.length = 40; }
    return summary;
  }

  function showFinances(p, show, rating, workers) {
    const sz = p.size;
    const top = workers.map(w => w.over).sort((a, b) => b - a).slice(0, 4);
    const drawPower = avg(top) - OVER_CAP[sz] * 0.7;
    const kind = show.type;
    const capMult = kind === 'ppv' ? 1 : kind === 'tv' ? 0.75 : 0.55;
    const fill = clamp(0.3 + p.image / 220 + drawPower / 120 + rnd(-0.05, 0.05), 0.08, 1);
    const attendance = Math.round(CAPACITY[sz] * capMult * fill);
    const price = TICKET[sz] * (kind === 'ppv' ? 1.25 : 1);
    const gate = attendance * price;
    let ppv = 0, buys = 0;
    if (kind === 'ppv' && PPV_BUYS[sz]) {
      buys = Math.round(PPV_BUYS[sz] * (0.35 + p.image / 120) * clamp(1 + drawPower / 60, 0.4, 1.6) * rnd(0.9, 1.1));
      ppv = buys * 16;
    }
    let tvFee = 0, tvRating = 0;
    if (kind === 'tv') {
      const net = root.EWR_DATA.networks.find(n => n.id === show.network);
      const reach = net ? net.reach : 50;
      const sl = SLOTS[show.slot] ? SLOTS[show.slot][2] : 0.6;
      tvFee = Math.round(reach * 900 * sl);
      tvRating = Math.round(clamp((rating / 100) * (p.image / 100 + 0.4) * sl * (reach / 120) * 2.4, 0.1, 9.9) * 10) / 10;
    }
    const production = PRODUCTION[sz] * (kind === 'ppv' ? 1.8 : kind === 'house' ? 0.35 : 1);
    const fees = workers.reduce((s, w) => s + (w.contract === 'Opn' ? w.wage * OPEN_FEE : 0), 0);
    const income = gate + ppv + tvFee, cost = production + fees;
    return { attendance, gate, ppv, buys, tvFee, tvRating, production, fees, income, cost, net: income - cost };
  }

  function checkSize(p) {
    if (p.image >= 100 && p.size > 1) { p.size--; p.image = 10; const m = `${p.name} has grown to ${SIZES[p.size]} size!`; if (p.id === S.pid) inbox('Promotion grows!', m + ' Bigger crowds and money, but fans expect better shows.', 'good'); else news(m); return m; }
    if (p.image >= 100) p.image = 100;
    if (p.image <= 0 && p.size < 6) { p.size++; p.image = 90; const m = `${p.name} has dropped to ${SIZES[p.size]} size.`; if (p.id === S.pid) inbox('Promotion shrinks', m, 'bad'); else news(m); return m; }
    if (p.image < 0) p.image = 0;
    return '';
  }

  // ---------- auto booker (used by AI promotions and the "Auto-book" button) ----------
  function autoBook(pid, show) {
    const p = pById(pid);
    const all = roster(pid).filter(w => available(w) && posFor(w, pid) <= 6 && w.cond > 30);
    const used = new Set();
    const take = w => { used.add(w.id); return w.id; };
    const free = () => all.filter(w => !used.has(w.id));
    const card = [];
    const slots = show.slots;
    const isPPV = show.type === 'ppv';
    const winnerOf = (sides, title) => {
      // champion tends to retain on TV; otherwise the more over / higher-pushed worker tends to win
      if (title) {
        const b = S.belts.find(b => b.id === title);
        const hi = sides.findIndex(s => s.includes(b.h1));
        if (hi >= 0 && chance(isPPV ? 0.65 : 0.85)) return hi;
      }
      const sc = sides.map(s => avg(s.map(id => wById(id).over + (7 - posFor(wById(id), pid)) * 3)) + rnd(0, 18));
      return sc.indexOf(Math.max(...sc));
    };
    const finish = () => pick(['clean', 'clean', 'clean', 'finisher', 'cheat', 'runin', 'dq']);
    const mk = (type, sides, title, extra) => {
      const seg = { kind: 'match', type, stip: 'normal', sides, finish: finish(), title: title || 0, ...extra };
      seg.winner = winnerOf(sides, seg.title);
      if (seg.finish === 'runin') {
        const r = free().filter(w => w.disp === wById(sides[seg.winner][0]).disp)[0];
        if (r) seg.runin = r.id; else seg.finish = 'clean';
      }
      if (seg.finish === 'cheat' && wById(sides[seg.winner][0]).disp === 'F') seg.finish = 'clean';
      return seg;
    };
    // 1. feud segments
    for (const f of feudsOf(pid)) {
      if (card.length >= slots - 2) break;
      const A = f.a.map(wById), B = f.b.map(wById);
      if (![...A, ...B].every(w => available(w) && !used.has(w.id) && posFor(w, pid) <= 6)) continue;
      if (isPPV || chance(0.5)) {
        const end = isPPV && f.segs >= 5 && chance(0.6);
        const type = A.length === 1 && B.length === 1 ? 'singles' : A.length === 2 && B.length === 2 ? 'tag' : null;
        if (!type) continue;
        const stip = isPPV && f.heat > 60 ? pick(Object.keys(STIPS).filter(k => STIPS[k].risk <= p.risk)) : 'normal';
        const seg = mk(type, [f.a.slice(), f.b.slice()], 0, { endFeud: end, stip });
        if (!STIPS[stip].dq && (seg.finish === 'dq' || seg.finish === 'countout')) seg.finish = 'clean';
        f.a.concat(f.b).forEach(id => used.add(id));
        card.push(seg);
      } else {
        const heel = A[0].disp === 'H' ? f.a : f.b, face = heel === f.a ? f.b : f.a;
        card.push({ kind: 'angle', type: pick(['attack', 'beatdown', 'confront']), a: heel.slice(), b: face.slice() });
      }
    }
    // 2. title defences
    for (const b of beltsOf(pid)) {
      if (card.length >= slots - 1) break;
      if (!isPPV && chance(0.6)) continue;
      const elig = w => (!b.women || !w.male) && (!b.light || w.light) && (b.women || w.male || false);
      if (b.singles) {
        let champ = b.h1 && wById(b.h1);
        if (champ && (used.has(champ.id) || !available(champ))) continue;
        const pool = free().filter(w => elig(w) && w.id !== b.h1).sort((x, y) => y.over - x.over);
        if (!pool.length) continue;
        const chal = pool[Math.min(pool.length - 1, rint(0, 3))];
        if (!champ) { const second = pool.find(w => w !== chal); if (!second) continue; champ = second; }
        card.push(mk('singles', [[take(champ)], [take(chal)]], b.id));
      } else {
        const champs = [b.h1, b.h2].filter(Boolean).map(wById);
        if (champs.length === 2 && champs.some(w => used.has(w.id) || !available(w))) continue;
        const teams = S.teams.filter(t => t.active !== false && [t.a, t.b].every(id => { const w = wById(id); return w && worksFor(w, pid) && available(w) && !used.has(id) && elig(w) && !champs.includes(w); }));
        if (!teams.length) continue;
        const ch = pick(teams);
        let A = champs.length === 2 ? champs.map(w => w.id) : null;
        if (!A) { const t2 = teams.find(t => t !== ch && t.a !== ch.a && t.b !== ch.b && t.a !== ch.b && t.b !== ch.a); if (!t2) continue; A = [t2.a, t2.b]; }
        A.forEach(id => used.add(id)); used.add(ch.a); used.add(ch.b);
        card.push(mk('tag', [A, [ch.a, ch.b]], b.id));
      }
    }
    // 3. one interview from the best talker
    const talkers = free().filter(w => w.speaks).sort((x, y) => (y.cha + y.over) - (x.cha + x.over));
    if (talkers.length && card.length < slots - 1) card.push({ kind: 'promo', style: 'hype', a: talkers[0].id });
    // 4. tag match
    if (card.length < slots - 1 && chance(0.6)) {
      const teams = S.teams.filter(t => [t.a, t.b].every(id => { const w = wById(id); return w && worksFor(w, pid) && available(w) && !used.has(id) && posFor(w, pid) <= 6; }));
      shuffle(teams);
      const t1 = teams[0], t2 = teams.find(t => t !== t1 && ![t.a, t.b].some(x => x === t1.a || x === t1.b));
      if (t1 && t2) { [t1.a, t1.b, t2.a, t2.b].forEach(id => used.add(id)); card.push(mk('tag', [[t1.a, t1.b], [t2.a, t2.b]])); }
    }
    // 5. fill with singles matches, pairing workers of similar standing
    while (card.length < slots) {
      const pool = free().sort((x, y) => y.over - x.over);
      if (pool.length < 2) break;
      const a = pool[Math.min(pool.length - 2, rint(0, Math.min(6, pool.length - 2)))];
      const others = pool.filter(w => w !== a && w.male === a.male);
      if (!others.length) { used.add(a.id); continue; }
      others.sort((x, y) => Math.abs(x.over - a.over) - Math.abs(y.over - a.over));
      const b = others[rint(0, Math.min(2, others.length - 1))];
      card.push(mk('singles', [[take(a)], [take(b)]]));
    }
    // order: put the hottest segment last (main event), interview early
    const heat = s => s.kind === 'match' ? avg(s.sides.flat().map(id => wById(id).over)) + (s.title ? 15 : 0) + (feudBetween(pid, s.sides[0], s.sides[1]) ? 10 : 0) : 20;
    card.sort((x, y) => heat(x) - heat(y));
    // check refusals and swap to non-clean finish
    card.forEach((s, i) => { if (s.kind === 'match' && validateSegment(s, pid, show, card, i)) { if (s.finish === 'clean' || s.finish === 'finisher') s.finish = s.title ? 'clean' : 'cheat'; if (validateSegment(s, pid, show, card, i)) card[i] = null; } });
    return card.slice(0, slots);
  }

  // ---------- contracts & hiring ----------
  function askingWage(w, p, type) {
    // monthly $1000s for written, per-appearance units for open
    const base = Math.max(1, w.over * w.over / 45 + (w.brawl + w.speed + w.tech) / 30);
    const sizeMult = [0, 1.4, 1.1, 0.8, 0.6, 0.45, 0.3][p.size];
    let ask = base * sizeMult * (1.15 - w.morale / 400);
    if (type === 'Opn') ask *= 0.9;
    return Math.max(1, Math.round(ask));
  }
  function willSign(w, p, type, wage, months) {
    if (w.retired) return [false, 'is retired.'];
    if (worksFor(w, p.id)) return [false, 'already works for you.'];
    if (w.contract === 'Wri' && w.months > 3) return [false, `is under a written contract with ${pById(w.emps[0][0]).name} for ${w.months} more months.`];
    if (type === 'Wri' && w.japan) return [false, 'has Japanese commitments and won\'t sign a written deal.'];
    if (type === 'Opn' && w.emps.length >= 3) return [false, 'already works for three promotions.'];
    if (type === 'Opn' && w.contract === 'Wri') return [false, 'can only accept a written contract offer right now.'];
    const tooBig = w.over - OVER_CAP[p.size];
    if (tooBig > 25) return [false, `won't work for a ${SIZES[p.size]} promotion - they're too big a star.`];
    const ask = askingWage(w, p, type) * (tooBig > 0 ? 1 + tooBig / 25 : 1);
    if (wage < ask * 0.85) return [false, `wants more money (around ${type === 'Wri' ? money(ask * 1000) + '/month' : money(ask * OPEN_FEE) + '/show'}).`];
    if (type === 'Wri' && months > 24 && w.age > 36 && wage < ask * 1.1) return [false, 'doesn\'t want such a long deal at that price.'];
    return [true, 'accepts your offer!'];
  }
  function sign(w, p, type, wage, months) {
    const [ok, msg] = willSign(w, p, type, wage, months);
    if (!ok) return [false, `${w.name} ${msg}`];
    const pos = defaultPos(w, p);
    if (type === 'Wri') {
      if (w.contract === 'Wri' && w.emps.length) {
        // advance bid: joins when the current deal runs out
        w.advance = { pid: p.id, wage, months, pos };
        inbox(`${w.name} agrees to join`, `${w.name} will join ${p.name} when the current contract with ${pById(w.emps[0][0]).name} expires in ${w.months} month(s).`, 'good');
        return [true, `${w.name} will join you when their current contract ends (${w.months} months).`];
      }
      w.emps.forEach(e => leavePromo(w, e[0]));
      w.emps = [[p.id, pos]]; w.contract = 'Wri'; w.months = months; w.wage = wage;
    } else {
      w.emps.push([p.id, pos]); w.contract = 'Opn'; w.wage = wage;
    }
    w.pos = w.emps[0][1];
    addMorale(w, 8);
    if (p.id === S.pid) inbox(`Signed: ${w.name}`, `${w.name} has signed a${type === 'Wri' ? ` ${months}-month written contract at ${money(wage * WRITTEN_FEE)}/month` : `n open contract at ${money(wage * OPEN_FEE)} per appearance`}.`, 'good');
    else if (w.over >= 50) news(`${p.init} signed ${w.name}.`);
    return [true, `${w.name} accepts your offer!`];
  }
  function defaultPos(w, p) {
    const rel = w.over - OVER_CAP[p.size] * 0.55;
    if (w.pos === 25 || w.pos === 50) return w.pos;
    return rel > 30 ? 1 : rel > 18 ? 2 : rel > 6 ? 3 : rel > -6 ? 4 : rel > -16 ? 5 : 6;
  }
  function leavePromo(w, pid) {
    w.emps = w.emps.filter(e => e[0] !== pid);
    for (const b of S.belts) if (b.promo === pid && (b.h1 === w.id || b.h2 === w.id)) {
      b.h1 = 0; b.h2 = 0;
      if (pid === S.pid) inbox(`${b.name} title vacated`, `${w.name} has left, so the ${b.name} title is vacant. Book a title match to crown a new champion.`, 'bad');
    }
    for (const f of S.feuds.filter(f => f.promo === pid && (f.a.includes(w.id) || f.b.includes(w.id)))) S.feuds = S.feuds.filter(x => x !== f);
    if (!w.emps.length) { w.contract = 'Non'; w.months = 0; }
    else w.pos = w.emps[0][1];
  }
  function release(w, pid) {
    if (w.unsackable) return [false, `${w.name} is unsackable.`];
    const p = pById(pid);
    let cost = 0;
    if (w.contract === 'Wri') cost = Math.round(w.months * w.wage * WRITTEN_FEE * 0.5);
    p.money -= cost;
    leavePromo(w, pid);
    roster(pid).forEach(o => { if (Math.abs(o.over - w.over) < 25 && chance(0.1)) addMorale(o, -2); });
    return [true, `${w.name} has been released${cost ? ` (buy-out: ${money(cost)})` : ''}.`];
  }
  function freeAgents(p) {
    return Object.values(S.workers).filter(w => !w.retired && !worksFor(w, p.id) && (w.contract !== 'Wri' || w.months <= 3));
  }

  // ---------- AI promotions ----------
  function aiWeek(p) {
    for (const show of showsThisWeek(p)) {
      const card = autoBook(p.id, show);
      const res = runShow(p.id, show, card);
      if (show.type === 'ppv' && p.size <= 3) news(`${p.init} ${show.name} drew ${res.fin.attendance.toLocaleString()} fans and was rated ${res.rating}%.`);
    }
    // AI starts feuds sometimes
    if (feudsOf(p.id).length < 4 && chance(0.25)) {
      const r = roster(p.id).filter(w => available(w) && posFor(w, p.id) <= 3 && !S.feuds.some(f => f.a.includes(w.id) || f.b.includes(w.id)));
      const face = r.filter(w => w.disp === 'F').sort((a, b) => b.over - a.over)[rint(0, 2)];
      const heel = r.filter(w => w.disp !== 'F' && w.male === (face && face.male)).sort((a, b) => b.over - a.over)[rint(0, 2)];
      if (face && heel) startFeud(p.id, [heel.id], [face.id]);
    }
  }
  function aiMonth(p) {
    const r = roster(p.id);
    const target = ROSTER_TARGET[p.size];
    // hire when short-handed and solvent
    let tries = 0;
    while (r.length < target && tries++ < 6 && p.money > 0) {
      const pool = freeAgents(p).filter(w => w.contract !== 'Wri' && w.pos <= 6 && w.over <= OVER_CAP[p.size] + 10 && w.emps.length < 3);
      if (!pool.length) break;
      pool.sort((a, b) => (b.over + rnd(0, 20)) - (a.over + rnd(0, 20)));
      const w = pool[0];
      const type = p.size <= 2 && !w.japan ? 'Wri' : 'Opn';
      const [ok] = sign(w, p, type, Math.round(askingWage(w, p, type) * 1.1), rint(12, 36));
      if (ok) r.push(w);
    }
    // cut dead weight when broke
    if (p.money < 0) {
      const cut = r.filter(w => !w.unsackable && w.contract === 'Wri').sort((a, b) => (a.over / Math.max(1, a.wage)) - (b.over / Math.max(1, b.wage)))[0];
      if (cut) release(cut, p.id);
    }
    // occasionally poach a star from a smaller promotion
    if (p.size <= 2 && p.money > 3000000 && chance(0.15)) {
      const star = Object.values(S.workers).filter(w => !w.retired && w.emps.length && w.emps.every(e => pById(e[0]).size > p.size) && w.over > 60 && w.over < OVER_CAP[p.size] && w.contract !== 'Wri' && !w.japan).sort((a, b) => b.over - a.over)[0];
      if (star) {
        const was = star.emps.map(e => pById(e[0]).init).join('/');
        star.emps.slice().forEach(e => leavePromo(star, e[0]));
        sign(star, p, 'Wri', Math.round(askingWage(star, p, 'Wri') * 1.2), 24);
        if (was.includes(player().init)) inbox(`${star.name} has been poached!`, `${p.name} signed ${star.name} away from you to an exclusive written deal.`, 'bad');
      }
    }
  }

  // ---------- time ----------
  function canAdvance() { return playerShows().every(s => s.done) || S.gameOver; }

  function nextWeek() {
    const p = player();
    // AI promotions run their shows
    for (const q of S.promos) if (q.alive && q.id !== S.pid) aiWeek(q);
    // weekly worker upkeep
    for (const w of Object.values(S.workers)) {
      if (w.retired) continue;
      if (w.inj > 0) { w.inj--; w.cond = clamp(w.cond + 3, 0, 100); if (w.inj === 0 && worksFor(w, S.pid)) inbox(`${w.name} is fit again`, `${w.name} has recovered from injury.`, 'good'); }
      w.cond = clamp(w.cond + (w.lastSeen === weekIndex() ? 4 : 9), 0, 100);
    }
    for (const f of S.feuds) if (f.used < weekIndex()) f.heat = clamp(f.heat - 2, 0, 100);
    for (const f of S.feuds.slice()) if (f.heat <= 0) { if (f.promo === S.pid) inbox('Feud fizzled out', `The feud ${feudName(f)} died from lack of attention.`, 'bad'); S.feuds = S.feuds.filter(x => x !== f); }
    S.booked = {};
    // advance date
    if (S.date.w < 4) S.date.w++;
    else { endOfMonth(); S.date.w = 1; S.date.m++; if (S.date.m > 12) { S.date.m = 1; S.date.y++; endOfYear(); } }
    S.history.push({ d: weekIndex(), money: Math.round(p.money), image: p.image, size: p.size });
    if (S.history.length > 200) S.history.shift();
  }

  function endOfMonth() {
    for (const p of S.promos) {
      if (!p.alive) continue;
      const r = roster(p.id);
      const wages = r.reduce((s, w) => s + (w.contract === 'Wri' ? w.wage * WRITTEN_FEE : 0), 0);
      const merch = Math.round(r.reduce((s, w) => s + w.over * w.over, 0) * [0, 9, 4, 1.5, 0.5, 0.2, 0.08][p.size] * (p.risk > 70 ? 0.8 : 1.1));
      const spons = Math.round(SPONSOR[p.size] * (0.5 + p.image / 100) * (p.risk > 70 ? 0.6 : 1));
      p.money += merch + spons - wages;
      const income = p.monthIncome + merch + spons, cost = p.monthCost + wages;
      p.ledger.unshift({ month: `${MONTHS[S.date.m]} ${S.date.y}`, income, cost, wages, merch, spons, net: income - cost });
      if (p.ledger.length > 24) p.ledger.length = 24;
      if (p.id === S.pid) inbox(`Monthly report - ${MONTHS[S.date.m]}`, `Show income ${money(p.monthIncome)}, merchandise ${money(merch)}, sponsors ${money(spons)}. Wages ${money(wages)}, show costs ${money(p.monthCost)}. Net: ${money(income - cost)}. Bank: ${money(p.money)}.`, income - cost >= 0 ? 'good' : 'bad');
      p.monthIncome = 0; p.monthCost = 0;
      p.image = clamp(p.image - (p.image - 50) * 0.02, 0, 100);
      // TV warnings for player
      for (const t of p.tv) {
        const net = root.EWR_DATA.networks.find(n => n.id === t.network);
        if (net && p.risk > net.risk + 15) { t.warnings++; if (p.id === S.pid) inbox(`${net.name} is unhappy`, `${net.name} thinks your product is too extreme (risk ${p.risk}% vs their limit ~${net.risk}%). Warning ${t.warnings}/3.`, 'bad'); }
        else if (t.warnings > 0 && chance(0.3)) t.warnings--;
        if (t.warnings >= 3) { p.tv = p.tv.filter(x => x !== t); const m = `${net.name} has cancelled ${t.name}.`; if (p.id === S.pid) inbox('TV show cancelled!', m, 'bad'); else news(m); }
      }
      if (p.id !== S.pid) aiMonth(p);
      // bankruptcy
      if (p.id !== S.pid && p.money < -[0, 8e6, 3e6, 8e5, 2e5, 5e4, 1e4][p.size]) closePromo(p);
    }
    // contracts & morale
    for (const w of Object.values(S.workers)) {
      if (w.retired) continue;
      if (w.contract === 'Wri' && w.emps.length) {
        w.months--;
        const pid = w.emps[0][0];
        if (pid === S.pid && w.months === 2) inbox(`Contract expiring: ${w.name}`, `${w.name}'s contract ends in 2 months. Re-sign them from their profile or they may leave.`, 'warn');
        if (w.months <= 0) contractExpired(w, pid);
      }
      for (const [pid, pos] of w.emps) {
        const shows = pById(pid) ? showsPerMonth(pById(pid)) : 4;
        const expect = pos === 1 ? shows * 0.5 : pos <= 3 ? shows * 0.3 : 1;
        if (pos <= 6) addMorale(w, w.monthApps >= expect ? 2 : w.monthApps === 0 ? -6 : -2);
      }
      if (w.wage * (w.contract === 'Wri' ? 1 : 3) < askingWage(w, w.emps.length ? pById(w.emps[0][0]) : player(), w.contract) * 0.7) addMorale(w, -1);
      if (w.monthApps === 0 && w.emps.length) w.over = clamp(w.over - 0.3, 0, 100);
      if (!w.emps.length && w.over > 40) w.over = clamp(w.over - 0.2, 0, 100);
      w.monthApps = 0;
      if (w.morale < 25 && worksFor(w, S.pid) && chance(0.3)) inbox(`${w.name} is unhappy`, `${w.name} has been complaining backstage (morale ${w.morale}%). Use them more, or give them a push.`, 'warn');
      if (w.bmonth === S.date.m) w.age++;
      // ageing
      if (w.age > 35 && chance(0.15)) { const k = pick(['brawl', 'speed', 'tech']); w[k] = Math.max(0, w[k] - 1); }
      if (w.age < 28 && chance(0.12)) { const k = pick(['brawl', 'speed', 'tech', 'cha']); w[k] = Math.min(100, w[k] + 1); }
      // AI-held advance deals
      if (w.advance && (!w.emps.length || w.contract !== 'Wri')) {
        const a = w.advance; delete w.advance;
        const p = pById(a.pid);
        if (p && p.alive) { w.emps = [[a.pid, a.pos]]; w.contract = 'Wri'; w.months = a.months; w.wage = a.wage; w.pos = a.pos; if (a.pid === S.pid) inbox(`${w.name} has arrived`, `${w.name} has joined ${p.name}.`, 'good'); }
      }
    }
    // player bankruptcy
    const p = player();
    if (p.money < 0) {
      S.monthsInRed++;
      if (S.monthsInRed >= 3) { S.gameOver = true; inbox('You have been fired!', `${p.name} has been in debt for three months. The board has let you go. Start a new game to try again.`, 'bad'); }
      else inbox('The board is worried', `You are in debt (${money(p.money)}). If you are still in the red in ${3 - S.monthsInRed} month(s) you will be fired.`, 'bad');
    } else S.monthsInRed = 0;
    // promotions with no champion: AI crowns one quietly
    for (const b of S.belts) if (b.promo !== S.pid && !b.h1 && pById(b.promo).alive && chance(0.5)) {
      const pool = roster(b.promo).filter(w => posFor(w, b.promo) <= 3 && (!b.women || !w.male) && (!b.light || w.light) && (b.women || w.male));
      if (pool.length >= (b.singles ? 1 : 2)) { pool.sort((a, c) => c.over - a.over); b.h1 = pool[0].id; b.h2 = b.singles ? 0 : pool[1].id; b.since = weekIndex(); }
    }
    // new indie promotions occasionally spawn
    if (S.promos.filter(p => p.alive).length < 14 && chance(0.2)) spawnPromo();
  }
  function showsPerMonth(p) { return p.tv.length * 4 + 1 + (p.id === S.pid && !p.tv.length && S.settings.houseShows ? 3 : 0); }

  function contractExpired(w, pid) {
    const p = pById(pid);
    if (w.advance && w.advance.pid !== pid) { leavePromo(w, pid); return; }
    if (pid === S.pid) {
      leavePromo(w, pid);
      inbox(`${w.name} has left`, `${w.name}'s contract expired and they have left ${p.name}.`, 'bad');
      return;
    }
    // AI re-signs workers it wants
    if (w.over > 25 && w.morale > 35 && p.money > 0 && chance(w.over > 60 ? 0.92 : 0.75)) { w.months = rint(12, 36); w.wage = Math.max(w.wage, askingWage(w, p, 'Wri')); }
    else { leavePromo(w, pid); if (w.over > 50) news(`${w.name} is a free agent after leaving ${p.init}.`); }
  }
  function renew(w, pid, wage, months) {
    const p = pById(pid);
    const ask = askingWage(w, p, 'Wri') * (w.morale < 40 ? 1.3 : 1);
    if (w.morale < 15) return [false, `${w.name} refuses to talk - morale is too low.`];
    if (wage < ask * 0.85) return [false, `${w.name} wants around ${money(ask * 1000)}/month.`];
    w.months = months; w.wage = wage; addMorale(w, 6);
    return [true, `${w.name} re-signed for ${months} months.`];
  }

  function closePromo(p) {
    p.alive = false;
    roster(p.id).forEach(w => leavePromo(w, p.id));
    S.belts = S.belts.filter(b => b.promo !== p.id);
    S.feuds = S.feuds.filter(f => f.promo !== p.id);
    news(`💀 ${p.name} has gone out of business!`);
    inbox(`${p.init} closes`, `${p.name} has gone bankrupt. Their talent is now available.`, 'info');
  }
  const FANTASY = ['Total Championship Wrestling:TCW', 'Rocky Mountain Wrestling:RMW', 'Championship Contest Wrestling:CCW', 'World Level Wrestling:WLWX', 'Canadian Golden Combat:CGC', 'Coastal Zone Combat Wrestling:CZCW', 'New York City Wrestling:NYCW', 'Overdose Wrestling:ODW', 'City Limits Fighting:CLF', 'Great White North Combat:GWNC', 'PileDriver Wrestling:PDW', 'Charisma Wrestling League:CWL', 'Supreme Wrestling Federation:SWF', 'Ultimate Combat Ring:UCR', 'Rings Of Fire:ROF', 'Golden Canvas Grappling:GCG', 'Unbeatable Wrestling Xtreme:UWX', 'Empire Combat Academy:ECA', '21st Century Wrestling:21CW', 'Wrestling Is Life:WIL', 'Diamond Dust Wrestling:DDW', 'United States Pro Wrestling:USPW', 'Men of Steel Combat:MOSC'];
  function spawnPromo() {
    const used = new Set(S.promos.map(p => p.init));
    const opts = FANTASY.map(s => s.split(':')).filter(([, i]) => !used.has(i));
    if (!opts.length) return;
    const [name, init] = pick(opts);
    const id = Math.max(...S.promos.map(p => p.id)) + 1;
    const size = rint(5, 6);
    S.promos.push({ id, name, init, size, image: rint(20, 50), money: rint(2, 10) * 50000, risk: rint(20, 80), prod: rint(30, 60), region: 1, alive: true, tv: [], events: [], lastRating: 0, ratings: [], monthIncome: 0, monthCost: 0, ledger: [] });
    news(`🆕 A new promotion, ${name} (${init}), has opened its doors.`);
  }
  const FIRST = ['Jack', 'Mike', 'Danny', 'Chris', 'Tony', 'Rick', 'Shane', 'Kyle', 'Marcus', 'Leo', 'Jay', 'Nate', 'Sam', 'Vic', 'Cody', 'Duke', 'Ray', 'Troy', 'Alex', 'Max', 'Eddie', 'Billy', 'Johnny', 'Carlos', 'Kenji'];
  const LAST = ['Steel', 'Blaze', 'Cross', 'Knight', 'Stone', 'Riot', 'Hart', 'Rogers', 'Vegas', 'Fury', 'Graves', 'Payne', 'Storm', 'Kane', 'Sterling', 'Diamond', 'Ryder', 'Bishop', 'Fontaine', 'Hayes', 'Romero', 'Castle', 'Wolfe', 'Hunter', 'Valentine'];
  const FEM = ['Amber', 'Roxy', 'Jade', 'Candy', 'Lexi', 'Raven', 'Tara', 'Mia', 'Nikki', 'Sasha'];
  function rookie() {
    const male = chance(0.85);
    let name; do { name = (male ? pick(FIRST) : pick(FEM)) + ' ' + pick(LAST); } while (Object.values(S.workers).some(w => w.name === name));
    const id = Math.max(...Object.keys(S.workers).map(Number)) + 1;
    const sk = () => rint(15, 70);
    const w = {
      id, name, short: name.split(' ')[1], male, bmonth: rint(1, 12), age: rint(19, 25), light: chance(0.4), emps: [], pos: rint(4, 6), contract: 'Non', japan: '',
      unsackable: false, wage: rint(2, 8), disp: pick(['F', 'H']), split: 'None', manager: 0, brawl: sk(), speed: sk(), tech: sk(), stiff: rint(30, 80), sell: rint(30, 80),
      over: rint(3, 18), cha: rint(20, 75), highspots: chance(0.3), attitude: rint(40, 100), speaks: chance(0.95), fin1: pick(['Piledriver', 'Powerbomb', 'DDT', 'Frog Splash', 'Superkick', 'Moonsault', 'Lariat', 'Sharpshooter']), fin2: '',
      behave: rint(40, 100), nat: 1, look: chance(0.2), menace: chance(0.15), fonz: chance(0.1), booker: false, diva: !male && chance(0.5),
      months: 0, morale: 75, cond: 100, inj: 0, apps: 0, monthApps: 0, wins: 0, losses: 0, streak: 0, lastSeen: -99, retired: false,
    };
    S.workers[id] = w;
    return w;
  }
  function endOfYear() {
    for (let i = 0; i < 45; i++) rookie();
    for (const w of Object.values(S.workers)) {
      if (w.retired) continue;
      const pr = w.age < 40 ? 0 : (w.age - 39) * 0.06;
      if (chance(pr) && !w.unsackable) {
        if (worksFor(w, S.pid)) inbox(`${w.name} retires`, `${w.name} (${w.age}) has announced their retirement.`, 'info');
        else if (w.over > 60) news(`${w.name} has retired from wrestling.`);
        w.emps.slice().forEach(e => leavePromo(w, e[0]));
        w.retired = true;
      }
    }
  }

  // ---------- persistence ----------
  const KEY = 'ewr_mobile_save_v1';
  function save(storage) { storage = storage || root.localStorage; try { storage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { return false; } }
  function load(storage) { storage = storage || root.localStorage; try { const s = storage.getItem(KEY); if (!s) return null; S = JSON.parse(s); return S; } catch (e) { return null; } }
  function hasSave(storage) { storage = storage || root.localStorage; try { return !!storage.getItem(KEY); } catch (e) { return false; } }
  function wipe(storage) { storage = storage || root.localStorage; try { storage.removeItem(KEY); } catch (e) { /* ignore */ } }

  root.EWR = {
    get S() { return S; }, set S(v) { S = v; },
    SIZES, POS, POS_SHORT, NATS, DISP, MONTHS, SLOTS, MATCH_TYPES, STIPS, FINISHES, PROMO_TYPES, ANGLE_TYPES, OPEN_FEE, WRITTEN_FEE, OVER_CAP, EXPECT,
    newGame, wById, pById, player, roster, available, onTour, posFor, setPos, worksFor, canWrestle, beltsOf, teamOf, feudsOf, feudBetween, feudName,
    showsThisWeek, playerShows, minSegments, validateSegment, runShow, autoBook, describe, sideName, names,
    askingWage, willSign, sign, release, renew, freeAgents, startFeud, canAdvance, nextWeek, dateStr, weekIndex, money, inbox,
    save, load, hasSave, wipe, clamp, avg,
  };
})(typeof window !== 'undefined' ? window : globalThis);
