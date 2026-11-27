// The people of St Albans: households, jobs, schools, daily plans, trips (walk / car / bike / bus / train),
// building occupancy and the lights that follow them.
import { rng, hash01, MinHeap, clamp, Grid, pointInPoly, polyCentroid, obb } from './util.js';
import { FIRST, SURNAMES, JOBS_LONDON, JOBS_OUT } from './names.js';
import { BODY } from './traffic.js';
import { ukLocal } from './world.js';

const MIN = 60e3;
const COATS = ['#1d2228', '#2b3440', '#3a2f2a', '#4a4f55', '#1f2f45', '#5c2a2a', '#2f3f2f', '#6a5a48', '#24262b', '#7a7f86', '#8b6a3e', '#2b4a6a', '#5a3550', '#b04a3a', '#c9b48a', '#1a1a1a', '#3d5b4f', '#9aa3ab'];
const LEGS = ['#1b1e24', '#2a3242', '#3a3d44', '#232323', '#4a4036', '#1f2a3c', '#5a5550'];
const SKIN = ['#e9c7a9', '#d9a985', '#c48e6a', '#a26c4c', '#7a4e34', '#f0d2b8', '#5e3b28'];
const HAIR = ['#2a1d15', '#4a3424', '#7a5a3a', '#b08a5a', '#d9c49a', '#8f8f8f', '#cfcfcf', '#1a1a1a', '#6a2e1a'];

export class Sim {
  constructor(app) {
    this.app = app; this.net = app.net; this.world = app.world; this.B = app.buildings; this.traffic = app.traffic; this.transit = app.transit;
    this.R = rng(20261126);
    this.persons = []; this.households = [];
    this.peds = []; this.pedPool = [];
    this.q = new MinHeap();
    this.footfall = 0.3;
    this.stats = {};
    this.history = [];
    this.platform = { south: [], north: [] };
    this.awayLondon = [];
  }

  // ------------------------------------------------------------------ setup
  init(simMs) {
    const R = this.R, B = this.B.list, net = this.net;
    // place categories
    this.cat = {};
    for (const b of B) { (this.cat[b.cat] = this.cat[b.cat] || []).push(b); }
    const jobsOf = (b) => {
      const A = b.area * Math.max(1, b.levels);
      switch (b.cat) {
        case 'shop': return Math.max(2, A / 45); case 'bigshop': return A / 55; case 'office': return A / 16; case 'school': return Math.max(6, A / 70);
        case 'pub': return 9; case 'food': return 8; case 'civic': return A / 30; case 'hotel': return A / 60; case 'industrial': return A / 90;
        case 'station': return 25; case 'church': return 2; case 'cathedral': return 30; default: return 0;
      }
    };
    this.workplaces = B.filter((b) => jobsOf(b) > 0).map((b) => ({ b, jobs: jobsOf(b) }));
    // schools from landcover (named grounds) -> pick a building inside
    this.schools = [];
    for (const a of this.app.landcover.areas) {
      if (a.k !== 'school') continue;
      const c = polyCentroid(a.pts);
      let bb = null, bA = 0;
      for (const b of this.B.grid.query(c[0], c[1], 160)) if (b.area > bA && pointInPoly(b.cx, b.cz, a.pts)) { bb = b; bA = b.area; }
      if (!bb) continue;
      const nm = a.name || bb.name || 'School';
      const primary = /primary|infant|junior|nursery|prep|kindergarten|first/i.test(nm) || (!/school|academy|college|high/i.test(nm) && bA < 1200);
      this.schools.push({ b: bb, name: nm, primary, x: bb.cx, z: bb.cz });
      bb.schoolName = nm;
    }
    if (!this.schools.length) for (const b of this.cat.school || []) this.schools.push({ b, name: b.name || 'School', primary: b.area < 1500, x: b.cx, z: b.cz });
    this.pubs = (this.cat.pub || []); this.food = (this.cat.food || []);
    this.shops = [...(this.cat.shop || []), ...(this.cat.bigshop || [])];
    this.supermarkets = B.filter((b) => /supermarket/.test(b.poi || ''));
    this.churches = [...(this.cat.church || []), ...(this.cat.cathedral || [])];
    this.cathedral = (this.cat.cathedral || [])[0];
    this.gyms = B.filter((b) => /sports_centre|fitness|leisure/.test(b.poi || ''));
    // parks: named parks -> foot nodes inside
    this.parks = [];
    for (const a of this.app.landcover.areas) {
      if (!['park', 'grass', 'meadow', 'wood'].includes(a.k)) continue;
      const ob = obb(a.pts); if (ob.area < 15000) continue;
      const nodes = net.nodeGrid.query(ob.cx, ob.cz, Math.max(ob.hl, ob.hw)).filter((n) => n.fadj.length && net.footComp[n.i] === net.mainFoot && pointInPoly(n.x, n.z, a.pts));
      if (nodes.length < 3) continue;
      // a handful of "hub" nodes per park keeps route trees cacheable
      const hubs = []; for (let k = 0; k < Math.min(8, nodes.length); k++) hubs.push(nodes[Math.floor((k + 0.5) / Math.min(8, nodes.length) * nodes.length)]);
      this.parks.push({ name: a.name || 'the park', nodes: hubs, all: nodes, area: ob.area, cx: ob.cx, cz: ob.cz });
    }
    this.parks.sort((a, b) => b.area - a.area);
    // stations
    const plats = this.app.rails.rails.filter((r) => r.k === 1);
    const cityP = plats.filter((r) => r.pts[0][0] > 400), abbeyP = plats.filter((r) => r.pts[0][0] <= 400);
    const centre = (ps) => { let x = 0, z = 0, n = 0; for (const r of ps) for (const p of r.pts) { x += p[0]; z += p[1]; n++; } return n ? [x / n, z / n] : null; };
    const cc = centre(cityP) || [900, 240];
    this.station = { name: 'St Albans City', x: cc[0], z: cc[1], plats: cityP, node: net.footNode(cc[0], cc[1]) };
    const ac = centre(abbeyP);
    this.abbey = ac ? { name: 'St Albans Abbey', x: ac[0], z: ac[1], plats: abbeyP, node: net.footNode(ac[0], ac[1]) } : null;
    // platform standing spots
    this.platSpots = { south: [], north: [] };
    for (const r of cityP) {
      const pts = r.pts; for (let i = 0; i < pts.length; i++) { const p = pts[i]; (p[0] < cc[0] ? this.platSpots.south : this.platSpots.north).push(p); }
    }
    if (!this.platSpots.south.length) this.platSpots.south = [cc]; if (!this.platSpots.north.length) this.platSpots.north = [cc];
    // market (St Peter's Street) for Wed & Sat
    const sp = net.edges.filter((e) => e.name === "St Peter's Street");
    this.marketNodes = [...new Set(sp.flatMap((e) => [e.a, e.b]))].map((i) => net.nodes[i]).filter((n) => net.footComp[n.i] === net.mainFoot).filter((n, i) => i % 2 === 0).slice(0, 12);
    this.marketEdges = sp;
    // football: Clarence Park
    this.clarence = this.parks.find((p) => /Clarence/.test(p.name));
    this.verulamium = this.parks.find((p) => /Verulamium/.test(p.name)) || this.parks[0];

    // ---- households & people
    const homes = B.filter((b) => b.cat === 'house' || b.cat === 'flats' || (b.cat === 'shop' && b.dCentre < 700 && b.levels >= 2.5));
    let pid = 0;
    const keep = this.popScale ?? 1;
    for (const b of homes) {
      if (keep < 1 && hash01(b.id * 13 + 7) > keep) continue;
      let units = 1;
      if (b.cat === 'flats') units = Math.max(2, Math.round((b.area * b.levels) / 80));
      else if (b.cat === 'shop') units = R() < 0.6 ? 1 : 0;
      else if (b.area > 260) units = Math.round(b.area / 110);
      for (let u = 0; u < units; u++) {
        const flat = b.cat !== 'house';
        const size = flat ? R.weighted([1, 2, 3, 4], [44, 38, 12, 6]) : R.weighted([1, 2, 3, 4, 5], [22, 33, 17, 19, 9]);
        const sur = R.pick(SURNAMES);
        const hh = { id: this.households.length, b, members: [], cars: 0, dog: R() < (flat ? 0.08 : 0.26), sur, spot: null, carPark: [] };
        const fam = size >= 3 || (size === 2 && R() < 0.12);
        const nAdults = size === 1 ? 1 : fam && (size === 2 || R() < 0.14) ? 1 : 2;
        const baseAge = size === 1 ? R.weighted([24, 32, 45, 58, 72, 84], [12, 18, 16, 16, 22, 16]) + R() * 8 : fam ? 33 + R() * 16 : R.weighted([27, 35, 50, 64, 74], [18, 20, 20, 22, 20]) + R() * 8;
        for (let k = 0; k < size; k++) {
          const adult = k < nAdults;
          const age = adult ? Math.round(clamp(baseAge + (k ? (R() - 0.5) * 8 : 0), 18, 95)) : Math.round(R() * 17.9);
          const sex = adult ? (nAdults === 2 ? (k === 0 ? 'm' : 'f') : (R() < 0.55 ? 'f' : 'm')) : (R() < 0.5 ? 'm' : 'f');
          const P = this.makePerson(pid++, hh, age, sex, adult);
          hh.members.push(P); this.persons.push(P);
        }
        if (fam && nAdults === 2 && hh.members.length > 2) hh.members.slice(nAdults).forEach((c) => { c.last = sur; });
        const carP = flat ? 0.55 : b.type === 'detached' ? 0.95 : 0.86;
        hh.cars = R() < carP ? (nAdults === 2 && !flat && R() < 0.45 ? 2 : 1) : 0;
        this.households.push(hh);
      }
    }
    // roles depend on household (cars)
    for (const hh of this.households) {
      let carsLeft = hh.cars;
      for (const P of hh.members) {
        this.assignRole(P, hh);
        P.hasCar = false;
        if (P.age >= 17 && carsLeft > 0 && (P.role !== 'commuter' || R() < 0.4) && (P.role !== 'student')) { P.hasCar = true; carsLeft--; }
      }
      // any car not claimed belongs to first adult
      if (carsLeft > 0) { const a = hh.members.find((m) => m.age >= 18 && !m.hasCar); if (a) a.hasCar = true; }
    }
    // home parking & parked cars at start
    for (const hh of this.households) {
      for (const P of hh.members) if (P.hasCar) {
        P.car = { colour: this.traffic.carColour(R), body: R.weighted([BODY.hatch, BODY.saloon, BODY.suv, BODY.van], [40, 30, 24, 6]), parked: null, spot: null };
        P.car.home = this.homeSpot(hh);
        if (P.car.home) { P.car.spot = P.car.home; P.car.parked = this.traffic.addParked(P.car.home.x, P.car.home.z, P.car.home.yaw, P.car.colour, P.car.body, P); }
      }
    }
    // initial state at current time
    const L = ukLocal(simMs);
    this.lastDay = -1;
    for (const P of this.persons) {
      P.loc = 'home'; P.at = P.home;
      this.planDay(P, L, simMs);
      // fast-forward: be where the plan says
      this.placeNow(P, simMs);
    }
    this.recount();
    this.statsInit = true;
  }

