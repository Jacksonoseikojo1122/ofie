// HouseModel: the single description of a generated house. The 3D viewer,
// the 2D plan, the thermal model, the rain model and the materials list all
// read only this.
//
// Rooms are polygons in plan coordinates (metres, x east, y south). Walls are
// found from the rooms: an edge shared by two enclosed rooms is an interior
// wall; any other edge of an enclosed room is an outside wall, which may face
// an outdoor room (veranda, breezeway, courtyard, terrace). Curved walls are
// runs of short straight edges, each with its own compass direction, so the
// thermal model sees a curved wall as the set of directions it really faces.

import { type Pt, area as polyArea, outward, azimuthOf, key, dist, boundsOfPts, polylineLength, centroid } from "./geom.ts";

export type RoomKind = "living" | "kitchen" | "bed" | "bath" | "wc" | "store" | "hall" | "stair" | "veranda" | "breezeway" | "court" | "terrace";
export const OUTDOOR = new Set<RoomKind>(["veranda", "breezeway", "court", "terrace"]);
/** Open to the sky: not under the roof. */
export const UNROOFED = new Set<RoomKind>(["court", "terrace"]);
export const HABITABLE = new Set<RoomKind>(["living", "kitchen", "bed"]);

export type Room = { id: string; kind: RoomKind; name: string; poly: Pt[]; level: 0 | 1; area: number };

export type OpeningKind = "window" | "louvre" | "sliding" | "door" | "glazedDoor" | "vent";

/** A run of outside wall: consecutive edges of one room facing the same thing.
 *  Points go along the room's boundary; the outside is on the right-hand
 *  side when walking from pts[0] to the end. */
export type WallRun = {
  id: string;
  room: string;
  level: 0 | 1;
  pts: Pt[];
  length: number;
  faces: RoomKind | null;
  facesRoom: string | null;
  /** Mean outward azimuth, deg. */
  az: number;
};

export type InteriorWall = { id: string; level: 0 | 1; pts: Pt[]; length: number; rooms: [string, string] };

export type Opening = {
  id: string;
  kind: OpeningKind;
  room: string;
  level: 0 | 1;
  /** Wall it sits in: a WallRun id or an InteriorWall id. */
  wall: string;
  exterior: boolean;
  /** Centre position, as arclength along the wall's points. */
  at: number;
  width: number;
  sill: number;
  head: number;
  /** Fraction of the opening area that can be opened for air. */
  openable: number;
  /** Sunshade (chajja) depth directly above this opening, m. 0 if none. */
  hood: number;
};

export type WallBuild = { id: string; name: string; thickness: number; U: number; kappa: number; alpha: number };
export type GlazingBuild = { id: string; name: string; U: number; g: number; frame: number };

export type RoofForm = "mono" | "gable" | "hip" | "flat" | "shell";
export type ShellProfile = "scoop" | "valley" | "crest" | "dome" | "plate";

export type RoofBuild = {
  form: RoofForm;
  /** For shells: how the surface is shaped across the plan. */
  profile: ShellProfile;
  pitch: number;
  /** Eave depth (m) for each compass direction in 15 degree steps (24 values), from the sun analysis. */
  eaveByAz: number[];
  covering: string;
  alpha: number;
  emissivity: number;
  type: "void" | "slab";
  uDeck: number;
  uCeiling: number;
  voidAch: number;
  kappa: number;
  insulationMm: number;
  colour: "white" | "light" | "metal" | "dark" | "concrete";
  /** Azimuth the roof rises towards (scoop: the hot-season wind; mono: the equator side). */
  highAz: number;
};

export type FloorBuild = { type: "slab" | "plinth" | "piers"; height: number; U: number; kappa: number; ground: boolean };

export type Style = "futuristic" | "contemporary" | "simple";
export const STYLE_NAMES: Record<Style, string> = { futuristic: "Futuristic", contemporary: "Contemporary", simple: "Simple build" };

export type Brief = {
  beds: 1 | 2 | 3;
  people: number;
  floods: "yes" | "no" | "unsure";
  terrain: "open" | "suburban" | "urban";
  style?: Style;
};

export type VentControl = "always-when-warm" | "when-warm" | "night-flush" | "daytime-habit" | "cold-climate" | "closed";

/** The chosen plan form, kept for the UI, the 3D roof and the alternatives list. */
export type PlanForm = {
  family: string;
  label: string;
  /** Why this form, in plain words (from the search). */
  why: string;
  spine: Pt[];
  closed: boolean;
  /** Offsets across the spine that bound the roofed part. */
  t0: number;
  t1: number;
  /** Offsets that bound the rooms band (the rest of t0..t1 is veranda or gallery). */
  r0: number;
  r1: number;
  /** Arc radius, if the spine is a circular arc (for dimensions). */
  radius?: number;
  /** Plan turn, degrees clockwise from the family's base orientation. */
  turn: number;
};

export type HouseModel = {
  version: 2;
  label: string;
  brief: Brief;
  style: Style;
  form: PlanForm;
  levels: 1 | 2;
  ceilingHeight: number;
  rooms: Room[];
  walls: WallRun[];
  interior: InteriorWall[];
  openings: Opening[];
  wall: WallBuild;
  partition: WallBuild;
  glazing: GlazingBuild;
  roof: RoofBuild;
  floor: FloorBuild;
  crossVent: number;
  nightVents: boolean;
  fans: number;
  ventControl: VentControl;
  infiltrationAch: number;
  westShade: { trees: boolean };
  /** Perforated screens in front of wall runs; openness 0-1 follows the sun exposure. */
  screens: { wall: string; openness: number }[];
  pool: Pt[] | null;
  tank: { litres: number; x: number; y: number } | null;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  /** Azimuth of the equator side (180 in the north, 0 in the south). */
  eqAz: number;
  notes: string[];
};

