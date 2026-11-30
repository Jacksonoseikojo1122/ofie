import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { simulate, type SimModel } from "../src/core/thermal.ts";
import { effectiveArea, crossFlow, siteWind, singleSidedFlow, stackFlow, deltaCp } from "../src/core/ventilation.ts";
import { yas, sizeTank } from "../src/core/rain.ts";
import { unpackClimate, HOURS } from "../src/core/climate.ts";
import { designFor } from "../src/core/design.ts";
import { CITIES, DEFAULT_BRIEF } from "../src/core/cities.ts";
import { isOutdoor, type HouseModel } from "../src/core/house.ts";
import { constantClimate, fixtureClimate } from "./fixture.ts";

/** A one-zone box with no sun, no roof node coupling and no ground contact. */
function box(over: Partial<SimModel> = {}): SimModel {
  return {
    Af: 50,
    volume: 135,
    walls: [{ az: 0, area: 60, U: 0.5, alpha: 0, screen: 0 }],
    windows: [{ az: 180, area: 6, U: 3, gEff: 0, P: 0, e: 0, H: 1.2, screen: 0, openable: 0, high: false }],
    floor: { area: 50, U: 0, ground: false },
    roof: { ceilArea: 0, planArea: 50, alpha: 0, emissivity: 0, uDeck: 1, uCeil: 0, voidAch: 0, voidVolume: 0, C: 1e5, slab: false },
    Cm: 50 * 165000,
    Am: 50 * 2.5,
    infiltrationAch: 0.5,
    control: "cold-climate",
    cross: 0,
    stackHeight: 0,
    fans: false,
    terrain: "suburban",
    eavesHeight: 3,
    people: 0,
    skyLoss: false,
    ...over,
  };
}

/** Steady-state conductance from the air node to outside for the 5R1C network (hand derivation, ISO 13790 annex C). */
function hTotal(m: SimModel) {
  const At = 4.5 * m.Af;
  const His = 3.45 * At, Hms = 9.1 * m.Am;
  const Hop = m.walls.reduce((s, w) => s + w.U * w.area, 0);
  const Hem = 1 / (1 / Hop - 1 / Hms);
  const Hw = m.windows.reduce((s, w) => s + w.U * w.area, 0);
  const Hve = (1200 * m.infiltrationAch * m.volume) / 3600;
  const throughSurface = 1 / (1 / His + 1 / (Hw + 1 / (1 / Hms + 1 / Hem)));
  return Hve + throughSurface;
}

const zeros = new Array(24).fill(0);

