import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { simulate, type SimModel } from "../src/core/thermal.ts";
import { effectiveArea, crossFlow, siteWind, singleSidedFlow, stackFlow, deltaCp } from "../src/core/ventilation.ts";
import { yas, sizeTank } from "../src/core/rain.ts";
import { unpackClimate, HOURS } from "../src/core/climate.ts";
import { designFor } from "../src/core/design.ts";
import { CITIES, DEFAULT_BRIEF } from "../src/core/cities.ts";
import { isOutdoor, UNROOFED, type HouseModel } from "../src/core/house.ts";
import { inside, outward, polylineLength } from "../src/core/geom.ts";
import { shellOf } from "../src/core/shell.ts";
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

  /** Points just inside a polygon, one per edge (robust for thin curved rooms). */
  const probes = (poly: [number, number][]) =>
    poly.map((a, i) => {
      const b = poly[(i + 1) % poly.length];
      const n = outward(a, b);
      return [(a[0] + b[0]) / 2 - n[0] * 0.05, (a[1] + b[1]) / 2 - n[1] * 0.05] as [number, number];
    }).filter((p) => inside(p, poly));
  const overlaps = (h: HouseModel) => {
    for (const a of h.rooms)
      for (const b of h.rooms) {
        if (a === b || a.level !== b.level) continue;
        if (probes(a.poly).some((p) => inside(p, b.poly))) return `${a.id} overlaps ${b.id}`;
      }
    return null;
  };

  it("gives each of the five cities a different plan form", () => {
    const fams = CITIES.map((c) => results[c.id].design.house.form.family);
    expect(new Set(fams).size).toBe(5);
    expect(results.delhi.design.house.form.family).toBe("crescent");
    expect(results.nairobi.design.house.form.family).toBe("ring");
    expect(results.oslo.design.house.form.family).toBe("pebble");
    expect(["twin", "scurve", "arc"]).toContain(results.dhaka.design.house.form.family);
    expect(["scurve", "arc"]).toContain(results.accra.design.house.form.family);
    expect(results.dhaka.design.house.floor.type).toBe("piers");
    expect(results.oslo.design.house.glazing.id).toBe("triple");
  });

  it("offers alternatives from the layout search, best first", () => {
    for (const c of CITIES) {
      const alts = results[c.id].alternatives;
      expect(alts.length).toBeGreaterThanOrEqual(1);
      for (let i = 1; i < alts.length; i++) expect(alts[i].score).toBeLessThanOrEqual(alts[0].score + 1e-9);
    }
    expect(results.accra.alternatives.length).toBeGreaterThanOrEqual(2);
  });

  it("has futuristic, contemporary and simple styles driven by the same moves", () => {
    const accra = load("accra");
    const con = designFor(accra, { ...DEFAULT_BRIEF, style: "contemporary", floods: "unsure" });
    const simple = designFor(accra, { ...DEFAULT_BRIEF, style: "simple", floods: "unsure" });
    const fut = results.accra;
    expect(fut.design.house.roof.form).toBe("shell");
    expect(fut.design.house.walls.some((w) => w.pts.length > 3)).toBe(true); // curved walls
    expect(["bar", "L"]).toContain(con.design.house.form.family);
    expect(simple.design.house.screens).toEqual([]);
    expect(fut.design.house.screens.length).toBeGreaterThan(0);
    expect(con.state).toEqual(fut.state);
  });

  it("sizes eaves by direction from the sun analysis", () => {
    const e = results.accra.design.house.roof.eaveByAz;
    expect(e.length).toBe(24);
    expect(Math.max(...e)).toBeGreaterThan(Math.min(...e));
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
      expect(r.design.areas.gross).toBeLessThan(130);
    });

    it(`${c.name}: plan, walls, openings and roof agree`, () => {
      const h = results[c.id].design.house;
      const sh = shellOf(h);
      // Every outside wall lies on the boundary of its room.
      for (const w of h.walls) {
        const room = h.rooms.find((x) => x.id === w.room)!;
        const ks = new Set(room.poly.map((p) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`));
        for (const p of w.pts) expect(ks.has(`${p[0].toFixed(3)},${p[1].toFixed(3)}`)).toBe(true);
      }
      // Outside wall plus interior wall lengths add up to the room perimeters.
      const perim = h.rooms.filter((x) => !isOutdoor(x)).reduce((s, x) => s + polylineLength([...x.poly, x.poly[0]]), 0);
      const walls = h.walls.reduce((s, w) => s + w.length, 0) + 2 * h.interior.reduce((s, w) => s + w.length, 0);
      expect(Math.abs(walls - perim)).toBeLessThan(0.5);
      // Openings fit inside their walls.
      for (const o of h.openings) {
        const L = (h.walls.find((w) => w.id === o.wall) ?? h.interior.find((w) => w.id === o.wall))!.length;
        expect(o.at - o.width / 2).toBeGreaterThanOrEqual(-1e-6);
        expect(o.at + o.width / 2).toBeLessThanOrEqual(L + 1e-6);
      }
      // The roof covers every roofed room.
      for (const room of h.rooms.filter((x) => !UNROOFED.has(x.kind) && x.level === h.levels - 1)) expect(probes(room.poly).every((p) => inside(p, sh.outline)), `${room.name} not under the roof`).toBe(true);
      expect(sh.surfaceArea).toBeGreaterThanOrEqual(sh.planArea * 0.99);
    });

    it(`${c.name}: the design is at least as comfortable as the typical house`, () => {
      const r = results[c.id];
      if (r.heated) expect(r.design.energy.heatingKWh).toBeLessThan(r.baseline.energy.heatingKWh);
      else expect(r.design.comfort.comfortable).toBeGreaterThanOrEqual(r.baseline.comfort.comfortable);
    });
  }
});

describe("layout search candidates", () => {
  it("always has at least one plan form, for every style, climate and move setting", async () => {
    const { candidates } = await import("../src/core/plan.ts");
    for (const style of ["futuristic", "contemporary", "simple"] as const)
      for (const cls of ["hot-humid", "hot-dry", "mild", "cold"] as const)
        for (const beds of [1, 2, 3] as const)
          for (let b = 0; b < 16; b++) {
            const inp = { style, cls, beds, eqAz: b & 8 ? 0 : 180, windAz: 200, westShade: !!(b & 1), crossVent: !!(b & 2), courtyard: !!(b & 4) && beds >= 2, compactWarm: cls === "cold", axisEW: b % 3 !== 0, heavyRain: b === 3 };
            expect(candidates(inp).length, JSON.stringify(inp)).toBeGreaterThan(0);
          }
  });
});
