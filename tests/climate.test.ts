import { describe, expect, it } from "vitest";
import { koppen, mahoney, type Monthly } from "../src/core/diagnose.ts";
import { fsStatistic, buildTypicalYear, splitYears, fillGaps } from "../src/core/typical.ts";
import { snapCell, packClimate, unpackClimate, dewPoint, humidityRatio, wetBulb } from "../src/core/climate.ts";
import { parseOpenMeteo, parseNasaPower, standardOffset } from "../src/core/sources.ts";
import { fixtureClimate } from "./fixture.ts";

describe("Koppen-Geiger", () => {
  it("classifies an always-hot, always-wet place as Af", () => {
    expect(koppen(new Array(12).fill(27), new Array(12).fill(200), 1)).toBe("Af");
  });
  it("classifies an Oslo-like record as Dfb", () => {
    const t = [-3, -3, 0, 5, 11, 15, 17, 16, 11, 6, 1, -2];
    const p = [55, 40, 50, 45, 55, 70, 85, 90, 80, 85, 75, 55];
    expect(koppen(t, p, 60)).toBe("Dfb");
  });
  it("classifies a hot dry record as BWh", () => {
    expect(koppen([20, 22, 26, 30, 34, 35, 35, 34, 32, 28, 24, 20], [2, 2, 1, 1, 0, 0, 0, 0, 0, 1, 2, 2], 25)).toBe("BWh");
  });
  it("classifies a Nairobi-like highland record as a temperate C class", () => {
    const t = [19, 20, 20, 19.5, 18.5, 17, 16, 16.5, 18, 19, 18.5, 18.5];
    const p = [60, 50, 90, 200, 140, 40, 20, 25, 30, 60, 150, 90];
    expect(koppen(t, p, -1.3)).toMatch(/^C[swf]b$/);
  });
});

describe("Mahoney Tables", () => {
  const m = (tMax: number, tMin: number, rh: number, rain: number): Monthly => ({
    tMean: (tMax + tMin) / 2,
    tMaxMean: tMax,
    tMinMean: tMin,
    tMax,
    tMin,
    rhMean: rh,
    rhMaxMean: rh + 10,
    rhMinMean: rh - 10,
    rain,
    wind: 3,
    ghiDay: 5,
    noonAlt: 80,
  });
  it("flags air movement (H1) every month for a hot humid place", () => {
    const r = mahoney(new Array(12).fill(0).map(() => m(31, 24, 80, 100)));
    expect(r.totals.H1).toBe(12);
    const ids = r.recommendations.map((x) => x.id);
    expect(ids).toContain("air-single-banked");
    expect(ids).toContain("walls-light");
  });
  it("calls for thermal storage (A1), a courtyard and heavy walls where days and nights differ a lot", () => {
    const r = mahoney(new Array(12).fill(0).map(() => m(36, 20, 35, 5)));
    expect(r.totals.A1).toBe(12);
    const ids = r.recommendations.map((x) => x.id);
    expect(ids).toContain("layout-courtyard");
    expect(ids).toContain("walls-heavy");
  });
});

describe("typical year", () => {
  it("FS statistic is zero for identical samples and grows with a shift", () => {
    const a = Array.from({ length: 30 }, (_, i) => i);
    expect(fsStatistic(a, a)).toBeCloseTo(0, 1);
    expect(fsStatistic(a.map((x) => x + 10), a)).toBeGreaterThan(fsStatistic(a.map((x) => x + 2), a));
  });

  it("picks the middle year when years differ only by a constant offset", () => {
    const years = 3;
    const n = 365 * 24 * years;
    const start = Date.UTC(2017, 0, 1); // 2017-2019: no leap years
    const h = { T: [] as number[], RH: [] as number[], ws: [] as number[], wd: [] as number[], ghi: [] as number[], dni: [] as number[], dhi: [] as number[], rain: [] as number[], cloud: [] as number[] };
    for (let i = 0; i < n; i++) {
      const y = Math.floor(i / 8760);
      const off = [-2, 0, 2][y];
      const hr = i % 24;
      h.T.push(25 + off + 4 * Math.sin(((hr - 9) / 24) * 2 * Math.PI));
      h.RH.push(70);
      h.ws.push(3 + off * 0.5);
      h.wd.push(200);
      const s = Math.max(0, Math.sin(((hr - 6) / 12) * Math.PI));
      h.ghi.push(800 * s * (1 + off * 0.05));
      h.dni.push(600 * s * (1 + off * 0.05));
      h.dhi.push(200 * s);
      h.rain.push(hr === 15 ? 1 : 0);
      h.cloud.push(40);
    }
    const ty = buildTypicalYear({ start, hourly: h });
    expect(ty.picked).toEqual(new Array(12).fill(2018));
    expect(ty.hourly.T.length).toBe(8760);
    expect(ty.rainDaily.length).toBe(365 * 3);
    expect(ty.ranges.tMeanP90[0]).toBeGreaterThan(ty.ranges.tMeanP10[0]);
  });

  it("drops 29 February when splitting leap years", () => {
    const n = 366 * 24;
    const z = () => new Array(n).fill(0);
    const ys = splitYears({ start: Date.UTC(2020, 0, 1), hourly: { T: z(), RH: z(), ws: z(), wd: z(), ghi: z(), dni: z(), dhi: z(), rain: z(), cloud: z() } });
    expect(ys.length).toBe(1);
    expect(ys[0].hourly.T.length).toBe(8760);
  });

  it("fills gaps linearly", () => {
    expect(fillGaps([null, 1, null, 3, null])).toEqual([1, 1, 2, 3, 3]);
  });
});

