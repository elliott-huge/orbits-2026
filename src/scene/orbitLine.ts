import * as THREE from 'three/webgpu';
import { MOON_DISTANCE } from '../ephemeris';

export function createOrbitLine(cssColor: string) {
  const points = Array.from({ length: 721 }, (_, i) => {
    const a = (i / 720) * Math.PI * 2;
    return new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(MOON_DISTANCE);
  });
  const material = new THREE.LineBasicNodeMaterial({
    // Written to the screen as-is, so keep the theme's sRGB values.
    color: new THREE.Color().setStyle(cssColor, THREE.LinearSRGBColorSpace),
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  return new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), material);
}
