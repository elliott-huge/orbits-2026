/** A fictional ring of rocks. All motion happens in the vertex shader. */
import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cos, cross, dFdx, dFdy, dot, faceforward, max, normalize,
  positionLocal, positionWorld, sin, uniform, vec3, vec4,
} from 'three/tsl';
import { MOON_DISTANCE, equatorOrientation } from '../ephemeris';
import { earthShadowAt, moonShadowAt, sunColor, sunDirection } from './shading';

const INNER = 1.5;
const OUTER = 3.0;
const VARIANTS = 4;

/** Deterministic random numbers, so the ring is the same on every visit. */
function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rockShape(random: () => number) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const position = geometry.getAttribute('position');
  const moved = new Map<string, number>();
  const stretch = [1 + random() * 0.5, 0.55 + random() * 0.4, 0.7 + random() * 0.5];
  for (let i = 0; i < position.count; i++) {
    const v = [position.getX(i), position.getY(i), position.getZ(i)];
    const key = v.map((n) => n.toFixed(3)).join();
    let bump = moved.get(key);
    if (bump === undefined) moved.set(key, (bump = 0.6 + random() * 0.75));
    position.setXYZ(i, v[0] * bump * stretch[0], v[1] * bump * stretch[1], v[2] * bump * stretch[2]);
  }
  return geometry;
}

export function createRing(total: number) {
  const random = mulberry32(20261223);
  const time = uniform(0);
  const group = new THREE.Group();
  group.quaternion.copy(equatorOrientation);

  const material = new THREE.MeshBasicNodeMaterial();
  material.positionNode = Fn(() => {
    const orbit = attribute<'vec4'>('orbit', 'vec4'); // radius, phase, inclination, node
    const motion = attribute<'vec4'>('motion', 'vec4'); // rate (rad/day), size, spin rate, shade
    const axis = attribute<'vec3'>('axis', 'vec3');

    const spin = motion.z.mul(time);
    const local = positionLocal.mul(motion.y);
    const rock = local.mul(cos(spin))
      .add(cross(axis, local).mul(sin(spin)))
      .add(axis.mul(dot(axis, local)).mul(cos(spin).oneMinus()));

    const angle = orbit.y.add(motion.x.mul(time));
    const x = cos(angle).mul(orbit.x);
    const z = sin(angle).mul(orbit.x).negate();
    const y = z.mul(sin(orbit.z)).negate();
    const flat = z.mul(cos(orbit.z));
    const centre = vec3(
      x.mul(cos(orbit.w)).add(flat.mul(sin(orbit.w))),
      y,
      flat.mul(cos(orbit.w)).sub(x.mul(sin(orbit.w))),
    );
    return centre.add(rock);
  })();

  material.colorNode = Fn(() => {
    const view = normalize(cameraPosition.sub(positionWorld));
    // Flat facets straight from screen-space derivatives.
    const facet = normalize(cross(dFdx(positionWorld), dFdy(positionWorld)));
    const normal = faceforward(facet, view.negate(), facet);
    const shade = attribute<'vec4'>('motion', 'vec4').w;
    const rock = vec3(0.21, 0.18, 0.155).mul(shade);
    const sunlight = earthShadowAt(positionWorld).mul(moonShadowAt(positionWorld));
    const diffuse = max(dot(normal, sunDirection), 0).mul(sunlight);
    // Blue light bounced up from Earth's day side.
    const down = normalize(positionWorld).negate();
    const bounce = max(dot(normal, down), 0).mul(max(dot(down.negate(), sunDirection), 0)).mul(sunlight);
    const color = rock.mul(sunColor).mul(diffuse).mul(2.2)
      .add(rock.mul(vec3(0.08, 0.16, 0.32)).mul(bounce))
      .add(rock.mul(0.012));
    return vec4(color, 1);
  })();

  const meshes: THREE.Mesh<THREE.InstancedBufferGeometry>[] = [];
  const perVariant = Math.ceil(total / VARIANTS);
  for (let v = 0; v < VARIANTS; v++) {
    const shape = rockShape(random);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', shape.getAttribute('position'));
    geometry.setAttribute('normal', shape.getAttribute('normal'));
    const orbit = new Float32Array(perVariant * 4);
    const motion = new Float32Array(perVariant * 4);
    const axis = new Float32Array(perVariant * 3);
    for (let i = 0; i < perVariant; i++) {
      // Two dense bands with a thinner gap, plus a sparse scatter.
      const pick = random();
      const tri = (random() + random()) / 2;
      const radius =
        pick < 0.42 ? 1.62 + tri * 0.55 : pick < 0.82 ? 2.3 + tri * 0.55 : INNER + random() * (OUTER - INNER);
      const tilt = (random() - 0.5) * (random() < 0.92 ? 0.07 : 0.3);
      orbit.set([radius, random() * Math.PI * 2, tilt, random() * Math.PI * 2], i * 4);
      // Kepler: inner rocks go round faster.
      const periodDays = 27.321661 * Math.pow(radius / MOON_DISTANCE, 1.5);
      const rate = ((Math.PI * 2) / periodDays) * (0.96 + random() * 0.08);
      const size = 0.0052 + 0.022 * Math.pow(random(), 5) + 0.003 * random();
      motion.set([rate, size, (random() - 0.5) * 90, 0.45 + random() * 0.9], i * 4);
      const a = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize();
      axis.set([a.x, a.y, a.z], i * 3);
    }
    geometry.setAttribute('orbit', new THREE.InstancedBufferAttribute(orbit, 4));
    geometry.setAttribute('motion', new THREE.InstancedBufferAttribute(motion, 4));
    geometry.setAttribute('axis', new THREE.InstancedBufferAttribute(axis, 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    meshes.push(mesh);
    group.add(mesh);
  }

  const setCount = (count: number) => {
    for (const mesh of meshes) mesh.geometry.instanceCount = Math.min(perVariant, Math.ceil(count / VARIANTS));
  };
  setCount(total);

  return {
    group,
    setCount,
    update(elapsedDays: number) {
      time.value = elapsedDays;
    },
  };
}
