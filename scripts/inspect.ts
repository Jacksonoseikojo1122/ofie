// Print a text summary of the design for one or more cities (debug aid).
//   node --experimental-strip-types scripts/inspect.ts accra
import { readFileSync } from "node:fs";
import { unpackClimate } from "../src/core/climate.ts";
import { designFor, moveValue } from "../src/core/design.ts";
import { CITIES, DEFAULT_BRIEF } from "../src/core/cities.ts";

const ids = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const values = process.argv.includes("--values");
for (const id of ids.length ? ids : CITIES.map((c) => c.id)) {
  const city = CITIES.find((c) => c.id === id)!;
  const c = unpackClimate(JSON.parse(readFileSync(`public/climate/${id}.json`, "utf8")));
  const t0 = performance.now();
  const r = designFor(c, { ...DEFAULT_BRIEF, floods: city.floods });
  const t1 = performance.now();
  const d = r.diagnosis;
  console.log(`\n== ${id}  ${d.koppen} ${d.koppenName}  class=${r.analysis.cls}  mean ${d.annualMean.toFixed(1)}  swing ${d.swing.toFixed(1)}  rh ${d.rhMean.toFixed(0)}  rain ${d.rainYear.toFixed(0)}  HDD ${d.hdd.toFixed(0)} CDD ${d.cdd.toFixed(0)}  >35C ${d.over35}  (${(t1 - t0).toFixed(0)} ms)`);
  console.log("givoni", Object.entries(d.givoni.share).map(([k, v]) => `${k}:${(v * 100).toFixed(0)}`).join(" "), "shading", (d.givoni.shading * 100).toFixed(0));
  console.log("mahoney", JSON.stringify(d.mahoney.totals), d.mahoney.recommendations.map((x) => x.id).join(","));
  console.log("moves on:", Object.entries(r.state).filter(([, v]) => v).map(([k]) => k).join(", "));
  const h = r.design.house;
  console.log(`form ${h.form.family} turn ${h.form.turn} (${h.form.label}) ceiling ${h.ceilingHeight} roof ${h.roof.form}/${h.roof.profile} ${h.roof.pitch}deg floor ${h.floor.type} ${h.floor.height} wall ${h.wall.id} glazing ${h.glazing.id} fans ${h.fans} tank ${h.tank?.litres} screens ${h.screens.length}`);
  console.log("alternatives:", r.alternatives.map((x) => `${x.family} ${(x.comfortable * 100).toFixed(1)}% ${x.score.toFixed(1)}`).join(" | "));
  console.log(`area enclosed ${r.design.areas.enclosed.toFixed(1)} outdoor ${r.design.areas.outdoor.toFixed(1)} gross ${r.design.areas.gross.toFixed(1)}; openings ${h.openings.length}; rooms ${h.rooms.map((x) => x.name + "(" + x.area.toFixed(1) + ")").join(" ")}`);
  for (const [n, v] of [["design", r.design], ["baseline", r.baseline]] as const) {
    const cm = v.comfort;
    console.log(`${n}: comfortable ${(cm.comfortable * 100).toFixed(1)}%  cool ${((cm.hours.cool + cm.hours.cold) / 87.6).toFixed(1)}% warm ${((cm.hours.warm + cm.hours.hot) / 87.6).toFixed(1)}%  peak ${cm.peakOp.toFixed(1)} min ${cm.minOp.toFixed(1)} heatStress ${cm.heatStress} outside ${cm.outsideModel}  heat ${v.energy.heatingKWh.toFixed(0)} kWh  AC ${v.energy.acKWh.toFixed(0)} kWh  roofPeak ${Math.max(...v.sim.tRoof).toFixed(1)}`);
  }
  if (r.rain?.sizing) console.log("tank", r.rain.sizing.runs.map((x) => `${x.litres}:${(x.reliability * 100).toFixed(0)}%/${(x.dryYearReliability * 100).toFixed(0)}`).join(" "));
  if (values) {
    for (const m of r.moves) {
      const v = moveValue(c, { ...DEFAULT_BRIEF, floods: city.floods }, r.state, m.id, r.design);
      console.log(`  ${r.state[m.id] ? "ON " : "off"} ${m.id.padEnd(12)} comfort ${(v.comfortDelta * 100).toFixed(1).padStart(6)} pts  heat ${v.heatingDelta.toFixed(0).padStart(6)} kWh  peak ${v.peakDelta.toFixed(1)}`);
    }
  }
}
