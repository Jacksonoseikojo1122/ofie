// HouseModel -> three.js meshes. Plan x maps to scene x, plan y (south when
// not rotated) maps to scene z, and the whole house is turned by the
// model's rotation so north stays at scene -z.
//
// Two architectural languages share the same geometry from the model:
//   modern: floating plinth or pilotis, thin white roof shells (wave,
//           butterfly, plate) with timber soffits, slim columns, tall tinted
//           glazing, perforated sun screens, terrazzo, designed landscape;
//   simple: plain block house with a sheet roof and timber posts.
// Everything that matters to the climate (orientation, overhang depths,
// window sizes and positions, screens, floor height, roof form) comes from
// the HouseModel, so the 3D, the plan and the comfort estimate agree.
import type * as T from "three";
import type { HouseModel, Room, Side, WallSeg } from "../core/house";
import { isOutdoor, levelBase, roofRise, roofOutline, OPP, UNROOFED } from "../core/house";
import { Builder, wall, type Lib, type MatKey, type WallOpening } from "./kit";
import type { Three } from "./stage";
import { treeParts, shrubParts, frangiParts, blobTreeParts, tuftParts, scatter, type Place } from "./plants";
import { rng } from "./textures";

export type BuildCtx = { THREE: Three; lib: Lib; cls: "hot-humid" | "hot-dry" | "mild" | "cold" };

const KIND_MAT: Record<string, MatKey> = {
  living: "roomLiving",
  kitchen: "roomService",
  bed: "roomBed",
  bath: "roomWet",
  wc: "roomWet",
  store: "roomService",
  hall: "roomService",
  stair: "roomService",
};

function wallMats(h: HouseModel): { outer: MatKey; inner: MatKey } {
  const modern = h.style === "modern";
  switch (h.wall.id) {
    case "brick230":
      return { outer: modern ? "renderSand" : "brick", inner: "plaster" };
    case "block200":
      return { outer: modern ? "gfrc" : "plasterWarm", inner: "plaster" };
    case "timber200":
    case "timber100":
      return { outer: modern ? "claddingBlack" : h.wall.id === "timber200" ? "cladding" : "claddingDark", inner: "plaster" };
    default:
      return { outer: modern ? "gfrc" : h.wall.alpha < 0.4 ? "plaster" : "plasterOchre", inner: "plaster" };
  }
}

function roofMat(h: HouseModel): MatKey {
  const modern = h.style === "modern";
  if (h.roof.form === "flat") return modern ? "gfrc" : "roofSlab";
  if (h.roof.covering.includes("tile")) return "roofTiles";
  if (h.roof.covering.includes("standing-seam")) return "seamDark";
  if (modern) return h.roof.colour === "white" ? "gfrcRoof" : "greyRoof";
  if (h.roof.colour === "white") return "roofWhite";
  if (h.roof.colour === "light") return "roofGrey";
  return "roofMetal";
}

