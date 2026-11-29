// Solar radiation on walls and roofs, hour by hour.
//
// Sun position: NOAA (solar.ts), taken at the middle of each hour because
// the radiation values are hour-ending means (Open-Meteo convention).
// Sky model: isotropic (Liu & Jordan 1960), with ground reflectance 0.2:
//   I = DNI cos(theta) + DHI (1 + cos b)/2 + GHI rho (1 - cos b)/2
// Perez (1990) is the planned upgrade (data-and-methods.md, 2.2).

import { HOURS, type ClimateYear, hourToUtcMs } from "./climate.ts";
import { sunPosition, cosIncidence, profileAngle } from "./solar.ts";

export type SunTable = { alt: Float32Array; az: Float32Array };

const cache = new WeakMap<object, SunTable>();

/** Sun altitude and azimuth at the middle of every hour of the typical year. */
export function sunTable(c: ClimateYear): SunTable {
  const hit = cache.get(c.hourly);
  if (hit) return hit;
  const alt = new Float32Array(HOURS), az = new Float32Array(HOURS);
  for (let i = 0; i < HOURS; i++) {
    const p = sunPosition(hourToUtcMs(i) - 1800000, c.lat, c.lon);
    alt[i] = p.altitude;
    az[i] = p.azimuth;
  }
  const t = { alt, az };
  cache.set(c.hourly, t);
  return t;
}

export const GROUND_REFLECTANCE = 0.2;

/** Beam and diffuse+reflected parts on a surface for hour i (W/m2). */
export function surfaceIrradiance(c: ClimateYear, sun: SunTable, i: number, az: number, tilt: number) {
  const dni = c.hourly.dni[i], dhi = c.hourly.dhi[i], ghi = c.hourly.ghi[i];
  const alt = sun.alt[i];
  const cb = Math.cos((tilt * Math.PI) / 180);
  let beam = 0;
  if (alt > 0 && dni > 0) {
    const ci = cosIncidence({ altitude: alt, azimuth: sun.az[i] }, az, tilt);
    if (ci > 0) beam = dni * ci;
  }
  const diffuse = (dhi * (1 + cb)) / 2 + (ghi * GROUND_REFLECTANCE * (1 - cb)) / 2;
  return { beam, diffuse };
}

/** Fraction of a window's height in the shadow of a horizontal overhang.
 *  P: overhang depth; e: gap from the window head up to the overhang;
 *  H: window height. Ignores the ends of the overhang (long-overhang case). */
export function overhangShade(alt: number, sunAz: number, wallAz: number, P: number, e: number, H: number) {
  if (P <= 0 || alt <= 0) return 0;
  const om = profileAngle({ altitude: alt, azimuth: sunAz }, wallAz);
  if (om >= 89.9) return 1;
  const shadow = P * Math.tan((om * Math.PI) / 180) - e;
  return Math.max(0, Math.min(1, shadow / H));
}

/** Overhang depth needed to keep a window shaded for most of the warm sunny
 *  hours: the energy-weighted `share` quantile of the per-hour depth that
 *  fully shades the window. `warm(i)` says which hours count. */
export function overhangFor(c: ClimateYear, sun: SunTable, wallAz: number, e: number, H: number, warm: (i: number) => boolean, share = 0.8) {
  const need: { p: number; w: number }[] = [];
  let total = 0;
  for (let i = 0; i < HOURS; i++) {
    if (!warm(i)) continue;
    const alt = sun.alt[i];
    if (alt <= 2 || c.hourly.dni[i] < 50) continue;
    const ci = cosIncidence({ altitude: alt, azimuth: sun.az[i] }, wallAz, 90);
    if (ci <= 0.05) continue;
    const w = c.hourly.dni[i] * ci;
    const om = profileAngle({ altitude: alt, azimuth: sun.az[i] }, wallAz);
    const p = om >= 89.9 ? 0 : (e + H) / Math.tan((om * Math.PI) / 180);
    need.push({ p, w });
    total += w;
  }
  if (!need.length) return { depth: 0, sunKWh: 0 };
  need.sort((a, b) => a.p - b.p);
  let acc = 0;
  let depth = need[need.length - 1].p;
  for (const n of need) {
    acc += n.w;
    if (acc >= share * total) {
      depth = n.p;
      break;
    }
  }
  return { depth, sunKWh: total / 1000 };
}

/** Yearly sun on a vertical wall in the hours selected, kWh/m2. */
export function wallSun(c: ClimateYear, sun: SunTable, az: number, pick: (i: number) => boolean) {
  let s = 0;
  for (let i = 0; i < HOURS; i++) {
    if (!pick(i)) continue;
    const { beam, diffuse } = surfaceIrradiance(c, sun, i, az, 90);
    s += beam + diffuse;
  }
  return s / 1000;
}

/** Yearly sun on a flat roof in the hours selected, kWh/m2. */
export function roofSun(c: ClimateYear, pick: (i: number) => boolean = () => true) {
  let s = 0;
  for (let i = 0; i < HOURS; i++) if (pick(i)) s += c.hourly.ghi[i];
  return s / 1000;
}

const facadeCache = new WeakMap<object, Map<number, { beam: Float32Array; diffuse: Float32Array }>>();

/** Beam and diffuse irradiance on a vertical wall for every hour, cached per climate and azimuth. */
export function facadeIrradiance(c: ClimateYear, az: number) {
  let m = facadeCache.get(c.hourly);
  if (!m) facadeCache.set(c.hourly, (m = new Map()));
  const key = Math.round(az) % 360;
  let hit = m.get(key);
  if (!hit) {
    const sun = sunTable(c);
    const beam = new Float32Array(HOURS), diffuse = new Float32Array(HOURS);
    for (let i = 0; i < HOURS; i++) {
      const r = surfaceIrradiance(c, sun, i, key, 90);
      beam[i] = r.beam;
      diffuse[i] = r.diffuse;
    }
    hit = { beam, diffuse };
    m.set(key, hit);
  }
  return hit;
}