describe("climate helpers", () => {
  it("snaps to the 0.1 degree grid", () => {
    expect(snapCell(5.6037, -0.187).cell).toBe("5.6,-0.2");
    expect(snapCell(-1.2921, 36.8219).cell).toBe("-1.3,36.8");
    expect(snapCell(0.04, -0.04).cell).toBe("0.0,0.0");
  });
  it("round-trips the packed format", () => {
    const c = fixtureClimate();
    const back = unpackClimate(JSON.parse(JSON.stringify(packClimate(c))));
    expect(back.hourly.T[100]).toBeCloseTo(c.hourly.T[100], 1);
    expect(back.hourly.ghi.length).toBe(8760);
  });
  it("psychrometrics agree with ASHRAE table values", () => {
    // 25 C, 50 % RH at sea level: dew point 13.9 C, humidity ratio 9.9 g/kg.
    expect(dewPoint(25, 50)).toBeCloseTo(13.9, 0);
    expect(humidityRatio(25, 50)).toBeCloseTo(9.9, 0);
    // Stull (2011) worked example: 20 C and 50 % RH give a wet bulb of 13.7 C.
    expect(wetBulb(20, 50)).toBeCloseTo(13.7, 0);
  });
  it("finds standard UTC offsets from IANA names", () => {
    expect(standardOffset("Africa/Accra")).toBe(0);
    expect(standardOffset("Asia/Kolkata")).toBe(5.5);
    expect(standardOffset("Europe/Oslo")).toBe(1);
    expect(standardOffset("Africa/Nairobi")).toBe(3);
  });
});

describe("source parsers", () => {
  it("parses an Open-Meteo archive response", () => {
    const time = Array.from({ length: 48 }, (_, i) => new Date(Date.UTC(2019, 0, 1, i)).toISOString().slice(0, 16));
    const v = (x: number) => new Array(48).fill(x) as (number | null)[];
    const { rec, elevation } = parseOpenMeteo(({
      latitude: 5.6,
      longitude: -0.2,
      elevation: 31,
      hourly: {
        time,
        temperature_2m: v(27),
        relative_humidity_2m: v(80),
        wind_speed_10m: v(3),
        wind_direction_10m: v(220),
        shortwave_radiation: v(0),
        direct_normal_irradiance: v(0),
        diffuse_radiation: v(0),
        precipitation: [null, ...v(0).slice(1)],
        cloud_cover: v(50),
      },
    }) as unknown as Parameters<typeof parseOpenMeteo>[0]);
    expect(elevation).toBe(31);
    expect(rec.start).toBe(Date.UTC(2019, 0, 1));
    expect(rec.hourly.T[0]).toBe(27);
    expect(rec.hourly.rain[0]).toBe(0);
  });
  it("parses NASA POWER hourly JSON and treats -999 as missing", () => {
    const T: Record<string, number> = { "2019010100": 10, "2019010101": -999, "2019010102": 12 };
    const p = { properties: { parameter: { T2M: T, RH2M: { "2019010100": 50, "2019010101": 50, "2019010102": 50 } } } };
    const { rec } = parseNasaPower([p]);
    expect(rec.start).toBe(Date.UTC(2019, 0, 1, 0));
    expect(rec.hourly.T).toEqual([10, 11, 12]);
    expect(rec.hourly.ws).toEqual([0, 0, 0]);
  });
});
