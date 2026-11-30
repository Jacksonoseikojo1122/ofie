// Adapted from the portfolio scene code (Jackson Kojo Osei).
// Procedural vegetation. Each plant is a handful of geometries ("parts"),
// drawn many times with InstancedMesh so a garden costs a few draw calls.
import type * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Three } from "./stage";
import type { Lib, MatKey } from "./kit";
import { rng } from "./textures";

export type Part = { geo: T.BufferGeometry; mat: MatKey };
export type Place = { x: number; y: number; z: number; ry?: number; s?: number; lean?: number; color?: number };

const clean = (g: T.BufferGeometry) => {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (!["position", "normal", "uv"].includes(k)) n.deleteAttribute(k);
  return n;
};
const merge = (gs: T.BufferGeometry[]) => {
  const m = mergeGeometries(gs.map(clean), false)!;
  return m;
};

/** Branch cylinder from a to b. */
function limb(THREE: Three, a: T.Vector3, b: T.Vector3, r0: number, r1: number) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), 7).translate(0, d.length() / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.applyQuaternion(q);
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Leaf cards scattered in an ellipsoid, normals pointing outward for soft, volumetric shading. */
function canopy(
  THREE: Three,
  r: () => number,
  c: T.Vector3,
  rad: T.Vector3,
  cards: number,
  size: number,
) {
  const out: T.BufferGeometry[] = [];
  const e = new THREE.Euler();
  const m4 = new THREE.Matrix4();
  for (let i = 0; i < cards; i++) {
    let x = 0, y = 0, z = 0;
    do {
      x = r() * 2 - 1;
      y = r() * 2 - 1;
      z = r() * 2 - 1;
    } while (x * x + y * y + z * z > 1);
    const shell = 0.55 + 0.45 * Math.cbrt(r());
    const l = Math.hypot(x, y, z) || 1;
    x = (x / l) * shell; y = (y / l) * shell; z = (z / l) * shell;
    const s = size * (0.75 + r() * 0.5);
    const g = new THREE.PlaneGeometry(s, s);
    g.applyMatrix4(m4.makeRotationFromEuler(e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI)));
    g.translate(c.x + x * rad.x, c.y + y * rad.y, c.z + z * rad.z);
    const nrm = g.attributes.normal as T.BufferAttribute;
    const nv = new THREE.Vector3(x, y * 0.8 + 0.25, z).normalize();
    for (let k = 0; k < nrm.count; k++) nrm.setXYZ(k, nv.x, nv.y, nv.z);
    out.push(g);
  }
  return out;
}

/** Broadleaf shade tree (mango / neem type). */
export function treeParts(THREE: Three, seed: number, H = 8, R = 3.4): Part[] {
  const r = rng(seed);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const trunkTop = H * 0.42;
  const wood: T.BufferGeometry[] = [limb(THREE, V(0, 0, 0), V(0.1, trunkTop, 0), 0.32, 0.22)];
  const leaves: T.BufferGeometry[] = [];
  const cores: T.BufferGeometry[] = [];
  const blobs = 5;
  for (let i = 0; i < blobs; i++) {
    const a = (i / blobs) * Math.PI * 2 + r();
    const d = i === 0 ? 0 : R * (0.45 + r() * 0.2);
    const c = V(Math.cos(a) * d, H - R * 0.7 - (i === 0 ? -R * 0.2 : r() * R * 0.4), Math.sin(a) * d);
    wood.push(limb(THREE, V(0.1, trunkTop, 0), c.clone().multiplyScalar(0.8).setY(c.y - 0.6), 0.2, 0.07));
    const rad = V(R * 0.62, R * 0.5, R * 0.62);
    leaves.push(...canopy(THREE, r, c, rad, 60, 1.35));
    cores.push(new THREE.IcosahedronGeometry(1, 1).scale(rad.x * 0.62, rad.y * 0.6, rad.z * 0.62).translate(c.x, c.y, c.z));
  }
  return [
    { geo: merge(wood), mat: "bark" },
    { geo: merge(leaves), mat: "leaves" },
    { geo: merge(cores), mat: "leafCore" },
  ];
}

