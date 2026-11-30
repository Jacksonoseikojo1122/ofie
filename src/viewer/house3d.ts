// HouseModel -> three.js meshes. Plan (x east, y south) maps to scene
// (x, z), centred on the house. Rooms are polygons, walls are runs of straight
// edges (curved walls are faceted), the roof is the shell grid from
// core/shell.ts, so the 3D, the plan and the comfort model share one geometry.
import type * as T from "three";
import type { HouseModel, Room, WallRun } from "../core/house";
import { isOutdoor, levelBase, UNROOFED } from "../core/house";
import { shellOf } from "../core/shell";
import { type Pt, centroid, dist, lerp, outward, inside, polylineLength, pointAlong, boundsOfPts } from "../core/geom";
import { Builder, wall, type Lib, type MatKey, type WallOpening } from "./kit";
import type { Three } from "./stage";
import { treeParts, shrubParts, frangiParts, blobTreeParts, tuftParts, scatter, type Place } from "./plants";
import { rng } from "./textures";

export type BuildCtx = { THREE: Three; lib: Lib; cls: "hot-humid" | "hot-dry" | "mild" | "cold" };

const KIND_MAT: Record<string, MatKey> = { living: "roomLiving", kitchen: "roomService", bed: "roomBed", bath: "roomWet", wc: "roomWet", store: "roomService", hall: "roomService", stair: "roomService" };

function wallMats(h: HouseModel): { outer: MatKey; inner: MatKey } {
  const modern = h.style !== "simple";
  switch (h.wall.id) {
    case "brick230":
      return { outer: modern ? "renderSand" : "brick", inner: "plaster" };
    case "block200":
      return { outer: modern ? "gfrc" : "plasterWarm", inner: "plaster" };
    case "timber200":
    case "timber100":
      return { outer: h.style === "futuristic" ? "gfrc" : modern ? "claddingBlack" : h.wall.id === "timber200" ? "cladding" : "claddingDark", inner: "plaster" };
    default:
      return { outer: modern ? "gfrc" : h.wall.alpha < 0.4 ? "plaster" : "plasterOchre", inner: "plaster" };
  }
}

function roofMat(h: HouseModel): MatKey {
  if (h.style === "futuristic") return h.roof.colour === "dark" ? "seamDark" : h.roof.colour === "white" || h.roof.type === "slab" ? "gfrcRoof" : "greyRoof";
  if (h.roof.form === "flat") return h.style === "contemporary" ? "gfrc" : "roofSlab";
  if (h.roof.covering.includes("tile")) return "roofTiles";
  if (h.roof.covering.includes("standing-seam")) return "seamDark";
  if (h.style === "contemporary") return h.roof.colour === "white" ? "gfrcRoof" : "greyRoof";
  if (h.roof.colour === "white") return "roofWhite";
  if (h.roof.colour === "light") return "roofGrey";
  return "roofMetal";
}

