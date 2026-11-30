// Sky, sun and image-based lighting. The sky is three's physical Sky shader;
// an environment map is rendered from it with PMREMGenerator so glass and
// metal reflect the real sky. Unlike the portfolio scenes (which used a
// fixed Accra sun), the sun direction comes from the NOAA algorithm for the
// chosen place, month and hour.
// Adapted from the portfolio scene code (Jackson Kojo Osei).
import type * as T from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import type { Stage } from "./stage";

const sstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createSky(st: Stage) {
  const { THREE, scene, renderer } = st;
  const sky = new Sky();
  sky.scale.setScalar(2000);
  const U = sky.material.uniforms;
  U.turbidity.value = 7;
  U.mieCoefficient.value = 0.005;
  U.mieDirectionalG.value = 0.8;
  scene.add(sky);

  const domeMat = new THREE.ShaderMaterial({
    uniforms: { top: { value: new THREE.Color(0x060d22) }, horizon: { value: new THREE.Color(0x1d2c4a) }, opacity: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 top; uniform vec3 horizon; uniform float opacity;
      varying vec3 vDir;
      void main() {
        float h = clamp(normalize(vDir).y, 0.0, 1.0);
        gl_FragColor = vec4(mix(horizon, top, pow(h, 0.5)), opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), domeMat);
  dome.scale.setScalar(1900);
  dome.renderOrder = -1;
  dome.frustumCulled = false;
  scene.add(dome);

  const envScene = new THREE.Scene();
  const sky2 = new THREE.Mesh(sky.geometry, sky.material);
  sky2.scale.setScalar(2000);
  envScene.add(sky2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  let envRT: T.WebGLRenderTarget | null = null;

  const sun = new THREE.DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const size = coarse ? 2048 : 3072;
  sun.shadow.mapSize.set(size, size);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 3;
  const hemi = new THREE.HemisphereLight(0xcfe0ff, 0x6b5a45, 0.4);
  scene.add(sun, sun.target, hemi);
  const fog = new THREE.FogExp2(0xc6d3dc, 0.0028);
  scene.fog = fog;
  scene.background = new THREE.Color(0x87a2bb);

  const C = (h: number) => new THREE.Color(h);
  const warm = C(0xff9a4c), noon = C(0xfff3e2);
  const fogNoon = C(0xc9d5de), fogLow = C(0xe6c3a2), fogNight = C(0x0e1628);
  const hemiDay = C(0xcfe0ff), hemiLow = C(0xffc9a0), hemiNight = C(0x34466e);
  let radius = 20;
  let envDirty = true;
  let envT = 1;
  let night = 0;

  const place = (dir: T.Vector3) => {
    sun.target.position.set(0, 0, 0);
    sun.position.copy(dir).multiplyScalar(radius * 3);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -radius;
    sc.right = sc.top = radius;
    sc.near = 1;
    sc.far = radius * 6;
    sc.updateProjectionMatrix();
  };

  /** dir: unit vector towards the sun in scene axes (x east, y up, z south). */
  const setSun = (dir: T.Vector3, altitude: number) => {
    const el = altitude;
    night = 1 - sstep(-10, -1, el);
    const skySun = dir.clone();
    if (el < 0.5) skySun.y = Math.max(skySun.y, -0.05);
    U.sunPosition.value.copy(skySun);
    U.rayleigh.value = 1.2 + 2.2 * (1 - sstep(0, 30, el));
    U.turbidity.value = 6 + 4 * (1 - sstep(0, 25, el));
    domeMat.uniforms.opacity.value = night;
    const warmth = sstep(2, 30, el);
    const light = dir.clone();
    if (el > -1) {
      light.y = Math.max(light.y, 0.05);
      light.normalize();
      sun.color.copy(warm).lerp(noon, warmth);
      sun.intensity = 6 * sstep(-1, 10, el);
    } else {
      light.set(-0.35, 0.8, 0.45).normalize();
      sun.color.set(0x9fb5ff);
      sun.intensity = 0.6 * night;
    }
    hemi.color.copy(hemiLow).lerp(hemiDay, warmth).lerp(hemiNight, night);
    hemi.intensity = 0.15 + 0.15 * (1 - night) + 0.25 * night;
    scene.environmentIntensity = 0.35 + 0.15 * (1 - night);
    renderer.toneMappingExposure = 0.58 + 0.25 * night + 0.15 * (1 - warmth) * (1 - night);
    fog.color.copy(fogLow).lerp(fogNoon, warmth).lerp(fogNight, night);
    (scene.background as T.Color).copy(fog.color);
    place(light);
    renderer.shadowMap.needsUpdate = true;
    envDirty = true;
    st.invalidate();
  };

  const regen = () => {
    const next = pmrem.fromScene(envScene as unknown as T.Scene, 0, 0.1, 100);
    scene.environment = next.texture;
    envRT?.dispose();
    envRT = next;
    envDirty = false;
    envT = 0;
  };
  regen();
  st.onFrame((dt) => {
    envT += dt;
    if (envDirty && envT > 0.2) {
      regen();
      return true;
    }
    return false;
  });

  return {
    sun,
    setSun,
    setRadius(r: number) {
      radius = r;
    },
    dispose() {
      envRT?.dispose();
      pmrem.dispose();
    },
  };
}
