import { describe, expect, it } from "vitest";
import { sunCoords, julianDay, sunPosition, sunTimes, profileAngle } from "../src/core/solar.ts";

describe("NOAA / Meeus solar coordinates", () => {
  it("matches Meeus example 25.a (1992 Oct 13.0 TD): declination -7.78507 deg", () => {
    // JDE 2448908.5. TD - UT was about 59 s in 1992, negligible here.
    const T = (2448908.5 - 2451545) / 36525;
    const { decl } = sunCoords(T);
    expect(decl).toBeCloseTo(-7.78507, 3);
  });

  it("matches Meeus example 28.b equation of time (+13 min 42.7 s)", () => {
    const T = (2448908.5 - 2451545) / 36525;
    expect(sunCoords(T).eqTime).toBeCloseTo(13 + 42.7 / 60, 1);
  });

  it("gives the known extremes of the equation of time", () => {
    // About -14.2 min around 11 February and +16.4 min around 3 November.
    const feb = sunPosition(Date.UTC(2019, 1, 11, 12), 0, 0).eqTime;
    const nov = sunPosition(Date.UTC(2019, 10, 3, 12), 0, 0).eqTime;
    expect(feb).toBeGreaterThan(-14.4);
    expect(feb).toBeLessThan(-14.0);
    expect(nov).toBeGreaterThan(16.2);
    expect(nov).toBeLessThan(16.6);
  });

  it("puts the June solstice declination at +23.44 deg", () => {
    const d = sunPosition(Date.UTC(2024, 5, 20, 20, 51), 0, 0).declination;
    expect(d).toBeCloseTo(23.44, 1);
  });

  it("computes julian day for the J2000 epoch", () => {
    expect(julianDay(Date.UTC(2000, 0, 1, 12))).toBeCloseTo(2451545.0, 6);
  });
});

describe("sun position", () => {
  it("is due south and 90 - lat + decl high at solar noon in June at 40 N", () => {
    const st = sunTimes(2019, 6, 21, 40, -105, -7);
    const ms = Date.UTC(2019, 5, 21) + (st.noon + 7) * 3600000;
    const p = sunPosition(ms, 40, -105);
    expect(p.azimuth).toBeCloseTo(180, 0);
    expect(p.altitude).toBeCloseTo(90 - 40 + 23.44, 1);
  });

  it("rises in the east and sets in the west at the equator on the equinox", () => {
    const st = sunTimes(2019, 3, 20, 0, 0, 0);
    expect(st.sunrise).not.toBeNull();
    const len = st.sunset! - st.sunrise!;
    // Refraction and the sun's radius add about 7 minutes to 12 h.
    expect(len).toBeGreaterThan(12.08);
    expect(len).toBeLessThan(12.16);
    const morning = sunPosition(Date.UTC(2019, 2, 20, 8), 0, 0);
    const evening = sunPosition(Date.UTC(2019, 2, 20, 16), 0, 0);
    expect(morning.azimuth).toBeGreaterThan(80);
    expect(morning.azimuth).toBeLessThan(100);
    expect(evening.azimuth).toBeGreaterThan(260);
    expect(evening.azimuth).toBeLessThan(280);
  });

  it("reports polar night in Tromso in December", () => {
    expect(sunTimes(2019, 12, 21, 69.65, 18.96, 1).polar).toBe("night");
    expect(sunTimes(2019, 6, 21, 69.65, 18.96, 1).polar).toBe("day");
  });

  it("gives a 45 deg profile angle when the sun is 45 deg up and square to the wall", () => {
    expect(profileAngle({ altitude: 45, azimuth: 180 }, 180)).toBeCloseTo(45, 6);
    // Sun 60 deg off the wall normal: tan(profile) = tan(alt)/cos(60) = 2.
    expect(profileAngle({ altitude: 45, azimuth: 240 }, 180)).toBeCloseTo((Math.atan(2) * 180) / Math.PI, 6);
  });
});