  makePerson(id, hh, age, sex, adult) {
    const R = this.R;
    const gen = age < 18 ? 'kid' : age < 33 ? 'young' : age < 58 ? 'mid' : 'old';
    const first = R.pick(FIRST[sex][gen]);
    return {
      id, first, last: hh.sur, age, sex, hh, home: hh.b, adult, role: null, work: null, school: null,
      social: R(), fit: R(), church: R() < 0.09, wake: 0, bed: 0, plan: [], pi: 0, loc: 'home', at: hh.b, agent: null, trip: null,
      look: { coat: R.pick(COATS), legs: R.pick(LEGS), skin: R.pick(SKIN), hair: age > 62 && R() < 0.6 ? '#bdbdbd' : R.pick(HAIR), h: age < 18 ? 0.55 + age / 17 * 0.45 : (sex === 'm' ? 1.0 : 0.94) * (0.95 + R() * 0.1), hat: R() < 0.12 },
      act: 'At home', mode: null, today: [],
    };
  }

  assignRole(P, hh) {
    const R = this.R;
    if (P.age < 4) { P.role = 'toddler'; return; }
    if (P.age < 11) { P.role = 'primary'; P.school = this.nearestSchool(P.home, true); return; }
    if (P.age < 18) { P.role = 'secondary'; P.school = this.pickSecondary(P.home); return; }
    if (P.age >= 67) { P.role = R() < 0.92 ? 'retired' : 'local'; }
    else if (P.age < 22 && R() < 0.5) P.role = 'student';
    else P.role = R.weighted(['commuter', 'local', 'outdrive', 'wfh', 'carer'], [27, 33, 21, 10, 9]);
    if (P.role === 'local') P.work = this.pickWork(P.home);
    if (P.role === 'commuter') P.job = R.pick(JOBS_LONDON);
    if (P.role === 'outdrive') P.job = R.pick(JOBS_OUT);
    if (P.role === 'wfh') P.job = R.pick(['Freelance designer', 'Remote software developer', 'Writer', 'Consultant (home office)', 'Bookkeeper']);
    if (P.role === 'local' && P.work) P.job = this.jobTitle(P.work);
  }
  jobTitle(b) {
    const n = b.name ? ' at ' + b.name : '';
    switch (b.cat) {
      case 'shop': case 'bigshop': return 'Shop assistant' + n; case 'office': return this.R.pick(['Office manager', 'Solicitor', 'Estate agent', 'Accountant', 'Recruiter', 'Architect']) + n;
      case 'school': return this.R.pick(['Teacher', 'Teaching assistant', 'School administrator']) + (b.schoolName ? ' at ' + b.schoolName : n);
      case 'pub': return 'Bar staff' + n; case 'food': return this.R.pick(['Chef', 'Waiter', 'Barista']) + n; case 'civic': return 'Council officer' + n;
      case 'station': return 'Station staff, St Albans City'; case 'cathedral': return 'Verger, St Albans Cathedral'; case 'hotel': return 'Hotel receptionist' + n;
      default: return 'Works locally' + n;
    }
  }
  nearestSchool(b, primary) {
    let best = null, bd = 1e9;
    for (const s of this.schools) { if (s.primary !== primary) continue; const d = Math.hypot(s.x - b.cx, s.z - b.cz); if (d < bd) { bd = d; best = s; } }
    return best || this.schools[0] || null;
  }
  pickSecondary(b) {
    const c = this.schools.filter((s) => !s.primary);
    if (!c.length) return this.nearestSchool(b, true);
    return this.R.weighted(c, c.map((s) => Math.exp(-Math.hypot(s.x - b.cx, s.z - b.cz) / 1500) * (s.b.area + 500)));
  }
  pickWork(home) {
    const R = this.R;
    for (let k = 0; k < 20; k++) {
      const w = this.workplaces[Math.floor(R() * this.workplaces.length)];
      const d = Math.hypot(w.b.cx - home.cx, w.b.cz - home.cz);
      if (R() < Math.exp(-d / 1800) * Math.min(1, w.jobs / 10)) return w.b;
    }
    return this.workplaces[Math.floor(R() * this.workplaces.length)].b;
  }

  homeSpot(hh) {
    const b = hh.b;
    if (hh.spot) return hh.spot;
    const ne = this.net.nearestEdge(b.cx, b.cz, (e) => e.car && e.rank >= 0 && e.rank < 4 && !e.roundabout && e.len > 14, 150);
    if (!ne) return null;
    const e = ne.e; const o = [0, 0, 0, 0];
    this.net.posOn(e, 0, ne.along, o);
    const side = ((b.cx - o[0]) * o[3] - (b.cz - o[1]) * o[2]) > 0 ? 0 : 1; // left of dir0 is (dz,-dx)
    // driveways for detached / semi houses set back from the road
    if ((b.type === 'detached' || b.type === 'semidetached_house' || (b.cat === 'house' && b.area > 70)) && ne.d > 9 && this.R() < 0.8) {
      const dx = o[0] - b.cx, dz = o[1] - b.cz, L = Math.hypot(dx, dz) || 1;
      const k = clamp((ne.d - e.width / 2 - 3.2) / L, 0.2, 0.9);
      const x = b.cx + dx * (1 - k) + dx / L * 0, z = b.cz + dz * (1 - k);
      const px = o[0] - dx / L * (e.width / 2 + 3.5), pz = o[1] - dz / L * (e.width / 2 + 3.5);
      if (!this.B.at(px, pz)) { hh.spot = { x: px, z: pz, yaw: Math.atan2(dz, -dx) * 0 + Math.atan2(-(dz / L), dx / L) + Math.PI / 2 * 0, drive: true, e, along: ne.along }; hh.spot.yaw = Math.atan2(-dz, dx); return hh.spot; }
    }
    const sp = this.traffic.kerbSpot(e, side === 0 ? ne.along : e.len - ne.along, side);
    if (sp) { sp.along = ne.along; hh.spot = sp; }
    return sp;
  }

