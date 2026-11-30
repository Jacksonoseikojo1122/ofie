// Plan forms and the candidate set for the layout search.
//
// A plan form is a spine plus bands of rooms (geom.ts). The search (design.ts)
// builds every candidate the climate and the moves allow, simulates each one,
// and keeps the best few. Forms by style:
//
//   futuristic:   arc, S-curve, crescent around a courtyard, oval ring
//                 (single storey) and pebble (two storeys)
//   contemporary: straight bar, L, U around a courtyard, double-loaded bar,
//   and simple    two-storey box
//
// Every form is first drawn with its long axis east-west and its equator
// side to the south (or north, mirrored, in the southern hemisphere), then
// turned by the candidate's angle.

import { type Pt, type Spine, makeSpine, arcPts, ellipsePts, bandPoly, ringCurve, vertexS, offsetAt, rotate, orient, dedupe, centroid, boundsOfPts, dirOf, angDiff, azimuthOf, sub } from "./geom.ts";
import { type Room, type RoomKind, type Style, type PlanForm, makeRoom } from "./house.ts";
import type { ClimateClass } from "./strategies.ts";

export type PlanInput = {
  style: Style;
  cls: ClimateClass;
  beds: 1 | 2 | 3;
  /** Azimuth of the equator side. */
  eqAz: number;
  /** Direction the hot-season wind blows from. */
  windAz: number;
  westShade: boolean;
  crossVent: boolean;
  courtyard: boolean;
  compactWarm: boolean;
  axisEW: boolean;
  /** Heavy monsoon rain: a valley roof needs a gutter line through the plan. */
  heavyRain: boolean;
};

export type Candidate = { form: PlanForm; rooms: Room[]; levels: 1 | 2; variant: string };

type Cell = { kind: RoomKind; name: string; w: number };
type Band = { t0: number; t1: number; level: 0 | 1; cells: Cell[]; start?: number };

function program(beds: 1 | 2 | 3) {
  const bedA = [12.6, 10.8, 10.8];
  return {
    living: 14 + 3 * beds + (beds === 3 ? 1 : 0),
    kitchen: beds === 1 ? 7.5 : 9.5,
    bath: beds === 1 ? 4.5 : 6,
    store: beds === 3 ? 3.6 : 0,
    beds: bedA.slice(0, beds),
  };
}

const snap = (x: number, g = 0.3) => Math.max(g, Math.round(x / g) * g);

/** Build rooms from bands along a spine, with shared sample points. */
function build(sp: Spine, bands: Band[], extras: (samples: number[]) => Room[] = () => []) {
  // Lay out cells along each band.
  const laid = bands.map((b) => {
    let s = b.start ?? 0;
    return {
      ...b,
      spans: b.cells.map((c) => {
        const span = { ...c, s0: s, s1: s + c.w };
        s += c.w;
        return span;
      }),
    };
  });
  const samples = new Set<number>(vertexS(sp).map((x) => Math.round(x * 1000) / 1000));
  for (const b of laid) for (const c of b.spans) {
    samples.add(Math.round(c.s0 * 1000) / 1000);
    samples.add(Math.round(c.s1 * 1000) / 1000);
  }
  const S = [...samples].sort((a, b) => a - b);
  const rooms: Room[] = [];
  const counter: Record<string, number> = {};
  const id = (k: string) => {
    counter[k] = (counter[k] ?? 0) + 1;
    return `${k}${counter[k]}`;
  };
  for (const b of laid)
    for (const c of b.spans) {
      if (c.kind === ("gap" as RoomKind)) continue;
      rooms.push(makeRoom(id(c.kind), c.kind, c.name, bandPoly(sp, c.s0, c.s1, b.t0, b.t1, S), b.level));
    }
  for (const r of extras(S)) rooms.push({ ...r, id: id(r.kind) });
  return rooms;
}

/** Order rooms along the spine so stores and wet rooms sit at the hot (west) end. */
function linearCells(p: ReturnType<typeof program>, depth: number, breezeway: number): Cell[] {
  const w = (a: number) => snap(a / depth);
  const cells: Cell[] = [];
  if (p.store) cells.push({ kind: "store", name: "Store", w: Math.max(1.2, w(p.store)) });
  cells.push({ kind: "kitchen", name: "Kitchen", w: Math.max(2.4, w(p.kitchen)) });
  cells.push({ kind: "living", name: "Living and dining", w: w(p.living) });
  if (breezeway > 0) cells.push({ kind: "breezeway", name: "Breezeway", w: breezeway });
  cells.push({ kind: "bath", name: "Bathroom", w: Math.max(1.8, w(p.bath)) });
  [...p.beds].reverse().forEach((a, i, arr) => cells.push({ kind: "bed", name: `Bedroom ${arr.length - i}`, w: w(a) }));
  return cells;
}

