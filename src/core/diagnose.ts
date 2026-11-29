// Climate diagnosis: monthly summary, Koppen-Geiger class, degree-days,
// Givoni strategy hours, Mahoney Tables indicators and recommendations,
// wind roses, and sun angles. Everything here reads a typical year only.

import {
  type ClimateYear,
  MONTH_DAYS,
  MONTH_START_DAY,
  HOURS,
  dayOfHour,
  humidityRatio,
  monthOfHour,
  pressureAt,
  wetBulb,
  localHourOf,
} from "./climate.ts";
import { dailyMeans, runningMean } from "./comfort.ts";
import { sunTimes, sunAtLocal } from "./solar.ts";

export type Monthly = {
  tMean: number;
  tMaxMean: number;
  tMinMean: number;
  tMax: number;
  tMin: number;
  rhMean: number;
  rhMaxMean: number;
  rhMinMean: number;
  rain: number;
  wind: number;
  /** Daily global horizontal radiation, kWh/m2/day. */
  ghiDay: number;
  /** Noon solar altitude on the 15th, deg. */
  noonAlt: number;
};

export function monthlyStats(c: ClimateYear): Monthly[] {
  const h = c.hourly;
  const out: Monthly[] = [];
  for (let m = 0; m < 12; m++) {
    const d0 = MONTH_START_DAY[m], nd = MONTH_DAYS[m];
    let sT = 0, sRH = 0, sW = 0, sG = 0, rain = 0, maxSum = 0, minSum = 0, rhMaxSum = 0, rhMinSum = 0, tMax = -Infinity, tMin = Infinity;
    for (let d = d0; d < d0 + nd; d++) {
      let dmax = -Infinity, dmin = Infinity, rmax = 0, rmin = 100;
      for (let k = d * 24; k < d * 24 + 24; k++) {
        const T = h.T[k];
        sT += T; sRH += h.RH[k]; sW += h.ws[k]; sG += h.ghi[k]; rain += h.rain[k];
        dmax = Math.max(dmax, T); dmin = Math.min(dmin, T);
        rmax = Math.max(rmax, h.RH[k]); rmin = Math.min(rmin, h.RH[k]);
      }
      maxSum += dmax; minSum += dmin; rhMaxSum += rmax; rhMinSum += rmin;
      tMax = Math.max(tMax, dmax); tMin = Math.min(tMin, dmin);
    }
    const n = nd * 24;
    const st = sunTimes(2019, m + 1, 15, c.lat, c.lon, c.utcOffset);
    const noon = sunAtLocal(2019, m + 1, 15, st.noon, c.lat, c.lon, c.utcOffset);
    out.push({
      tMean: sT / n,
      tMaxMean: maxSum / nd,
      tMinMean: minSum / nd,
      tMax,
      tMin,
      rhMean: sRH / n,
      rhMaxMean: rhMaxSum / nd,
      rhMinMean: rhMinSum / nd,
      rain: c.ranges.rainMean.some((x) => x > 0) ? c.ranges.rainMean[m] : rain,
      wind: sW / n,
      ghiDay: sG / nd / 1000,
      noonAlt: noon.altitude,
    });
  }
  return out;
}

/* ---------------- Koppen-Geiger ---------------- */

/** Koppen-Geiger class from monthly mean temperature and precipitation,
 *  following the rules in Peel, Finlayson & McMahon (2007), HESS 11:1633, and
 *  Beck et al. (2018) Sci. Data 5:180214 (0 deg C as the C/D boundary). */
