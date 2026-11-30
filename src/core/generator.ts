// House generator: brief + climate + chosen moves -> HouseModel.
//
// v0.1 uses a small set of parametric typologies on a 0.6 m grid (the module
// that fits 450 mm blocks, 1.2 m sheets and 0.9 m doors) instead of the
// slicing-tree search described in design.md section 4.4. Each typology is a
// hand-checked arrangement of rows of rooms; room widths follow the brief.
// Doors, windows, vents, overhangs, roof, floor and constructions are then
// set by rule from the moves.

import type { ClimateYear } from "./climate.ts";
import type { Diagnosis } from "./diagnose.ts";
import {
  type Brief,
  type HouseModel,
  type Room,
  type RoomKind,
  type Side,
  type Typology,
  type Opening,
  type WallSeg,
  type WallBuild,
  type GlazingBuild,
  type RoofBuild,
  type FloorBuild,
  type VentControl,
  OPP,
  SIDES,
  HABITABLE,
  deriveWalls,
  boundsOf,
  sideAzimuth,
  isOutdoor,
  floorArea,
  roofRise,
  compass,
} from "./house.ts";
import type { Analysis, MoveState } from "./strategies.ts";
import { overhangFor, sunTable } from "./irradiance.ts";

const G = 0.6; // planning grid, m
const snap = (x: number, g = G) => Math.round(x / g) * g;
const snapUp = (x: number, g = G) => Math.ceil(x / g - 1e-9) * g;
const fix = (x: number) => Math.round(x * 1000) / 1000;

/* ---------------- constructions ---------------- */

// U-values and areal heat capacities are typical published values for these
// constructions (CIBSE Guide A tables 3.x; EN ISO 13786 annex A; ISO 13790
// table 12). They are estimates: real values depend on blocks, mortar and
// workmanship, and the UI says so.
export const WALLS: Record<string, WallBuild> = {
  sandcrete150: { id: "sandcrete150", name: "Sandcrete block 150 mm, rendered both sides", thickness: 0.18, U: 2.6, kappa: 60, alpha: 0.5 },
  brick230: { id: "brick230", name: "Fired brick 230 mm, plastered both sides", thickness: 0.26, U: 1.9, kappa: 140, alpha: 0.45 },
  block200: { id: "block200", name: "Dense concrete block 200 mm, plastered both sides", thickness: 0.23, U: 2.2, kappa: 120, alpha: 0.45 },
  timber200: { id: "timber200", name: "Timber frame, 200 mm mineral wool, gypsum lining", thickness: 0.3, U: 0.18, kappa: 18, alpha: 0.5 },
  timber100: { id: "timber100", name: "Timber frame, 100 mm mineral wool (older standard)", thickness: 0.18, U: 0.35, kappa: 18, alpha: 0.5 },
};
export const PARTITIONS: Record<string, WallBuild> = {
  block100: { id: "block100", name: "Block 100 mm, plastered", thickness: 0.13, U: 2.8, kappa: 50, alpha: 0.5 },
  brick115: { id: "brick115", name: "Brick 115 mm, plastered", thickness: 0.14, U: 2.6, kappa: 70, alpha: 0.5 },
  stud: { id: "stud", name: "Timber stud with gypsum board", thickness: 0.1, U: 1.8, kappa: 12, alpha: 0.5 },
};
export const GLAZING: Record<string, GlazingBuild> = {
  louvre: { id: "louvre", name: "Glass louvres with insect mesh and burglar bars", U: 5.8, g: 0.62, frame: 0.15 },
  casement: { id: "casement", name: "Single-glazed casement with outside shutters", U: 5.6, g: 0.7, frame: 0.25 },
  sliding: { id: "sliding", name: "Single-glazed aluminium sliding window", U: 5.9, g: 0.75, frame: 0.2 },
  double: { id: "double", name: "Double glazing, older type", U: 2.8, g: 0.7, frame: 0.3 },
  triple: { id: "triple", name: "Triple glazing, low-e, timber frame", U: 0.9, g: 0.5, frame: 0.3 },
};

/* ---------------- program ---------------- */

type Item = { kind: RoomKind; name: string; w: number };

function program(beds: 1 | 2 | 3) {
  const bedW = [3.6, 3.0, 3.0];
  const bedrooms: Item[] = Array.from({ length: beds }, (_, i) => ({ kind: "bed" as const, name: i === 0 ? "Bedroom 1" : `Bedroom ${i + 1}`, w: bedW[i] }));
  return { bedrooms, livingArea: 14 + 3 * beds };
}

function row(items: Item[], x0: number, y: number, d: number, level: 0 | 1 = 0): Room[] {
  let x = x0;
  return items.map((it) => {
    const r: Room = { id: "", kind: it.kind, name: it.name, x: fix(x), y: fix(y), w: fix(it.w), d: fix(d), level };
    x += it.w;
    return r;
  });
}

/* ---------------- typologies ---------------- */
// All templates are drawn with the equator side at y max ("S") and the
// west at x min. They are mirrored afterwards when needed.