const total = (cs: Cell[]) => cs.reduce((s, c) => s + c.w, 0);

/** Place everything so the plan's centre is at the origin, then turn it. */
function finish(rooms: Room[], form: Omit<PlanForm, "spine"> & { spine: Pt[] }, turn: number, mirrorY: boolean, mirrorX: boolean): { rooms: Room[]; form: PlanForm } {
  const all = rooms.flatMap((r) => r.poly);
  const b = boundsOfPts(all);
  const c: Pt = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  const tf = (p: Pt): Pt => {
    let q: Pt = sub(p, c);
    if (mirrorY) q = [q[0], -q[1]];
    if (mirrorX) q = [-q[0], q[1]];
    return rotate(q, turn);
  };
  const flip = mirrorX !== mirrorY;
  const out = rooms.map((r) => {
    const poly = r.poly.map(tf);
    return makeRoom(r.id, r.kind, r.name, orient(flip ? [...poly].reverse() : poly), r.level);
  });
  // A single mirror swaps the spine's left and right, so offsets change sign.
  const f2 = flip ? { ...form, t0: -form.t1, t1: -form.t0, r0: -form.r1, r1: -form.r0 } : form;
  return { rooms: out, form: { ...f2, spine: form.spine.map(tf), turn } };
}

/* ---------------- families ---------------- */

function bar(p: ReturnType<typeof program>, crossVent: boolean) {
  const d = 3.9, v = 2.4;
  const cells = linearCells(p, d, crossVent ? 2.4 : 0);
  const L = total(cells);
  const sp = makeSpine([[0, 0], [L, 0]]);
  const rooms = build(sp, [
    { t0: -d, t1: 0, level: 0, cells },
    { t0: 0, t1: v, level: 0, cells: [{ kind: "veranda", name: "Veranda", w: L }] },
  ]);
  return { sp, rooms, t0: -d, t1: v, r0: -d, r1: 0, label: "Straight bar, one room deep, with a veranda", radius: undefined as number | undefined };
}

function lShape(p: ReturnType<typeof program>) {
  const d = 3.9, v = 2.1;
  const cells = linearCells(p, d, 2.4);
  const iB = cells.findIndex((c) => c.kind === "breezeway");
  const L1 = total(cells.slice(0, iB)) + 1.2;
  const L2 = total(cells.slice(iB + 1)) + 1.2;
  // Bend at the breezeway: the bedroom wing turns towards the pole side.
  const sp = makeSpine([[0, 0], [L1, 0], [L1, -L2]]);
  const rooms = build(sp, [
    { t0: -d, t1: 0, level: 0, cells },
    { t0: 0, t1: v, level: 0, cells: [{ kind: "veranda", name: "Veranda", w: total(cells) }] },
  ]);
  return { sp, rooms, t0: -d, t1: v, r0: -d, r1: 0, label: "L-shaped, one room deep, wrapping a shaded garden", radius: undefined };
}

function uShape(p: ReturnType<typeof program>) {
  const d = 3.6, g = 1.5;
  const cells: Cell[] = [
    { kind: "living", name: "Living and dining", w: snap(p.living / d) },
    { kind: "kitchen", name: "Kitchen", w: Math.max(2.4, snap(p.kitchen / d)) },
    ...(p.store ? [{ kind: "store" as RoomKind, name: "Store", w: 1.8 }] : []),
    { kind: "bath", name: "Bathroom", w: Math.max(1.8, snap(p.bath / d)) },
    ...[...p.beds].map((a, i) => ({ kind: "bed" as RoomKind, name: `Bedroom ${i + 1}`, w: snap(a / d) })),
  ];
  const L = total(cells);
  const side = snap(L / 3.3);
  const D = snap((L - side) / 2);
  // U open to the south in the base drawing: rooms outside, gallery inside.
  const sp = makeSpine([[0, D], [0, 0], [side, 0], [side, D]]);
  const len = sp.length;
  const scale = len / L;
  const cs = cells.map((c) => ({ ...c, w: c.w * scale }));
  const rooms = build(
    sp,
    [
      { t0: -d, t1: 0, level: 0, cells: cs },
      { t0: 0, t1: g, level: 0, cells: [{ kind: "veranda", name: "Gallery", w: len }] },
    ],
    (S) => {
      const inner = S.filter((s) => s >= 0 && s <= len).map((s) => offsetAt(sp, s, g));
      return [makeRoom("", "court", "Courtyard", orient(dedupe(inner)))];
    },
  );
  return { sp, rooms, t0: -d, t1: g, r0: -d, r1: 0, label: "U-shaped around a shaded courtyard", radius: undefined };
}

