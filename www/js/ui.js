/* EWR Mobile - user interface (touch-first, no framework). */
(function () {
  'use strict';
  const E = window.EWR;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const S = () => E.S;
  const P = () => E.player();
  const ui = {
    screen: 'title', tab: 'home', rtab: 'workers', wtab: 'rank', sort: 'over',
    hireQ: '', hireSex: 'all', bookKey: null, run: null, ed: null, sheets: [], openMsg: null,
  };

  // ---------- small render helpers ----------
  const disp = w => `<span class="disp ${w.disp}">${w.disp}</span>`;
  const bar = (v, cls) => `<div class="bar ${cls || ''}"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></div>`;
  const logo = p => `<div class="logo sz${p.size}">${esc(p.init)}</div>`;
  const pct = v => Math.round(v) + '%';
  const k = n => E.money(n);
  function wChips(w, pid) {
    const c = [];
    if (w.inj > 0) c.push(`<span class="chip red">Inj ${w.inj}w</span>`);
    if (E.onTour(w)) c.push('<span class="chip blue">Japan</span>');
    else if (w.japan) c.push('<span class="chip blue">JP</span>');
    if (pid && E.S.belts.some(b => b.promo === pid && (b.h1 === w.id || b.h2 === w.id))) c.push('<span class="chip gold">Champ</span>');
    if (!w.male) c.push('<span class="chip">W</span>');
    if (w.cond < 50) c.push('<span class="chip red">Tired</span>');
    return c.join('');
  }
  function contractText(w) {
    if (!w.emps.length) return 'Free agent';
    const where = w.emps.map(e => E.pById(e[0]).init).join(', ');
    if (w.contract === 'Wri') return `Written: ${where} · ${w.months}m left · ${k(w.wage * E.WRITTEN_FEE)}/mo`;
    return `Open: ${where} · ${k(w.wage * E.OPEN_FEE)}/show`;
  }
  function rateColor(r) { return r >= 75 ? 'good' : r >= 55 ? '' : r >= 40 ? 'warn' : 'bad'; }

  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.add('hidden'), 2600);
  }
  let saveT = null;
  function persist() { clearTimeout(saveT); saveT = setTimeout(() => { if (S()) E.save(); }, 250); }

  // ---------- sheets (bottom modals) ----------
  function openSheet(title, render, opts) { ui.sheets.push({ title, render, opts: opts || {} }); drawSheets(); }
  function closeSheet() { const s = ui.sheets.pop(); if (s && s.opts.onClose) s.opts.onClose(); drawSheets(); }
  function closeAllSheets() { ui.sheets = []; drawSheets(); }
  function drawSheets() {
    const host = $('#sheets');
    const keep = host.querySelector('.sheet:last-child .sb');
    const scroll = keep ? keep.scrollTop : 0;
    host.innerHTML = ui.sheets.map((s, i) => `
      <div class="sheet" style="z-index:${50 + i}">
        <div class="scrim" data-act="closeSheet"></div>
        <div class="panel"><div class="sh"><h2 class="ell">${esc(s.title)}</h2><button class="x" data-act="closeSheet">✕</button></div>
        <div class="sb">${s.render()}</div></div>
      </div>`).join('');
    const top = host.querySelector('.sheet:last-child .sb');
    if (top && ui.sheets.length && ui.sheets[ui.sheets.length - 1].keepScroll) top.scrollTop = scroll;
  }
  function refreshSheet() { if (ui.sheets.length) { ui.sheets[ui.sheets.length - 1].keepScroll = true; drawSheets(); ui.sheets[ui.sheets.length - 1].keepScroll = false; } }
  function ask(title, text, okLabel, fn, danger) {
    openSheet(title, () => `<p>${text}</p><div class="btns"><button class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn ${danger ? 'dangerous' : 'pri'}" data-act="askOk">${esc(okLabel)}</button></div>`);
    ui.askFn = fn;
  }
  function promptText(title, label, value, fn) {
    ui.promptFn = fn; ui.promptVal = value;
    openSheet(title, () => `<div class="field"><label>${esc(label)}</label><input type="text" id="promptIn" maxlength="25" value="${esc(value)}"></div><button class="btn pri block" data-act="promptOk">OK</button>`);
    setTimeout(() => { const i = $('#promptIn'); if (i) i.focus(); }, 50);
  }

  // ---------- top level ----------
  function render() {
    const top = $('#top'), tabs = $('#tabs'), view = $('#view');
    if (ui.screen === 'title') { top.classList.add('hidden'); tabs.classList.add('hidden'); view.innerHTML = renderTitle(); return; }
    if (ui.screen === 'new') { top.classList.add('hidden'); tabs.classList.add('hidden'); view.innerHTML = renderNew(); view.scrollTop = 0; return; }
    const p = P();
    top.classList.remove('hidden'); tabs.classList.remove('hidden');
    top.innerHTML = `${logo(p)}<div><div class="pi">${esc(p.init)}</div><div class="pd">${E.dateStr()}</div></div>
      <div class="pm"><div class="${p.money < 0 ? 'bad' : ''}">${k(p.money)}</div><div class="pd">${E.SIZES[p.size]} · ${pct(p.image)}</div></div>`;
    tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.tab === ui.tab));
    const unread = S().inbox.filter(m => !m.read).length;
    const badge = $('#badge'); badge.textContent = unread; badge.classList.toggle('hidden', !unread);
    let html = '';
    if (ui.run) html = renderRun();
    else if (ui.tab === 'home') html = renderHome();
    else if (ui.tab === 'roster') html = renderRoster();
    else if (ui.tab === 'book') html = ui.bookKey ? renderBooking() : renderShows();
    else if (ui.tab === 'world') html = renderWorld();
    else if (ui.tab === 'inbox') html = renderInbox();
    const st = view.scrollTop;
    view.innerHTML = html;
    if (ui.keepScroll) view.scrollTop = st; else view.scrollTop = 0;
    ui.keepScroll = false;
  }
  function rerender() { ui.keepScroll = true; render(); }

  // ---------- title & new game ----------
  function renderTitle() {
    const has = E.hasSave();
    return `<div class="title"><div class="tb">
      <div class="tag">MOBILE EDITION · BOOK · BUILD · DOMINATE</div>
      ${has ? '<button class="btn pri block" data-act="continue">Continue Game</button>' : ''}
      <button class="btn ${has ? 'ghost' : 'pri'} block" data-act="newScreen">New Game</button>
      <button class="btn ghost block" data-act="help">How To Play</button>
      <div class="small dim" style="text-align:center;margin-top:8px">Based on Extreme Warfare Revenge 4.2 by Adam Ryland. Original 2004 data.</div>
    </div></div>`;
  }
  function renderNew() {
    const D = window.EWR_DATA;
    const count = id => D.wrestlers.filter(w => w.emps.some(e => e[0] === id)).length;
    const promos = D.promotions.slice().sort((a, b) => a.size - b.size || b.money - a.money);
    return `<h2 style="margin-top:8px">Choose your promotion</h2>
      <p class="dim small">Bigger promotions have more money and stars but the fans expect more. Small promotions are a real challenge: build them up from nothing.</p>
      <div class="field"><label>Your name</label><input type="text" id="pname" maxlength="20" value="${esc(ui.pname || 'The Booker')}"></div>
      ${promos.map(p => {
        const tv = D.tv.filter(t => t.promo === p.id).map(t => t.name);
        return `<div class="card tap" data-act="pickPromo" data-arg="${p.id}"><div class="promo-card">${logo(p)}
        <div class="grow"><div class="nm" style="font-weight:700">${esc(p.name)}</div>
        <div class="small dim">${E.SIZES[p.size]} · ${p.region === 2 ? 'Canada' : 'USA'} · ${count(p.id)} workers · Risk ${p.risk}%</div>
        <div class="small dim">${tv.length ? '📺 ' + esc(tv.join(', ')) : 'No TV - monthly events + house shows'}</div></div>
        <div class="right"><b>${k(p.money)}</b><div class="small dim">Image ${p.image}%</div></div></div></div>`;
      }).join('')}
      <button class="btn ghost block" data-act="toTitle">Back</button>`;
  }

  // ---------- home ----------
  function renderHome() {
    const p = P(), s = S();
    const shows = E.playerShows();
    const r = E.roster(p.id);
    const led = p.ledger[0];
    let html = '';
    if (s.gameOver) html += `<div class="card" style="border-color:var(--bad)"><b class="bad">GAME OVER</b><p>You were fired after three months in debt.</p><button class="btn pri block" data-act="newScreen">Start a new game</button></div>`;
    html += `<div class="card"><div class="promo-card">${logo(p)}<div class="grow"><div style="font-weight:800;font-size:17px">${esc(p.name)}</div>
      <div class="small dim">${E.SIZES[p.size]} promotion · Booker: ${esc(s.name)}</div></div></div>
      <div style="margin-top:12px" class="stat2"><div class="lbl">Public image <b>${pct(p.image)}</b></div>${bar(p.image)}</div>
      <div class="small dim" style="margin-top:4px">Reach 100% to grow to ${p.size > 1 ? E.SIZES[p.size - 1] : 'dominance'}; drop to 0% and you shrink. Shows need ~${E.EXPECT[p.size]}% to keep fans happy.</div>
      <div class="kv" style="margin-top:12px"><span>Bank</span><b class="${p.money < 0 ? 'bad' : ''}">${k(p.money)}</b>
      <span>Roster</span><span>${r.length} workers</span><span>Risk level</span><span>${p.risk}%</span>
      <span>Last show</span><span class="${rateColor(p.lastRating)}">${p.lastRating ? p.lastRating + '%' : '-'}</span>
      ${p.tv.length ? `<span>TV</span><span>${p.tv.map(t => esc(t.name) + (t.lastRating ? ` (${t.lastRating})` : '')).join(', ')}</span>` : ''}</div></div>`;
    html += `<h3>This week · ${E.dateStr()}</h3><div class="list">${shows.length ? shows.map(sh => `
      <div class="li tap" data-act="openShow" data-arg="${esc(sh.key)}"><div class="grow"><div class="nm">${esc(sh.name)}</div>
      <div class="sub">${showLabel(sh)}</div></div>${sh.done ? '<span class="good">✓ Done</span>' : '<span class="btn sm pri">Book</span>'}</div>`).join('')
      : '<div class="li"><span class="dim">No shows this week.</span></div>'}</div>`;
    const can = E.canAdvance();
    html += `<button class="btn pri block" data-act="nextWeek" ${can && !s.gameOver ? '' : 'disabled'}>Next Week ▶</button>`;
    if (!can) html += `<div class="small dim" style="text-align:center;margin-top:6px">Book and run this week's shows first.</div>`;
    if (led) html += `<h3>Last month (${esc(led.month)})</h3><div class="card"><div class="kv">
      <span>Show income</span><span>${k(led.income - led.merch - led.spons)}</span><span>Merchandise</span><span>${k(led.merch)}</span>
      <span>Sponsors</span><span>${k(led.spons)}</span><span>Wages</span><span>${k(-led.wages)}</span><span>Show costs</span><span>${k(-(led.cost - led.wages))}</span>
      <span><b>Net</b></span><b class="${led.net < 0 ? 'bad' : 'good'}">${k(led.net)}</b></div></div>`;
    if (s.results.length) html += `<h3>Recent shows</h3><div class="list">${s.results.slice(0, 6).map(x => `<div class="li"><div class="grow"><div class="nm ell">${esc(x.name)}</div>
      <div class="sub">${esc(x.date)} · ${x.att.toLocaleString()} fans · ${k(x.net)}</div></div><b class="${rateColor(x.rating)}" style="font-size:18px">${x.rating}%</b></div>`).join('')}</div>`;
    html += `<h3>Options</h3><div class="list">
      ${!p.tv.length ? `<label class="li"><div class="grow"><div class="nm">Weekly house shows</div><div class="sub">Small un-televised shows in weeks 1-3. More matches, a little money.</div></div><input type="checkbox" data-in="houseShows" ${s.settings.houseShows ? 'checked' : ''} style="width:24px;height:24px;accent-color:var(--accent)"></label>` : ''}
      <div class="li tap" data-act="help"><div class="grow nm">How to play</div>›</div>
      <div class="li tap" data-act="toTitle"><div class="grow nm">Save &amp; return to title</div>›</div>
      <div class="li tap" data-act="exportSave"><div class="grow"><div class="nm">Back up save</div><div class="sub">Copies your save to the clipboard</div></div>›</div>
      <div class="li tap" data-act="importSave"><div class="grow"><div class="nm">Restore save</div><div class="sub">Paste a backup</div></div>›</div>
      </div>`;
    return html;
  }
  function showLabel(sh) {
    if (sh.type === 'tv') return `Weekly TV · ${E.SLOTS[sh.slot] ? E.SLOTS[sh.slot][0] : ''} · ${sh.slots} segments`;
    if (sh.type === 'ppv') return `${sh.ppv ? 'Pay-per-view' : 'Monthly big event'} · ${sh.slots} segments`;
    return `House show · ${sh.slots} segments`;
  }

  // ---------- roster ----------
  function renderRoster() {
    const tabs = [['workers', 'Workers'], ['titles', 'Titles'], ['teams', 'Teams'], ['feuds', 'Feuds'], ['hire', 'Hire']];
    let html = `<div class="seg">${tabs.map(([k2, n]) => `<button class="${ui.rtab === k2 ? 'on' : ''}" data-act="rtab" data-arg="${k2}">${n}</button>`).join('')}</div>`;
    if (ui.rtab === 'workers') html += renderWorkers();
    if (ui.rtab === 'titles') html += renderTitles();
    if (ui.rtab === 'teams') html += renderTeams();
    if (ui.rtab === 'feuds') html += renderFeuds();
    if (ui.rtab === 'hire') html += renderHire();
    return html;
  }
  function sortWorkers(list, pid) {
    const by = ui.sort;
    return list.sort((a, b) => by === 'name' ? a.name.localeCompare(b.name) : by === 'pos' ? (E.posFor(a, pid) - E.posFor(b, pid)) || (b.over - a.over) : by === 'cond' ? a.cond - b.cond : by === 'morale' ? a.morale - b.morale : b.over - a.over);
  }
  function workerLi(w, pid, act, extra) {
    return `<div class="li tap ${extra || ''}" data-act="${act || 'worker'}" data-arg="${w.id}">${disp(w)}<div class="grow"><div class="nm ell">${esc(w.name)} ${wChips(w, pid)}</div>
      <div class="sub ell">${pid ? E.POS[E.posFor(w, pid)] + ' · ' : ''}${pid ? 'Cond ' + w.cond + '% · Morale ' + w.morale + '%' : esc(contractText(w))}</div></div>
      <div class="stat"><b>${Math.round(w.over)}</b><span>Over</span></div></div>`;
  }
  function renderWorkers() {
    const p = P();
    const r = sortWorkers(E.roster(p.id), p.id);
    const sorts = [['over', 'Over'], ['pos', 'Position'], ['cond', 'Condition'], ['morale', 'Morale'], ['name', 'Name']];
    const wages = r.reduce((s, w) => s + (w.contract === 'Wri' ? w.wage * E.WRITTEN_FEE : 0), 0);
    return `<div class="small dim" style="margin-bottom:8px">${r.length} workers · written wages ${k(wages)}/month</div>
      <div class="seg">${sorts.map(([k2, n]) => `<button class="${ui.sort === k2 ? 'on' : ''}" data-act="sort" data-arg="${k2}">${n}</button>`).join('')}</div>
      <div class="list">${r.map(w => workerLi(w, p.id)).join('') || '<div class="li dim">Nobody works here. Go to Hire!</div>'}</div>`;
  }
  function renderTitles() {
    const p = P();
    const belts = E.beltsOf(p.id);
    return `<div class="list">${belts.map(b => {
      const h = [b.h1, b.h2].filter(Boolean).map(id => E.wById(id).name).join(' & ');
      return `<div class="li tap" data-act="belt" data-arg="${b.id}"><span style="font-size:22px">🏆</span><div class="grow"><div class="nm">${esc(b.name)}</div>
      <div class="sub">${h ? esc(h) : '<span class="warn">VACANT</span>'} · ${b.singles ? 'Singles' : 'Tag'}${b.women ? ' · Women' : ''}${b.light ? ' · Lightweight' : ''}</div></div>
      <div class="stat"><b>${Math.round(b.prestige)}</b><span>Prestige</span></div></div>`;
    }).join('') || '<div class="li dim">No titles.</div>'}</div>
    <button class="btn block" data-act="newBelt">+ Create a new title</button>`;
  }
  function myTeams() { const pid = P().id; return E.S.teams.filter(t => [t.a, t.b].every(id => E.wById(id) && E.worksFor(E.wById(id), pid))); }
  function renderTeams() {
    const t = myTeams();
    return `<div class="list">${t.map(x => `<div class="li tap" data-act="team" data-arg="${E.S.teams.indexOf(x)}"><div class="grow"><div class="nm">${esc(x.name)}</div>
      <div class="sub">${esc(E.wById(x.a).name)} & ${esc(E.wById(x.b).name)}${x.fin ? ' · ' + esc(x.fin) : ''}</div></div><div class="stat"><b>${x.exp}</b><span>Exp</span></div></div>`).join('')
      || '<div class="li dim">No tag teams on your roster.</div>'}</div>
      <button class="btn block" data-act="newTeam">+ Form a new tag team</button>`;
  }
  function renderFeuds() {
    const f = E.feudsOf(P().id);
    return `<p class="small dim">Start feuds with an interview ("Call out a rival") or an angle and tick "Start a feud". Keep them hot with matches, angles and promos, then end them on a big show with an "End feud" match. Max 8.</p>
      <div class="list">${f.map(x => `<div class="li tap" data-act="feud" data-arg="${x.id}"><div class="grow"><div class="nm">${esc(E.feudName(x))}</div>
      <div class="sub">${x.segs} segments · tally ${x.tallyA}-${x.tallyB}</div>${bar(x.heat)}</div><div class="stat"><b>${Math.round(x.heat)}</b><span>Heat</span></div></div>`).join('')
      || '<div class="li dim">No active feuds.</div>'}</div>`;
  }
  function renderHire() {
    const p = P();
    const q = ui.hireQ.toLowerCase();
    let list = E.freeAgents(p).filter(w => (ui.hireSex === 'all' || (ui.hireSex === 'm') === w.male) && (!q || w.name.toLowerCase().includes(q)));
    if (ui.hireSex === 'fa') list = E.freeAgents(p).filter(w => !w.emps.length && (!q || w.name.toLowerCase().includes(q)));
    list.sort((a, b) => b.over - a.over);
    const total = list.length;
    list = list.slice(0, 80);
    return `<input class="search" type="search" placeholder="Search workers…" data-in="hireQ" value="${esc(ui.hireQ)}">
      <div class="seg">${[['all', 'All'], ['fa', 'Unemployed'], ['m', 'Men'], ['f', 'Women']].map(([k2, n]) => `<button class="${ui.hireSex === k2 ? 'on' : ''}" data-act="hireSex" data-arg="${k2}">${n}</button>`).join('')}</div>
      <div class="small dim" style="margin-bottom:8px">${total} available${total > 80 ? ' (top 80 shown - search to find others)' : ''}. Stars won't join a promotion that's too small for them.</div>
      <div class="list" id="hireList">${list.map(w => workerLi(w, null)).join('') || '<div class="li dim">Nobody matches.</div>'}</div>`;
  }

  // worker sheet
  function openWorker(id) {
    const w = E.wById(id);
    ui.offer = { type: w.contract === 'Wri' || w.japan ? (w.japan ? 'Opn' : 'Wri') : (P().size <= 2 ? 'Wri' : 'Opn'), months: 12, wage: 0 };
    ui.offer.wage = E.askingWage(w, P(), ui.offer.type);
    openSheet(w.name, () => workerSheet(w));
  }
  function statRow(label, v) { return `<div class="stat2"><div class="lbl">${label} <b>${Math.round(v)}</b></div>${bar(v, v >= 70 ? 'g' : '')}</div>`; }
  function workerSheet(w) {
    const p = P();
    const mine = E.worksFor(w, p.id);
    const traits = [w.highspots && 'High spots', w.look && 'Star look', w.menace && 'Menacing', w.fonz && 'Natural charisma', w.booker && 'Booker', w.diva && 'Diva', !w.speaks && "Can't speak"].filter(Boolean);
    let html = `<div class="row" style="margin-bottom:10px">${disp(w)}<div class="grow"><b>${E.DISP[w.disp]}</b> · ${mine ? E.POS[E.posFor(w, p.id)] : E.POS[w.pos] || ''}
      <div class="small dim">${w.male ? 'Male' : 'Female'} · Age ${w.age} · ${E.NATS[w.nat] || 'Other'} · ${w.light ? 'Lightweight' : 'Heavyweight'}</div></div>
      <div class="stat right"><b class="big">${Math.round(w.over)}</b><div class="small dim">OVER</div></div></div>
      <div class="small" style="margin-bottom:10px">${esc(contractText(w))} ${wChips(w, p.id)}</div>
      <div class="stats">${statRow('Brawling', w.brawl)}${statRow('Speed', w.speed)}${statRow('Technical', w.tech)}${statRow('Charisma', w.cha)}
      ${statRow('Selling', w.sell)}${statRow('Stiffness', w.stiff)}${statRow('Attitude', w.attitude)}${statRow('Behaviour', w.behave)}
      ${statRow('Condition', w.cond)}${statRow('Morale', w.morale)}</div>
      <div class="small" style="margin-top:10px">${traits.map(t => `<span class="chip">${t}</span>`).join('')}</div>
      <div class="kv small" style="margin-top:10px"><span>Finisher</span><span>${esc(w.fin1 || '-')}</span>${w.fin2 && w.fin2 !== w.fin1 ? `<span>Second</span><span>${esc(w.fin2)}</span>` : ''}
      <span>Record</span><span>${w.wins}-${w.losses}</span>${w.manager && E.wById(w.manager) ? `<span>Manager</span><span>${esc(E.wById(w.manager).name)}</span>` : ''}</div>`;
    if (mine) {
      html += `<h3>Management</h3><div class="field"><label>Roster position</label><select data-in="setPos" data-arg="${w.id}">
        ${[1, 2, 3, 4, 5, 6, 50, 25].map(x => `<option value="${x}" ${E.posFor(w, p.id) === x ? 'selected' : ''}>${E.POS[x]}</option>`).join('')}</select></div>`;
      if (w.contract === 'Wri') {
        const ask = E.askingWage(w, p, 'Wri');
        html += `<div class="card"><b>Renew contract</b><div class="small dim">Agent's estimate: about ${k(ask * 1000)}/month</div>
          <div class="row" style="margin-top:8px"><div class="grow field" style="margin:0"><label>Wage ($k/month)</label><input type="number" min="1" id="renW" value="${Math.max(w.wage, ask)}"></div>
          <div class="field" style="margin:0"><label>Months</label><select id="renM">${[6, 12, 18, 24, 36].map(m => `<option ${m === 12 ? 'selected' : ''}>${m}</option>`).join('')}</select></div></div>
          <button class="btn block" style="margin-top:8px" data-act="renew" data-arg="${w.id}">Offer new deal</button></div>`;
      }
      html += `<div class="btns"><button class="btn" data-act="teamWith" data-arg="${w.id}">Form tag team</button>
        <button class="btn dangerous" data-act="release" data-arg="${w.id}">Release</button></div>`;
    } else {
      const o = ui.offer;
      const can = E.willSign(w, p, o.type, 1e9, o.months);
      const ask = E.askingWage(w, p, o.type);
      html += `<h3>Contract offer</h3>`;
      if (!can[0]) html += `<div class="err">${esc(w.name)} ${esc(can[1])}</div>`;
      else {
        html += `<div class="seg"><button class="${o.type === 'Wri' ? 'on' : ''}" data-act="offerType" data-arg="Wri" ${w.japan ? 'disabled' : ''}>Written (monthly)</button><button class="${o.type === 'Opn' ? 'on' : ''}" data-act="offerType" data-arg="Opn" ${w.contract === 'Wri' ? 'disabled' : ''}>Open (per show)</button></div>
          <div class="small dim" style="margin-bottom:8px">${o.type === 'Wri' ? 'Exclusive. Paid every month whether used or not. Units: $1,000/month.' : `Shared with up to 3 promotions. Paid only when they appear. Units: $${E.OPEN_FEE}/show.`}
          Agent's estimate: ${o.type === 'Wri' ? k(ask * 1000) + '/month' : k(ask * E.OPEN_FEE) + '/show'}.</div>
          <div class="row"><button class="btn sm" data-act="wage" data-arg="-5">−5</button><button class="btn sm" data-act="wage" data-arg="-1">−1</button>
          <div class="grow" style="text-align:center"><b style="font-size:20px">${o.type === 'Wri' ? k(o.wage * 1000) : k(o.wage * E.OPEN_FEE)}</b><div class="small dim">${o.type === 'Wri' ? 'per month' : 'per show'}</div></div>
          <button class="btn sm" data-act="wage" data-arg="1">+1</button><button class="btn sm" data-act="wage" data-arg="5">+5</button></div>
          ${o.type === 'Wri' ? `<div class="field" style="margin-top:10px"><label>Length</label><div class="seg">${[6, 12, 24, 36].map(m => `<button class="${o.months === m ? 'on' : ''}" data-act="months" data-arg="${m}">${m} mo</button>`).join('')}</div></div>` : ''}
          <button class="btn pri block" style="margin-top:6px" data-act="offer" data-arg="${w.id}">Make offer</button>`;
      }
    }
    return html;
  }

  // ---------- booking ----------
  function renderShows() {
    const shows = E.playerShows();
    return `<h2>This week's shows</h2><div class="list">${shows.map(sh => `<div class="li tap" data-act="openShow" data-arg="${esc(sh.key)}"><div class="grow"><div class="nm">${esc(sh.name)}</div>
      <div class="sub">${showLabel(sh)}</div></div>${sh.done ? '<span class="good">✓ Done</span>' : '<span class="btn sm pri">Book</span>'}</div>`).join('') || '<div class="li dim">No shows this week. Press Next Week on the Home tab.</div>'}</div>
      <h3>Booking tips</h3><div class="card small help"><p>📈 <b>Match rating</b> = in-ring quality (skills that suit the match type, condition, morale, chemistry) + crowd heat (how over they are, feuds, titles, face vs heel).</p>
      <p>⭐ Put your best segment last: the main event counts double.</p><p>🔥 Feuds and titles make crowds care. Faces vs heels works better than face vs face.</p>
      <p>😴 Tired workers (low condition) wrestle worse and get hurt more. Rest them.</p><p>🎤 Only good talkers should cut promos. Managers can talk for their clients.</p></div>`;
  }
  function currentShow() { return E.playerShows().find(s => s.key === ui.bookKey); }
  function getCard() {
    const sh = currentShow();
    if (!S().booked[sh.key]) S().booked[sh.key] = { card: new Array(sh.slots).fill(null), done: false };
    const b = S().booked[sh.key];
    while (b.card.length < sh.slots) b.card.push(null);
    return b.card;
  }
  function renderBooking() {
    const sh = currentShow();
    if (!sh) { ui.bookKey = null; return renderShows(); }
    if (sh.done) return `<button class="btn ghost sm" data-act="backShows">‹ Shows</button><div class="empty-note">${esc(sh.name)} has already happened this week.</div>`;
    const card = getCard();
    const n = card.filter(Boolean).length, min = E.minSegments(sh);
    const lastIdx = card.length - 1 - [...card].reverse().findIndex(Boolean);
    return `<div class="row" style="margin-bottom:10px"><button class="btn ghost sm" data-act="backShows">‹ Shows</button><div class="grow"><b>${esc(sh.name)}</b><div class="small dim">${showLabel(sh)}</div></div></div>
      ${card.map((seg, i) => {
        if (!seg) return `<div class="slot empty tap" data-act="editSeg" data-arg="${i}">＋ Book segment ${i + 1}</div>`;
        const d = E.describe(seg);
        return `<div class="slot tap ${i === lastIdx ? 'main' : ''}" data-act="editSeg" data-arg="${i}"><div class="no">${i === lastIdx ? '★' : i + 1}</div>
          <div class="grow"><div class="hd">${esc(d.head)}</div><div class="bd">${esc(d.body)}</div><div class="rs">${esc(d.res)}</div></div>
          <button class="del" data-act="delSeg" data-arg="${i}">✕</button></div>`;
      }).join('')}
      ${n < min ? `<div class="need">Book at least ${min} segments to start the show (${n}/${min}).</div>` : ''}
      <div class="btns"><button class="btn" data-act="autoBook">⚡ Auto-book</button><button class="btn" data-act="clearCard">Clear</button></div>
      <button class="btn pri block" style="margin-top:8px" data-act="startShow" ${n >= min ? '' : 'disabled'}>Start the show! ▶</button>
      <button class="btn ghost block" style="margin-top:8px" data-act="cancelShow">Cancel this show</button>`;
  }

  function defaultSeg(kind) {
    if (kind === 'promo') return { kind, style: 'hype', a: 0, b: 0, startFeud: false };
    if (kind === 'angle') return { kind, type: 'attack', a: [0], b: [0], startFeud: false };
    return { kind: 'match', type: 'singles', stip: 'normal', sides: [[0], [0]], winner: 0, finish: 'clean', title: 0, runin: 0, endFeud: false };
  }
  function editSeg(i) {
    const card = getCard();
    ui.ed = { idx: i, seg: card[i] ? JSON.parse(JSON.stringify(card[i])) : defaultSeg('match'), err: '' };
    openSheet(`Segment ${i + 1}`, segSheet, { onClose: () => { ui.ed = null; } });
  }
  function pickBtn(id, act, arg, label) {
    const w = id && E.wById(id);
    return `<button class="pickbtn ${w ? 'set' : ''}" data-act="${act}" data-arg="${arg}">${w ? `${disp(w)}<span class="grow ell"><b>${esc(w.name)}</b> <span class="small dim">${Math.round(w.over)} over</span></span>` : `<span class="dim">＋ ${label || 'Pick worker'}</span>`}</button>`;
  }
  function segSheet() {
    const ed = ui.ed, s = ed.seg, p = P();
    let html = `<div class="seg">${[['match', 'Match'], ['promo', 'Interview'], ['angle', 'Angle']].map(([k2, n]) => `<button class="${s.kind === k2 ? 'on' : ''}" data-act="segKind" data-arg="${k2}">${n}</button>`).join('')}</div>`;
    if (s.kind === 'match') {
      const st = E.STIPS[s.stip];
      html += `<div class="row"><div class="field grow"><label>Match type</label><select data-in="segType">${Object.entries(E.MATCH_TYPES).map(([k2, t]) => `<option value="${k2}" ${s.type === k2 ? 'selected' : ''}>${t.name}</option>`).join('')}</select></div>
        <div class="field grow"><label>Stipulation</label><select data-in="segStip">${Object.entries(E.STIPS).map(([k2, t]) => `<option value="${k2}" ${s.stip === k2 ? 'selected' : ''} ${t.risk > p.risk + 10 ? 'disabled' : ''}>${t.name}${t.risk > p.risk + 10 ? ' 🔒' : ''}</option>`).join('')}</select></div></div>`;
      s.sides.forEach((side, si) => {
        if (si) html += `<div class="vs">VS</div>`;
        html += side.map((id, wi) => pickBtn(id, 'pickSide', `${si},${wi}`, side.length > 1 ? `Partner ${wi + 1}` : 'Pick wrestler')).join('');
        if (side.length === 2) html += `<button class="btn sm ghost" data-act="pickTeamSide" data-arg="${si}" style="margin-bottom:6px">Use an existing tag team</button>`;
      });
      const belts = E.beltsOf(p.id);
      html += `<div class="field" style="margin-top:10px"><label>Title on the line</label><select data-in="segTitle"><option value="0">No title</option>${belts.map(b => `<option value="${b.id}" ${s.title === b.id ? 'selected' : ''}>${esc(b.name)} (${b.h1 ? esc([b.h1, b.h2].filter(Boolean).map(id => E.wById(id).short || E.wById(id).name).join(' & ')) : 'vacant'})</option>`).join('')}</select></div>`;
      html += `<div class="field"><label>Finish</label><select data-in="segFinish">${Object.entries(E.FINISHES).filter(([k2]) => st.dq || (k2 !== 'dq' && k2 !== 'countout')).map(([k2, n]) => `<option value="${k2}" ${s.finish === k2 ? 'selected' : ''}>${n}</option>`).join('')}</select></div>`;
      if (s.finish !== 'draw') html += `<div class="field"><label>Winner</label><div class="radio">${s.sides.map((side, si) => `<button class="${s.winner === si ? 'on' : ''}" data-act="segWinner" data-arg="${si}">${side.every(Boolean) ? esc(E.sideName(side)) : 'Side ' + (si + 1)}</button>`).join('')}</div></div>`;
      if (s.finish === 'runin') html += `<div class="field"><label>Who runs in?</label>${pickBtn(s.runin, 'pickRunin', 0, 'Pick run-in')}</div>`;
      const ids = s.sides.flat();
      if (ids.every(Boolean) && s.sides.length >= 2 && E.feudBetween(p.id, s.sides[0], s.sides[1])) {
        const f = E.feudBetween(p.id, s.sides[0], s.sides[1]);
        html += `<label class="check"><input type="checkbox" data-in="segEnd" ${s.endFeud ? 'checked' : ''}> End the feud (${Math.round(f.heat)}% heat, ${f.segs} segments) - needs a winner</label>`;
      }
    } else if (s.kind === 'promo') {
      html += `<div class="field"><label>Type</label><select data-in="promoStyle">${Object.entries(E.PROMO_TYPES).map(([k2, t]) => `<option value="${k2}" ${s.style === k2 ? 'selected' : ''}>${t.name}</option>`).join('')}</select></div>
        <div class="field"><label>On the mic</label>${pickBtn(s.a, 'pickPromoA', 0)}</div>`;
      if (E.PROMO_TYPES[s.style].needsTarget) {
        html += `<div class="field"><label>Target</label>${pickBtn(s.b, 'pickPromoB', 0, 'Pick target')}</div>`;
        if (s.a && s.b && !E.feudBetween(p.id, [s.a], [s.b])) html += `<label class="check"><input type="checkbox" data-in="segStartFeud" ${s.startFeud ? 'checked' : ''}> Start a feud between them</label>`;
      }
      if (s.style === 'turn' && s.a) html += `<div class="small dim">${esc(E.wById(s.a).name)} will turn ${E.wById(s.a).disp === 'F' ? 'heel' : 'face'}.</div>`;
    } else {
      const at = E.ANGLE_TYPES[s.type];
      html += `<div class="field"><label>Angle</label><select data-in="angleType">${Object.entries(E.ANGLE_TYPES).map(([k2, t]) => `<option value="${k2}" ${s.type === k2 ? 'selected' : ''}>${t.name}</option>`).join('')}</select></div>
        <div class="field"><label>${at.needsB ? (s.type === 'save' ? 'Making the save' : 'Aggressor(s)') : 'Featuring'}</label>${s.a.map((id, i) => pickBtn(id, 'pickAngle', `a,${i}`)).join('')}
        ${s.a.length < 3 ? '<button class="btn sm ghost" data-act="angleAdd" data-arg="a">+ add</button>' : ''}${s.a.length > 1 ? ' <button class="btn sm ghost" data-act="angleRem" data-arg="a">− remove</button>' : ''}</div>`;
      if (at.needsB) {
        html += `<div class="field"><label>${s.type === 'save' ? 'Being saved' : 'Victim(s) / opponent(s)'}</label>${s.b.map((id, i) => pickBtn(id, 'pickAngle', `b,${i}`)).join('')}
          ${s.b.length < 3 ? '<button class="btn sm ghost" data-act="angleAdd" data-arg="b">+ add</button>' : ''}${s.b.length > 1 ? ' <button class="btn sm ghost" data-act="angleRem" data-arg="b">− remove</button>' : ''}</div>`;
        if (s.a.every(Boolean) && s.b.every(Boolean) && !E.feudBetween(p.id, s.a, s.b)) html += `<label class="check"><input type="checkbox" data-in="segStartFeud" ${s.startFeud ? 'checked' : ''}> Start a feud between the two sides</label>`;
      }
      if (s.type === 'turn' && s.a[0]) html += `<div class="small dim">${esc(E.wById(s.a[0]).name)} will turn ${E.wById(s.a[0]).disp === 'F' ? 'heel' : 'face'}.</div>`;
    }
    if (ed.err) html += `<div class="err">${esc(ed.err)}</div>`;
    html += `<button class="btn pri block" style="margin-top:12px" data-act="saveSeg">Save segment</button>`;
    return html;
  }
  function resizeSides(s) {
    const shape = E.MATCH_TYPES[s.type].sides;
    s.sides = shape.map((n, i) => { const old = s.sides[i] || []; return Array.from({ length: n }, (_, j) => old[j] || 0); });
    if (s.winner >= s.sides.length) s.winner = 0;
  }

  // worker picker
  function pickWorker(title, onPick, opts) {
    opts = opts || {};
    ui.pick = { onPick, q: '', opts };
    openSheet(title, pickSheet);
  }
  function pickSheet() {
    const p = P(), pk = ui.pick;
    const card = ui.bookKey ? getCard() : [];
    const used = new Set();
    card.forEach((s, i) => { if (s && s.kind === 'match' && (!ui.ed || i !== ui.ed.idx)) s.sides.flat().forEach(id => used.add(id)); });
    const q = pk.q.toLowerCase();
    let list = E.roster(p.id).filter(w => !q || w.name.toLowerCase().includes(q));
    if (pk.opts.filter) list = list.filter(pk.opts.filter);
    list.sort((a, b) => (E.available(a) - E.available(b)) * -1 || b.over - a.over);
    return `<input class="search" type="search" placeholder="Search roster…" data-in="pickQ" value="${esc(pk.q)}">
      <div class="list">${list.map(w => {
        const off = !E.available(w);
        const tag = used.has(w.id) ? '<span class="chip">Booked</span>' : '';
        return `<div class="li tap ${off ? 'off' : ''}" data-act="picked" data-arg="${w.id}">${disp(w)}<div class="grow"><div class="nm ell">${esc(w.name)} ${wChips(w, p.id)}${tag}</div>
          <div class="sub">${E.POS_SHORT[E.posFor(w, p.id)]} · B${w.brawl} S${w.speed} T${w.tech} · Cha ${w.cha} · Cond ${w.cond}%</div></div><div class="stat"><b>${Math.round(w.over)}</b><span>Over</span></div></div>`;
      }).join('') || '<div class="li dim">Nobody available.</div>'}</div>`;
  }

  // show playback
  function renderRun() {
    const r = ui.run, sum = r.sum;
    let html = `<h2>${esc(sum.show.name)}</h2>`;
    sum.results.slice(0, r.shown).forEach(x => {
      html += `<div class="res"><div class="hd">${x.isMain ? '★ Main event · ' : ''}${esc(x.desc.head)}</div><div class="bd">${esc(x.desc.body)}</div>
        ${x.pbp.map(l => `<p>${esc(l)}</p>`).join('')}${x.log.map(l => `<p class="lg">${esc(l)}</p>`).join('')}
        ${x.q != null ? `<div class="rbar"><span>In-ring</span>${bar(x.q, 'b')}<b>${x.q}%</b></div><div class="rbar"><span>Crowd</span>${bar(x.c)}<b>${x.c}%</b></div>` : ''}
        <div class="rbar"><span><b style="color:var(--text)">Rating</b></span>${bar(x.r, 'g')}<b class="${rateColor(x.r)}">${x.r}%</b></div></div>`;
    });
    if (r.shown < sum.results.length) {
      html += `<button class="btn pri block" data-act="runNext">Next segment ▶</button><button class="btn ghost block" style="margin-top:8px" data-act="runAll">Skip to results</button>`;
    } else {
      const f = sum.fin, dImg = sum.imageAfter - sum.imageBefore;
      html += `<div class="card" style="border-color:var(--accent)"><div class="row"><div class="grow"><div class="small dim">FINAL SHOW RATING</div><div class="grade ${rateColor(sum.rating)}">${sum.rating}%</div></div>
        <div class="right"><div class="small dim">Public image</div><b class="${dImg >= 0 ? 'good' : 'bad'}">${dImg >= 0 ? '+' : ''}${dImg.toFixed(1)}%</b></div></div>
        <div class="kv" style="margin-top:12px"><span>Attendance</span><span>${f.attendance.toLocaleString()}</span><span>Gate</span><span>${k(f.gate)}</span>
        ${f.ppv ? `<span>PPV buys</span><span>${f.buys.toLocaleString()} (${k(f.ppv)})</span>` : ''}${f.tvFee ? `<span>TV rights</span><span>${k(f.tvFee)}</span><span>TV rating</span><span>${f.tvRating}</span>` : ''}
        <span>Production</span><span>${k(-f.production)}</span><span>Appearance fees</span><span>${k(-f.fees)}</span><span><b>Profit</b></span><b class="${f.net >= 0 ? 'good' : 'bad'}">${k(f.net)}</b></div>
        ${sum.sizeMsg ? `<div class="need" style="margin-top:10px">${esc(sum.sizeMsg)}</div>` : ''}</div>
        <button class="btn pri block" data-act="runDone">Continue</button>`;
    }
    return html;
  }

  // ---------- world & inbox ----------
  function renderWorld() {
    let html = `<div class="seg"><button class="${ui.wtab === 'rank' ? 'on' : ''}" data-act="wtab" data-arg="rank">Promotions</button><button class="${ui.wtab === 'news' ? 'on' : ''}" data-act="wtab" data-arg="news">News</button><button class="${ui.wtab === 'stars' ? 'on' : ''}" data-act="wtab" data-arg="stars">Top stars</button></div>`;
    if (ui.wtab === 'rank') {
      const ps = S().promos.filter(p => p.alive).sort((a, b) => a.size - b.size || b.image - a.image);
      html += `<div class="list">${ps.map((p, i) => `<div class="li tap ${p.id === S().pid ? 'sel' : ''}" data-act="promo" data-arg="${p.id}"><b class="dim" style="width:20px">${i + 1}</b>${logo(p)}<div class="grow"><div class="nm ell">${esc(p.name)}</div>
        <div class="sub">${E.SIZES[p.size]} · ${E.roster(p.id).length} workers · last show ${p.lastRating || '-'}%</div>${bar(p.image)}</div></div>`).join('')}</div>`;
    } else if (ui.wtab === 'news') {
      html += `<div class="list">${S().news.map(n => `<div class="li"><div class="grow"><div>${esc(n.text)}</div><div class="sub">${esc(n.date)}</div></div></div>`).join('') || '<div class="li dim">No news yet.</div>'}</div>`;
    } else {
      const top = Object.values(S().workers).filter(w => !w.retired).sort((a, b) => b.over - a.over).slice(0, 50);
      html += `<div class="list">${top.map(w => workerLi(w, null, 'worker')).join('')}</div>`;
    }
    return html;
  }
  function openPromo(id) {
    const p = E.pById(id);
    openSheet(p.name, () => {
      const r = E.roster(p.id).sort((a, b) => b.over - a.over);
      return `<div class="promo-card">${logo(p)}<div class="grow"><b>${E.SIZES[p.size]}</b> · Image ${pct(p.image)}<div class="small dim">Risk ${p.risk}% · ${p.region === 2 ? 'Canada' : 'USA'}</div></div></div>
        <div class="kv" style="margin-top:12px"><span>Bank</span><span>${k(p.money)}</span><span>TV</span><span>${p.tv.map(t => esc(t.name)).join(', ') || 'None'}</span><span>Last show</span><span>${p.lastRating || '-'}%</span></div>
        <h3>Champions</h3><div class="list">${E.beltsOf(p.id).map(b => `<div class="li"><span>🏆</span><div class="grow"><div class="nm">${esc(b.name)}</div><div class="sub">${esc([b.h1, b.h2].filter(Boolean).map(x => E.wById(x).name).join(' & ') || 'Vacant')}</div></div></div>`).join('') || '<div class="li dim">None</div>'}</div>
        <h3>Top talent</h3><div class="list">${r.slice(0, 15).map(w => workerLi(w, null, 'worker')).join('')}</div>`;
    });
  }
  function renderInbox() {
    const m = S().inbox;
    return `<div class="row" style="margin-bottom:10px"><h2 class="grow" style="margin:0">Inbox</h2><button class="btn sm ghost" data-act="readAll">Mark all read</button></div>
      <div class="list">${m.map(x => `<div class="li tap msg ${x.kind} ${x.read ? '' : 'unread'}" data-act="msg" data-arg="${x.id}"><div class="grow"><div class="nm">${esc(x.title)}</div>
      <div class="sub">${esc(x.date)}</div>${ui.openMsg === x.id ? `<p style="margin:8px 0 0">${esc(x.body)}</p>` : ''}</div></div>`).join('') || '<div class="li dim">No messages.</div>'}</div>`;
  }

  function help() {
    openSheet('How to play', () => `<div class="help">
      <p><b>You are the head booker.</b> Hire wrestlers, book shows, make money, and grow your promotion from ${'Backyard → Small → Regional → Cult → National → Global'}.</p>
      <p><b>Each week</b> book your shows from the <b>Book</b> tab, then press <b>Next Week</b> on Home. TV shows run weekly; the big monthly event is in week 4. Promotions without TV run small house shows in weeks 1-3.</p>
      <p><b>Booking:</b> tap an empty slot to add a match, interview or angle. Pick the wrestlers, the winner and the finish. Your last segment is the main event and counts double. Stuck? Tap <b>Auto-book</b> and tweak it.</p>
      <p><b>Ratings</b> combine in-ring quality (skills suited to the match type, condition, morale, chemistry between styles, tag-team experience) and crowd heat (popularity, feuds, titles, face-vs-heel).</p>
      <p><b>Over</b> is popularity. Winners get more over, especially clean wins over bigger names. Jobbing a star cleanly to a nobody hurts them. Good promos and angles help too.</p>
      <p><b>Feuds</b> add heat to everything they touch. Start one with a call-out promo or an angle, build it for several weeks, then end it with a decisive match on a big show for a big payoff.</p>
      <p><b>Public image</b> goes up when your shows beat what fans expect for your size. Hit 100% to grow a size; hit 0% and you shrink.</p>
      <p><b>Money:</b> written contracts are paid monthly, open contracts per appearance. Shows earn ticket money; TV shows earn rights fees; big promotions earn PPV money. Merchandise and sponsors pay monthly. Three months in debt and you're fired!</p>
      <p><b>Look after your workers:</b> unused stars lose morale, tired workers get injured. Low-attitude stars may refuse to lose cleanly.</p>
      <p><b>Risk:</b> extreme matches (ladders, cages, Hell in a Cell, barbed wire...) unlock as your risk level rises, but TV networks and sponsors dislike risky products.</p>
      <p class="small dim">EWR Mobile is a fan-made remake based on Extreme Warfare Revenge 4.2 by Adam Ryland, using its original data files.</p></div>`);
  }

  // ---------- actions ----------
  const ACT = {
    closeSheet: () => closeSheet(),
    askOk: () => { const f = ui.askFn; closeSheet(); if (f) f(); },
    promptOk: () => { const v = ($('#promptIn') || {}).value || ''; const f = ui.promptFn; closeSheet(); if (f) f(v.trim()); },
    continue: () => { if (E.load()) { ui.screen = 'game'; ui.tab = 'home'; render(); } else toast('Could not load the save.'); },
    newScreen: () => { if (E.S && ui.screen === 'game') { ask('Start a new game?', 'Your current game will be overwritten.', 'New game', () => { ui.screen = 'new'; render(); }, true); return; } ui.screen = 'new'; render(); },
    toTitle: () => { if (S()) E.save(); ui.screen = 'title'; ui.run = null; ui.bookKey = null; closeAllSheets(); render(); },
    help: () => help(),
    pickPromo: id => {
      const name = ($('#pname') || {}).value || 'The Booker';
      ui.pname = name;
      const p = window.EWR_DATA.promotions.find(x => x.id === +id);
      ask(`Take the job at ${p.init}?`, `You'll be head booker of ${esc(p.name)} (${E.SIZES[p.size]}, ${k(p.money)} in the bank).`, 'Let\'s go!', () => {
        E.newGame(+id, name); E.save(); ui.screen = 'game'; ui.tab = 'home'; ui.bookKey = null; ui.run = null; render();
      });
    },
    nextWeek: () => {
      if (!E.canAdvance()) { toast('Run this week\'s shows first.'); return; }
      E.nextWeek(); persist(); render();
      const unread = S().inbox.filter(m => !m.read).length;
      toast(`${E.dateStr()}${unread ? ` · ${unread} unread message${unread > 1 ? 's' : ''}` : ''}`);
    },
    openShow: key => { ui.tab = 'book'; ui.bookKey = key; render(); },
    backShows: () => { ui.bookKey = null; render(); },
    rtab: t => { ui.rtab = t; render(); },
    wtab: t => { ui.wtab = t; render(); },
    sort: t => { ui.sort = t; rerender(); },
    hireSex: t => { ui.hireSex = t; rerender(); },
    worker: id => openWorker(+id),
    promo: id => openPromo(+id),
    msg: id => { const m = S().inbox.find(x => x.id === +id); if (m) { m.read = true; ui.openMsg = ui.openMsg === m.id ? null : m.id; persist(); rerender(); } },
    readAll: () => { S().inbox.forEach(m => m.read = true); persist(); rerender(); },
    offerType: t => { ui.offer.type = t; refreshOffer(); },
    wage: d => { ui.offer.wage = Math.max(1, ui.offer.wage + +d); refreshSheet(); },
    months: m => { ui.offer.months = +m; refreshSheet(); },
    offer: id => {
      const w = E.wById(+id), o = ui.offer;
      const [ok, msg] = E.sign(w, P(), o.type, o.wage, o.months);
      toast(msg);
      if (ok) { persist(); closeSheet(); rerender(); }
    },
    renew: id => {
      const w = E.wById(+id);
      const [ok, msg] = E.renew(w, P().id, Math.max(1, +$('#renW').value || 1), +$('#renM').value);
      toast(msg); if (ok) { persist(); refreshSheet(); rerender(); }
    },
    release: id => {
      const w = E.wById(+id);
      const cost = w.contract === 'Wri' ? Math.round(w.months * w.wage * E.WRITTEN_FEE * 0.5) : 0;
      ask(`Release ${w.name}?`, cost ? `Buying out the rest of the contract costs ${k(cost)}.` : 'They are on an open contract, so it costs nothing.', 'Release', () => {
        const [ok, msg] = E.release(w, P().id); toast(msg); if (ok) { persist(); closeAllSheets(); rerender(); }
      }, true);
    },
    teamWith: id => {
      const a = E.wById(+id);
      pickWorker(`Partner for ${a.name}`, b => {
        if (b.id === a.id) return toast('Pick someone else.');
        if (E.teamOf(a.id, b.id)) return toast('They are already a team.');
        promptText('Name the team', 'Team name', `${a.short || a.name} & ${b.short || b.name}`, name => {
          S().teams.push({ name: name || `${a.short} & ${b.short}`, a: a.id, b: b.id, fin: '', exp: 0, active: true });
          persist(); toast('Tag team formed!'); rerender();
        });
      });
    },
    newTeam: () => {
      pickWorker('First member', a => setTimeout(() => ACT.teamWith(a.id), 0));
    },
    team: idx => {
      const t = S().teams[+idx];
      openSheet(t.name, () => `<div class="kv"><span>Members</span><span>${esc(E.wById(t.a).name)} & ${esc(E.wById(t.b).name)}</span><span>Experience</span><span>${t.exp}</span><span>Finisher</span><span>${esc(t.fin || '-')}</span></div>
        <p class="small dim">Experience grows by 1 every time they team together. Experienced teams have much better tag matches.</p>
        <div class="btns"><button class="btn" data-act="renameTeam" data-arg="${idx}">Rename</button><button class="btn dangerous" data-act="breakTeam" data-arg="${idx}">Break up team</button></div>`);
    },
    renameTeam: idx => { const t = S().teams[+idx]; closeSheet(); promptText('Rename team', 'Team name', t.name, v => { if (v) t.name = v; persist(); rerender(); }); },
    breakTeam: idx => { S().teams.splice(+idx, 1); persist(); closeSheet(); rerender(); toast('Team broken up.'); },
    feud: id => {
      const f = S().feuds.find(x => x.id === +id);
      ask(E.feudName(f), `Heat ${Math.round(f.heat)}% after ${f.segs} segments. End it off-screen? (No payoff for anyone - better to end it with a match.)`, 'End feud', () => { S().feuds = S().feuds.filter(x => x !== f); persist(); rerender(); }, true);
    },
    belt: id => {
      const b = S().belts.find(x => x.id === +id);
      openSheet(b.name, () => `<div class="kv"><span>Champion</span><span>${esc([b.h1, b.h2].filter(Boolean).map(x => E.wById(x).name).join(' & ') || 'Vacant')}</span><span>Prestige</span><span>${Math.round(b.prestige)}</span>
        <span>Type</span><span>${b.singles ? 'Singles' : 'Tag team'}${b.women ? ', women' : ''}${b.light ? ', lightweight' : ''}</span></div>
        <h3>Title history</h3><div class="list">${b.history.map(h => `<div class="li"><div class="grow"><div class="nm">${esc(h.who)}</div><div class="sub">${esc(h.date)} · ${esc(h.show)}</div></div></div>`).join('') || '<div class="li dim">No changes since you took over.</div>'}</div>
        <div class="btns"><button class="btn" data-act="renameBelt" data-arg="${b.id}">Rename</button>${b.h1 ? `<button class="btn dangerous" data-act="vacate" data-arg="${b.id}">Vacate</button>` : ''}<button class="btn dangerous" data-act="retireBelt" data-arg="${b.id}">Retire title</button></div>`);
    },
    vacate: id => { const b = S().belts.find(x => x.id === +id); b.h1 = 0; b.h2 = 0; b.prestige = Math.max(1, b.prestige - 5); persist(); closeSheet(); rerender(); toast('Title vacated.'); },
    retireBelt: id => { ask('Retire this title?', 'It will be removed permanently.', 'Retire', () => { S().belts = S().belts.filter(x => x.id !== +id); persist(); closeAllSheets(); rerender(); }, true); },
    renameBelt: id => { const b = S().belts.find(x => x.id === +id); closeSheet(); promptText('Rename title', 'Title name', b.name, v => { if (v) b.name = v; persist(); rerender(); }); },
    newBelt: () => {
      ui.nb = { name: `${P().init} Championship`, singles: true, women: false, light: false };
      openSheet('New title', () => `<div class="field"><label>Name</label><input type="text" maxlength="30" data-in="nbName" value="${esc(ui.nb.name)}"></div>
        <label class="check"><input type="checkbox" data-in="nbTag" ${ui.nb.singles ? '' : 'checked'}> Tag team title</label>
        <label class="check"><input type="checkbox" data-in="nbWomen" ${ui.nb.women ? 'checked' : ''}> Women's title</label>
        <label class="check"><input type="checkbox" data-in="nbLight" ${ui.nb.light ? 'checked' : ''}> Lightweights only</label>
        <p class="small dim">New titles start vacant with low prestige. Book a title match to crown the first champion.</p>
        <button class="btn pri block" data-act="createBelt">Create title</button>`);
    },
    createBelt: () => {
      const nb = ui.nb;
      S().belts.push({ id: Math.max(0, ...S().belts.map(b => b.id)) + 1, name: nb.name || 'New Title', singles: nb.singles, promo: P().id, h1: 0, h2: 0, light: nb.light, women: nb.women, prestige: 20, since: 0, history: [], defended: 0 });
      persist(); closeSheet(); rerender(); toast('Title created.');
    },
    exportSave: () => {
      const data = JSON.stringify(S());
      const done = () => toast('Save copied to clipboard. Paste it into a note to keep it safe.');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(data).then(done, () => showExport(data));
      else showExport(data);
    },
    importSave: () => {
      openSheet('Restore save', () => `<p class="small dim">Paste a save you backed up earlier. This replaces your current game.</p><textarea id="impTxt" style="width:100%;height:160px;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:10px;padding:10px"></textarea>
        <button class="btn pri block" style="margin-top:8px" data-act="doImport">Restore</button>`);
    },
    doImport: () => {
      try { const s = JSON.parse($('#impTxt').value); if (!s.workers || !s.promos) throw 0; E.S = s; E.save(); closeAllSheets(); ui.screen = 'game'; ui.tab = 'home'; render(); toast('Save restored.'); }
      catch (e) { toast('That doesn\'t look like a valid save.'); }
    },

    // booking
    editSeg: i => editSeg(+i),
    delSeg: (i, el, ev) => { ev.stopPropagation(); getCard()[+i] = null; persist(); rerender(); },
    autoBook: () => {
      const sh = currentShow();
      const card = E.autoBook(P().id, sh);
      while (card.length < sh.slots) card.push(null);
      S().booked[sh.key].card = card; persist(); rerender(); toast('Card auto-booked. Tap any segment to change it.');
    },
    clearCard: () => { const sh = currentShow(); S().booked[sh.key].card = new Array(sh.slots).fill(null); persist(); rerender(); },
    cancelShow: () => {
      ask('Cancel the show?', 'The fans are already at the arena. Cancelling will damage your public image.', 'Cancel show', () => {
        const sh = currentShow(); const p = P();
        p.image = Math.max(0, p.image - (sh.type === 'ppv' ? 10 : 4));
        S().booked[sh.key] = { card: [], done: true };
        E.inbox(`${sh.name} cancelled`, 'Fans were furious about the cancellation.', 'bad');
        persist(); ui.bookKey = null; render();
      }, true);
    },
    startShow: () => {
      const sh = currentShow(), card = getCard();
      for (let i = 0; i < card.length; i++) if (card[i]) {
        const err = E.validateSegment(card[i], P().id, sh, card, i);
        if (err) { toast(`Segment ${i + 1}: ${err}`); return; }
      }
      const sum = E.runShow(P().id, sh, card);
      S().booked[sh.key].done = true;
      persist();
      ui.run = { sum, shown: 1 }; render();
    },
    runNext: () => { ui.run.shown++; render(); const v = $('#view'); v.scrollTop = v.scrollHeight; },
    runAll: () => { ui.run.shown = ui.run.sum.results.length; render(); const v = $('#view'); v.scrollTop = v.scrollHeight; },
    runDone: () => { ui.run = null; ui.bookKey = null; const left = E.playerShows().some(s => !s.done); ui.tab = left ? 'book' : 'home'; render(); },

    // segment editor
    segKind: k2 => { ui.ed.seg = defaultSeg(k2); ui.ed.err = ''; refreshSheet(); },
    segWinner: i => { ui.ed.seg.winner = +i; refreshSheet(); },
    pickSide: arg => {
      const [si, wi] = arg.split(',').map(Number);
      pickWorker('Pick wrestler', w => { ui.ed.seg.sides[si][wi] = w.id; ui.ed.err = ''; }, { filter: w => E.posFor(w, P().id) !== 25 || currentShow().type !== 'tv' });
    },
    pickTeamSide: si => {
      const p = P();
      const teams = myTeams().filter(t => E.available(E.wById(t.a)) && E.available(E.wById(t.b)));
      openSheet('Pick a tag team', () => `<div class="list">${teams.map(t => `<div class="li tap" data-act="pickedTeam" data-arg="${si},${S().teams.indexOf(t)}"><div class="grow"><div class="nm">${esc(t.name)}</div><div class="sub">${esc(E.wById(t.a).name)} & ${esc(E.wById(t.b).name)}</div></div><div class="stat"><b>${t.exp}</b><span>Exp</span></div></div>`).join('') || '<div class="li dim">No available teams.</div>'}</div>`);
    },
    pickedTeam: arg => { const [si, ti] = arg.split(',').map(Number); const t = S().teams[ti]; ui.ed.seg.sides[si] = [t.a, t.b]; closeSheet(); refreshSheet(); },
    pickRunin: () => pickWorker('Who runs in?', w => { ui.ed.seg.runin = w.id; }),
    pickPromoA: () => pickWorker('Who cuts the promo?', w => { ui.ed.seg.a = w.id; }),
    pickPromoB: () => pickWorker('Target', w => { ui.ed.seg.b = w.id; }),
    pickAngle: arg => { const [side, i] = arg.split(','); pickWorker('Pick worker', w => { ui.ed.seg[side][+i] = w.id; }); },
    angleAdd: side => { ui.ed.seg[side].push(0); refreshSheet(); },
    angleRem: side => { ui.ed.seg[side].pop(); refreshSheet(); },
    picked: id => {
      const w = E.wById(+id);
      if (!E.available(w)) { toast(w.inj > 0 ? `${w.name} is injured (${w.inj} weeks).` : `${w.name} is touring Japan this week.`); return; }
      const f = ui.pick.onPick; closeSheet(); f(w); refreshSheet();
    },
    saveSeg: () => {
      const ed = ui.ed, sh = currentShow(), card = getCard();
      const err = E.validateSegment(ed.seg, P().id, sh, card, ed.idx);
      if (err) { ed.err = err; refreshSheet(); return; }
      card[ed.idx] = ed.seg; ui.ed = null; persist(); closeSheet(); rerender();
    },
  };
  function refreshOffer() { const o = ui.offer; const w = currentSheetWorker(); if (w) o.wage = E.askingWage(w, P(), o.type); refreshSheet(); }
  function currentSheetWorker() { const t = ui.sheets.length && ui.sheets[ui.sheets.length - 1].title; return Object.values(S().workers).find(w => w.name === t); }
  function showExport(data) {
    openSheet('Back up save', () => `<p class="small dim">Copy all of this text and keep it somewhere safe.</p><textarea readonly style="width:100%;height:200px;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:10px;padding:10px">${esc(data)}</textarea>`);
  }

  // inputs
  const INPUT = {
    houseShows: el => { S().settings.houseShows = el.checked; persist(); rerender(); },
    hireQ: el => { ui.hireQ = el.value; const l = $('#hireList'); if (l) { const v = $('#view'); const tmp = document.createElement('div'); tmp.innerHTML = renderHire(); l.innerHTML = tmp.querySelector('#hireList').innerHTML; } },
    pickQ: el => { ui.pick.q = el.value; const sb = el.closest('.sb'); const tmp = document.createElement('div'); tmp.innerHTML = pickSheet(); sb.querySelector('.list').innerHTML = tmp.querySelector('.list').innerHTML; },
    setPos: el => { const w = E.wById(+el.dataset.arg); E.setPos(w, P().id, +el.value); persist(); refreshSheet(); rerender(); },
    segType: el => { ui.ed.seg.type = el.value; resizeSides(ui.ed.seg); if (ui.ed.seg.title) ui.ed.seg.title = 0; refreshSheet(); },
    segStip: el => { const s = ui.ed.seg; s.stip = el.value; if (!E.STIPS[s.stip].dq && (s.finish === 'dq' || s.finish === 'countout')) s.finish = 'clean'; refreshSheet(); },
    segTitle: el => { ui.ed.seg.title = +el.value; },
    segFinish: el => { ui.ed.seg.finish = el.value; refreshSheet(); },
    segEnd: el => { ui.ed.seg.endFeud = el.checked; },
    segStartFeud: el => { ui.ed.seg.startFeud = el.checked; },
    promoStyle: el => { ui.ed.seg.style = el.value; if (!E.PROMO_TYPES[el.value].needsTarget) ui.ed.seg.b = 0; refreshSheet(); },
    angleType: el => { const s = ui.ed.seg; s.type = el.value; if (!E.ANGLE_TYPES[s.type].needsB) s.b = []; else if (!s.b || !s.b.length) s.b = [0]; refreshSheet(); },
    nbName: el => { ui.nb.name = el.value; },
    nbTag: el => { ui.nb.singles = !el.checked; },
    nbWomen: el => { ui.nb.women = el.checked; },
    nbLight: el => { ui.nb.light = el.checked; },
  };

  document.addEventListener('click', e => {
    const tabBtn = e.target.closest('#tabs button');
    if (tabBtn) {
      if (ui.run) { toast('Finish watching the show first.'); return; }
      ui.tab = tabBtn.dataset.tab; if (ui.tab !== 'book') ui.bookKey = null;
      closeAllSheets(); render(); return;
    }
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const fn = ACT[t.dataset.act];
    if (fn) fn(t.dataset.arg, t, e);
  });
  const onInput = e => { const t = e.target.closest('[data-in]'); if (t && INPUT[t.dataset.in]) INPUT[t.dataset.in](t, e); };
  document.addEventListener('input', e => { if (e.target.matches('input[type=search],input[type=text]')) onInput(e); });
  document.addEventListener('change', e => { if (!e.target.matches('input[type=search],input[type=text]')) onInput(e); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S() && ui.screen === 'game') E.save(); });

  // Android back button support (called from the native wrapper); returns true when handled
  window.onAndroidBack = function () {
    if (ui.sheets.length) { closeSheet(); return true; }
    if (ui.run) return true;
    if (ui.bookKey) { ui.bookKey = null; render(); return true; }
    if (ui.screen === 'new') { ui.screen = 'title'; render(); return true; }
    if (ui.screen === 'game' && ui.tab !== 'home') { ui.tab = 'home'; render(); return true; }
    if (S() && ui.screen === 'game') E.save();
    return false;
  };

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
})();
