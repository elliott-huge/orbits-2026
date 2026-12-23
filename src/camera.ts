import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { MOON_RADIUS, equatorOrientation } from './ephemeris';

export type Body = 'earth' | 'moon';

const RADIUS: Record<Body, number> = { earth: 1, moon: MOON_RADIUS };
/** Share of the half view that the body's radius fills when focused. */
const FILL: Record<Body, number> = { earth: 0.54, moon: 0.62 };
const TRANSITION_SECONDS = 1.6;
const UP = new THREE.Vector3(0, 1, 0);

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
  readonly controls: OrbitControls;
  focus: Body = 'earth';

  private readonly last = new THREE.Vector3();
  private transition: null | {
    t: number;
    target: THREE.Vector3;
    offset: THREE.Vector3;
    toOffset: THREE.Vector3;
  } = null;
  private freeHeight = 1;
  private freeWidth = 1;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly positions: Record<Body, THREE.Vector3>,
    private readonly touchOnly: boolean,
  ) {
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.rotateSpeed = 0.6;
    this.controls.zoomSpeed = 0.9;
    this.controls.maxDistance = 400;
    if (touchOnly) {
      // Phones and tablets: one finger looks around the focused body, nothing else.
      this.controls.enableZoom = false;
      this.controls.enablePan = false;
      this.controls.touches.TWO = null;
    }
  }

  /** `covered` is the number of pixels hidden behind the control panel. */
  resize(width: number, height: number, covered: { left: number; bottom: number }) {
    this.camera.aspect = width / height;
    this.freeWidth = (width - covered.left) / width;
    this.freeHeight = (height - covered.bottom) / height;
    // Shift the picture so the focused body sits in the middle of the free area.
    if (covered.left || covered.bottom) {
      this.camera.setViewOffset(width, height, -covered.left / 2, covered.bottom / 2, width, height);
    } else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  private framingDistance(body: Body) {
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const halfAngle = Math.atan(tanV * Math.min(this.freeHeight, this.camera.aspect * this.freeWidth));
    return RADIUS[body] / Math.sin(halfAngle * FILL[body]);
  }

  /** A viewpoint off to one side of the Sun, so the day/night line is in view. */
  private framingOffset(body: Body, sun: THREE.Vector3) {
    // For Earth, "up" is its axis, so the view looks down on the ring.
    const up = body === 'earth' ? UP.clone().applyQuaternion(equatorOrientation) : UP;
    const level = sun.clone().addScaledVector(up, -sun.dot(up)).normalize();
    const side = new THREE.Vector3().crossVectors(level, up).normalize();
    const angle = body === 'earth' ? 1.2 : 0.75;
    return new THREE.Vector3()
      .addScaledVector(level, Math.cos(angle))
      .addScaledVector(side, Math.sin(angle))
      .addScaledVector(up, body === 'earth' ? 0.42 : 0.2)
      .setLength(this.framingDistance(body));
  }

  setFocus(body: Body, sun: THREE.Vector3, instant: boolean) {
    this.focus = body;
    this.controls.minDistance = RADIUS[body] * 1.35;
    const toOffset = this.framingOffset(body, sun);
    this.last.copy(this.positions[body]);
    // Drop any leftover damped motion before taking over.
    this.controls.enableDamping = false;
    this.controls.update();
    this.controls.enableDamping = true;

    if (instant) {
      this.controls.target.copy(this.positions[body]);
      this.camera.position.copy(this.positions[body]).add(toOffset);
      this.transition = null;
      this.controls.enabled = true;
      this.controls.update();
      return;
    }
    this.transition = {
      t: 0,
      target: this.controls.target.clone().sub(this.positions[body]),
      offset: this.camera.position.clone().sub(this.controls.target),
      toOffset,
    };
    this.controls.enabled = false;
  }

  update(dt: number) {
    const body = this.positions[this.focus];
    const tr = this.transition;
    if (tr) {
      tr.t = Math.min(1, tr.t + dt / TRANSITION_SECONDS);
      const k = tr.t * tr.t * (3 - 2 * tr.t);
      this.controls.target.copy(tr.target).multiplyScalar(1 - k).add(body);
      const from = tr.offset.length();
      const length = from * Math.pow(tr.toOffset.length() / from, k);
      const turn = new THREE.Quaternion().setFromUnitVectors(
        tr.offset.clone().normalize(),
        tr.toOffset.clone().normalize(),
      );
      const part = new THREE.Quaternion().slerp(turn, k);
      this.camera.position
        .copy(tr.offset)
        .applyQuaternion(part)
        .setLength(length)
        .add(this.controls.target);
      this.camera.lookAt(this.controls.target);
      if (tr.t === 1) {
        this.transition = null;
        this.controls.enabled = true;
      }
    } else {
      // Ride along with the body as it moves.
      const move = body.clone().sub(this.last);
      this.camera.position.add(move);
      this.controls.target.add(move);
      // Frame rate independent version of a 0.1-per-frame damping at 60 fps.
      this.controls.dampingFactor = 1 - Math.pow(0.9, dt * 60);
      this.controls.update();
    }
    this.last.copy(body);
    if (!this.touchOnly) this.keepOutside('earth');
    if (!this.touchOnly) this.keepOutside('moon');
    this.updateClipPlanes();
  }

  /** Panning can move the orbit centre anywhere; never let the camera enter a body. */
  private keepOutside(body: Body) {
    const centre = this.positions[body];
    const min = RADIUS[body] * 1.12;
    if (this.camera.position.distanceTo(centre) < min) {
      this.camera.position.sub(centre).setLength(min).add(centre);
    }
  }

  /** Keep the near plane as far out as is safe: better depth precision, no flicker. */
  private updateClipPlanes() {
    const p = this.camera.position;
    const earth = p.length();
    const moon = p.distanceTo(this.positions.moon) - MOON_RADIUS;
    const ring = Math.max(0.02, earth - 3.1);
    const near = THREE.MathUtils.clamp(Math.min(earth - 1.02, moon, ring) * 0.2, 0.004, 0.5);
    if (Math.abs(near - this.camera.near) > this.camera.near * 0.05) {
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }
  }
}