function doubleBar(p: ReturnType<typeof program>, terrace: boolean) {
  const dN = 3.6, dH = 1.2, dS = 3.6;
  const beds = [...p.beds].reverse().map((a, i, arr) => ({ kind: "bed" as RoomKind, name: `Bedroom ${arr.length - i}`, w: snap(a / dN) }));
  const north: Cell[] = [{ kind: "bath", name: "Bathroom", w: Math.max(1.8, snap(p.bath / dN)) }, ...beds];
  const L = total(north);
  const south: Cell[] = [
    ...(p.store ? [{ kind: "store" as RoomKind, name: "Store", w: 1.2 }] : []),
    { kind: "kitchen", name: "Kitchen", w: 3.0 },
  ];
  south.push({ kind: "living", name: "Living and dining", w: Math.max(3, L - total(south)) });
  const sp = makeSpine([[0, 0], [Math.max(L, total(south)), 0]]);
  const len = sp.length;
  const bands: Band[] = [
    { t0: -dN, t1: 0, level: 0, cells: north },
    { t0: 0, t1: dH, level: 0, cells: [{ kind: "hall", name: "Hall", w: len }] },
    { t0: dH, t1: dH + dS, level: 0, cells: south },
  ];
  if (terrace) bands.push({ t0: dH + dS, t1: dH + dS + 2.4, level: 0, cells: [{ kind: "gap" as RoomKind, name: "", w: south[0].w }, { kind: "terrace", name: "Terrace", w: len - south[0].w }] });
  return { sp, rooms: build(sp, bands), t0: -dN, t1: dH + dS, r0: -dN, r1: dH + dS, label: "Compact, two rows of rooms off a short hall", radius: undefined };
}

function box2() {
  const dN = 3.0, dS = 3.6, L = 7.8;
  const sp = makeSpine([[0, 0], [L, 0]]);
  const rooms = build(sp, [
    { t0: -dN, t1: 0, level: 0, cells: [{ kind: "kitchen", name: "Kitchen", w: 3.0 }, { kind: "stair", name: "Stair", w: 2.4 }, { kind: "wc", name: "WC", w: 1.2 }, { kind: "store", name: "Store", w: 1.2 }] },
    { t0: 0, t1: dS, level: 0, cells: [{ kind: "living", name: "Living and dining", w: L }] },
    { t0: -dN, t1: 0, level: 1, cells: [{ kind: "bed", name: "Bedroom 2", w: 3.0 }, { kind: "stair", name: "Stair", w: 2.4 }, { kind: "bath", name: "Bathroom", w: 2.4 }] },
    { t0: 0, t1: dS, level: 1, cells: [{ kind: "bed", name: "Bedroom 3", w: 3.0 }, { kind: "hall", name: "Landing", w: 2.4 }, { kind: "bed", name: "Bedroom 1", w: 2.4 }] },
  ]);
  return { sp, rooms, t0: -dN, t1: dS, r0: -dN, r1: dS, label: "Compact two-storey box", radius: undefined };
}