function splitTemplate(beds: 1 | 2 | 3, verandaS: number): Room[] {
  const p = program(beds);
  const dL = 4.2, dS = 3.6;
  const depth = Math.max(dL + Math.max(1.8, verandaS - 0.6), dS + Math.max(2.4, verandaS));
  const livW = snapUp(p.livingArea / dL);
  const living: Item[] = [
    { kind: "store", name: "Store", w: 1.2 },
    { kind: "living", name: "Living and dining", w: livW },
    { kind: "kitchen", name: "Kitchen", w: 2.4 },
  ];
  const sleep: Item[] = [{ kind: "bath", name: "Bathroom", w: beds === 1 ? 1.8 : 2.4 }, ...[...p.bedrooms].reverse()];
  const lr = row(living, 0, 0, dL);
  const lx1 = lr[lr.length - 1].x + lr[lr.length - 1].w;
  const bw = 2.4;
  const sr = row(sleep, lx1 + bw, 0, dS);
  const sx1 = sr[sr.length - 1].x + sr[sr.length - 1].w;
  return [
    ...lr,
    { id: "", kind: "veranda", name: "Veranda", x: 0, y: dL, w: lx1, d: fix(depth - dL), level: 0 },
    { id: "", kind: "breezeway", name: "Breezeway", x: lx1, y: 0, w: bw, d: depth, level: 0 },
    ...sr,
    { id: "", kind: "veranda", name: "Veranda", x: lx1 + bw, y: dS, w: fix(sx1 - lx1 - bw), d: fix(depth - dS), level: 0 },
  ];
}

function courtyardTemplate(beds: 2 | 3): Room[] {
  const p = program(beds);
  const dN = 3.6, wW = 1.8, courtD = 4.2, dS = 4.2;
  const north = row([...p.bedrooms].reverse(), 0, 0, dN);
  let L = north.reduce((s, r) => s + r.w, 0);
  if (L < 7.2) {
    north[north.length - 1].w = fix(north[north.length - 1].w + (7.2 - L));
    L = 7.2;
  }
  const y1 = dN, y2 = dN + courtD;
  const rooms: Room[] = [
    ...north,
    { id: "", kind: "bath", name: "Bathroom", x: 0, y: y1, w: wW, d: 2.4, level: 0 },
    { id: "", kind: "store", name: "Store", x: 0, y: y1 + 2.4, w: wW, d: courtD - 2.4, level: 0 },
    { id: "", kind: "veranda", name: "Gallery", x: wW, y: y1, w: fix(L - wW), d: 1.5, level: 0 },
    { id: "", kind: "court", name: "Courtyard", x: wW, y: y1 + 1.5, w: fix(L - wW), d: fix(courtD - 1.5), level: 0 },
    ...row(
      [
        { kind: "kitchen", name: "Kitchen", w: 3.0 },
        { kind: "living", name: "Living and dining", w: fix(L - 3.0) },
      ],
      0,
      y2,
      dS,
    ),
  ];
  return rooms;
}

function compactTemplate(beds: 1 | 2 | 3, porch: number, terrace = 0): Room[] {
  const p = program(beds);
  const dN = 3.6, dH = 1.2, dS = 3.6;
  const others = p.bedrooms.slice(1).reverse();
  const nRow = row([{ kind: "bath", name: "Bathroom", w: 1.8 }, ...others], 0, 0, dN);
  const xh = nRow.reduce((s, r) => s + r.w, 0);
  const bed1: Room = { id: "", kind: "bed", name: "Bedroom 1", x: fix(xh), y: 0, w: 3.0, d: dN + dH, level: 0 };
  const L = xh + 3.0;
  const livW = Math.max(3.0, snapUp(p.livingArea / dS));
  const kitW = Math.max(2.4, fix(L - livW - (beds === 3 ? 1.2 : 0)));
  const sItems: Item[] = [
    ...(beds === 3 ? [{ kind: "store" as const, name: "Store", w: 1.2 }] : []),
    { kind: "kitchen", name: "Kitchen", w: kitW },
    { kind: "living", name: "Living and dining", w: fix(L - kitW - (beds === 3 ? 1.2 : 0)) },
  ];
  const rooms: Room[] = [
    ...nRow,
    bed1,
    { id: "", kind: "hall", name: "Hall", x: 0, y: dN, w: fix(xh), d: dH, level: 0 },
    ...row(sItems, 0, dN + dH, dS),
  ];
  if (porch > 0) {
    const liv = rooms.find((r) => r.kind === "living")!;
    rooms.push({ id: "", kind: "veranda", name: "Porch", x: liv.x, y: fix(dN + dH + dS), w: liv.w, d: fix(porch), level: 0 });
  } else if (terrace > 0) {
    const kit = rooms.find((r) => r.kind === "kitchen")!;
    const liv = rooms.find((r) => r.kind === "living")!;
    rooms.push({ id: "", kind: "terrace", name: "Terrace", x: kit.x, y: fix(dN + dH + dS), w: fix(liv.x + liv.w - kit.x), d: fix(terrace), level: 0 });
  }
  return rooms;
}

