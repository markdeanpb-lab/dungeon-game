// Headless balance test: plays N years with every promotion (including the player's) auto-booked.
// Usage: node tools/sim_test.js [years] [playerPromoInit]
const fs = require('fs'), vm = require('vm'), path = require('path');
const ctx = { console, Math, JSON, Date };
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['www/js/data.js', 'www/js/engine.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/^window\./, 'globalThis.'), ctx);
const E = ctx.EWR;
const years = +(process.argv[2] || 3), init = process.argv[3] || 'RoH';
const pid = ctx.EWR_DATA.promotions.find(p => p.init === init).id;
E.newGame(pid, 'Test');
const S = () => E.S;
const ratings = [];
for (let wk = 0; wk < years * 48; wk++) {
  for (const show of E.playerShows()) {
    const card = E.autoBook(pid, show);
    const res = E.runShow(pid, show, card);
    ratings.push(res.rating);
    S().booked[show.key] = { done: true };
  }
  E.nextWeek();
  if (wk % 12 === 11) {
    const line = S().promos.filter(p => p.alive).map(p => `${p.init}:${E.SIZES[p.size][0]}${Math.round(p.image)}:${(p.money / 1e6).toFixed(1)}M:${E.roster(p.id).length}`).join(' ');
    const top = Object.values(S().workers).filter(w => !w.retired && w.emps.length).map(w => w.over).sort((a, b) => b - a).slice(0, 200);
    console.log(E.dateStr(), 'top200 over', (top.reduce((a, b) => a + b, 0) / top.length).toFixed(1), line);
  }
}
const p = E.player();
console.log('player avg rating', (ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1), 'size', E.SIZES[p.size], 'image', p.image.toFixed(0), 'money', E.money(p.money), 'gameOver', S().gameOver);
console.log('top over', Object.values(S().workers).filter(w => !w.retired).sort((a, b) => b.over - a.over).slice(0, 8).map(w => w.name + ':' + Math.round(w.over)).join(', '));
console.log('save size KB', (JSON.stringify(S()).length / 1024).toFixed(0), 'news', S().news.slice(0, 5).map(n => n.text));