/** Frangipani: low, forking branches with leaf rosettes and white flowers at the tips. */
export function frangiParts(THREE: Three, seed: number, H = 4.2): Part[] {
  const r = rng(seed);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const wood: T.BufferGeometry[] = [];
  const leaves: T.BufferGeometry[] = [];
  const base = V(0, 1.1, 0);
  wood.push(limb(THREE, V(0, 0, 0), base, 0.16, 0.13));
  const tips: T.Vector3[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + r() * 0.6;
    const mid = V(Math.cos(a) * 0.9, 2.1 + r() * 0.4, Math.sin(a) * 0.9);
    wood.push(limb(THREE, base, mid, 0.11, 0.08));
    for (let j = 0; j < 2; j++) {
      const b = a + (j ? 0.45 : -0.45);
      const tip = V(Math.cos(b) * (1.7 + r() * 0.5), H - 0.6 - r() * 0.6, Math.sin(b) * (1.7 + r() * 0.5));
      wood.push(limb(THREE, mid, tip, 0.07, 0.05));
      tips.push(tip);
    }
  }
  for (const t of tips) leaves.push(...canopy(THREE, r, t.clone().setY(t.y + 0.25), V(0.75, 0.45, 0.75), 9, 1.15));
  return [
    { geo: merge(wood), mat: "bark" },
    { geo: merge(leaves), mat: "frangi" },
  ];
}

/** Garden shrub. */
export function shrubParts(THREE: Three, seed: number, R = 0.8): Part[] {
  const r = rng(seed);
  const c = new THREE.Vector3(0, R * 0.55, 0);
  const rad = new THREE.Vector3(R, R * 0.7, R);
  return [
    { geo: merge(canopy(THREE, r, c, rad, 34, 0.75)), mat: "shrub" },
    { geo: new THREE.IcosahedronGeometry(1, 1).scale(R * 0.6, R * 0.42, R * 0.6).translate(0, R * 0.45, 0), mat: "leafCore" },
  ];
}

/** Grass tuft: a few thin blades. */
export function tuftParts(THREE: Three, seed: number, H = 0.5): Part[] {
  const r = rng(seed);
  const pos: number[] = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const lean = 0.15 + r() * 0.35;
    const h = H * (0.6 + r() * 0.5);
    const w = 0.025;
    const bx = Math.cos(a) * 0.06, bz = Math.sin(a) * 0.06;
    const tx = bx + Math.cos(a) * h * lean, tz = bz + Math.sin(a) * h * lean;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const n = g.attributes.normal as T.BufferAttribute;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0); // light like the lawn below
  return [{ geo: g, mat: "blade" }];
}

/** Distant tree for forest and skyline: a lumpy blob on a short trunk. */
export function blobTreeParts(THREE: Three, seed: number): Part[] {
  const r = rng(seed);
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.attributes.position as T.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + (Math.sin(x * 5 + seed) * Math.sin(y * 4) * Math.sin(z * 5 + 1) + (r() - 0.5) * 0.2) * 0.18;
    p.setXYZ(i, x * k * 2.6, y * k * 2.2 + 4.4, z * k * 2.6);
  }
  g.computeVertexNormals();
  const trunk = new THREE.CylinderGeometry(0.18, 0.28, 2.6, 6).translate(0, 1.3, 0);
  const cards = merge(canopy(THREE, r, new THREE.Vector3(0, 4.4, 0), new THREE.Vector3(2.7, 2.3, 2.7), 34, 1.6));
  return [
    { geo: g, mat: "foliage" },
    { geo: trunk, mat: "bark" },
    { geo: cards, mat: "leaves" },
  ];
}

/** Distant forest canopy: one squashed lumpy dome per instance, no trunk. */
export function canopyBlob(THREE: Three, seed: number): Part {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position as T.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + Math.sin(x * 5 + seed) * Math.sin(z * 4 + y * 3) * 0.18;
    p.setXYZ(i, x * 8 * k, Math.max(y, -0.2) * 4.5 * k + 1, z * 8 * k);
  }
  g.computeVertexNormals();
  return { geo: g, mat: "foliage" };
}

/** Instance `parts` at every place. Returns a group of InstancedMeshes. */
export function scatter(THREE: Three, lib: Lib, parts: Part[], places: Place[], cast = true) {
  const group = new THREE.Group();
  if (!places.length) return group;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  for (const part of parts) {
    const mesh = new THREE.InstancedMesh(part.geo, lib.m[part.mat], places.length);
    places.forEach((pl, i) => {
      q.setFromEuler(e.set(pl.lean ?? 0, pl.ry ?? 0, 0, "YXZ"));
      m4.compose(v.set(pl.x, pl.y, pl.z), q, sc.setScalar(pl.s ?? 1));
      mesh.setMatrixAt(i, m4);
      if (pl.color !== undefined && part.mat === "foliage") mesh.setColorAt(i, col.set(pl.color));
    });
    mesh.castShadow = cast && !lib.noCast.has(part.mat);
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
