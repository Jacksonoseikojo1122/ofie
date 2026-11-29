// Rainwater harvesting estimates.
//
// Yield: roof plan area x rainfall x runoff coefficient x first-flush and
// filter efficiency (Thomas & Martinson 2007). Tank performance: daily
// yield-after-spillage (YAS) behavioural model, Fewkes & Butler (2000):
//   Y_t = min(D_t, V_{t-1})
//   V_t = min(V_{t-1} + Q_t - Y_t, S - Y_t)
// run on every day of the ten-year record, so the result covers wet and
// dry years, not only the typical one.

export const RUNOFF = { metal: 0.85, tile: 0.7, concrete: 0.75 } as const;
export const FILTER_EFFICIENCY = 0.9;

export function annualYieldLitres(roofPlanArea: number, rainMm: number, runoff: number) {
  return roofPlanArea * rainMm * runoff * FILTER_EFFICIENCY;
}

export type TankRun = { litres: number; reliability: number; efficiency: number; dryYearReliability: number };

/** Run YAS for one tank size. rain: daily mm; demand: litres/day. */
export function yas(rain: number[], roofPlanArea: number, runoff: number, demand: number, tank: number, daysPerYear = 365): TankRun {
  let V = 0;
  let met = 0, supplied = 0;
  const years = Math.max(1, Math.floor(rain.length / daysPerYear));
  const metByYear = new Array(years).fill(0);
  for (let t = 0; t < rain.length; t++) {
    const Q = rain[t] * roofPlanArea * runoff * FILTER_EFFICIENCY;
    const Y = Math.min(demand, V);
    V = Math.min(V + Q - Y, tank - Y);
    if (Y >= demand - 1e-9) {
      met++;
      metByYear[Math.min(years - 1, Math.floor(t / daysPerYear))]++;
    }
    supplied += Y;
  }
  return {
    litres: tank,
    reliability: rain.length ? met / rain.length : 0,
    efficiency: rain.length ? supplied / (demand * rain.length) : 0,
    dryYearReliability: Math.min(...metByYear.map((m) => m / daysPerYear)),
  };
}

export const TANK_SIZES = [2000, 5000, 10000, 20000];

/** Compare tank sizes and pick the smallest that gets within 5 points of
 *  the best reliability (bigger tanks past that point cost more for little). */
export function sizeTank(rain: number[], roofPlanArea: number, runoff: number, demand: number) {
  const runs = TANK_SIZES.map((s) => yas(rain, roofPlanArea, runoff, demand, s));
  const best = Math.max(...runs.map((r) => r.reliability));
  const pick = runs.find((r) => r.reliability >= best - 0.05) ?? runs[runs.length - 1];
  return { runs, pick, demand };
}
