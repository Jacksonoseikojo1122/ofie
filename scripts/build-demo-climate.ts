// Build the typical-year files for the demo cities (and the validation
// site) from Open-Meteo, and write them as compact JSON.
//
//   npm run climate:demo            # all demo cities
//   npm run climate:demo -- accra   # one city
//
// Each city is one request for 10 years of hourly data (about 235 of
// Open-Meteo's weighted "calls"; the free tier allows 10,000 a day), plus
// one tiny request for the time zone. Requests are spaced 40 s apart to
// stay well under the per-minute limit. Existing files are skipped unless
// --force is given.

import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { CITIES } from "../src/core/cities.ts";
import { fetchClimate } from "../src/core/sources.ts";
import { packClimate } from "../src/core/climate.ts";

const args = process.argv.slice(2);
const force = args.includes("--force");
const only = args.filter((a) => !a.startsWith("--"));
const extra = [{ id: "denver", name: "Denver (validation)", lat: 39.83, lon: -104.66, dir: "validation/data" }];
const list = [...CITIES.map((c) => ({ id: c.id, name: c.name, lat: c.lat, lon: c.lon, dir: "public/climate" })), ...extra].filter((c) => !only.length || only.includes(c.id));

const fetcher = async (url: string) => {
  const r = await fetch(url, { headers: { "User-Agent": "ofie-climate-builder/0.1 (open-source, non-commercial)" } });
  return { ok: r.ok, status: r.status, json: () => r.json() };
};

let first = true;
for (const c of list) {
  mkdirSync(c.dir, { recursive: true });
  const file = join(c.dir, `${c.id}.json`);
  if (existsSync(file) && !force) {
    console.log(`skip ${c.id} (exists)`);
    continue;
  }
  if (!first) await new Promise((r) => setTimeout(r, 40000));
  first = false;
  const t0 = Date.now();
  const cy = await fetchClimate(c.lat, c.lon, fetcher, (s) => console.warn(`  ${c.id}: ${s}`));
  cy.name = c.name;
  const packed = packClimate(cy);
  const json = JSON.stringify(packed);
  writeFileSync(file, json);
  console.log(`${c.id}: ${cy.source}, cell ${cy.cell}, tz ${cy.tz} (UTC${cy.utcOffset >= 0 ? "+" : ""}${cy.utcOffset}), picked ${cy.picked.join(" ")}, ${(json.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
