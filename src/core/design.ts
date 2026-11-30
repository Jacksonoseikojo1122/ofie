// The whole pipeline: climate -> diagnosis -> moves -> house -> simulation
// -> comfort, rain and materials. Pure and synchronous, so it runs the same
// in the browser, in a worker, in Node scripts and in tests.

import { HOURS, type ClimateYear, localHourOf, monthOfHour, dayOfHour, rhAt } from "./climate.ts";
import { adaptiveAshrae, airSpeedAllowance, classify, heatIndex, STATIC_BAND, type ComfortClass } from "./comfort.ts";
import { diagnose, type Diagnosis } from "./diagnose.ts";
import { generateBaseline, generateHouse, areas } from "./generator.ts";
import { polygonArea, roofOutline, type Brief, type HouseModel } from "./house.ts";
import { materials } from "./materials.ts";
import { sizeTank, RUNOFF, annualYieldLitres } from "./rain.ts";
import { analyse, chooseMoves, type Analysis, type MoveId, type MoveResult, type MoveState } from "./strategies.ts";
import { simModel, simulate, type SimResult } from "./thermal.ts";

export type ComfortSummary = {
  hours: Record<ComfortClass, number>;
  /** Share of all hours in the comfort band (0-1). */
  comfortable: number;
  /** Mean distance outside the band (K, + too warm, - too cool), month x local hour. */
  grid: number[][];
  peakOp: number;
  minOp: number;
  /** Hours with an indoor heat index above 32 deg C ("extreme caution", NWS). */
  heatStress: number;
  /** Hours where the adaptive model was outside its valid range. */
  outsideModel: number;
  /** Hours judged against the fixed 20-26 deg C band (heated homes in cold weather). */
  staticHours: number;
};

export function evaluateComfort(c: ClimateYear, d: Diagnosis, sim: SimResult, heated: boolean): ComfortSummary {
  const hours: Record<ComfortClass, number> = { cold: 0, cool: 0, ok: 0, warm: 0, hot: 0 };
  const sum = Array.from({ length: 12 }, () => new Array(24).fill(0));
  const n = Array.from({ length: 12 }, () => new Array(24).fill(0));
  let heatStress = 0, outsideModel = 0, staticHours = 0, peak = -Infinity, low = Infinity;
  for (let i = 0; i < HOURS; i++) {
    const tpma = d.tpmaDaily[dayOfHour(i)];
    const top = sim.tOp[i];
    let lo: number, hi: number;
    if (heated && tpma < 10) {
      lo = STATIC_BAND.lo;
      hi = STATIC_BAND.hi;
      staticHours++;
    } else {
      const b = adaptiveAshrae(tpma);
      if (!b.applicable) outsideModel++;
      lo = b.lo;
      hi = b.hi + (top > 25 ? airSpeedAllowance(sim.airSpeed[i]) : 0);
    }
    const k = classify(top, lo, hi);
    hours[k]++;
    const m = monthOfHour(i), hr = Math.floor(localHourOf(i, c.utcOffset));
    sum[m][hr] += top > hi ? top - hi : top < lo ? top - lo : 0;
    n[m][hr]++;
    peak = Math.max(peak, top);
    low = Math.min(low, top);
    const rhIn = rhAt(sim.tAir[i], c.hourly.T[i], c.hourly.RH[i]);
    if (heatIndex(sim.tAir[i], rhIn) > 32) heatStress++;
  }
  return {
    hours,
    comfortable: hours.ok / HOURS,
    grid: sum.map((row, m) => row.map((s, h) => (n[m][h] ? s / n[m][h] : 0))),
    peakOp: peak,
    minOp: low,
    heatStress,
    outsideModel,
    staticHours,
  };
}

export type Energy = {
  /** Heating need to keep 20 deg C, kWh of heat per year (cold climates). */
  heatingKWh: number;
  /** Electricity for air-conditioning to 26 deg C with windows shut, kWh/yr, assuming COP 3. Sensible load only. */
  acKWh: number;
};

export type Variant = {
  house: HouseModel;
  sim: SimResult;
  comfort: ComfortSummary;
  energy: Energy;
  areas: ReturnType<typeof areas>;
};

const COP = 3;

function runVariant(c: ClimateYear, d: Diagnosis, house: HouseModel, heated: boolean, withEnergy = true): Variant {
  const m = simModel(house);
  const sim = simulate(c, m, { heatSet: heated ? 21 : null, coolSet: null });
  const comfort = evaluateComfort(c, d, sim, heated);
  let acKWh = 0;
  if (withEnergy && !heated) {
    const ac = simulate(c, m, { heatSet: null, coolSet: 26 });
    acKWh = ac.coolingKWh / COP;
  }
  return { house, sim, comfort, energy: { heatingKWh: sim.heatingKWh, acKWh }, areas: areas(house) };
}

const diagCache = new WeakMap<object, { d: Diagnosis; a: Analysis }>();
export function diagnoseCached(c: ClimateYear) {
  let x = diagCache.get(c.hourly);
  if (!x) {
    const d = diagnose(c);
    x = { d, a: analyse(c, d) };
    diagCache.set(c.hourly, x);
  }
  return x;
}