export function buildHouse(ctx: BuildCtx, h: HouseModel) {
  const { THREE, lib } = ctx;
  const modern = h.style === "modern";
  const group = new THREE.Group();
  const b = h.bounds;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const P = (x: number, y: number): [number, number] => [x - cx, y - cy];
  const B = new Builder(THREE, lib);
  const top = h.levels - 1;
  const H = h.ceilingHeight;
  const fh = h.floor.height;
  const t = h.wall.thickness;
  const tp = h.partition.thickness;
  const { outer, inner } = wallMats(h);
  const frame: MatKey = modern ? "alu" : h.wall.id.startsWith("timber") ? "frameWhite" : "frame";
  const glassMat: MatKey = modern ? "tinted" : "glass";

  // Roof geometry (plan coordinates).
  const ov = h.roof.overhang;
  const X0 = b.x0 - ov.W, X1 = b.x1 + ov.E, Y0 = b.y0 - ov.N, Y1 = b.y1 + ov.S;
  const H0 = levelBase(h, top as 0 | 1) + H; // wall top
  const tn = Math.tan((h.roof.pitch * Math.PI) / 180);
  const low = h.roof.lowSide;
  const rise = roofRise(h);
  const roofY = (x: number, y: number) => {
    const f = h.roof.form;
    if (f === "mono") return low === "N" ? H0 + (y - b.y0) * tn : H0 + (b.y1 - y) * tn;
    if (f === "wave") {
      // A smooth S-curve from the low edge up to the high edge with a soft
      // lift at the tip: about the same average slope as a single pitch.
      const u = low === "N" ? (y - Y0) / (Y1 - Y0) : (Y1 - y) / (Y1 - Y0);
      const u0 = low === "N" ? (b.y0 - Y0) / (Y1 - Y0) : (Y1 - b.y1) / (Y1 - Y0);
      // Rises like a single pitch, then the tip curls gently down.
      const curve = (s: number) => rise * ((1 - Math.cos(Math.PI * s)) / 2 + 0.7 * Math.pow(Math.sin(Math.PI * s), 2) + 0.25 * Math.sin(Math.PI * s));
      return H0 + curve(u) - curve(u0);
    }
    if (f === "butterfly") {
      const ym = (b.y0 + b.y1) / 2;
      return H0 + (Math.abs(y - ym) - (b.y1 - b.y0) / 2) * tn + rise;
    }
    if (f === "gable" || f === "hip") {
      const d = Math.min(y - b.y0, b.y1 - y);
      if (f === "hip") {
        const dx = Math.min(x - b.x0, b.x1 - x);
        return H0 + Math.max(0, Math.min(d, dx)) * tn;
      }
      return H0 + d * tn;
    }
    return H0;
  };

  /* ---------- base, floors, hard landscape ---------- */
  B.in("base", () => {
    const pad = modern ? 2.4 : 1.2;
    const [ax, az] = P(b.x0 - pad, b.y0 - pad), [bx, bz] = P(b.x1 + pad, b.y1 + pad);
    B.box(modern ? "gravel" : "paving", ax, 0, az, bx, 0.025, bz);
    for (const r of h.rooms) {
      if (r.level !== 0) continue;
      const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
      if (r.kind === "court") {
        B.box(modern ? "terrazzo" : "paving", x0, 0.03, z0, x1, 0.08, z1);
        continue;
      }
      if (r.kind === "terrace") {
        B.box("shadowBase", x0 + 0.3, 0, z0 + 0.1, x1 - 0.3, Math.max(0.05, fh - 0.12), z1 - 0.3);
        B.box("deck", x0, Math.max(0.03, fh - 0.12), z0, x1, Math.max(0.1, fh - 0.02), z1);
        continue;
      }
      const ft: MatKey = modern ? (isOutdoor(r) ? "stepping" : "terrazzo") : r.kind === "breezeway" ? "concrete" : "tilesFloor";
      if (h.floor.type === "piers") {
        B.box("gfrc", x0 - 0.1, fh - 0.28, z0 - 0.1, x1 + 0.1, fh - 0.02, z1 + 0.1);
      } else if (modern) {
        // Floating plinth: a recessed dark base under a thin projecting slab.
        B.box("shadowBase", x0 + 0.35, 0, z0 + 0.35, x1 - 0.35, fh - 0.14, z1 - 0.35);
        B.box("gfrc", x0 - 0.12, fh - 0.16, z0 - 0.12, x1 + 0.12, fh - 0.02, z1 + 0.12);
      } else {
        B.box("plinth", x0 - 0.05, 0, z0 - 0.05, x1 + 0.05, fh - 0.02, z1 + 0.05);
      }
      B.box(ft, x0, fh - 0.02, z0, x1, fh, z1);
    }
    // Pilotis: slim round columns on a 3 m grid under the raised slab.
    if (h.floor.type === "piers") {
      const nx = Math.ceil((b.x1 - b.x0) / 3), ny = Math.ceil((b.y1 - b.y0) / 3);
      for (let i = 0; i <= nx; i++)
        for (let j = 0; j <= ny; j++) {
          const px = b.x0 + 0.3 + ((b.x1 - b.x0 - 0.6) * i) / nx, py = b.y0 + 0.3 + ((b.y1 - b.y0 - 0.6) * j) / ny;
          const [sx, sz] = P(px, py);
          B.cyl("column", sx, 0, sz, 0.13, fh - 0.28, 14);
        }
    }
    // Steps to the main door when the floor is raised.
    if (fh > 0.35) {
      const liv = h.rooms.find((r) => r.kind === "living")!;
      const eqS = h.equatorSide === "S";
      const solid = h.rooms.filter((r) => r.level === 0 && !UNROOFED.has(r.kind));
      const eqY = eqS ? Math.max(...solid.map((r) => r.y + r.d)) : Math.min(...solid.map((r) => r.y));
      const n = Math.ceil(fh / 0.17);
      const sx = liv.x + liv.w / 2;
      for (let i = 0; i < n; i++) {
        const y1 = fh - (i * fh) / n;
        const off0 = i * 0.3, off1 = (i + 1) * 0.3;
        const [ax2, az2] = P(sx - 1.0, eqS ? eqY + off0 : eqY - off1);
        const [bx2, bz2] = P(sx + 1.0, eqS ? eqY + off1 : eqY - off0);
        B.box(modern ? "gfrc" : "plinth", ax2, y1 - fh / n, az2, bx2, y1, bz2);
      }
    }
    // Courtyard pool.
    if (h.pool) {
      const [x0, z0] = P(h.pool.x, h.pool.y), [x1, z1] = P(h.pool.x + h.pool.w, h.pool.y + h.pool.d);
      B.box("terrazzo", x0 - 0.15, 0.05, z0 - 0.15, x1 + 0.15, 0.14, z1 + 0.15);
      B.box("water", x0, 0.05, z0, x1, 0.15, z1);
    }
    // Stepping stones from the front edge out into the garden.
    if (modern) {
      const liv = h.rooms.find((r) => r.kind === "living")!;
      const eqS = h.equatorSide === "S";
      const terr = h.rooms.find((r) => r.kind === "terrace");
      const edge = eqS ? Math.max(Y1, terr ? terr.y + terr.d : Y1) : Math.min(Y0, terr ? terr.y : Y0);
      for (let i = 0; i < 6; i++) {
        const y = eqS ? edge + 0.6 + i * 0.9 : edge - 0.6 - i * 0.9;
        const [ax3, az3] = P(liv.x + liv.w / 2 - 0.5, y - 0.3), [bx3, bz3] = P(liv.x + liv.w / 2 + 0.5, y + 0.3);
        B.box("stepping", ax3, 0.0, az3, bx3, 0.045, bz3);
      }
    }
  });

  /* ---------- coloured room floors for the cut-away view ---------- */
  B.in("cut", () => {
    for (const r of h.rooms) {
      if (isOutdoor(r)) continue;
      const [x0, z0] = P(r.x + 0.08, r.y + 0.08), [x1, z1] = P(r.x + r.w - 0.08, r.y + r.d - 0.08);
      const y = levelBase(h, r.level) + 0.005;
      B.box(KIND_MAT[r.kind] ?? "roomService", x0, y, z0, x1, y + 0.01, z1);
    }
  });

  /* ---------- walls ---------- */
  const opsFor = (w: WallSeg, reversed: boolean): WallOpening[] =>
    h.openings
      .filter((o) => o.wall === w.id)
      .map((o) => ({
        at: reversed ? w.a1 - o.at : o.at - w.a0,
        w: o.width,
        sill: o.sill,
        head: o.head,
        kind:
          o.kind === "window" || o.kind === "sliding"
            ? "glass"
            : o.kind === "louvre"
              ? modern
                ? "glass"
                : "louvre"
              : o.kind === "glazedDoor"
                ? "glazedDoor"
                : o.kind === "vent"
                  ? modern && h.clerestory
                    ? "glass"
                    : "vent"
                  : o.exterior
                    ? "door"
                    : "open",
        hood: o.hood || undefined,
      }));
  const endpoints = (side: Side, c: number, a0: number, a1: number): { a: [number, number]; c: [number, number]; reversed: boolean } => {
    switch (side) {
      case "N":
        return { a: P(a1, c), c: P(a0, c), reversed: true };
      case "S":
        return { a: P(a0, c), c: P(a1, c), reversed: false };
      case "E":
        return { a: P(c, a1), c: P(c, a0), reversed: true };
      case "W":
        return { a: P(c, a0), c: P(c, a1), reversed: false };
    }
  };
  B.in("walls", () => {
    for (const w of h.walls) {
      const e = endpoints(w.side, w.c, w.a0, w.a1);
      const facing = w.faces === "court" || w.faces === "veranda" || w.faces === "breezeway";
      // Modern: warm timber cladding on the shaded walls inside verandas,
      // breezeways and courtyards; crisp render outside.
      const mat: MatKey = facing && modern && outer !== "claddingBlack" ? "soffit" : facing && outer === "brick" ? "plaster" : outer;
      wall(B, mat, e.a, e.c, levelBase(h, w.level), H, t, opsFor(w, e.reversed), inner, frame, glassMat, modern);
    }
    for (const iw of h.interior) {
      const ops: WallOpening[] = h.openings.filter((o) => o.wall === iw.id).map((o) => ({ at: o.at - iw.a0, w: o.width, sill: 0, head: o.head, kind: "open" }));
      const a = iw.axis === "x" ? P(iw.a0, iw.c) : P(iw.c, iw.a0);
      const c = iw.axis === "x" ? P(iw.a1, iw.c) : P(iw.c, iw.a1);
      wall(B, inner, a, c, levelBase(h, iw.level), H, tp, ops, inner, frame, glassMat, modern);
    }
  });

  /* ---------- sun screens ---------- */
  if (h.screens.length) {
    const scrMat: MatKey = ctx.cls === "hot-dry" ? "screenWarm" : "screen";
    B.in("walls", () => {
      for (const w of h.walls) {
        if (!h.screens.includes(w.side) || w.facesRoom) continue;
        const out = w.side === "N" || w.side === "W" ? -1 : 1;
        const off = t / 2 + 0.4;
        const y0 = levelBase(h, w.level) + 0.15;
        const y1 = levelBase(h, w.level) + H - 0.05;
        const along = (a: number): [number, number] => (w.side === "N" || w.side === "S" ? P(a, w.c + out * off) : P(w.c + out * off, a));
        const [ax, az] = along(w.a0 - 0.15), [bx, bz] = along(w.a1 + 0.15);
        const th = 0.025;
        const x0 = Math.min(ax, bx), x1 = Math.max(ax, bx), z0 = Math.min(az, bz), z1 = Math.max(az, bz);
        if (w.side === "N" || w.side === "S") {
          B.box(scrMat, x0, y0, z0 - th, x1, y1, z0 + th);
          B.box("alu", x0, y1, z0 - 0.04, x1, y1 + 0.05, z0 + 0.04);
          B.box("alu", x0, y0 - 0.05, z0 - 0.04, x1, y0, z0 + 0.04);
        } else {
          B.box(scrMat, x0 - th, y0, z0, x0 + th, y1, z1);
          B.box("alu", x0 - 0.04, y1, z0, x0 + 0.04, y1 + 0.05, z1);
          B.box("alu", x0 - 0.04, y0 - 0.05, z0, x0 + 0.04, y0, z1);
        }
      }
    });
  }

  /* ---------- upper floor slab, ceilings, stairs ---------- */
  B.in(h.levels === 2 ? "upper" : "roof", () => {
    if (h.levels === 2) {
      for (const r of h.rooms.filter((x) => x.level === 1 && x.kind !== "stair")) {
        const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
        const y = levelBase(h, 1);
        B.box(modern ? "alu" : "concreteLight", x0 - t / 2 - 0.02, y - 0.25, z0 - t / 2 - 0.02, x1 + t / 2 + 0.02, y, z1 + t / 2 + 0.02);
      }
    }
  });
  B.in("roof", () => {
    if (h.roof.form !== "flat") {
      for (const r of h.rooms.filter((x) => x.level === top && !isOutdoor(x))) {
        const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
        B.box(modern ? "soffit" : "trim", x0 - t / 2, H0, z0 - t / 2, x1 + t / 2, H0 + 0.04, z1 + t / 2);
      }
    }
  });
  B.in("walls", () => {
    const st = h.rooms.find((r) => r.kind === "stair" && r.level === 0);
    if (st) {
      const riseS = levelBase(h, 1) - fh;
      const n = Math.round(riseS / 0.18);
      const w = Math.min(1.0, st.d - 0.1);
      for (let i = 0; i < n; i++) {
        const x0 = st.x + 0.1 + (i * (st.w - 0.3)) / n;
        const [ax, az] = P(x0, st.y + st.d - w - 0.05);
        const [bx, bz] = P(x0 + (st.w - 0.3) / n + 0.02, st.y + st.d - 0.05);
        B.box("timber", ax, fh, az, bx, fh + ((i + 1) * riseS) / n, bz);
      }
    }
  });

  /* ---------- roof ---------- */
  const rm = roofMat(h);
  B.in("roof", () => {
    if (h.roof.form === "flat") {
      const covered = h.rooms.filter((r) => r.level === top && !UNROOFED.has(r.kind));
      const court = h.rooms.find((r) => r.kind === "court");
      if (modern) {
        // One thin projecting plate over everything, with a dark reveal under it.
        const ovf = h.roof.overhang.N;
        for (const r of covered) {
          const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
          B.box("shadowBase", x0 - t / 2, H0, z0 - t / 2, x1 + t / 2, H0 + 0.08, z1 + t / 2);
        }
        const plate = (x0p: number, y0p: number, x1p: number, y1p: number) => {
          const [ax, az] = P(x0p, y0p), [bx, bz] = P(x1p, y1p);
          if (bx - ax > 0.05 && bz - az > 0.05) B.box(rm, ax, H0 + 0.08, az, bx, H0 + 0.36, bz);
        };
        if (court) {
          plate(b.x0 - ovf, b.y0 - ovf, b.x1 + ovf, court.y);
          plate(b.x0 - ovf, court.y + court.d, b.x1 + ovf, b.y1 + ovf);
          plate(b.x0 - ovf, court.y, court.x, court.y + court.d);
          plate(court.x + court.w - 0.25, court.y, b.x1 + ovf, court.y + court.d);
          // Perforated screen wall on the open side of the courtyard.
          const openX = court.x + court.w >= b.x1 - 0.01 ? court.x + court.w : court.x;
          const [sx0, sz0] = P(openX - 0.04, court.y);
          const [sx1, sz1] = P(openX + 0.04, court.y + court.d);
          B.box(ctx.cls === "hot-dry" ? "screenWarm" : "screen", sx0, 0.1, sz0, sx1, H0, sz1);
        } else plate(b.x0 - ovf, b.y0 - ovf, b.x1 + ovf, b.y1 + ovf);
        return;
      }
      for (const r of covered) {
        const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
        B.box(rm, x0 - t / 2, H0, z0 - t / 2, x1 + t / 2, H0 + 0.22, z1 + t / 2);
      }
      const pt = 0.2, ph = 0.55;
      const edge = (ax: number, ay: number, bx: number, by: number) => {
        const [x0, z0] = P(Math.min(ax, bx) - pt / 2, Math.min(ay, by) - pt / 2);
        const [x1, z1] = P(Math.max(ax, bx) + pt / 2, Math.max(ay, by) + pt / 2);
        B.box("plaster", x0, H0 + 0.22, z0, x1, H0 + 0.22 + ph, z1);
      };
      edge(b.x0, b.y0, b.x1, b.y0);
      edge(b.x0, b.y1, b.x1, b.y1);
      edge(b.x0, b.y0, b.x0, b.y1);
      edge(b.x1, b.y0, b.x1, b.y1);
      if (court) {
        const openX = court.x + court.w >= b.x1 - 0.01 ? court.x + court.w : court.x;
        const [x0, z0] = P(openX - 0.1, court.y);
        const [x1, z1] = P(openX + 0.1, court.y + court.d);
        B.box("plaster", x0, 0, z0, x1, 2.2, z1);
      }
      return;
    }
    roofShell(B, rm, modern ? "soffit" : "trim", modern ? (rm === "seamDark" ? "seamDark" : "gfrc") : "trim", h, roofY, P, modern ? (h.roof.form === "gable" ? 0.12 : 0.28) : 0.15);
    // Infill between wall tops and the roof: a glass clerestory on modern
    // single-pitch roofs, wall elsewhere.
    for (const w of h.walls.filter((x) => x.level === top)) {
      const along = (a: number): [number, number] => (w.side === "N" || w.side === "S" ? [a, w.c] : [w.c, a]);
      const span = w.a1 - w.a0;
      const n = h.roof.form === "wave" || h.roof.form === "butterfly" || h.roof.form === "gable" ? 12 : 1;
      const samples: number[] = [];
      for (let i = 0; i <= n; i++) samples.push(w.a0 + (span * i) / n);
      const pts = samples.map((a) => [a, roofY(...along(a)) - H0 - 0.05] as [number, number]);
      if (pts.every(([, y]) => y < 0.06)) continue;
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      for (const [a, y] of pts) shape.lineTo(a - w.a0, Math.max(0, y));
      shape.lineTo(span, 0);
      const glassBand = modern && h.clerestory && w.side === OPP[low] && !w.facesRoom;
      const g = new THREE.ExtrudeGeometry(shape, { depth: glassBand ? 0.03 : t, bevelEnabled: false });
      g.translate(0, 0, glassBand ? -0.015 : -t / 2);
      const [sx, sz] = P(...along(w.a0));
      // Local +x of the shape must run along the wall from a0 to a1.
      const ang = w.side === "N" || w.side === "S" ? 0 : -Math.PI / 2;
      B.at(sx, H0, sz, ang, () => B.add(g, glassBand ? "tinted" : w.faces ? (modern ? "soffit" : "plaster") : outer === "brick" ? "plaster" : outer));
      if (glassBand) {
        for (let a = w.a0; a <= w.a1 + 1e-6; a += 1.2) {
          const aa = Math.min(a, w.a1);
          const [mx, mz] = P(...along(aa));
          B.box("alu", mx - 0.025, H0, mz - 0.025, mx + 0.025, roofY(...along(aa)) - 0.02, mz + 0.025);
        }
      }
    }
    // Gutter along the low edge.
    if (h.tank && h.roof.form !== "butterfly") {
      const gy = low === "N" ? Y0 : Y1;
      const [gx0, gz] = P(X0, gy);
      const [gx1] = P(X1, gy);
      const ey = roofY(b.x0, gy) - 0.14;
      B.box(modern ? "alu" : "pipe", gx0, ey - 0.08, gz - 0.07, gx1, ey + 0.02, gz + 0.07);
    }
  });

  /* ---------- columns on free veranda edges ---------- */
  B.in("walls", () => {
    const enclosed = h.rooms.filter((r) => !isOutdoor(r) && r.level === 0);
    for (const v of h.rooms.filter((r) => r.kind === "veranda" && r.level === 0)) {
      for (const side of ["N", "S", "E", "W"] as Side[]) {
        const edge = side === "N" ? v.y : side === "S" ? v.y + v.d : side === "W" ? v.x : v.x + v.w;
        const [a0, a1] = side === "N" || side === "S" ? [v.x, v.x + v.w] : [v.y, v.y + v.d];
        const touches = enclosed.some((r) => {
          const o = OPP[side];
          const re = o === "N" ? r.y : o === "S" ? r.y + r.d : o === "W" ? r.x : r.x + r.w;
          const [r0, r1] = o === "N" || o === "S" ? [r.x, r.x + r.w] : [r.y, r.y + r.d];
          return Math.abs(re - edge) < 1e-3 && Math.min(a1, r1) - Math.max(a0, r0) > 0.5;
        });
        const neighbourOutdoor = h.rooms.some((r) => r !== v && isOutdoor(r) && !UNROOFED.has(r.kind) && sharesEdge(r, v, side));
        if (touches || neighbourOutdoor) continue;
        const n = Math.max(1, Math.ceil((a1 - a0) / (modern ? 4.2 : 3)));
        for (let i = 0; i <= n; i++) {
          const a = a0 + ((a1 - a0) * i) / n;
          const [px, pz] = side === "N" || side === "S" ? P(a, edge) : P(edge, a);
          const yTop = h.roof.form === "flat" ? H0 : roofY(side === "N" || side === "S" ? a : edge, side === "N" || side === "S" ? edge : a);
          if (modern) B.cyl("column", px, fh, pz, 0.07, yTop - fh - 0.1, 12);
          else {
            const s = 0.09;
            B.box(h.roof.form === "flat" ? "plaster" : "timber", px - s, fh, pz - s, px + s, yTop, pz + s);
          }
        }
      }
    }
  });

  /* ---------- rain tank ---------- */
  if (h.tank) {
    B.in("base", () => {
      const L = h.tank!.litres;
      const ht = L >= 10000 ? 2.2 : 1.9;
      const r = Math.sqrt(L / 1000 / (Math.PI * ht));
      const butterfly = h.roof.form === "butterfly";
      const [tx, tz] = P(h.tank!.x, butterfly ? h.tank!.y : h.tank!.y + (low === "N" ? -r + 0.4 : r - 0.4));
      B.cyl(modern ? "stepping" : "concrete", tx, 0, tz, r + 0.2, 0.25, 24);
      if (modern) {
        // Timber-clad tank with a white cap: a garden feature.
        B.cyl("tankBlack", tx, 0.25, tz, r - 0.02, ht, 24);
        const slats = Math.round((2 * Math.PI * r) / 0.14);
        for (let i = 0; i < slats; i++) {
          const a = (i / slats) * Math.PI * 2;
          B.at(tx + Math.cos(a) * r, 0.25, tz + Math.sin(a) * r, -a, () => B.box("soffit", -0.03, 0, -0.045, 0.03, ht, 0.045));
        }
        B.cyl("gfrc", tx, 0.25 + ht, tz, r + 0.06, 0.08, 24);
      } else B.cyl(L >= 10000 ? "plasterGrey" : "tank", tx, 0.25, tz, r, ht, 24);
      if (butterfly) {
        // Spout from the valley gutter into the tank.
        const ey = roofY(b.x0, (b.y0 + b.y1) / 2) - 0.12;
        const [vx, vz] = P(b.x0 - ov.W, (b.y0 + b.y1) / 2);
        B.box("alu", Math.min(vx, tx), ey - 0.06, vz - 0.12, Math.max(vx, tx), ey + 0.06, vz + 0.12);
        B.cyl("alu", tx, 0.33 + ht, tz, 0.06, Math.max(0.2, ey - 0.33 - ht), 10);
      } else {
        const ey = roofY(b.x0, low === "N" ? Y0 : Y1) - 0.15;
        B.cyl(modern ? "alu" : "pipe", tx, 0.33 + ht, tz, 0.05, Math.max(0.2, ey - 0.33 - ht), 8);
      }
    });
  }

  const layers = B.build();
  for (const [k, g] of Object.entries(layers)) {
    g.name = k;
    group.add(g);
  }

  /* ---------- planting ---------- */
  const places = (pts: [number, number][], s = 1): Place[] => pts.map(([x, y], i) => ({ x: P(x, y)[0], y: 0, z: P(x, y)[1], ry: i * 1.7, s }));
  const veg = new THREE.Group();
  veg.name = "veg";
  if (h.westShade.trees) veg.add(scatter(THREE, lib, treeParts(THREE, 11, 7.5, 3.2), places([[b.x0 - 5.5, b.y0 + 0.5], [b.x0 - 6, b.y1 - 1]])));
  // Other trees go on the pole side, behind the house as seen from the sunny side.
  const behind = h.equatorSide === "S" ? Y0 - 5 : Y1 + 5;
  if (ctx.cls === "cold") veg.add(scatter(THREE, lib, blobTreeParts(THREE, 5), places([[b.x1 + 4, behind], [b.x0 - 3, behind - (h.equatorSide === "S" ? 3 : -3)], [b.x0 - 9, (b.y0 + b.y1) / 2]], 0.9)));
  else if (!h.westShade.trees) veg.add(scatter(THREE, lib, treeParts(THREE, 12, 7, 3), places([[b.x1 + 3, behind], [b.x0 - 2, behind]])));
  else veg.add(scatter(THREE, lib, treeParts(THREE, 12, 7, 3), places([[b.x1 + 3, behind]])));
  const court = h.rooms.find((r) => r.kind === "court");
  if (court) veg.add(scatter(THREE, lib, frangiParts(THREE, 3, 3.6), places([[court.x + court.w * 0.18, court.y + court.d * 0.5]], 0.7)));
  const terr = h.rooms.find((r) => r.kind === "terrace");
  const eqEdge = h.equatorSide === "S" ? Math.max(Y1, terr ? terr.y + terr.d : Y1) + 1.4 : Math.min(Y0, terr ? terr.y : Y0) - 1.4;
  const shrubs: [number, number][] = [];
  const rr = rng(17);
  const liv = h.rooms.find((r) => r.kind === "living")!;
  for (let x = X0 + 0.5; x < X1 - 0.5; x += modern ? 1.1 : 2.6) {
    if (Math.abs(x - (liv.x + liv.w / 2)) < 1.0) continue; // keep the path clear
    if (!modern || rr() > 0.25) shrubs.push([x, eqEdge + (rr() - 0.5) * 0.4]);
  }
  veg.add(scatter(THREE, lib, shrubParts(THREE, 7, 0.6), places(shrubs, 0.9)));
  if (modern) {
    const tufts: [number, number][] = [];
    for (let i = 0; i < 260; i++) {
      const x = X0 - 9 + rr() * (X1 - X0 + 18), y = Y0 - 9 + rr() * (Y1 - Y0 + 18);
      if (x > X0 - 2.6 && x < X1 + 2.6 && y > Y0 - 2.6 && y < Y1 + 2.6) continue;
      tufts.push([x, y]);
    }
    veg.add(scatter(THREE, lib, tuftParts(THREE, 3, 0.45), places(tufts), false));
  }
  group.add(veg);

  group.rotation.y = (-h.rotation * Math.PI) / 180;
  const radius = Math.hypot(X1 - X0, Y1 - Y0) / 2 + 3;
  const height = h.roof.form === "flat" ? H0 + 0.8 : H0 + rise;
  return { group, radius, height };
}

