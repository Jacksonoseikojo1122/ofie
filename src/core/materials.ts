// Materials take-off: rough quantities from the HouseModel geometry.
// These are planning estimates (plus or minus 10-20 %), not a bill of
// quantities. Rates are common rules of thumb and are listed in
// docs/how-it-works.md; a quantity surveyor or builder should check them.
// Prices are not included in v0.1.

import { type HouseModel, isOutdoor, roofRise } from "./house.ts";

export type Line = { item: string; qty: number; unit: string; note?: string };

const r = (x: number, step = 1) => Math.ceil(x / step) * step;

export function materials(h: HouseModel): Line[] {
  const lines: Line[] = [];
  const extLen = h.walls.reduce((s, w) => s + (w.a1 - w.a0), 0);
  const intLen = h.interior.reduce((s, w) => s + (w.a1 - w.a0), 0);
  const openArea = h.openings.reduce((s, o) => s + o.width * (o.head - o.sill), 0);
  const extArea = Math.max(0, extLen * h.ceilingHeight - openArea);
  const intArea = intLen * h.ceilingHeight;
  const b = h.bounds;
  const footprint = h.rooms.filter((x) => !isOutdoor(x) && x.level === 0).reduce((s, x) => s + x.w * x.d, 0);
  const covered = h.rooms.filter((x) => x.level === 0 && x.kind !== "court").reduce((s, x) => s + x.w * x.d, 0);
  const plan = (b.x1 - b.x0 + h.roof.overhang.E + h.roof.overhang.W) * (b.y1 - b.y0 + h.roof.overhang.N + h.roof.overhang.S);
  const slope = h.roof.form === "flat" ? 1 : 1 / Math.cos((h.roof.pitch * Math.PI) / 180);

  // Walls.
  const w = h.wall.id;
  if (w === "sandcrete150") {
    const blocks = extArea * 10 * 1.05;
    lines.push({ item: "Sandcrete blocks 450 x 225 x 150 mm (outside walls)", qty: r(blocks, 10), unit: "blocks", note: "10 per m² plus 5 % breakage" });
  } else if (w === "brick230") {
    lines.push({ item: "Fired bricks for 230 mm walls", qty: r(extArea * 110 * 1.05, 50), unit: "bricks", note: "about 110 per m²" });
  } else if (w === "block200") {
    lines.push({ item: "Dense concrete blocks 450 x 225 x 200 mm", qty: r(extArea * 10 * 1.05, 10), unit: "blocks" });
  } else {
    lines.push({ item: "Timber studs 45 x 195 mm at 600 mm centres", qty: r(extLen * h.levels * (h.ceilingHeight / 0.6 + 2) * 0.6 * 1.1 + extLen * 3), unit: "m" });
    lines.push({ item: `Mineral wool insulation, ${w === "timber200" ? 200 : 100} mm`, qty: r(extArea * 1.05), unit: "m²" });
    lines.push({ item: "Outside cladding boards", qty: r(extArea * 1.1), unit: "m²" });
  }
  if (h.partition.id === "stud") {
    lines.push({ item: "Stud partitions with gypsum board both sides", qty: r(intArea), unit: "m²" });
  } else {
    lines.push({ item: h.partition.id === "brick115" ? "Bricks for 115 mm partitions" : "Sandcrete blocks 450 x 225 x 100 mm (partitions)", qty: r(intArea * (h.partition.id === "brick115" ? 55 : 10) * 1.05, 10), unit: h.partition.id === "brick115" ? "bricks" : "blocks" });
  }
  if (w !== "timber200" && w !== "timber100") {
    const masonry = extArea + intArea;
    const blocksLaid = masonry * 10;
    const bagsMortar = blocksLaid / 40;
    const bagsPlaster = (extArea * 2 + intArea * 2) / 8;
    lines.push({ item: "Cement, 50 kg bags (mortar and plaster)", qty: r(bagsMortar + bagsPlaster), unit: "bags", note: "about 1 bag per 40 blocks laid, 1 bag per 8 m² of plaster" });
    lines.push({ item: "Sharp sand (mortar and plaster)", qty: r((bagsMortar + bagsPlaster) * 0.12, 0.5), unit: "m³" });
  }

  // Floor and foundations.
  const floorSlab = covered * 0.1;
  const strip = (extLen + intLen) * 0.6 * 0.25;
  lines.push({ item: "Concrete for floor slab (100 mm) and strip footings", qty: r(floorSlab + strip, 0.5), unit: "m³", note: "check footing size with a local engineer" });
  if (h.floor.type === "plinth") lines.push({ item: `Plinth walling and hardcore fill, ${h.floor.height} m high`, qty: r(footprint * h.floor.height, 0.5), unit: "m³" });
  if (h.floor.type === "piers") {
    const piers = Math.ceil((b.x1 - b.x0) / 2.4 + 1) * Math.ceil((b.y1 - b.y0) / 2.4 + 1);
    lines.push({ item: `Concrete or masonry piers, ${h.floor.height} m above ground`, qty: piers, unit: "piers" });
    lines.push({ item: "Suspended floor (timber joists and boards or precast planks)", qty: r(covered), unit: "m²" });
  }

  // Roof.
  if (h.roof.form === "flat") {
    lines.push({ item: "Reinforced concrete roof slab, 150 mm", qty: r(covered * 0.15, 0.5), unit: "m³" });
    if (h.roof.insulationMm) lines.push({ item: `Roof insulation boards, ${h.roof.insulationMm} mm, with screed and white coating`, qty: r(covered), unit: "m²" });
  } else {
    const roofArea = plan * slope;
    lines.push({ item: `Roof covering: ${h.roof.covering}`, qty: r(roofArea * 1.1), unit: "m²", note: "includes 10 % for laps" });
    const rafters = Math.ceil((b.x1 - b.x0 + h.roof.overhang.E + h.roof.overhang.W) / 1.2 + 1);
    const rafterLen = ((b.y1 - b.y0 + h.roof.overhang.N + h.roof.overhang.S) * slope) / (h.roof.form === "mono" ? 1 : 2);
    lines.push({ item: "Rafters or trusses at 1.2 m centres", qty: h.roof.form === "mono" ? rafters : rafters * 2, unit: "pieces", note: `each about ${rafterLen.toFixed(1)} m` });
    lines.push({ item: "Purlins or battens", qty: r(roofArea / 0.9), unit: "m" });
    lines.push({ item: "Ceiling boards", qty: r(footprint), unit: "m²" });
    if (h.roof.insulationMm) lines.push({ item: `Ceiling insulation, ${h.roof.insulationMm} mm`, qty: r(footprint), unit: "m²" });
    if (h.roof.voidAch >= 10) lines.push({ item: "Eaves and ridge vents with insect mesh", qty: r((b.x1 - b.x0) * 2), unit: "m" });
  }
  void roofRise;

  // Openings.
  const kinds = new Map<string, { n: number; area: number }>();
  for (const o of h.openings) {
    const key = o.kind === "door" ? `Door ${o.width.toFixed(1)} x ${o.head.toFixed(1)} m` : o.kind === "glazedDoor" ? `Glazed double door ${o.width.toFixed(1)} x ${o.head.toFixed(1)} m` : o.kind === "vent" ? `High vent with mesh and shutter ${o.width.toFixed(1)} x ${(o.head - o.sill).toFixed(2)} m` : `${o.kind === "louvre" ? "Louvre window" : o.kind === "sliding" ? "Sliding window" : "Window"} ${o.width.toFixed(1)} x ${(o.head - o.sill).toFixed(1)} m`;
    const k = kinds.get(key) ?? { n: 0, area: 0 };
    k.n++;
    k.area += o.width * (o.head - o.sill);
    kinds.set(key, k);
  }
  [...kinds.entries()].sort().forEach(([item, k]) => lines.push({ item, qty: k.n, unit: "no." }));
  const hoods = h.openings.filter((o) => o.hood > 0);
  if (hoods.length) lines.push({ item: "Concrete sunshades (chajjas) over windows", qty: r(hoods.reduce((s, o) => s + o.width + 0.3, 0), 0.5), unit: "m" });

  // Water and fans.
  if (h.tank) {
    lines.push({ item: `Water tank, ${h.tank.litres.toLocaleString("en-GB")} litres, with first-flush diverter`, qty: 1, unit: "no." });
    lines.push({ item: "Gutter (low edge)", qty: r(b.x1 - b.x0 + h.roof.overhang.E + h.roof.overhang.W), unit: "m" });
    lines.push({ item: "Downpipe", qty: 2, unit: "no." });
  }
  if (h.fans) lines.push({ item: "Ceiling fan, about 50-70 W", qty: h.fans, unit: "no." });
  return lines;
}
