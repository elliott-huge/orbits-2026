/** Starfield, Milky Way band and the Sun's disc, drawn as the background. */
import * as THREE from 'three/webgpu';
import {
  Fn, cubeTexture, dot, exp, floor, length, mix, mx_fractal_noise_float, normalWorldGeometry,
  normalize, pow, smoothstep, step, uniform, vec3, vec4,
} from 'three/tsl';
import { bakeCube } from './bake';
import { SUN_RADIUS, hash33, sunDirection } from './shading';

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

export async function createSky(renderer: THREE.WebGPURenderer) {
  const target = await bakeCube(renderer, 512, THREE.HalfFloatType, milkyWayField);
  const galaxy = cubeTexture(target.texture);
  /** Angle covered by one screen pixel, so stars stay crisp at any size. */
  const pixel = uniform(0.001);

  const stars = (dir: THREE.Node<'vec3'>, cells: number, density: THREE.Node<'float'>, seed: number) =>
    Fn(() => {
      const cell = floor(dir.mul(cells)).toVar();
      const h = hash33(cell.add(seed));
      const k = hash33(cell.add(seed + 71.7));
      const star = normalize(cell.add(h.mul(0.6).add(0.2)));
      const magnitude = pow(k.y, 6).mul(0.92).add(0.08);
      const radius = pixel.mul(magnitude.mul(0.9).add(0.75));
      const point = smoothstep(radius.mul(0.35), radius, length(dir.sub(star))).oneMinus();
      const tint = mix(vec3(0.65, 0.76, 1.0), vec3(1.0, 0.85, 0.65), k.z);
      return tint.mul(point).mul(magnitude).mul(step(k.x, density));
    })();

  const node = Fn(() => {
    const dir = normalize(normalWorldGeometry);
    const g = galaxy.sample(dir);
    const glow = g.r.mul(g.g.mul(0.75).oneMinus());
    const color = vec3(0.00012, 0.00018, 0.0005).toVar();
    color.addAssign(mix(vec3(0.009, 0.013, 0.028), vec3(0.03, 0.026, 0.024), smoothstep(0.3, 1.1, g.r)).mul(glow));
    color.addAssign(stars(dir, 38, uniform(0.22), 3.1).mul(1.5));
    color.addAssign(stars(dir, 95, glow.mul(0.3).add(0.14), 17.9).mul(0.6));
    color.addAssign(stars(dir, 230, glow.mul(0.55).add(0.03), 41.3).mul(0.22));

    // The Sun: a limb-darkened disc 0.53 degrees across, with a faint glare.
    const away = length(dir.sub(sunDirection));
    const inside = smoothstep(pixel.mul(-0.7).add(SUN_RADIUS), pixel.mul(0.7).add(SUN_RADIUS), away).oneMinus();
    const limb = away.div(SUN_RADIUS).min(1).pow(2).mul(0.45).oneMinus();
    color.addAssign(vec3(1.0, 0.93, 0.8).mul(inside).mul(limb).mul(40));
    color.addAssign(vec3(1.0, 0.82, 0.55).mul(exp(away.div(-0.009)).mul(0.9).add(exp(away.div(-0.06)).mul(0.035))));
    return color;
  })();

  return {
    node,
    setPixelAngle(angle: number) {
      pixel.value = angle;
    },
  };
}
