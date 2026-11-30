// Plain description of the generated house, used on screen, in print and in
// the comparison view.
import type { HouseModel, Side } from "@/core/house";
import { TYPOLOGY_NAMES, compass, sideAzimuth, isOutdoor, OPP } from "@/core/house";
import { areas } from "@/core/generator";

export function houseFacts(h: HouseModel) {
  const a = areas(h);
  const win = h.openings.filter((o) => o.kind === "window" || o.kind === "louvre" || o.kind === "sliding" || o.kind === "glazedDoor");
  const winArea = win.reduce((s, o) => s + o.width * (o.head - o.sill), 0);
  const vents = h.openings.filter((o) => o.kind === "vent").length;
  const sideName = (s: Side) => compass(sideAzimuth(s, h.rotation));
  const longWalls = h.rotation === 0 ? "north and south" : "east and west";
  const eaves = (["N", "E", "S", "W"] as Side[]).map((s) => `${sideName(s)} ${h.roof.overhang[s].toFixed(1)} m`).join(", ");
  const verandas = h.rooms.filter((r) => r.kind === "veranda");
  const floorText = h.floor.type === "piers" ? `Concrete slab on slim columns (pilotis), ${h.floor.height.toFixed(1)} m above ground` : h.floor.type === "slab" ? `Concrete slab ${h.floor.height.toFixed(1)} m above ground` : h.floor.type === "plinth" ? `Raised on a solid plinth, ${h.floor.height.toFixed(1)} m above ground` : `Raised on piers, ${h.floor.height.toFixed(1)} m above ground`;
  const roofName =
    h.roof.form === "flat"
      ? "Flat concrete roof with parapet"
      : h.roof.form === "wave"
        ? `Curved shell roof rising to the ${sideName(OPP[h.roof.lowSide])}, draining to the ${sideName(h.roof.lowSide)}`
        : h.roof.form === "butterfly"
          ? `Butterfly roof (${h.roof.pitch}°) draining to a central valley gutter`
          : h.roof.form === "mono"
        ? `Single slope (${h.roof.pitch}°), draining to the ${sideName(h.roof.lowSide)}${h.clerestory ? ", with a glazed clerestory under the high edge" : ""}`
        : h.roof.form === "gable"
          ? `Gable roof (${h.roof.pitch}°)`
          : `Hipped roof (${h.roof.pitch}°)`;
  return {
    rows: [
      ["Style", h.style === "modern" ? "Modern" : "Simple build"],
      ["Layout", `${TYPOLOGY_NAMES[h.typology]}${h.levels === 2 && h.typology !== "compact2" ? ", two floors" : ""}`],
      ["Orientation", `Long walls face ${longWalls}`],
      ["Floor area", `${a.enclosed.toFixed(0)} m² inside, about ${a.gross.toFixed(0)} m² including walls${a.outdoor > 0.5 ? `; ${a.outdoor.toFixed(0)} m² of covered veranda or breezeway` : ""}`],
      ["Ceiling height", `${h.ceilingHeight.toFixed(1)} m`],
      ["Floor", floorText],
      ["Walls", h.wall.name],
      ["Roof", `${roofName}. ${h.roof.covering}${h.roof.insulationMm ? `, ${h.roof.insulationMm} mm insulation` : ", no insulation"}`],
      ["Eaves", h.roof.form === "flat" ? "Concrete sunshades over windows instead of eaves" : eaves],
      ...(verandas.length ? [["Verandas", verandas.map((v) => `${v.name.toLowerCase()} ${Math.min(v.w, v.d).toFixed(1)} m deep`).join(", ")]] : []),
      ["Windows", `${win.length} openings, ${winArea.toFixed(1)} m² (${Math.round((winArea / a.enclosed) * 100)} % of floor area). ${h.glazing.name}`],
      ...(vents ? [[h.clerestory ? "High openings" : "High vents", h.clerestory ? `${vents} opening clerestory panes` : `${vents}, with mesh and shutters`]] : []),
      ...(h.screens.length ? [["Sun screens", `Perforated panels 0.4 m in front of the ${h.screens.map((s) => sideName(s)).join(", ")} walls`]] : []),
      ...(h.pool ? [["Courtyard", "Shallow reflecting pool (landscape; not counted in the comfort estimate)"]] : []),
      ...(h.fans ? [["Ceiling fans", `${h.fans}`]] : []),
      ...(h.tank ? [["Rain tank", `${h.tank.litres.toLocaleString("en-GB")} litres`]] : []),
    ] as [string, string][],
    areas: a,
    rooms: h.rooms.filter((r) => !isOutdoor(r)),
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
    .map((o, i) => ({
      ref: `${o.kind === "door" || o.kind === "glazedDoor" ? "D" : o.kind === "vent" ? "V" : "W"}${i + 1}`,
      room: rooms.get(o.room)?.name ?? "",
      type:
        o.kind === "door"
          ? o.exterior
            ? "Outside door"
            : "Inside door"
          : o.kind === "glazedDoor"
            ? "Glazed double door"
            : o.kind === "vent"
              ? "High vent"
              : o.kind === "louvre"
                ? "Louvre window"
                : o.kind === "sliding"
                  ? "Sliding window"
                  : "Window",
      size: `${o.width.toFixed(1)} x ${(o.head - o.sill).toFixed(2)} m`,
      sill: o.sill.toFixed(2),
      facing: o.exterior ? compass(sideAzimuth(o.side, h.rotation)) : "",
    }));
}
