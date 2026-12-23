/** A small on-screen marker so the Moon can be found from near Earth. */
import * as THREE from 'three/webgpu';

const view = new THREE.Vector3();
const ray = new THREE.Vector3();

export function createMoonLabel(button: HTMLButtonElement) {
  return (camera: THREE.PerspectiveCamera, moon: THREE.Vector3, width: number, height: number, focused: boolean) => {
    // Hidden while looking at the Moon, or while Earth is in the way.
    ray.copy(moon).sub(camera.position);
    const length = ray.length();
    ray.divideScalar(length);
    const along = -camera.position.dot(ray);
    const behindEarth = along > 0 && along < length && camera.position.lengthSq() - along * along < 1;
    if (focused || behindEarth) {
      button.hidden = true;
      return;
    }
    view.copy(moon).applyMatrix4(camera.matrixWorldInverse);
    const behind = view.z > 0;
    view.applyMatrix4(camera.projectionMatrix);
    let x = view.x * (behind ? -1 : 1);
    let y = view.y * (behind ? -1 : 1);
    const off = behind || Math.abs(x) > 0.92 || Math.abs(y) > 0.9;
    if (off) {
      const k = Math.max(Math.abs(x) / 0.92, Math.abs(y) / 0.9) || 1;
      x /= k;
      y /= k;
    }
    button.hidden = false;
    button.classList.toggle('offscreen', off);
    button.classList.toggle('flip', x > 0.6);
    button.style.setProperty('--angle', `${Math.atan2(-y, x)}rad`);
    button.style.transform = `translate(${((x + 1) / 2) * width}px, ${((1 - y) / 2) * height}px)`;
  };
}
