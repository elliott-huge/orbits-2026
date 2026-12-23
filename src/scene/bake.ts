/**
 * Bakes procedural 3D noise into cube maps once, on the GPU. Sampling by
 * direction means there are no seams or pinching at the poles, and the
 * per-frame shaders stay cheap.
 */
import * as THREE from 'three/webgpu';
import { positionWorld } from 'three/tsl';

export async function bakeCube(
  renderer: THREE.WebGPURenderer,
  size: number,
  type: THREE.TextureDataType,
  field: (direction: THREE.Node<'vec3'>) => THREE.Node,
) {
  const target = new THREE.CubeRenderTarget(size, {
    type,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
  });
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  material.fragmentNode = field(positionWorld.normalize());
  const geometry = new THREE.SphereGeometry(10, 32, 16);
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, material));
  new THREE.CubeCamera(0.1, 100, target).update(renderer, scene);
  material.dispose();
  geometry.dispose();
  // Give the browser a frame between bakes so the page stays responsive.
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return target;
}
