/**
 * Low-precision Sun and Moon positions, good to a degree or so: enough for
 * phases and eclipse seasons to land on roughly the right dates.
 *
 * World axes: +X points to the March equinox, +Y to the ecliptic north pole,
 * and ecliptic longitude increases from +X towards -Z. 1 unit = 1 Earth radius.
 */
import * as THREE from 'three/webgpu';

export const MOON_RADIUS = 0.2727;
export const MOON_DISTANCE = 60.3;
export const AXIAL_TILT = THREE.MathUtils.degToRad(23.4);
const MOON_INCLINATION = THREE.MathUtils.degToRad(5.145);

const rad = THREE.MathUtils.degToRad;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const tilt = new THREE.Quaternion().setFromAxisAngle(X, -AXIAL_TILT);
const spin = new THREE.Quaternion();
const node = new THREE.Quaternion();

/** Days since the J2000 epoch (2000-01-01 12:00 UTC). */
const daysJ2000 = (timeMs: number) => timeMs / 86_400_000 - 10957.5;

export function sunDirection(timeMs: number, out: THREE.Vector3) {
  const d = daysJ2000(timeMs);
  const g = rad(357.528 + 0.9856003 * d);
  const lon = rad(280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
  return out.set(Math.cos(lon), 0, -Math.sin(lon));
}

/** Earth orientation: 23.4 degree tilt, one turn per sidereal day. */
export function earthOrientation(timeMs: number, out: THREE.Quaternion) {
  const turns = (280.46061837 + 360.98564736629 * daysJ2000(timeMs)) / 360;
  spin.setFromAxisAngle(Y, (turns - Math.floor(turns)) * Math.PI * 2);
  return out.copy(tilt).multiply(spin);
}

export const equatorOrientation = tilt.clone();

/** Orientation of the Moon's orbital plane (inclination plus drifting node). */
export function moonOrbitPlane(timeMs: number, out: THREE.Quaternion) {
  const omega = rad(125.045 - 0.0529538 * daysJ2000(timeMs));
  node.setFromAxisAngle(Y, omega);
  return out.setFromAxisAngle(X, MOON_INCLINATION).premultiply(node);
}

export function moonPosition(timeMs: number, out: THREE.Vector3) {
  const d = daysJ2000(timeMs);
  const meanLon = 218.316 + 13.176396 * d;
  const anomaly = rad(134.963 + 13.064993 * d);
  const elongation = rad(297.85 + 12.190749 * d);
  const lon =
    meanLon +
    6.289 * Math.sin(anomaly) +
    1.274 * Math.sin(2 * elongation - anomaly) +
    0.658 * Math.sin(2 * elongation);
  const u = rad(lon - (125.045 - 0.0529538 * d));
  const omega = rad(125.045 - 0.0529538 * d);
  node.setFromAxisAngle(Y, omega);
  out.set(Math.cos(u), 0, -Math.sin(u)).multiplyScalar(MOON_DISTANCE);
  return out.applyAxisAngle(X, MOON_INCLINATION).applyQuaternion(node);
}