export function koppen(tm: number[], pm: number[], lat: number) {
  const MAT = tm.reduce((a, b) => a + b, 0) / 12;
  const MAP = pm.reduce((a, b) => a + b, 0);
  const Thot = Math.max(...tm), Tcold = Math.min(...tm);
  const Tmon10 = tm.filter((t) => t > 10).length;
  const summer = lat >= 0 ? [3, 4, 5, 6, 7, 8] : [9, 10, 11, 0, 1, 2];
  const winter = lat >= 0 ? [9, 10, 11, 0, 1, 2] : [3, 4, 5, 6, 7, 8];
  const Ps = summer.map((i) => pm[i]), Pw = winter.map((i) => pm[i]);
  const Psum = Ps.reduce((a, b) => a + b, 0), Pwin = Pw.reduce((a, b) => a + b, 0);
  const Pdry = Math.min(...pm);
  const Psdry = Math.min(...Ps), Pswet = Math.max(...Ps), Pwdry = Math.min(...Pw), Pwwet = Math.max(...Pw);
  let Pth = 2 * MAT + 14;
  if (Pwin >= 0.7 * MAP) Pth = 2 * MAT;
  else if (Psum >= 0.7 * MAP) Pth = 2 * MAT + 28;

  if (Thot <= 10) return Thot > 0 ? "ET" : "EF";
  if (MAP < 10 * Pth) return (MAP < 5 * Pth ? "BW" : "BS") + (MAT >= 18 ? "h" : "k");
  if (Tcold >= 18) {
    if (Pdry >= 60) return "Af";
    if (Pdry >= 100 - MAP / 25) return "Am";
    return Psdry < Pwdry ? "As" : "Aw";
  }
  const second = Psdry < 40 && Psdry < Pwwet / 3 ? "s" : Pwdry < Pswet / 10 ? "w" : "f";
  let third = "c";
  if (Thot >= 22) third = "a";
  else if (Tmon10 >= 4) third = "b";
  if (Tcold > 0) return "C" + second + third;
  if (Tcold < -38) return "D" + second + "d";
  return "D" + second + third;
}

export const KOPPEN_NAMES: Record<string, string> = {
  Af: "Tropical rainforest",
  Am: "Tropical monsoon",
  Aw: "Tropical savanna, dry winter",
  As: "Tropical savanna, dry summer",
  BWh: "Hot desert",
  BWk: "Cold desert",
  BSh: "Hot semi-arid",
  BSk: "Cold semi-arid",
  Csa: "Mediterranean, hot summer",
  Csb: "Mediterranean, warm summer",
  Csc: "Mediterranean, cool summer",
  Cwa: "Humid subtropical, dry winter",
  Cwb: "Subtropical highland, dry winter",
  Cwc: "Subtropical highland, cold",
  Cfa: "Humid subtropical",
  Cfb: "Oceanic",
  Cfc: "Subpolar oceanic",
  Dsa: "Continental, dry hot summer",
  Dsb: "Continental, dry warm summer",
  Dsc: "Subarctic, dry summer",
  Dsd: "Subarctic, dry summer, very cold winter",
  Dwa: "Continental, dry winter, hot summer",
  Dwb: "Continental, dry winter, warm summer",
  Dwc: "Subarctic, dry winter",
  Dwd: "Subarctic, very cold winter",
  Dfa: "Continental, hot summer",
  Dfb: "Continental, warm summer",
  Dfc: "Subarctic",
  Dfd: "Subarctic, very cold winter",
  ET: "Tundra",
  EF: "Ice cap",
};

/* ---------------- degree-days ---------------- */

export function degreeDays(c: ClimateYear, base = 18) {
  const dm = dailyMeans(c.hourly.T);
  let cdd = 0, hdd = 0;
  for (const t of dm) {
    cdd += Math.max(0, t - base);
    hdd += Math.max(0, base - t);
  }
  return { cdd, hdd };
}

/* ---------------- Givoni ---------------- */

export const GIVONI_ZONES = [
  "comfort",
  "ventilation",
  "mass",
  "massNight",
  "evaporative",
  "internalGains",
  "passiveSolar",
  "heating",
  "cooling",
] as const;
export type GivoniZone = (typeof GIVONI_ZONES)[number];

export const GIVONI_LABELS: Record<GivoniZone, string> = {
  comfort: "Comfortable as it is",
  ventilation: "Comfortable with moving air",
  mass: "Comfortable with heavy walls",
  massNight: "Heavy walls plus night cooling",
  evaporative: "Evaporative cooling",
  internalGains: "Warm enough from cooking and people",
  passiveSolar: "Needs winter sun through windows",
  heating: "Needs heating",
  cooling: "Needs air-conditioning or dehumidifying",
};