function sharesEdge(r: Room, v: Room, side: Side) {
  const edge = side === "N" ? v.y : side === "S" ? v.y + v.d : side === "W" ? v.x : v.x + v.w;
  const o = OPP[side];
  const re = o === "N" ? r.y : o === "S" ? r.y + r.d : o === "W" ? r.x : r.x + r.w;
  if (Math.abs(re - edge) > 1e-3) return false;
  const [a0, a1] = side === "N" || side === "S" ? [v.x, v.x + v.w] : [v.y, v.y + v.d];
  const [r0, r1] = o === "N" || o === "S" ? [r.x, r.x + r.w] : [r.y, r.y + r.d];
  return Math.min(a1, r1) - Math.max(a0, r0) > 0.5;
}

/** Pitched or curved roof as a shell: a top surface following roofY over the
 *  roof outline, a soffit `thick` below, and closing edges. */
function roofShell(
  B: Builder,
  topMat: MatKey,
  underMat: MatKey,
  edgeMat: MatKey,
  h: HouseModel,
  roofY: (x: number, y: number) => number,
  P: (x: number, y: number) => [number, number],
  thick: number,
) {
  const THREE = B.THREE;
  const b = h.bounds, ov = h.roof.overhang;
  const X0 = b.x0 - ov.W, X1 = b.x1 + ov.E, Y0 = b.y0 - ov.N, Y1 = b.y1 + ov.S;
  const form = h.roof.form;
  if (form === "hip") return hipRoof(B, topMat, underMat, h, roofY, P, X0, X1, Y0, Y1);
  const outline = roofOutline(h);
  const ys: number[] = [];
  const fluid = outline.length > 4;
  if (fluid) {
    for (let i = 0; i <= 32; i++) ys.push(Y0 + ((Y1 - Y0) * i) / 32);
    if (form === "butterfly") {
      ys.push((b.y0 + b.y1) / 2);
      ys.sort((p, q) => p - q);
    }
  } else if (form === "gable" || form === "butterfly") ys.push(Y0, (b.y0 + b.y1) / 2, Y1);
  else ys.push(Y0, Y1);
  const xExt = (y: number): [number, number] => {
    if (!fluid) return [X0, X1];
    let lo = X0, hi = X1;
    for (let i = 0; i < outline.length; i++) {
      const [ax, ay] = outline[i], [bx, by] = outline[(i + 1) % outline.length];
      if ((ay - y) * (by - y) <= 0 && Math.abs(by - ay) > 1e-9) {
        const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
        if (x < (X0 + X1) / 2) lo = Math.min(lo, x);
        else hi = Math.max(hi, x);
      }
    }
    return [lo, hi];
  };
  const nx = fluid ? 6 : 1;
  const V = (x: number, y: number, dz: number) => {
    const [sx, sz] = P(x, y);
    return [sx, roofY(x, y) + dz, sz];
  };
  const grid = (dz: number) =>
    ys.map((y) => {
      const [lo, hi] = xExt(y);
      return Array.from({ length: nx + 1 }, (_, i) => V(lo + ((hi - lo) * i) / nx, y, dz));
    });
  const T = grid(0), Bt = grid(-thick);
  const topPts: number[] = [], botPts: number[] = [], edge: number[] = [];
  for (let j = 0; j < ys.length - 1; j++)
    for (let i = 0; i < nx; i++) {
      const a = T[j][i], bq = T[j][i + 1], c = T[j + 1][i + 1], d = T[j + 1][i];
      topPts.push(...a, ...d, ...c, ...a, ...c, ...bq);
      const a2 = Bt[j][i], b2 = Bt[j][i + 1], c2 = Bt[j + 1][i + 1], d2 = Bt[j + 1][i];
      botPts.push(...a2, ...c2, ...d2, ...a2, ...b2, ...c2);
    }
  const strip = (A: number[][], Bs: number[][]) => {
    for (let i = 0; i < A.length - 1; i++) {
      const a = A[i], bq = A[i + 1], c = Bs[i + 1], d = Bs[i];
      edge.push(...a, ...bq, ...c, ...a, ...c, ...d, ...a, ...c, ...bq, ...a, ...d, ...c);
    }
  };
  strip(T[0], Bt[0]);
  strip(T[T.length - 1], Bt[Bt.length - 1]);
  strip(T.map((r) => r[0]), Bt.map((r) => r[0]));
  strip(T.map((r) => r[nx]), Bt.map((r) => r[nx]));
  const mk = (pts: number[], mat: MatKey, up: boolean | null) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts), 3));
    g.computeVertexNormals();
    if (up !== null) fixUp(g, up);
    B.add(g, mat);
  };
  mk(topPts, topMat, true);
  mk(botPts, underMat, false);
  mk(edge, edgeMat, null);
}

