// The Three.js stage: one transparent canvas over the workshop backdrop, a
// camera that fits the current lock into the space the HUD leaves free, soft
// studio lighting, picking, and a frame loop that drives the views' springs.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { View } from './view';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
  readonly canvas: HTMLCanvasElement;
  view: View | null = null;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private w = 1;
  private h = 1;
  private last = performance.now();
  private shakeAmt = 0;
  private camBase = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  /** Smoothly blended camera distance/target when views change. */
  private camLerp = 1;
  private camFrom = { pos: new THREE.Vector3(), target: new THREE.Vector3() };
  private running = false;
  private ray = new THREE.Raycaster();
  /** Extra per-frame callbacks (reward sparkles etc.). */
  readonly tickers = new Set<(dt: number) => void>();

  constructor(parent: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.setClearColor(0x000000, 0);
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'gl';
    parent.append(this.canvas);

    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    pm.dispose();
    this.scene.environmentIntensity = 0.9;
    const hemi = new THREE.HemisphereLight(0xfff4e0, 0x8a6a48, 0.9);
    const key = new THREE.DirectionalLight(0xfff1dc, 1.6);
    key.position.set(-4, 8, 7);
    const rim = new THREE.DirectionalLight(0xcfe4ff, 0.7);
    rim.position.set(6, 3, -5);
    this.scene.add(hemi, key, rim);
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.fit(true);
  }

  setInsets(ins: Insets) {
    this.insets = ins;
    this.fit(false);
  }

  setView(v: View | null, instant = false) {
    if (this.view) {
      this.scene.remove(this.view.group);
      this.view.dispose();
    }
    this.view = v;
    if (v) this.scene.add(v.group);
    this.fit(instant);
    this.start();
  }

  /** Frame the view's bounds inside the free rectangle. */
  fit(instant: boolean) {
    const v = this.view;
    if (!v) return;
    const box = v.bounds();
    const center = box.getCenter(new THREE.Vector3());
    const yaw = v.camYaw;
    const pitch = v.camPitch;
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right).normalize();
    let hx = 0;
    let hy = 0;
    let hz = 0;
    for (let i = 0; i < 8; i++) {
      const p = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(center);
      hx = Math.max(hx, Math.abs(p.dot(right)));
      hy = Math.max(hy, Math.abs(p.dot(up)));
      hz = Math.max(hz, Math.abs(p.dot(dir)));
    }
    const { top, right: ri, bottom, left } = this.insets;
    const fw = Math.max(80, this.w - left - ri);
    const fh = Math.max(80, this.h - top - bottom);
    const tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const th = tv * (this.w / this.h);
    const dist = Math.max(hy / (tv * (fh / this.h)), hx / (th * (fw / this.w))) * v.margin + hz;
    this.camera.setViewOffset(this.w, this.h, -(left - ri) / 2, -(top - bottom) / 2, this.w, this.h);
    this.camera.updateProjectionMatrix();
    const pos = center.clone().addScaledVector(dir, dist);
    if (instant) {
      this.camLerp = 1;
      this.camBase.copy(pos);
      this.camTarget.copy(center);
    } else {
      this.camFrom.pos.copy(this.camera.position);
      this.camFrom.target.copy(this.camTarget);
      this.camBase.copy(pos);
      this.camLerp = 0;
      this.pendingTarget.copy(center);
    }
    if (instant) this.applyCamera(0);
  }
  private pendingTarget = new THREE.Vector3();

  private applyCamera(dt: number) {
    if (this.camLerp < 1) {
      this.camLerp = Math.min(1, this.camLerp + dt * 2.2);
      const t = 1 - Math.pow(1 - this.camLerp, 3);
      this.camera.position.lerpVectors(this.camFrom.pos, this.camBase, t);
      this.camTarget.lerpVectors(this.camFrom.target, this.pendingTarget, t);
    } else this.camera.position.copy(this.camBase);
    if (this.shakeAmt > 0.0005) {
      const s = this.shakeAmt;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.shakeAmt *= Math.pow(0.0008, dt);
    }
    this.camera.lookAt(this.camTarget);
  }

  shake(amount: number) {
    this.shakeAmt = Math.max(this.shakeAmt, amount);
  }

  /** Object under a screen point (client px), among the view's pickables. */
  pick(clientX: number, clientY: number): THREE.Intersection | null {
    const v = this.view;
    if (!v || !v.pickables.length) return null;
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects(v.pickables, true);
    return hits[0] ?? null;
  }

  /** A world point's position in client px. */
  toScreen(p: THREE.Vector3): { x: number; y: number } {
    const v = p.clone().project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = () => {
      if (!this.running) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (!document.hidden) {
        this.view?.update(dt);
        for (const t of this.tickers) t(dt);
        this.applyCamera(dt);
        this.renderer.render(this.scene, this.camera);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
  }
}
