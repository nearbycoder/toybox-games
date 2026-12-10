import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** Return true to keep animating. */
export type Animator = (dt: number, now: number) => boolean;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const PITCH_MIN = 0.12;
export const PITCH_MAX = 1.36;

/**
 * Renderer, scene and an orbit camera, drawn on demand: frames render only
 * while something animates or after request(). Drops to low quality when the
 * frame rate stays under 40 fps.
 */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  readonly key: THREE.DirectionalLight;
  quality: 'high' | 'low' = 'high';
  width = 1;
  height = 1;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  // Orbit
  yaw = 0.62;
  pitch = 0.62;
  zoom = 1;
  readonly target = new THREE.Vector3();
  /** Half extents of the box that must stay in view. */
  readonly half = new THREE.Vector3(2, 1, 2);
  private fitDist = 10;
  onCameraMove: (() => void) | null = null;
  onCameraSettle: (() => void) | null = null;
  private settleTimer = 0;

  private anims = new Set<Animator>();
  private raf = 0;
  private last = 0;
  private slowWindow: number[] = [];
  private forced: 'high' | 'low' | null;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x000000, 0);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.6;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cdbf, 0.95));
    this.key = new THREE.DirectionalLight(0xffffff, 1.55);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0005;
    this.key.shadow.normalBias = 0.025;
    this.scene.add(this.key);
    this.scene.add(this.key.target);

    const q = new URLSearchParams(location.search).get('quality');
    this.forced = q === 'low' || q === 'high' ? q : null;
    this.setQuality(this.forced ?? 'high');
  }

  setQuality(q: 'high' | 'low') {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 2) : Math.min(dpr, 1.25));
    this.renderer.shadowMap.enabled = q === 'high';
    this.key.castShadow = q === 'high';
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (m) m.needsUpdate = true;
    });
    this.resize(this.width, this.height);
  }

  /** Frame a box: centre and half extents (cells). */
  frameBox(center: THREE.Vector3, half: THREE.Vector3) {
    this.target.copy(center);
    this.half.copy(half);
    const r = Math.max(half.x, half.y, half.z) * 1.9 + 2;
    const cam = this.key.shadow.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = 0.5;
    cam.far = 60;
    cam.updateProjectionMatrix();
    this.key.target.position.copy(center);
    this.key.position.copy(center).add(new THREE.Vector3(-5, 13, 7));
    this.refit();
  }

  setInsets(ins: Insets) {
    this.insets = ins;
    this.refit();
  }

  /**
   * Pick a distance that keeps the box in the free area for every yaw and
   * any pitch the player can reach, so orbiting never pumps the zoom.
   */
  refit() {
    const W = this.width;
    const H = this.height;
    const ins = this.insets;
    const fw = Math.max(40, W - ins.left - ins.right);
    const fh = Math.max(40, H - ins.top - ins.bottom);
    const vfov = (this.camera.fov * Math.PI) / 180;
    // Free area as a fraction of the full view.
    const tanV = Math.tan(vfov / 2) * (fh / H);
    const tanH = Math.tan(vfov / 2) * (W / H) * (fw / W);
    const hx = this.half.x;
    const hy = this.half.y;
    const hz = this.half.z;
    let need = 0;
    for (let yi = 0; yi < 12; yi++) {
      const yaw = (yi / 12) * Math.PI * 2;
      for (const pitch of [0.38, 0.62, 0.9]) {
        // Camera basis for this view.
        const fwd = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
        const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
        const up = new THREE.Vector3().crossVectors(right, fwd);
        for (const sx of [-1, 1])
          for (const sy of [-1, 1])
            for (const sz of [-1, 1]) {
              const p = new THREE.Vector3(sx * hx, sy * hy, sz * hz);
              const depth = -p.dot(fwd); // distance in front of the target plane
              const d1 = Math.abs(p.dot(right)) / tanH + depth;
              const d2 = Math.abs(p.dot(up)) / tanV + depth;
              need = Math.max(need, d1, d2);
            }
      }
    }
    this.fitDist = need * 1.02;
    this.resize(W, H);
  }

  resize(w: number, h: number) {
    this.width = Math.max(1, w);
    this.height = Math.max(1, h);
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    // Shift the picture so the target sits in the middle of the free area.
    const ins = this.insets;
    const dx = (ins.left - ins.right) / 2;
    const dy = (ins.top - ins.bottom) / 2;
    this.camera.setViewOffset(this.width, this.height, -dx, -dy, this.width, this.height);
    this.camera.updateProjectionMatrix();
    this.placeCamera();
  }

  placeCamera() {
    const d = this.fitDist / this.zoom;
    const cp = Math.cos(this.pitch);
    this.camera.position.set(
      this.target.x + d * Math.sin(this.yaw) * cp,
      this.target.y + d * Math.sin(this.pitch),
      this.target.z + d * Math.cos(this.yaw) * cp,
    );
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    this.onCameraMove?.();
    this.request();
    clearTimeout(this.settleTimer);
    this.settleTimer = window.setTimeout(() => this.onCameraSettle?.(), 160);
  }

  orbit(dYaw: number, dPitch: number) {
    this.yaw += dYaw;
    this.pitch = Math.min(PITCH_MAX, Math.max(PITCH_MIN, this.pitch + dPitch));
    this.placeCamera();
  }

  setZoom(z: number) {
    this.zoom = Math.min(1.6, Math.max(0.75, z));
    this.placeCamera();
  }

  private camAnim: Animator | null = null;
  /** Ease the view to a yaw/pitch. */
  turnTo(yaw: number, pitch: number, ms = 380) {
    const y0 = this.yaw;
    const p0 = this.pitch;
    let t = 0;
    if (this.camAnim) this.anims.delete(this.camAnim);
    const a: Animator = (dt) => {
      t = Math.min(1, t + (dt * 1000) / ms);
      const k = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.yaw = y0 + (yaw - y0) * k;
      this.pitch = p0 + (pitch - p0) * k;
      this.placeCamera();
      return t < 1;
    };
    this.camAnim = a;
    this.add(a);
  }

  request() {
    this.schedule();
  }

  add(a: Animator) {
    this.anims.add(a);
    this.schedule();
  }

  remove(a: Animator) {
    this.anims.delete(a);
  }

  get animating() {
    return this.anims.size > 0;
  }

  private schedule() {
    if (!this.raf) this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 1 / 60;
    if (this.last && this.anims.size) this.trackFrame(now - this.last);
    this.last = now;
    for (const a of [...this.anims]) {
      let keep = false;
      try {
        keep = a(dt, now);
      } catch (e) {
        console.error(e);
      }
      if (!keep) this.anims.delete(a);
    }
    this.renderer.render(this.scene, this.camera);
    if (this.anims.size) this.schedule();
    else this.last = 0;
  };

  private trackFrame(ms: number) {
    if (this.forced || this.quality === 'low' || document.hidden) return;
    this.slowWindow.push(ms);
    if (this.slowWindow.length < 90) return;
    const avg = this.slowWindow.reduce((a, b) => a + b, 0) / this.slowWindow.length;
    this.slowWindow = [];
    if (avg > 1000 / 40) this.setQuality('low');
  }
}
