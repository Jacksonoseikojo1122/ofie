// HouseModel: the single description of a generated house. The 3D viewer,
// the 2D plan, the thermal model, the rain model and the materials list all
// read only this.
//
// Plan coordinates are metres in the house's own frame: x runs along the
// long axis (east when rotation = 0) and y runs across it (south when
// rotation = 0), so a plan drawn with y downwards has north at the top.
// Room sides are named for rotation 0: N = y min, S = y max, W = x min,
// E = x max. `sideAzimuth` gives the real compass direction.

export type Side = "N" | "E" | "S" | "W";
export const SIDES: Side[] = ["N", "E", "S", "W"];
export const OPP: Record<Side, Side> = { N: "S", S: "N", E: "W", W: "E" };
const BASE_AZ: Record<Side, number> = { N: 0, E: 90, S: 180, W: 270 };

export type RoomKind = "living" | "kitchen" | "bed" | "bath" | "wc" | "store" | "hall" | "stair" | "veranda" | "breezeway" | "court" | "terrace";
export const OUTDOOR = new Set<RoomKind>(["veranda", "breezeway", "court", "terrace"]);
/** Open to the sky: not under the roof. */
export const UNROOFED = new Set<RoomKind>(["court", "terrace"]);
export const HABITABLE = new Set<RoomKind>(["living", "kitchen", "bed"]);
export const CIRCULATION = new Set<RoomKind>(["hall", "stair", "veranda", "breezeway"]);

export type Room = { id: string; kind: RoomKind; name: string; x: number; y: number; w: number; d: number; level: 0 | 1 };

export type OpeningKind = "window" | "louvre" | "sliding" | "door" | "glazedDoor" | "vent";

export type WallSeg = {
  id: string;
  room: string;
  side: Side;
  level: 0 | 1;
  /** Start and end along the wall's axis (x for N/S walls, y for E/W walls). */
  a0: number;
  a1: number;
  /** Fixed coordinate of the wall line (y for N/S walls, x for E/W walls). */
  c: number;
  /** Outdoor room this wall faces, if any (veranda, breezeway, court). */
  faces: RoomKind | null;
  facesRoom: string | null;
};

export type InteriorWall = { id: string; level: 0 | 1; axis: "x" | "y"; c: number; a0: number; a1: number; rooms: [string, string] };

export type Opening = {
  id: string;
  kind: OpeningKind;
  room: string;
  level: 0 | 1;
  /** Wall it sits in: an exterior segment id or an interior wall id. */
  wall: string;
  exterior: boolean;
  side: Side;
  /** Centre position along the wall axis, in plan coordinates. */
  at: number;
  width: number;
  sill: number;
  head: number;
  /** Fraction of the opening area that can be opened for air. */
  openable: number;
  /** Sunshade (chajja) depth directly above this opening, m. 0 if none. */
  hood: number;
};

export type WallBuild = {
  id: string;
  name: string;
  thickness: number;
  /** U-value, W/m2K. */
  U: number;
  /** Areal heat capacity of the inner side, kJ/m2K (EN ISO 13786). */
  kappa: number;
  /** Solar absorptance of the outer finish. */
  alpha: number;
};

export type GlazingBuild = { id: string; name: string; U: number; g: number; frame: number };

export type RoofBuild = {
  form: "mono" | "gable" | "hip" | "flat" | "butterfly" | "wave";
  pitch: number;
  /** Eaves overhang beyond the walls (or veranda edge) on each side, m. */
  overhang: Record<Side, number>;
  /** Side the water drains to (mono) or the gutter that feeds the tank. */
  lowSide: Side;
  covering: string;
  alpha: number;
  emissivity: number;
  /** "void": sheet roof over a ceiling and a roof space. "slab": concrete roof slab. */
  type: "void" | "slab";
  /** U-value of the roof deck above the void (sheet plus any foil or insulation), W/m2K. */
  uDeck: number;
  /** U-value of the ceiling between the room and the roof space (or of the slab), W/m2K. */
  uCeiling: number;
  /** Roof space air changes per hour from eaves and ridge vents. */
  voidAch: number;
  /** Areal heat capacity of the roof node, kJ/m2K. */
  kappa: number;
  insulationMm: number;
  colour: "white" | "light" | "metal" | "dark" | "concrete";
};

export type FloorBuild = {
  type: "slab" | "plinth" | "piers";
  /** Height of the finished floor above ground, m. */
  height: number;
  U: number;
  kappa: number;
  /** True if the floor sits on the ground (slab, plinth); false if air passes under it. */
  ground: boolean;
};

export type Style = "modern" | "simple";

export type Brief = {
  beds: 1 | 2 | 3;
  /** Architectural language. Climate moves drive the form in both. */
  style?: Style;
  people: number;
  floods: "yes" | "no" | "unsure";
  terrain: "open" | "suburban" | "urban";
};

export type Typology = "split" | "courtyard" | "compact" | "compact2";
export const TYPOLOGY_NAMES: Record<Typology, string> = {
  split: "Two blocks with a breezeway",
  courtyard: "Rooms around a courtyard",
  compact: "Compact single storey",
  compact2: "Compact two storeys",
};