function attachTank(c: ClimateYear, d: Diagnosis, house: HouseModel, on: boolean) {
  if (!on) return null;
  const b = house.bounds;
  const plan = polygonArea(roofOutline(house));
  const runoff = house.roof.form === "flat" ? RUNOFF.concrete : house.roof.covering.includes("tile") ? RUNOFF.tile : RUNOFF.metal;
  const demand = house.brief.people * 25;
  const rain = c.rainDaily.length ? c.rainDaily : [];
  const yearly = annualYieldLitres(plan, d.rainYear, runoff);
  if (!rain.length) return { plan, runoff, demand, yearly, sizing: null };
  const sizing = sizeTank(rain, plan, runoff, demand);
  const wet = house.rooms.find((r) => r.kind === "kitchen") ?? house.rooms[0];
  const low = house.roof.lowSide;
  if (house.roof.form === "butterfly") {
    // The valley gutter runs along the middle and drains off the west end.
    const r = Math.sqrt(sizing.pick.litres / 1000 / (Math.PI * 2));
    house.tank = { litres: sizing.pick.litres, x: b.x0 - house.roof.overhang.W - r - 0.3, y: (b.y0 + b.y1) / 2 };
  } else {
    const y = low === "N" ? b.y0 - house.roof.overhang.N - 0.9 : b.y1 + house.roof.overhang.S + 0.9;
    house.tank = { litres: sizing.pick.litres, x: wet.x + wet.w / 2, y };
  }
  return { plan, runoff, demand, yearly, sizing };
}

/** Moves the simulation is allowed to overrule. Typology moves (courtyard,
 *  compact, cross-ventilation), flood and water moves stay with the rules. */
export const CHECKED: MoveId[] = ["mass", "nightVent", "coolRoof", "sunWindows", "overhangs", "westShade"];

/** "Better" for the simulation check: more comfortable hours; in heated
 *  climates, less heating without losing comfort. */
function score(v: Variant, heated: boolean) {
  return heated ? -v.energy.heatingKWh / 100 + v.comfort.comfortable * 100 : v.comfort.comfortable * 100;
}

const autoCache = new WeakMap<object, Map<string, { results: MoveResult[]; state: MoveState }>>();

/** Rules propose, the simulation checks: each checkable move is flipped in
 *  turn and kept flipped if that clearly helps (1.5 points of comfortable
 *  hours, or 3 % less heating). The card then says so. */
export function autoMoves(c: ClimateYear, brief: Brief) {
  let m = autoCache.get(c.hourly);
  if (!m) autoCache.set(c.hourly, (m = new Map()));
  const key = JSON.stringify(brief);
  const hit = m.get(key);
  if (hit) return hit;
  const { d, a } = diagnoseCached(c);
  const { results, state } = chooseMoves(c, d, a, brief);
  const heated = a.cls === "cold";
  let best = runVariant(c, d, generateHouse({ c, d, a, brief, moves: state }), heated, false);
  for (const id of heated ? (["sunWindows", "overhangs"] as MoveId[]) : CHECKED) {
    const trial = { ...state, [id]: !state[id] } as MoveState;
    const v = runVariant(c, d, generateHouse({ c, d, a, brief, moves: trial }), heated, false);
    const gainPts = (v.comfort.comfortable - best.comfort.comfortable) * 100;
    const heatCut = best.energy.heatingKWh > 0 ? 1 - v.energy.heatingKWh / best.energy.heatingKWh : 0;
    const better = heated ? heatCut > 0.03 && gainPts > -1 : gainPts >= 1.5;
    if (better && score(v, heated) > score(best, heated)) {
      const r = results.find((x) => x.id === id)!;
      r.auto = {
        from: state[id],
        gain: heated ? `about ${Math.round(heatCut * 100)} % less heating` : `about ${Math.round(gainPts)} more comfortable hours in every 100`,
      };
      state[id] = !state[id];
      best = v;
    }
  }
  const out = { results, state };
  m.set(key, out);
  return out;
}

export type DesignResult = ReturnType<typeof designFor>;

export function designFor(c: ClimateYear, brief: Brief, overrides: Partial<MoveState> = {}) {
  const { d, a } = diagnoseCached(c);
  const auto = autoMoves(c, brief);
  const results = auto.results;
  const state = { ...auto.state, ...overrides } as MoveState;
  if (state.courtyard && state.compactWarm) state.courtyard = false;
  const heated = a.cls === "cold";
  const house = generateHouse({ c, d, a, brief, moves: state });
  const rain = attachTank(c, d, house, state.rainRoof);
  const baseHouse = generateBaseline({ c, d, a, brief });
  const design = runVariant(c, d, house, heated);
  const baseline = runVariant(c, d, baseHouse, heated);
  return {
    climate: c,
    diagnosis: d,
    analysis: a,
    moves: results,
    state,
    heated,
    design,
    baseline,
    rain,
    materials: materials(house),
  };
}

export type MoveValue = { id: MoveId; comfortDelta: number; heatingDelta: number; peakDelta: number };

/** What each move is worth: switch it the other way, keep the rest, and
 *  compare comfortable hours (and heating for cold places). Positive
 *  comfortDelta means the move as currently set helps. */
export function moveValue(c: ClimateYear, brief: Brief, state: MoveState, id: MoveId, current: Variant): MoveValue {
  const { d, a } = diagnoseCached(c);
  const flipped = { ...state, [id]: !state[id] } as MoveState;
  const house = generateHouse({ c, d, a, brief, moves: flipped });
  const v = runVariant(c, d, house, a.cls === "cold", false);
  return {
    id,
    comfortDelta: current.comfort.comfortable - v.comfort.comfortable,
    heatingDelta: v.energy.heatingKWh - current.energy.heatingKWh,
    peakDelta: v.comfort.peakOp - current.comfort.peakOp,
  };
}

export function roundTo(x: number, step: number) {
  return Math.round(x / step) * step;
}
