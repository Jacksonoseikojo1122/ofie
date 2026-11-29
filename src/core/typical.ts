// Typical meteorological year from a multi-year hourly record.
//
// Method: Sandia / TMY3 (Wilcox & Marion 2008, NREL/TP-581-43156). For each
// calendar month, each candidate year's daily statistics are compared with
// the long-term distribution using the Finkelstein-Schafer (FS) statistic,
// the FS values are combined with the TMY3 weights, and the year with the
// lowest weighted sum is picked. Joins between months are smoothed over six
// hours for temperature, humidity and wind, as in TMY3.
//
// Simplification (v0.1): TMY3 short-lists five candidates and then applies
// persistence tests on runs of hot/cold days. We skip the persistence step
// and take the lowest weighted FS. With ten years of data the short list is
// small anyway. Documented in docs/how-it-works.md.

import { HOURS, HOURLY_KEYS, MONTH_DAYS, MONTH_START_DAY, type Hourly, dewPoint, quantile, mean } from "./climate.ts";

export type RawRecord = {
  /** UTC ms of the first hour (must be 00:00 UTC on 1 January of the first year). */
  start: number;
  hourly: Hourly;
};

/** TMY3 weights (Wilcox & Marion 2008, table 1-1). */
const WEIGHTS = {
  maxT: 1 / 20,
  minT: 1 / 20,
  meanT: 2 / 20,
  maxDP: 1 / 20,
  minDP: 1 / 20,
  meanDP: 2 / 20,
  maxWS: 1 / 20,
  meanWS: 1 / 20,
  ghi: 5 / 20,
  dni: 5 / 20,
};
type Stat = keyof typeof WEIGHTS;

type DayStats = Record<Stat, number>;

/** Fill gaps (null / NaN) by linear interpolation; edges copy the nearest value. */
export function fillGaps(a: (number | null)[]): number[] {
  const out = a.map((x) => (x == null || !Number.isFinite(x) ? NaN : x));
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    if (!Number.isNaN(out[i])) {
      if (last === -1 && i > 0) for (let k = 0; k < i; k++) out[k] = out[i];
      else if (last >= 0 && i - last > 1) {
        for (let k = last + 1; k < i; k++) out[k] = out[last] + ((out[i] - out[last]) * (k - last)) / (i - last);
      }
      last = i;
    }
  }
  if (last === -1) return out.map(() => 0);
  for (let k = last + 1; k < out.length; k++) out[k] = out[last];
  return out;
}

/** Split a multi-year record into 365-day years (29 February is dropped). */
export function splitYears(rec: RawRecord) {
  const years: { year: number; hourly: Hourly }[] = [];
  const first = new Date(rec.start).getUTCFullYear();
  const n = rec.hourly.T.length;
  let offset = 0;
  for (let y = first; ; y++) {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    const len = (leap ? 366 : 365) * 24;
    if (offset + len > n) break;
    const h = {} as Hourly;
    for (const k of HOURLY_KEYS) {
      const src = rec.hourly[k];
      if (leap) {
        const feb29 = offset + (31 + 28) * 24;
        h[k] = [...src.slice(offset, feb29), ...src.slice(feb29 + 24, offset + len)];
      } else h[k] = src.slice(offset, offset + len);
    }
    years.push({ year: y, hourly: h });
    offset += len;
  }
  return years;
}

function dailyStats(h: Hourly, day: number): DayStats {
  const s = day * 24;
  let maxT = -Infinity, minT = Infinity, sumT = 0;
  let maxDP = -Infinity, minDP = Infinity, sumDP = 0;
  let maxWS = 0, sumWS = 0, ghi = 0, dni = 0;
  for (let i = s; i < s + 24; i++) {
    const T = h.T[i];
    const dp = dewPoint(T, h.RH[i]);
    maxT = Math.max(maxT, T); minT = Math.min(minT, T); sumT += T;
    maxDP = Math.max(maxDP, dp); minDP = Math.min(minDP, dp); sumDP += dp;
    maxWS = Math.max(maxWS, h.ws[i]); sumWS += h.ws[i];
    ghi += h.ghi[i]; dni += h.dni[i];
  }
  return { maxT, minT, meanT: sumT / 24, maxDP, minDP, meanDP: sumDP / 24, maxWS, meanWS: sumWS / 24, ghi, dni };
}