  // ------------------------------------------------------------------ planning
  planDay(P, L, nowMs) {
    const R = this.R; const day0 = L.dayStartUtc; const dow = L.dow; const wkend = dow === 0 || dow === 6;
    const at = (h, jitter = 0) => day0 + (h * 60 + R.normal() * jitter) * MIN;
    const rain = this.app.weather ? this.app.wx.cur.rain : 0;
    const plan = [];
    P.wake = (P.age < 18 ? 7 : P.role === 'commuter' ? 6.2 : P.role === 'retired' ? 7.4 : 6.8) + R.normal() * 0.35 + (wkend ? 1 : 0);
    P.bed = (P.age < 11 ? 19.6 : P.age < 18 ? 22 : 22.9) + R.normal() * 0.5 + (dow === 5 || dow === 6 ? 0.6 : 0);
    const home = P.home;
    const go = (t, to, act, extra = {}) => plan.push({ t, to, act, ...extra });
    const disc = (p) => R() < p * (1 - rain * 0.45);
    let wfhToday = false;
    if (!wkend) {
      switch (P.role) {
        case 'commuter': {
          wfhToday = R() < [0, 0.42, 0.22, 0.18, 0.22, 0.55, 0][dow];
          if (!wfhToday) {
            go(at(7.15, 30), 'london', 'Commuting to London');
            const back = 17.6 + R() * 2.2 + (dow === 5 ? -0.4 : 0);
            plan.returnAt = back;
            go(at(back), home, 'Home from London', { fromLondon: true });
          }
          break;
        }
        case 'local': if (P.work) { const shopWorker = /shop|food|pub/.test(P.work.cat); go(at(shopWorker ? 8.4 : 8.1, 18), P.work, 'At work'); if (disc(0.25)) { const f = this.pickNear(P.work, this.food.concat(this.shops), 500); if (f) { go(at(12.6, 15), f, 'Lunch break'); go(at(13.2, 10), P.work, 'At work'); } } go(at(shopWorker ? 17.7 : 17.3, 25), home, 'Home from work'); } break;
        case 'outdrive': go(at(7.6, 25), 'out', 'Driving to work'); plan.returnAt = 17.7 + R() * 1.3; go(at(plan.returnAt), home, 'Home from work', { fromOut: true }); break;
        case 'student': go(at(8.7, 30), 'out', 'Off to the University of Hertfordshire'); plan.returnAt = 16.5 + R() * 3; go(at(plan.returnAt), home, 'Home from uni', { fromOut: true }); break;
        case 'primary': if (P.school) { go(at(8.4, 6), P.school.b, 'At school (' + P.school.name + ')', { escort: true }); go(at(15.25, 6), home, 'Home from school', { escort: true }); } break;
        case 'secondary': if (P.school) { go(at(8.2, 8), P.school.b, 'At school (' + P.school.name + ')'); go(at(15.4 + (R() < 0.3 ? 1.2 : 0), 10), home, 'Home from school'); } break;
        default: break;
      }
    }
    // retired / carers / wfh / weekends: errands, market, park, church
    const free = P.adult && (P.role === 'retired' || P.role === 'carer' || P.role === 'wfh' || wfhToday || wkend || P.role === 'student' && wkend);
    if (free) {
      const market = (dow === 3 || dow === 6) && this.marketNodes.length;
      if (dow === 0 && (P.church || R() < 0.04) && this.churches.length) {
        const ch = R() < 0.35 && this.cathedral ? this.cathedral : this.pickNear(home, this.churches, 2500);
        if (ch) { go(at(9.6, 10), ch, ch === this.cathedral ? 'Sunday Eucharist at the Cathedral' : 'Sunday service'); go(at(11.4, 10), home, 'Home from church'); }
      }
      if (market && disc(wkend ? 0.33 : 0.22)) { go(at(10.4, 70), 'market', "At the St Peter's Street market"); go(at(12.2, 60), home, 'Home from the market'); }
      else if (disc(P.role === 'retired' ? 0.5 : 0.3)) {
        const s = R() < 0.35 && this.supermarkets.length ? this.pickNear(home, this.supermarkets, 3000) : this.pickNear(home, this.shops.concat(this.food), 1800);
        if (s) { const t0 = wkend ? 11 : 10.2; go(at(t0, 60), s, s.cat === 'food' ? 'Coffee at ' + (s.name || 'a café') : 'Shopping' + (s.name ? ' at ' + s.name : '')); go(at(t0 + 1.2, 30), home, 'Home'); }
      }
      if (disc(0.22) && this.parks.length) {
        const pk = R() < 0.45 && this.verulamium ? this.verulamium : this.pickPark(home);
        go(at(14.3, 50), 'park', 'Walk in ' + pk.name, { park: pk }); go(at(15.4, 30), home, 'Home');
      }
      if (wkend && dow === 6 && P.sex === 'm' && R() < 0.03 && this.clarence) { go(at(14.4, 10), 'park', 'Watching St Albans City FC at Clarence Park', { park: this.clarence, stay: true }); go(at(16.95, 4), home, 'Home after the match'); }
    }
    // dog walks
    if (P.hh.dog && P.hh.members[0] === P && this.parks.length) {
      const pk = this.pickPark(home);
      go(at(P.wake + 0.25, 10), 'park', 'Walking the dog', { park: pk, dog: true }); go(at(P.wake + 0.85, 8), home, 'Home');
      go(at(17.3, 40), 'park', 'Walking the dog', { park: pk, dog: true }); go(at(18.0, 30), home, 'Home');
    }
    // evening out
    if (P.adult && P.age < 80) {
      const pubP = [0.06, 0.025, 0.03, 0.04, 0.06, 0.13, 0.14][dow] * (0.5 + P.social);
      if (disc(pubP) && this.pubs.length) {
        const pub = this.pickNear(home, this.pubs, 2200);
        if (pub) { const t0 = dow === 0 ? 13 + R() * 2 : 19.3 + R() * 1.6; go(day0 + t0 * 60 * MIN, pub, 'At ' + (pub.name || 'the pub'), { evening: true }); go(day0 + (t0 + 1.5 + R() * 2.2) * 60 * MIN, home, 'Walking home from the pub'); }
      } else if (disc(dow >= 5 ? 0.1 : 0.03) && this.food.length) {
        const f = this.pickNear(home, this.food, 2500);
        if (f) { go(at(19.4, 30), f, 'Dinner at ' + (f.name || 'a restaurant')); go(at(21.6, 30), home, 'Home'); }
      } else if (disc(0.06) && this.gyms.length) {
        const g = this.pickNear(home, this.gyms, 4000);
        if (g) { go(at(18.6, 30), g, 'At the gym'); go(at(19.9, 20), home, 'Home'); }
      }
    }
    // sort & sanitise (no overlapping)
    plan.sort((a, b) => a.t - b.t);
    // merge: ensure we alternate sensibly (drop items that start before previous due-time + 20min)
    const clean = []; let lastT = 0;
    for (const it of plan) { if (it.t < lastT + 15 * MIN && clean.length && clean[clean.length - 1].to !== home) continue; clean.push(it); lastT = it.t; }
    P.plan = clean; P.pi = 0;
    P.returnAt = plan.returnAt ? day0 + plan.returnAt * 60 * MIN : 0;
    P.today = clean.map((it) => ({ t: it.t, act: it.act }));
    // skip items well in the past at plan time (placeNow puts people there); trips that began in the
    // last ~25 minutes stay pending so they start straight away and the streets are already busy
    while (P.pi < P.plan.length && P.plan[P.pi].t < nowMs - 25 * MIN) P.pi++;
    const nt = P.pi < P.plan.length ? P.plan[P.pi].t : day0 + (24 + 3 + R() * 1.5) * 60 * MIN;
    this.q.push(nt, P);
    P.nextEvt = nt;
  }
  pickNear(home, list, scale) {
    if (!list.length) return null;
    return this.R.weighted(list, list.map((b) => Math.exp(-Math.hypot(b.cx - home.cx, b.cz - home.cz) / scale)));
  }
  pickPark(home) { return this.R.weighted(this.parks, this.parks.map((p) => Math.exp(-Math.hypot(p.cx - home.cx, p.cz - home.cz) / 900) * Math.sqrt(p.area))); }