/** Assign every hour of the year to one strategy zone of the building
 *  bioclimatic chart. Boundaries are simplified from Givoni (1992), "Comfort,
 *  climate analysis and building design guidelines", Energy and Buildings
 *  18:11-23 (limits for hot developing countries), and the zone set used by
 *  Climate Consultant. Each hour goes to the first zone it fits, in the order
 *  of GIVONI_ZONES, so the shares add up to 100 %. Also counts hours that need
 *  sun shading (warm and sunny), which overlap the zones. */
export function givoni(c: ClimateYear) {
  const h = c.hourly;
  const P = pressureAt(c.elevation);
  const counts = Object.fromEntries(GIVONI_ZONES.map((z) => [z, 0])) as Record<GivoniZone, number>;
  const zoneOf = new Array<GivoniZone>(HOURS);
  let shading = 0;
  const swing: number[] = [];
  for (let d = 0; d < 365; d++) {
    let mx = -Infinity, mn = Infinity;
    for (let k = d * 24; k < d * 24 + 24; k++) {
      mx = Math.max(mx, h.T[k]);
      mn = Math.min(mn, h.T[k]);
    }
    swing.push(mx - mn);
  }
  for (let i = 0; i < HOURS; i++) {
    const T = h.T[i], RH = h.RH[i];
    const W = humidityRatio(T, RH, P);
    const sw = swing[dayOfHour(i)];
    let z: GivoniZone;
    if (T >= 20 && T <= 27 && W >= 4 && W <= 15 && RH <= 80) z = "comfort";
    else if (((T > 27 && T <= 32) || (T >= 20 && T <= 27 && RH > 80)) && W <= 20) z = "ventilation";
    else if (T > 27 && T <= 35 && W <= 14 && sw >= 10) z = "mass";
    else if (T > 27 && T <= 37 && W <= 14 && sw >= 12) z = "massNight";
    else if (T > 27 && T <= 40 && W <= 12 && wetBulb(T, RH) <= 24) z = "evaporative";
    else if (T >= 17.5 && T < 20) z = "internalGains";
    else if (T >= 12 && T < 17.5) z = "passiveSolar";
    else if (T < 12) z = "heating";
    else z = "cooling";
    counts[z]++;
    zoneOf[i] = z;
    if (T > 24 && h.ghi[i] > 150) shading++;
  }
  const share = Object.fromEntries(GIVONI_ZONES.map((z) => [z, counts[z] / HOURS])) as Record<GivoniZone, number>;
  return { counts, share, shading: shading / HOURS, zoneOf };
}

/* ---------------- Mahoney Tables ---------------- */

export type MahoneyMonth = {
  humidityGroup: 1 | 2 | 3 | 4;
  dayStress: "H" | "C" | "-";
  nightStress: "H" | "C" | "-";
  range: number;
  H1: boolean; H2: boolean; H3: boolean; A1: boolean; A2: boolean; A3: boolean;
};

/** Mahoney Tables (Koenigsberger, Ingersoll, Mayhew & Szokolay, "Manual of
 *  Tropical Housing and Building", 1974, part 1, appendix; first published by
 *  the UN Department of Economic and Social Affairs, 1971). Monthly inputs:
 *  mean max and min temperature, mean RH, rainfall. */
