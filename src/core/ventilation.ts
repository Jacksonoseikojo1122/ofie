// Natural ventilation: simple opening equations from CIBSE AM10 (2005) and
// BS 5925:1991. These give rough airflow rates. They ignore neighbouring
// buildings, trees and fences, which can halve real airflow, and the UI
// labels the results as rough.

export const CD = 0.61; // discharge coefficient of a sharp-edged opening
const G = 9.81;

/** Wind speed at height h (m) on the site from a 10 m reading in open
 *  country, using the power-law profile of ASHRAE Fundamentals (2017)
 *  ch. 24, eq. 4 and table 1. */
export function siteWind(u10: number, h: number, terrain: "open" | "suburban" | "urban") {
  const met = { a: 0.14, d: 270 };
  const t = { open: { a: 0.14, d: 270 }, suburban: { a: 0.22, d: 370 }, urban: { a: 0.33, d: 460 } }[terrain];
  return u10 * Math.pow(met.d / 10, met.a) * Math.pow(Math.max(h, 1) / t.d, t.a);
}

/** Two openings in series (inlet and outlet): 1/A^2 = 1/A1^2 + 1/A2^2. */
export function effectiveArea(a1: number, a2: number) {
  if (a1 <= 0 || a2 <= 0) return 0;
  return 1 / Math.sqrt(1 / (a1 * a1) + 1 / (a2 * a2));
}

/** Cross ventilation by wind: Q = Cd A_eff U sqrt(dCp), m3/s (AM10 eq. 4.4). */
export function crossFlow(aEff: number, u: number, dCp: number) {
  return CD * aEff * u * Math.sqrt(Math.max(0, dCp));
}

/** Pressure coefficient difference across a low-rise building for wind at an
 *  angle to the wall normal (deg). About 0.8 head-on, falling with angle.
 *  A smooth fit to the shape of the Swami & Chandra (1988) low-rise data;
 *  rough by design. */
export function deltaCp(angle: number) {
  const a = Math.abs(((angle % 360) + 540) % 360 - 180); // 0..180, 0 = head-on to this wall
  const k = Math.cos(Math.min(90, a <= 90 ? a : 180 - a) * (Math.PI / 180));
  return Math.max(0.1, 0.8 * k * k + 0.1 * (1 - k));
}

/** Single-sided ventilation by wind: Q = 0.025 A U (BS 5925, AM10 eq. 4.9). */
export const singleSidedFlow = (a: number, u: number) => 0.025 * a * u;

/** Stack ventilation between low and high openings h apart (AM10 eq. 4.6):
 *  Q = Cd A_eff sqrt(2 g h dT / T_mean). */
export function stackFlow(aEff: number, h: number, dT: number, tMeanC: number) {
  if (dT <= 0 || h <= 0) return 0;
  return CD * aEff * Math.sqrt((2 * G * h * dT) / (tMeanC + 273.15));
}

/** Single opening of height hw with buoyancy only (BS 5925): Q = Cd A/3 sqrt(g hw dT / T). */
export function singleOpeningStack(a: number, hw: number, dT: number, tMeanC: number) {
  if (dT <= 0) return 0;
  return ((CD * a) / 3) * Math.sqrt((G * hw * Math.abs(dT)) / (tMeanC + 273.15));
}

/** Wind and stack together, the AM10 quadrature approximation. */
export const combine = (qw: number, qs: number) => Math.sqrt(qw * qw + qs * qs);

/** Indoor air speed felt by occupants, m/s, from outdoor speed at the
 *  window. Givoni (1976, ch. 16) measured average indoor speeds of roughly
 *  30-45 % of outdoor speed with cross ventilation and 10-15 % with openings
 *  in one wall only. We use 0.35 and 0.12, scaled by how open the plan is. */
export function indoorAirSpeed(uSite: number, cross: number) {
  return uSite * (0.12 + (0.35 - 0.12) * Math.max(0, Math.min(1, cross)));
}

export type OpeningGroup = { az: number; area: number };

/** Total wind-driven flow for a building with openable areas grouped by
 *  facade azimuth. Each pair of opposite facades acts as inlet and outlet.
 *  `cross` (0-1) scales for internal walls that block the path. */
export function buildingWindFlow(groups: OpeningGroup[], u: number, windFrom: number, cross: number) {
  const byAz = new Map<number, number>();
  for (const g of groups) byAz.set(Math.round(g.az) % 360, (byAz.get(Math.round(g.az) % 360) ?? 0) + g.area);
  let qCross = 0;
  let total = 0;
  for (const [az, a] of byAz) {
    total += a;
    if (az >= 180) continue;
    const opp = byAz.get((az + 180) % 360) ?? 0;
    if (opp <= 0) continue;
    // Angle between wind direction and this facade's normal.
    const ang = windFrom - az;
    qCross += crossFlow(effectiveArea(a, opp), u, deltaCp(ang)) * cross;
  }
  const qSingle = singleSidedFlow(total, u);
  return Math.max(qCross, qSingle);
}
