// Materials take-off: rough quantities from the HouseModel geometry and the
// roof shell. These are planning estimates (plus or minus 10-20 %), not a
// bill of quantities. Rates are common rules of thumb (docs/how-it-works.md);
// a quantity surveyor or builder should check them. No prices in v0.1.

import { type HouseModel, isOutdoor, UNROOFED } from "./house.ts";
import { shellOf } from "./shell.ts";

export type Line = { item: string; qty: number; unit: string; note?: string };

const r = (x: number, step = 1) => Math.ceil(x / step) * step;

export function materials(h: HouseModel): Line[] {
  const lines: Line[] = [];
  const extLen = h.walls.reduce((s, w) => s + w.length, 0);
  const intLen = h.interior.reduce((s, w) => s + w.length, 0);
  const curvedLen = h.walls.filter((w) => w.pts.length > 3).reduce((s, w) => s + w.length, 0);
  const openArea = h.openings.reduce((s, o) => s + o.width * (o.head - o.sill), 0);
  const extArea = Math.max(0, extLen * h.ceilingHeight - openArea);
  const intArea = intLen * h.ceilingHeight;
  const footprint = h.rooms.filter((x) => !isOutdoor(x) && x.level === 0).reduce((s, x) => s + x.area, 0);
  const covered = h.rooms.filter((x) => x.level === 0 && !UNROOFED.has(x.kind)).reduce((s, x) => s + x.area, 0);
  const sh = shellOf(h);

  const w = h.wall.id;
  const curvedNote = curvedLen > 1 ? `; ${Math.round(curvedLen)} m of wall is curved, laid in short straight runs` : "";
  if (w === "sandcrete150") lines.push({ item: "Sandcrete blocks 450 x 225 x 150 mm (outside walls)", qty: r(extArea * 10 * 1.05, 10), unit: "blocks", note: `10 per m² plus 5 % breakage${curvedNote}` });
  else if (w === "brick230") lines.push({ item: "Fired bricks for 230 mm walls", qty: r(extArea * 110 * 1.05, 50), unit: "bricks", note: `about 110 per m²${curvedNote}` });
  else if (w === "block200") lines.push({ item: "Dense concrete blocks 450 x 225 x 200 mm", qty: r(extArea * 10 * 1.05, 10), unit: "blocks", note: `10 per m² plus 5 % breakage${curvedNote}` });
  else {
    lines.push({ item: "Timber studs 45 x 195 mm at 600 mm centres", qty: r(extLen * h.levels * (h.ceilingHeight / 0.6 + 2) * 0.6 * 1.1 + extLen * 3), unit: "m" });
    lines.push({ item: `Mineral wool insulation, ${w === "timber200" ? 200 : 100} mm`, qty: r(extArea * 1.05), unit: "m²" });
    lines.push({ item: "Outside cladding boards", qty: r(extArea * 1.1), unit: "m²" });
  }
  if (h.partition.id === "stud") lines.push({ item: "Stud partitions with gypsum board both sides", qty: r(intArea), unit: "m²" });
  else lines.push({ item: h.partition.id === "brick115" ? "Bricks for 115 mm partitions" : "Sandcrete blocks 450 x 225 x 100 mm (partitions)", qty: r(intArea * (h.partition.id === "brick115" ? 55 : 10) * 1.05, 10), unit: h.partition.id === "brick115" ? "bricks" : "blocks" });
  if (w !== "timber200" && w !== "timber100") {
    const blocksLaid = (extArea + intArea) * 10;
    const bagsMortar = blocksLaid / 40;
    const bagsPlaster = (extArea * 2 + intArea * 2) / 8;
    lines.push({ item: "Cement, 50 kg bags (mortar and plaster)", qty: r(bagsMortar + bagsPlaster), unit: "bags", note: "about 1 bag per 40 blocks laid, 1 bag per 8 m² of plaster" });
    lines.push({ item: "Sharp sand (mortar and plaster)", qty: r((bagsMortar + bagsPlaster) * 0.12, 0.5), unit: "m³" });
  }

  const strip = (extLen + intLen) * 0.6 * 0.25;
  lines.push({ item: "Concrete for floor slab (100 mm) and strip footings", qty: r(covered * 0.1 + strip, 0.5), unit: "m³", note: "check footing size with a local engineer" });
  if (h.floor.type === "plinth") lines.push({ item: `Plinth walling and hardcore fill, ${h.floor.height} m high`, qty: r(footprint * h.floor.height, 0.5), unit: "m³" });
  if (h.floor.type === "piers") {
    lines.push({ item: `Slim concrete columns (pilotis), ${h.floor.height} m above ground`, qty: Math.ceil(covered / 9) + 4, unit: "columns", note: "about one per 9 m² of floor" });
    lines.push({ item: "Suspended concrete floor slab", qty: r(covered), unit: "m²" });
  }

  const fut = h.style === "futuristic";
  if (h.roof.type === "slab") {
    lines.push({ item: `${h.roof.form === "flat" ? "Reinforced concrete roof slab" : "Reinforced concrete roof shell"}, 150 mm`, qty: r(sh.surfaceArea * 0.15, 0.5), unit: "m³", note: h.roof.form === "shell" ? "curved formwork: ask a contractor who has built concrete shells" : undefined });
    if (h.roof.insulationMm) lines.push({ item: `Roof insulation, ${h.roof.insulationMm} mm, with white coating`, qty: r(sh.surfaceArea), unit: "m²" });
  } else {
    lines.push({ item: `Roof covering: ${h.roof.covering}`, qty: r(sh.surfaceArea * 1.1), unit: "m²", note: fut ? "measured on the curved surface, plus 10 %" : "measured on the roof slope, plus 10 % for laps" });
    lines.push({ item: fut ? "Curved steel or glulam roof ribs at about 1.2 m" : "Rafters or trusses at 1.2 m centres", qty: Math.ceil(Math.sqrt(sh.planArea) * 2.2) + 2, unit: "pieces" });
    lines.push({ item: "Purlins or battens", qty: r(sh.surfaceArea / 0.9), unit: "m" });
    lines.push({ item: fut ? "Timber soffit boards (underside of the roof)" : "Ceiling boards", qty: r(fut ? sh.planArea : footprint), unit: "m²" });
    if (h.roof.insulationMm) lines.push({ item: `Ceiling insulation, ${h.roof.insulationMm} mm`, qty: r(footprint), unit: "m²" });
    if (h.roof.voidAch >= 10) lines.push({ item: "Eaves and ridge vents with insect mesh", qty: r(Math.sqrt(sh.planArea) * 4), unit: "m" });
  }

  const kinds = new Map<string, number>();
  for (const o of h.openings) {
    const run = h.walls.find((x) => x.id === o.wall);
    const curved = !!run && run.pts.length > 3 && o.width > 1;
    const k =
      o.kind === "door"
        ? `Door ${o.width.toFixed(1)} x ${o.head.toFixed(1)} m`
        : o.kind === "glazedDoor"
          ? `Glazed door ${o.width.toFixed(1)} x ${o.head.toFixed(1)} m${curved ? " (faceted to the curve)" : ""}`
          : o.kind === "vent"
            ? `High vent with mesh and shutter ${o.width.toFixed(1)} x ${(o.head - o.sill).toFixed(2)} m`
            : `${o.kind === "louvre" ? "Louvre window" : o.kind === "sliding" ? "Sliding window" : "Window"} ${o.width.toFixed(1)} x ${(o.head - o.sill).toFixed(1)} m${curved ? " (faceted to the curve)" : ""}`;
    kinds.set(k, (kinds.get(k) ?? 0) + 1);
  }
  [...kinds.entries()].sort().forEach(([item, n]) => lines.push({ item, qty: n, unit: "no." }));
  const hoods = h.openings.filter((o) => o.hood > 0);
  if (hoods.length) lines.push({ item: "Concrete sunshades (chajjas) over windows", qty: r(hoods.reduce((s, o) => s + o.width + 0.3, 0), 0.5), unit: "m" });
  if (h.screens.length) {
    const area = h.screens.reduce((s, x) => s + (h.walls.find((ww) => ww.id === x.wall)?.length ?? 0) * h.ceilingHeight, 0);
    lines.push({ item: "Perforated sun-screen panels (aluminium or GFRC) on a steel frame", qty: r(area), unit: "m²", note: "perforation density follows each wall's sun" });
  }
  if (h.tank) {
    lines.push({ item: `Water tank, ${h.tank.litres.toLocaleString("en-GB")} litres, with first-flush diverter`, qty: 1, unit: "no." });
    lines.push({ item: "Gutters and downpipes", qty: r(Math.sqrt(sh.planArea) * 1.5), unit: "m" });
  }
  if (h.fans) lines.push({ item: "Ceiling fan, about 50-70 W", qty: h.fans, unit: "no." });
  return lines;
}
