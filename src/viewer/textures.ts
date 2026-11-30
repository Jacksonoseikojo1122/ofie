// Adapted from the portfolio scene code (Jackson Kojo Osei).
// Procedural textures painted on <canvas> at runtime, so the scenes need no
// image downloads. Every texture tiles seamlessly (noise lattices wrap), and
// each one is generated once and cached for the life of the stage.
import type * as T from "three";
import type { Three } from "./stage";

/* ---------- tileable noise ---------- */

function hash(x: number, y: number, seed: number) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x: number, y: number, period: number, seed: number, periodY = period) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const w = (i: number, p: number) => ((i % p) + p) % p;
  const x0 = w(xi, period), x1 = w(xi + 1, period), y0 = w(yi, periodY), y1 = w(yi + 1, periodY);
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(x0, y0, seed), b = hash(x1, y0, seed), c = hash(x0, y1, seed), d = hash(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise in [0,1], tileable over the unit square. */
export function fbm(u: number, v: number, period: number, octaves: number, seed: number) {
  let sum = 0, amp = 0.5, norm = 0, p = period;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise(u * p, v * p, p, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

/** Anisotropic fractal noise: different lattice periods across and along. */
export function fbm2(u: number, v: number, px: number, py: number, octaves: number, seed: number) {
  let sum = 0, amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++) {
    const f = 1 << o;
    sum += amp * vnoise(u * px * f, v * py * f, px * f, seed + o * 17, py * f);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

/** Seeded random generator for deterministic layouts. */
export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- canvas helpers ---------- */

function canvas(w: number, h = w) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return { c, g: c.getContext("2d")! };
}

const clamp255 = (n: number) => (n < 0 ? 0 : n > 255 ? 255 : n);

function paint(w: number, h: number, fn: (u: number, v: number, o: number[]) => void) {
  const { c, g } = canvas(w, h);
  const img = g.createImageData(w, h);
  const d = img.data;
  const o = [0, 0, 0, 255];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      o[3] = 255;
      fn(x / w, y / h, o);
      const i = (y * w + x) * 4;
      d[i] = clamp255(o[0]);
      d[i + 1] = clamp255(o[1]);
      d[i + 2] = clamp255(o[2]);
      d[i + 3] = clamp255(o[3]);
    }
  }
  g.putImageData(img, 0, 0);
  return { c, g };
}

/** Draw something so it wraps across the canvas edges (keeps tiling seamless). */
function wrap(size: number, x: number, y: number, r: number, draw: (x: number, y: number) => void) {
  for (const dx of [-size, 0, size])
    for (const dy of [-size, 0, size]) {
      const px = x + dx, py = y + dy;
      if (px + r < 0 || px - r > size || py + r < 0 || py - r > size) continue;
      draw(px, py);
    }
}

/* ---------- generators ---------- */

type Gen = () => HTMLCanvasElement;

function grass(base: [number, number, number], seed: number): Gen {
  return () => {
    const S = 512;
    const { c, g } = paint(S, S, (u, v, o) => {
      const n = fbm(u, v, 6, 5, seed);
      const m = fbm(u, v, 32, 3, seed + 9);
      const dry = Math.max(0, fbm(u, v, 3, 3, seed + 3) - 0.55) * 2.2;
      o[0] = base[0] + (n - 0.5) * 50 + (m - 0.5) * 30 + dry * 55;
      o[1] = base[1] + (n - 0.5) * 55 + (m - 0.5) * 34 + dry * 25;
      o[2] = base[2] + (n - 0.5) * 20 + (m - 0.5) * 12 + dry * 10;
    });
    const r = rng(seed);
    for (let i = 0; i < 14000; i++) {
      const x = r() * S, y = r() * S, a = r() * Math.PI * 2, l = 2 + r() * 6;
      const light = r() > 0.5;
      g.strokeStyle = light
        ? `rgba(${base[0] + 50},${base[1] + 60},${base[2] + 20},0.35)`
        : `rgba(${base[0] - 30},${base[1] - 30},${base[2] - 15},0.35)`;
      g.lineWidth = 1;
      wrap(S, x, y, l, (px, py) => {
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
        g.stroke();
      });
    }
    return c;
  };
}

const sand: Gen = () => {
  const S = 512;
  const { c } = paint(S, S, (u, v, o) => {
    const n = fbm(u, v, 5, 5, 21);
    const ripple = Math.sin((v * 22 + fbm(u, v, 4, 3, 22) * 3) * Math.PI * 2) * 0.5 + 0.5;
    const grain = hash((u * S) | 0, (v * S) | 0, 23);
    const k = (n - 0.5) * 34 + ripple * 8 + (grain - 0.5) * 26;
    o[0] = 214 + k;
    o[1] = 194 + k * 0.95;
    o[2] = 156 + k * 0.8;
  });
  return c;
};

const soil: Gen = () => {
  const S = 512;
  const { c, g } = paint(S, S, (u, v, o) => {
    const n = fbm(u, v, 6, 5, 31);
    const m = fbm(u, v, 24, 3, 32);
    const grain = hash((u * S) | 0, (v * S) | 0, 33);
    o[0] = 152 + (n - 0.5) * 50 + (m - 0.5) * 20 + (grain - 0.5) * 24;
    o[1] = 88 + (n - 0.5) * 30 + (m - 0.5) * 14 + (grain - 0.5) * 16;
    o[2] = 56 + (n - 0.5) * 20 + (grain - 0.5) * 12;
  });
  const r = rng(34);
  for (let i = 0; i < 900; i++) {
    const x = r() * S, y = r() * S, rad = 0.8 + r() * 2.2, l = 90 + r() * 80;
    g.fillStyle = `rgba(${l + 40},${l},${l - 30},0.6)`;
    wrap(S, x, y, rad, (px, py) => {
      g.beginPath();
      g.ellipse(px, py, rad, rad * 0.7, r() * 3, 0, Math.PI * 2);
      g.fill();
    });
  }
  return c;
};

const plaster: Gen = () => {
  const S = 512;
  const { c } = paint(S, S, (u, v, o) => {
    const n = fbm(u, v, 4, 5, 41);
    const fine = fbm(u, v, 64, 2, 42);
    const streak = fbm2(u, v, 48, 4, 2, 43); // faint vertical weathering
    const k = 236 + (n - 0.5) * 14 + (fine - 0.5) * 12 - Math.max(0, streak - 0.6) * 16;
    o[0] = k;
    o[1] = k;
    o[2] = k - 2;
  });
  return c;
};

const concrete: Gen = () => {
  const S = 512;
  const { c, g } = paint(S, S, (u, v, o) => {
    const n = fbm(u, v, 5, 5, 51);
    const fine = fbm(u, v, 80, 2, 52);
    const k = 196 + (n - 0.5) * 34 + (fine - 0.5) * 16;
    o[0] = k;
    o[1] = k - 1;
    o[2] = k - 4;
  });
  const r = rng(53);
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = `rgba(70,70,68,${0.25 + r() * 0.3})`;
    g.fillRect(r() * S, r() * S, 1 + r() * 1.5, 1 + r() * 1.5);
  }
  // board-form joints
  g.fillStyle = "rgba(90,88,84,0.18)";
  for (let y = 0; y < S; y += S / 4) g.fillRect(0, y, S, 2);
  return c;
};