export const isOutdoor = (r: Room) => OUTDOOR.has(r.kind);
export const floorArea = (rooms: Room[]) => rooms.filter((r) => !isOutdoor(r)).reduce((s, r) => s + r.area, 0);

export function compass(az: number) {
  const names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  return names[Math.round((((az % 360) + 360) % 360) / 45) % 8];
}

/** Eave depth for a compass direction, interpolated from the 24-value table. */
export function eaveAt(roof: Pick<RoofBuild, "eaveByAz">, az: number) {
  const a = ((az % 360) + 360) % 360;
  const i = Math.floor(a / 15), f = a / 15 - i;
  const t = roof.eaveByAz;
  return t[i % 24] * (1 - f) + t[(i + 1) % 24] * f;
}

type Edge = { a: Pt; b: Pt; room: Room };

/** Find outside wall runs and interior walls from the room polygons. */
export function deriveWalls(rooms: Room[]) {
  const walls: WallRun[] = [];
  const interior: InteriorWall[] = [];
  const byEdge = new Map<string, Edge[]>();
  const ek = (a: Pt, b: Pt, level: number) => `${level}|${key(a)}|${key(b)}`;
  for (const r of rooms) {
    const p = r.poly;
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      const k = ek(a, b, r.level);
      (byEdge.get(k) ?? byEdge.set(k, []).get(k)!).push({ a, b, room: r });
    }
  }
  const seen = new Set<string>();
  for (const r of rooms) {
    if (isOutdoor(r)) continue;
    const p = r.poly;
    type Cls = { other: Room | null; a: Pt; b: Pt };
    const cls: Cls[] = p.map((a, i) => {
      const b = p[(i + 1) % p.length];
      const twin = byEdge.get(ek(b, a, r.level))?.[0];
      return { other: twin ? twin.room : null, a, b };
    });
    const same = (x: Cls, y: Cls) => (x.other?.id ?? "") === (y.other?.id ?? "");
    // A corner sharper than ~35 degrees also starts a new run (a box room has four walls).
    const turn = (x: Cls, y: Cls) => {
      const d1 = [x.b[0] - x.a[0], x.b[1] - x.a[1]], d2 = [y.b[0] - y.a[0], y.b[1] - y.a[1]];
      const c = (d1[0] * d2[0] + d1[1] * d2[1]) / ((Math.hypot(d1[0], d1[1]) || 1) * (Math.hypot(d2[0], d2[1]) || 1));
      // Interior walls are never split by corners; outside walls split at corners sharper than ~50 degrees.
      return !x.other || isOutdoor(x.other) ? c < 0.64 : false;
    };
    let start = cls.findIndex((c, i) => {
      const prev = cls[(i - 1 + cls.length) % cls.length];
      return !same(c, prev) || turn(prev, c);
    });
    if (start < 0) start = 0;
    const order = [...cls.slice(start), ...cls.slice(0, start)];
    const groups: Cls[][] = [];
    for (const c of order) {
      const g = groups[groups.length - 1];
      if (g && same(g[g.length - 1], c) && !turn(g[g.length - 1], c)) g.push(c);
      else groups.push([c]);
    }
    for (const g of groups) {
      const pts: Pt[] = [g[0].a, ...g.map((c) => c.b)];
      const other = g[0].other;
      const length = polylineLength(pts);
      if (length < 0.05) continue;
      if (other && !isOutdoor(other)) {
        const k = [r.id, other.id].sort().join("|") + `|${key(pts[0])}|${key(pts[pts.length - 1])}`;
        const k2 = [r.id, other.id].sort().join("|") + `|${key(pts[pts.length - 1])}|${key(pts[0])}`;
        if (seen.has(k) || seen.has(k2)) continue;
        seen.add(k);
        seen.add(k2);
        interior.push({ id: `i${interior.length}`, level: r.level, pts, length, rooms: [r.id, other.id] });
      } else {
        let sx = 0, sy = 0;
        for (let i = 1; i < pts.length; i++) {
          const n = outward(pts[i - 1], pts[i]);
          const l = dist(pts[i - 1], pts[i]);
          sx += n[0] * l;
          sy += n[1] * l;
        }
        walls.push({ id: `w${walls.length}`, room: r.id, level: r.level, pts, length, faces: other ? other.kind : null, facesRoom: other ? other.id : null, az: azimuthOf([sx, sy]) });
      }
    }
  }
  return { walls, interior };
}

export function makeRoom(id: string, kind: RoomKind, name: string, poly: Pt[], level: 0 | 1 = 0): Room {
  return { id, kind, name, poly, level, area: polyArea(poly) };
}

export function boundsOf(rooms: Room[]) {
  return boundsOfPts(rooms.filter((r) => !UNROOFED.has(r.kind)).flatMap((r) => r.poly));
}

export const levelBase = (h: HouseModel, level: 0 | 1) => h.floor.height + level * (h.ceilingHeight + 0.25);
export const roomCentre = (r: Room) => centroid(r.poly);
