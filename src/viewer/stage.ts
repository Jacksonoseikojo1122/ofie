// Three.js stage: renderer, camera, orbit controls, resize handling, and a
// render loop that only draws when something changed and only while the
// canvas is on screen (saves battery and data on phones).
// Adapted from the portfolio scene code (Jackson Kojo Osei).
import type * as THREE_NS from "three";
import type { OrbitControls as OrbitControlsT } from "three/examples/jsm/controls/OrbitControls.js";

export type Three = typeof THREE_NS;

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export type Stage = {
  THREE: Three;
  scene: THREE_NS.Scene;
  camera: THREE_NS.PerspectiveCamera;
  renderer: THREE_NS.WebGLRenderer;
  controls: OrbitControlsT;
  invalidate: () => void;
  onFrame: (fn: (dt: number) => boolean | void) => void;
  /** Advance and draw one frame by hand (used for off-screen snapshots). */
  tick: (dt: number) => void;
  dispose: () => void;
};

export async function createStage(host: HTMLElement, opts: { preserveDrawingBuffer?: boolean; offscreen?: { w: number; h: number } } = {}): Promise<Stage> {
  const THREE = await import("three");
  const { OrbitControls } = await import("three/examples/jsm/controls/OrbitControls.js");

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.3, 3000);
  camera.position.set(22, 14, 24);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, opts.offscreen ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.62;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.style.touchAction = "none";
  host.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.enablePan = false;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 8;
  controls.maxDistance = 90;
  controls.target.set(0, 2, 0);

  // Let the page scroll over the 3D view: wheel zoom only with Ctrl (or a
  // pinch on a trackpad, which browsers report as Ctrl+wheel).
  const wheelGuard = (e: WheelEvent) => {
    if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
    else e.preventDefault();
  };
  host.addEventListener("wheel", wheelGuard, { capture: true, passive: false });

  let dirty = true;
  const invalidate = () => (dirty = true);
  controls.addEventListener("change", invalidate);
  const frameFns: ((dt: number) => boolean | void)[] = [];

  const resize = () => {
    const w = opts.offscreen?.w ?? (host.clientWidth || 1);
    const h = opts.offscreen?.h ?? (host.clientHeight || 1);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(host);

  let running = false;
  let raf = 0;
  const clock = new THREE.Clock();
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05);
    for (const fn of frameFns) if (fn(dt)) dirty = true;
    controls.update();
    if (dirty) {
      dirty = false;
      renderer.render(scene, camera);
    }
  };
  const start = () => {
    if (running) return;
    running = true;
    clock.getDelta();
    loop();
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };
  const io = new IntersectionObserver(([e]) => (e.isIntersecting ? start() : stop()), { rootMargin: "80px" });
  if (!opts.offscreen) io.observe(host);

  return {
    THREE,
    scene,
    camera,
    renderer,
    controls,
    invalidate,
    onFrame: (fn) => frameFns.push(fn),
    tick: (dt) => {
      for (const fn of frameFns) fn(dt);
      controls.update();
      renderer.render(scene, camera);
    },
    dispose: () => {
      stop();
      io.disconnect();
      host.removeEventListener("wheel", wheelGuard, { capture: true });
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE_NS.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mat = m.material as THREE_NS.Material | THREE_NS.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
        else mat?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