function timber(base: [number, number, number], seed: number, planks: number, vertical = false): Gen {
  return () => {
    const S = 512;
    const r = rng(seed);
    const tone = Array.from({ length: planks }, () => 0.85 + r() * 0.3);
    const joint = Array.from({ length: planks }, () => r());
    const { c } = paint(S, S, (u0, v0, o) => {
      const u = vertical ? v0 : u0;
      const v = vertical ? u0 : v0;
      const row = Math.min(planks - 1, Math.floor(v * planks));
      const inRow = v * planks - row;
      const warp = fbm(u, v, 4, 3, seed + row) * 4;
      const grain = Math.sin((v * planks * 9 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const fine = fbm(u, v, 128, 2, seed + 7);
      const knot = Math.max(0, fbm(u, v, 12, 2, seed + 5) - 0.72) * 3;
      let k = tone[row] * (0.82 + grain * 0.14 + (fine - 0.5) * 0.12 - knot * 0.25);
      const edge = Math.min(inRow, 1 - inRow) * S / planks;
      const ju = Math.abs(u - joint[row]) * S;
      if (edge < 1.5 || ju < 1.2) k *= 0.45;
      o[0] = base[0] * k;
      o[1] = base[1] * k;
      o[2] = base[2] * k;
    });
    return c;
  };
}

const paving: Gen = () => {
  const S = 512;
  const N = 4;
  const { c } = paint(S, S, (u, v, o) => {
    const cx = Math.floor(u * N), cy = Math.floor(v * N);
    const fx = u * N - cx, fy = v * N - cy;
    const t = 0.88 + hash(cx, cy, 61) * 0.2;
    const n = fbm(u, v, 16, 4, 62);
    const edge = Math.min(fx, 1 - fx, fy, 1 - fy) * (S / N);
    let k = (196 + (n - 0.5) * 40) * t;
    if (edge < 3) k = 120 + n * 30;
    else if (edge < 5) k *= 0.9;
    o[0] = k;
    o[1] = k * 0.97;
    o[2] = k * 0.92;
  });
  return c;
};

const stone: Gen = () => {
  const S = 512;
  const { c, g } = canvas(S);
  g.fillStyle = "#5d5850";
  g.fillRect(0, 0, S, S);
  const r = rng(81);
  let y = 0;
  while (y < S) {
    const h = y + 70 > S ? S - y : 38 + r() * 30;
    let x = -r() * 60;
    while (x < S) {
      const w = 50 + r() * 90;
      const l = 120 + r() * 50;
      g.fillStyle = `rgb(${l + 12},${l + 4},${l - 8})`;
      g.beginPath();
      g.roundRect(x + 3, y + 3, w - 6, h - 6, 6);
      g.fill();
      x += w;
    }
    y += h;
  }
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const p = i / 4;
    const k = (fbm((p % S) / S, Math.floor(p / S) / S, 24, 3, 82) - 0.5) * 40;
    img.data[i] += k;
    img.data[i + 1] += k;
    img.data[i + 2] += k;
  }
  g.putImageData(img, 0, 0);
  return c;
};

const bark: Gen = () => {
  const S = 256;
  const { c } = paint(S, S, (u, v, o) => {
    const n = fbm2(u, v, 24, 3, 4, 131);
    const m = fbm(u, v, 8, 3, 132);
    const k = 0.55 + n * 0.6 + (m - 0.5) * 0.2;
    o[0] = 112 * k;
    o[1] = 98 * k;
    o[2] = 84 * k;
  });
  return c;
};

function leaves(seed: number, flowers: boolean): Gen {
  return () => {
    const S = 512;
    const { c, g } = canvas(S);
    const r = rng(seed);
    const n = flowers ? 26 : 70;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const d = Math.sqrt(r()) * S * (flowers ? 0.3 : 0.36);
      const x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d;
      const len = flowers ? 80 + r() * 60 : 34 + r() * 26;
      const wid = len * (flowers ? 0.28 : 0.42);
      const rot = flowers ? a + (r() - 0.5) * 0.8 : r() * Math.PI * 2;
      const l = r();
      g.save();
      g.translate(x, y);
      g.rotate(rot);
      g.fillStyle = `rgb(${34 + l * 40},${74 + l * 60},${26 + l * 22})`;
      g.beginPath();
      g.moveTo(0, 0);
      g.bezierCurveTo(len * 0.3, -wid, len * 0.8, -wid * 0.6, len, 0);
      g.bezierCurveTo(len * 0.8, wid * 0.6, len * 0.3, wid, 0, 0);
      g.fill();
      g.strokeStyle = `rgba(${150 + l * 40},${170 + l * 40},${90},0.5)`;
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(2, 0);
      g.lineTo(len * 0.95, 0);
      g.stroke();
      g.restore();
    }
    if (flowers) {
      for (let i = 0; i < 9; i++) {
        const a = r() * Math.PI * 2, d = r() * S * 0.12;
        const cx = S / 2 + Math.cos(a) * d, cy = S / 2 + Math.sin(a) * d;
        for (let p = 0; p < 5; p++) {
          const pa = (p / 5) * Math.PI * 2 + r() * 0.2;
          g.save();
          g.translate(cx, cy);
          g.rotate(pa);
          g.fillStyle = "#fbf6ea";
          g.beginPath();
          g.ellipse(12, 0, 13, 7, 0.4, 0, Math.PI * 2);
          g.fill();
          g.restore();
        }
        g.fillStyle = "#f2c64a";
        g.beginPath();
        g.arc(cx, cy, 6, 0, Math.PI * 2);
        g.fill();
      }
    }
    return c;
  };
}

