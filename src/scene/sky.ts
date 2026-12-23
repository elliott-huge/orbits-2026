/** Milky Way and Sun drawn as the background, with stars as points. */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cubeTexture, dot, exp, length, mix, mx_fractal_noise_float,
  normalWorldGeometry, normalize, positionLocal, pow, smoothstep, uniform, vec3, vec4,
} from 'three/tsl';
import { bakeCube } from './bake';
import { SUN_RADIUS, display, sunDirection } from './shading';

const GALACTIC_POLE = new THREE.Vector3(0.45, 0.5, 0.74).normalize();
const GALACTIC_CORE = new THREE.Vector3(0.75, 0.3, -0.66)
  .projectOnPlane(GALACTIC_POLE)
  .normalize();

/** R: glow, G: dust lanes. */
function milkyWayField(p: THREE.Node<'vec3'>) {
  return Fn(() => {
    const latitude = dot(p, vec3(...GALACTIC_POLE.toArray()));
    const core = pow(dot(p, vec3(...GALACTIC_CORE.toArray())).mul(0.5).add(0.5), 4);
    const clumps = mx_fractal_noise_float(p.mul(4.2), 7, 2.1, 0.6, 1);
    const width = core.mul(0.08).add(0.1);
    const band = exp(latitude.add(clumps.mul(0.07)).div(width).pow(2).negate());
    const glow = band.mul(clumps.mul(1.1).add(0.6).max(0)).mul(core.mul(1.1).add(0.35));
    const lanes = smoothstep(0.0, 0.32, mx_fractal_noise_float(p.mul(8).add(40), 6, 2.1, 0.6, 1))
      .mul(exp(latitude.div(0.07).pow(2).negate()));
    return vec4(glow, lanes, 0, 1);
  })();
}

/** A few thousand one-pixel points, far cheaper than testing every pixel. */
function createStars() {
  const count = 7000;
  const direction = new Float32Array(count * 3);
  const colour = new Float32Array(count * 3);
  const v = new THREE.Vector3();
  let seed = 41;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    v.set(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
    if (v.lengthSq() > 1) {
      i--;
      continue;
    }
    v.normalize();
    // Half of the faint stars crowd towards the galaxy's plane.
    if (i % 2 === 0) v.addScaledVector(GALACTIC_POLE, -v.dot(GALACTIC_POLE) * 0.75).normalize();
    direction.set([v.x, v.y, v.z], i * 3);
    const magnitude = 0.04 + 0.96 * random() ** 7;
    const warm = random();
    colour.set([0.65 + 0.35 * warm, 0.76 + 0.09 * warm, 1 - 0.35 * warm].map((c) => c * magnitude), i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(direction, 3));
  geometry.setAttribute('tint', new THREE.BufferAttribute(colour, 3));
  const material = new THREE.PointsNodeMaterial({ depthWrite: false });
  // Always centred on the camera, just inside the far plane.
  material.positionNode = positionLocal.mul(900).add(cameraPosition);
  material.colorNode = display(vec4(attribute<'vec3'>('tint', 'vec3'), 1));
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

export async function createSky(renderer: THREE.WebGPURenderer) {
  const target = await bakeCube(renderer, 512, THREE.HalfFloatType, milkyWayField);
  const galaxy = cubeTexture(target.texture);
  /** Angle covered by one screen pixel, so the Sun's edge stays crisp. */
  const pixel = uniform(0.001);
  const glare = uniform(1);

  const node = Fn(() => {
    const dir = normalize(normalWorldGeometry);
    const g = galaxy.sample(dir);
    const glow = g.r.mul(g.g.mul(0.75).oneMinus());
    const color = vec3(0.00012, 0.00018, 0.0005).toVar();
    color.addAssign(mix(vec3(0.009, 0.013, 0.028), vec3(0.03, 0.026, 0.024), smoothstep(0.3, 1.1, g.r)).mul(glow));

    // The Sun: a limb-darkened disc 0.53 degrees across, with a faint glare.
    const away = length(dir.sub(sunDirection));
    const inside = smoothstep(pixel.mul(-0.7).add(SUN_RADIUS), pixel.mul(0.7).add(SUN_RADIUS), away).oneMinus();
    const limb = away.div(SUN_RADIUS).min(1).pow(2).mul(0.45).oneMinus();
    color.addAssign(vec3(1.0, 0.93, 0.8).mul(inside).mul(limb).mul(40));
    // A painted glare: the tight halo always, the wide bloom-like one optional.
    const halo = exp(away.div(-0.009)).mul(0.9);
    const wide = exp(away.div(-0.022)).mul(0.8).add(exp(away.div(-0.09)).mul(0.07)).mul(glare);
    color.addAssign(vec3(1.0, 0.82, 0.55).mul(halo.add(wide)));
    return display(vec4(color, 1)).rgb;
  })();

  return {
    node,
    stars: createStars(),
    setGlare(on: boolean) {
      glare.value = on ? 1 : 0;
    },
    setPixelAngle(angle: number) {
      pixel.value = angle;
    },
  };
}
