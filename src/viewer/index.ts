// Viewer entry point, loaded lazily by the UI. Builds the stage, sky,
// ground, the house, a sun-path arc for the chosen month and a north arrow.
import type * as T from "three";
import type { HouseModel } from "../core/house";
import { sunAtLocal, sunTimes } from "../core/solar";
import { createStage, reducedMotion } from "./stage";
import { createSky } from "./sky";
import { createTextures } from "./textures";
import { createLib, disposeTree } from "./kit";
import { fbm } from "./textures";
import { buildHouse, type BuildCtx } from "./house3d";

export type ViewerPlace = { lat: number; lon: number; utcOffset: number; cls: BuildCtx["cls"] };

export type Viewer = {
  setHouse: (h: HouseModel, place: ViewerPlace) => void;
  setTime: (month: number, hour: number) => { altitude: number; azimuth: number };
  setCutaway: (on: boolean) => void;
  frame: (k?: number) => void;
  snapshot: () => string;
  dispose: () => void;
};

export async function createViewer(host: HTMLElement, opts: { offscreen?: { w: number; h: number } } = {}): Promise<Viewer> {
  const st = await createStage(host, { preserveDrawingBuffer: !!opts.offscreen, offscreen: opts.offscreen });
  const { THREE, scene, camera, controls } = st;
  const tex = createTextures(THREE, st.renderer);
  const lib = createLib(THREE, tex);
  const sky = createSky(st);

  // Ground: a large plane with a gentle colour variation so it does not read as flat paint.
  const groundGeo = new THREE.PlaneGeometry(600, 600, 120, 120).rotateX(-Math.PI / 2);
  const uv = groundGeo.attributes.uv as T.BufferAttribute;
  const gp = groundGeo.attributes.position as T.BufferAttribute;
  const col = new Float32Array(gp.count * 3);
  for (let i = 0; i < uv.count; i++) {
    const x = gp.getX(i), z = gp.getZ(i);
    uv.setXY(i, x, -z);
    const n = fbm(x / 600 + 0.5, z / 600 + 0.5, 20, 4, 5);
    const m = fbm(x / 600 + 0.5, z / 600 + 0.5, 70, 3, 6);
    const k = 0.8 + m * 0.35;
    const dry = Math.max(0, n - 0.5) * 1.6;
    col.set([(1 + dry * 0.35) * k, (1 - dry * 0.1) * k, (1 - dry * 0.3) * k], i * 3);
  }
  groundGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const groundMats = {
    grass: Object.assign(lib.m.grass.clone(), { vertexColors: true }),
    dry: Object.assign(lib.m.dryGrass.clone(), { vertexColors: true }),
    lawn: Object.assign(lib.m.lawn.clone(), { vertexColors: true }),
  };
  const ground = new THREE.Mesh(groundGeo, groundMats.grass);
  ground.receiveShadow = true;
  scene.add(ground);

  // North arrow (true north is scene -z).
  const arrow = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.1);
  shape.lineTo(0.55, 0.7);
  shape.lineTo(0, 0.35);
  shape.lineTo(-0.55, 0.7);
  shape.closePath();
  const ag = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
  const am = new THREE.Mesh(ag, lib.m.arrow);
  am.position.y = 0.04;
  arrow.add(am);
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g2 = cv.getContext("2d")!;
  g2.fillStyle = "#b3412f";
  g2.font = "bold 52px system-ui, sans-serif";
  g2.textAlign = "center";
  g2.textBaseline = "middle";
  g2.fillText("N", 32, 34);
  const nTex = new THREE.CanvasTexture(cv);
  nTex.colorSpace = THREE.SRGBColorSpace;
  const nm = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: nTex, transparent: true }));
  nm.position.set(0, 0.05, -1.7);
  arrow.add(nm);
  scene.add(arrow);

  // Sun path.
  const pathMat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85, fog: false });
  const pathMatFaint = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, fog: false });
  const sunPath = new THREE.Group();
  scene.add(sunPath);
  const sunBall = new THREE.Mesh(new THREE.SphereGeometry(0.45, 20, 12), lib.m.sun);
  scene.add(sunBall);

  let house: T.Group | null = null;
  let place: ViewerPlace = { lat: 5.6, lon: -0.2, utcOffset: 0, cls: "hot-humid" };
  let R = 24;
  let camR = 16;
  const eqDir = new THREE.Vector2(0, 1);
  let yaw = -0.95;
  let month = 3;
  let cut = false;

  const dirOf = (alt: number, az: number) => {
    const a = (alt * Math.PI) / 180, z = (az * Math.PI) / 180;
    return new THREE.Vector3(Math.cos(a) * Math.sin(z), Math.sin(a), -Math.cos(a) * Math.cos(z));
  };
  const arc = (m: number, mat: T.LineBasicMaterial) => {
    const day = 21;
    const pts: T.Vector3[] = [];
    for (let hh = 0; hh <= 24; hh += 0.25) {
      const p = sunAtLocal(2019, m, day, hh, place.lat, place.lon, place.utcOffset);
      if (p.altitude < -2) continue;
      pts.push(dirOf(Math.max(0, p.altitude), p.azimuth).multiplyScalar(R));
    }
    if (pts.length < 2) return null;
    return new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
  };
  const drawPath = () => {
    for (const c of [...sunPath.children]) {
      (c as T.Line).geometry.dispose();
      sunPath.remove(c);
    }
    for (const m of [6, 12]) {
      if (m === month) continue;
      const l = arc(m, pathMatFaint);
      if (l) sunPath.add(l);
    }
    const l = arc(month, pathMat);
    if (l) sunPath.add(l);
  };

  let framedFor = "";
  const setHouse = (h: HouseModel, p: ViewerPlace) => {
    place = p;
    if (house) {
      scene.remove(house);
      disposeTree(house);
    }
    const ctx: BuildCtx = { THREE, lib, cls: p.cls };
    const built = buildHouse(ctx, h);
    house = built.group;
    scene.add(house);
    ground.material = p.cls === "hot-dry" ? groundMats.dry : p.cls === "cold" ? groundMats.lawn : groundMats.grass;
    // Look at the house from its sunny (equator) side, three-quarters on.
    eqDir.set(Math.sin((h.eqAz * Math.PI) / 180), -Math.cos((h.eqAz * Math.PI) / 180));
    // A courtyard house is best seen looking into its open side.
    const court = h.rooms.find((r) => r.kind === "court");
    if (court) {
      const all = h.rooms.flatMap((r) => r.poly);
      const hc = [all.reduce((s2, p2) => s2 + p2[0], 0) / all.length, all.reduce((s2, p2) => s2 + p2[1], 0) / all.length];
      const cc = [court.poly.reduce((s2, p2) => s2 + p2[0], 0) / court.poly.length, court.poly.reduce((s2, p2) => s2 + p2[1], 0) / court.poly.length];
      const d2 = Math.hypot(cc[0] - hc[0], cc[1] - hc[1]);
      if (d2 > 0.3) eqDir.set((cc[0] - hc[0]) / d2, (cc[1] - hc[1]) / d2);
    }
    // Long houses are seen more from the end so the roof profile shows; compact ones more face-on.
    yaw = ["arc", "scurve", "twin", "bar", "L"].includes(h.form.family) ? -0.85 : h.form.closed ? -0.15 : -0.5;
    R = Math.max(18, built.radius * 1.35);
    camR = Math.max(19, built.radius * 1.7);
    arrow.position.set(R * 0.62, 0, R * 0.62);
    sky.setRadius(built.radius + 6);
    controls.target.set(0, built.height * 0.42, 0);
    applyCut();
    drawPath();
    const key = `${p.lat},${p.lon},${h.form.family},${h.form.turn}`;
    if (key !== framedFor) {
      framedFor = key;
      frame();
    }
    st.renderer.shadowMap.needsUpdate = true;
    st.invalidate();
  };

  const applyCut = () => {
    if (!house) return;
    house.traverse((o) => {
      if (o.name === "roof" || o.name === "upper") o.visible = !cut;
      if (o.name === "cut") o.visible = cut;
    });
    st.renderer.shadowMap.needsUpdate = true;
    st.invalidate();
  };

  const setTime = (m: number, hour: number) => {
    if (m !== month) {
      month = m;
      drawPath();
    }
    const day = 21;
    const p = sunAtLocal(2019, m, day, hour, place.lat, place.lon, place.utcOffset);
    const d = dirOf(p.altitude, p.azimuth);
    sky.setSun(d, p.altitude);
    sunBall.position.copy(dirOf(Math.max(-1, p.altitude), p.azimuth).multiplyScalar(R));
    sunBall.visible = p.altitude > -1;
    return { altitude: p.altitude, azimuth: p.azimuth };
  };

  function frame(k = 1) {
    const d = camR * k;
    const cx = eqDir.x * Math.cos(yaw) - eqDir.y * Math.sin(yaw);
    const cz = eqDir.x * Math.sin(yaw) + eqDir.y * Math.cos(yaw);
    camera.position.set(cx * d, 1.6 + d * 0.12, cz * d);
    controls.update();
    st.invalidate();
  }
  frame();
  if (!reducedMotion()) {
    controls.autoRotate = false;
  }

  return {
    setHouse,
    setTime,
    setCutaway: (on) => {
      cut = on;
      applyCut();
    },
    frame,
    snapshot: () => {
      for (let i = 0; i < 4; i++) {
        st.renderer.shadowMap.needsUpdate = true;
        st.tick(0.25);
      }
      return st.renderer.domElement.toDataURL("image/jpeg", 0.85);
    },
    dispose: () => {
      sky.dispose();
      tex.dispose();
      lib.dispose();
      st.dispose();
    },
  };
}

export { sunTimes };