/** Perforated skin whose openings shrink from left (shaded side, open) to
 *  right (sun-facing side, nearly solid). Not tiled: one patch per surface. */
/** Corrugated metal sheet: soft light-dark bands, 8 corrugations per tile (one tile = 0.6 m). */
const corrugated: Gen = () => {
  const S = 256;
  const { c } = paint(S, S, (u, v, o) => {
    const wave = Math.sin(u * Math.PI * 2 * 8);
    const n = fbm(u, v, 8, 3, 301);
    const k = 200 + wave * 38 + (n - 0.5) * 18;
    o[0] = k; o[1] = k; o[2] = k + 4;
  });
  return c;
};

/** Concrete roof tiles: courses with a shadowed lower lip. One tile = 1.2 m. */
const roofTiles: Gen = () => {
  const S = 256;
  const { c } = paint(S, S, (u, v, o) => {
    const rows = 4, cols = 4;
    const rv = (v * rows) % 1;
    const row = Math.floor(v * rows);
    const cu = (u * cols + (row % 2) * 0.5) % 1;
    const n = fbm(u, v, 16, 3, 302);
    let k = 0.75 + (n - 0.5) * 0.25;
    k *= 0.8 + 0.2 * Math.sin(cu * Math.PI);
    if (rv > 0.86) k *= 0.55;
    o[0] = 120 * k; o[1] = 96 * k; o[2] = 86 * k;
  });
  return c;
};