export function buildHouse(ctx: BuildCtx, h: HouseModel) {
  const { THREE, lib } = ctx;
  const fut = h.style === "futuristic";
  const modern = h.style !== "simple";
  const group = new THREE.Group();
  const b = h.bounds;
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const P = (p: Pt): [number, number] => [p[0] - cx, p[1] - cy];
  const B = new Builder(THREE, lib);
  const top = (h.levels - 1) as 0 | 1;
  const H = h.ceilingHeight;
  const fh = h.floor.height;
  const t = h.wall.thickness;
  const { outer, inner } = wallMats(h);
  const frame: MatKey = modern ? "alu" : h.wall.id.startsWith("timber") ? "frameWhite" : "frame";
  const glassMat: MatKey = modern ? "tinted" : "glass";
  const sh = shellOf(h);
  const thick = fut ? 0.3 : modern ? 0.22 : 0.15;
  const roomById = new Map(h.rooms.map((r) => [r.id, r]));

  /** Flat slab from a polygon, between y0 and y0 + th. */
  const slab = (poly: Pt[], y0: number, th: number, mat: MatKey, scale = 1) => {
    if (poly.length < 3) return;
    const c = centroid(poly);
    const shape = new THREE.Shape(poly.map((p) => {
      const q = scale === 1 ? p : lerp(c, p, scale);
      const [x, z] = P(q);
      return new THREE.Vector2(x, -z);
    }));
    const g = new THREE.ExtrudeGeometry(shape, { depth: th, bevelEnabled: false, curveSegments: 1 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y0, 0);
    B.add(g, mat);
  };

  /* ---------- floors and base ---------- */
  B.in("base", () => {
    const foot = h.rooms.filter((r) => r.level === 0 && !UNROOFED.has(r.kind));
    // Gravel or paving around the house.
    const allPts = h.rooms.flatMap((r) => r.poly);
    const bb = boundsOfPts([...allPts, ...sh.outline]);
    const pad = modern ? 2.0 : 1.0;
    const [ax, az] = P([bb.x0 - pad, bb.y0 - pad]), [bx, bz] = P([bb.x1 + pad, bb.y1 + pad]);
    B.box(modern ? "gravel" : "paving", ax, 0, az, bx, 0.02, bz);
    for (const r of h.rooms) {
      if (r.level !== 0) continue;
      if (r.kind === "court") {
        slab(r.poly, 0.02, 0.06, modern ? "terrazzo" : "paving");
        continue;
      }
      if (r.kind === "terrace") {
        slab(r.poly, 0.02, Math.max(0.08, fh - 0.1), "deck");
        continue;
      }
      const ft: MatKey = modern ? (isOutdoor(r) ? "stepping" : "terrazzo") : r.kind === "breezeway" ? "concrete" : "tilesFloor";
      if (h.floor.type === "piers") slab(r.poly, fh - 0.3, 0.28, "gfrc", 1.01);
      else if (modern) {
        slab(r.poly, 0.02, fh - 0.16, "shadowBase", 0.9);
        slab(r.poly, fh - 0.16, 0.14, "gfrc", 1.015);
      } else slab(r.poly, 0, fh - 0.02, "plinth", 1.01);
      slab(r.poly, fh - 0.02, 0.02, ft);
    }
    // Pilotis on a 3 m grid under the raised floor.
    if (h.floor.type === "piers") {
      const fb = boundsOfPts(foot.flatMap((r) => r.poly));
      for (let x = fb.x0 + 0.6; x <= fb.x1 - 0.3; x += 3)
        for (let y = fb.y0 + 0.6; y <= fb.y1 - 0.3; y += 3) {
          const p: Pt = [x, y];
          if (!foot.some((r) => inside(p, r.poly))) continue;
          const [sx, sz] = P(p);
          B.cyl("column", sx, 0, sz, 0.14, fh - 0.3, 14);
        }
    }
    // Steps from the living room's main door when the floor is raised.
    if (fh > 0.35) {
      const liv = h.rooms.find((r) => r.kind === "living");
      const door = h.openings.find((o) => o.room === liv?.id && o.exterior && (o.kind === "glazedDoor" || o.kind === "door"));
      const run = door && h.walls.find((w) => w.id === door.wall);
      if (door && run) {
        const p = pointAlong(run.pts, door.at);
        const n = normalAlong(run, door.at);
        const facing = run.facesRoom ? roomById.get(run.facesRoom) : null;
        const startD = facing ? Math.min(3, facing.area / Math.max(1, run.length)) : 0.15;
        const steps = Math.ceil(fh / 0.17);
        for (let i = 0; i < steps; i++) {
          const y1 = fh - (i * fh) / steps;
          const c0: Pt = [p[0] + n[0] * (startD + i * 0.3 + 0.15), p[1] + n[1] * (startD + i * 0.3 + 0.15)];
          const [sx, sz] = P(c0);
          B.at(sx, 0, sz, Math.atan2(n[1], n[0]), () => B.box(modern ? "gfrc" : "plinth", -0.15, y1 - fh / steps, -0.9, 0.15, y1, 0.9));
        }
      }
    }
    if (h.pool) {
      slab(h.pool, 0.02, 0.1, "terrazzo", 1.08);
      slab(h.pool, 0.04, 0.1, "water");
    }
  });

  /* ---------- coloured room floors for the cut-away ---------- */
  B.in("cut", () => {
    for (const r of h.rooms) if (!isOutdoor(r)) slab(r.poly, levelBase(h, r.level) + 0.004, 0.01, KIND_MAT[r.kind] ?? "roomService", 0.96);
  });

  /* ---------- walls ---------- */
  const edgeOps = (pts: Pt[], ops: WallOpening[] & { s0?: number }[], i: number, sa: number, sb: number, ext: boolean) => {
    void pts;
    void i;
    void ext;
    const out: WallOpening[] = [];
    for (const o of ops as (WallOpening & { center: number })[]) {
      const o0 = o.center - o.w / 2, o1 = o.center + o.w / 2;
      const a = Math.max(sa, o0), c = Math.min(sb, o1);
      if (c - a < 0.05) continue;
      // Walls are drawn from b to a (so the outside is on the right): measure from b.
      out.push({ ...o, at: sb - (a + c) / 2, w: c - a });
    }
    return out;
  };
  const kindOf = (k: string, exterior: boolean, clerestory: boolean): WallOpening["kind"] =>
    k === "window" || k === "sliding" ? "glass" : k === "louvre" ? (modern ? "glass" : "louvre") : k === "glazedDoor" ? "glazedDoor" : k === "vent" ? (clerestory ? "glass" : "vent") : exterior ? "door" : "open";
  const runWithVents = new Set(h.openings.filter((o) => o.kind === "vent").map((o) => o.wall));
  B.in("walls", () => {
    for (const w of h.walls) {
      const ops = h.openings.filter((o) => o.wall === w.id).map((o) => ({ at: 0, center: o.at, w: o.width, sill: o.sill, head: o.head, kind: kindOf(o.kind, true, modern && h.style === "futuristic"), hood: o.hood || undefined }));
      const facing = w.faces === "court" || w.faces === "veranda" || w.faces === "breezeway";
      const mat: MatKey = facing && modern && outer !== "claddingBlack" ? "soffit" : facing && outer === "brick" ? "plaster" : outer;
      let sa = 0;
      for (let i = 1; i < w.pts.length; i++) {
        const a = w.pts[i - 1], c = w.pts[i];
        const l = dist(a, c);
        const sb = sa + l;
        // Outside is on the left of a->c here, so draw from c to a.
        // Only the ends of a run get the corner overlap; joints between facets of a curve get a hairline.
        const last = i === w.pts.length - 1, first = i === 1;
        wall(B, mat, P(c), P(a), levelBase(h, w.level), H, t, edgeOps(w.pts, ops as never, i, sa, sb, true), inner, frame, glassMat, modern, last ? t / 2 : 0.012, first ? t / 2 : 0.012);
        sa = sb;
      }
    }
    for (const iw of h.interior) {
      const ops = h.openings.filter((o) => o.wall === iw.id).map((o) => ({ at: 0, center: o.at, w: o.width, sill: 0, head: o.head, kind: "open" as const }));
      let sa = 0;
      for (let i = 1; i < iw.pts.length; i++) {
        const a = iw.pts[i - 1], c = iw.pts[i];
        const l = dist(a, c);
        const tp = h.partition.thickness, last = i === iw.pts.length - 1, first = i === 1;
        wall(B, inner, P(c), P(a), levelBase(h, iw.level), H, tp, edgeOps(iw.pts, ops as never, i, sa, sa + l, false), inner, frame, glassMat, modern, last ? tp / 2 : 0.012, first ? tp / 2 : 0.012);
        sa += l;
      }
    }
  });

  /* ---------- perforated screens (density follows each wall's sun) ---------- */
  if (h.screens.length) {
    B.in("walls", () => {
      for (const s of h.screens) {
        const w = h.walls.find((x) => x.id === s.wall);
        if (!w) continue;
        const mat: MatKey = s.openness < 0.42 ? "screenDense" : s.openness < 0.58 ? (ctx.cls === "hot-dry" ? "screenWarm" : "screen") : "screenOpen";
        const y0 = levelBase(h, w.level) + 0.15, y1 = levelBase(h, w.level) + H - 0.05;
        for (let i = 1; i < w.pts.length; i++) {
          const a = w.pts[i - 1], c = w.pts[i];
          const n = outward(a, c);
          const off = t / 2 + 0.4;
          const a2: Pt = [a[0] + n[0] * off, a[1] + n[1] * off], c2: Pt = [c[0] + n[0] * off, c[1] + n[1] * off];
          const [ax, az] = P(a2), [bx, bz] = P(c2);
          const L = Math.hypot(bx - ax, bz - az) + 0.04;
          const ang = Math.atan2(bz - az, bx - ax);
          B.at(ax, 0, az, -ang, () => {
            B.box(mat, -0.02, y0, -0.02, L, y1, 0.02);
            B.box("alu", -0.02, y1, -0.04, L, y1 + 0.05, 0.04);
          });
        }
      }
    });
  }

  /* ---------- upper floor ---------- */
  if (h.levels === 2) B.in("upper", () => {
    for (const r of h.rooms.filter((x) => x.level === 1 && x.kind !== "stair")) slab(r.poly, levelBase(h, 1) - 0.25, 0.25, modern ? (fut ? "gfrc" : "alu") : "concreteLight", 1.02);
  });
  // Ceilings over the top floor.
  B.in("roof", () => {
    for (const r of h.rooms.filter((x) => x.level === top && !isOutdoor(x))) slab(r.poly, levelBase(h, top) + H, 0.04, modern ? "soffit" : "trim", 1.01);
  });

  /* ---------- roof shell ---------- */
  B.in("roof", () => {
    const rm = roofMat(h);
    const rows = sh.rows;
    const edge: number[] = [];
    const V = (p: number[], dz = 0) => {
      const [x, z] = P([p[0], p[1]]);
      return [x, p[2] + dz, z];
    };
    // Indexed grids so the shell shades smoothly.
    const grid = (dz: number, up: boolean, mat: MatKey) => {
      const nu = rows[0].length, nv = rows.length;
      const pos = new Float32Array(nu * nv * 3);
      rows.forEach((row, j) => row.forEach((p, i) => pos.set(V(p, dz), (j * nu + i) * 3)));
      const idx: number[] = [];
      for (let j = 0; j < nv - 1; j++)
        for (let i = 0; i < nu - 1; i++) {
          const a = j * nu + i, bq = a + 1, c = a + nu + 1, d = a + nu;
          idx.push(a, bq, c, a, c, d);
        }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      const n = g.attributes.normal as T.BufferAttribute;
      let s = 0;
      for (let i = 0; i < n.count; i++) s += n.getY(i);
      if ((up && s < 0) || (!up && s > 0)) {
        for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
        g.setIndex(idx);
        g.computeVertexNormals();
      }
      B.add(g, mat);
    };
    grid(0, true, rm);
    grid(-thick, false, modern ? "soffit" : "trim");
    const strip = (line: number[][]) => {
      for (let i = 0; i < line.length - 1; i++) {
        const a = V(line[i]), bq = V(line[i + 1]), c = V(line[i + 1], -thick), d = V(line[i], -thick);
        edge.push(...a, ...bq, ...c, ...a, ...c, ...d, ...a, ...c, ...bq, ...a, ...d, ...c);
      }
    };
    strip(rows[0]);
    strip(rows[rows.length - 1]);
    if (!sh.closed) {
      strip(rows.map((r) => r[0]));
      strip(rows.map((r) => r[r.length - 1]));
    }
    const eg = new THREE.BufferGeometry();
    eg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(edge), 3));
    eg.computeVertexNormals();
    B.add(eg, fut ? "gfrc" : modern ? (rm === "seamDark" ? "seamDark" : "gfrc") : "trim");

    // Infill from wall tops up to the roof: glass where the room has high
    // openings (a clerestory), wall elsewhere.
    for (const w of h.walls.filter((x) => x.level === top)) {
      const glassBand = modern && runWithVents.has(w.id);
      for (let i = 1; i < w.pts.length; i++) {
        const a = w.pts[i - 1], c = w.pts[i];
        const za = sh.heightAt(a) - thick - 0.02, zc = sh.heightAt(c) - thick - 0.02;
        const H0 = levelBase(h, top) + H;
        if (za - H0 < 0.06 && zc - H0 < 0.06) continue;
        const [ax, az] = P(a), [bx, bz] = P(c);
        const quad = [ax, H0, az, bx, H0, bz, bx, Math.max(H0, zc), bz, ax, H0, az, bx, Math.max(H0, zc), bz, ax, Math.max(H0, za), az];
        const both = [...quad, ...[0, 2, 1, 3, 5, 4].flatMap((k) => quad.slice(k * 3, k * 3 + 3))];
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(both), 3));
        g.computeVertexNormals();
        B.add(g, glassBand ? "tinted" : w.faces ? (modern ? "soffit" : "plaster") : outer === "brick" ? "plaster" : outer);
        if (glassBand && i % 2 === 0) B.box("alu", ax - 0.025, H0, az - 0.025, ax + 0.025, Math.max(H0, za), az + 0.025);
      }
    }
  });

  /* ---------- columns along the free edges of verandas and breezeways ---------- */
  B.in("walls", () => {
    const enclosedKeys = new Set<string>();
    const k = (p: Pt) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`;
    for (const r of h.rooms) if (!isOutdoor(r)) for (const p of r.poly) enclosedKeys.add(k(p));
    for (const v of h.rooms.filter((r) => (r.kind === "veranda" || r.kind === "breezeway") && r.level === 0)) {
      // Free edges: both ends not on an enclosed room.
      const free: Pt[][] = [];
      let cur: Pt[] = [];
      const p = v.poly;
      for (let i = 0; i <= p.length; i++) {
        const q = p[i % p.length];
        const onRoom = enclosedKeys.has(k(q)) || h.rooms.some((r) => r !== v && isOutdoor(r) && !UNROOFED.has(r.kind) && r.poly.some((x) => k(x) === k(q)));
        if (!onRoom) cur.push(q);
        else {
          if (cur.length > 1) free.push(cur);
          cur = [];
        }
      }
      if (cur.length > 1) free.push(cur);
      for (const line of free) {
        const L = polylineLength(line);
        const n = Math.max(1, Math.round(L / (fut ? 3.6 : 3)));
        for (let i = 0; i <= n; i++) {
          const q = pointAlong(line, (L * i) / n);
          const [sx, sz] = P(q);
          const yTop = sh.heightAt(q) - thick;
          if (fut) B.cyl("column", sx, fh, sz, 0.065, Math.max(0.5, yTop - fh), 12);
          else if (modern) B.cyl("column", sx, fh, sz, 0.08, Math.max(0.5, yTop - fh), 10);
          else B.box("timber", sx - 0.09, fh, sz - 0.09, sx + 0.09, yTop, sz + 0.09);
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
      const [tx, tz] = P([h.tank!.x, h.tank!.y]);
      B.cyl(modern ? "stepping" : "concrete", tx, 0, tz, r + 0.2, 0.25, 28);
      if (modern) {
        B.cyl("tankBlack", tx, 0.25, tz, r - 0.02, ht, 28);
        const slats = Math.round((2 * Math.PI * r) / 0.14);
        for (let i = 0; i < slats; i++) {
          const a = (i / slats) * Math.PI * 2;
          B.at(tx + Math.cos(a) * r, 0.25, tz + Math.sin(a) * r, -a, () => B.box("soffit", -0.03, 0, -0.045, 0.03, ht, 0.045));
        }
        B.cyl("gfrc", tx, 0.25 + ht, tz, r + 0.06, 0.08, 28);
      } else B.cyl(L >= 10000 ? "plasterGrey" : "tank", tx, 0.25, tz, r, ht, 24);
    });
  }

  const layers = B.build();
  for (const [kk, g] of Object.entries(layers)) {
    g.name = kk;
    group.add(g);
  }

  /* ---------- planting ---------- */
  const veg = new THREE.Group();
  veg.name = "veg";
  const bbAll = boundsOfPts(sh.outline);
  const places = (pts: Pt[], s = 1): Place[] => pts.map((p, i) => ({ x: P(p)[0], y: 0, z: P(p)[1], ry: i * 1.7, s }));
  let eqDir: Pt = [Math.sin((h.eqAz * Math.PI) / 180), -Math.cos((h.eqAz * Math.PI) / 180)];
  const courtRoom = h.rooms.find((r) => r.kind === "court");
  if (courtRoom) {
    const allP = h.rooms.filter((r) => !isOutdoor(r)).flatMap((r) => r.poly);
    const hc: Pt = [allP.reduce((s2, q) => s2 + q[0], 0) / allP.length, allP.reduce((s2, q) => s2 + q[1], 0) / allP.length];
    const cc = centroid(courtRoom.poly);
    const dd = dist(hc, cc);
    if (dd > 0.3) eqDir = [(cc[0] - hc[0]) / dd, (cc[1] - hc[1]) / dd];
  }
  const mid: Pt = [(bbAll.x0 + bbAll.x1) / 2, (bbAll.y0 + bbAll.y1) / 2];
  const ext = Math.max(bbAll.x1 - bbAll.x0, bbAll.y1 - bbAll.y0) / 2;
  const behind: Pt = [mid[0] - eqDir[0] * (ext + 4), mid[1] - eqDir[1] * (ext + 4)];
  if (h.westShade.trees) veg.add(scatter(THREE, lib, treeParts(THREE, 11, 7.5, 3.2), places([[bbAll.x0 - 4, mid[1] - 2], [bbAll.x0 - 4.5, mid[1] + 3]])));
  if (ctx.cls === "cold") veg.add(scatter(THREE, lib, blobTreeParts(THREE, 5), places([[behind[0] + 5, behind[1]], [behind[0] - 6, behind[1] + 1], [bbAll.x0 - 7, mid[1]]], 0.9)));
  else veg.add(scatter(THREE, lib, treeParts(THREE, 12, 7, 3), places([[behind[0] + 4, behind[1]], [behind[0] - 5, behind[1]]])));
  const court = h.rooms.find((r) => r.kind === "court");
  if (court) {
    const cc = centroid(court.poly);
    veg.add(scatter(THREE, lib, frangiParts(THREE, 3, 3.6), places([lerp(cc, court.poly[0], 0.55)], 0.7)));
  }
  const rr = rng(17);
  const shrubs: Pt[] = [];
  const front: Pt = [mid[0] + eqDir[0] * (ext + 1.6), mid[1] + eqDir[1] * (ext + 1.6)];
  const side: Pt = [-eqDir[1], eqDir[0]];
  for (let s = -ext; s <= ext; s += modern ? 1.1 : 2.6) {
    if (Math.abs(s) < 1.2) continue;
    if (modern && rr() < 0.25) continue;
    shrubs.push([front[0] + side[0] * s + (rr() - 0.5) * 0.5, front[1] + side[1] * s + (rr() - 0.5) * 0.5]);
  }
  veg.add(scatter(THREE, lib, shrubParts(THREE, 7, 0.6), places(shrubs, 0.9)));
  if (modern) {
    const tufts: Pt[] = [];
    for (let i = 0; i < 280; i++) {
      const p: Pt = [bbAll.x0 - 10 + rr() * (bbAll.x1 - bbAll.x0 + 20), bbAll.y0 - 10 + rr() * (bbAll.y1 - bbAll.y0 + 20)];
      if (p[0] > bbAll.x0 - 2.4 && p[0] < bbAll.x1 + 2.4 && p[1] > bbAll.y0 - 2.4 && p[1] < bbAll.y1 + 2.4) continue;
      tufts.push(p);
    }
    veg.add(scatter(THREE, lib, tuftParts(THREE, 3, 0.45), places(tufts), false));
  }
  group.add(veg);

  const radius = Math.hypot(bbAll.x1 - bbAll.x0, bbAll.y1 - bbAll.y0) / 2 + 2;
  const height = sh.H0 + sh.rise;
  return { group, radius, height };
}

function normalAlong(run: WallRun, s: number): Pt {
  let acc = 0;
  for (let i = 1; i < run.pts.length; i++) {
    const l = dist(run.pts[i - 1], run.pts[i]);
    if (acc + l >= s - 1e-6) return outward(run.pts[i - 1], run.pts[i]);
    acc += l;
  }
  return outward(run.pts[run.pts.length - 2], run.pts[run.pts.length - 1]);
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

export type { Room };
