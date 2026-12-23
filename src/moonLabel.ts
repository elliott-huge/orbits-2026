/** A small on-screen marker so the Moon can be found from near Earth. */
import * as THREE from 'three/webgpu';

const view = new THREE.Vector3();
const ray = new THREE.Vector3();

const MARGIN = 26;

export function createMoonLabel(button: HTMLButtonElement) {
  return (
    camera: THREE.PerspectiveCamera,
    moon: THREE.Vector3,
    width: number,
    height: number,
    focused: boolean,
    panel: HTMLElement,
  ) => {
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
    // Screen position relative to the middle of the window, in pixels.
    let x = (view.x * (behind ? -1 : 1) * width) / 2;
    let y = (-view.y * (behind ? -1 : 1) * height) / 2;
    const maxX = width / 2 - MARGIN;
    const maxY = height / 2 - MARGIN;
    const off = behind || Math.abs(x) > maxX || Math.abs(y) > maxY;
    if (off) {
      // Slide along the line from the centre until it meets the window edge.
      const k = Math.max(Math.abs(x) / maxX, Math.abs(y) / maxY) || 1;
      x /= k;
      y /= k;
    }
    const angle = Math.atan2(y, x);
    x += width / 2;
    y += height / 2;
    // Never tuck the marker behind the control panel.
    const box = panel.getBoundingClientRect();
    if (x > box.left - MARGIN && x < box.right + MARGIN && y > box.top - MARGIN) y = box.top - MARGIN;

    button.hidden = false;
    button.classList.toggle('offscreen', off);
    button.classList.toggle('flip', x > width * 0.8);
    button.style.setProperty('--angle', `${angle}rad`);
    button.style.transform = `translate(${x}px, ${y}px)`;
  };
}
