// HouseModel -> three.js meshes. Plan x maps to scene x, plan y (south when
// not rotated) maps to scene z, and the whole house is turned by the
// model's rotation so north stays at scene -z.
import type * as T from "three";
import type { HouseModel, Room, Side, WallSeg } from "../core/house";
import { isOutdoor, levelBase, roofRise, OPP } from "../core/house";
import { Builder, wall, type Lib, type MatKey, type WallOpening } from "./kit";
import type { Three } from "./stage";
import { treeParts, shrubParts, frangiParts, blobTreeParts, scatter, type Place } from "./plants";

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
  switch (h.wall.id) {
    case "brick230":
      return { outer: "brick", inner: "plaster" };
    case "block200":
      return { outer: "plasterWarm", inner: "plaster" };
    case "timber200":
    case "timber100":
      return { outer: h.wall.id === "timber200" ? "cladding" : "claddingDark", inner: "plaster" };
    default:
      return { outer: h.wall.alpha < 0.4 ? "plaster" : "plasterOchre", inner: "plaster" };
  }
}

function roofMat(h: HouseModel): MatKey {
  if (h.roof.form === "flat") return "roofSlab";
  if (h.roof.covering.includes("tile")) return "roofTiles";
  if (h.roof.colour === "white") return "roofWhite";
  if (h.roof.colour === "light") return "roofGrey";
  return "roofMetal";
}