  // put the person where their plan says they'd be at time now (no visible trip)
  placeNow(P, now) {
    let cur = { to: P.home, act: 'At home' };
    for (let i = 0; i < P.pi; i++) cur = P.plan[i];
    const to = cur.to;
    if (to === 'london') { P.loc = 'away'; P.at = null; P.act = 'Working in London'; P.inLondon = true; this.awayLondon.push(P); if (P.car && P.hasCar && this.R() < 0.4) this.parkAtStation(P); }
    else if (to === 'out') { P.loc = 'away'; P.at = null; P.act = cur.act.replace('Driving to', 'At'); if (P.car?.parked) { this.traffic.removeParked(P.car.parked); P.car.parked = null; } }
    else if (to === 'park' || to === 'market') { P.loc = 'home'; P.at = P.home; P.act = 'At home'; }
    else { P.loc = to === P.home ? 'home' : 'place'; P.at = to; P.act = cur.act; if (P.loc === 'place') to.occ = (to.occ || 0) + 1; }
  }

  // jump to a new time: put everyone where their plan says, clear the streets
  reset(simMs) {
    this.now = simMs;
    for (const a of this.peds) a.alive = false;
    this.peds = []; this.timers = new MinHeap(); this.q = new MinHeap();
    this.platform = { south: [], north: [] }; this.awayLondon = [];
    for (const bl of this.transit.busLines) for (const s of bl.stops) s.waiting = [];
    const tr = this.traffic;
    for (const v of tr.vehicles) v.done = true;
    tr.vehicles = [];
    for (const e of this.net.edges) { e.q = [[], []]; if (e.bq) e.bq = [[], []]; }
    for (const N of this.net.nodes) { N.res = 0; N.pedUntil = 0; }
    for (const b of this.B.list) b.occ = 0;
    const L = ukLocal(simMs);
    for (const P of this.persons) {
      P.agent = null; P.standAgent = null; P.busPlan = null; P.waitingReturn = false; P.inLondon = false; P.mode = null; P.escort = false;
      if (P.car) {
        if (P.car.parked) tr.removeParked(P.car.parked);
        const sp = P.car.spot;
        if (sp && sp.bay) sp.bay.car = null; else if (sp && sp !== P.car.home) tr.freeKerb(sp);
        P.car.atStation = false; P.car.spot = P.car.home;
        P.car.parked = P.car.home ? tr.addParked(P.car.home.x, P.car.home.z, P.car.home.yaw, P.car.colour, P.car.body, P) : null;
      }
      P.loc = 'home'; P.at = P.home;
      this.planDay(P, L, simMs); this.placeNow(P, simMs);
    }
    this.recount();
  }
  parkAtStation(P) {
    if (!P.car) return;
    const sp = this.traffic.findParking(this.station.x, this.station.z);
    if (!sp) return;
    if (P.car.parked) this.traffic.removeParked(P.car.parked);
    if (sp.bay) { sp.bay.car = this.traffic.addParked(sp.x, sp.z, sp.yaw, P.car.colour, P.car.body, P); P.car.parked = sp.bay.car; }
    else P.car.parked = this.traffic.addParked(sp.x, sp.z, sp.yaw, P.car.colour, P.car.body, P);
    P.car.spot = sp; P.car.atStation = true;
  }

  // ------------------------------------------------------------------ main update
  update(dt, simMs, L) {
    this.now = simMs; this.L = L;
    // new day plans are generated lazily per person (event at ~03:00)
    let n = 0;
    while (this.q.size && this.q.peekKey() <= simMs && n++ < 400) {
      const t = this.q.peekKey(); const P = this.q.pop();
      if (P.nextEvt !== t) continue; // stale
      this.event(P, simMs);
    }
    this.stepPeds(dt);
    this.ambient(L, dt);
    if (!this._recT || simMs - this._recT > MIN) { this._recT = simMs; this.recount(); }
  }

  event(P, now) {
    if (P.loc === 'transit' || P.loc === 'platform' || P.loc === 'stop') { this.schedule(P, now + 2 * MIN); return; }
    if (P.pi >= P.plan.length) {
      // new day
      const L = ukLocal(now + 2 * 3600e3);
      if (P.loc === 'away') { this.schedule(P, now + 30 * MIN); return; }
      this.planDay(P, ukLocal(now), now);
      return;
    }
    const it = P.plan[P.pi++];
    if (it.fromOut) { if (P.loc === 'away') this.returnFromOut(P); else this.nextItem(P, now); return; }
    if (it.fromLondon) { if (P.loc === 'away') P.waitingReturn = true; else this.nextItem(P, now); return; } // trains bring them home
    if (P.loc === 'away') { this.schedule(P, now + 10 * MIN); P.pi--; return; }
    this.startTrip(P, it, now);
  }
  schedule(P, t) { P.nextEvt = t; this.q.push(t, P); }
  nextItem(P, now) {
    if (P.pi < P.plan.length) this.schedule(P, Math.max(now + MIN * 0.5, P.plan[P.pi].t));
    else { const L = ukLocal(now); this.schedule(P, L.dayStartUtc + (24 + 3 + this.R() * 1.5) * 60 * MIN); }
  }

  // ------------------------------------------------------------------ trips
  footNodeOf(b) { if (b.fnode === undefined) { const n = this.net.footNode(b.cx, b.cz); b.fnode = n ? n.i : -1; } return b.fnode; }
  carNodeOf(b) { if (b.cnode === undefined) { const n = this.net.carNode(b.cx, b.cz); b.cnode = n ? n.i : -1; } return b.cnode; }

  startTrip(P, it, now) {
    const R = this.R, rain = this.app.wx.cur.rain;
    const from = P.at || P.home;
    P.act = it.act; P.tripAct = it.act;
    if (P.car?.atStation && it.to === P.home && !it.fromLondon) { /* car stays */ }
    let to = it.to;
    if (to === 'london') return this.tripToStation(P, from, now);
    if (to === 'out') return this.tripOut(P, from, now);
    let target = null, tnode = -1, label = it.act;
    if (to === 'park') { const pk = it.park || this.verulamium; const n = pk.nodes[Math.floor(R() * pk.nodes.length)]; tnode = n.i; target = { cx: n.x, cz: n.z, park: pk }; P.parkWalk = pk; P.dog = !!it.dog; }
    else if (to === 'market') { const n = this.marketNodes[Math.floor(R() * this.marketNodes.length)]; tnode = n.i; target = { cx: n.x, cz: n.z, market: true }; }
    else { target = to; tnode = this.footNodeOf(to); }
    const d = Math.hypot(target.cx - from.cx, target.cz - from.cz);
    // mode choice
    let mode = 'walk';
    const kid = P.age < 11;
    const carOK = P.hasCar && P.car && P.car.parked && !P.car.atStation && from === P.home || (P.hasCar && P.car?.parked && P.car.spot && Math.hypot(P.car.spot.x - from.cx, P.car.spot.z - from.cz) < 400);
    if (to === 'park' || to === 'market') mode = d > 2200 && carOK ? 'car' : 'walk';
    else if (kid) mode = d > 1400 && R() < 0.6 ? 'car' : 'walk';
    else if (d < 900) mode = carOK && (rain > 0.4 || P.age > 75) && R() < 0.3 ? 'car' : 'walk';
    else if (d < 2000) mode = carOK && R() < 0.45 + rain * 0.3 ? 'car' : R() < 0.08 && rain < 0.2 && P.age < 60 ? 'bike' : 'walk';
    else mode = carOK ? 'car' : P.age < 60 && R() < 0.15 && rain < 0.2 ? 'bike' : 'bus';
    if (it.evening && /pub/i.test(label)) mode = d > 1800 && R() < 0.3 ? 'taxi' : 'walk';
    if (it.act.startsWith('Walking home from the pub') && d > 1800) mode = R() < 0.6 ? 'taxi' : 'walk';
    if (it.escort && kid && P.hh.members.find((m) => m.adult && (m.role !== 'commuter' || m.role === 'carer'))) P.escort = true;
    P.mode = mode;
    P.dest = target;
    const arrive = () => this.arrive(P, to === 'park' || to === 'market' ? null : to, it, now);
    if (mode === 'car') return this.driveTo(P, from, target, arrive);
    if (mode === 'taxi') return this.taxiTo(P, from, target, arrive);
    if (mode === 'bus') return this.busTo(P, from, target, tnode, arrive) || this.walkTo(P, from, tnode, target, arrive);
    if (mode === 'bike') return this.bikeTo(P, from, target, arrive);
    return this.walkTo(P, from, tnode, target, arrive, to === 'park' ? it.park : null);
  }
  leave(P) {
    if (P.wander) { P.wander = null; if (P.agent && P.agent.alive && P.agent.P === P) P.agent.alive = false; }
    if (P.at && P.at !== P.home) P.at.occ = Math.max(0, (P.at.occ || 0) - 1);
    P.loc = 'transit'; P.at = null;
  }
  arrive(P, b, it) {
    P.loc = b ? (b === P.home ? 'home' : 'place') : 'place';
    P.at = b || { cx: P.dest?.cx ?? P.home.cx, cz: P.dest?.cz ?? P.home.cz, outdoor: true, cat: 'outdoor' };
    if (b && b !== P.home) b.occ = (b.occ || 0) + 1;
    const dog = P.dog;
    P.mode = null; P.agent = null; P.dog = false;
    if (!b && P.dest && (P.dest.market || P.dest.park)) this.wanderPed(P, P.dest.market ? this.marketNodes : P.dest.park.nodes, P.at.cx, P.at.cz, dog);
    this.nextItem(P, this.now);
  }
  // linger at the market or stroll round the park until the next thing in the day
  wanderPed(P, nodes, x, z, dog) {
    const start = this.net.footNode(x, z); if (!start || !nodes.length) return;
    const pick = (fromI) => {
      for (let k = 0; k < 6; k++) {
        const t = nodes[Math.floor(this.R() * nodes.length)]; if (t.i === fromI) continue;
        const p = this.net.footPath(fromI, t.i); if (p && p.length && p.length < 60) return { p, t };
      }
      return null;
    };
    let cur = pick(start.i); if (!cur) return;
    const token = {}; P.wander = token;
    const a = this.spawnPed(P, cur.p, { cx: x, cz: z }, null);
    if (!a) return;
    a.dog = !!dog; a.speed *= 0.75;
    const again = () => {
      if (P.wander !== token || P.loc !== 'place') return;
      const nx = pick(cur.t.i); if (!nx) return;
      cur = nx; a.alive = true; a.path = nx.p; a.pi = 0; a.s = 0; a.state = 'idle'; a.wait = 6 + this.R() * (P.dest?.market ? 70 : 20); P.agent = a;
    };
    a.done = again;
  }