/** Circular arc, convex towards the south in the base drawing. */
function arc(p: ReturnType<typeof program>, bend: number, verandaConvex: boolean, crossVent: boolean) {
  const d = 3.9, v = 2.4;
  const cells = linearCells(p, d, crossVent ? 2.4 : 0);
  const L = total(cells) + 1.2;
  const R = L / bend;
  const c: Pt = [0, -R];
  const pts = arcPts(c, R, Math.PI / 2 + bend / 2, Math.PI / 2 - bend / 2);
  const sp = makeSpine(pts);
  const start = (sp.length - total(cells)) / 2;
  // t > 0 is the convex (outer, south) side.
  const roomBand: Band = verandaConvex ? { t0: -d, t1: 0, level: 0, cells, start } : { t0: 0, t1: d, level: 0, cells, start };
  const verBand: Band = verandaConvex ? { t0: 0, t1: v, level: 0, cells: [{ kind: "veranda", name: "Veranda", w: sp.length }] } : { t0: -v, t1: 0, level: 0, cells: [{ kind: "veranda", name: "Veranda", w: sp.length }] };
  const rooms = build(sp, [roomBand, verBand]);
  return { sp, rooms, t0: Math.min(roomBand.t0, verBand.t0), t1: Math.max(roomBand.t1, verBand.t1), r0: roomBand.t0, r1: roomBand.t1, label: `Curved arc (radius ${R.toFixed(1)} m), one room deep, veranda on the ${verandaConvex ? "outer" : "inner"} curve`, radius: R };
}

/** Two curved wings either side of a covered central breezeway, under one
 *  roof that drains to the middle: living wing on one side, sleeping wing on
 *  the other, every room still one deep with openings on two sides. */
function twin(p: ReturnType<typeof program>, bend: number) {
  const d = 3.9, g = 2.7;
  const all = linearCells(p, d, 0);
  const iB = all.findIndex((c) => c.kind === "bath");
  const A = all.slice(0, iB), B = all.slice(iB);
  const L = Math.max(total(A), total(B)) + 1.2;
  const R = L / bend + g;
  const sp = makeSpine(arcPts([0, -R], R, Math.PI / 2 + bend / 2, Math.PI / 2 - bend / 2));
  const s0 = (sp.length - total(A)) / 2, s1 = (sp.length - total(B)) / 2;
  const rooms = build(sp, [
    { t0: -g / 2 - d, t1: -g / 2, level: 0, cells: A, start: s0 },
    { t0: -g / 2, t1: g / 2, level: 0, cells: [{ kind: "breezeway", name: "Central breezeway", w: sp.length }] },
    { t0: g / 2, t1: g / 2 + d, level: 0, cells: B, start: s1 },
  ]);
  return { sp, rooms, t0: -g / 2 - d, t1: g / 2 + d, r0: -g / 2 - d, r1: g / 2 + d, label: `Twin curved wings (radius ${R.toFixed(1)} m) either side of a covered central breezeway`, radius: R };
}

/** Two arcs bending opposite ways: living group on one, sleeping group on the other. */
function sCurve(p: ReturnType<typeof program>, bend: number) {
  const d = 3.9, v = 2.4;
  const cells = linearCells(p, d, 2.4);
  const iB = cells.findIndex((c) => c.kind === "breezeway");
  const L1 = total(cells.slice(0, iB)) + cells[iB].w / 2 + 0.6;
  const L2 = total(cells.slice(iB + 1)) + cells[iB].w / 2 + 0.6;
  const R = Math.max(L1, L2) / bend;
  const a1 = arcPts([0, -R], R, Math.PI / 2 + L1 / R, Math.PI / 2);
  const a2 = arcPts([0, R], R, -Math.PI / 2, -Math.PI / 2 + L2 / R);
  const sp = makeSpine([...a1, ...a2.slice(1)]);
  const start = 0.6;
  const rooms = build(sp, [
    { t0: -d, t1: 0, level: 0, cells, start },
    { t0: 0, t1: v, level: 0, cells: [{ kind: "veranda", name: "Veranda", w: sp.length }] },
  ]);
  return { sp, rooms, t0: -d, t1: v, r0: -d, r1: 0, label: `S-curve (radius ${R.toFixed(1)} m): living wing and sleeping wing bending opposite ways`, radius: R };
}

