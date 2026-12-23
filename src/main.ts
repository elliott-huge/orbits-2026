import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import '@fontsource/pixelify-sans/latin-400.css';
import './theme.css';
import './style.css';
import { CameraRig, type Body } from './camera';
import { SimClock } from './clock';
import { earthOrientation, moonOrbitPlane, moonPosition, sunDirection } from './ephemeris';
import { createMoonLabel } from './moonLabel';
import { QUALITY } from './quality';
import { createRenderScale } from './renderScale';
import { createEarth } from './scene/earth';
import { createMoon } from './scene/moon';
import { createOrbitLine } from './scene/orbitLine';
import { createRing } from './scene/ring';
import { moonCentre, sunDirection as sunUniform } from './scene/shading';
import { createSky } from './scene/sky';
import { createUi, type Quality } from './ui';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const notice = document.querySelector<HTMLElement>('#notice')!;

function fail() {
  notice.hidden = false;
  notice.textContent =
    'Orbit could not start: this browser offers neither WebGPU nor WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari, with hardware acceleration switched on.';
}

function savedQuality(touchOnly: boolean): Quality {
  try {
    const saved = localStorage.getItem('orbit.quality');
    if (saved === 'low' || saved === 'high') return saved;
  } catch {
    // Storage can be blocked; fall back to the default.
  }
  return touchOnly ? 'low' : 'high';
}

async function start() {
  const renderer = new THREE.WebGPURenderer({ canvas, reversedDepthBuffer: true });
  await renderer.init();
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touchOnly = matchMedia('(pointer: coarse)').matches;
  // ?date=2027-08-02T10:00Z starts the clock somewhere else, e.g. at an eclipse.
  const requested = Date.parse(new URLSearchParams(location.search).get('date') ?? '');
  const clock = new SimClock(Number.isNaN(requested) ? Date.now() : requested, reducedMotion);
  let quality = savedQuality(touchOnly);
  let preset = QUALITY[quality];

  const positions: Record<Body, THREE.Vector3> = { earth: new THREE.Vector3(), moon: new THREE.Vector3() };
  const sun = new THREE.Vector3();

  const sky = await createSky(renderer);
  const earth = await createEarth(renderer, preset.earth);
  const moon = await createMoon(renderer, preset.moon);
  const ring = createRing(QUALITY.high.ringCount);
  ring.setCount(preset.ringCount);
  const orbitLine = createOrbitLine(getComputedStyle(document.documentElement).getPropertyValue('--orbit-line').trim());

  const scene = new THREE.Scene();
  scene.backgroundNode = sky.node;
  scene.add(earth.group, earth.atmosphere, moon.mesh, ring.group, orbitLine);

  const rig = new CameraRig(canvas, positions, touchOnly);

  const pipeline = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, rig.camera, { samples: 4 });
  const sceneColor = scenePass.getTextureNode();
  const glow = bloom(sceneColor, 0.55, 0.55, 1.1);
  const withBloom = sceneColor.add(glow);
  pipeline.outputNode = withBloom;

  const toEarth = new THREE.Vector3();
  const north = new THREE.Vector3();
  const side = new THREE.Vector3();
  const basis = new THREE.Matrix4();

  function simulate() {
    const t = clock.timeMs;
    sunDirection(t, sun);
    sunUniform.value.copy(sun);
    earthOrientation(t, earth.group.quaternion);
    moonPosition(t, positions.moon);
    moonOrbitPlane(t, orbitLine.quaternion);
    moon.mesh.position.copy(positions.moon);
    moonCentre.value.copy(positions.moon);
    // Tidally locked: the same face (+X) always looks at Earth.
    toEarth.copy(positions.moon).negate().normalize();
    north.set(0, 1, 0).applyQuaternion(orbitLine.quaternion);
    north.addScaledVector(toEarth, -north.dot(toEarth)).normalize();
    side.crossVectors(toEarth, north);
    moon.mesh.quaternion.setFromRotationMatrix(basis.makeBasis(toEarth, north, side));
    earth.update(clock.elapsedDays);
    ring.update(clock.elapsedDays);
  }

  const renderScale = createRenderScale(() => resize());
  const restartScale = () => renderScale.restart(quality === 'high' && devicePixelRatio < 1.5);
  restartScale();

  let qualityJob = Promise.resolve();
  const ui = createUi(
    clock,
    {
      focus: (body) => rig.setFocus(body, sun, reducedMotion),
      toggle: (name, on) => {
        if (name === 'ring') ring.group.visible = on;
        if (name === 'clouds') earth.setClouds(on);
        if (name === 'orbit') orbitLine.visible = on;
        if (name === 'bloom') {
          pipeline.outputNode = on ? withBloom : sceneColor;
          pipeline.needsUpdate = true;
        }
      },
      quality: (next) => {
        if (next === quality) return;
        quality = next;
        preset = QUALITY[next];
        try {
          localStorage.setItem('orbit.quality', next);
        } catch {
          // Not essential.
        }
        qualityJob = qualityJob.then(async () => {
          ring.setCount(preset.ringCount);
          restartScale();
          resize();
          await earth.setDetail(preset.earth);
          await moon.setDetail(preset.moon);
        }).catch((error) => console.error('Could not change quality', error));
      },
    },
    quality,
  );
  const placeMoonLabel = createMoonLabel(document.querySelector<HTMLButtonElement>('#moon-label')!);

  function resize() {
    const width = innerWidth;
    const height = innerHeight;
    const { scale, samples } = renderScale.level;
    // The floor stops a normal-density screen from getting too soft.
    const full = Math.min(devicePixelRatio, preset.pixelRatio);
    const ratio = Math.max(full * scale, Math.min(full, 0.72));
    if (scenePass.renderTarget.samples !== samples) {
      scenePass.options.samples = samples;
      scenePass.renderTarget.samples = samples;
      scenePass.renderTarget.dispose();
    }
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    glow.setResolutionScale(preset.bloomScale);
    // Frame bodies clear of the panel: above it on narrow screens, beside it on
    // short or small ones.
    const panel = ui.panel.getBoundingClientRect();
    const below = width <= 560 && height > 480;
    const beside = !below && panel.right > width * 0.33 && panel.height > height * 0.25;
    rig.resize(width, height, {
      left: beside ? panel.right : 0,
      bottom: below ? height - panel.top : 0,
    });
    sky.setPixelAngle((2 * Math.tan(THREE.MathUtils.degToRad(rig.camera.fov / 2))) / (height * ratio));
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
    renderScale.frame(dt);
    clock.tick(dt);
    simulate();
    rig.update(Math.min(dt, 0.1));
    ui.refresh();
    rig.camera.updateMatrixWorld();
    placeMoonLabel(rig.camera, positions.moon, innerWidth, innerHeight, rig.focus === 'moon', ui.panel);
    pipeline.render();
  });
  notice.hidden = true;
}

start().catch((error) => {
  console.error(error);
  fail();
});