describe("5R1C thermal model, hand-checked cases", () => {
  it("settles at the outdoor temperature with no gains", () => {
    const r = simulate(constantClimate(20), box(), { heatSet: null, coolSet: null, gainProfile: zeros });
    expect(r.tAir[HOURS - 1]).toBeCloseTo(20, 3);
    expect(r.tOp[HOURS - 1]).toBeCloseTo(20, 3);
  });

  it("needs heating power equal to H_total x (set point - outdoor) at steady state", () => {
    const m = box();
    const r = simulate(constantClimate(0), m, { heatSet: 20, coolSet: null, gainProfile: zeros });
    const expected = hTotal(m) * 20;
    expect(r.heating[HOURS - 1]).toBeGreaterThan(expected * 0.99);
    expect(r.heating[HOURS - 1]).toBeLessThan(expected * 1.01);
    expect(r.tAir[HOURS - 1]).toBeCloseTo(20, 2);
    // Over a year: power x 8760 h.
    expect(r.heatingKWh).toBeCloseTo((expected * HOURS) / 1000, -1);
  });

  it("matches the steady-state temperature rise for a constant internal gain", () => {
    // With all gains split as ISO 13790 does, the steady air temperature is
    // above outdoor by between phi/H_total (all to air) and the network limit;
    // check the energy balance instead: heat in = heat out.
    const m = box();
    const phi = 1000;
    const r = simulate(constantClimate(10), m, { heatSet: null, coolSet: null, gainProfile: new Array(24).fill(phi) });
    const ta = r.tAir[HOURS - 1], top = r.tOp[HOURS - 1];
    const ts = (top - 0.3 * ta) / 0.7;
    const Hve = (1200 * 0.5 * m.volume) / 3600;
    const Hw = 18;
    const At = 4.5 * m.Af, Hms = 9.1 * m.Am;
    const Hop = 30;
    const Hem = 1 / (1 / Hop - 1 / Hms);
    // Mass node at steady state: Hem (tm - te) = phi_m + Hms (ts - tm) -> solve for tm via flows.
    // Total loss = Hve (ta - te) + Hw (ts - te) + Hem (tm - te); tm from the series path.
    const phiM = (m.Am / At) * 0.5 * phi;
    const tm = (phiM + Hms * ts + Hem * 10) / (Hms + Hem);
    const out = Hve * (ta - 10) + Hw * (ts - 10) + Hem * (tm - 10);
    expect(out).toBeGreaterThan(phi * 0.99);
    expect(out).toBeLessThan(phi * 1.01);
  });

  it("loses a little heat to the sky through the walls (ISO 13790 11.3.5)", () => {
    const r = simulate(constantClimate(20), box({ skyLoss: true }), { heatSet: null, coolSet: null, gainProfile: zeros });
    expect(r.tAir[HOURS - 1]).toBeLessThan(20);
    expect(r.tAir[HOURS - 1]).toBeGreaterThan(19);
  });

  it("damps a daily swing more with more thermal mass", () => {
    const c = fixtureClimate({ dailyAmp: 6, sun: 0, wind: 0 });
    const light = simulate(c, box({ Cm: 50 * 80000 }), { heatSet: null, coolSet: null, gainProfile: zeros });
    const heavy = simulate(c, box({ Cm: 50 * 370000, Am: 50 * 3.5 }), { heatSet: null, coolSet: null, gainProfile: zeros });
    const swing = (a: Float32Array) => {
      let mx = -Infinity, mn = Infinity;
      for (let i = 200 * 24; i < 201 * 24; i++) {
        mx = Math.max(mx, a[i]);
        mn = Math.min(mn, a[i]);
      }
      return mx - mn;
    };
    expect(swing(heavy.tOp)).toBeLessThan(swing(light.tOp));
    expect(swing(light.tOp)).toBeLessThan(12); // outdoor swing is 12 K
  });

  it("warms the house when the roof is hot and the ceiling is uninsulated", () => {
    const c = fixtureClimate({ sun: 1 });
    const roof = (uCeil: number) => box({ roof: { ceilArea: 50, planArea: 60, alpha: 0.7, emissivity: 0.4, uDeck: 6, uCeil, voidAch: 3, voidVolume: 40, C: 50 * 12000, slab: false } });
    const bare = simulate(c, roof(2.2), { heatSet: null, coolSet: null, gainProfile: zeros });
    const ins = simulate(c, roof(0.45), { heatSet: null, coolSet: null, gainProfile: zeros });
    expect(Math.max(...bare.tOp)).toBeGreaterThan(Math.max(...ins.tOp));
    expect(Math.max(...bare.tRoof)).toBeGreaterThan(40);
  });
});