  walkTo(P, from, tnode, target, done, park) {
    const fnode = this.footNodeOf(from);
    if (fnode < 0 || tnode < 0) { this.leave(P); return this.teleport(P, 8, done, 'nonode'); }
    let path = this.footRoute(fnode, tnode, !target.park && !target.market && target !== P.home);
    if (!path) { this.leave(P); return this.teleport(P, 10, done, 'nopath'); }
    // a stroll round the park: add a loop to another node in the park
    if (park && park.nodes.length > 2) {
      const n2 = park.nodes[Math.floor(this.R() * park.nodes.length)];
      const loop = this.net.footPath(tnode, n2.i);
      if (loop && loop.length < 80) path = path.concat(loop);
    }
    this.leave(P);
    const a = this.spawnPed(P, path, from, target, () => { if (park) this.parkLinger(P, done); else done(); });
    if (!a) return this.teleport(P, 8, done, 'spawnfail');
    // escorted children walk with a parent agent alongside
    if (P.escort) {
      const parent = P.hh.members.find((m) => m.adult && m.loc === 'home');
      if (parent) { const pa = this.spawnPed(null, path, from, target, null, parent.look); if (pa) { pa.ghostPerson = parent; pa.speed = a.speed; pa.side = a.side; pa.lat = a.lat + 0.6; } }
      P.escort = false;
    }
    if (P.dog) a.dog = true;
    return true;
  }
  parkLinger(P, done) { P.loc = 'place'; P.act = P.act.replace('Walk in', 'Enjoying'); this.later(5 * MIN + this.R() * 20 * MIN, () => { P.loc = 'transit'; done(); }); }
  footRoute(a, b, rootAtB) {
    // trees are rooted at popular places; path from home -> place uses tree(place); reverse for return
    if (rootAtB) return this.net.footPath(a, b);
    const p = this.net.footPath(b, a);
    if (!p) return null;
    return p.reverse().map((x) => ({ e: x.e, dir: 1 - x.dir }));
  }
  teleport(P, mins, done, why = '?') {
    this.dbg = this.dbg || {}; this.dbg[why] = (this.dbg[why] || 0) + 1;
    P.loc = 'transit'; this.later(mins * MIN, done); return true;
  }
  later(ms, fn) { const t = this.now + ms; this.timers = this.timers || new MinHeap(); this.timers.push(t, fn); }

  driveTo(P, from, target, done, opts = {}) {
    const car = P.car; const net = this.net;
    const startSpot = car.spot || car.home;
    let snode = -1;
    if (startSpot && startSpot.e) snode = (this.R() < 0.5 ? startSpot.e.a : startSpot.e.b);
    if (snode < 0 || !net.nodes[snode].out.length) { const n = net.carNode(from.cx, from.cz); snode = n ? n.i : -1; }
    let tnode = opts.exit ? opts.exit.N.i : (target.cnode !== undefined ? target.cnode : this.carNodeOf(target));
    if (snode < 0 || tnode < 0) { this.leave(P); return this.teleport(P, 12, done); }
    let path = target === P.home ? this.carRouteFrom(snode, tnode) : net.carPath(snode, tnode);
    if (!path || !path.length) { this.leave(P); return this.teleport(P, 12, done); }
    this.leave(P);
    if (car.parked) { this.traffic.removeParked(car.parked); car.parked = null; }
    if (car.spot && car.spot.bay) car.spot.bay.car = null;
    if (car.spot && car.spot !== car.home && !car.spot.bay) this.traffic.freeKerb(car.spot);
    car.atStation = false;
    // destination parking
    let park = null;
    if (opts.exit) park = null;
    else if (target === P.home && car.home) park = car.home;
    else park = this.traffic.findParking(target.cx, target.cz);
    let endS;
    const last = path[path.length - 1];
    if (park && park.e && park.e === last.e) endS = park.side === last.dir ? (last.dir === 0 ? park.along ?? last.e.len / 2 : last.e.len - (park.along ?? last.e.len / 2)) : last.e.len - 3;
    const v = this.traffic.spawn({ path, body: car.body, colour: car.colour, person: P, endS: endS ?? Math.max(2, last.e.len - 4), force: true, label: P.first + ' ' + P.last });
    if (!v) { return this.teleport(P, 10, done); }
    P.agent = v; P.mode = 'car';
    v.onArrive = () => {
      P.agent = null;
      if (park) {
        if (park.bay) { park.bay.car = this.traffic.addParked(park.x, park.z, park.yaw, car.colour, car.body, P); car.parked = park.bay.car; }
        else car.parked = this.traffic.addParked(park.x, park.z, park.yaw, car.colour, car.body, P);
        car.spot = park;
      }
      done();
    };
    return true;
  }
  carRouteFrom(s, t) {
    // trips towards homes/exits: forward tree rooted at the (popular) origin
    return this.net.carPathFrom(s, t) || this.net.carAstar(s, t);
  }
  taxiTo(P, from, target, done) {
    const s = this.net.carNode(from.cx, from.cz), t = this.carNodeOf(target);
    if (!s || t < 0) { this.leave(P); return this.teleport(P, 10, done); }
    const path = target === P.home ? this.carRouteFrom(s.i, t) : this.net.carPath(s.i, t);
    if (!path || !path.length) { this.leave(P); return this.teleport(P, 10, done); }
    this.leave(P);
    const v = this.traffic.spawn({ path, body: BODY.taxi, colour: this.R() < 0.6 ? '#1a1a1a' : '#e9e9e6', person: P, force: true, label: 'Taxi · ' + P.first + ' ' + P.last, kind: 'taxi' });
    if (!v) return this.teleport(P, 10, done);
    P.agent = v; P.mode = 'taxi';
    v.onArrive = () => { P.agent = null; done(); };
    return true;
  }
  bikeTo(P, from, target, done) {
    const s = this.net.carNode(from.cx, from.cz), t = this.carNodeOf(target);
    if (!s || t < 0) return this.walkTo(P, from, this.footNodeOf(target), target, done);
    const path = target === P.home ? this.carRouteFrom(s.i, t) : this.net.carPath(s.i, t);
    if (!path || !path.length) return this.walkTo(P, from, this.footNodeOf(target), target, done);
    this.leave(P);
    const v = this.traffic.spawn({ path, body: BODY.bike, colour: P.look.coat, person: P, force: true, label: P.first + ' ' + P.last + ' (cycling)' });
    if (!v) return this.teleport(P, 10, done);
    P.agent = v; P.mode = 'bike';
    v.onArrive = () => { P.agent = null; done(); };
    return true;
  }
  busTo(P, from, target, tnode, done) {
    // find a line with a stop near origin and a later stop near destination
    let best = null, bc = 1e9;
    for (const bl of this.transit.busLines) {
      let ia = -1, da = 1e9, ib = -1, db = 1e9;
      bl.stops.forEach((s, i) => { const d1 = Math.hypot(s.x - from.cx, s.z - from.cz); if (d1 < da) { da = d1; ia = i; } });
      bl.stops.forEach((s, i) => { const d2 = Math.hypot(s.x - target.cx, s.z - target.cz); if (i > ia && d2 < db) { db = d2; ib = i; } });
      if (ia < 0 || ib < 0 || da > 600 || db > 600) continue;
      const c = da + db;
      if (c < bc) { bc = c; best = { bl, a: bl.stops[ia], b: bl.stops[ib] }; }
    }
    if (!best) return false;
    const stopNode = this.net.footNode(best.a.x, best.a.z);
    if (!stopNode) return false;
    P.busPlan = { line: best.bl, a: best.a, b: best.b, target, tnode, done };
    return this.walkTo(P, from, stopNode.i, { cx: best.a.x, cz: best.a.z, stop: true }, () => {
      P.loc = 'stop'; P.act = 'Waiting for the ' + best.bl.ref + ' bus';
      const ag = this.standPed(P, best.a.x + (this.R() - 0.5) * 3, best.a.z + (this.R() - 0.5) * 3);
      best.a.waiting.push(P);
      P.busWaitSince = this.now;
    });
  }
  busAtStop(v, stop) {
    const now = this.now;
    // alight
    const stay = [];
    for (const P of v.pax || []) {
      if (P.busPlan && P.busPlan.b === stop) {
        const bp = P.busPlan; P.busPlan = null; P.loc = 'transit';
        const f = { cx: stop.x, cz: stop.z };
        this.walkTo(P, f, bp.tnode, bp.target, bp.done);
      } else stay.push(P);
    }
    v.pax = stay;
    if (v.ghostPax > 0 && this.R() < 0.5) { v.ghostPax--; this.ghostWalk(stop.x, stop.z, 120); }
    // board
    const rest = [];
    for (const P of stop.waiting) {
      if (P.busPlan && P.busPlan.line === v.route) { this.removeStand(P); P.loc = 'transit'; P.act = 'On the ' + v.route.ref + ' bus to ' + v.route.dest; P.agent = v; v.pax.push(P); }
      else if (now - P.busWaitSince > 50 * MIN) { this.removeStand(P); P.loc = 'transit'; const bp = P.busPlan; P.busPlan = null; this.walkTo(P, { cx: stop.x, cz: stop.z }, bp.tnode, bp.target, bp.done); }
      else rest.push(P);
    }
    stop.waiting = rest;
  }