function compact2Template(): Room[] {
  const dN = 3.0, dS = 3.6;
  const g = [
    ...row(
      [
        { kind: "kitchen", name: "Kitchen", w: 3.0 },
        { kind: "stair", name: "Stair", w: 2.4 },
        { kind: "wc", name: "WC", w: 1.2 },
        { kind: "store", name: "Store", w: 1.2 },
      ],
      0,
      0,
      dN,
      0,
    ),
    ...row([{ kind: "living", name: "Living and dining", w: 7.8 }], 0, dN, dS, 0),
  ];
  const u = [
    ...row(
      [
        { kind: "bed", name: "Bedroom 2", w: 3.0 },
        { kind: "stair", name: "Stair", w: 2.4 },
        { kind: "bath", name: "Bathroom", w: 2.4 },
      ],
      0,
      0,
      dN,
      1,
    ),
    ...row(
      [
        { kind: "bed", name: "Bedroom 3", w: 3.0 },
        { kind: "hall", name: "Landing", w: 2.4 },
        { kind: "bed", name: "Bedroom 1", w: 2.4 },
      ],
      0,
      dN,
      dS,
      1,
    ),
  ];
  return [...g, ...u];
}

/* ---------------- openings ---------------- */

type OpeningRules = {
  wfr: number;
  weights: Record<Side, number>;
  sill: number;
  head: number;
  glazingKind: "louvre" | "window" | "sliding";
  openable: number;
  vents: boolean;
  hoods: Record<Side, number>;
  crossVent: boolean;
  /** Widest single window per side (modern style: tall narrow slots facing east and west). */
  maxUnit: Record<Side, number>;
  modern: boolean;
};

const DOOR_PRIORITY: RoomKind[] = ["hall", "veranda", "breezeway", "stair", "living", "kitchen"];

type Span = [number, number];

function placeInFree(free: Span[], width: number, prefer: "centre" | "start" | "end" = "centre"): number | null {
  const fits = free.filter(([a, b]) => b - a >= width - 1e-6).sort((p, q) => q[1] - q[0] - (p[1] - p[0]));
  if (!fits.length) return null;
  const [a, b] = fits[0];
  if (prefer === "start") return a + width / 2;
  if (prefer === "end") return b - width / 2;
  return (a + b) / 2;
}
function reserve(free: Span[], c: number, w: number, margin = 0.2): Span[] {
  const lo = c - w / 2 - margin, hi = c + w / 2 + margin;
  const out: Span[] = [];
  for (const [a, b] of free) {
    if (hi <= a || lo >= b) out.push([a, b]);
    else {
      if (lo > a) out.push([a, lo]);
      if (hi < b) out.push([hi, b]);
    }
  }
  return out.filter(([a, b]) => b - a > 0.3);
}

