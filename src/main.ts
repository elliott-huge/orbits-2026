import * as THREE from 'three/webgpu';
import './theme.css';
import './style.css';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
await renderer.init();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
camera.position.set(0, 0, 4);

const sun = new THREE.DirectionalLight(0xffffff, 3);
sun.position.set(1, 0.4, 0.7);
scene.add(sun, new THREE.Mesh(new THREE.SphereGeometry(1, 96, 64), new THREE.MeshStandardNodeMaterial({ color: 0x3366aa })));

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();
renderer.setAnimationLoop(() => renderer.render(scene, camera));
