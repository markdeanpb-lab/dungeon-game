// Stochastic English weather: Markov regimes, diurnal temperature, wetness, frost, wind.
import { rng, clamp, lerp, smooth } from './util.js';

// monthly climatology for Hertfordshire (Rothamsted-ish): mean max, mean min, rain-day prob, fog prob
const CLIM = [
  [7.6, 1.6, 0.52, 0.12], [8.3, 1.4, 0.45, 0.1], [11.2, 2.9, 0.43, 0.08], [14.2, 4.3, 0.42, 0.05], [17.6, 7.1, 0.41, 0.04], [20.6, 10.0, 0.37, 0.03],
  [22.9, 12.2, 0.36, 0.03], [22.5, 12.0, 0.38, 0.04], [19.5, 9.8, 0.38, 0.08], [15.3, 7.3, 0.47, 0.12], [10.8, 4.0, 0.52, 0.15], [8.0, 2.0, 0.53, 0.14],
];
export const REGIMES = {
  clear: { cloud: 0.08, overcast: 0, rain: 0, fog: 0, label: 'Clear' },
  fair: { cloud: 0.4, overcast: 0, rain: 0, fog: 0, label: 'Sunny intervals' },
  cloudy: { cloud: 0.75, overcast: 0.35, rain: 0, fog: 0, label: 'Cloudy' },
  overcast: { cloud: 0.95, overcast: 0.85, rain: 0, fog: 0.05, label: 'Overcast' },
  drizzle: { cloud: 1, overcast: 0.95, rain: 0.25, fog: 0.15, label: 'Drizzle' },
  rain: { cloud: 1, overcast: 1, rain: 0.6, fog: 0.1, label: 'Rain' },
  showers: { cloud: 0.8, overcast: 0.55, rain: 0.8, fog: 0, label: 'Heavy showers' },
  fog: { cloud: 0.9, overcast: 0.7, rain: 0, fog: 0.85, label: 'Fog' },
  snow: { cloud: 1, overcast: 1, rain: 0, fog: 0.1, snow: 0.7, label: 'Snow' },
};
const NEXT = {
  clear: { clear: 5, fair: 4, cloudy: 1.5, fog: 0.8 },
  fair: { fair: 5, clear: 2, cloudy: 3, showers: 1 },
  cloudy: { cloudy: 4, fair: 2, overcast: 3, drizzle: 1, showers: 0.6 },
  overcast: { overcast: 5, cloudy: 2, drizzle: 2.2, rain: 1.4 },
  drizzle: { drizzle: 3, overcast: 2.5, rain: 1.5, cloudy: 0.8 },
  rain: { rain: 3.5, drizzle: 2, overcast: 1.5, showers: 0.5 },
  showers: { showers: 2, fair: 2.5, cloudy: 2, rain: 0.5 },
  fog: { fog: 2.5, overcast: 2, cloudy: 1.5, clear: 0.6 },
  snow: { snow: 2.5, overcast: 2, cloudy: 1 },
};