function placeOpenings(rooms: Room[], walls: WallSeg[], interior: ReturnType<typeof deriveWalls>["interior"], rules: OpeningRules, h: number) {
  const openings: Opening[] = [];
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const free = new Map<string, Span[]>();
  const freeOf = (id: string, a0: number, a1: number) => {
    if (!free.has(id)) free.set(id, [[a0 + 0.15, a1 - 0.15]]);
    return free.get(id)!;
  };
  const add = (o: Omit<Opening, "id">) => openings.push({ ...o, id: `o${openings.length}` });
  const doorHead = rules.modern ? Math.min(rules.head, 2.6) : 2.1;

  // 1. Doors between rooms and from rooms to outdoor circulation.
  const done = new Set<string>();
  const enclosed = rooms.filter((r) => !isOutdoor(r));
  const hasDoor = (id: string) => done.has(id);
  for (const r of enclosed) {
    if (r.kind === "living" || (r.kind === "stair" && r.level === 1)) continue;
    const cands: { target: Room; wall: string; a0: number; a1: number; exterior: boolean; side: Side }[] = [];
    for (const iw of interior) {
      if (!iw.rooms.includes(r.id) || iw.a1 - iw.a0 < 1.0) continue;
      const other = byId.get(iw.rooms[0] === r.id ? iw.rooms[1] : iw.rooms[0])!;
      const side: Side = iw.axis === "y" ? (iw.c === r.x ? "W" : "E") : iw.c === r.y ? "N" : "S";
      cands.push({ target: other, wall: iw.id, a0: iw.a0, a1: iw.a1, exterior: false, side });
    }
    for (const w of walls) {
      if (w.room !== r.id || !w.facesRoom || w.a1 - w.a0 < 1.0) continue;
      cands.push({ target: byId.get(w.facesRoom)!, wall: w.id, a0: w.a0, a1: w.a1, exterior: true, side: w.side });
    }
    let pri = (k: RoomKind) => {
      const i = DOOR_PRIORITY.indexOf(k);
      return i < 0 ? 99 : i;
    };
    if (r.kind === "store") pri = (k) => (k === "kitchen" ? 0 : k === "veranda" || k === "court" || k === "breezeway" ? 1 : k === "living" ? 2 : 9);
    if (r.kind === "kitchen") pri = (k) => (k === "living" ? 0 : k === "breezeway" ? 1 : DOOR_PRIORITY.indexOf(k) < 0 ? 99 : DOOR_PRIORITY.indexOf(k) + 2);
    if (r.kind === "wc" || r.kind === "bath") pri = (k) => (k === "hall" ? 0 : k === "stair" ? 1 : k === "breezeway" ? 2 : k === "veranda" ? 3 : k === "kitchen" ? 5 : k === "living" ? 6 : 9);
    cands.sort((p, q) => pri(p.target.kind) - pri(q.target.kind) || q.a1 - q.a0 - (p.a1 - p.a0));
    const w0 = r.kind === "bath" || r.kind === "wc" || r.kind === "store" ? 0.8 : 0.9;
    for (const c of cands) {
      const w = rules.modern && c.exterior && r.kind === "bed" ? Math.min(1.5, c.a1 - c.a0 - 0.6) : w0;
      if (pri(c.target.kind) >= 99 || c.target.kind === "bed" || c.target.kind === "bath" || c.target.kind === "wc") continue;
      const fr = freeOf(c.wall, c.a0, c.a1);
      const at = placeInFree(fr, w, c.exterior ? "start" : "centre");
      if (at == null) continue;
      free.set(c.wall, reserve(fr, at, w));
      const glazed = rules.modern && c.exterior && r.kind === "bed";
      add({ kind: glazed ? "glazedDoor" : "door", room: r.id, level: r.level, wall: c.wall, exterior: c.exterior, side: c.side, at, width: w, sill: 0, head: doorHead, openable: glazed ? 0.5 : 0, hood: 0 });
      done.add(r.id);
      break;
    }
  }

  // 2. Living room: a wide glazed door to the veranda/court if it has one,
  //    otherwise a front door on the equator side.
  for (const r of enclosed.filter((x) => x.kind === "living")) {
    const out = walls.filter((w) => w.room === r.id && w.facesRoom && w.a1 - w.a0 >= 1.5).sort((p, q) => q.a1 - q.a0 - (p.a1 - p.a0))[0];
    const ext = out ?? walls.filter((w) => w.room === r.id && w.side === "S" && w.a1 - w.a0 >= 1.2)[0] ?? walls.filter((w) => w.room === r.id && w.a1 - w.a0 >= 1.2)[0];
    if (!ext) continue;
    const w = out ? (rules.modern ? Math.min(3.6, snap(out.a1 - out.a0 - 1.2, 0.3)) : 1.8) : 1.0;
    const fr = freeOf(ext.id, ext.a0, ext.a1);
    const at = placeInFree(fr, w);
    if (at == null) continue;
    free.set(ext.id, reserve(fr, at, w));
    add({ kind: out ? "glazedDoor" : "door", room: r.id, level: 0, wall: ext.id, exterior: true, side: ext.side, at, width: w, sill: 0, head: doorHead, openable: out ? 0.5 : 0, hood: 0 });
    // A second (back) door on the kitchen if it has an outside wall that is not west.
  }
  for (const r of enclosed.filter((x) => x.kind === "kitchen" && !hasDoor(`${x.id}-back`))) {
    const already = openings.some((o) => o.room === r.id && o.exterior && o.kind === "door");
    if (already) continue;
    const ext = walls.filter((w) => w.room === r.id && w.side !== "W" && w.a1 - w.a0 >= 1.5).sort((p, q) => (p.facesRoom ? -1 : 1) - (q.facesRoom ? -1 : 1))[0];
    if (!ext) continue;
    const fr = freeOf(ext.id, ext.a0, ext.a1);
    const at = placeInFree(fr, 0.9, "end");
    if (at == null) continue;
    free.set(ext.id, reserve(fr, at, 0.9));
    add({ kind: "door", room: r.id, level: r.level, wall: ext.id, exterior: true, side: ext.side, at, width: 0.9, sill: 0, head: doorHead, openable: 0, hood: 0 });
  }

  // 3. Windows: target area from the window-to-floor ratio, shared out over
  //    the room's outside walls by orientation weights.
  for (const r of enclosed) {
    const habitable = HABITABLE.has(r.kind);
    const segs = walls.filter((w) => w.room === r.id && (w.faces !== "breezeway" || habitable));
    if (!segs.length) continue;
    const wet = r.kind === "bath" || r.kind === "wc";
    const ratio = habitable ? rules.wfr : wet ? 0.08 : r.kind === "store" ? 0 : 0.06;
    let target = r.w * r.d * ratio;
    // Glazed doors already give light and air.
    for (const o of openings) if (o.room === r.id && o.kind === "glazedDoor") target -= o.width * (o.head - o.sill) * 0.7;
    const sill = wet ? 1.5 : r.kind === "kitchen" ? Math.max(1.0, rules.sill) : r.kind === "hall" || r.kind === "stair" ? 1.2 : rules.sill;
    const head = rules.head;
    const H = head - sill;
    if (target > 0.15) {
      let wsum = 0;
      const ws = segs.map((s) => {
        let w = rules.weights[s.side] * (s.a1 - s.a0);
        if (rules.crossVent && habitable) w = (s.a1 - s.a0) * (s.side === "N" || s.side === "S" ? 1 : rules.weights[s.side]);
        // Modern: put most of the glass where a veranda or courtyard shades it.
        if (rules.modern && s.facesRoom && s.faces !== "terrace") w *= 2.5;
        wsum += w;
        return w;
      });
      // In cross-ventilated plans make sure opposite walls both get a window.
      segs.forEach((s, i) => {
        if (ws[i] <= 0) return;
        let a = (target * ws[i]) / wsum;
        const len = s.a1 - s.a0;
        let width = Math.min(len - 0.6, snap(a / H, 0.15));
        if (width < 0.45) {
          if (a / H < 0.2) return;
          width = Math.min(len - 0.6, 0.45);
          if (width < 0.45) return;
        }
        const unit = rules.maxUnit[s.side];
        const parts = width > unit ? Math.ceil(width / unit) : 1;
        const pw = Math.max(0.45, snap(width / parts, 0.15));
        // Place units; if one does not fit beside a door, use the widest gap
        // left and carry on until the area is placed or the wall is full.
        for (let k = 0; k < parts + 3 && a > 0.2; k++) {
          const fr = freeOf(s.id, s.a0, s.a1);
          const widest = fr.reduce((m, [p, q]) => Math.max(m, q - p), 0);
          const ww = Math.min(pw, Math.floor(((widest - 0.05) / 0.15)) * 0.15, Math.max(0.45, snap(a / H, 0.15)));
          if (ww < 0.45) break;
          const at = placeInFree(fr, ww);
          if (at == null) break;
          free.set(s.id, reserve(fr, at, ww, 0.3));
          const kind = wet ? "window" : rules.glazingKind;
          add({ kind, room: r.id, level: r.level, wall: s.id, exterior: true, side: s.side, at, width: fix(ww), sill, head, openable: rules.openable, hood: s.facesRoom ? 0 : rules.hoods[s.side] });
          a -= ww * H;
        }
      });
    }
    // High vents above windows for night cooling and stack ventilation.
    if (rules.vents && h >= 2.7 && r.kind !== "stair") {
      const segsW = new Set(openings.filter((o) => o.room === r.id && o.exterior && o.kind !== "door").map((o) => o.wall));
      for (const s of segs) {
        if (!segsW.has(s.id) && !(wet && s === segs[0])) continue;
        const win = openings.find((o) => o.wall === s.id && o.room === r.id && o.kind !== "door");
        const at = win ? win.at : (s.a0 + s.a1) / 2;
        add({ kind: "vent", room: r.id, level: r.level, wall: s.id, exterior: true, side: s.side, at, width: Math.min(1.2, win?.width ?? 0.6), sill: h - 0.45, head: h - 0.15, openable: 0.8, hood: 0 });
      }
    }
  }
  return openings;
}