export function mahoney(ms: Monthly[]) {
  const AMT = (Math.max(...ms.map((m) => m.tMaxMean)) + Math.min(...ms.map((m) => m.tMinMean))) / 2;
  // Comfort limits [dayLo, dayHi, nightLo, nightHi] by humidity group, for the three AMT bands.
  const limits: Record<"hot" | "mid" | "cool", number[][]> = {
    hot: [[26, 34, 17, 25], [25, 31, 17, 24], [23, 29, 17, 23], [22, 27, 17, 21]],
    mid: [[23, 32, 14, 23], [22, 30, 14, 22], [21, 28, 14, 21], [20, 25, 14, 20]],
    cool: [[21, 30, 12, 21], [20, 27, 12, 20], [19, 26, 12, 19], [18, 24, 12, 18]],
  };
  const band = AMT > 20 ? "hot" : AMT >= 15 ? "mid" : "cool";
  const months: MahoneyMonth[] = ms.map((m) => {
    const rh = m.rhMean;
    const hg = (rh < 30 ? 1 : rh < 50 ? 2 : rh < 70 ? 3 : 4) as 1 | 2 | 3 | 4;
    const [dlo, dhi, nlo, nhi] = limits[band][hg - 1];
    const dayStress = m.tMaxMean > dhi ? "H" : m.tMaxMean < dlo ? "C" : "-";
    const nightStress = m.tMinMean > nhi ? "H" : m.tMinMean < nlo ? "C" : "-";
    const range = m.tMaxMean - m.tMinMean;
    const H1 = (dayStress === "H" && hg === 4) || (dayStress === "H" && (hg === 2 || hg === 3) && range < 10);
    const H2 = dayStress === "-" && hg === 4;
    const H3 = m.rain > 200;
    const A1 = range > 10 && hg <= 3;
    const A2 = (nightStress === "H" && hg <= 2) || (dayStress === "H" && nightStress === "-" && hg <= 2 && range > 10);
    const A3 = dayStress === "C";
    return { humidityGroup: hg, dayStress, nightStress, range, H1, H2, H3, A1, A2, A3 };
  });
  const tot = (k: "H1" | "H2" | "H3" | "A1" | "A2" | "A3") => months.filter((m) => m[k]).length;
  const T = { H1: tot("H1"), H2: tot("H2"), H3: tot("H3"), A1: tot("A1"), A2: tot("A2"), A3: tot("A3") };

  // Recommendations, Mahoney Table 4 (simplified wording).
  const rec: { id: string; text: string }[] = [];
  if (T.A1 >= 11 && T.A3 <= 4) rec.push({ id: "layout-courtyard", text: "Compact courtyard planning" });
  else rec.push({ id: "layout-ew", text: "Long axis east-west, main walls facing north and south" });
  if (T.H1 >= 11) rec.push({ id: "spacing-open", text: "Open spacing for breezes" });
  else if (T.H1 >= 2) rec.push({ id: "spacing-open-protected", text: "Open spacing, with protection from hot and cold wind" });
  else rec.push({ id: "spacing-compact", text: "Compact layout of buildings" });
  if (T.H1 >= 3 || (T.H1 >= 1 && T.A1 <= 5)) rec.push({ id: "air-single-banked", text: "Single-banked rooms, permanent provision for moving air" });
  else if (T.H1 >= 1 || T.H2 >= 2) rec.push({ id: "air-double-banked", text: "Double-banked rooms, temporary provision for moving air" });
  else rec.push({ id: "air-none", text: "No special need for air movement" });
  if (T.A1 <= 1 && T.A3 === 0) rec.push({ id: "openings-large", text: "Large openings, 40-80 % of north and south walls" });
  else if (T.A1 >= 11 && T.A3 <= 1) rec.push({ id: "openings-small", text: "Small openings, 15-25 % of wall area" });
  else if (T.A3 >= 6) rec.push({ id: "openings-small-cold", text: "Small openings, 15-25 %, to keep heat in" });
  else rec.push({ id: "openings-medium", text: "Medium openings, 25-40 % of wall area" });
  if (T.H1 >= 3 || T.H2 >= 2) rec.push({ id: "openings-windward", text: "Openings in north and south walls at body height, on the windward side" });
  if (T.A1 <= 2) rec.push({ id: "walls-light", text: "Light walls, short time lag" });
  else rec.push({ id: "walls-heavy", text: "Heavy external and internal walls" });
  if (T.A1 <= 5) rec.push({ id: "roof-light", text: "Light, well-insulated roofs" });
  else rec.push({ id: "roof-heavy", text: "Heavy roofs, over 8 hours time lag" });
  if (T.A2 >= 2) rec.push({ id: "outdoor-sleeping", text: "Space for sleeping outdoors" });
  if (T.H3 >= 3) rec.push({ id: "rain-protection", text: "Protection from heavy rain" });
  return { AMT, months, totals: T, recommendations: rec };
}

/* ---------------- wind ---------------- */

export const SECTORS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