export function buildHouse(ctx: BuildCtx, h: HouseModel) {
  const { THREE, lib } = ctx;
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
  const frame: MatKey = h.wall.id.startsWith("timber") ? "frameWhite" : "frame";

  // Roof geometry helpers (plan coordinates).
  const ov = h.roof.overhang;
  const X0 = b.x0 - ov.W, X1 = b.x1 + ov.E, Y0 = b.y0 - ov.N, Y1 = b.y1 + ov.S;
  const H0 = levelBase(h, top as 0 | 1) + H; // wall top
  const tn = Math.tan((h.roof.pitch * Math.PI) / 180);
  const low = h.roof.lowSide;
  const roofY = (x: number, y: number) => {
    void x;
    if (h.roof.form === "mono") return low === "N" ? H0 + (y - b.y0) * tn : H0 + (b.y1 - y) * tn;
    if (h.roof.form === "gable" || h.roof.form === "hip") {
      const d = Math.min(y - b.y0, b.y1 - y);
      if (h.roof.form === "hip") {
        const dx = Math.min(x - b.x0, b.x1 - x);
        return H0 + Math.max(0, Math.min(d, dx)) * tn;
      }
      return H0 + d * tn;
    }
    return H0;
  };

  // Ground apron and floors.
  B.in("base", () => {
    {
      const [ax, az] = P(b.x0 - 1.2, b.y0 - 1.2), [bx, bz] = P(b.x1 + 1.2, b.y1 + 1.2);
      B.box("paving", ax, 0, az, bx, 0.03, bz);
    }
    for (const r of h.rooms) {
      if (r.level !== 0) continue;
      const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
      if (r.kind === "court") {
        B.box("paving", x0, 0.03, z0, x1, 0.08, z1);
        continue;
      }
      const ft = r.kind === "breezeway" ? "concrete" : isOutdoor(r) ? "tilesFloor" : "tilesFloor";
      B.box("plinth", x0 - 0.05, 0, z0 - 0.05, x1 + 0.05, fh - 0.02, z1 + 0.05);
      B.box(ft, x0, fh - 0.02, z0, x1, fh, z1);
    }
    // Steps to the main door when the floor is raised.
    if (fh > 0.35) {
      const liv = h.rooms.find((r) => r.kind === "living")!;
      const eqY = h.equatorSide === "S" ? Math.max(...h.rooms.filter((r) => r.level === 0 && r.kind !== "court").map((r) => r.y + r.d)) : Math.min(...h.rooms.filter((r) => r.level === 0).map((r) => r.y));
      const n = Math.ceil(fh / 0.17);
      const sx = liv.x + liv.w / 2;
      for (let i = 0; i < n; i++) {
        const y0 = fh - ((i + 1) * fh) / n;
        const off = (i + 1) * 0.28;
        const [ax, az] = P(sx - 0.8, eqY + (h.equatorSide === "S" ? 0 : -off));
        const [bx, bz] = P(sx + 0.8, eqY + (h.equatorSide === "S" ? off : 0));
        B.box("plinth", ax, 0, az, bx, y0 + fh / n, bz);
      }
    }
  });

  // Coloured room floors for the cut-away view.
  B.in("cut", () => {
    for (const r of h.rooms) {
      if (isOutdoor(r)) continue;
      const [x0, z0] = P(r.x + 0.08, r.y + 0.08), [x1, z1] = P(r.x + r.w - 0.08, r.y + r.d - 0.08);
      const y = levelBase(h, r.level) + 0.005;
      B.box(KIND_MAT[r.kind] ?? "roomService", x0, y, z0, x1, y + 0.01, z1);
    }
  });

  // Exterior walls with their openings.
  const opsFor = (w: WallSeg, reversed: boolean): WallOpening[] =>
    h.openings
      .filter((o) => o.wall === w.id)
      .map((o) => ({
        at: reversed ? w.a1 - o.at : o.at - w.a0,
        w: o.width,
        sill: o.sill,
        head: o.head,
        kind: o.kind === "window" || o.kind === "sliding" ? "glass" : o.kind === "louvre" ? "louvre" : o.kind === "glazedDoor" ? "glazedDoor" : o.kind === "vent" ? "vent" : o.exterior ? "door" : "open",
        hood: o.hood || undefined,
      }));
  const endpoints = (side: Side, c: number, a0: number, a1: number): { a: [number, number]; c: [number, number]; reversed: boolean } => {
    // Outside is on the right when walking from a to c.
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
      wall(B, w.faces === "court" || w.faces === "veranda" || w.faces === "breezeway" ? (outer === "brick" ? "plaster" : outer) : outer, e.a, e.c, levelBase(h, w.level), H, t, opsFor(w, e.reversed), inner, frame);
    }
    for (const iw of h.interior) {
      const ops: WallOpening[] = h.openings
        .filter((o) => o.wall === iw.id)
        .map((o) => ({ at: o.at - iw.a0, w: o.width, sill: 0, head: o.head, kind: "open" }));
      const a = iw.axis === "x" ? P(iw.a0, iw.c) : P(iw.c, iw.a0);
      const c = iw.axis === "x" ? P(iw.a1, iw.c) : P(iw.c, iw.a1);
      wall(B, inner, a, c, levelBase(h, iw.level), H, tp, ops, inner, frame);
    }
  });

  // Upper floor slab and ceilings.
  B.in(h.levels === 2 ? "upper" : "roof", () => {
    if (h.levels === 2) {
      for (const r of h.rooms.filter((x) => x.level === 1 && x.kind !== "stair")) {
        const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
        const y = levelBase(h, 1);
        B.box("concreteLight", x0 - t / 2, y - 0.25, z0 - t / 2, x1 + t / 2, y, z1 + t / 2);
      }
    }
  });
  B.in("roof", () => {
    if (h.roof.form !== "flat") {
      for (const r of h.rooms.filter((x) => x.level === top && !isOutdoor(x))) {
        const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
        B.box("trim", x0 - t / 2, H0, z0 - t / 2, x1 + t / 2, H0 + 0.04, z1 + t / 2);
      }
    }
  });

  // Stairs.
  B.in("walls", () => {
    const st = h.rooms.find((r) => r.kind === "stair" && r.level === 0);
    if (st) {
      const rise = levelBase(h, 1) - fh;
      const n = Math.round(rise / 0.18);
      const w = Math.min(1.0, st.d - 0.1);
      for (let i = 0; i < n; i++) {
        const x0 = st.x + 0.1 + (i * (st.w - 0.3)) / n;
        const [ax, az] = P(x0, st.y + st.d - w - 0.05);
        const [bx, bz] = P(x0 + (st.w - 0.3) / n + 0.02, st.y + st.d - 0.05);
        B.box("timber", ax, fh, az, bx, fh + ((i + 1) * rise) / n, bz);
      }
    }
  });

  // Roof.
  const rm = roofMat(h);
  B.in("roof", () => {
    if (h.roof.form === "flat") {
      const covered = h.rooms.filter((r) => r.level === top && r.kind !== "court");
      for (const r of covered) {
        const [x0, z0] = P(r.x, r.y), [x1, z1] = P(r.x + r.w, r.y + r.d);
        B.box(rm, x0 - t / 2, H0, z0 - t / 2, x1 + t / 2, H0 + 0.22, z1 + t / 2);
      }
      // Parapets on the outside edge and around the court.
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
      const court = h.rooms.find((r) => r.kind === "court");
      if (court) {
        // Screen wall on the open side of the courtyard.
        const openX = court.x + court.w >= b.x1 - 0.01 ? court.x + court.w : court.x;
        const [x0, z0] = P(openX - 0.1, court.y);
        const [x1, z1] = P(openX + 0.1, court.y + court.d);
        B.box("plaster", x0, 0, z0, x1, 2.2, z1);
      }
      return;
    }
    roofSurface(B, rm, h, X0, X1, Y0, Y1, roofY, P);
    // Infill between wall tops and the roof (gable ends, mono high side).
    for (const w of h.walls.filter((x) => x.level === top)) {
      const pts: [number, number][] = [];
      const along = (a: number): [number, number] => (w.side === "N" || w.side === "S" ? [a, w.c] : [w.c, a]);
      const samples = [w.a0, ...(h.roof.form === "gable" && (w.side === "E" || w.side === "W") ? [(b.y0 + b.y1) / 2].filter((m) => m > w.a0 && m < w.a1) : []), w.a1];
      for (const a of samples) pts.push([a, roofY(...along(a)) - H0]);
      if (pts.every(([, y]) => y < 0.05)) continue;
      const shape = new THREE.Shape();
      shape.moveTo(pts[0][0] - w.a0, 0);
      for (const [a, y] of pts) shape.lineTo(a - w.a0, Math.max(0, y));
      shape.lineTo(pts[pts.length - 1][0] - w.a0, 0);
      const g = new THREE.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
      g.translate(0, 0, -t / 2);
      const [sx, sz] = P(...along(w.a0));
      const ang = w.side === "N" || w.side === "S" ? 0 : Math.PI / 2;
      B.at(sx, H0, sz, -ang, () => B.add(g, w.faces ? "plaster" : outer));
    }
    // Gutter and downpipe on the low side.
    if (h.tank) {
      const gy = low === "N" ? Y0 : Y1;
      const [gx0, gz] = P(X0, gy);
      const [gx1] = P(X1, gy);
      const ey = roofY(b.x0, gy) - 0.12;
      B.box("pipe", gx0, ey - 0.08, gz - 0.07, gx1, ey + 0.02, gz + 0.07);
    }
  });

  // Veranda posts on free edges.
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
        const neighbourOutdoor = h.rooms.some((r) => r !== v && isOutdoor(r) && r.kind !== "court" && sharesEdge(r, v, side));
        if (touches || neighbourOutdoor) continue;
        const n = Math.max(1, Math.ceil((a1 - a0) / 3));
        for (let i = 0; i <= n; i++) {
          const a = a0 + ((a1 - a0) * i) / n;
          const [px, pz] = side === "N" || side === "S" ? P(a, edge) : P(edge, a);
          const yTop = h.roof.form === "flat" ? H0 : roofY(side === "N" || side === "S" ? a : edge, side === "N" || side === "S" ? edge : a);
          const s = 0.09;
          B.box(h.roof.form === "flat" ? "plaster" : "timber", px - s, fh, pz - s, px + s, yTop, pz + s);
        }
      }
    }
  });

  // Rain tank.
  if (h.tank) {
    B.in("base", () => {
      const L = h.tank!.litres;
      const ht = L >= 10000 ? 2.2 : 1.9;
      const r = Math.sqrt(L / 1000 / (Math.PI * ht));
      const [tx, tz] = P(h.tank!.x, h.tank!.y + (low === "N" ? -r + 0.4 : r - 0.4));
      B.cyl("concrete", tx, 0, tz, r + 0.15, 0.3, 20);
      B.cyl(L >= 10000 ? "plasterGrey" : "tank", tx, 0.3, tz, r, ht, 24);
      const ey = roofY(b.x0, low === "N" ? Y0 : Y1) - 0.15;
      B.cyl("pipe", tx, 0.3 + ht, tz, 0.05, Math.max(0.2, ey - 0.3 - ht), 8);
    });
  }

  const layers = B.build();
  for (const [k, g] of Object.entries(layers)) {
    g.name = k;
    group.add(g);
  }

  // Trees and shrubs.
  const places = (pts: [number, number][], s = 1): Place[] => pts.map(([x, y], i) => ({ x: P(x, y)[0], y: 0, z: P(x, y)[1], ry: i * 1.7, s }));
  const veg = new THREE.Group();
  veg.name = "veg";
  if (h.westShade.trees) veg.add(scatter(THREE, lib, treeParts(THREE, 11, 7.5, 3.2), places([[b.x0 - 4.5, b.y0 + 0.5], [b.x0 - 5, b.y1 - 1]])));
  else if (ctx.cls === "cold") veg.add(scatter(THREE, lib, blobTreeParts(THREE, 5), places([[b.x1 + 7, b.y0 - 5], [b.x0 - 8, b.y0 - 4]], 0.9)));
  else veg.add(scatter(THREE, lib, treeParts(THREE, 12, 7, 3), places([[b.x1 + 6, b.y0 - 4]])));
  const court = h.rooms.find((r) => r.kind === "court");
  if (court) veg.add(scatter(THREE, lib, frangiParts(THREE, 3, 3.6), places([[court.x + court.w * 0.55, court.y + court.d * 0.5]], 0.8)));
  const eqEdge = h.equatorSide === "S" ? b.y1 + ov.S + 1.2 : b.y0 - ov.N - 1.2;
  veg.add(scatter(THREE, lib, shrubParts(THREE, 7, 0.7), places([[b.x0 + 1, eqEdge], [b.x0 + 2.2, eqEdge + 0.3], [b.x1 - 1.5, eqEdge], [b.x1 - 0.4, eqEdge - 0.2]])));
  group.add(veg);

  group.rotation.y = (-h.rotation * Math.PI) / 180;
  const radius = Math.hypot(X1 - X0, Y1 - Y0) / 2 + 4;
  const height = h.roof.form === "flat" ? H0 + 0.8 : H0 + roofRise(h);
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