/** Empirical CDF value of x in a sorted array (fraction of values <= x). */
function cdf(sorted: number[], x: number) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo / sorted.length;
}

/** Finkelstein-Schafer statistic between a candidate sample and the long-term sample. */
export function fsStatistic(candidate: number[], longTerm: number[]) {
  const lt = [...longTerm].sort((a, b) => a - b);
  const c = [...candidate].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < c.length; i++) sum += Math.abs((i + 1) / c.length - cdf(lt, c[i]));
  return sum / c.length;
}

export type TypicalResult = {
  hourly: Hourly;
  picked: number[];
  years: [number, number];
  ranges: { tMeanP10: number[]; tMeanP90: number[]; rainP10: number[]; rainP90: number[]; rainMean: number[] };
  rainDaily: number[];
};

export function buildTypicalYear(rec: RawRecord): TypicalResult {
  const years = splitYears(rec);
  if (years.length === 0) throw new Error("Need at least one full year of hourly data");
  const stats = years.map((y) => Array.from({ length: 365 }, (_, d) => dailyStats(y.hourly, d)));

  const picked: number[] = [];
  const out = {} as Hourly;
  for (const k of HOURLY_KEYS) out[k] = new Array(HOURS).fill(0);

  for (let m = 0; m < 12; m++) {
    const d0 = MONTH_START_DAY[m], d1 = d0 + MONTH_DAYS[m];
    let best = 0, bestScore = Infinity;
    const lt: Record<Stat, number[]> = {} as Record<Stat, number[]>;
    for (const s of Object.keys(WEIGHTS) as Stat[]) {
      lt[s] = [];
      for (const ys of stats) for (let d = d0; d < d1; d++) lt[s].push(ys[d][s]);
    }
    years.forEach((_, yi) => {
      let score = 0;
      for (const s of Object.keys(WEIGHTS) as Stat[]) {
        const cand: number[] = [];
        for (let d = d0; d < d1; d++) cand.push(stats[yi][d][s]);
        score += WEIGHTS[s] * fsStatistic(cand, lt[s]);
      }
      if (score < bestScore) {
        bestScore = score;
        best = yi;
      }
    });
    picked.push(years[best].year);
    for (const k of HOURLY_KEYS) {
      const src = years[best].hourly[k];
      for (let i = d0 * 24; i < d1 * 24; i++) out[k][i] = src[i];
    }
  }

  // Smooth the joins between months (TMY3 uses a six-hour window).
  for (let m = 1; m < 12; m++) {
    const b = MONTH_START_DAY[m] * 24;
    for (const k of ["T", "RH", "ws"] as const) {
      const a = out[k][b - 4], c = out[k][b + 3];
      for (let j = -3; j < 3; j++) out[k][b + j] = a + ((c - a) * (j + 4)) / 7;
    }
  }

  // Ranges across the record: how much a month varies from year to year.
  const tMeanP10: number[] = [], tMeanP90: number[] = [], rainP10: number[] = [], rainP90: number[] = [], rainMean: number[] = [];
  for (let m = 0; m < 12; m++) {
    const s = MONTH_START_DAY[m] * 24, e = s + MONTH_DAYS[m] * 24;
    const tm = years.map((y) => mean(y.hourly.T.slice(s, e)));
    const rm = years.map((y) => y.hourly.rain.slice(s, e).reduce((a, b) => a + b, 0));
    tMeanP10.push(quantile(tm, 0.1));
    tMeanP90.push(quantile(tm, 0.9));
    rainP10.push(quantile(rm, 0.1));
    rainP90.push(quantile(rm, 0.9));
    rainMean.push(mean(rm));
  }

  const rainDaily: number[] = [];
  for (const y of years) for (let d = 0; d < 365; d++) {
    let s = 0;
    for (let i = d * 24; i < d * 24 + 24; i++) s += y.hourly.rain[i];
    rainDaily.push(s);
  }

  return {
    hourly: out,
    picked,
    years: [years[0].year, years[years.length - 1].year],
    ranges: { tMeanP10, tMeanP90, rainP10, rainP90, rainMean },
    rainDaily,
  };
}

/** Build a typical year from a source that already provides one (e.g. PVGIS TMY). */
export function fromSingleYear(h: Hourly) {
  if (h.T.length !== HOURS) throw new Error(`Expected ${HOURS} hours, got ${h.T.length}`);
  return h;
}