export class Weather {
  constructor(seedMs) {
    const d = new Date(seedMs);
    this.R = rng(Math.floor(seedMs / 86400e3) * 31 + 5);
    this.regime = 'overcast';
    this.forced = null;
    this.cur = { cloud: 0.9, overcast: 0.7, rain: 0, fog: 0.1, wind: 4.5, windDir: -0.8, temp: 7, snow: 0 };
    this.wet = 0.4; this.frost = 0; this.snowCover = 0;
    this.nextChange = 0;
    this.dayOffset = 0;
    this.gust = 0;
    this.windTarget = 4.5; this.dirTarget = -0.8;
    this.history = [];
  }
  pickNext(month) {
    const t = NEXT[this.regime]; const keys = Object.keys(t);
    const w = keys.map((k) => {
      let v = t[k];
      const c = CLIM[month];
      if (k === 'rain' || k === 'drizzle' || k === 'showers') v *= c[2] / 0.45;
      if (k === 'fog') v *= c[3] / 0.08;
      if (k === 'snow') v *= this.cur.temp < 2 ? 1 : 0;
      return v;
    });
    return this.R.weighted(keys, w);
  }
  force(name, snap = true) {
    this.forced = name === 'auto' ? null : name;
    if (!this.forced) return;
    this.regime = this.forced;
    if (snap) { const t = REGIMES[name]; for (const k of ['cloud', 'overcast', 'rain', 'fog']) this.cur[k] = t[k] || 0; this.cur.snow = t.snow || 0; if (t.rain > 0.2) this.wet = Math.max(this.wet, 0.6); if (name === 'snow') this.snowCover = Math.max(this.snowCover, 0.5); }
  }
  // dtMin: sim minutes elapsed; L: local time; sunAlt deg
  update(dtMin, simMin, L, sunAlt) {
    const month = L.mo;
    if (simMin >= this.nextChange && !this.forced) {
      this.regime = this.pickNext(month);
      if (this.regime === 'fog' && (L.h > 11 && L.h < 20)) this.regime = 'overcast';
      if ((this.regime === 'rain' || this.regime === 'drizzle' || this.regime === 'overcast') && this.cur.temp < 0.5 && this.R() < 0.6) this.regime = 'snow';
      this.nextChange = simMin + 40 + this.R() * 160;
      this.windTarget = clamp(3 + this.R.normal() * 2.5 + (this.regime === 'showers' || this.regime === 'rain' ? 3 : 0), 0.5, 14);
      this.dirTarget = -0.8 + this.R.normal() * 0.6; // prevailing south-westerly (blowing towards NE)
      this.dayOffset = lerp(this.dayOffset, this.R.normal() * 2, 0.3);
    }
    const tg = { ...REGIMES[this.regime] };
    // showers: rain comes and goes
    if (this.regime === 'showers') tg.rain *= smooth(0.45, 0.75, Math.sin(simMin / 17) * 0.5 + 0.5);
    // fog burns off as the sun climbs
    if (tg.fog > 0.5) tg.fog *= 1 - smooth(5, 18, sunAlt);
    const k = 1 - Math.exp(-dtMin / 25);
    const c = this.cur;
    for (const key of ['cloud', 'overcast', 'rain', 'fog']) c[key] = lerp(c[key], tg[key] || 0, k);
    c.snow = lerp(c.snow, tg.snow || 0, k);
    c.wind = lerp(c.wind, this.windTarget, 1 - Math.exp(-dtMin / 40));
    c.windDir = lerp(c.windDir, this.dirTarget, 1 - Math.exp(-dtMin / 60));
    // temperature: diurnal cycle, peaks ~14:30
    const [tmax, tmin] = CLIM[month];
    const amp = (tmax - tmin) * (1 - c.overcast * 0.6);
    const mean = (tmax + tmin) / 2 + this.dayOffset - c.rain * 1.2;
    const ph = Math.cos(((L.minOfDay - 14.5 * 60) / 1440) * Math.PI * 2);
    const tgt = mean + amp * 0.5 * ph;
    c.temp = lerp(c.temp, tgt, 1 - Math.exp(-dtMin / 50));
    // surface water
    const dry = (0.002 + Math.max(0, c.temp) * 0.0006 + c.wind * 0.0004 + Math.max(0, sunAlt) * 0.0003 * (1 - c.overcast)) * dtMin;
    this.wet = clamp(this.wet + c.rain * 0.05 * dtMin + (c.fog > 0.5 ? 0.002 * dtMin : 0) - dry, 0, 1);
    // frost on clear cold nights
    const frostT = c.temp < 1.5 && c.cloud < 0.6 ? 0.01 : -0.02 - Math.max(0, c.temp - 2) * 0.004 - Math.max(0, sunAlt) * 0.002;
    this.frost = clamp(this.frost + frostT * dtMin, 0, 1);
    this.snowCover = clamp(this.snowCover + (c.snow * 0.004 - (c.temp > 1 ? 0.002 * c.temp : 0) - c.rain * 0.01) * dtMin, 0, 1);
    this.gust = c.wind * (1 + 0.3 * Math.sin(simMin * 0.9) * Math.sin(simMin * 0.37));
  }
  describe() {
    const c = this.cur;
    const name = c.snow > 0.3 ? 'Snow' : c.fog > 0.5 ? (c.fog > 0.75 ? 'Fog' : 'Mist') : c.rain > 0.55 ? 'Rain' : c.rain > 0.3 ? 'Light rain' : c.rain > 0.08 ? 'Drizzle' : c.overcast > 0.7 ? 'Overcast' : c.cloud > 0.6 ? 'Cloudy' : c.cloud > 0.25 ? 'Sunny intervals' : 'Clear';
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    // windDir is the direction the wind blows towards (radians, x east, z south); report where it comes FROM
    const bearing = (Math.atan2(-Math.cos(c.windDir), Math.sin(c.windDir)) * 180 / Math.PI + 360) % 360;
    const from = dirs[Math.round(bearing / 45) % 8];
    return { name, temp: c.temp, windMph: c.wind * 2.237, from, frost: this.frost > 0.3, wet: this.wet };
  }
  get state() { return { ...this.cur, snow: Math.max(this.cur.snow, 0) }; }
}