/** Crescent wrapping a courtyard. The court opens to the north in the base drawing. */
function crescent(p: ReturnType<typeof program>) {
  const d = 3.6, g = 1.5;
  const cells: Cell[] = [
    { kind: "kitchen", name: "Kitchen", w: Math.max(2.4, snap(p.kitchen / d)) },
    { kind: "living", name: "Living and dining", w: snap(p.living / d) },
    ...(p.store ? [{ kind: "store" as RoomKind, name: "Store", w: 1.5 }] : []),
    { kind: "bath", name: "Bathroom", w: Math.max(1.8, snap(p.bath / d)) },
    ...p.beds.map((a, i) => ({ kind: "bed" as RoomKind, name: `Bedroom ${i + 1}`, w: snap(a / d) })),
  ];
  const span = (220 * Math.PI) / 180;
  // Rooms sit outside the spine, so they are wider than their length on it: shrink to keep the areas.
  const R0 = total(cells) / span;
  const k = 1 / (1 + d / (2 * R0));
  for (const c of cells) c.w *= k;
  const L = total(cells);
  const R = L / span;
  const sp = makeSpine(arcPts([0, 0], R, Math.PI / 2 + span / 2, Math.PI / 2 - span / 2, 0.35));
  const start = (sp.length - L) / 2;
  // Concave (court) side is t < 0. Rooms outside, gallery inside.
  const rooms = build(
    sp,
    [
      { t0: 0, t1: d, level: 0, cells, start },
      { t0: -g, t1: 0, level: 0, cells: [{ kind: "veranda", name: "Gallery", w: sp.length }] },
    ],
    (S) => {
      const inner = S.filter((s) => s >= 0 && s <= sp.length).map((s) => offsetAt(sp, s, -g));
      return [makeRoom("", "court", "Courtyard", orient(dedupe(inner)))];
    },
  );
  return { sp, rooms, t0: -g, t1: d, r0: 0, r1: d, label: `Crescent (radius ${R.toFixed(1)} m) wrapped around a shaded courtyard`, radius: R };
}

/** Oval ring around a central hall (single storey) or pebble (two storeys). */
function ring(p: ReturnType<typeof program>, storeys: 1 | 2, eqSouth: boolean) {
  const d = storeys === 2 ? 2.4 : 3.0;
  const A = storeys === 2 ? 4.8 : 6.0, B = storeys === 2 ? 3.8 : 4.8;
  // Start the ring at the equator side so the living room is centred on the sun.
  const start = eqSouth ? Math.PI / 2 : -Math.PI / 2;
  const base = ellipsePts([0, 0], A, B, 80);
  const k = Math.round(((start + 2 * Math.PI) % (2 * Math.PI)) / ((2 * Math.PI) / 80));
  const pts = [...base.slice(k), ...base.slice(0, k)];
  const sp = makeSpine(pts, true);
  const L = sp.length;
  // On a clockwise (on-screen) ellipse the inside is t > 0.
  const bands: Band[] = [];
  if (storeys === 2) {
    const lv = 0.36 * L;
    bands.push({ t0: 0, t1: d, level: 0, start: -lv / 2 + L, cells: [{ kind: "living", name: "Living and dining", w: lv }, { kind: "kitchen", name: "Kitchen", w: 0.22 * L }, { kind: "store", name: "Store", w: 0.1 * L }, { kind: "wc", name: "WC", w: 0.1 * L }, { kind: "hall", name: "Entrance", w: L - lv - 0.42 * L }] });
    const b1 = 0.27 * L;
    bands.push({ t0: 0, t1: d, level: 1, start: -b1 / 2 + L, cells: [{ kind: "bed", name: "Bedroom 1", w: b1 }, { kind: "bed", name: "Bedroom 2", w: 0.25 * L }, { kind: "bath", name: "Bathroom", w: 0.2 * L }, { kind: "bed", name: "Bedroom 3", w: L - b1 - 0.45 * L }] });
  } else {
    const n = p.beds.length;
    const lv = 0.3 * L;
    const cells: Cell[] = [{ kind: "living", name: "Living and dining", w: lv }, { kind: "kitchen", name: "Kitchen", w: 0.12 * L }];
    if (p.store) cells.push({ kind: "store", name: "Store", w: 0.05 * L });
    cells.push({ kind: "bath", name: "Bathroom", w: 0.08 * L });
    const rest = L - total(cells);
    p.beds.forEach((_, i) => cells.push({ kind: "bed", name: `Bedroom ${i + 1}`, w: rest / n }));
    bands.push({ t0: 0, t1: d, level: 0, start: -lv / 2 + L, cells });
  }
  // Cells that wrap past the end of the ring are split by build(); keep starts within [0, L).
  const wrapped = bands.map((b) => splitWrap(b, L));
  const rooms = build(sp, wrapped.flat(), (S) => {
    const core = ringCurve(sp, d, S);
    const out = [makeRoom("", storeys === 2 ? "stair" : "hall", storeys === 2 ? "Stair and hall" : "Hall", core, 0)];
    if (storeys === 2) out.push(makeRoom("", "stair", "Stair and landing", core, 1));
    return out;
  });
  return { sp, rooms: mergeSplit(rooms), t0: 0, t1: d, r0: 0, r1: d, closed: true, label: storeys === 2 ? "Pebble: a smooth two-storey oval around a central stair" : "Oval ring of rooms around a central hall", radius: undefined };
}