  tripToStation(P, from, now) {
    const st = this.station; const d = Math.hypot(st.x - from.cx, st.z - from.cz);
    const target = { cx: st.x, cz: st.z };
    const onPlatform = () => {
      P.loc = 'platform'; P.act = 'Waiting on platform 1 for a London train'; P.agent = null;
      const sp = this.platSpots.south[Math.floor(this.R() * this.platSpots.south.length)];
      this.standPed(P, sp[0] + (this.R() - 0.5) * 2.5, sp[1] + (this.R() - 0.5) * 2.5, true);
      this.platform.south.push(P);
    };
    const carOK = P.hasCar && P.car?.parked && d > 1300 && this.R() < 0.55;
    if (carOK) {
      return this.driveTo(P, from, target, () => this.walkTo(P, { cx: P.car.spot?.x ?? st.x, cz: P.car.spot?.z ?? st.z }, st.node.i, target, onPlatform), {}) && (P.car.atStationPending = true);
    }
    if (d > 2600 && this.busTo(P, from, target, st.node.i, onPlatform)) return true;
    if (d > 1500 && P.age < 55 && this.R() < 0.12) return this.bikeTo(P, from, target, onPlatform);
    return this.walkTo(P, from, st.node.i, target, onPlatform);
  }
  tripOut(P, from, now) {
    const ex = this.traffic.randomExit(this.R, true);
    const done = () => { P.loc = 'away'; P.at = null; P.act = P.act.replace('Driving to', 'At').replace('Off to the', 'At the'); this.nextItem(P, this.now); };
    if (!ex || !P.hasCar || !P.car?.parked) {
      if (P.role === 'student') { // bus to Hatfield
        const st = { cx: this.world.maxX - 50, cz: 0 };
        return this.teleport(P, 25, done);
      }
      return this.teleport(P, 20, done);
    }
    P.exit = ex;
    return this.driveTo(P, from, { cx: ex.N.x, cz: ex.N.z }, () => { if (P.car.parked) { this.traffic.removeParked(P.car.parked); P.car.parked = null; } done(); }, { exit: ex });
  }
  // event for 'fromOut' items: drive back in from the edge of town
  returnFromOut(P) {
    const ex = P.exit || this.traffic.randomExit(this.R, false);
    const done = () => this.arrive(P, P.home);
    if (!ex || !P.car) { P.loc = 'transit'; return this.teleport(P, 5, done); }
    const ent = this.traffic.exits.filter((e) => e.out).sort((a, b) => Math.hypot(a.N.x - ex.N.x, a.N.z - ex.N.z) - Math.hypot(b.N.x - ex.N.x, b.N.z - ex.N.z))[0];
    if (!ent) return this.teleport(P, 5, done);
    const hn = this.carNodeOf(P.home);
    const path = this.carRouteFrom(ent.N.i, hn);
    if (!path || !path.length) return this.teleport(P, 5, done);
    P.loc = 'transit'; P.act = 'Driving home';
    const car = P.car; const park = car.home;
    const v = this.traffic.spawn({ path, body: car.body, colour: car.colour, person: P, force: true, label: P.first + ' ' + P.last });
    if (!v) return this.teleport(P, 5, done);
    P.agent = v;
    v.onArrive = () => { P.agent = null; if (park) { car.parked = this.traffic.addParked(park.x, park.z, park.yaw, car.colour, car.body, P); car.spot = park; } done(); };
    return true;
  }

  trainAtStation(tr) {
    if (tr.kind === 'abbey' || tr.kind === 'freight' || !tr.stopping) return;
    const now = this.now;
    if (tr.south && tr.term !== 'end') {
      // board
      let n = 0;
      for (const P of this.platform.south) { this.removeStand(P); P.loc = 'away'; P.at = null; P.act = 'Working in London'; P.agent = null; P.inLondon = true; this.awayLondon.push(P); n++; this.nextItem(P, now); }
      this.platform.south = [];
      tr.boardedN = n;
    }
    if (!tr.south) {
      // alight: commuters whose working day is over
      const rest = []; let n = 0;
      for (const P of this.awayLondon) {
        if (P.waitingReturn && P.returnAt <= now && n < 260) {
          n++; P.waitingReturn = false; P.loc = 'transit'; P.inLondon = false;
          const sp = this.platSpots.north[Math.floor(this.R() * this.platSpots.north.length)];
          const from = { cx: sp[0], cz: sp[1] };
          this.homeFromStation(P, from);
        } else rest.push(P);
      }
      this.awayLondon = rest;
      // day trippers & others
      const g = Math.round((this.L.h > 9 && this.L.h < 20 ? 6 : 2) * (this.R() + 0.5));
      for (let i = 0; i < g; i++) { const sp = this.platSpots.north[Math.floor(this.R() * this.platSpots.north.length)]; this.ghostWalk(sp[0], sp[1], 900); }
      tr.alightN = n;
    }
  }
  homeFromStation(P, from) {
    const done = () => this.arrive(P, P.home);
    P.act = 'Walking home from the station';
    if (P.car && P.car.spot && Math.hypot(P.car.spot.x - from.cx, P.car.spot.z - from.cz) < 500 && P.car.parked) {
      P.act = 'Driving home from the station';
      return this.walkTo(P, from, this.net.footNode(P.car.spot.x, P.car.spot.z).i, { cx: P.car.spot.x, cz: P.car.spot.z }, () => this.driveTo(P, { cx: P.car.spot.x, cz: P.car.spot.z }, P.home, done));
    }
    const d = Math.hypot(P.home.cx - from.cx, P.home.cz - from.cz);
    if (d > 2600 && this.busTo(P, from, P.home, this.footNodeOf(P.home), done)) return;
    this.walkTo(P, from, this.footNodeOf(P.home), P.home, done);
  }