describe("natural ventilation (CIBSE AM10)", () => {
  it("combines openings in series", () => {
    expect(effectiveArea(1, 1)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(effectiveArea(2, 0)).toBe(0);
  });
  it("gives Q = Cd A U sqrt(dCp) for cross ventilation", () => {
    expect(crossFlow(1, 2, 0.64)).toBeCloseTo(0.61 * 1 * 2 * 0.8, 6);
  });
  it("gives 0.025 A U for single-sided ventilation", () => {
    expect(singleSidedFlow(2, 3)).toBeCloseTo(0.15, 6);
  });
  it("gives a stack flow that grows with the square root of height and temperature difference", () => {
    const q1 = stackFlow(1, 1, 4, 25), q4 = stackFlow(1, 4, 4, 25);
    expect(q4 / q1).toBeCloseTo(2, 6);
    expect(stackFlow(1, 1, -1, 25)).toBe(0);
  });
  it("reduces wind from a 10 m open-country reading to a suburban window height", () => {
    expect(siteWind(10, 10, "open")).toBeCloseTo(10, 6);
    expect(siteWind(10, 3, "suburban")).toBeGreaterThan(4.5);
    expect(siteWind(10, 3, "suburban")).toBeLessThan(6.5);
    expect(siteWind(10, 3, "urban")).toBeLessThan(siteWind(10, 3, "suburban"));
  });
  it("has the largest pressure difference with wind square to the wall", () => {
    expect(deltaCp(0)).toBeGreaterThan(deltaCp(45));
    expect(deltaCp(45)).toBeGreaterThan(deltaCp(90));
  });
});

describe("rain tank (yield after spillage)", () => {
  it("matches a hand-worked four-day case", () => {
    // 10 mm on 10 m2, runoff 1, filter 0.9 -> 90 L on day 1. Demand 40 L/day, tank 100 L.
    // Day 1: Y=0 (empty), V=90. Day 2: Y=40, V=50. Day 3: Y=40, V=10. Day 4: Y=10 (short), V=0.
    const r = yas([10, 0, 0, 0], 10, 1, 40, 100, 4);
    expect(r.reliability).toBeCloseTo(0.5, 6);
    expect(r.efficiency).toBeCloseTo(90 / 160, 6);
  });
  it("never gets worse with a bigger tank", () => {
    const rain = Array.from({ length: 365 * 3 }, (_, d) => (d % 30 < 8 ? 12 : 0));
    const s = sizeTank(rain, 80, 0.85, 120);
    for (let i = 1; i < s.runs.length; i++) expect(s.runs[i].reliability).toBeGreaterThanOrEqual(s.runs[i - 1].reliability);
  });
});

describe("generated houses for the demo cities", () => {
  const load = (id: string) => unpackClimate(JSON.parse(readFileSync(`public/climate/${id}.json`, "utf8")));
  const results = Object.fromEntries(CITIES.map((c) => [c.id, designFor(load(c.id), { ...DEFAULT_BRIEF, floods: c.floods })]));

  const overlaps = (h: HouseModel) => {
    const rs = h.rooms;
    for (let i = 0; i < rs.length; i++)
      for (let j = i + 1; j < rs.length; j++) {
        const a = rs[i], b = rs[j];
        if (a.level !== b.level) continue;
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.d, b.y + b.d) - Math.max(a.y, b.y);
        if (ox > 1e-6 && oy > 1e-6) return `${a.id}/${b.id}`;
      }
    return null;
  };

  it("chooses a different layout for each kind of climate", () => {
    expect(results.accra.design.house.typology).toBe("split");
    expect(results.delhi.design.house.typology).toBe("courtyard");
    expect(results.nairobi.design.house.typology).toBe("compact");
    expect(results.dhaka.design.house.typology).toBe("split");
    expect(results.oslo.design.house.typology).toBe("compact2");
    expect(results.dhaka.design.house.floor.height).toBeGreaterThanOrEqual(0.9);
    expect(results.accra.design.house.floor.height).toBeLessThan(0.5);
    expect(results.oslo.design.house.glazing.id).toBe("triple");
  });

  it("has a modern and a simple style driven by the same moves", () => {
    const accra = load("accra");
    const simple = designFor(accra, { ...DEFAULT_BRIEF, style: "simple", floods: "unsure" });
    const modern = results.accra;
    expect(modern.design.house.roof.form).toBe("wave");
    expect(modern.design.house.screens).toContain("W");
    expect(simple.design.house.roof.form).toBe("mono");
    expect(simple.design.house.screens).toEqual([]);
    expect(simple.design.house.typology).toBe(modern.design.house.typology);
    expect(results.dhaka.design.house.floor.type).toBe("piers");
    expect(results.delhi.design.house.pool).not.toBeNull();
    expect(results.nairobi.design.house.rooms.some((r) => r.kind === "terrace")).toBe(true);
  });

  for (const c of CITIES) {
    it(`${c.name}: rooms do not overlap, every room has a door, habitable rooms have windows, area is near the brief`, () => {
      const r = results[c.id];
      const h = r.design.house;
      expect(overlaps(h)).toBeNull();
      for (const room of h.rooms.filter((x) => !isOutdoor(x))) {
        if (room.kind === "stair" && room.level === 1) continue;
        const hasDoor = h.openings.some((o) => (o.kind === "door" || o.kind === "glazedDoor") && (o.room === room.id || h.interior.some((w) => w.id === o.wall && w.rooms.includes(room.id))));
        expect(hasDoor, `${room.name} has no door`).toBe(true);
        if (room.kind === "bed" || room.kind === "living" || room.kind === "kitchen") {
          expect(h.openings.some((o) => o.room === room.id && (o.kind === "window" || o.kind === "louvre" || o.kind === "glazedDoor")), `${room.name} has no window`).toBe(true);
        }
      }
      expect(r.design.areas.gross).toBeGreaterThan(75);
      expect(r.design.areas.gross).toBeLessThan(120);
    });

    it(`${c.name}: the design is at least as comfortable as the typical house`, () => {
      const r = results[c.id];
      if (r.heated) expect(r.design.energy.heatingKWh).toBeLessThan(r.baseline.energy.heatingKWh);
      else expect(r.design.comfort.comfortable).toBeGreaterThanOrEqual(r.baseline.comfort.comfortable);
    });
  }
});
