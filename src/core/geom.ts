// Plan geometry: points, polylines, spines and bands.
//
// Every Ofie plan is built from one or more "bands" laid along a "spine": a
// straight, bent, curved or closed centre line. A room is a span [s0, s1]
// along the spine between two offsets [t0, t1] across it. Straight and
// bent spines give rectangular and L or U plans; arcs, S-curves and ellipses
// give curved plans. Because every room samples the spine at the same
// global set of points, rooms that touch share exactly the same edges,
// which is how walls are found (house.ts).
//
// Plan coordinates: metres, x east, y SOUTH (so a plan drawn with y down has
// north at the top). Azimuths are degrees clockwise from north.

export type Pt = [number, number];

export const add = (a: Pt, b: Pt): Pt => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Pt, k: number): Pt => [a[0] * k, a[1] * k];
export const len = (a: Pt) => Math.hypot(a[0], a[1]);
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
export const r3 = (x: number) => Math.round(x * 1000) / 1000;
export const key = (p: Pt) => `${r3(p[0]).toFixed(3)},${r3(p[1]).toFixed(3)}`;

export function rotate(p: Pt, deg: number, about: Pt = [0, 0]): Pt {
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  const x = p[0] - about[0], y = p[1] - about[1];
  // Positive deg turns clockwise as seen on a north-up plan (x east, y south).
  return [about[0] + x * c - y * s, about[1] + x * s + y * c];
}

/** Shoelace area, signed. Positive means "clockwise on a north-up drawing". */
export function signedArea(p: Pt[]) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}
export const area = (p: Pt[]) => Math.abs(signedArea(p));
export const orient = (p: Pt[]) => (signedArea(p) < 0 ? [...p].reverse() : p);

export function centroid(p: Pt[]): Pt {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length];
    const f = x0 * y1 - x1 * y0;
    a += f;
    cx += (x0 + x1) * f;
    cy += (y0 + y1) * f;
  }
  if (Math.abs(a) < 1e-9) return p.reduce<Pt>((s, q) => [s[0] + q[0] / p.length, s[1] + q[1] / p.length], [0, 0]);
  return [cx / (3 * a), cy / (3 * a)];
}

/** Outward unit normal of edge a->b of a positively oriented polygon. */
export function outward(a: Pt, b: Pt): Pt {
  const d = sub(b, a), l = len(d) || 1;
  return [d[1] / l, -d[0] / l];
}

/** Azimuth (deg from north, clockwise) of a plan direction. North is -y. */
export const azimuthOf = (n: Pt) => ((Math.atan2(n[0], -n[1]) * 180) / Math.PI + 360) % 360;
/** Plan direction of an azimuth. */
export const dirOf = (az: number): Pt => [Math.sin((az * Math.PI) / 180), -Math.cos((az * Math.PI) / 180)];
/** Smallest angle between two azimuths, 0-180. */
export const angDiff = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

export function polylineLength(p: Pt[]) {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]);
  return s;
}

/** Point at arclength s along a polyline (clamped). */
export function pointAlong(p: Pt[], s: number): Pt {
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    const l = dist(p[i - 1], p[i]);
    if (acc + l >= s - 1e-9) return lerp(p[i - 1], p[i], l ? (s - acc) / l : 0);
    acc += l;
  }
  return p[p.length - 1];
}

/** Sub-polyline between arclengths s0 and s1. */
export function slice(p: Pt[], s0: number, s1: number): Pt[] {
  const out: Pt[] = [pointAlong(p, s0)];
  let acc = 0;
  for (let i = 1; i < p.length; i++) {
    acc += dist(p[i - 1], p[i]);
    if (acc > s0 + 1e-6 && acc < s1 - 1e-6) out.push(p[i]);
  }
  out.push(pointAlong(p, s1));
  return out;
}

/* ---------------- spines ---------------- */

export type Spine = {
  pts: Pt[];
  closed: boolean;
  /** Cumulative arclength at each point. */
  cum: number[];
  length: number;
};

export function makeSpine(pts: Pt[], closed = false): Spine {
  const p = closed ? [...pts, pts[0]] : pts;
  const cum = [0];
  for (let i = 1; i < p.length; i++) cum.push(cum[i - 1] + dist(p[i - 1], p[i]));
  return { pts: p, closed, cum, length: cum[cum.length - 1] };
}

