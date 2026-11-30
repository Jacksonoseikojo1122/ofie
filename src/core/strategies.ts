// Design moves: climate -> passive strategies. Each move has a plain
// condition, a plain-English reason built from the place's own numbers, a
// source, and can be switched off (or on) by the user to see what it is
// worth. This file is data plus small functions on purpose, so architects
// can review it without reading the rest of the code.

import type { ClimateYear } from "./climate.ts";
import { HOURS, dayOfHour, localHourOf, MONTHS } from "./climate.ts";
import type { Diagnosis } from "./diagnose.ts";
import { SECTORS } from "./diagnose.ts";
import type { Brief } from "./house.ts";
import { sunTable, wallSun, roofSun } from "./irradiance.ts";
import { CITE, type CiteKey } from "./sources-cited.ts";

export type MoveId =
  | "axisEW"
  | "overhangs"
  | "westShade"
  | "crossVent"
  | "raisedOpen"
  | "mass"
  | "nightVent"
  | "coolRoof"
  | "courtyard"
  | "compactWarm"
  | "sunWindows"
  | "rainRoof"
  | "floodFloor"
  | "fans";

export const MOVE_ORDER: MoveId[] = [
  "axisEW",
  "courtyard",
  "compactWarm",
  "crossVent",
  "raisedOpen",
  "overhangs",
  "westShade",
  "coolRoof",
  "mass",
  "nightVent",
  "sunWindows",
  "fans",
  "rainRoof",
  "floodFloor",
];

export type MoveState = Record<MoveId, boolean>;

export type MoveResult = {
  id: MoveId;
  title: string;
  /** What the move changes in the house, in plain words. */
  effect: string;
  /** Why it was (or was not) chosen here, with this place's numbers. */
  reason: string;
  /** Whether the rules chose it for this climate. */
  fired: boolean;
  sources: CiteKey[];
  /** Set when the simulation check changed the rule's choice. */
  auto?: { from: boolean; gain: string };
};

export type ClimateClass = "hot-humid" | "hot-dry" | "mild" | "cold";

export type Analysis = {
  cls: ClimateClass;
  /** True for hours warmer than the adaptive neutral temperature minus 1 K. */
  warm: (i: number) => boolean;
  /** Yearly sun on vertical walls in warm hours, kWh/m2, by compass side N, E, S, W. */
  wallSunWarm: Record<"N" | "E" | "S" | "W", number>;
  /** The same for every 15 degrees of azimuth (24 values), for curved walls. */
  wallSunWarmByAz: number[];
  /** Yearly sun on a flat roof in warm hours and in total, kWh/m2. */
  roofSunWarm: number;
  roofSunYear: number;
  warmHours: number;
  /** Local hour with the highest mean temperature. */
  peakHour: number;
  peakTemp: number;
  /** Mean daily minimum in the hottest month. */
  hotMonthNightMin: number;
  hotWindFrom: string;
  hotWindSpeed: number;
  /** Share of hours on the warm side of the Givoni chart (ventilation, mass, evaporative, cooling). */
  warmShare: number;
  /** Share of hours on the cool side (internal gains, passive solar, heating). */
  coolShare: number;
};

