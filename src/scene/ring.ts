/**
 * A fictional Saturn-like ring: a flat disc of fine ringlets, dusted with
 * particles. Inner material goes round faster, as real satellites do. The
 * textures are generated once; only the shaders move anything.
 */
import * as THREE from 'three/webgpu';
import {
  Fn, abs, atan, attribute, cos, dot, float, floor, length, max, mix, positionLocal,
  positionWorld, sin, smoothstep, step, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { MOON_DISTANCE, equatorOrientation } from '../ephemeris';
import { display, earthShadowAt, moonShadowAt, sunColor, sunDirection } from './shading';

const INNER = 1.45;
const OUTER = 2.85;
const PROFILE_SIZE = 1024;
const GRAIN_ALONG = 256;
const RINGLETS = 128;
/** Radians per day at radius 1 (Kepler's third law, scaled from the Moon). */
const RATE_AT_ONE = ((Math.PI * 2) / 27.321661) * Math.pow(MOON_DISTANCE, 1.5);

/** Deterministic random numbers, so the ring is the same on every visit. */
function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Bands by radius: [from, to, opacity, sRGB colour]. Gaps are simply absent. */
const BANDS: [number, number, number, [number, number, number]][] = [
  [1.47, 1.74, 0.22, [132, 116, 102]],
  [1.74, 1.92, 0.7, [190, 164, 132]],
  [1.92, 2.24, 0.93, [226, 205, 170]],
  [2.33, 2.58, 0.68, [198, 184, 164]],
  [2.61, 2.72, 0.55, [180, 170, 156]],
  [2.805, 2.82, 0.6, [205, 196, 180]],
];

/** Colour and opacity against radius. */
function profileData(random: () => number) {
  const data = new Uint8Array(PROFILE_SIZE * 4);
  // Ringlets: random steps at three widths.
  const steps = [3, 9, 31].map((width) => {
    const values = Array.from({ length: Math.ceil(PROFILE_SIZE / width) + 1 }, random);
    return (i: number) => values[Math.floor(i / width)];
  });
  for (let i = 0; i < PROFILE_SIZE; i++) {
    const r = INNER + ((i + 0.5) / PROFILE_SIZE) * (OUTER - INNER);
    const band = BANDS.find(([from, to]) => r >= from && r < to);
    if (!band) continue;
    const [from, to, opacity, colour] = band;
    const n = steps[0](i) * 0.25 + steps[1](i) * 0.35 + steps[2](i) * 0.4;
    const edge = Math.min(1, (r - from) / 0.008, (to - r) / 0.008);
    const light = 0.72 + 0.56 * n;
    data.set([...colour.map((c) => Math.min(255, c * light)), 255 * Math.min(1, opacity * (0.45 + 1.1 * n) * edge)], i * 4);
  }
  return data;
}

/** Clumps along each ringlet: smoothed noise that wraps around. */
function grainData(random: () => number) {
  const data = new Uint8Array(GRAIN_ALONG * RINGLETS * 4);
  for (let row = 0; row < RINGLETS; row++) {
    const raw = Array.from({ length: GRAIN_ALONG }, random);
    for (let i = 0; i < GRAIN_ALONG; i++) {
      let sum = 0;
      for (let k = -2; k <= 2; k++) sum += raw[(i + k + GRAIN_ALONG) % GRAIN_ALONG];
      const v = Math.min(255, Math.max(0, (sum / 5 - 0.5) * 2.2 * 255 + 128));
      data.set([v, v, v, 255], (row * GRAIN_ALONG + i) * 4);
    }
  }
  return data;
}

function dataTexture(data: Uint8Array<ArrayBuffer>, width: number, height: number) {
  const map = new THREE.DataTexture(data, width, height);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** Loose particles riding the ring, placed where the profile is dense. */
function particles(total: number, profile: Uint8Array, random: () => number, time: THREE.Node<'float'>) {
  const position = new Float32Array(total * 3);
  const orbit = new Float32Array(total * 4); // radius, phase, rate, brightness
  for (let i = 0; i < total; i++) {
    let r = 0;
    let pixel = 0;
    do {
      r = INNER + random() * (OUTER - INNER);
      pixel = Math.floor(((r - INNER) / (OUTER - INNER)) * PROFILE_SIZE);
    } while (random() * 255 > profile[pixel * 4 + 3] + 6);
    const rate = RATE_AT_ONE * Math.pow(r, -1.5) * (0.98 + random() * 0.04);
    orbit.set([r, random() * Math.PI * 2, rate, 0.25 + 0.75 * random() ** 3], i * 4);
    position[i * 3 + 1] = (random() - 0.5) * 0.018;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('orbit', new THREE.BufferAttribute(orbit, 4));

  const material = new THREE.PointsNodeMaterial({ transparent: true, depthWrite: false });
  const data = attribute<'vec4'>('orbit', 'vec4');
  material.positionNode = Fn(() => {
    const angle = data.y.add(data.z.mul(time));
    return vec3(cos(angle).mul(data.x), positionLocal.y, sin(angle).mul(data.x).negate());
  })();
  const lit = earthShadowAt(positionWorld).mul(0.92).add(0.08);
  material.colorNode = display(vec4(vec3(1.0, 0.86, 0.66).mul(data.w).mul(lit), 0.85));

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 3;
  return points;
}

export function createRing(total: number) {
  const random = mulberry32(20261223);
  const time = uniform(0);
  const shown = uniform(1);
  const group = new THREE.Group();
  group.quaternion.copy(equatorOrientation);

  const profile = profileData(random);
  const profileMap = dataTexture(profile, PROFILE_SIZE, 1);
  profileMap.colorSpace = THREE.SRGBColorSpace;
  const grain = dataTexture(grainData(random), GRAIN_ALONG, RINGLETS);
  grain.wrapS = THREE.RepeatWrapping;

  const across = (r: THREE.Node<'float'>) => vec2(r.sub(INNER).div(OUTER - INNER), 0.5);

  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  material.forceSinglePass = true;
  material.colorNode = Fn(() => {
    const r = length(positionLocal.xz);
    const base = texture(profileMap, across(r));

    // Each ringlet turns rigidly at its own rate, so the clumps never smear.
    const ringlet = floor(r.sub(INNER).div(OUTER - INNER).mul(RINGLETS));
    const middle = ringlet.add(0.5).div(RINGLETS).mul(OUTER - INNER).add(INNER);
    const rate = middle.pow(-1.5).mul(RATE_AT_ONE);
    const angle = atan(positionLocal.z.negate(), positionLocal.x).sub(rate.mul(time));
    const clump = texture(grain, vec2(angle.div(Math.PI * 2).mul(3), ringlet.add(0.5).div(RINGLETS))).r;

    const sunlight = earthShadowAt(positionWorld).mul(moonShadowAt(positionWorld));
    // Never fully edge-on to the Sun: ice scatters plenty of light sideways.
    const height = abs(dot(vec3(...new THREE.Vector3(0, 1, 0).applyQuaternion(equatorOrientation).toArray()), sunDirection));
    const lit = height.mul(0.7).add(0.55);
    const colour = base.rgb
      .mul(clump.mul(0.36).add(0.68))
      .mul(sunColor)
      .mul(sunlight.mul(lit).add(0.02));
    return display(vec4(colour, base.a.mul(clump.mul(0.22).add(0.86))));
  })();

  const geometry = new THREE.RingGeometry(INNER, OUTER, 192, 1).rotateX(-Math.PI / 2);
  const disc = new THREE.Mesh(geometry, material);
  disc.renderOrder = 2;
  const dust = particles(total, profile, random, time);
  group.add(disc, dust);

  const normal = vec3(...new THREE.Vector3(0, 1, 0).applyQuaternion(equatorOrientation).toArray());

  return {
    group,
    /** How much of the sunlight reaching `point` the ring lets through. */
    shadowAt(point: THREE.Node<'vec3'>) {
      const towards = dot(sunDirection, normal);
      const distance = dot(point, normal).negate().div(towards);
      const r = length(point.add(sunDirection.mul(distance)));
      const cover = texture(profileMap, across(r)).a
        .mul(step(0, distance))
        .mul(smoothstep(0, 0.02, abs(towards)));
      return mix(float(1), float(0.3), max(cover.mul(shown), 0));
    },
    setCount(count: number) {
      dust.geometry.setDrawRange(0, Math.min(total, count));
    },
    setVisible(on: boolean) {
      group.visible = on;
      shown.value = on ? 1 : 0;
    },
    update(elapsedDays: number) {
      time.value = elapsedDays;
    },
  };
}
