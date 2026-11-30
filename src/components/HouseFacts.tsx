// Plain description of the generated house, used on screen, in print and in
// the comparison view.
import type { HouseModel } from "@/core/house";
import { STYLE_NAMES, compass, isOutdoor, UNROOFED, eaveAt } from "@/core/house";
import { areas } from "@/core/generator";
import { FAMILY_NAMES } from "@/core/plan";
import { shellOf } from "@/core/shell";

export function roofText(h: HouseModel) {
  const p = h.roof.profile;
  const fut = h.style === "futuristic";
  if (h.roof.form === "flat") return "Flat concrete roof";
  if (p === "dome") return "Smooth domed shell";
  if (p === "valley") return fut ? "Butterfly shell dipping to a central gutter" : `Butterfly roof (${h.roof.pitch}°) to a central gutter`;
  if (p === "scoop") return fut ? `Curved shell rising to the ${compass(h.roof.highAz)}` : `Single slope (${h.roof.pitch}°) rising to the ${compass(h.roof.highAz)}`;
  if (p === "crest") return fut ? `Curved shell rising to the ${compass(h.roof.highAz)}` : `Gable roof (${h.roof.pitch}°)`;
  return "Flat plate roof";
}

export function houseFacts(h: HouseModel) {
  const a = areas(h);
  const win = h.openings.filter((o) => o.kind === "window" || o.kind === "louvre" || o.kind === "sliding" || o.kind === "glazedDoor");
  const winArea = win.reduce((s, o) => s + o.width * (o.head - o.sill), 0);
  const vents = h.openings.filter((o) => o.kind === "vent").length;
  const eq = eaveAt(h.roof, h.eqAz), pole = eaveAt(h.roof, (h.eqAz + 180) % 360), east = eaveAt(h.roof, 90), west = eaveAt(h.roof, 270);
  const verandas = h.rooms.filter((r) => isOutdoor(r) && !UNROOFED.has(r.kind));
  const curved = h.walls.filter((w) => w.pts.length > 3).reduce((s, w) => s + w.length, 0);
  const floorText = h.floor.type === "piers" ? `Concrete slab on slim columns (pilotis), ${h.floor.height.toFixed(1)} m above ground` : h.floor.type === "plinth" ? `Raised on a solid plinth, ${h.floor.height.toFixed(1)} m above ground` : `Concrete slab ${h.floor.height.toFixed(1)} m above ground`;
  const sh = shellOf(h);
  return {
    rows: [
      ["Style", STYLE_NAMES[h.style]],
      ["Plan form", `${FAMILY_NAMES[h.form.family] ?? h.form.family}. ${h.form.label}${h.levels === 2 && !/two-storey|two storeys/.test(h.form.label) ? ", two floors" : ""}`],
      ["Floor area", `${a.enclosed.toFixed(0)} m² inside, about ${a.gross.toFixed(0)} m² including walls${a.outdoor > 0.5 ? `; ${a.outdoor.toFixed(0)} m² of covered veranda or breezeway` : ""}`],
      ...(curved > 1 ? [["Curved walls", `${Math.round(curved)} m, built as short straight runs (no special blocks needed)`]] : []),
      ["Ceiling height", `${h.ceilingHeight.toFixed(1)} m`],
      ["Floor", floorText],
      ["Walls", h.wall.name],
      ["Roof", `${roofText(h)}. ${h.roof.covering}${h.roof.insulationMm ? `, ${h.roof.insulationMm} mm insulation` : ", no insulation"}. About ${Math.round(sh.surfaceArea)} m² of roof over ${Math.round(sh.planArea)} m² of ground`],
      ["Eaves", `Vary with direction, from the sun path: ${compass(h.eqAz)} ${eq.toFixed(1)} m, ${compass((h.eqAz + 180) % 360)} ${pole.toFixed(1)} m, east ${east.toFixed(1)} m, west ${west.toFixed(1)} m`],
      ...(verandas.length ? [["Outdoor rooms", verandas.map((v) => `${v.name.toLowerCase()} ${v.area.toFixed(0)} m²`).join(", ")]] : []),
      ["Windows", `${win.length} openings, ${winArea.toFixed(1)} m² (${Math.round((winArea / a.enclosed) * 100)} % of floor area). ${h.glazing.name}`],
      ...(vents ? [["High openings", `${vents}, with mesh and shutters`]] : []),
      ...(h.screens.length ? [["Sun screens", `${h.screens.length} perforated panels, ${Math.round(Math.min(...h.screens.map((s) => s.openness)) * 100)}-${Math.round(Math.max(...h.screens.map((s) => s.openness)) * 100)} % open depending on each wall's sun`]] : []),
      ...(h.pool ? [["Courtyard", "Shallow reflecting pool (landscape; not counted in the comfort estimate)"]] : []),
      ...(h.fans ? [["Ceiling fans", `${h.fans}`]] : []),
      ...(h.tank ? [["Rain tank", `${h.tank.litres.toLocaleString("en-GB")} litres`]] : []),
    ] as [string, string][],
    areas: a,
  };
}

export function FactsList({ h }: { h: HouseModel }) {
  const f = houseFacts(h);
  return (
    <dl className="kv">
      {f.rows.map(([k, v]) => (
        <div key={k} style={{ display: "contents" }}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function scheduleOf(h: HouseModel) {
  const rooms = new Map(h.rooms.map((r) => [r.id, r]));
  return h.openings
    .filter((o) => o.exterior || o.kind === "door")
    .map((o, i) => {
      const run = h.walls.find((w) => w.id === o.wall);
      return {
        ref: `${o.kind === "door" || o.kind === "glazedDoor" ? "D" : o.kind === "vent" ? "V" : "W"}${i + 1}`,
        room: rooms.get(o.room)?.name ?? "",
        type: o.kind === "door" ? (o.exterior ? "Outside door" : "Inside door") : o.kind === "glazedDoor" ? "Glazed door" : o.kind === "vent" ? "High vent" : o.kind === "louvre" ? "Louvre window" : o.kind === "sliding" ? "Sliding window" : "Window",
        size: `${o.width.toFixed(2)} x ${(o.head - o.sill).toFixed(2)} m${run && run.pts.length > 3 && o.width > 1 ? ", faceted" : ""}`,
        sill: o.sill.toFixed(2),
        facing: run ? compass(run.az) : "",
      };
    });
}