  // ------------------------------------------------------------------ pedestrians
  spawnPed(P, path, from, target, done, look) {
    if (!path || !path.length) return null;
    const a = this.pedPool.pop() || {};
    a.P = P; a.path = path; a.pi = 0; a.s = 0; a.done = done; a.state = 'walk';
    a.look = look || P?.look || this.randomLook();
    const age = P ? P.age : 40;
    a.speed = (age < 10 ? 1.15 : age > 75 ? 0.95 : 1.35) * (0.9 + this.R() * 0.2);
    a.side = this.R() < 0.5 ? 1 : -1; a.lat = 0.6 + this.R() * 0.8;
    a.x = from.cx; a.z = from.cz; a.y = this.world.heightAt(a.x, a.z); a.yaw = 0; a.phase = this.R() * 10; a.wait = 0;
    a.umbrella = this.app.wx.cur.rain > 0.15 && this.R() < 0.75 ? 1 : 0;
    a.dog = false; a.ghostPerson = null; a.alive = true; a.stand = false; a.fade = 0; a.ghost = false;
    if (P) P.agent = a;
    this.peds.push(a);
    return a;
  }
  randomLook() {
    const R = this.R; return { coat: R.pick(COATS), legs: R.pick(LEGS), skin: R.pick(SKIN), hair: R.pick(HAIR), h: 0.93 + R() * 0.12, hat: R() < 0.1 };
  }
  standPed(P, x, z, platform) {
    const a = this.pedPool.pop() || {};
    a.P = P; a.path = null; a.state = 'stand'; a.look = P?.look || this.randomLook(); a.x = x; a.z = z;
    a.y = platform ? this.app.rails.heightAt(x, z) + 0.95 + 0.42 : this.world.heightAt(x, z);
    a.yaw = this.R() * 6.28; a.phase = this.R() * 10; a.umbrella = this.app.wx.cur.rain > 0.2 && !platform ? 1 : 0; a.dog = false; a.alive = true; a.stand = true; a.speed = 0; a.fade = 0;
    if (P) { P.agent = a; P.standAgent = a; }
    this.peds.push(a);
    return a;
  }
  removeStand(P) { if (P.standAgent) { P.standAgent.alive = false; P.standAgent = null; } }
  ghostWalk(x, z, maxD) {
    // anonymous passer-by heading somewhere nearby (visitors, shoppers)
    const n = this.net.footNode(x, z); if (!n) return;
    const cand = this.net.nodeGrid.query(x, z, maxD).filter((m) => m.fadj.length && this.net.footComp[m.i] === this.net.mainFoot);
    if (!cand.length) return;
    const t = cand[Math.floor(this.R() * cand.length)];
    const path = this.net.footPath(n.i, t.i) || (this.net.footPath(t.i, n.i) || []).reverse().map((p) => ({ e: p.e, dir: 1 - p.dir }));
    if (path && path.length) this.spawnPed(null, path, { cx: x, cz: z }, null, null);
  }
  stepPeds(dt) {
    const net = this.net, tr = this.traffic, w = this.world;
    const o = [0, 0, 0, 0];
    let walking = 0;
    for (const a of this.peds) {
      if (!a.alive) continue;
      if (a.state === 'stand') continue;
      if (a.state === 'idle') { a.wait -= dt; if (a.wait > 0) continue; a.state = 'walk'; }
      if (a.state === 'wait') {
        const N = a.waitNode;
        if (tr.pedWalk(N) || (a.wait += dt) > 75) { a.state = 'walk'; a.wait = 0; } else continue;
      }
      walking++;
      a.s += a.speed * dt;
      a.phase += a.speed * dt * 1.35;
      let seg = a.path[a.pi];
      while (a.s > seg.e.len) {
        a.s -= seg.e.len; a.pi++;
        if (a.pi >= a.path.length) break;
        const N = net.nodes[seg.dir === 0 ? seg.e.b : seg.e.a];
        const nxt = a.path[a.pi];
        // crossing a road at a signalised junction: wait for the green man
        if (N.sig && !seg.e.car && !nxt.e.car && !tr.pedWalk(N)) { a.state = 'wait'; a.waitNode = N; a.s = 0; N.sig.pedReq = 1; seg = nxt; break; }
        if (N.ctrl === 5 || (N.cdeg >= 2 && !seg.e.car && !nxt.e.car)) N.pedUntil = tr.t + 3.5;
        seg = nxt;
      }
      if (a.pi >= a.path.length) {
        a.alive = false;
        if (a.P && a.P.agent === a) a.P.agent = null;
        if (a.done) a.done();
        continue;
      }
      if (a.state === 'wait') continue;
      const e = seg.e;
      net.posOn(e, seg.dir, Math.min(a.s, e.len), o);
      const off = e.car ? (e.width / 2 + (e.pave ? 1.0 : 0.4)) * a.side : (a.lat - 1) * 0.6 * a.side;
      const x = o[0] + o[3] * off, z = o[1] - o[2] * off;
      a.x = x; a.z = z;
      const along = seg.dir === 0 ? a.s : e.len - a.s;
      a.y = e.hf ? e.hf(x, z, along) + (e.car && e.pave ? 0.2 : 0.08) : w.heightAt(x, z);
      const yaw = Math.atan2(-o[3], o[2]);
      let d = yaw - a.yaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      a.yaw += d * Math.min(1, dt * 6);
    }
    // timers
    if (this.timers) while (this.timers.size && this.timers.peekKey() <= this.now) this.timers.pop()();
    // compact
    if (this.peds.length > 64 && (this._pc = (this._pc || 0) + 1) % 30 === 0) {
      const alive = []; for (const a of this.peds) { if (a.alive) alive.push(a); else if (this.pedPool.length < 2000) this.pedPool.push(a); }
      this.peds = alive;
    }
    this.footfall = clamp(walking / 400, 0.05, 1.5);
  }