/* ---------------- main entry ---------------- */

export type GenInput = { c: ClimateYear; d: Diagnosis; a: Analysis; brief: Brief; moves: MoveState };

export function generateHouse({ c, d, a, brief, moves }: GenInput): HouseModel {
  const notes: string[] = [];
  const cold = a.cls === "cold";
  const south = c.lat < 0;
  const rotation: 0 | 90 = moves.axisEW ? 0 : 90;
  const eqSide: Side = "S";
  const ceiling = moves.compactWarm ? 2.5 : moves.raisedOpen || moves.courtyard || moves.crossVent ? 3.0 : 2.7;

  const style = brief.style ?? "modern";
  const modern = style === "modern";
  // Typology.
  let typology: Typology = "compact";
  if (moves.compactWarm && brief.beds === 3) typology = "compact2";
  else if (moves.courtyard && brief.beds >= 2) typology = "courtyard";
  else if (moves.crossVent) typology = "split";

  // Window geometry and sun-sized overhangs per side.
  // Modern style: tall windows (floor to near ceiling) where the eaves can
  // shade them; simple style: ordinary windows.
  const sill = modern ? (cold ? 0.4 : 0.3) : moves.crossVent ? 0.6 : cold ? 0.8 : 0.9;
  const head = modern ? Math.round((ceiling - 0.25) * 100) / 100 : 2.1;
  const sun = sunTable(c);
  const real = (s: Side) => {
    // Template side -> real azimuth, after mirroring and rotation.
    const ms: Side = south && (s === "N" || s === "S") ? OPP[s] : s;
    return sideAzimuth(ms, rotation);
  };
  const flatRoof = typology === "courtyard";
  const gap = flatRoof ? 0.15 : ceiling - head;
  const over: Record<Side, number> = { N: 0.3, E: 0.3, S: 0.3, W: 0.3 };
  const rainEaves = d.mahoney.totals.H3 >= 3 ? 0.9 : 0.6;
  if (moves.overhangs) {
    for (const s of SIDES) {
      const need = overhangFor(c, sun, real(s), gap, head - sill, a.warm).depth;
      const cap = s === "E" || s === "W" ? 1.2 : s === "S" ? 2.4 : 1.5;
      over[s] = Math.min(cap, Math.max(flatRoof ? 0 : rainEaves, need));
    }
    if (cold) for (const s of SIDES) over[s] = Math.min(over[s], 0.6);
  } else if (moves.raisedOpen || moves.rainRoof) {
    for (const s of SIDES) over[s] = 0.45;
  }

  // Build the room layout.
  const verandaS = Math.max(0, over.S > 1.2 ? snapUp(over.S) : 0);
  let rooms: Room[];
  if (typology === "split") rooms = splitTemplate(brief.beds, verandaS);
  else if (typology === "courtyard") rooms = courtyardTemplate(brief.beds as 2 | 3);
  else if (typology === "compact2") rooms = compact2Template();
  else rooms = compactTemplate(brief.beds, verandaS >= 1.8 ? verandaS : moves.overhangs && over.S > 0.9 ? 1.8 : 0, modern && !cold ? 2.4 : 0);
  if (verandaS > 0) notes.push(`The ${south ? "north" : "south"} side needs about ${verandaS.toFixed(1)} m of shade, so it gets a veranda rather than plain eaves.`);

  // Buffer on the west: templates have stores and wet rooms at x min. Without
  // the west-shade move, flip so bedrooms take the west end instead.
  const L = Math.max(...rooms.map((r) => r.x + r.w));
  if (!moves.westShade && typology !== "compact2") rooms = rooms.map((r) => ({ ...r, x: fix(L - r.x - r.w) }));
  // Southern hemisphere: equator side is north, so mirror across y.
  const D = Math.max(...rooms.map((r) => r.y + r.d));
  if (south) rooms = rooms.map((r) => ({ ...r, y: fix(D - r.y - r.d) }));
  // Stable ids.
  const counter: Record<string, number> = {};
  rooms = rooms.map((r) => {
    counter[r.kind] = (counter[r.kind] ?? 0) + 1;
    return { ...r, id: `${r.kind}${counter[r.kind]}` };
  });

  const mapSide = (s: Side): Side => (south && (s === "N" || s === "S") ? OPP[s] : s);
  const realOver: Record<Side, number> = { N: over[mapSide("N")], E: over.E, S: over[mapSide("S")], W: over.W };
  const { walls, interior } = deriveWalls(rooms);

  // Window rules.
  const weights: Record<Side, number> = { N: 1, E: 1, S: 1, W: 1 };
  if (moves.westShade) weights.W = 0.25;
  if (moves.sunWindows) {
    weights[mapSide("S")] = cold ? (modern ? 3.2 : 1.8) : 1.6;
    weights[mapSide("N")] = cold ? (modern ? 0.2 : 0.3) : 0.6;
    weights.E = cold ? 0.6 : weights.E;
    if (cold) weights.W = 0.6;
  }
  let wfr = 0.15;
  if (moves.crossVent) wfr = 0.2;
  if (moves.courtyard) wfr = 0.13;
  if (cold) wfr = modern ? 0.24 : 0.15;
  // Modern style: more glass, placed where verandas, courtyards and screens shade it.
  if (modern && !cold) wfr = a.cls === "hot-humid" ? 0.3 : a.cls === "hot-dry" ? 0.18 : 0.22;
  const glazingKind: OpeningRules["glazingKind"] = moves.crossVent || moves.raisedOpen ? "louvre" : "window";
  const hoods: Record<Side, number> = { N: 0, E: 0, S: 0, W: 0 };
  if (flatRoof && moves.overhangs) for (const s of SIDES) hoods[s] = fix(Math.min(s === "E" || s === "W" ? 0.9 : 1.2, Math.max(0.45, overhangFor(c, sun, sideAzimuth(s, rotation), 0.15, head - sill, a.warm).depth)));
  const openings = placeOpenings(rooms, walls, interior, {
    wfr,
    weights,
    sill,
    head,
    glazingKind,
    openable: glazingKind === "louvre" ? 0.85 : cold ? 0.5 : 0.8,
    vents: moves.nightVent || moves.crossVent || moves.raisedOpen || (modern && a.cls === "mild"),
    hoods,
    crossVent: moves.crossVent,
    modern,
    maxUnit: modern ? { N: 2.4, S: cold ? 3.6 : 2.4, E: moves.westShade || a.cls === "hot-dry" ? 0.6 : 1.2, W: moves.westShade || a.cls === "hot-dry" ? 0.6 : 1.2 } : { N: 2.4, S: 2.4, E: 2.4, W: 2.4 },
  }, ceiling);

  // Constructions.
  let wall = WALLS.sandcrete150, partition = PARTITIONS.block100;
  if (moves.compactWarm) {
    wall = WALLS.timber200;
    partition = PARTITIONS.stud;
  } else if (cold) {
    wall = WALLS.timber100;
    partition = PARTITIONS.stud;
  } else if (moves.mass) {
    wall = a.cls === "hot-dry" ? WALLS.brick230 : WALLS.block200;
    partition = PARTITIONS.brick115;
  }
  if (!cold && a.warmShare >= a.coolShare && (moves.westShade || moves.coolRoof)) wall = { ...wall, alpha: 0.35, name: `${wall.name}, light colour` };
  const glazing = cold ? (moves.compactWarm ? GLAZING.triple : GLAZING.double) : glazingKind === "louvre" ? GLAZING.louvre : moves.courtyard ? GLAZING.casement : GLAZING.casement;

  // Roof.
  const heavyRain = d.maxMonthRain > 300 || d.mahoney.totals.H3 >= 4;
  let roof: RoofBuild;
  const lowSide: Side = mapSide("N");
  if (flatRoof) {
    roof = {
      form: "flat",
      pitch: 1,
      overhang: modern ? { N: 0.6, E: 0.6, S: 0.6, W: 0.6 } : { N: 0.15, E: 0.15, S: 0.15, W: 0.15 },
      lowSide,
      covering: moves.coolRoof ? "Concrete slab, 50 mm insulation, white reflective coating" : "Concrete slab, bare",
      alpha: moves.coolRoof ? 0.3 : 0.7,
      emissivity: 0.9,
      type: "slab",
      uDeck: moves.coolRoof ? 0.7 : 3.2,
      uCeiling: moves.coolRoof ? 0.7 : 3.2,
      voidAch: 0,
      kappa: 300,
      insulationMm: moves.coolRoof ? 50 : 0,
      colour: moves.coolRoof ? "white" : "concrete",
    };
  } else {
    let form: RoofBuild["form"] = cold ? "gable" : moves.rainRoof ? "mono" : "hip";
    if (modern && !cold) {
      // Modern: one sweeping roof that is also the shade and the rain collector.
      if (a.cls === "hot-humid") form = heavyRain ? "butterfly" : "wave";
      else form = "mono";
    }
    const pitch = cold ? 35 : form === "mono" || form === "wave" ? (heavyRain ? 18 : 12) : form === "butterfly" ? 15 : 22;
    const insul = moves.compactWarm ? 300 : cold ? 150 : moves.coolRoof ? 75 : 0;
    const reflective = moves.coolRoof && a.warmShare >= a.coolShare;
    roof = {
      form,
      pitch,
      overhang: cold ? (modern ? { N: 0.15, E: 0.15, S: Math.max(0.15, Math.min(0.6, realOver.S)), W: 0.15 } : { N: 0.4, E: 0.4, S: Math.max(0.4, realOver.S), W: 0.4 }) : realOver,
      lowSide,
      covering: cold ? (modern ? "Dark standing-seam metal on battens" : "Concrete tiles on battens") : reflective ? "Pre-painted white metal sheet, reflective foil under" : moves.coolRoof ? "Pre-painted mid-grey metal sheet" : "Galvanised or dark metal sheet",
      alpha: cold ? 0.65 : reflective ? 0.3 : moves.coolRoof ? 0.6 : 0.65,
      emissivity: reflective || cold || moves.coolRoof ? 0.85 : 0.4,
      type: "void",
      uDeck: reflective ? 2.0 : 6.0,
      uCeiling: moves.compactWarm ? 0.13 : cold ? 0.25 : moves.coolRoof ? 0.45 : 2.2,
      voidAch: reflective ? 10 : 3,
      kappa: cold ? 20 : 12,
      insulationMm: insul,
      colour: cold ? "dark" : reflective ? "white" : moves.coolRoof ? "light" : "metal",
    };
  }

  // Floor. Raised only for floods: in these climates the model finds that
  // contact with the ground helps (it stays near the annual mean), so the
  // raised floor is a solid plinth rather than piers. See docs/how-it-works.md.
  let floor: FloorBuild = { type: "slab", height: 0.3, U: 0.7, kappa: 110, ground: true };
  if (moves.floodFloor && modern) {
    floor = { type: "piers", height: brief.floods === "yes" ? 0.9 : 0.6, U: 1.2, kappa: 110, ground: false };
    notes.push("In the modern style the raised floor is a concrete slab on slim columns (pilotis), so air and flood water pass under it. The comfort estimate includes the loss of ground contact.");
  } else if (moves.floodFloor) floor = { type: "plinth", height: brief.floods === "yes" ? 0.9 : 0.6, U: 0.7, kappa: 110, ground: true };
  if (moves.compactWarm) floor = { ...floor, U: 0.12 };
  else if (cold) floor = { ...floor, U: 0.25 };

  const crossVent = typology === "split" ? 0.9 : typology === "courtyard" ? 0.6 : typology === "compact" ? 0.4 : 0.3;
  let ventControl: VentControl = "always-when-warm";
  if (cold) ventControl = "cold-climate";
  else if (moves.nightVent) ventControl = "night-flush";
  else if (a.cls === "mild") ventControl = "when-warm";
  const fans = moves.fans ? rooms.filter((r) => r.kind === "bed" || r.kind === "living").length : 0;

  const house: HouseModel = {
    version: 1,
    label: "Designed for this climate",
    brief,
    typology,
    rotation,
    mirrored: south,
    levels: typology === "compact2" ? 2 : 1,
    ceilingHeight: ceiling,
    rooms,
    walls,
    interior,
    openings,
    wall,
    partition,
    glazing,
    roof,
    floor,
    crossVent: moves.crossVent ? crossVent : Math.min(crossVent, 0.4),
    nightVents: moves.nightVent,
    fans,
    ventControl,
    infiltrationAch: moves.compactWarm ? 0.3 : cold ? 0.6 : glazingKind === "louvre" ? 1.5 : 1.0,
    westShade: { trees: moves.westShade, screen: moves.westShade && typology !== "courtyard" },
    tank: null,
    style,
    screens: [],
    clerestory: false,
    pool: null,
    bounds: boundsOf(rooms),
    equatorSide: south ? "N" : eqSide,
    notes,
  };
  if (modern) {
    // Perforated screens on the sun-struck facades that are not already shaded by verandas.
    const scr = new Set<Side>();
    if (moves.westShade || a.cls === "hot-dry") scr.add("W");
    if (!cold && a.warmShare >= 0.15 && a.wallSunWarm.E > 60) scr.add("E");
    if (a.cls === "hot-dry") scr.add(mapSide("S"));
    house.screens = [...scr];
    house.clerestory = a.cls === "mild" && house.roof.form === "mono";
    const court = rooms.find((r) => r.kind === "court");
    if (court) house.pool = { x: fix(court.x + 0.9), y: fix(court.y + 0.9), w: fix(court.w - 1.8), d: fix(Math.max(0.9, court.d - 1.8)) };
    if (house.screens.length) notes.push(`Perforated screens stand 0.4 m in front of the ${house.screens.map((s) => compass(sideAzimuth(s, rotation))).join(", ")} walls. They let air and some light through and cut direct sun on those walls by about half.`);
  }
  if ((house.roof.form === "mono" || house.roof.form === "wave") && roofRise(house) > 2.2) house.roof.pitch = Math.round((Math.atan(2.2 / (house.bounds.y1 - house.bounds.y0 + house.roof.overhang.N + house.roof.overhang.S)) * 180) / Math.PI);
  return house;
}

