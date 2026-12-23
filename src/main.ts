import * as THREE from 'three/webgpu';
import { dot, max, normalWorld, uniform, vec3 } from 'three/tsl';
import '@fontsource/pixelify-sans/latin-400.css';
import './theme.css';
import './style.css';
import { CameraRig, type Body } from './camera';
import { SimClock } from './clock';
import { MOON_RADIUS, earthOrientation, moonPosition, sunDirection } from './ephemeris';
import { createMoonLabel } from './moonLabel';
import { createUi } from './ui';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const notice = document.querySelector<HTMLElement>('#notice')!;

async function start() {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: true, reversedDepthBuffer: true });
  await renderer.init();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touchOnly = matchMedia('(pointer: coarse)').matches;
  // ?date=2027-08-02T10:00Z starts the clock somewhere else, e.g. at an eclipse.
  const requested = Date.parse(new URLSearchParams(location.search).get('date') ?? '');
  const clock = new SimClock(Number.isNaN(requested) ? Date.now() : requested, reducedMotion);

  const positions: Record<Body, THREE.Vector3> = { earth: new THREE.Vector3(), moon: new THREE.Vector3() };
  const sun = new THREE.Vector3();
  const sunUniform = uniform(new THREE.Vector3());

  const scene = new THREE.Scene();
  const lit = (r: number, g: number, b: number) => {
    const material = new THREE.MeshBasicNodeMaterial();
    material.colorNode = vec3(r, g, b).mul(max(dot(normalWorld, sunUniform), 0.02));
    return material;
  };
  const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), lit(0.1, 0.3, 0.7));
  const moon = new THREE.Mesh(new THREE.SphereGeometry(MOON_RADIUS, 48, 32), lit(0.4, 0.4, 0.4));
  scene.add(earth, moon);

  function simulate() {
    sunDirection(clock.timeMs, sun);
    sunUniform.value.copy(sun);
    earthOrientation(clock.timeMs, earth.quaternion);
    moonPosition(clock.timeMs, positions.moon);
    moon.position.copy(positions.moon);
  }

  const rig = new CameraRig(canvas, positions, touchOnly);
  const ui = createUi(
    clock,
    {
      focus: (body) => rig.setFocus(body, sun, reducedMotion),
      toggle: () => {},
      quality: () => {},
    },
    'high',
  );
  const placeMoonLabel = createMoonLabel(document.querySelector<HTMLButtonElement>('#moon-label')!);

  function resize() {
    const width = innerWidth;
    const height = innerHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    // On narrow screens the panel spans the bottom: frame bodies above it.
    const covered = width <= 560 ? height - ui.panel.getBoundingClientRect().top : 0;
    rig.resize(width, height, covered);
  }
  addEventListener('resize', resize);
  new ResizeObserver(resize).observe(ui.panel);

  ui.refresh();
  resize();
  simulate();
  rig.setFocus('earth', sun, true);

  let previous = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - previous) / 1000;
    previous = now;
    clock.tick(dt);
    simulate();
    rig.update(Math.min(dt, 0.1));
    ui.refresh();
    rig.camera.updateMatrixWorld();
    placeMoonLabel(rig.camera, positions.moon, innerWidth, innerHeight, rig.focus === 'moon');
    renderer.render(scene, rig.camera);
  });
  notice.hidden = true;
}

start().catch((error) => {
  console.error(error);
  notice.hidden = false;
  notice.textContent =
    'Orbit could not start: this browser offers neither WebGPU nor WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.';
});