export type VentControl = "always-when-warm" | "when-warm" | "night-flush" | "daytime-habit" | "cold-climate" | "closed";

export type HouseModel = {
  version: 1;
  label: string;
  brief: Brief;
  typology: Typology;
  /** 0: long axis east-west. 90: turned a quarter turn clockwise (long axis north-south). */
  rotation: 0 | 90;
  /** Whether the template was mirrored across y (southern hemisphere). */
  mirrored: boolean;
  levels: 1 | 2;
  ceilingHeight: number;
  rooms: Room[];
  walls: WallSeg[];
  interior: InteriorWall[];
  openings: Opening[];
  wall: WallBuild;
  partition: WallBuild;
  glazing: GlazingBuild;
  roof: RoofBuild;
  floor: FloorBuild;
  /** 0-1: how freely air can cross the plan (1 = every room has opposite openings). */
  crossVent: number;
  nightVents: boolean;
  fans: number;
  ventControl: VentControl;
  infiltrationAch: number;
  westShade: { trees: boolean; screen: boolean };
  style: Style;
  /** Sides with a perforated sun screen in front of the facade (modern style). */
  screens: Side[];
  /** A glazed clerestory band under the high edge of the roof. */
  clerestory: boolean;
  /** Shallow reflecting pool in the courtyard (landscape only, not modelled). */
  pool: { x: number; y: number; w: number; d: number } | null;
  tank: { litres: number; x: number; y: number } | null;
  /** Bounding box of everything under the roof (rooms, verandas, breezeway). */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  equatorSide: Side;
  notes: string[];
};

export const EPS = 1e-6;

export function sideAzimuth(side: Side, rotation: 0 | 90) {
  return (BASE_AZ[side] + rotation) % 360;
}

export function compass(az: number) {
  const names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  return names[Math.round((((az % 360) + 360) % 360) / 45) % 8];
}

export const area = (r: Room) => r.w * r.d;
export const isOutdoor = (r: Room) => OUTDOOR.has(r.kind);

/** Floor area of enclosed rooms, m2. */
export function floorArea(rooms: Room[]) {
  return rooms.filter((r) => !isOutdoor(r)).reduce((s, r) => s + area(r), 0);
}

export function roomEdge(r: Room, s: Side) {
  switch (s) {
    case "N":
      return { c: r.y, a0: r.x, a1: r.x + r.w };
    case "S":
      return { c: r.y + r.d, a0: r.x, a1: r.x + r.w };
    case "W":
      return { c: r.x, a0: r.y, a1: r.y + r.d };
    case "E":
      return { c: r.x + r.w, a0: r.y, a1: r.y + r.d };
  }
}

/** Plan end points [x0, y0, x1, y1] of a piece of a room edge. */
export function segPoints(side: Side, c: number, a0: number, a1: number): [number, number, number, number] {
  return side === "N" || side === "S" ? [a0, c, a1, c] : [c, a0, c, a1];
}

type Interval = [number, number];
function subtract(base: Interval, cuts: Interval[]): Interval[] {
  let pieces: Interval[] = [base];
  for (const [c0, c1] of cuts) {
    const next: Interval[] = [];
    for (const [p0, p1] of pieces) {
      if (c1 <= p0 + EPS || c0 >= p1 - EPS) next.push([p0, p1]);
      else {
        if (c0 > p0 + EPS) next.push([p0, c0]);
        if (c1 < p1 - EPS) next.push([c1, p1]);
      }
    }
    pieces = next;
  }
  return pieces.filter(([a, b]) => b - a > 0.05);
}