/** Flip triangle winding where needed so tops face up and soffits face down. */
function fixUp(g: T.BufferGeometry, up: boolean) {
  const p = g.attributes.position as T.BufferAttribute;
  const n = g.attributes.normal as T.BufferAttribute;
  let changed = false;
  for (let i = 0; i < p.count; i += 3) {
    const ny = n.getY(i);
    if ((up && ny < 0) || (!up && ny > 0)) {
      for (let k = 0; k < 3; k++) {
        const tmp = p.getComponent(i + 1, k);
        p.setComponent(i + 1, k, p.getComponent(i + 2, k));
        p.setComponent(i + 2, k, tmp);
      }
      changed = true;
    }
  }
  if (changed) g.computeVertexNormals();
}

function hipRoof(
  B: Builder,
  mat: MatKey,
  under: MatKey,
  h: HouseModel,
  roofY: (x: number, y: number) => number,
  P: (x: number, y: number) => [number, number],
  X0: number,
  X1: number,
  Y0: number,
  Y1: number,
) {
  const THREE = B.THREE;
  const tn = Math.tan((h.roof.pitch * Math.PI) / 180);
  const d = (Y1 - Y0) / 2, ym = (Y0 + Y1) / 2;
  const rx0 = Math.min(X0 + d, (X0 + X1) / 2), rx1 = Math.max(X1 - d, (X0 + X1) / 2);
  const eave = roofY(h.bounds.x0, h.bounds.y0) - h.roof.overhang.N * tn;
  const ridge = eave + d * tn;
  const at = (x: number, y: number, z: number) => {
    const [sx, sz] = P(x, y);
    return [sx, z, sz];
  };
  const A = at(X0, Y0, eave), Bq = at(X1, Y0, eave), C = at(X1, Y1, eave), D = at(X0, Y1, eave);
  const R0 = at(rx0, ym, ridge), R1 = at(rx1, ym, ridge);
  const tris = [A, R0, R1, A, R1, Bq, D, C, R1, D, R1, R0, A, D, R0, Bq, R1, C].flat();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(tris), 3));
  g.computeVertexNormals();
  fixUp(g, true);
  const u = g.clone();
  u.translate(0, -0.1, 0);
  fixUp(u, false);
  B.add(g, mat);
  B.add(u, under);
  const rib: number[] = [];
  const corners = [A, Bq, C, D];
  for (let i = 0; i < 4; i++) {
    const a = corners[i], c = corners[(i + 1) % 4];
    const a2 = [a[0], a[1] - 0.2, a[2]], c2 = [c[0], c[1] - 0.2, c[2]];
    rib.push(...a, ...a2, ...c2, ...a, ...c2, ...c, ...a, ...c2, ...a2, ...a, ...c, ...c2);
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(rib), 3));
  fg.computeVertexNormals();
  B.add(fg, "trim");
}
