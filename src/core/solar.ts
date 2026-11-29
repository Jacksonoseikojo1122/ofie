// Solar position, after the NOAA Solar Calculator spreadsheet
// (https://gml.noaa.gov/grad/solcalc/calcdetails.html), which implements the
// low-precision algorithms in Jean Meeus, "Astronomical Algorithms" (2nd ed.,
// 1998). NOAA quotes about one minute of accuracy for sunrise and sunset
// within +/-72 degrees latitude, far finer than house design needs.
//
// Conventions used across Ofie:
//   - azimuth in degrees clockwise from true north (0 = N, 90 = E, 180 = S)
//   - altitude (elevation) in degrees above the horizon
//   - times are UTC milliseconds unless a name says "local"

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;

export type SunPosition = {
  /** Degrees above the horizon, corrected for atmospheric refraction. */
  altitude: number;
  /** Degrees clockwise from true north. */
  azimuth: number;
  /** Solar declination, degrees. */
  declination: number;
  /** Equation of time, minutes (apparent minus mean solar time). */
  eqTime: number;
  /** Hour angle, degrees (negative before solar noon). */
  hourAngle: number;
};

/** Julian day from UTC milliseconds. */
export const julianDay = (utcMs: number) => utcMs / 86400000 + 2440587.5;

/** Declination (deg) and equation of time (min) for a Julian century T. */
export function sunCoords(T: number) {
  const L0 = mod(280.46646 + T * (36000.76983 + T * 0.0003032), 360);
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const Mr = M * D2R;
  const C =
    Math.sin(Mr) * (1.914602 - T * (0.004817 + 0.000014 * T)) +
    Math.sin(2 * Mr) * (0.019993 - 0.000101 * T) +
    Math.sin(3 * Mr) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const appLong = trueLong - 0.00569 - 0.00478 * Math.sin(omega * D2R);
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(omega * D2R);
  const decl = Math.asin(Math.sin(eps * D2R) * Math.sin(appLong * D2R)) * R2D;
  const y = Math.tan((eps / 2) * D2R) ** 2;
  const L0r = L0 * D2R;
  const eqTime =
    4 *
    R2D *
    (y * Math.sin(2 * L0r) -
      2 * e * Math.sin(Mr) +
      4 * e * y * Math.sin(Mr) * Math.cos(2 * L0r) -
      0.5 * y * y * Math.sin(4 * L0r) -
      1.25 * e * e * Math.sin(2 * Mr));
  return { decl, eqTime, appLong };
}

/** Sun position for a place at a UTC instant. */
export function sunPosition(utcMs: number, lat: number, lon: number): SunPosition {
  const T = (julianDay(utcMs) - 2451545) / 36525;
  const { decl, eqTime } = sunCoords(T);
  const d = new Date(utcMs);
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60 + d.getUTCMilliseconds() / 60000;
  const tst = mod(minutes + eqTime + 4 * lon, 1440);
  const hourAngle = tst / 4 < 0 ? tst / 4 + 180 : tst / 4 - 180;
  const phi = lat * D2R;
  const dr = decl * D2R;
  const cosZ = clamp(Math.sin(phi) * Math.sin(dr) + Math.cos(phi) * Math.cos(dr) * Math.cos(hourAngle * D2R), -1, 1);
  const zen = Math.acos(cosZ) * R2D;
  const elev = 90 - zen;

  let refr = 0;
  if (elev <= 85) {
    const te = Math.tan(elev * D2R);
    if (elev > 5) refr = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
    else if (elev > -0.575) refr = 1735 + elev * (-518.2 + elev * (103.4 + elev * (-12.79 + elev * 0.711)));
    else refr = -20.772 / te;
    refr /= 3600;
  }

  const sz = Math.sin(zen * D2R);
  let azimuth: number;
  if (sz < 1e-9) azimuth = lat >= decl ? 180 : 0; // sun overhead: azimuth undefined
  else {
    const a = Math.acos(clamp((Math.sin(phi) * cosZ - Math.sin(dr)) / (Math.cos(phi) * sz), -1, 1)) * R2D;
    azimuth = hourAngle > 0 ? mod(a + 180, 360) : mod(540 - a, 360);
  }
  return { altitude: elev + refr, azimuth, declination: decl, eqTime, hourAngle };
}

/** Sun position at a standard local clock time (no daylight saving). */
export function sunAtLocal(year: number, month: number, day: number, localHour: number, lat: number, lon: number, utcOffset: number) {
  const ms = Date.UTC(year, month - 1, day) + (localHour - utcOffset) * 3600000;
  return sunPosition(ms, lat, lon);
}

/** Sunrise, solar noon and sunset as local clock hours (standard time).
 *  Returns null for sunrise/sunset during polar day or night. */
export function sunTimes(year: number, month: number, day: number, lat: number, lon: number, utcOffset: number) {
  // Evaluate the sun's coordinates near local noon, as the NOAA sheet does.
  const noonGuess = Date.UTC(year, month - 1, day, 12) - utcOffset * 3600000;
  const T = (julianDay(noonGuess) - 2451545) / 36525;
  const { decl, eqTime } = sunCoords(T);
  const noonMin = 720 - 4 * lon - eqTime + utcOffset * 60;
  const phi = lat * D2R;
  const dr = decl * D2R;
  const cosH = Math.cos(90.833 * D2R) / (Math.cos(phi) * Math.cos(dr)) - Math.tan(phi) * Math.tan(dr);
  if (cosH > 1) return { noon: noonMin / 60, sunrise: null, sunset: null, polar: "night" as const };
  if (cosH < -1) return { noon: noonMin / 60, sunrise: null, sunset: null, polar: "day" as const };
  const H = Math.acos(cosH) * R2D;
  return { noon: noonMin / 60, sunrise: (noonMin - 4 * H) / 60, sunset: (noonMin + 4 * H) / 60, polar: null };
}

/** Unit vector pointing towards the sun: [east, up, north]. */
export function sunVector(p: Pick<SunPosition, "altitude" | "azimuth">): [number, number, number] {
  const a = p.altitude * D2R;
  const z = p.azimuth * D2R;
  return [Math.cos(a) * Math.sin(z), Math.sin(a), Math.cos(a) * Math.cos(z)];
}

/** Cosine of the incidence angle of beam sun on a surface.
 *  surfaceAz: outward normal azimuth (deg from north); tilt: 0 = flat, 90 = wall. */
export function cosIncidence(p: Pick<SunPosition, "altitude" | "azimuth">, surfaceAz: number, tilt: number) {
  const a = p.altitude * D2R;
  const t = tilt * D2R;
  return Math.cos(a) * Math.sin(t) * Math.cos((p.azimuth - surfaceAz) * D2R) + Math.sin(a) * Math.cos(t);
}

/** Vertical shadow (profile) angle on a wall, degrees. A horizontal overhang of
 *  depth P throws a shadow P * tan(profile) down the wall. */
export function profileAngle(p: Pick<SunPosition, "altitude" | "azimuth">, wallAz: number) {
  const c = Math.cos((p.azimuth - wallAz) * D2R);
  if (c <= 1e-6 || p.altitude <= 0) return 90;
  return Math.atan(Math.tan(p.altitude * D2R) / c) * R2D;
}

function mod(a: number, b: number) {
  return ((a % b) + b) % b;
}
function clamp(x: number, a: number, b: number) {
  return Math.min(b, Math.max(a, x));
}
