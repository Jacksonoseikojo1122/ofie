// House generator: brief + climate + chosen moves + a plan form -> HouseModel.
//
// The plan form comes from the layout search (plan.ts, design.ts). This
// file sets everything else by rule from the moves: doors, windows, vents,
// eaves (sized per compass direction from the sun path), screens, walls,
// roof, floor, ventilation behaviour and the comparison house.

import type { ClimateYear } from "./climate.ts";
import type { Diagnosis } from "./diagnose.ts";
import {
  type Brief,
  type HouseModel,
  type Room,
  type RoomKind,
  type Opening,
  type WallRun,
  type InteriorWall,
  type WallBuild,
  type GlazingBuild,
  type RoofBuild,
  type FloorBuild,
  type VentControl,
  type Style,
  HABITABLE,
  UNROOFED,
  deriveWalls,
  boundsOf,
  isOutdoor,
  floorArea,
  eaveAt,
} from "./house.ts";
import { type Analysis, type MoveState, wallSunAt } from "./strategies.ts";
import { overhangFor, sunTable } from "./irradiance.ts";
import { candidates, type Candidate } from "./plan.ts";
import { centroid, lerp } from "./geom.ts";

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


/* ---------------- openings ---------------- */

type OpeningRules = {
  wfr: number;
  weight: (run: WallRun) => number;
  sill: number;
  head: number;
  glazingKind: "louvre" | "window" | "sliding";
  openable: number;
  vents: boolean;
  hood: (run: WallRun) => number;
  maxUnit: (run: WallRun) => number;
  modern: boolean;
  /** How directly a wall faces the equator (1 = square on). */
  eqScore: (run: WallRun) => number;
};

type Span = [number, number];