export function analyse(c: ClimateYear, d: Diagnosis): Analysis {
  const neutral = (i: number) => 0.31 * Math.min(33.5, Math.max(10, d.tpmaDaily[dayOfHour(i)])) + 17.8;
  const warm = (i: number) => c.hourly.T[i] > neutral(i) - 1;
  const sun = sunTable(c);
  let warmHours = 0;
  for (let i = 0; i < HOURS; i++) if (warm(i)) warmHours++;
  const wallSunWarm = {
    N: wallSun(c, sun, 0, warm),
    E: wallSun(c, sun, 90, warm),
    S: wallSun(c, sun, 180, warm),
    W: wallSun(c, sun, 270, warm),
  };
  const byHour = new Array(24).fill(0);
  for (let i = 0; i < HOURS; i++) byHour[Math.floor(localHourOf(i, c.utcOffset))] += c.hourly.T[i] / 365;
  const peakHour = byHour.indexOf(Math.max(...byHour));
  let cls: ClimateClass = "mild";
  if (d.hdd > 2000) cls = "cold";
  else if (d.over35 >= 300 && d.swing >= 10) cls = "hot-dry";
  else if (d.annualMean >= 22 && d.swing < 9.5 && d.rhMean >= 65) cls = "hot-humid";
  else if (d.annualMean >= 24) cls = d.rhMean >= 60 ? "hot-humid" : "hot-dry";
  const hm = d.months[d.hottestMonth];
  const g = d.givoni.share;
  const warmShare = g.ventilation + g.mass + g.massNight + g.evaporative + g.cooling;
  const coolShare = g.internalGains + g.passiveSolar + g.heating;
  return {
    warmShare,
    coolShare,
    cls,
    warm,
    wallSunWarm,
    wallSunWarmByAz: Array.from({ length: 24 }, (_, i) => wallSun(c, sun, i * 15, warm)),
    roofSunWarm: roofSun(c, warm),
    roofSunYear: roofSun(c),
    warmHours,
    peakHour,
    peakTemp: Math.max(...byHour),
    hotMonthNightMin: hm.tMinMean,
    hotWindFrom: SECTORS[Math.round(d.roseHot.prevailing / 45) % 8],
    hotWindSpeed: d.roseHot.speed[Math.round(d.roseHot.prevailing / 45) % 8],
  };
}

const pct = (x: number) => `${Math.round(x * 100)} %`;
const r0 = (x: number) => Math.round(x).toLocaleString("en-GB");
const r1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

type Ctx = { c: ClimateYear; d: Diagnosis; a: Analysis; brief: Brief };
type Def = {
  title: string;
  effect: (x: Ctx) => string;
  fires: (x: Ctx) => boolean;
  reason: (x: Ctx, fired: boolean) => string;
  sources: CiteKey[];
};

const eqName = (x: Ctx) => (x.c.lat >= 0 ? "south" : "north");
const poleName = (x: Ctx) => (x.c.lat >= 0 ? "north" : "south");