/** The comparison house: a plain block box of the same size, as commonly
 *  built. Same orientation as the design, so orientation is not credited
 *  twice. Hot climates: sandcrete walls, bare metal roof with a thin
 *  ceiling, small sliding windows, short eaves, slab on the ground, no
 *  fans. Cold climates: an older insulated timber house with double
 *  glazing. */
export function generateBaseline({ c, d, a, brief }: Omit<GenInput, "moves">): HouseModel {
  const cold = a.cls === "cold";
  const off = Object.fromEntries(
    ["axisEW", "overhangs", "westShade", "crossVent", "raisedOpen", "mass", "nightVent", "coolRoof", "courtyard", "compactWarm", "sunWindows", "rainRoof", "floodFloor", "fans"].map((k) => [k, false]),
  ) as MoveState;
  off.axisEW = true;
  off.westShade = false;
  const h = generateHouse({ c, d, a, brief: { ...brief, style: "simple" }, moves: off });
  h.brief = brief;
  h.label = "Typical local house";
  h.roof = { ...h.roof, form: "hip", pitch: 22, overhang: { N: 0.45, E: 0.45, S: 0.45, W: 0.45 } };
  h.ceilingHeight = cold ? 2.5 : 2.7;
  h.ventControl = cold ? "cold-climate" : "daytime-habit";
  h.wall = cold ? WALLS.timber100 : { ...WALLS.sandcrete150, alpha: 0.5 };
  h.glazing = cold ? GLAZING.double : GLAZING.sliding;
  h.openings = h.openings.map((o) => (o.kind === "window" || o.kind === "louvre" ? { ...o, kind: cold ? "window" : "sliding", openable: cold ? 0.5 : 0.45 } : o));
  h.crossVent = 0.3;
  h.infiltrationAch = cold ? 0.6 : 1.0;
  h.notes = [];
  return h;
}

/** Floor areas for display. */
export function areas(h: HouseModel) {
  const enclosed = floorArea(h.rooms);
  const outdoor = h.rooms.filter((r) => isOutdoor(r) && r.kind !== "court").reduce((s, r) => s + r.w * r.d, 0);
  // Gross: add half the wall thickness around enclosed rooms (rough).
  const perim = h.walls.reduce((s, w) => s + (w.a1 - w.a0), 0);
  const gross = enclosed + perim * h.wall.thickness * 0.5 + h.interior.reduce((s, w) => s + (w.a1 - w.a0), 0) * h.partition.thickness * 0.5;
  return { enclosed, outdoor, gross };
}