function placeInFree(free: Span[], width: number, prefer: "centre" | "start" = "centre"): number | null {
  const fits = free.filter(([a, b]) => b - a >= width - 1e-6).sort((p, q) => q[1] - q[0] - (p[1] - p[0]));
  if (!fits.length) return null;
  const [a, b] = fits[0];
  return prefer === "start" ? a + width / 2 : (a + b) / 2;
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

const DOOR_PRIORITY: RoomKind[] = ["hall", "stair", "veranda", "breezeway", "living", "kitchen", "terrace", "court"];

function placeOpenings(rooms: Room[], walls: WallRun[], interior: InteriorWall[], rules: OpeningRules, h: number) {
  const openings: Opening[] = [];
  const byId = new Map(rooms.map((r) => [r.id, r]));
  const free = new Map<string, Span[]>();
  const freeOf = (id: string, L: number) => {
    if (!free.has(id)) free.set(id, [[0.1, L - 0.1]]);
    return free.get(id)!;
  };
  const add = (o: Omit<Opening, "id">) => openings.push({ ...o, id: `o${openings.length}` });
  const doorHead = rules.modern ? Math.min(rules.head, 2.6) : 2.1;
  const enclosed = rules ? rooms.filter((r) => !isOutdoor(r)) : [];

  // 1. Doors.
  for (const r of enclosed) {
    if (r.kind === "living" || (r.kind === "stair" && r.level === 1)) continue;
    const cands: { target: Room; wall: string; L: number; exterior: boolean }[] = [];
    for (const iw of interior) {
      if (!iw.rooms.includes(r.id) || iw.length < 0.9) continue;
      cands.push({ target: byId.get(iw.rooms[0] === r.id ? iw.rooms[1] : iw.rooms[0])!, wall: iw.id, L: iw.length, exterior: false });
    }
    for (const w of walls) if (w.room === r.id && w.facesRoom && w.length >= 1.0) cands.push({ target: byId.get(w.facesRoom)!, wall: w.id, L: w.length, exterior: true });
    let pri = (k: RoomKind) => {
      const i = DOOR_PRIORITY.indexOf(k);
      return i < 0 ? 99 : i;
    };
    if (r.kind === "store") pri = (k) => (k === "kitchen" ? 0 : k === "veranda" || k === "court" || k === "breezeway" ? 1 : k === "hall" || k === "stair" ? 2 : k === "living" ? 3 : 99);
    if (r.kind === "kitchen") pri = (k) => (k === "living" ? 0 : k === "hall" ? 1 : k === "breezeway" ? 2 : DOOR_PRIORITY.indexOf(k) < 0 ? 99 : DOOR_PRIORITY.indexOf(k) + 3);
    if (r.kind === "wc" || r.kind === "bath") pri = (k) => (k === "hall" ? 0 : k === "stair" ? 1 : k === "breezeway" ? 2 : k === "veranda" ? 3 : k === "kitchen" ? 5 : k === "living" ? 6 : 99);
    cands.sort((p, q) => pri(p.target.kind) - pri(q.target.kind) || q.L - p.L);
    for (const c of cands) {
      if (pri(c.target.kind) >= 99 || c.target.kind === "bed" || c.target.kind === "bath" || c.target.kind === "wc") continue;
      const glazed = rules.modern && c.exterior && r.kind === "bed";
      const w = Math.min(c.L - 0.25, glazed ? Math.min(1.5, c.L - 0.6) : r.kind === "bath" || r.kind === "wc" || r.kind === "store" ? 0.8 : 0.9);
      if (w < 0.7) continue;
      const fr = freeOf(c.wall, c.L);
      const at = placeInFree(fr, w, c.exterior ? "start" : "centre");
      if (at == null) continue;
      free.set(c.wall, reserve(fr, at, w));
      add({ kind: glazed ? "glazedDoor" : "door", room: r.id, level: r.level, wall: c.wall, exterior: c.exterior, at, width: w, sill: 0, head: doorHead, openable: glazed ? 0.5 : 0, hood: 0 });
      break;
    }
  }

  // 2. Living room: a wide glazed door to the veranda, terrace or court, or a front door.
  for (const r of enclosed.filter((x) => x.kind === "living")) {
    const out = walls.filter((w) => w.room === r.id && w.facesRoom && w.length >= 1.5).sort((p, q) => q.length - p.length)[0];
    const ext = out ?? walls.filter((w) => w.room === r.id && w.length >= 1.2).sort((p, q) => rules.eqScore(q) - rules.eqScore(p) || q.length - p.length)[0];
    if (!ext) continue;
    // Modern styles: the living room opens with a wide glass wall, onto the veranda if there is one.
    const wide = rules.modern ? Math.min(3.6, Math.floor((ext.length - 1.2) / 0.3) * 0.3) : 0;
    const w = out ? (rules.modern ? wide : 1.8) : wide >= 1.8 ? wide : 1.0;
    const glass = !!out || wide >= 1.8;
    const fr = freeOf(ext.id, ext.length);
    const at = placeInFree(fr, w);
    if (at == null) continue;
    free.set(ext.id, reserve(fr, at, w));
    add({ kind: glass ? "glazedDoor" : "door", room: r.id, level: r.level, wall: ext.id, exterior: true, at, width: w, sill: 0, head: doorHead, openable: glass ? 0.5 : 0, hood: 0 });
  }
  // Kitchen back door.
  for (const r of enclosed.filter((x) => x.kind === "kitchen")) {
    if (openings.some((o) => o.room === r.id && o.exterior && o.kind === "door")) continue;
    const ext = walls.filter((w) => w.room === r.id && w.length >= 1.5 && !(w.az > 225 && w.az < 315)).sort((p, q) => (p.facesRoom ? -1 : 1) - (q.facesRoom ? -1 : 1))[0];
    if (!ext) continue;
    const fr = freeOf(ext.id, ext.length);
    const at = placeInFree(fr, 0.9, "start");
    if (at == null) continue;
    free.set(ext.id, reserve(fr, at, 0.9));
    add({ kind: "door", room: r.id, level: r.level, wall: ext.id, exterior: true, at, width: 0.9, sill: 0, head: doorHead, openable: 0, hood: 0 });
  }

  // 3. Windows by window-to-floor ratio, shared over the room's outside walls.
  for (const r of enclosed) {
    const habitable = HABITABLE.has(r.kind);
    const segs = walls.filter((w) => w.room === r.id && (w.faces !== "breezeway" || habitable));
    if (!segs.length) continue;
    const wet = r.kind === "bath" || r.kind === "wc";
    const ratio = habitable ? rules.wfr : wet ? 0.08 : r.kind === "store" ? 0 : 0.06;
    let target = r.area * ratio;
    for (const o of openings) if (o.room === r.id && o.kind === "glazedDoor") target -= o.width * (o.head - o.sill) * 0.7;
    const sill = wet ? 1.5 : r.kind === "kitchen" ? Math.max(1.0, rules.sill) : r.kind === "hall" || r.kind === "stair" ? 1.2 : rules.sill;
    const head = rules.head;
    const H = head - sill;
    if (target > 0.15) {
      const ws = segs.map((s) => rules.weight(s) * s.length);
      const wsum = ws.reduce((a, b) => a + b, 0) || 1;
      segs.forEach((s, i) => {
        if (ws[i] <= 0) return;
        let a = (target * ws[i]) / wsum;
        const unit = rules.maxUnit(s);
        for (let k = 0; k < 8 && a > 0.2; k++) {
          const fr = freeOf(s.id, s.length);
          const widest = fr.reduce((m, [p, q]) => Math.max(m, q - p), 0);
          const ww = Math.min(unit, Math.floor((widest - 0.05) / 0.15) * 0.15, Math.max(0.45, Math.round(a / H / 0.15) * 0.15));
          if (ww < 0.45) break;
          const at = placeInFree(fr, ww);
          if (at == null) break;
          free.set(s.id, reserve(fr, at, ww, 0.3));
          add({ kind: wet ? "window" : rules.glazingKind, room: r.id, level: r.level, wall: s.id, exterior: true, at, width: Math.round(ww * 100) / 100, sill, head, openable: rules.openable, hood: s.facesRoom ? 0 : rules.hood(s) });
          a -= ww * H;
        }
      });
    }
    // High vents above windows.
    if (rules.vents && h >= 2.7 && r.kind !== "stair") {
      const withWin = new Set(openings.filter((o) => o.room === r.id && o.exterior && o.kind !== "door").map((o) => o.wall));
      for (const s of segs) {
        if (!withWin.has(s.id) && !(wet && s === segs[0])) continue;
        const win = openings.find((o) => o.wall === s.id && o.room === r.id && o.kind !== "door");
        add({ kind: "vent", room: r.id, level: r.level, wall: s.id, exterior: true, at: win ? win.at : s.length / 2, width: Math.min(1.2, win?.width ?? 0.6), sill: h - 0.45, head: h - 0.15, openable: 0.8, hood: 0 });
      }
    }
  }
  return openings;
}

/* ---------------- house ---------------- */

export type GenInput = { c: ClimateYear; d: Diagnosis; a: Analysis; brief: Brief; moves: MoveState; plan?: Candidate };

export function planInput(c: ClimateYear, d: Diagnosis, a: Analysis, brief: Brief, moves: MoveState) {
  return {
    style: brief.style ?? "futuristic",
    cls: a.cls,
    beds: brief.beds,
    eqAz: c.lat >= 0 ? 180 : 0,
    windAz: d.roseHot.prevailing,
    westShade: moves.westShade,
    crossVent: moves.crossVent,
    courtyard: moves.courtyard && brief.beds >= 2,
    compactWarm: moves.compactWarm,
    axisEW: moves.axisEW,
    heavyRain: d.maxMonthRain > 300 || d.mahoney.totals.H3 >= 4,
  };
}

/** Eave depth needed for each compass direction (24 values, 15 degrees apart). */
export function eaveTable(c: ClimateYear, a: Analysis, moves: MoveState, gap: number, H: number, rainEaves: number, cold: boolean) {
  const sun = sunTable(c);
  return Array.from({ length: 24 }, (_, i) => {
    const az = i * 15;
    if (!moves.overhangs) return moves.raisedOpen || moves.rainRoof ? 0.45 : 0.3;
    const need = overhangFor(c, sun, az, gap, H, a.warm).depth;
    const eastWest = Math.abs(Math.sin((az * Math.PI) / 180)) > 0.85;
    const cap = cold ? 0.6 : eastWest ? 1.2 : 2.4;
    return Math.round(Math.min(cap, Math.max(rainEaves, need)) * 100) / 100;
  });
}

export function generateHouse({ c, d, a, brief, moves, plan }: GenInput): HouseModel {
  const notes: string[] = [];
  const cold = a.cls === "cold";
  const style: Style = brief.style ?? "futuristic";
  const modern = style !== "simple";
  const fut = style === "futuristic";
  const eqAz = c.lat >= 0 ? 180 : 0;
  const cand = plan ?? candidates(planInput(c, d, a, brief, moves))[0];
  const rooms = cand.rooms;
  const levels = cand.levels;
  const ceiling = moves.compactWarm ? 2.5 : moves.raisedOpen || moves.courtyard || moves.crossVent ? 3.0 : 2.7;
  const sill = modern ? (cold ? 0.4 : 0.3) : moves.crossVent ? 0.6 : cold ? 0.8 : 0.9;
  const head = modern ? Math.round((ceiling - 0.25) * 100) / 100 : 2.1;
  const flatRoof = !fut && (cand.form.family === "U");
  const rainEaves = d.mahoney.totals.H3 >= 3 ? 0.9 : 0.6;
  const eaveByAz = eaveTable(c, a, moves, flatRoof ? 0.15 : ceiling - head, head - sill, flatRoof ? 0.15 : rainEaves, cold);
  if (cold && modern) for (let i = 0; i < 24; i++) eaveByAz[i] = Math.min(eaveByAz[i], Math.abs(((i * 15 - eqAz + 540) % 360) - 180) < 60 ? 0.6 : 0.2);
  const { walls, interior } = deriveWalls(rooms);

  // Window rules.
  const sunAt = (az: number) => wallSunAt(a, az);
  const toEq = (az: number) => Math.cos(((az - eqAz) * Math.PI) / 180);
  const weight = (w: WallRun) => {
    let k = 1;
    if (moves.westShade && w.az > 225 && w.az < 315 && !w.facesRoom) k *= 0.25;
    if (moves.sunWindows) k *= cold ? Math.max(0.15, 1.4 + 1.6 * toEq(w.az)) : Math.max(0.5, 1.1 + 0.5 * toEq(w.az));
    if (modern && w.facesRoom && w.faces !== "terrace") k *= 2.5;
    return k;
  };
  let wfr = 0.15;
  if (moves.crossVent) wfr = 0.2;
  if (moves.courtyard) wfr = 0.13;
  if (cold) wfr = modern ? 0.24 : 0.15;
  if (modern && !cold) wfr = a.cls === "hot-humid" ? 0.3 : a.cls === "hot-dry" ? 0.18 : 0.22;
  const glazingKind: OpeningRules["glazingKind"] = moves.crossVent || moves.raisedOpen ? "louvre" : "window";
  const roofForHood = { eaveByAz };
  const openings = placeOpenings(
    rooms,
    walls,
    interior,
    {
      wfr,
      weight,
      sill,
      head,
      glazingKind,
      openable: glazingKind === "louvre" ? 0.85 : cold ? 0.5 : 0.8,
      vents: moves.nightVent || moves.crossVent || moves.raisedOpen || (modern && a.cls === "mild"),
      hood: (w) => (flatRoof && moves.overhangs ? Math.min(1.2, Math.max(0.45, eaveAt(roofForHood, w.az))) : 0),
      maxUnit: (w) => (cold ? (modern && toEq(w.az) > 0.5 ? 3.6 : 2.4) : modern && !w.facesRoom && sunAt(w.az) > 150 && a.warmShare >= 0.15 ? 0.6 : 2.4),
      modern,
      eqScore: (w) => toEq(w.az),
    },
    ceiling,
  );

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
  const glazing = cold ? (moves.compactWarm ? GLAZING.triple : GLAZING.double) : glazingKind === "louvre" ? GLAZING.louvre : GLAZING.casement;

  // Roof.
  const heavyRain = d.maxMonthRain > 300 || d.mahoney.totals.H3 >= 4;
  const windAz = d.roseHot.prevailing;
  let roof: RoofBuild;
  const reflective = moves.coolRoof && a.warmShare >= a.coolShare;
  const base = {
    eaveByAz,
    emissivity: reflective || cold || moves.coolRoof ? 0.85 : 0.4,
  };
  if (flatRoof || (fut && a.cls === "hot-dry")) {
    roof = {
      ...base,
      form: flatRoof ? "flat" : "shell",
      profile: flatRoof ? "plate" : "crest",
      pitch: flatRoof ? 1 : 12,
      covering: fut ? "Insulated concrete shell, white finish" : moves.coolRoof ? "Concrete slab, 50 mm insulation, white reflective coating" : "Concrete slab, bare",
      alpha: moves.coolRoof ? 0.3 : 0.7,
      emissivity: 0.9,
      type: "slab",
      uDeck: moves.coolRoof ? 0.7 : 3.2,
      uCeiling: moves.coolRoof ? 0.7 : 3.2,
      voidAch: 0,
      kappa: 300,
      insulationMm: moves.coolRoof ? 50 : 0,
      colour: moves.coolRoof ? "white" : "concrete",
      highAz: windAz,
    };
  } else {
    let profile: RoofBuild["profile"] = "crest";
    let highAz = eqAz;
    if (fut) {
      if (cold) profile = "dome";
      else if (a.cls === "hot-humid") {
        profile = heavyRain ? "valley" : "scoop";
        highAz = windAz;
      } else profile = "scoop";
    } else if (style === "contemporary") {
      if (cold) profile = "crest";
      else if (a.cls === "hot-humid" && heavyRain) profile = "valley";
      else profile = "scoop";
      if (a.cls === "hot-humid") highAz = windAz;
    } else profile = moves.rainRoof && !cold ? "scoop" : "crest";
    const pitch = cold ? 35 : profile === "valley" ? 15 : profile === "scoop" ? (heavyRain ? 18 : 12) : profile === "dome" ? 25 : 22;
    const insul = moves.compactWarm ? 300 : cold ? 150 : moves.coolRoof ? 75 : 0;
    roof = {
      ...base,
      form: "shell",
      profile,
      pitch,
      covering: cold ? (fut ? "Insulated shell, dark standing-seam metal" : modern ? "Dark standing-seam metal on battens" : "Concrete tiles on battens") : reflective ? (fut ? "White shell: pre-painted metal or GFRC, reflective foil under" : "Pre-painted white metal sheet, reflective foil under") : moves.coolRoof ? "Pre-painted mid-grey metal sheet" : "Galvanised or dark metal sheet",
      alpha: cold ? 0.65 : reflective ? 0.3 : moves.coolRoof ? 0.6 : 0.65,
      type: "void",
      uDeck: reflective ? 2.0 : 6.0,
      uCeiling: moves.compactWarm ? 0.13 : cold ? 0.25 : moves.coolRoof ? 0.45 : 2.2,
      voidAch: reflective ? 10 : 3,
      kappa: cold ? 20 : 12,
      insulationMm: insul,
      colour: cold ? "dark" : reflective ? "white" : moves.coolRoof ? "light" : "metal",
      highAz,
    };
  }

  // Floor.
  let floor: FloorBuild = { type: "slab", height: 0.3, U: 0.7, kappa: 110, ground: true };
  if (moves.floodFloor && modern) {
    floor = { type: "piers", height: brief.floods === "yes" ? 0.9 : 0.6, U: 1.2, kappa: 110, ground: false };
    notes.push("The raised floor is a concrete slab on slim columns (pilotis), so air and flood water pass under it. The comfort estimate includes the loss of ground contact.");
  } else if (moves.floodFloor) floor = { type: "plinth", height: brief.floods === "yes" ? 0.9 : 0.6, U: 0.7, kappa: 110, ground: true };
  if (moves.compactWarm) floor = { ...floor, U: 0.12 };
  else if (cold) floor = { ...floor, U: 0.25 };

  const single = ["arc", "scurve", "bar", "L", "crescent", "U", "twin"].includes(cand.form.family);
  const crossVent = single ? 0.9 : cand.form.family === "ring" ? 0.5 : 0.4;
  let ventControl: VentControl = "always-when-warm";
  if (cold) ventControl = "cold-climate";
  else if (moves.nightVent) ventControl = "night-flush";
  else if (a.cls === "mild") ventControl = "when-warm";
  const fans = moves.fans ? rooms.filter((r) => r.kind === "bed" || r.kind === "living").length : 0;

  // Perforated screens: density follows each wall's own warm-hour sun.
  const screens: HouseModel["screens"] = [];
  if (modern && !cold) {
    for (const w of walls) {
      if (w.facesRoom) continue;
      const E = sunAt(w.az);
      if (a.warmShare >= 0.15 && E > 110 && (moves.westShade || a.cls === "hot-dry" || E > 180)) screens.push({ wall: w.id, openness: Math.round(Math.max(0.3, Math.min(0.7, 0.85 - E / 450)) * 100) / 100 });
    }
    if (screens.length) notes.push(`Perforated screens stand 0.4 m in front of the sunniest outside walls. Their openness follows each wall's own sun: about ${Math.round(Math.min(...screens.map((s) => s.openness)) * 100)} % open where the sun is strongest, up to ${Math.round(Math.max(...screens.map((s) => s.openness)) * 100)} % where it is weaker.`);
  }
  const court = rooms.find((r) => r.kind === "court");
  const pool = modern && court ? court.poly.map((p) => lerp(centroid(court.poly), p, 0.55)) : null;
  notes.unshift(cand.form.why);

  const house: HouseModel = {
    version: 2,
    label: "Designed for this climate",
    brief,
    style,
    form: cand.form,
    levels,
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
    westShade: { trees: moves.westShade },
    screens,
    pool,
    tank: null,
    bounds: boundsOf(rooms),
    eqAz,
    notes,
  };
  return house;
}

/** The comparison house: a plain block box of the same size, as commonly
 *  built, simple style, same orientation. */
export function generateBaseline({ c, d, a, brief }: Omit<GenInput, "moves" | "plan">): HouseModel {
  const cold = a.cls === "cold";
  const off = Object.fromEntries(
    ["axisEW", "overhangs", "westShade", "crossVent", "raisedOpen", "mass", "nightVent", "coolRoof", "courtyard", "compactWarm", "sunWindows", "rainRoof", "floodFloor", "fans"].map((k) => [k, false]),
  ) as MoveState;
  off.axisEW = true;
  const sb = { ...brief, style: "simple" as Style };
  const plan = candidates(planInput(c, d, a, sb, off))[0];
  const h = generateHouse({ c, d, a, brief: sb, moves: off, plan });
  h.brief = brief;
  h.label = "Typical local house";
  h.roof = { ...h.roof, profile: "crest", pitch: 22, eaveByAz: new Array(24).fill(0.45) };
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

export function areas(h: HouseModel) {
  const enclosed = floorArea(h.rooms);
  const outdoor = h.rooms.filter((r) => isOutdoor(r) && !UNROOFED.has(r.kind)).reduce((s, r) => s + r.area, 0);
  const perim = h.walls.reduce((s, w) => s + w.length, 0);
  const gross = enclosed + perim * h.wall.thickness * 0.5 + h.interior.reduce((s, w) => s + w.length, 0) * h.partition.thickness * 0.5;
  return { enclosed, outdoor, gross };
}