/** Circular arc from angle a0 to a1 (radians, measured on the plan: 0 = east, positive towards south). */
export function arcPts(c: Pt, R: number, a0: number, a1: number, step = 0.4): Pt[] {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * R) / step));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)] as Pt;
  });
}

export function ellipsePts(c: Pt, A: number, B: number, n = 72): Pt[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [c[0] + A * Math.cos(a), c[1] + B * Math.sin(a)] as Pt;
  });
}

/** Index of the spine segment holding arclength s, and the local fraction. */
function locate(sp: Spine, s: number) {
  const L = sp.length;
  let ss = sp.closed ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
  if (sp.closed && Math.abs(ss - L) < 1e-9) ss = 0;
  let i = 1;
  while (i < sp.cum.length - 1 && sp.cum[i] < ss - 1e-9) i++;
  const l = sp.cum[i] - sp.cum[i - 1];
  return { i, f: l > 0 ? (ss - sp.cum[i - 1]) / l : 0, ss };
}

function segNormal(sp: Spine, i: number): Pt {
  const a = sp.pts[i - 1], b = sp.pts[i];
  const d = sub(b, a), l = len(d) || 1;
  return [-d[1] / l, d[0] / l];
}

/** Offset point at arclength s, distance t to the spine's left (mitred at vertices). */
export function offsetAt(sp: Spine, s: number, t: number): Pt {
  const { i, f } = locate(sp, s);
  const a = sp.pts[i - 1], b = sp.pts[i];
  const p = lerp(a, b, f);
  const n = segNormal(sp, i);
  const atStart = f < 1e-6, atEnd = f > 1 - 1e-6;
  let m: Pt = n;
  if (atStart || atEnd) {
    const j = atStart ? i - 1 : i + 1; // neighbouring segment index
    const has = sp.closed ? true : j >= 1 && j <= sp.pts.length - 1;
    if (has) {
      const jj = sp.closed ? ((j - 1 + (sp.pts.length - 1)) % (sp.pts.length - 1)) + 1 : j;
      const n2 = segNormal(sp, jj);
      const avg = add(n, n2);
      const l = len(avg);
      if (l > 1e-6) {
        const u = mul(avg, 1 / l);
        const cos = u[0] * n[0] + u[1] * n[1];
        m = mul(u, 1 / Math.max(0.35, cos));
      }
    }
  }
  return add(p, mul(m, t));
}

/** Tangent direction at s. */
export function tangentAt(sp: Spine, s: number): Pt {
  const { i } = locate(sp, s);
  const d = sub(sp.pts[i], sp.pts[i - 1]);
  return mul(d, 1 / (len(d) || 1));
}

/** Arclengths of the spine's own vertices. */
export const vertexS = (sp: Spine) => (sp.closed ? sp.cum.slice(0, -1) : sp.cum.slice());

/** A band polygon: span [s0, s1] along the spine, between offsets t0 < t1.
 *  `samples` must hold every arclength at which any room in the plan has a
 *  corner, so neighbouring rooms share identical edges. */
export function bandPoly(sp: Spine, s0: number, s1: number, t0: number, t1: number, samples: number[]): Pt[] {
  const inside = samples.filter((s) => s > s0 + 1e-6 && s < s1 - 1e-6).sort((a, b) => a - b);
  const ss = [s0, ...inside, s1];
  const a = ss.map((s) => offsetAt(sp, s, t0));
  const b = ss.map((s) => offsetAt(sp, s, t1)).reverse();
  return orient(dedupe([...a, ...b]));
}

/** Closed band (whole ring) offset curve at t, through all samples. */
export function ringCurve(sp: Spine, t: number, samples: number[]): Pt[] {
  const ss = [...new Set(samples.map((s) => r3(((s % sp.length) + sp.length) % sp.length)))].sort((a, b) => a - b);
  return orient(ss.map((s) => offsetAt(sp, s, t)));
}

export function dedupe(p: Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const q of p) if (!out.length || dist(out[out.length - 1], q) > 1e-4) out.push(q);
  if (out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-4) out.pop();
  return out;
}

export function boundsOfPts(ps: Pt[]) {
  return {
    x0: Math.min(...ps.map((p) => p[0])),
    y0: Math.min(...ps.map((p) => p[1])),
    x1: Math.max(...ps.map((p) => p[0])),
    y1: Math.max(...ps.map((p) => p[1])),
  };
}

/** Point in polygon (even-odd). */
export function inside(p: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
