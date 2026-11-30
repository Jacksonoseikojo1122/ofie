// Roof surface from the plan form. One function makes the roof for every
// style: a grid laid along the spine (u) and across it (v), with heights from
// a profile. Futuristic roofs curve and flow down at the ends; contemporary
// and simple roofs use straight pitches. The eave on each side follows the
// sun analysis: at every point along the spine, the overhang is the depth
// that compass direction needs (house.roof.eaveByAz), less any veranda that
// already shades that side. The same grid feeds the 3D view, the plan
// outline, the roof area in the materials list and the rain catchment.

import { type Pt, makeSpine, offsetAt, tangentAt, add, mul, azimuthOf, centroid, signedArea, dist, vertexS } from "./geom.ts";
import { type HouseModel, eaveAt, levelBase } from "./house.ts";

export type Shell = {
  /** rows[v][u] = [x, y, z] */
  rows: [number, number, number][][];
  closed: boolean;
  outline: Pt[];
  planArea: number;
  surfaceArea: number;
  H0: number;
  rise: number;
  heightAt: (p: Pt) => number;
};

const cache = new WeakMap<object, Shell>();

const smooth = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

export function shellOf(h: HouseModel): Shell {
  const hit = cache.get(h.form);
  if (hit && hit.H0 === levelBase(h, (h.levels - 1) as 0 | 1) + h.ceilingHeight) return hit;
  const s = h.form.closed ? ringShell(h) : openShell(h);
  cache.set(h.form, s);
  return s;
}

