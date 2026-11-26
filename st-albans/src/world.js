// Decodes the baked OSM/terrain data and provides terrain sampling + clock.
import { decodePts, clamp } from './util.js';

export class World {
  constructor(D) {
    this.D = D;
    this.meta = D.meta;
    this.str = D.strings;
    this.enums = D.enums;
    const t = D.terrain;
    this.nx = t.nx; this.nz = t.nz; this.cell = t.cell; this.x0 = t.x0; this.z0 = t.z0;
    const bin = atob(t.h);
    const buf = new ArrayBuffer(bin.length);
    const u8 = new Uint8Array(buf);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const i16 = new Int16Array(buf);
    this.h = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) this.h[i] = i16[i] / 10;  // metres above HBASE (60m ASL)
    this.minX = this.meta.minX; this.maxX = this.meta.maxX; this.minZ = this.meta.minZ; this.maxZ = this.meta.maxZ;
    this.cx = (this.minX + this.maxX) / 2; this.cz = (this.minZ + this.maxZ) / 2;
  }
  s(i) { return i >= 0 ? this.str[i] : null; }
  heightAt(x, z) {
    let gx = (x - this.x0) / this.cell, gz = (z - this.z0) / this.cell;
    gx = clamp(gx, 0, this.nx - 1.001); gz = clamp(gz, 0, this.nz - 1.001);
    const ix = gx | 0, iz = gz | 0, fx = gx - ix, fz = gz - iz, n = this.nx, h = this.h;
    const a = h[iz * n + ix], b = h[iz * n + ix + 1], c = h[(iz + 1) * n + ix], d = h[(iz + 1) * n + ix + 1];
    return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
  }
  normalAt(x, z, out) {
    const e = 2;
    const hx = this.heightAt(x + e, z) - this.heightAt(x - e, z);
    const hz = this.heightAt(x, z + e) - this.heightAt(x, z - e);
    const L = Math.hypot(hx, 2 * e, hz);
    out[0] = -hx / L; out[1] = 2 * e / L; out[2] = -hz / L; return out;
  }
  inBounds(x, z, m = 0) { return x > this.minX + m && x < this.maxX - m && z > this.minZ + m && z < this.maxZ - m; }
  // ASL metres
  asl(y) { return y + this.meta.hbase; }
}

export { decodePts };

// ---------------- UK time helpers ----------------
function lastSunday(year, month) { // month 0-based
  const d = new Date(Date.UTC(year, month + 1, 0));
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d;
}
export function ukOffsetHours(utcMs) {
  const d = new Date(utcMs); const y = d.getUTCFullYear();
  const start = lastSunday(y, 2).getTime() + 3600e3; // 01:00 UTC
  const end = lastSunday(y, 9).getTime() + 3600e3;
  return utcMs >= start && utcMs < end ? 1 : 0;
}
// returns local-time parts for Europe/London
export function ukLocal(utcMs) {
  const off = ukOffsetHours(utcMs);
  const d = new Date(utcMs + off * 3600e3);
  return {
    y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), dow: d.getUTCDay(),
    h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() + d.getUTCMilliseconds() / 1000,
    minOfDay: d.getUTCHours() * 60 + d.getUTCMinutes() + (d.getUTCSeconds() + d.getUTCMilliseconds() / 1000) / 60,
    dayStartUtc: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - off * 3600e3,
    off, doy: Math.floor((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - Date.UTC(d.getUTCFullYear(), 0, 1)) / 86400e3),
  };
}
export const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// ---------------- astronomy (after suncalc, simplified) ----------------
const rad = Math.PI / 180, dayMs = 86400e3, J1970 = 2440588, J2000 = 2451545, e = rad * 23.4397;
const toDays = (ms) => ms / dayMs - 0.5 + J1970 - J2000;
const rightAscension = (l, b) => Math.atan2(Math.sin(l) * Math.cos(e) - Math.tan(b) * Math.sin(e), Math.cos(l));
const declination = (l, b) => Math.asin(Math.sin(b) * Math.cos(e) + Math.cos(b) * Math.sin(e) * Math.sin(l));
const azimuth = (H, phi, dec) => Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
const altitude = (H, phi, dec) => Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
const siderealTime = (d, lw) => rad * (280.16 + 360.9856235 * d) - lw;
const solarMeanAnomaly = (d) => rad * (357.5291 + 0.98560028 * d);
function eclipticLongitude(M) {
  const C = rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)), P = rad * 102.9372;
  return M + C + P + Math.PI;
}
export function sunPosition(ms, lat, lng) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(ms);
  const M = solarMeanAnomaly(d), L = eclipticLongitude(M);
  const dec = declination(L, 0), ra = rightAscension(L, 0);
  const H = siderealTime(d, lw) - ra;
  return { azimuth: azimuth(H, phi, dec), altitude: altitude(H, phi, dec) }; // azimuth from south, westward positive
}
function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.229350 * d);
  const l = L + rad * 6.289 * Math.sin(M), b = rad * 5.128 * Math.sin(F), dt = 385001 - 20905 * Math.cos(M);
  return { ra: rightAscension(l, b), dec: declination(l, b), dist: dt };
}
export function moonPosition(ms, lat, lng) {
  const lw = rad * -lng, phi = rad * lat, d = toDays(ms);
  const c = moonCoords(d), H = siderealTime(d, lw) - c.ra;
  let h = altitude(H, phi, c.dec);
  h = h + rad * 0.017 / Math.tan(h + rad * 10.26 / (h + rad * 5.10));
  return { azimuth: azimuth(H, phi, c.dec), altitude: h };
}
export function moonIllumination(ms) {
  const d = toDays(ms), M = solarMeanAnomaly(d), L = eclipticLongitude(M);
  const s = { ra: rightAscension(L, 0), dec: declination(L, 0) }, m = moonCoords(d), sdist = 149598000;
  const phi = Math.acos(Math.sin(s.dec) * Math.sin(m.dec) + Math.cos(s.dec) * Math.cos(m.dec) * Math.cos(s.ra - m.ra));
  const inc = Math.atan2(sdist * Math.sin(phi), m.dist - sdist * Math.cos(phi));
  const angle = Math.atan2(Math.cos(s.dec) * Math.sin(s.ra - m.ra), Math.sin(s.dec) * Math.cos(m.dec) - Math.cos(s.dec) * Math.sin(m.dec) * Math.cos(s.ra - m.ra));
  return { fraction: (1 + Math.cos(inc)) / 2, phase: 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI };
}
// Direction vector in world space (x east, y up, z south) from az (from south, westwards) & altitude
export function dirFromAzAlt(az, alt, out) {
  // az measured from south towards west. South = +z, West = -x
  const c = Math.cos(alt);
  out[0] = -Math.sin(az) * c; out[1] = Math.sin(alt); out[2] = Math.cos(az) * c; return out;
}
// find sunrise/sunset local minute-of-day by scanning
export function sunTimes(dayStartUtc, lat, lng) {
  let rise = null, set = null, prev = sunPosition(dayStartUtc, lat, lng).altitude;
  const h0 = -0.833 * rad;
  for (let m = 2; m <= 1440; m += 2) {
    const a = sunPosition(dayStartUtc + m * 60e3, lat, lng).altitude;
    if (prev < h0 && a >= h0 && rise === null) rise = m - 2 + 2 * (h0 - prev) / (a - prev);
    if (prev >= h0 && a < h0 && set === null) set = m - 2 + 2 * (prev - h0) / (prev - a);
    prev = a;
  }
  return { rise, set };
}
