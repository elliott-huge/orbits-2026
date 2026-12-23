import * as THREE from 'three/webgpu';
import {
  Fn, abs, cameraPosition, clamp, cross, cubeTexture, dot, exp, float, floor, max, mix,
  modelWorldMatrix, mx_fractal_noise_float, mx_noise_float, normalize, positionLocal,
  positionWorld, select, smoothstep, step, vec2, vec3, vec4,
} from 'three/tsl';
import { MOON_RADIUS } from '../ephemeris';
import { bakeCube } from './bake';
import { earthShadowAt, hash33, saturateDot, sunColor, sunDirection } from './shading';

export interface MoonDetail {
  size: number;
  craterLayers: number;
}

/** [cells per unit, share of cells with a crater, depth] */
const LAYERS: [number, number, number][] = [
  [2.6, 0.45, 0.05],
  [5.5, 0.5, 0.045],
  [11, 0.6, 0.026],
  [23, 0.7, 0.013],
  [47, 0.7, 0.0065],
  [95, 0.7, 0.0032],
];

/** One octave of craters: returns (height, brightness). */
function craters(p: THREE.Node<'vec3'>, scale: number, chance: number, depth: number, seed: number) {
  return Fn(() => {
    const q = p.mul(scale).add(seed);
    const base = floor(q.sub(0.5)).toVar();
    const total = vec2(0).toVar();
    for (let corner = 0; corner < 8; corner++) {
      const cell = base.add(vec3(corner & 1, (corner >> 1) & 1, (corner >> 2) & 1));
      const h = hash33(cell);
      const k = hash33(cell.add(127.1));
      const centre = cell.add(h.mul(0.5).add(0.25));
      const radius = k.x.mul(k.x).mul(0.34).add(0.16);
      const d = q.sub(centre).length().div(radius);
      const exists = step(k.y, chance);
      const bowl = clamp(d.mul(d).sub(1), -0.75, 0);
      const rim = exp(d.sub(1.05).div(0.17).pow(2).negate()).mul(0.3);
      const fresh = step(0.9, k.z);
      const ejecta = exp(d.mul(-1.3)).mul(fresh).mul(1.4).add(rim.mul(0.35));
      total.addAssign(vec2(bowl.add(rim).mul(radius).mul(2.4), ejecta).mul(exists));
    }
    return total.mul(vec2(depth, 1));
  })();
}

/** R: height, G: albedo. */
function moonField(layers: number) {
  return (p: THREE.Node<'vec3'>) =>
    Fn(() => {
      // Dark lava plains, favouring the side that faces Earth (+X).
      const seas = mx_fractal_noise_float(p.mul(1.7).add(5.3), 6, 2.1, 0.55, 1).add(p.x.mul(0.14));
      const maria = smoothstep(0.03, 0.16, seas);
      const jitter = mx_fractal_noise_float(p.mul(9), 4, 2, 0.55, 1).mul(0.06);
      const wobbled = p.add(vec3(jitter.mul(0.5), jitter.mul(-0.4), jitter.mul(0.3)));

      const sum = vec2(0).toVar();
      LAYERS.slice(0, layers).forEach(([scale, chance, depth], i) => {
        const layer = craters(wobbled, scale, chance, depth, i * 17.3);
        // Lava flooded most of the big craters inside the maria.
        const keep = i < 3 ? maria.mul(0.75).oneMinus() : float(1);
        sum.addAssign(layer.mul(vec2(keep, keep.mul(i < 4 ? 1 : 0.5))));
      });

      const rough = mx_fractal_noise_float(p.mul(14), 5, 2.1, 0.6, 1);
      const height = sum.x.add(rough.mul(0.006)).sub(maria.mul(0.01));
      const mottling = mx_fractal_noise_float(p.mul(4).add(9.1), 5, 2, 0.6, 1).mul(0.07);
      const tone = mix(float(0.3), float(0.095), maria).add(mottling).add(rough.mul(0.02));
      const albedo = clamp(tone.add(sum.y.mul(0.07)), 0.03, 0.75);
      return vec4(height, albedo, 0, 1);
    })();
}

export async function createMoon(renderer: THREE.WebGPURenderer, detail: MoonDetail) {
  const bake = (d: MoonDetail) => bakeCube(renderer, d.size, THREE.HalfFloatType, moonField(d.craterLayers));
  let target = await bake(detail);
  const surface = cubeTexture(target.texture);

  const material = new THREE.MeshBasicNodeMaterial();
  material.colorNode = Fn(() => {
    const dir = normalize(positionLocal);
    const s = surface.sample(dir);
    const axis = select(abs(dir.y).lessThan(0.99), vec3(0, 1, 0), vec3(1, 0, 0));
    const t1 = normalize(cross(axis, dir));
    const t2 = cross(dir, t1);
    const e = float(0.004);
    const d1 = surface.sample(dir.add(t1.mul(e))).r.sub(s.r);
    const d2 = surface.sample(dir.add(t2.mul(e))).r.sub(s.r);
    const bumped = normalize(dir.sub(t1.mul(d1).add(t2.mul(d2)).div(e).mul(0.75)));

    const toWorld = (v: THREE.Node<'vec3'>) => normalize(modelWorldMatrix.mul(vec4(v, 0)).xyz);
    const normal = toWorld(bumped);
    const view = normalize(cameraPosition.sub(positionWorld));
    const facing = dot(toWorld(dir), sunDirection);
    const mu0 = saturateDot(normal, sunDirection);
    const mu = saturateDot(normal, view);
    // Lunar dust reflects far more evenly than a Lambert surface.
    const lommel = mu0.div(max(mu0.add(mu), 0.001)).mul(1.5);
    const diffuse = mix(mu0, lommel, 0.55).mul(smoothstep(-0.05, 0.08, facing));
    const visible = earthShadowAt(positionWorld);

    const grain = mx_noise_float(dir.mul(260)).mul(0.08).add(1);
    const albedo = s.g.mul(grain);
    const tone = vec3(albedo, albedo.mul(0.985), albedo.mul(0.96));
    const color = tone.mul(sunColor).mul(diffuse).mul(visible).mul(1.9).toVar();
    // Earthshine at night, and the copper glow of a total lunar eclipse.
    color.addAssign(tone.mul(vec3(0.012, 0.018, 0.03)));
    color.addAssign(tone.mul(vec3(0.16, 0.035, 0.01)).mul(visible.oneMinus()).mul(mu0));
    return vec4(color, 1);
  })();

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(MOON_RADIUS, 128, 96), material);
  return {
    mesh,
    async setDetail(next: MoonDetail) {
      const baked = await bake(next);
      surface.value = baked.texture;
      target.dispose();
      target = baked;
    },
  };
}
