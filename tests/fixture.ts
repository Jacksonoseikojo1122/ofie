// A synthetic typical year for tests: smooth daily and yearly cycles.
import { HOURS, type ClimateYear } from "../src/core/climate.ts";

export function fixtureClimate(opts: { lat?: number; tMean?: number; dailyAmp?: number; yearAmp?: number; rh?: number; sun?: number; wind?: number } = {}): ClimateYear {
  const lat = opts.lat ?? 5.6;
  const tMean = opts.tMean ?? 27, dA = opts.dailyAmp ?? 3, yA = opts.yearAmp ?? 1.5;
  const T: number[] = [], RH: number[] = [], ws: number[] = [], wd: number[] = [], ghi: number[] = [], dni: number[] = [], dhi: number[] = [], rain: number[] = [], cloud: number[] = [];
  for (let i = 0; i < HOURS; i++) {
    const hr = i % 24, day = Math.floor(i / 24);
    T.push(tMean + yA * Math.cos(((day - 60) / 365) * 2 * Math.PI) + dA * Math.sin(((hr - 9) / 24) * 2 * Math.PI));
    RH.push(opts.rh ?? 75);
    ws.push(opts.wind ?? 3);
    wd.push(210);
    const s = Math.max(0, Math.sin(((hr - 6) / 12) * Math.PI)) * (opts.sun ?? 1);
    ghi.push(900 * s);
    dni.push(650 * s);
    dhi.push(220 * s);
    rain.push(hr === 16 && day % 4 === 0 ? 8 : 0);
    cloud.push(40);
  }
  const z = new Array(12).fill(0);
  return {
    lat, lon: 0, cell: "fixture", elevation: 10, tz: "UTC", utcOffset: 0, source: "fixture", attribution: "test", years: [2015, 2024], picked: new Array(12).fill(2019), missing: [], created: "",
    hourly: { T, RH, ws, wd, ghi, dni, dhi, rain, cloud },
    ranges: { tMeanP10: z, tMeanP90: z, rainP10: z, rainP90: z, rainMean: new Array(12).fill(60) },
    rainDaily: Array.from({ length: 365 * 3 }, (_, d) => (d % 4 === 0 ? 8 : 0)),
  };
}

/** Constant weather: fixed temperature, no sun, no wind. For hand-checked thermal cases. */
export function constantClimate(T: number): ClimateYear {
  const c = fixtureClimate();
  const f = (x: number) => new Array(HOURS).fill(x);
  c.hourly = { T: f(T), RH: f(50), ws: f(0), wd: f(0), ghi: f(0), dni: f(0), dhi: f(0), rain: f(0), cloud: f(100) };
  return c;
}
