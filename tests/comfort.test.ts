import { describe, expect, it } from "vitest";
import { adaptiveAshrae, adaptiveEn16798, airSpeedAllowance, heatIndex, runningMean, classify } from "../src/core/comfort.ts";

describe("ASHRAE 55 adaptive model", () => {
  it("t_cmf = 0.31 t_pma + 17.8 with an 80 % band of +/- 3.5 K", () => {
    // Same numbers as pythermalcomfort adaptive_ashrae(t_running_mean=20): 24.0, 20.5, 27.5.
    const b = adaptiveAshrae(20);
    expect(b.neutral).toBeCloseTo(24.0, 6);
    expect(b.lo).toBeCloseTo(20.5, 6);
    expect(b.hi).toBeCloseTo(27.5, 6);
    expect(b.applicable).toBe(true);
    expect(adaptiveAshrae(20, 90).hi).toBeCloseTo(26.5, 6);
  });

  it("is only valid from 10 to 33.5 C and clamps outside", () => {
    expect(adaptiveAshrae(5).applicable).toBe(false);
    expect(adaptiveAshrae(5).neutral).toBeCloseTo(0.31 * 10 + 17.8, 6);
    expect(adaptiveAshrae(35).applicable).toBe(false);
    expect(adaptiveAshrae(35).neutral).toBeCloseTo(0.31 * 33.5 + 17.8, 6);
  });

  it("raises the upper limit with air speed in the standard's steps", () => {
    expect(airSpeedAllowance(0.3)).toBe(0);
    expect(airSpeedAllowance(0.6)).toBe(1.2);
    expect(airSpeedAllowance(0.9)).toBe(1.8);
    expect(airSpeedAllowance(1.5)).toBe(2.2);
  });
});

describe("EN 16798-1 adaptive model", () => {
  it("t_cmf = 0.33 t_rm + 18.8, category II -4/+3 K", () => {
    const b = adaptiveEn16798(20, 2);
    expect(b.neutral).toBeCloseTo(25.4, 6);
    expect(b.hi).toBeCloseTo(28.4, 6);
    expect(b.lo).toBeCloseTo(21.4, 6);
  });
});

describe("running mean and helpers", () => {
  it("returns the constant for a constant series", () => {
    const rm = runningMean(new Array(365).fill(21.5));
    expect(rm.every((x) => Math.abs(x - 21.5) < 1e-9)).toBe(true);
  });
  it("lags a step change with alpha 0.8", () => {
    const d = new Array(365).fill(10);
    for (let i = 100; i < 365; i++) d[i] = 20;
    // Make December 10 C too, so the cyclic warm-up starts at 10.
    for (let i = 330; i < 365; i++) d[i] = 10;
    const rm = runningMean(d);
    expect(rm[100]).toBeCloseTo(10, 6);
    expect(rm[101]).toBeCloseTo(12, 6); // 0.2 * 20 + 0.8 * 10
  });
  it("classifies hours", () => {
    expect(classify(25, 22, 28)).toBe("ok");
    expect(classify(29, 22, 28)).toBe("warm");
    expect(classify(31, 22, 28)).toBe("hot");
    expect(classify(21, 22, 28)).toBe("cool");
    expect(classify(18, 22, 28)).toBe("cold");
  });
});

describe("heat index (NWS)", () => {
  it("matches the NWS table: 90 F and 70 % RH gives about 106 F", () => {
    expect(heatIndex((90 - 32) / 1.8, 70)).toBeCloseTo((106 - 32) / 1.8, 0);
  });
  it("matches the NWS table: 100 F and 40 % RH gives about 109 F", () => {
    expect(heatIndex((100 - 32) / 1.8, 40)).toBeCloseTo((109 - 32) / 1.8, 0);
  });
  it("stays close to air temperature when mild", () => {
    expect(Math.abs(heatIndex(22, 50) - 22)).toBeLessThan(1.5);
  });
});