/** Fired brick in stretcher bond. One tile = 0.9 m. */
const brick: Gen = () => {
  const S = 256;
  const { c } = paint(S, S, (u, v, o) => {
    const rows = 12, cols = 4;
    const row = Math.floor(v * rows);
    const rv = (v * rows) % 1;
    const cu = (u * cols + (row % 2) * 0.5) % 1;
    const joint = rv < 0.1 || cu < 0.035;
    const n = fbm(u, v, 24, 3, 303);
    const b = hash(Math.floor(u * cols + (row % 2) * 0.5), row, 9);
    if (joint) {
      o[0] = 196; o[1] = 186; o[2] = 170;
      return;
    }
    const k = 0.85 + (b - 0.5) * 0.25 + (n - 0.5) * 0.2;
    o[0] = 168 * k; o[1] = 92 * k; o[2] = 64 * k;
  });
  return c;
};

/** Voronoi perforated skin: white cells with alpha holes, tileable. */
const voronoi: Gen = () => {
  const S = 512;
  const r = rng(211);
  const N = 26;
  const pts = Array.from({ length: N }, () => [r() * S, r() * S]);
  const { c } = paint(S, S, (u, v, o) => {
    const x = u * S, y = v * S;
    let d1 = 1e9, d2 = 1e9;
    for (const [px, py] of pts)
      for (const ox of [-S, 0, S])
        for (const oy of [-S, 0, S]) {
          const d = Math.hypot(x - px - ox, y - py - oy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) d2 = d;
        }
    const edge = d2 - d1; // distance to the cell wall
    const hole = edge > 9 + (d1 / S) * 30;
    const k = 236 + (fbm(u, v, 16, 2, 212) - 0.5) * 10;
    o[0] = k; o[1] = k; o[2] = k - 2;
    o[3] = hole ? 0 : 255;
  });
  return c;
};

const waterNormal: Gen = () => {
  const S = 512;
  const r = rng(161);
  const waves = Array.from({ length: 28 }, () => ({
    kx: Math.round((r() - 0.5) * 30),
    ky: Math.round((r() - 0.5) * 30) || 1,
    p: r() * Math.PI * 2,
    a: 0.4 + r(),
  }));
  const h = (u: number, v: number) => {
    let s = 0;
    for (const w of waves) {
      const k = Math.hypot(w.kx, w.ky);
      s += (w.a / k) * Math.sin((w.kx * u + w.ky * v) * Math.PI * 2 + w.p);
    }
    return s + fbm(u, v, 16, 3, 162) * 0.25;
  };
  const e = 1 / S;
  const { c } = paint(S, S, (u, v, o) => {
    const dx = (h(u + e, v) - h(u - e, v)) * 3;
    const dy = (h(u, v + e) - h(u, v - e)) * 3;
    const nx = -dx, ny = -dy, nz = 0.7;
    const l = Math.hypot(nx, ny, nz);
    o[0] = (nx / l * 0.5 + 0.5) * 255;
    o[1] = (ny / l * 0.5 + 0.5) * 255;
    o[2] = (nz / l * 0.5 + 0.5) * 255;
  });
  return c;
};