function openShell(h: HouseModel): Shell {
  const f = h.form;
  const sp = makeSpine(f.spine, false);
  const fut = h.style === "futuristic";
  const H0 = levelBase(h, (h.levels - 1) as 0 | 1) + h.ceilingHeight;
  const tn = Math.tan((h.roof.pitch * Math.PI) / 180);
  const flat = h.roof.form === "flat" || h.roof.profile === "plate";
  // Ends: futuristic shells flow down to the ground; others stop at the eave.
  const tStart = tangentAt(sp, 0), tEnd = tangentAt(sp, sp.length);
  const endEave = (dir: Pt) => eaveAt(h.roof, azimuthOf(dir));
  const e0 = fut ? 2.6 : Math.max(0.3, endEave(mul(tStart, -1)));
  const e1 = fut ? 2.6 : Math.max(0.3, endEave(tEnd));
  const pt = (u: number, t: number): Pt => {
    if (u < 0) return add(offsetAt(sp, 0, t), mul(tStart, u));
    if (u > sp.length) return add(offsetAt(sp, sp.length, t), mul(tEnd, u - sp.length));
    return offsetAt(sp, u, t);
  };
  const normalAt = (u: number): Pt => {
    const tg = tangentAt(sp, Math.max(0, Math.min(sp.length, u)));
    return [-tg[1], tg[0]];
  };
  // Overhang either side, less any veranda/gallery band already there.
  const ov = (u: number, side: 1 | -1) => {
    const n = mul(normalAt(u), side);
    const band = side === 1 ? f.t1 - f.r1 : f.r0 - f.t0;
    return Math.max(0.3, eaveAt(h.roof, azimuthOf(n)) - band);
  };
  const us: number[] = [];
  const step = fut ? 0.5 : 1e9;
  for (let u = -e0; u < 0; u += Math.min(0.5, e0 / 3)) us.push(u);
  const vs = vertexS(sp);
  for (let u = 0; u <= sp.length + 1e-6; u += Math.min(step, sp.length)) us.push(u);
  for (const v of vs) us.push(v);
  for (let u = sp.length + Math.min(0.5, e1 / 3); u <= sp.length + e1 + 1e-6; u += Math.min(0.5, e1 / 3)) us.push(u);
  us.push(sp.length + e1, -e0);
  const U = [...new Set(us.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
  const NV = fut ? 14 : flat ? 1 : h.roof.profile === "crest" || h.roof.profile === "valley" ? 2 : 1;
  // Which side the roof rises to (scoop): the side whose normal faces highAz.
  const nMid = normalAt(sp.length / 2);
  const azPlus = azimuthOf(nMid);
  const plusHigh = Math.cos(((azPlus - h.roof.highAz) * Math.PI) / 180) >= 0;
  const rows: [number, number, number][][] = [];
  for (let j = 0; j <= NV; j++) {
    const w = j / NV;
    const row: [number, number, number][] = [];
    for (const u of U) {
      const lo = f.t0 - ov(u, -1), hi = f.t1 + ov(u, 1);
      const t = lo + (hi - lo) * w;
      const W = hi - lo;
      // Position of the wall lines in this cross-section.
      const wLo = (f.r0 - lo) / W, wHi = (f.r1 - lo) / W;
      let z = H0;
      const prof = h.roof.profile;
      if (flat) z = H0 + 0.1;
      else if (prof === "valley") {
        const mid = (wLo + wHi) / 2;
        z = H0 + 0.45 + tn * Math.abs(w - mid) * W * (fut ? 0.9 + 0.35 * Math.sin(Math.PI * w) : 1);
      } else if (prof === "crest" && !fut) {
        const ridge = (wLo + wHi) / 2;
        z = H0 + tn * (Math.min(w - wLo, wHi - w) + 0) * W;
        if (w < wLo || w > wHi) z = H0 - tn * Math.min(Math.abs(w - wLo), Math.abs(w - wHi)) * W;
        void ridge;
      } else {
        // Scoop: rises towards the high side. Futuristic: an S-curve with a lifted, curling tip.
        const x = plusHigh ? w : 1 - w;
        const x0 = plusHigh ? wLo : 1 - wHi;
        const lin = (q: number) => q * W * tn;
        const curve = (q: number) => W * tn * ((1 - Math.cos(Math.PI * q)) / 2 + 0.55 * Math.pow(Math.sin(Math.PI * q), 2) + 0.2 * Math.sin(Math.PI * q));
        z = fut ? H0 + curve(x) - curve(x0) : H0 + lin(x) - lin(x0);
      }
      // Futuristic ends sweep down towards the ground at the outer edges, so
      // the corners reach the ground like legs while the middle of each end stays open.
      if (fut) {
        const out = u < 0 ? -u / e0 : u > sp.length ? (u - sp.length) / e1 : 0;
        if (out > 0) {
          const edgeW = Math.pow(Math.abs(w - 0.5) * 2, 1.6);
          z = z + (0.3 - z) * smooth(out) * edgeW;
        }
      }
      const p = pt(u, t);
      row.push([p[0], p[1], z]);
    }
    rows.push(row);
  }
  return finishShell(rows, false, H0);
}

function ringShell(h: HouseModel): Shell {
  const f = h.form;
  const sp = makeSpine(f.spine, true);
  const H0 = levelBase(h, (h.levels - 1) as 0 | 1) + h.ceilingHeight;
  const c = centroid(f.spine);
  const tn = Math.tan((h.roof.pitch * Math.PI) / 180);
  const us = vertexS(sp);
  const NV = 12;
  const rows: [number, number, number][][] = [];
  const R = Math.max(...f.spine.map((p) => dist(p, c)));
  const rise = tn * R * 0.5;
  for (let j = 0; j <= NV; j++) {
    const v = j / NV;
    const row: [number, number, number][] = [];
    for (const u of us) {
      const tg = tangentAt(sp, u);
      // Which way is out depends on how the ring was drawn (it may be mirrored).
      const sign = dist(offsetAt(sp, u, 0.5), c) > dist(offsetAt(sp, u, 0), c) ? 1 : -1;
      const out: Pt = [-tg[1] * sign, tg[0] * sign];
      const eave = Math.max(0.3, eaveAt(h.roof, azimuthOf(out)));
      const edge = offsetAt(sp, u, sign * eave);
      const p: Pt = [edge[0] + (c[0] - edge[0]) * v, edge[1] + (c[1] - edge[1]) * v];
      const d0 = dist(edge, c) || 1;
      const vWall = eave / d0;
      const dome = (q: number) => 1 - Math.pow(1 - Math.max(0, q), 2);
      const z = H0 + rise * (dome(v) - dome(vWall)) + (v < vWall ? -0.2 * (vWall - v) / vWall : 0);
      row.push([p[0], p[1], z]);
    }
    row.push(row[0]);
    rows.push(row);
  }
  return finishShell(rows, true, H0);
}

function finishShell(rows: [number, number, number][][], closed: boolean, H0: number): Shell {
  const first = rows[0], last = rows[rows.length - 1];
  const outline: Pt[] = closed
    ? first.slice(0, -1).map(([x, y]) => [x, y] as Pt)
    : [...first.map(([x, y]) => [x, y] as Pt), ...rows.map((r) => r[r.length - 1]).map(([x, y]) => [x, y] as Pt), ...[...last].reverse().map(([x, y]) => [x, y] as Pt), ...[...rows].reverse().map((r) => r[0]).map(([x, y]) => [x, y] as Pt)];
  const planArea = Math.abs(signedArea(outline));
  let surfaceArea = 0, top = -Infinity;
  for (let j = 0; j < rows.length - 1; j++)
    for (let i = 0; i < rows[j].length - 1; i++) {
      const a = rows[j][i], b = rows[j][i + 1], c = rows[j + 1][i], d = rows[j + 1][i + 1];
      surfaceArea += tri(a, b, d) + tri(a, d, c);
    }
  for (const r of rows) for (const p of r) top = Math.max(top, p[2]);
  const pts = rows.flat();
  const heightAt = (q: Pt) => {
    let best = Infinity, z = H0;
    for (const p of pts) {
      const dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2;
      if (dd < best) {
        best = dd;
        z = p[2];
      }
    }
    return z;
  };
  return { rows, closed, outline, planArea, surfaceArea, H0, rise: Math.max(0.3, top - H0), heightAt };
}

function tri(a: number[], b: number[], c: number[]) {
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
}