/** Split a band whose cells run past the end of a closed spine into two parts. */
function splitWrap(b: Band, L: number): Band[] {
  let s = ((b.start ?? 0) % L + L) % L;
  const a: Band = { ...b, start: s, cells: [] };
  const c: Band = { ...b, start: 0, cells: [] };
  for (const cell of b.cells) {
    if (s >= L - 1e-6) {
      c.cells.push(cell);
      s += cell.w;
      continue;
    }
    if (s + cell.w <= L + 1e-6) a.cells.push(cell);
    else {
      a.cells.push({ ...cell, w: L - s });
      c.cells.push({ ...cell, name: `${cell.name}\u0000`, w: cell.w - (L - s) });
    }
    s += cell.w;
  }
  return [a, c].filter((x) => x.cells.length);
}

/** Merge the two halves of a room that was split at the end of a ring. */
function mergeSplit(rooms: Room[]): Room[] {
  const out: Room[] = [];
  for (const r of rooms) {
    if (!r.name.endsWith("\u0000")) {
      out.push(r);
      continue;
    }
    const name = r.name.slice(0, -1);
    const twin = rooms.find((q) => q !== r && q.name === name && q.level === r.level && q.kind === r.kind);
    if (!twin) {
      out.push({ ...r, name });
      continue;
    }
    // Join: the two polygons share one edge; walk twin then r skipping the shared edge.
    const merged = joinPolys(twin.poly, r.poly);
    const i = out.indexOf(twin);
    const m = makeRoom(twin.id, twin.kind, name, merged, twin.level);
    if (i >= 0) out[i] = m;
    else {
      const j = rooms.indexOf(twin);
      rooms[j] = m;
    }
  }
  return out.filter((r) => !r.name.endsWith("\u0000"));
}

function joinPolys(a: Pt[], b: Pt[]): Pt[] {
  const k = (p: Pt) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i], a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j], b1 = b[(j + 1) % b.length];
      if (k(a0) === k(b1) && k(a1) === k(b0)) {
        const out: Pt[] = [];
        for (let m = 0; m <= i; m++) out.push(a[m]);
        for (let m = 1; m < b.length - 1; m++) out.push(b[(j + 1 + m) % b.length]);
        for (let m = i + 1; m < a.length; m++) out.push(a[m]);
        return orient(dedupe(out));
      }
    }
  }
  return a;
}

/* ---------------- candidate set ---------------- */