/** Terrazzo: pale cement with scattered stone chips. One tile = 1.2 m. */
const terrazzo: Gen = () => {
  const S = 512;
  const { c, g } = paint(S, S, (u, v, o) => {
    const n = fbm(u, v, 8, 3, 401);
    const k = 226 + (n - 0.5) * 14;
    o[0] = k; o[1] = k - 3; o[2] = k - 8;
  });
  const r = rng(402);
  const cols = ["#9c8f7f", "#c9b7a0", "#6f6a63", "#e9e2d6", "#b07a5a"];
  for (let i = 0; i < 1800; i++) {
    const x = r() * S, y = r() * S, s = 1.5 + r() * 4.5;
    g.fillStyle = cols[Math.floor(r() * cols.length)];
    wrap(S, x, y, s, (px, py) => {
      g.beginPath();
      g.ellipse(px, py, s, s * (0.5 + r() * 0.5), r() * Math.PI, 0, Math.PI * 2);
      g.fill();
    });
  }
  return c;
};

/** Standing-seam metal: flat pans with a raised seam every 0.5 m (one tile = 1 m). */
const seam: Gen = () => {
  const S = 256;
  const { c } = paint(S, S, (u, v, o) => {
    const p = (u * 2) % 1;
    const ridge = p < 0.04 ? 1.35 : p < 0.07 ? 0.75 : 1;
    const n = fbm(u, v, 6, 2, 403);
    const k = (150 + (n - 0.5) * 12) * ridge;
    o[0] = k; o[1] = k; o[2] = k + 3;
  });
  return c;
};

const GENS: Record<string, { gen: Gen; srgb: boolean }> = {
  grass: { gen: grass([104, 118, 58], 1), srgb: true },
  dryGrass: { gen: grass([138, 124, 72], 4), srgb: true },
  lawn: { gen: grass([92, 120, 52], 2), srgb: true },
  sand: { gen: sand, srgb: true },
  soil: { gen: soil, srgb: true },
  plaster: { gen: plaster, srgb: true },
  concrete: { gen: concrete, srgb: true },
  timber: { gen: timber([186, 124, 76], 201, 6), srgb: true },
  timberV: { gen: timber([176, 120, 78], 202, 8, true), srgb: true },
  boards: { gen: timber([150, 128, 102], 203, 6, true), srgb: true },
  paving: { gen: paving, srgb: true },
  stone: { gen: stone, srgb: true },
  bark: { gen: bark, srgb: true },
  leaves: { gen: leaves(191, false), srgb: true },
  frangi: { gen: leaves(192, true), srgb: true },
  corrugated: { gen: corrugated, srgb: true },
  tiles: { gen: roofTiles, srgb: true },
  brick: { gen: brick, srgb: true },
  voronoi: { gen: voronoi, srgb: true },
  waterN: { gen: waterNormal, srgb: false },
  terrazzo: { gen: terrazzo, srgb: true },
  seam: { gen: seam, srgb: true },
};

export type TexName = keyof typeof GENS;

export function createTextures(THREE: Three, renderer: T.WebGLRenderer) {
  const base = new Map<string, T.Texture>();
  const made: T.Texture[] = [];
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const get = (name: TexName) => {
    let t = base.get(name);
    if (!t) {
      const g = GENS[name];
      t = new THREE.CanvasTexture(g.gen());
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = g.srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = aniso;
      base.set(name, t);
      made.push(t);
    }
    return t;
  };

  /** A copy that repeats once every `metres` (scene UVs are in metres). */
  const scaled = (name: TexName, metres: number, rotation = 0) => {
    const t = get(name).clone();
    t.repeat.set(1 / metres, 1 / metres);
    t.rotation = rotation;
    t.needsUpdate = true;
    made.push(t);
    return t;
  };

  return {
    get,
    scaled,
    dispose: () => made.forEach((t) => t.dispose()),
  };
}

export type Textures = ReturnType<typeof createTextures>;