/** 8-sector wind rose (share of hours by direction, and mean speed). Calm is under 0.5 m/s. */
export function windRose(c: ClimateYear, filter: (i: number) => boolean = () => true) {
  const share = new Array(8).fill(0), speed = new Array(8).fill(0);
  let n = 0, calm = 0;
  for (let i = 0; i < HOURS; i++) {
    if (!filter(i)) continue;
    n++;
    const ws = c.hourly.ws[i];
    if (ws < 0.5) {
      calm++;
      continue;
    }
    const s = Math.round((((c.hourly.wd[i] % 360) + 360) % 360) / 45) % 8;
    share[s]++;
    speed[s] += ws;
  }
  return {
    share: share.map((x) => (n ? x / n : 0)),
    speed: speed.map((x, i) => (share[i] ? x / share[i] : 0)),
    calm: n ? calm / n : 0,
    hours: n,
    /** Direction the wind most often comes from, deg. */
    prevailing: share.indexOf(Math.max(...share)) * 45,
  };
}

/* ---------------- the whole diagnosis ---------------- */

export type Diagnosis = ReturnType<typeof diagnose>;

export function diagnose(c: ClimateYear) {
  const months = monthlyStats(c);
  const tm = months.map((m) => m.tMean);
  const pm = months.map((m) => m.rain);
  const kg = koppen(tm, pm, c.lat);
  const dd = degreeDays(c);
  const giv = givoni(c);
  const mah = mahoney(months);
  const annualMean = tm.reduce((a, b) => a + b, 0) / 12;
  const swing = months.reduce((a, m) => a + (m.tMaxMean - m.tMinMean), 0) / 12;
  const rhMean = months.reduce((a, m) => a + m.rhMean, 0) / 12;
  const rainYear = pm.reduce((a, b) => a + b, 0);
  const daily = dailyMeans(c.hourly.T);
  const tpma = runningMean(daily);
  // Hot season: hours that are warmer than the adaptive neutral temperature + 2 K.
  const hot = (i: number) => c.hourly.T[i] > 0.31 * Math.min(33.5, Math.max(10, tpma[dayOfHour(i)])) + 17.8 + 2;
  let hotHours = 0;
  for (let i = 0; i < HOURS; i++) if (hot(i)) hotHours++;
  const roseAll = windRose(c);
  const roseHot = hotHours > 200 ? windRose(c, hot) : roseAll;
  const hottestMonth = tm.indexOf(Math.max(...tm));
  const coldestMonth = tm.indexOf(Math.min(...tm));
  const sun = {
    juneSolstice: sunTimes(2019, 6, 21, c.lat, c.lon, c.utcOffset),
    decSolstice: sunTimes(2019, 12, 21, c.lat, c.lon, c.utcOffset),
    noonAltJune: sunAtLocal(2019, 6, 21, sunTimes(2019, 6, 21, c.lat, c.lon, c.utcOffset).noon, c.lat, c.lon, c.utcOffset).altitude,
    noonAltDec: sunAtLocal(2019, 12, 21, sunTimes(2019, 12, 21, c.lat, c.lon, c.utcOffset).noon, c.lat, c.lon, c.utcOffset).altitude,
  };
  const wetMonths = pm.filter((p) => p > 200).length;
  const maxMonthRain = Math.max(...pm);
  // Hours per year above 35 C outdoors, for the plain-language summary.
  let over35 = 0, below10 = 0;
  for (let i = 0; i < HOURS; i++) {
    if (c.hourly.T[i] > 35) over35++;
    if (c.hourly.T[i] < 10) below10++;
  }
  return {
    months,
    koppen: kg,
    koppenName: KOPPEN_NAMES[kg] ?? kg,
    annualMean,
    swing,
    rhMean,
    rainYear,
    wetMonths,
    maxMonthRain,
    ...dd,
    givoni: { share: giv.share, shading: giv.shading },
    mahoney: mah,
    tpmaDaily: tpma,
    hotHours,
    over35,
    below10,
    roseAll,
    roseHot,
    hottestMonth,
    coldestMonth,
    sun,
    equatorSide: c.lat >= 0 ? ("S" as const) : ("N" as const),
    hemisphere: c.lat >= 0 ? ("north" as const) : ("south" as const),
  };
}

export { monthOfHour, localHourOf };