export function candidates(inp: PlanInput): Candidate[] {
  const p = program(inp.beds);
  const eqSouth = inp.eqAz === 180;
  const out: Candidate[] = [];
  // Turns allowed by the orientation move: near east-west, or a quarter turn.
  const turns = inp.axisEW ? [-20, 0, 20] : [90];
  // Stores and wet rooms at the west end when the west is shaded; mirror x otherwise.
  const push = (f: { sp: Spine; rooms: Room[]; t0: number; t1: number; r0: number; r1: number; label: string; radius?: number; closed?: boolean }, family: string, variant: string, turn: number, why: string, levels: 1 | 2 = 1, mirrorX = false) => {
    const mx = mirrorX || (!inp.westShade && family !== "ring" && family !== "pebble" && family !== "box2");
    const { rooms, form } = finish(f.rooms, { family, label: f.label, why, spine: f.sp.pts, closed: !!f.closed, t0: f.t0, t1: f.t1, r0: f.r0, r1: f.r1, radius: f.radius, turn }, turn, !eqSouth, mx);
    out.push({ form, rooms, levels, variant: `${family}:${variant}:${turn}` });
  };
  const fut = inp.style === "futuristic";
  const windRel = ((inp.windAz - inp.eqAz + 540) % 360) - 180; // wind relative to the equator side
  const windTurn = Math.max(-35, Math.min(35, windRel / 3));

  if (inp.compactWarm) {
    if (fut && inp.beds === 3) for (const t of inp.axisEW ? [0, 15] : [90]) push(ring(p, 2, eqSouth), "pebble", "2", t, "Cold climate: the smoothest, most compact shape loses the least heat for its floor area, and the living room faces the sun.", 2);
    else if (inp.beds === 3) for (const t of turns.slice(1, 2)) push(box2(), "box2", "", t, "Cold climate: a compact two-storey box has little outside wall per room.", 2);
    else for (const t of turns.slice(1, 2)) push(doubleBar(p, false), "double", "", t, "Cold climate: a compact double-loaded plan keeps outside walls short.");
    return out;
  }
  if (inp.courtyard) {
    if (fut)
      for (const t of [0, -25, 25]) {
        // Base crescent opens north; turn it so the closed back faces the hot wind.
        const back = inp.windAz;
        const tt = inp.axisEW ? t : 90;
        push(crescent(p), "crescent", String(t), tt, `Hot, dry climate: the crescent's closed back faces the hot ${compassShort(back)} wind and the west sun; rooms open onto a shaded courtyard that holds cool night air.`);
      }
    else for (const t of turns) push(uShape(p), "U", "", t, "Hot, dry climate: rooms around a courtyard shade each other and keep hot wind out.");
    return out;
  }
  if (inp.crossVent) {
    if (fut) {
      if (inp.heavyRain)
        for (const bend of [1.1, 1.6]) {
          const t = inp.axisEW ? Math.round(windTurn / 5) * 5 : 90;
          push(twin(p, bend), "twin", String(bend), t, `Humid heat with heavy monsoon rain: two curved wings, one room deep, either side of a covered breezeway that funnels the ${compassShort(inp.windAz)} breeze; the roof dips to a gutter over the breezeway and drains to one tank.`);
        }
      else
      for (const bend of [1.2, 1.9])
        for (const vc of [true, false]) {
          const t = inp.axisEW ? Math.round(windTurn / 5) * 5 : 90;
          push(arc(p, bend, vc, true), "arc", `${bend}${vc ? "o" : "i"}`, t, `Humid heat: one room deep so every room has openings on both curved walls; the arc is turned ${Math.abs(t)}° towards the hot-season ${compassShort(inp.windAz)} breeze.`);
        }
      for (const bend of [0.8, 1.2]) for (const t of inp.axisEW ? [0, Math.round(windTurn / 5) * 5] : [90]) push(sCurve(p, bend), "scurve", String(bend), t, `Humid heat: an S-curve keeps every room one deep, opens the living wing and the sleeping wing to the breeze from different angles, and the breezeway between them channels air.`);
    } else {
      for (const t of turns) push(bar(p, true), "bar", "", t, "Humid heat: one room deep with a veranda, so the breeze crosses every room.");
      for (const t of turns.slice(1, 2)) push(lShape(p), "L", "", t, "Humid heat: one room deep, bent around a shaded garden.");
    }
    return out;
  }
  // Mild and other climates.
  if (fut) {
    push(ring(p, 1, eqSouth), "ring", "1", inp.axisEW ? 0 : 90, "Mild climate with cool nights: a compact oval keeps the day's warmth; the living room is centred on the sun side.");
    for (const bend of [1.2, 1.8]) push(arc(p, bend, true, false), "arc", `${bend}`, inp.axisEW ? 0 : 90, "Mild climate: a gentle arc opens its veranda and terrace to the winter sun.");
  } else {
    for (const t of turns.slice(1, 2)) push(doubleBar(p, inp.style !== "simple"), "double", "", t, "Mild climate: a compact double-loaded plan with a sunny terrace.");
    for (const t of turns.slice(1, 2)) push(lShape(p), "L", "", t, "Mild climate: an L around a sunny garden.");
  }
  void azimuthOf;
  void angDiff;
  void dirOf;
  void centroid;
  return out;
}

const compassShort = (az: number) => ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round((((az % 360) + 360) % 360) / 45) % 8];

export const FAMILY_NAMES: Record<string, string> = {
  arc: "Curved arc",
  scurve: "S-curve",
  twin: "Twin curved wings",
  crescent: "Crescent around a courtyard",
  ring: "Oval ring",
  pebble: "Pebble (two storeys)",
  bar: "Straight bar",
  L: "L-shape",
  U: "U around a courtyard",
  double: "Compact double-loaded",
  box2: "Compact two-storey box",
};
