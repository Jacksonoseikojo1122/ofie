// Building kit: a small physically based material library, a geometry
// builder that merges static parts into one mesh per material (few draw
// calls), and walls with openings. Units are metres; UVs are projected in
// metres so textures keep the same scale on every surface.
// Adapted from the portfolio scene code (Jackson Kojo Osei).
import type * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Three } from "./stage";
import type { Textures, TexName } from "./textures";

export type Lib = ReturnType<typeof createLib>;
export type MatKey = keyof Lib["m"];

export function createLib(THREE: Three, tex: Textures) {
  const std = (p: T.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const tx = (name: TexName, metres: number, extra: T.MeshStandardMaterialParameters = {}, bump = 0) => {
    const map = tex.scaled(name, metres);
    return std({ map, ...(bump ? { bumpMap: map, bumpScale: bump } : {}), ...extra });
  };
  const leaf = (name: TexName, color = 0xffffff) => std({ map: tex.get(name), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75, color });
  const m = {
    plaster: tx("plaster", 3, { color: 0xf1ece2, roughness: 0.92 }, 1.2),
    plasterWarm: tx("plaster", 3, { color: 0xe7d7bc, roughness: 0.92 }, 1.2),
    plasterOchre: tx("plaster", 3, { color: 0xd9b58a, roughness: 0.92 }, 1.2),
    plasterGrey: tx("plaster", 3, { color: 0x8c877d, roughness: 0.9 }, 1.2),
    brick: tx("brick", 0.9, { roughness: 0.9 }, 0.8),
    cladding: tx("boards", 1.2, { color: 0xb5483a, roughness: 0.8 }, 0.6),
    claddingDark: tx("boards", 1.2, { color: 0x3d4a4f, roughness: 0.8 }, 0.6),
    trim: std({ color: 0xf2f0ea, roughness: 0.6 }),
    concrete: tx("concrete", 3, { roughness: 0.85 }, 0.8),
    concreteLight: tx("concrete", 3, { color: 0xf2f0ea, roughness: 0.8 }, 0.6),
    plinth: tx("stone", 2.5, { color: 0xb7aa98, roughness: 0.95 }, 1.2),
    tilesFloor: tx("paving", 1.6, { color: 0xd8cbb8, roughness: 0.7 }, 0.3),
    deck: tx("timber", 2.4, { roughness: 0.7 }, 0.6),
    timber: tx("timberV", 1.6, { color: 0xc99a6b, roughness: 0.65 }, 0.4),
    door: tx("timberV", 1.2, { color: 0x8a5a3a, roughness: 0.6 }, 0.3),
    paving: tx("paving", 2.4, { roughness: 0.9 }, 0.8),
    grass: tx("grass", 5, { roughness: 1 }, 0.4),
    dryGrass: tx("dryGrass", 5, { roughness: 1 }, 0.4),
    lawn: tx("lawn", 3, { roughness: 1 }, 0.4),
    sand: tx("sand", 4, { roughness: 1 }, 0.5),
    soil: tx("soil", 3, { roughness: 1 }, 0.6),
    roofWhite: tx("corrugated", 0.6, { color: 0xf4f4f1, roughness: 0.45, metalness: 0.25 }, 0.5),
    roofGrey: tx("corrugated", 0.6, { color: 0x9aa0a3, roughness: 0.45, metalness: 0.4 }, 0.5),
    roofMetal: tx("corrugated", 0.6, { color: 0xa9acaa, roughness: 0.35, metalness: 0.75 }, 0.5),
    roofTiles: tx("tiles", 1.2, { color: 0xffffff, roughness: 0.8 }, 1.2),
    roofSlab: tx("concrete", 3, { color: 0xf6f5f1, roughness: 0.7 }, 0.4),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xa9c1c6, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.28, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide }),
    frame: std({ color: 0x2f2f2d, metalness: 0.5, roughness: 0.45 }),
    frameWhite: std({ color: 0xeeeeea, metalness: 0.1, roughness: 0.5 }),
    mesh: std({ color: 0x1b1d1e, roughness: 0.9, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
    tank: std({ color: 0x2d5a3e, roughness: 0.55 }),
    tankBlack: std({ color: 0x1d1f20, roughness: 0.5 }),
    pipe: std({ color: 0xdedbd2, roughness: 0.5 }),
    steel: std({ color: 0x9a9c9e, metalness: 0.7, roughness: 0.4 }),
    bark: std({ map: tex.get("bark"), roughness: 0.95 }),
    leaves: leaf("leaves"),
    frangi: leaf("frangi"),
    shrub: leaf("leaves", 0xb6c79a),
    blade: std({ color: 0x4f6e2c, roughness: 0.9, side: THREE.DoubleSide }),
    foliage: std({ color: 0x6f8a4a, roughness: 0.95 }),
    leafCore: std({ color: 0x2c4620, roughness: 1 }),
    sun: new THREE.MeshBasicMaterial({ color: 0xffe2a0 }),
    arrow: std({ color: 0xb3412f, roughness: 0.6 }),
    roomLiving: std({ color: 0xe9d6b0, roughness: 0.8 }),
    roomBed: std({ color: 0xc8d6e0, roughness: 0.8 }),
    roomWet: std({ color: 0xbfe0dc, roughness: 0.6 }),
    roomService: std({ color: 0xd9d3c7, roughness: 0.8 }),
    // Modern style.
    gfrc: new THREE.MeshPhysicalMaterial({ map: tex.scaled("plaster", 4), color: 0xf4f2ed, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    gfrcRoof: new THREE.MeshPhysicalMaterial({ color: 0xf6f5f1, roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide }),
    greyRoof: new THREE.MeshPhysicalMaterial({ color: 0x8d9194, roughness: 0.4, metalness: 0.3, clearcoat: 0.3, side: THREE.DoubleSide }),
    renderSand: tx("plaster", 3, { color: 0xe6d3b3, roughness: 0.9 }, 1.0),
    shadowBase: std({ color: 0x34322e, roughness: 0.9 }),
    claddingBlack: tx("boards", 1.0, { color: 0x3a3b3c, roughness: 0.75 }, 0.6),
    soffit: tx("boards", 0.9, { color: 0xffe6c4, roughness: 0.6 }, 0.25),
    terrazzo: tx("terrazzo", 1.4, { roughness: 0.35 }),
    alu: std({ color: 0x26282a, metalness: 0.7, roughness: 0.32 }),
    tinted: new THREE.MeshPhysicalMaterial({ color: 0x24343d, metalness: 0.2, roughness: 0.02, transparent: true, opacity: 0.72, clearcoat: 1, envMapIntensity: 3.2, depthWrite: false, side: THREE.DoubleSide }),
    water: new THREE.MeshPhysicalMaterial({ color: 0x3f97a8, roughness: 0.05, transparent: true, opacity: 0.82, normalMap: tex.scaled("waterN", 3), normalScale: new THREE.Vector2(0.6, 0.6), envMapIntensity: 1.4 }),
    screen: std({ map: tex.scaled("voronoi", 1.6), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, color: 0xf3f0ea }),
    screenWarm: std({ map: tex.scaled("voronoi", 1.2), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.7, color: 0xd9a882 }),
    // Denser perforation (smaller cells) where a wall gets more sun.
    screenDense: std({ map: tex.scaled("voronoi", 0.7), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, color: 0xf1eee8 }),
    screenOpen: std({ map: tex.scaled("voronoi", 2.6), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, color: 0xf3f0ea }),
    seamDark: tx("seam", 1, { color: 0x6c7074, metalness: 0.5, roughness: 0.45, side: THREE.DoubleSide }),
    column: std({ color: 0xf1f1ee, roughness: 0.35, metalness: 0.1 }),
    gravel: tx("sand", 2, { color: 0xcfc6b8, roughness: 1 }, 0.8),
    stepping: tx("concrete", 2, { color: 0xe3e0d8, roughness: 0.8 }, 0.4),
  };
  const noCast = new Set<string>(["glass", "blade", "mesh", "sun", "tinted", "water"]);
  return { m, noCast, dispose: () => Object.values(m).forEach((x) => x.dispose()) };
}

const KEEP = new Set(["position", "normal", "uv"]);

export class Builder {
  private bins = new Map<string, { layer: string; mat: string; geos: T.BufferGeometry[] }>();
  private stack: T.Matrix4[] = [];
  private m: T.Matrix4;
  layer = "base";

  constructor(
    readonly THREE: Three,
    private lib: Lib,
  ) {
    this.m = new THREE.Matrix4();
  }

  at(x: number, y: number, z: number, ry: number, fn: () => void) {
    this.stack.push(this.m.clone());
    const l = new this.THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z);
    this.m.multiply(l);
    fn();
    this.m = this.stack.pop()!;
  }

  in(layer: string, fn: () => void) {
    const prev = this.layer;
    this.layer = layer;
    fn();
    this.layer = prev;
  }

  add(geo: T.BufferGeometry, mat: MatKey, worldUV = true) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    for (const k of Object.keys(g.attributes)) if (!KEEP.has(k)) g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    g.applyMatrix4(this.m);
    if (worldUV || !g.attributes.uv) projectUV(this.THREE, g);
    g.clearGroups();
    const key = `${this.layer}|${mat}`;
    let bin = this.bins.get(key);
    if (!bin) this.bins.set(key, (bin = { layer: this.layer, mat, geos: [] }));
    bin.geos.push(g);
    return g;
  }

  box(mat: MatKey, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
    const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0), d = Math.abs(z1 - z0);
    if (w < 1e-4 || h < 1e-4 || d < 1e-4) return;
    const g = new this.THREE.BoxGeometry(w, h, d);
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.add(g, mat);
  }

  cyl(mat: MatKey, x: number, y0: number, z: number, r: number, h: number, seg = 16, rTop = r) {
    const g = new this.THREE.CylinderGeometry(rTop, r, h, seg);
    g.translate(x, y0 + h / 2, z);
    this.add(g, mat, false);
  }

  build() {
    const groups: Record<string, T.Group> = {};
    for (const bin of this.bins.values()) {
      const merged = mergeGeometries(bin.geos, false);
      bin.geos.forEach((g) => g.dispose());
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new this.THREE.Mesh(merged, this.lib.m[bin.mat as MatKey]);
      mesh.castShadow = !this.lib.noCast.has(bin.mat);
      mesh.receiveShadow = true;
      mesh.name = bin.mat;
      (groups[bin.layer] ??= new this.THREE.Group()).add(mesh);
    }
    this.bins.clear();
    return groups;
  }
}

