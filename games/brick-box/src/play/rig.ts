import * as THREE from 'three';
import type { Stage } from '../render/stage';
import type { FaceId } from '../logic/types';
import { FACE_YAW } from '../render/palette';

export const PITCH_SIDE = 24;
export const PITCH_TOP = 62;
const PITCH_MIN = 4;
const PITCH_MAX = 80;

/**
 * The view: the box turns (yaw) on its turntable, the camera tilts (pitch)
 * and zooms. Everything eases toward its target. The box is framed inside
 * the free area between the top and bottom bars.
 */
export class Rig {
  yaw = 0;
  pitch = PITCH_SIDE;
  zoom = 1;
  tYaw = 0;
  tPitch = PITCH_SIDE;
  tZoom = 1;
  /** Free area insets in CSS px. */
  insetTop = 0;
  insetBottom = 0;
  insetLeft = 0;
  insetRight = 0;
  /** Radius of the sphere to keep in view. */
  radius = 8.6;
  private stage: Stage;
  readonly target = new THREE.Vector3(0, -0.6, 0);

  constructor(stage: Stage) {
    this.stage = stage;
  }

  jump(yaw: number, pitch = PITCH_SIDE) {
    this.yaw = this.tYaw = yaw;
    this.pitch = this.tPitch = pitch;
  }

  setPitch(p: number) {
    this.tPitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, p));
  }

  setZoom(z: number) {
    this.tZoom = Math.max(0.72, Math.min(1.6, z));
  }

  /** Turn by whole quarter turns from the nearest quarter. */
  turn(quarters: number) {
    const base = Math.round(this.tYaw / 90) * 90;
    this.tYaw = base + quarters * 90;
  }

  /** Bring a face round to the front (top: tilt up). */
  show(f: FaceId) {
    if (f === 'T') {
      if (this.tPitch < 50) this.tPitch = PITCH_TOP;
      return;
    }
    const want = FACE_YAW[f];
    const k = Math.round((this.tYaw - want) / 360);
    this.tYaw = want + k * 360;
    if (this.tPitch > 46) this.tPitch = PITCH_SIDE + 4;
  }

  /** Ease a drag-turn onto a quarter turn when it ends close to one. */
  snap() {
    const q = Math.round(this.tYaw / 90) * 90;
    if (Math.abs(q - this.tYaw) < 16) this.tYaw = q;
  }

  get settled(): boolean {
    return Math.abs(this.tYaw - this.yaw) < 0.4 && Math.abs(this.tPitch - this.pitch) < 0.4 && Math.abs(this.tZoom - this.zoom) < 0.004;
  }

  update(dt: number, root: THREE.Object3D) {
    const k = 1 - Math.exp(-dt * 8);
    this.yaw += (this.tYaw - this.yaw) * k;
    this.pitch += (this.tPitch - this.pitch) * k;
    this.zoom += (this.tZoom - this.zoom) * k;
    root.rotation.y = THREE.MathUtils.degToRad(this.yaw);
    this.place();
  }

  /** Camera position and framing for the current size and insets. */
  place() {
    const st = this.stage;
    const cam = st.camera;
    const w = st.width;
    const h = st.height;
    const freeH = Math.max(80, h - this.insetTop - this.insetBottom);
    const freeW = Math.max(80, w - this.insetLeft - this.insetRight);
    const half = THREE.MathUtils.degToRad(cam.fov / 2);
    const tv = Math.tan(half) * (freeH / h);
    const th = Math.tan(half) * (freeW / h);
    const fit = Math.min(tv, th * 0.94);
    const dist = (this.radius / Math.sin(Math.atan(fit))) / this.zoom;
    const p = THREE.MathUtils.degToRad(this.pitch);
    cam.position.set(this.target.x, this.target.y + Math.sin(p) * dist, this.target.z + Math.cos(p) * dist);
    cam.lookAt(this.target);
    cam.near = Math.max(0.5, dist - 30);
    cam.far = dist + 40;
    const dy = (this.insetBottom - this.insetTop) / 2;
    const dx = (this.insetRight - this.insetLeft) / 2;
    cam.setViewOffset(w, h, dx, dy, w, h);
    cam.updateProjectionMatrix();
  }
}
