// BESTEST-style free-float check (ANSI/ASHRAE Standard 140, cases 600FF and
// 900FF geometry and constructions) run through Ofie's thermal model.
//
// IMPORTANT: the real test uses a specific Denver TMY weather file. We do not
// have it here, so we use Ofie's own typical year for the Denver airport grid
// cell (ERA5 via Open-Meteo, 2015-2024). The weather differs, so this is an
// indicative check of the model's behaviour, not a pass/fail BESTEST result.
//
//   npm run validate        -> prints a table and writes validation/results.json
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { unpackClimate, mean } from "../src/core/climate.ts";
import { simulate, type SimModel } from "../src/core/thermal.ts";

const c = unpackClimate(JSON.parse(readFileSync("validation/data/denver.json", "utf8")));

function bestest(heavy: boolean): SimModel {
  const Af = 48, V = 129.6;
  const wallK = heavy ? 140 : 9.6; // kJ/m2K: 100 mm concrete block vs 12 mm plasterboard
  const floorK = heavy ? 112 : 19.5; // 80 mm concrete slab vs 25 mm timber
  const walls = [
    { az: 0, area: 21.6, U: heavy ? 0.512 : 0.514, alpha: 0.6, screen: 0 },
    { az: 180, area: 9.6, U: heavy ? 0.512 : 0.514, alpha: 0.6, screen: 0 },
    { az: 90, area: 16.2, U: heavy ? 0.512 : 0.514, alpha: 0.6, screen: 0 },
    { az: 270, area: 16.2, U: heavy ? 0.512 : 0.514, alpha: 0.6, screen: 0 },
  ];
  const items: [number, number][] = [
    [63.6, wallK],
    [48, floorK],
  ];
  const Cm = items.reduce((s, [a, k]) => s + a * k * 1000, 0);
  const Am = (Cm * Cm) / items.reduce((s, [a, k]) => s + a * k * k * 1e6, 0);
  return {
    Af,
    volume: V,
    walls,
    windows: [{ az: 180, area: 12, U: 3.0, gEff: 0.9 * 0.787, P: 0, e: 0, H: 2, screen: 0, openable: 0, high: false }],
    floor: { area: 48, U: 0.039, ground: false },
    roof: { ceilArea: 48, planArea: 48, alpha: 0.6, emissivity: 0.9, uDeck: 0.636, uCeil: 0.636, voidAch: 0, voidVolume: 0, C: 48 * 10000, slab: true },
    Cm,
    Am,
    infiltrationAch: 0.5,
    control: "closed",
    cross: 0,
    stackHeight: 0,
    fans: false,
    terrain: "open",
    eavesHeight: 2.7,
    people: 0,
  };
}

// Reference ranges of annual hourly free-float zone temperature (deg C) from
// the ASHRAE 140 / IEA BESTEST reference programs, as commonly reproduced.
// Check against the current edition of ASHRAE 140 before quoting them.
const REF = {
  "600FF": { max: [64.9, 69.5], min: [-18.8, -15.6], mean: [24.2, 27.4] },
  "900FF": { max: [41.8, 44.8], min: [-6.4, -1.6], mean: [24.5, 27.5] },
};

const out: Record<string, unknown> = { weather: `${c.cell} ${c.source} ${c.years.join("-")} (not the BESTEST TMY)`, outdoor: { max: Math.max(...c.hourly.T), min: Math.min(...c.hourly.T), mean: mean(c.hourly.T) } };
console.log(`Weather: Denver cell ${c.cell}, ${c.source}, ${c.years.join("-")}. Outdoor max ${Math.max(...c.hourly.T).toFixed(1)}, min ${Math.min(...c.hourly.T).toFixed(1)}, mean ${mean(c.hourly.T).toFixed(1)} C`);
console.log("| Case | Ofie max | Ref max | Ofie min | Ref min | Ofie mean | Ref mean |");
console.log("|---|---|---|---|---|---|---|");
for (const [name, heavy] of [["600FF", false], ["900FF", true]] as const) {
  const r = simulate(c, bestest(heavy), { heatSet: null, coolSet: null, gainProfile: new Array(24).fill(200) });
  const t = Array.from(r.tAir);
  const res = { max: Math.max(...t), min: Math.min(...t), mean: mean(t) };
  out[name] = { ...res, ref: REF[name] };
  const f = (x: number) => x.toFixed(1);
  const g = (x: number[]) => `${x[0]} to ${x[1]}`;
  console.log(`| ${name} | ${f(res.max)} | ${g(REF[name].max)} | ${f(res.min)} | ${g(REF[name].min)} | ${f(res.mean)} | ${g(REF[name].mean)} |`);
}
mkdirSync("validation", { recursive: true });
writeFileSync("validation/results.json", JSON.stringify(out, null, 2));