/** Planar UV projection by dominant normal axis, 1 UV unit = 1 metre. */
export function projectUV(THREE: Three, g: T.BufferGeometry) {
  const p = g.attributes.position as T.BufferAttribute;
  const n = g.attributes.normal as T.BufferAttribute;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay >= ax && ay >= az) {
      uv[i * 2] = x;
      uv[i * 2 + 1] = -z;
    } else if (ax >= az) {
      uv[i * 2] = n.getX(i) > 0 ? -z : z;
      uv[i * 2 + 1] = y;
    } else {
      uv[i * 2] = n.getZ(i) > 0 ? x : -x;
      uv[i * 2 + 1] = y;
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

export type WallOpening = {
  at: number;
  w: number;
  sill: number;
  head: number;
  kind: "glass" | "louvre" | "open" | "door" | "vent" | "glazedDoor";
  /** Depth of a concrete sunshade (chajja) over the opening, m. */
  hood?: number;
};

/** A straight wall from a to c (plan x, z), with openings. The outside face
 *  is on the right-hand side when walking from a to c (local +z). */
export function wall(b: Builder, mat: MatKey, a: [number, number], c: [number, number], y0: number, h: number, t: number, openings: WallOpening[] = [], inner: MatKey = mat, frame: MatKey = "frame", glass: MatKey = "glass", slim = false, extA = t / 2, extC = t / 2) {
  const dx = c[0] - a[0], dz = c[1] - a[1];
  const L = Math.hypot(dx, dz);
  const ang = Math.atan2(dz, dx);
  const ext = extA;
  b.at(a[0], y0, a[1], -ang, () => {
    let cur = -ext;
    const ops = [...openings].sort((p, q) => p.at - q.at);
    const solid = (u0: number, u1: number, v0: number, v1: number) => {
      if (u1 - u0 < 1e-3 || v1 - v0 < 1e-3) return;
      if (inner === mat) b.box(mat, u0, v0, -t / 2, u1, v1, t / 2);
      else {
        b.box(mat, u0, v0, 0, u1, v1, t / 2);
        b.box(inner, u0, v0, -t / 2, u1, v1, 0);
      }
    };
    for (const o of ops) {
      const s = Math.max(cur, o.at - o.w / 2), e = Math.min(L + extC, o.at + o.w / 2);
      if (e <= s) continue;
      const sill = o.sill, head = Math.min(h, o.head);
      solid(cur, s, 0, h);
      solid(s, e, 0, sill);
      solid(s, e, head, h);
      const f = slim ? 0.035 : 0.05;
      if (o.kind !== "open") {
        b.box(frame, s, sill, -0.05, s + f, head, 0.05);
        b.box(frame, e - f, sill, -0.05, e, head, 0.05);
        b.box(frame, s, head - f, -0.05, e, head, 0.05);
        if (sill > 0) b.box(frame, s, sill, -0.05, e, sill + f, 0.05);
      }
      if (o.kind === "glass" || o.kind === "glazedDoor") {
        b.box(glass, s, sill, -0.012, e, head, 0.012);
        const panes = Math.max(1, Math.round((e - s) / (slim ? 1.4 : 0.9)));
        for (let i = 1; i < panes; i++) {
          const x = s + (i * (e - s)) / panes;
          b.box(frame, x - 0.022, sill, -0.04, x + 0.022, head, 0.04);
        }
      } else if (o.kind === "louvre") {
        b.box(glass, s + f, sill + f, -0.008, e - f, head - f, 0.008);
        const n = Math.max(3, Math.round((head - sill) / 0.11));
        for (let i = 1; i < n; i++) {
          const y = sill + (i * (head - sill)) / n;
          b.box(frame, s + f, y - 0.008, -0.035, e - f, y + 0.008, 0.035);
        }
        b.box("mesh", s + f, sill + f, -0.06, e - f, head - f, -0.055);
      } else if (o.kind === "vent") {
        b.box("mesh", s + f, sill + f, -0.01, e - f, head - f, 0.01);
        const n = Math.max(2, Math.round((head - sill) / 0.08));
        for (let i = 1; i < n; i++) {
          const y = sill + (i * (head - sill)) / n;
          b.box(frame, s + f, y - 0.01, 0.02, e - f, y + 0.01, 0.06);
        }
      } else if (o.kind === "door") {
        b.box(slim ? "soffit" : "door", s + f, 0, -0.03, e - f, head - f, 0.03);
      }
      if (o.hood) b.box("concreteLight", s - 0.15, head + 0.05, t / 2, e + 0.15, head + 0.14, t / 2 + o.hood);
      cur = e;
    }
    solid(cur, L + extC, 0, h);
  });
}

export function disposeTree(o: T.Object3D) {
  o.traverse((c) => {
    const m = c as T.Mesh;
    m.geometry?.dispose();
  });
}
