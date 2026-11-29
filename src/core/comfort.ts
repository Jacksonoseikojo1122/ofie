// Thermal comfort.
//
// Adaptive comfort, ANSI/ASHRAE Standard 55-2023, section 5.4 (unchanged in
// substance since 55-2010): for naturally ventilated, occupant-controlled
// spaces,
//     t_cmf = 0.31 * t_pma(out) + 17.8 (deg C)
//     80 % acceptability: t_cmf +/- 3.5 K,  90 %: t_cmf +/- 2.5 K
// valid for prevailing mean outdoor temperatures of 10 to 33.5 deg C.
// Elevated air speed (5.4.2.3) raises the upper limit when operative
// temperature is above 25 deg C: +1.2 K at 0.6 m/s, +1.8 K at 0.9 m/s,
// +2.2 K at 1.2 m/s.
//
// EN 16798-1:2019 (annex B): t_cmf = 0.33 * t_rm + 18.8, categories
// I/II/III with upper limits +2/+3/+4 K and lower limits -3/-4/-5 K, valid
// for running mean 10 (lower limit 15) to 30 deg C.

export type AdaptiveBand = { neutral: number; lo: number; hi: number; applicable: boolean; clampedFrom?: number };

export function adaptiveAshrae(tpma: number, acceptability: 80 | 90 = 80): AdaptiveBand {
  const applicable = tpma >= 10 && tpma <= 33.5;
  const t = Math.min(33.5, Math.max(10, tpma));
  const neutral = 0.31 * t + 17.8;
  const w = acceptability === 80 ? 3.5 : 2.5;
  return { neutral, lo: neutral - w, hi: neutral + w, applicable, ...(applicable ? {} : { clampedFrom: tpma }) };
}

export function adaptiveEn16798(trm: number, category: 1 | 2 | 3 = 2): AdaptiveBand {
  const applicable = trm >= 10 && trm <= 30;
  const t = Math.min(30, Math.max(10, trm));
  const neutral = 0.33 * t + 18.8;
  const up = [2, 3, 4][category - 1];
  const down = [3, 4, 5][category - 1];
  return { neutral, lo: neutral - down, hi: neutral + up, applicable };
}

/** ASHRAE 55 elevated air speed allowance, K. Stepwise as in the standard (no interpolation). */
export function airSpeedAllowance(v: number) {
  if (v >= 1.2) return 2.2;
  if (v >= 0.9) return 1.8;
  if (v >= 0.6) return 1.2;
  return 0;
}

/** Daily means from hourly values (length divisible by 24). */
export function dailyMeans(hourly: ArrayLike<number>) {
  const n = Math.floor(hourly.length / 24);
  const out = new Array<number>(n);
  for (let d = 0; d < n; d++) {
    let s = 0;
    for (let h = 0; h < 24; h++) s += hourly[d * 24 + h];
    out[d] = s / 24;
  }
  return out;
}

/** Exponentially weighted running mean of daily mean outdoor temperature,
 *  as allowed by ASHRAE 55 (alpha 0.6-0.9) and required by EN 16798-1
 *  (alpha 0.8). Uses the PREVIOUS days only. The typical year is treated as
 *  cyclic so 1 January has a history. */
export function runningMean(daily: number[], alpha = 0.8) {
  const n = daily.length;
  let rm = daily.slice(n - 7).reduce((a, b) => a + b, 0) / 7;
  for (let d = n - 30; d < n; d++) rm = (1 - alpha) * daily[d] + alpha * rm; // warm-up over December
  const out = new Array<number>(n);
  for (let d = 0; d < n; d++) {
    out[d] = rm;
    rm = (1 - alpha) * daily[d] + alpha * rm;
  }
  return out;
}

/** Heat index (apparent temperature), deg C. NWS Rothfusz regression with
 *  the Steadman simple formula below 80 F, and the NWS humidity adjustments.
 *  https://www.wpc.ncep.noaa.gov/html/heatindex_equation.shtml */
export function heatIndex(T: number, RH: number) {
  const F = T * 1.8 + 32;
  let hi = 0.5 * (F + 61 + (F - 68) * 1.2 + RH * 0.094);
  if ((hi + F) / 2 >= 80) {
    hi =
      -42.379 +
      2.04901523 * F +
      10.14333127 * RH -
      0.22475541 * F * RH -
      0.00683783 * F * F -
      0.05481717 * RH * RH +
      0.00122874 * F * F * RH +
      0.00085282 * F * RH * RH -
      0.00000199 * F * F * RH * RH;
    if (RH < 13 && F >= 80 && F <= 112) hi -= ((13 - RH) / 4) * Math.sqrt((17 - Math.abs(F - 95)) / 17);
    else if (RH > 85 && F >= 80 && F <= 87) hi += ((RH - 85) / 10) * ((87 - F) / 5);
  }
  return (hi - 32) / 1.8;
}

export type ComfortClass = "cold" | "cool" | "ok" | "warm" | "hot";

/** Classify one hour. Below the band by more than 2 K is "cold", above by more than 2 K is "hot". */
export function classify(top: number, lo: number, hi: number): ComfortClass {
  if (top < lo - 2) return "cold";
  if (top < lo) return "cool";
  if (top <= hi) return "ok";
  if (top <= hi + 2) return "warm";
  return "hot";
}

/** Fixed band used when the adaptive model does not apply (heated homes in
 *  cold weather): EN 16798-1 category II defaults for residential buildings,
 *  20 deg C minimum in the heating season, 26 deg C maximum. */
export const STATIC_BAND = { lo: 20, hi: 26 };