/** Work out exterior wall segments and interior walls from the room rectangles. */
export function deriveWalls(rooms: Room[]) {
  const walls: WallSeg[] = [];
  const interior: InteriorWall[] = [];
  const enclosed = rooms.filter((r) => !isOutdoor(r));
  for (const r of enclosed) {
    for (const s of SIDES) {
      const e = roomEdge(r, s);
      const o = OPP[s];
      const cuts: Interval[] = [];
      for (const q of enclosed) {
        if (q === r || q.level !== r.level) continue;
        const f = roomEdge(q, o);
        if (Math.abs(f.c - e.c) > EPS) continue;
        const lo = Math.max(e.a0, f.a0), hi = Math.min(e.a1, f.a1);
        if (hi - lo > EPS) cuts.push([lo, hi]);
      }
      const pieces = subtract([e.a0, e.a1], cuts);
      for (const [p0, p1] of pieces) {
        // Split further where an outdoor room (veranda, court, breezeway) is alongside.
        const outs: { lo: number; hi: number; room: Room }[] = [];
        for (const q of rooms) {
          if (!isOutdoor(q) || q.level !== r.level) continue;
          const f = roomEdge(q, o);
          if (Math.abs(f.c - e.c) > EPS) continue;
          const lo = Math.max(p0, f.a0), hi = Math.min(p1, f.a1);
          if (hi - lo > EPS) outs.push({ lo, hi, room: q });
        }
        outs.sort((a, b) => a.lo - b.lo);
        let cur = p0;
        const push = (a0: number, a1: number, q: Room | null) => {
          if (a1 - a0 < 0.05) return;
          walls.push({ id: `w${walls.length}`, room: r.id, side: s, level: r.level, a0, a1, c: e.c, faces: q ? q.kind : null, facesRoom: q ? q.id : null });
        };
        for (const x of outs) {
          push(cur, x.lo, null);
          push(x.lo, x.hi, x.room);
          cur = x.hi;
        }
        push(cur, p1, null);
      }
    }
  }
  for (const a of enclosed) {
    for (const b of enclosed) {
      if (a === b || a.level !== b.level) continue;
      const ea = roomEdge(a, "E"), wb = roomEdge(b, "W");
      if (Math.abs(ea.c - wb.c) < EPS) {
        const lo = Math.max(ea.a0, wb.a0), hi = Math.min(ea.a1, wb.a1);
        if (hi - lo > EPS) interior.push({ id: `i${interior.length}`, level: a.level, axis: "y", c: ea.c, a0: lo, a1: hi, rooms: [a.id, b.id] });
      }
      const sa = roomEdge(a, "S"), nb = roomEdge(b, "N");
      if (Math.abs(sa.c - nb.c) < EPS) {
        const lo = Math.max(sa.a0, nb.a0), hi = Math.min(sa.a1, nb.a1);
        if (hi - lo > EPS) interior.push({ id: `i${interior.length}`, level: a.level, axis: "x", c: sa.c, a0: lo, a1: hi, rooms: [a.id, b.id] });
      }
    }
  }
  return { walls, interior };
}

/** Bounding box of all rooms except open courts. */
export function boundsOf(rooms: Room[]) {
  const rs = rooms.filter((r) => !UNROOFED.has(r.kind));
  return {
    x0: Math.min(...rs.map((r) => r.x)),
    y0: Math.min(...rs.map((r) => r.y)),
    x1: Math.max(...rs.map((r) => r.x + r.w)),
    y1: Math.max(...rs.map((r) => r.y + r.d)),
  };
}

/** Roof rise for pitched roofs, m (across y for mono and gable/hip). */
export function roofRise(h: HouseModel) {
  const b = h.bounds;
  const depth = b.y1 - b.y0 + h.roof.overhang.N + h.roof.overhang.S;
  const t = Math.tan((h.roof.pitch * Math.PI) / 180);
  if (h.roof.form === "mono" || h.roof.form === "wave") return depth * t;
  if (h.roof.form === "butterfly") return (depth / 2) * t;
  if (h.roof.form === "gable" || h.roof.form === "hip") return (depth / 2) * t;
  return 0;
}

/** Height of the eaves line above the wall top on a side (mono roofs rise towards the high side). */
export function eavesAbove(h: HouseModel, side: Side) {
  if (h.roof.form === "butterfly") return side === "N" || side === "S" ? roofRise(h) : roofRise(h) / 2;
  if (h.roof.form !== "mono" && h.roof.form !== "wave") return 0;
  const high = OPP[h.roof.lowSide];
  if (side === high) return roofRise(h);
  if (side === h.roof.lowSide) return 0;
  return roofRise(h) / 2;
}

export const wallHeight = (h: HouseModel) => h.ceilingHeight;
export const levelBase = (h: HouseModel, level: 0 | 1) => h.floor.height + level * (h.ceilingHeight + 0.25);

/** Plan outline of the roof edge, as a polygon in plan coordinates. Modern
 *  wave roofs flare out at the ends towards the high side. Used by the 3D
 *  roof, the plan drawing and the rain catchment. */
export function roofOutline(h: HouseModel): [number, number][] {
  const b = h.bounds, ov = h.roof.overhang;
  const X0 = b.x0 - ov.W, X1 = b.x1 + ov.E, Y0 = b.y0 - ov.N, Y1 = b.y1 + ov.S;
  const fluid = h.style === "modern" && (h.roof.form === "wave" || h.roof.form === "mono" || h.roof.form === "butterfly");
  if (!fluid) return [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]];
  // Rounded plan corners, and for wave roofs ends that flare out towards the high side.
  const r = Math.min(2.2, (Y1 - Y0) / 3);
  const inset = (y: number) => {
    const d = Math.min(y - Y0, Y1 - y);
    if (d >= r) return 0;
    return r - Math.sqrt(Math.max(0, r * r - (r - d) * (r - d)));
  };
  const flare = (y: number) => {
    if (h.roof.form !== "wave") return 0;
    const t = (y - Y0) / (Y1 - Y0);
    return 1.6 * Math.pow(h.roof.lowSide === "N" ? t : 1 - t, 2);
  };
  const n = 32;
  const right: [number, number][] = [], left: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const y = Y0 + ((Y1 - Y0) * i) / n;
    right.push([X1 + flare(y) - inset(y), y]);
    left.push([X0 - flare(y) + inset(y), y]);
  }
  return [...right, ...left.reverse()];
}

export function polygonArea(p: [number, number][]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    a += x0 * y1 - x1 * y0;
  }
  return Math.abs(a) / 2;
}