/** Pitched roof: top surface, underside and fascia, from height function roofY over the plan rectangle. */
function roofSurface(
  B: Builder,
  mat: MatKey,
  h: HouseModel,
  X0: number,
  X1: number,
  Y0: number,
  Y1: number,
  roofY: (x: number, y: number) => number,
  P: (x: number, y: number) => [number, number],
) {
  const THREE = B.THREE;
  const tris: number[][] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => tris.push(a, b, c, a, c, d);
  const v = (x: number, y: number) => {
    const [sx, sz] = P(x, y);
    return [sx, roofY(x, y), sz];
  };
  const ym = (Y0 + Y1) / 2;
  if (h.roof.form === "mono") quad(v(X0, Y0), v(X0, Y1), v(X1, Y1), v(X1, Y0));
  else if (h.roof.form === "gable") {
    quad(v(X0, Y0), v(X0, ym), v(X1, ym), v(X1, Y0));
    quad(v(X0, ym), v(X0, Y1), v(X1, Y1), v(X1, ym));
  } else {
    // Hip: the eaves line is level all round; ridge inset by half the depth.
    const d = (Y1 - Y0) / 2;
    const rx0 = Math.min(X0 + d, (X0 + X1) / 2), rx1 = Math.max(X1 - d, (X0 + X1) / 2);
    const eave = roofY(h.bounds.x0, h.bounds.y0) - (h.roof.overhang.N * Math.tan((h.roof.pitch * Math.PI) / 180));
    const ridge = eave + d * Math.tan((h.roof.pitch * Math.PI) / 180);
    const at = (x: number, y: number, z: number) => {
      const [sx, sz] = P(x, y);
      return [sx, z, sz];
    };
    const A = at(X0, Y0, eave), Bq = at(X1, Y0, eave), C = at(X1, Y1, eave), D = at(X0, Y1, eave);
    const R0 = at(rx0, ym, ridge), R1 = at(rx1, ym, ridge);
    quad(A, R0, R1, Bq);
    quad(D, C, R1, R0);
    tris.push(A, D, R0);
    tris.push(Bq, R1, C);
  }
  const pos = new Float32Array(tris.flat());
  const top = new THREE.BufferGeometry();
  top.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  top.computeVertexNormals();
  // Make sure normals point up (fix winding if needed).
  const n = top.attributes.normal as T.BufferAttribute;
  if (n.getY(0) < 0) {
    for (let i = 0; i < pos.length; i += 9) {
      for (let k = 0; k < 3; k++) {
        const tmp = pos[i + 3 + k];
        pos[i + 3 + k] = pos[i + 6 + k];
        pos[i + 6 + k] = tmp;
      }
    }
    top.computeVertexNormals();
  }
  const under = top.clone();
  under.translate(0, -0.1, 0);
  const up = under.attributes.position as T.BufferAttribute;
  for (let i = 0; i < up.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const tmp = up.getComponent(i + 1, k);
      up.setComponent(i + 1, k, up.getComponent(i + 2, k));
      up.setComponent(i + 2, k, tmp);
    }
  }
  under.computeVertexNormals();
  B.add(top, mat);
  B.add(under, "trim");
  // Fascia: a ribbon hanging 0.18 m below each roof edge, following its slope.
  const edges: [number, number, number, number][] = [
    [X0, Y0, X1, Y0],
    [X1, Y1, X0, Y1],
    [X0, Y1, X0, Y0],
    [X1, Y0, X1, Y1],
  ];
  const rib: number[] = [];
  for (const [ax, ay, bx, by] of edges) {
    const n = 16;
    for (let i = 0; i < n; i++) {
      const x0 = ax + ((bx - ax) * i) / n, y0 = ay + ((by - ay) * i) / n;
      const x1 = ax + ((bx - ax) * (i + 1)) / n, y1 = ay + ((by - ay) * (i + 1)) / n;
      const [sx0, sz0] = P(x0, y0), [sx1, sz1] = P(x1, y1);
      const t0 = eaveAt(h, roofY, x0, y0) + 0.01, t1 = eaveAt(h, roofY, x1, y1) + 0.01;
      const A = [sx0, t0, sz0], Bv = [sx1, t1, sz1], C = [sx1, t1 - 0.2, sz1], D = [sx0, t0 - 0.2, sz0];
      rib.push(...A, ...D, ...C, ...A, ...C, ...Bv); // outward
      rib.push(...A, ...C, ...D, ...A, ...Bv, ...C); // inward
    }
  }
  const fg = new THREE.BufferGeometry();
  fg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(rib), 3));
  fg.computeVertexNormals();
  B.add(fg, "trim");
}

function eaveAt(h: HouseModel, roofY: (x: number, y: number) => number, x: number, y: number) {
  if (h.roof.form === "hip") {
    const tn = Math.tan((h.roof.pitch * Math.PI) / 180);
    return roofY(h.bounds.x0, h.bounds.y0) - h.roof.overhang.N * tn;
  }
  return roofY(x, y);
}
