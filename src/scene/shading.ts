/** Lighting inputs and helpers shared by every shader. */
import * as THREE from 'three/webgpu';
import { Fn, atan, cross, dot, float, fract, length, max, min, renderOutput, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import { MOON_RADIUS } from '../ephemeris';

/** The one directional light: a unit vector towards the Sun. */
export const sunDirection = uniform(new THREE.Vector3(1, 0, 0));
export const moonCentre = uniform(new THREE.Vector3(60.3, 0, 0));
export const sunColor = vec3(1.0, 0.96, 0.9);
/** Angular radius of the Sun's disc, radians (0.53 degrees across). */
export const SUN_RADIUS = 0.004625;

type V3 = THREE.Node<'vec3'>;
type F = THREE.Node<'float'>;

/**
 * Fraction of the Sun's disc visible from `point` past a sphere: an analytic
 * eclipse with umbra, penumbra and annular cases.
 */
export const sphereShadow = (point: V3, centre: V3, radius: F) =>
  Fn(() => {
    const toCentre = centre.sub(point);
    const distance = length(toCentre);
    const direction = toCentre.div(distance);
    const occluder = min(radius.div(distance), 0.999).asin();
    const separation = atan(length(cross(sunDirection, direction)), dot(sunDirection, direction));
    const overlap = smoothstep(
      occluder.sub(SUN_RADIUS).abs(),
      occluder.add(SUN_RADIUS),
      separation,
    ).oneMinus();
    const deepest = min(occluder.div(SUN_RADIUS).pow(2), 1.0);
    return overlap.mul(deepest).oneMinus();
  })();

export const moonShadowAt = (point: V3) => sphereShadow(point, moonCentre, float(MOON_RADIUS));
export const earthShadowAt = (point: V3) => sphereShadow(point, vec3(0), float(1));

/** Cheap, stable 3D to 3D hash in [0, 1). */
export const hash33 = (p: V3) =>
  Fn(() => {
    const q = fract(p.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
    q.addAssign(dot(q, q.yxz.add(33.33)));
    return fract(q.xxy.add(q.yxx).mul(q.zyx));
  })();

/**
 * Tone maps and encodes a colour inside the material, so the scene draws
 * straight to the screen with no off-screen buffer or output pass.
 */
export const display = (colour: THREE.Node<'vec4'>) => {
  const out = renderOutput(colour, THREE.ACESFilmicToneMapping, THREE.SRGBColorSpace);
  return vec4(out.rgb, colour.a);
};

export const saturateDot = (a: V3, b: V3) => max(dot(a, b), 0.0);