export const MOVES: Record<MoveId, Def> = {
  axisEW: {
    title: "Long walls face north and south",
    effect: () => "The house is turned so its long walls face north and south and its short walls face east and west.",
    fires: (x) => Math.abs(x.c.lat) < 66,
    reason: (x) => {
      const ew = (x.a.wallSunWarm.E + x.a.wallSunWarm.W) / 2;
      const ns = (x.a.wallSunWarm.N + x.a.wallSunWarm.S) / 2;
      if (x.a.cls === "cold")
        return `Most heat loss happens in winter here, when the sun is low in the ${eqName(x)}. A long ${eqName(x)} wall catches that sun; short east and west walls lose less heat and catch less low summer evening sun.`;
      return `In the warm hours, an east or west wall here gets about ${r0(ew)} kWh/m² of sun a year, against ${r0(ns)} kWh/m² for a north or south wall. Turning the long walls north and south keeps most of that heat off the house.`;
    },
    sources: ["olgyay1963", "mahoney", "givoni1976"],
  },
  overhangs: {
    title: "Overhangs sized to the sun",
    effect: () => "Eaves, verandas or sunshades deep enough to keep direct sun off the windows in most warm hours.",
    fires: (x) => x.d.givoni.shading > 0.05 && x.a.warmShare >= 0.1,
    reason: (x, f) =>
      f
        ? `The sun is out while it is already warm for about ${pct(x.d.givoni.shading)} of the year. The roof edge is made deep enough to keep sun off the windows for 80 % of those hours, worked out from the sun path at this latitude (${r1(Math.abs(x.c.lat))}°).`
        : `It is rarely warm and sunny at the same time here, so ordinary 0.3 m eaves are enough.`,
    sources: ["olgyay1957", "noaa"],
  },
  westShade: {
    title: "Shade the west side",
    effect: () => "Store, bathroom and kitchen go on the west end as a buffer, west windows are kept small, and shade trees go on the west.",
    fires: (x) => x.a.cls !== "cold" && x.a.warmShare >= 0.15 && x.a.wallSunWarm.W > 60,
    reason: (x, f) =>
      f
        ? `The hottest time of day is around ${x.a.peakHour}:00, when the sun is in the west. In warm hours the west wall gets about ${r0(x.a.wallSunWarm.W)} kWh/m² a year. Rooms used little in the afternoon take that heat instead of bedrooms.`
        : `The west sun is not a big problem here (${r0(x.a.wallSunWarm.W)} kWh/m² a year on the west wall in warm hours).`,
    sources: ["givoni1976", "mahoney", "olgyay1963"],
  },
  crossVent: {
    title: "Rooms with windows on two sides",
    effect: () => "A narrow plan where most rooms have openings on two opposite walls, so the breeze passes through. Larger openable windows at body height.",
    fires: (x) => x.a.cls !== "cold" && (x.d.givoni.share.ventilation >= 0.15 || x.d.mahoney.totals.H1 >= 3),
    reason: (x, f) => {
      const v = pct(x.d.givoni.share.ventilation);
      const wind = `In the hot season the wind comes mostly from the ${x.a.hotWindFrom} at about ${r1(x.a.hotWindSpeed)} m/s (10 m above ground).`;
      return f
        ? `On ${v} of hours, moving air alone would make it comfortable here (Givoni chart), and the Mahoney Tables call for air movement in ${x.d.mahoney.totals.H1} months. ${wind}`
        : `Moving air helps on only ${v} of hours here, so a deeper, more compact plan is used.`;
    },
    sources: ["givoni1992", "mahoney", "am10"],
  },
  raisedOpen: {
    title: "Light and open",
    effect: () => "High ceilings (3.0 m), wide louvred openings that can stay open day and night, and vents high in the walls so warm air can leave.",
    fires: (x) => x.a.cls === "hot-humid",
    reason: (x, f) =>
      f
        ? `Day and night differ by only about ${r1(x.d.swing)} °C and the air is humid (${r0(x.d.rhMean)} % on average). Heavy walls cannot store coolness when nights stay warm, so the house is kept light and open. High ceilings let hot air rise above head height.`
        : `Nights here are cool enough (about ${r1(x.d.swing)} °C below the daytime high) that a light, always-open house would waste the night's coolness.`,
    sources: ["mahoney", "givoni1976", "unhabitat2014"],
  },
  mass: {
    title: "Heavy walls to even out day and night",
    effect: (x) => (x.a.cls === "hot-dry" ? "Thick fired-brick walls, plastered, inside and out." : "Brick or block walls with plaster, inside and out, and a solid floor."),
    fires: (x) => x.a.cls !== "hot-humid" && x.a.cls !== "cold" && (x.d.mahoney.totals.A1 >= 3 || x.d.swing >= 10),
    reason: (x, f) =>
      f
        ? `Days and nights here differ by about ${r1(x.d.swing)} °C. Heavy walls soak up the heat of the day and give it back at night, so the inside swings much less than the outside (Mahoney thermal storage needed in ${x.d.mahoney.totals.A1} months).`
        : `The difference between day and night (${r1(x.d.swing)} °C) is too small for heavy walls to help much.`,
    sources: ["mahoney", "givoni1994"],
  },
  nightVent: {
    title: "Cool the house at night",
    effect: () => "High vents above the windows; windows and vents open at night and close in the heat of the day.",
    fires: (x) => x.a.cls === "hot-dry" || (x.a.cls === "mild" && x.a.warmShare >= 0.15 && x.d.swing >= 10),
    reason: (x, f) =>
      f
        ? `In the hottest month nights fall to about ${r1(x.a.hotMonthNightMin)} °C. Letting that air through at night and keeping the house shut in the afternoon stores the night's coolness in the heavy walls.`
        : `Night air here is either too warm to cool the house or the house rarely needs cooling.`,
    sources: ["givoni1994", "givoni1992"],
  },
  coolRoof: {
    title: "Insulated roof, reflective where heat is the problem",
    effect: (x) =>
      x.a.cls === "hot-dry"
        ? "Concrete roof with 50 mm insulation on top and a white finish."
        : x.a.warmShare < x.a.coolShare
          ? "75 mm insulation on the ceiling under an ordinary mid-colour roof sheet."
          : "White or reflective roof sheet, 75 mm insulation on the ceiling, and vents at the eaves and ridge so the roof space can breathe.",
    fires: (x) => x.a.cls !== "cold",
    reason: (x, f) => {
      if (!f) return `In a cold climate the roof is insulated as part of the compact, insulated house.`;
      if (x.a.warmShare < x.a.coolShare)
        return `A roof here gets about ${r0(x.a.roofSunYear)} kWh/m² of sun a year, but cool hours are more common than hot ones (${pct(x.a.coolShare)} against ${pct(x.a.warmShare)}). Insulation stops the ceiling getting hot at midday and cold at night. The sheet is not made reflective, so it can still warm the roof space on cool days.`;
      return `A roof here gets about ${r0(x.a.roofSunYear)} kWh/m² of sun a year, ${r0(x.a.roofSunWarm)} of it while it is already warm, more than any wall. Under a bare metal sheet the ceiling gets very hot and radiates onto people below. A reflective top and insulation stop most of that.`;
    },
    sources: ["akbari", "ashraeFund", "givoni1976"],
  },
  courtyard: {
    title: "Rooms around a shaded courtyard",
    effect: () => "Rooms are arranged around a small courtyard with a shaded gallery. Outside walls stay mostly closed; rooms open onto the courtyard.",
    fires: (x) => x.a.cls === "hot-dry" && x.brief.beds >= 2,
    reason: (x, f) =>
      f
        ? `It is above 35 °C for about ${r0(x.d.over35)} hours a year and days are dry. Rooms around a courtyard shade each other, keep out hot dusty wind, and the courtyard holds cool night air into the morning.`
        : `Hot, dry spells are not long enough here (${r0(x.d.over35)} hours above 35 °C a year) for a courtyard house to pay off.`,
    sources: ["mahoney", "fathy1986"],
  },
  compactWarm: {
    title: "Compact, well insulated, airtight",
    effect: () => "Two-storey compact box with thick insulation (walls U 0.18, roof U 0.13), triple glazing and careful airtightness.",
    fires: (x) => x.a.cls === "cold",
    reason: (x, f) =>
      f
        ? `Heating is needed for most of the year here (${r0(x.d.hdd)} heating degree-days, base 18 °C). A compact two-storey shape has less outside wall per room, and insulation keeps the heat in.`
        : `Heating needs are small here (${r0(x.d.hdd)} heating degree-days), so heavy insulation and a compact box are not needed.`,
    sources: ["passivhaus", "iso13790"],
  },
  sunWindows: {
    title: "Bigger windows to the sun side",
    effect: (x) => `Larger windows on the ${eqName(x)} side, smaller ones on the ${poleName(x)}.`,
    fires: (x) => x.d.givoni.share.passiveSolar + x.d.givoni.share.heating + x.d.givoni.share.internalGains >= 0.3,
    reason: (x, f) => {
      const s = x.d.givoni.share.passiveSolar + x.d.givoni.share.heating + x.d.givoni.share.internalGains;
      return f
        ? `It is cooler than comfortable on about ${pct(s)} of hours. Windows facing the ${eqName(x)} let in low winter sun (noon sun ${r0(x.c.lat >= 0 ? x.d.sun.noonAltDec : x.d.sun.noonAltJune)}° above the horizon in midwinter) while ${poleName(x)} windows mostly lose heat.`
        : `Cool hours are not common enough here (${pct(s)}) to make sun-facing windows worth their extra heat in the warm months.`;
    },
    sources: ["givoni1992", "passivhaus"],
  },
  fans: {
    title: "Ceiling fans",
    effect: () => "A ceiling fan in the living room and each bedroom.",
    fires: (x) => x.a.cls !== "cold" && x.a.warmShare >= 0.1,
    reason: (x, f) =>
      f
        ? `About ${pct(x.a.warmShare)} of hours here are on the warm side of comfortable. Air moving at about 0.9 m/s makes 1.8 °C more feel comfortable (ASHRAE 55), and a fan uses about 50-70 W.`
        : `It is rarely warm enough here for fans to make a difference.`,
    sources: ["ashrae55"],
  },
  rainRoof: {
    title: "Roof that drains to one tank",
    effect: (x) => (x.a.cls === "cold" ? "Gutters on the lower edges lead to one tank." : "The roof slopes one way to a single gutter that fills a tank."),
    fires: (x) => x.d.rainYear >= 600,
    reason: (x, f) => {
      const wet = x.d.months
        .map((m, i) => ({ r: m.rain, i }))
        .filter((m) => m.r > 100)
        .map((m) => MONTHS[m.i]);
      return f
        ? `About ${r0(x.d.rainYear)} mm of rain falls in a typical year${wet.length ? `, most of it in ${wet.length > 3 ? `${wet[0]} to ${wet[wet.length - 1]}` : wet.join(", ")}` : ""}. A roof that drains to one gutter makes collecting it cheap.`
        : `With about ${r0(x.d.rainYear)} mm of rain a year, a tank would stay empty most of the time.`;
    },
    sources: ["thomas2007", "fewkes2000"],
  },
  floodFloor: {
    title: "Floor raised above flood water",
    effect: (x) => `Finished floor ${x.brief.floods === "yes" ? "0.9" : "0.6"} m above the ground.`,
    fires: (x) => x.brief.floods === "yes" || (x.brief.floods === "unsure" && x.c.elevation < 15 && x.d.maxMonthRain > 300),
    reason: (x, f) => {
      if (!f) return `You said the plot does not flood, so the floor is kept at a normal height.`;
      if (x.brief.floods === "yes") return `You said water stands on this plot in the rainy season. The floor is set 0.9 m above the ground. Ofie cannot tell how high floods reach here: ask neighbours for the highest water they remember and add a margin.`;
      return `The site is low (about ${r0(x.c.elevation)} m above sea level) and the wettest month brings about ${r0(x.d.maxMonthRain)} mm of rain. Without flood information Ofie raises the floor 0.6 m as a precaution. It never says a plot is safe from floods.`;
    },
    sources: ["fema312"],
  },
};

export function chooseMoves(c: ClimateYear, d: Diagnosis, a: Analysis, brief: Brief, overrides: Partial<MoveState> = {}) {
  const x: Ctx = { c, d, a, brief };
  const results: MoveResult[] = MOVE_ORDER.map((id) => {
    const m = MOVES[id];
    const fired = m.fires(x);
    return { id, title: m.title, effect: m.effect(x), reason: m.reason(x, fired), fired, sources: m.sources };
  });
  const state = Object.fromEntries(results.map((r) => [r.id, overrides[r.id] ?? r.fired])) as MoveState;
  // Moves that cannot co-exist: a courtyard house and a compact two-storey box.
  if (state.courtyard && state.compactWarm) state.courtyard = false;
  return { results, state };
}

export const citation = (k: CiteKey) => CITE[k];

/** Warm-hour sun on a vertical wall facing azimuth az, kWh/m2 a year (interpolated). */
export function wallSunAt(a: Pick<Analysis, "wallSunWarmByAz">, az: number) {
  const x = ((az % 360) + 360) % 360;
  const i = Math.floor(x / 15), f = x / 15 - i;
  const t = a.wallSunWarmByAz;
  return t[i % 24] * (1 - f) + t[(i + 1) % 24] * f;
}