  // ------------------------------------------------------------------ ambient extras
  ambient(L, dtSim) {
    // through-traffic and delivery vans so main roads carry realistic volumes
    const h = L.minOfDay / 60, wd = L.dow >= 1 && L.dow <= 5;
    const prof = (wd ? 0.25 + 1.0 * Math.exp(-((h - 8.1) ** 2) / 0.8) + 0.95 * Math.exp(-((h - 17.4) ** 2) / 1.4) + 0.55 * Math.exp(-((h - 13) ** 2) / 10) : 0.25 + 0.6 * Math.exp(-((h - 13.5) ** 2) / 12)) * (h < 6 || h > 23 ? 0.15 : 1);
    this.throughRate = prof * 8; // vehicles per sim-minute
    this._thr = (this._thr || 0) + this.throughRate * dtSim / 60;
    let guard = 0;
    while (this._thr >= 1 && guard++ < 6) {
      this._thr -= 1;
      const a = this.traffic.randomExit(this.R, false), b = this.traffic.randomExit(this.R, true);
      if (!a || !b || a === b) continue;
      const path = this.net.carPath(a.N.i, b.N.i);
      if (!path || path.length < 3) continue;
      const van = this.R() < 0.16, lorry = !van && this.R() < 0.03;
      this.traffic.spawn({ path, body: lorry ? BODY.lorry : van ? BODY.van : this.R() < 0.3 ? BODY.suv : this.R() < 0.5 ? BODY.saloon : BODY.hatch, colour: van ? (this.R() < 0.7 ? '#e9e9e6' : this.traffic.carColour()) : undefined, label: lorry ? 'HGV passing through' : van ? 'Delivery van' : 'Through traffic', kind: 'through', ghost: true });
    }
    // visitors & day-trippers in the town centre (St Albans draws shoppers from all over Herts)
    this._amb = (this._amb || 0) + dtSim; if (this._amb < 1) return; this._amb = 0;
    // people chatting & smoking outside busy pubs in the evening
    if ((this._pubT = (this._pubT || 0) + 1) > 20) {
      this._pubT = 0;
      for (const pub of this.pubs) {
        const want = h > 17 || h < 0.5 ? Math.min(8, Math.floor((pub.occ || 0) / 5)) : 0;
        pub.out = (pub.out || []).filter((a) => a.alive);
        if (pub.out.length < want) {
          if (!pub.door) { const ne = this.net.nearestEdge(pub.cx, pub.cz, (e) => e.car || e.foot, 80); if (ne) { const o = [0, 0, 0, 0]; this.net.posOn(ne.e, 0, ne.along, o); const dx = pub.cx - o[0], dz = pub.cz - o[1], L2 = Math.hypot(dx, dz) || 1; pub.door = [o[0] + dx / L2 * Math.min(L2 - 1, ne.e.width / 2 + 1.6), o[1] + dz / L2 * Math.min(L2 - 1, ne.e.width / 2 + 1.6)]; } else pub.door = [pub.cx, pub.cz]; }
          const grp = Math.min(3, want - pub.out.length);
          const gx = pub.door[0] + (this.R() - 0.5) * 4, gz = pub.door[1] + (this.R() - 0.5) * 4;
          for (let i = 0; i < grp; i++) { const ang = i / grp * 6.28; const a = this.standPed(null, gx + Math.cos(ang) * 0.7, gz + Math.sin(ang) * 0.7); a.yaw = Math.PI - ang; pub.out.push(a); }
        } else if (pub.out.length > want) { const a = pub.out.pop(); a.alive = false; }
      }
    }
    if (!this.centreNodes) {
      this.centreNodes = this.net.nodes.filter((n) => n.fadj.length && this.net.footComp[n.i] === this.net.mainFoot && Math.hypot(n.x - 120, n.z + 60) < 520);
      const R = this.R; this.attract = []; for (let i = 0; i < 40 && this.centreNodes.length; i++) this.attract.push(this.centreNodes[Math.floor(R() * this.centreNodes.length)]);
      for (const n of this.marketNodes) this.attract.push(n);
    }
    const sat = L.dow === 6, sun = L.dow === 0, mkt = (L.dow === 3 || sat) && h > 8 && h < 16.5;
    let target = (sun ? 120 : sat ? 380 : 170) * Math.exp(-((h - 13) ** 2) / 9) + (mkt ? 220 : 0);
    if ((L.dow === 5 || sat) && h > 18.5 && h < 23.5) target += 160;
    if (h < 7 || h > 23.8) target = 0;
    target *= 1 - this.app.wx.cur.rain * 0.5;
    this.ghostCount = this.peds.reduce((n, a) => n + (a.alive && !a.P && a.ghost ? 1 : 0), 0);
    let k = 0;
    while (this.ghostCount < target && k++ < 4 && this.attract.length) {
      const s = this.centreNodes[Math.floor(this.R() * this.centreNodes.length)];
      const t = this.attract[Math.floor(this.R() * this.attract.length)];
      const path = this.net.footPath(s.i, t.i);
      if (path && path.length) { const a = this.spawnPed(null, path, { cx: s.x, cz: s.z }, null); if (a) { a.ghost = true; if (mkt && this.R() < 0.4) a.speed *= 0.8; } this.ghostCount++; }
    }
  }

  // ------------------------------------------------------------------ occupancy, lights, statistics
  recount() {
    const L = this.L || ukLocal(this.app.simMs);
    const B = this.B.list;
    const awake = new Uint16Array(B.length), home = new Uint16Array(B.length);
    const st = { total: this.persons.length, home: 0, work: 0, school: 0, london: 0, away: 0, travelling: 0, pub: 0, shops: 0, asleep: 0, walking: 0, driving: 0, cycling: 0, bus: 0, platform: 0, park: 0 };
    const m = L.minOfDay / 60;
    for (const P of this.persons) {
      if (P.loc === 'home') { st.home++; const sl = P.bed > P.wake ? (m >= P.bed || m < P.wake) : (m >= P.bed && m < P.wake); if (sl) st.asleep++; else awake[P.home.id]++; home[P.home.id]++; }
      else if (P.loc === 'away') { if (P.inLondon) st.london++; else st.away++; }
      else if (P.loc === 'place') {
        const c = P.at?.cat; if (c === 'school') st.school++; else if (c === 'pub' || c === 'food') st.pub++; else if (c === 'shop' || c === 'bigshop') st.shops++; else st.work++;
        if (c === 'outdoor') st.park++;
      } else if (P.loc === 'platform') st.platform++;
      else { st.travelling++; if (P.mode === 'car' || P.mode === 'taxi') st.driving++; else if (P.mode === 'bike') st.cycling++; else if (P.agent && P.agent.route) st.bus++; else st.walking++; }
    }
    st.london = this.awayLondon.length;
    this.stats = st;
    // lights into the building data texture
    const env = this.app.env.state || { night: 0 };
    const dark = clamp(env.night * 1.2 + (this.app.wx.cur.overcast > 0.8 ? 0.25 : 0) + (env.alt < 8 ? 0.3 : 0), 0, 1);
    const data = this.app.bdata; const h = m;
    const wd = L.dow >= 1 && L.dow <= 5;
    const xmas = (L.mo === 10 && L.d >= 20) || L.mo === 11 || (L.mo === 0 && L.d <= 6);
    const shopOpen = (L.dow === 0 ? h >= 10 && h < 16 : h >= 9 && h < 17.5) ? 1 : 0;
    const shopLit = (L.dow === 0 ? h >= 9.5 && h < 16.5 : h >= 8.3 && h < 18.5) ? 1 : (h >= 18.5 && h < 22 ? 0.35 : 0.12);
    for (let i = 0; i < B.length; i++) {
      const b = B[i]; let r = 0, g = 0, bl = 0, a = 0;
      const hs = hash01(i * 17 + 3);
      if (b.cat === 'house' || b.cat === 'flats') {
        const aw = awake[i], hm = home[i];
        if (aw > 0) r = dark * clamp(0.22 + 0.16 * aw, 0, 0.8) + (1 - dark) * 0.05;
        else if (hm > 0) r = dark * 0.05;
        else r = dark * (hs < 0.08 ? 0.15 : 0);
        if (aw > 0 && h > 19 && h < 23.5) bl = 0.35;
        if (xmas && hs < 0.45) a = 1;
      } else if (b.cat === 'shop' || b.cat === 'bigshop') {
        g = shopLit * (0.6 + 0.4 * hs) * (dark > 0.1 || shopOpen ? 1 : 0.4);
        r = dark * (home[i] > 0 ? 0.4 : 0.06); // flats above
        if (xmas) a = 1;
      } else if (b.cat === 'pub') {
        const open = h >= 11 && h < (L.dow >= 5 ? 24 : 23) ? 1 : 0;
        g = open; r = open * 0.8 * (0.4 + dark * 0.6); a = xmas ? 1 : 0;
      } else if (b.cat === 'food') {
        const open = (h >= 8 && h < 22.5) ? 1 : 0; g = open; r = open * 0.6;
      } else if (b.cat === 'office' || b.cat === 'civic' || b.cat === 'school' || b.cat === 'industrial' || b.cat === 'station' || b.cat === 'hotel') {
        const occ = b.occ || 0;
        r = clamp(occ / Math.max(3, b.area * b.levels / 60), 0, 1) * 0.9 + (b.cat === 'station' || b.cat === 'hotel' ? 0.5 : 0);
        if (wd && h > 7.5 && h < 18.5 && occ > 0) r = Math.max(r, 0.35);
        if (b.cat === 'hotel') r = Math.max(r, dark * 0.45);
      } else if (b.cat === 'church' || b.cat === 'cathedral') {
        r = (L.dow === 0 && h > 9 && h < 12) || (h > 16 && h < 18.5) ? 0.6 : 0.05;
      }
      data[i * 4] = Math.round(clamp(r, 0, 1) * 255); data[i * 4 + 1] = Math.round(clamp(g, 0, 1) * 255); data[i * 4 + 2] = Math.round(bl * 255); data[i * 4 + 3] = a * 255;
    }
    this.app.btex.needsUpdate = true;
    // history for sparkline
    this.history.push({ t: this.now, out: st.travelling + st.platform, cars: this.traffic.stats.moving, home: st.home });
    if (this.history.length > 24 * 60) this.history.shift();
  }
}
