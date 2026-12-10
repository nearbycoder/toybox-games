import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { brickGeometry } from './sculptureView.ts';

/**
 * The colour bins: a row of little toy tubs fixed to the camera along the
 * bottom of the play area, so they never leave the screen. Each shows its
 * fill as a stack of bricks; a full bin hops and pays out.
 */
interface BinVis {
  obj: THREE.Group;
  tub: THREE.Mesh;
  colour: THREE.Color;
  shown: number;
  bump: number;
  pay: number;
  base: THREE.Vector3;
}

const SLOTS_X = 3;
const SLOTS_Z = 2;
const SLOTS_Y = 3;
const SLOTS = SLOTS_X * SLOTS_Y * SLOTS_Z;
/** Bins sit this far in front of the camera. */
const DEPTH = 12;

function tubGeometry(): THREE.BufferGeometry {
  // An open box, 1 wide x 0.75 tall x 0.7 deep, open at the top; front wall lower.
  const parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(x, y, z);
    parts.push(b.toNonIndexed());
  };
  const t = 0.07;
  add(1, t, 0.7, 0, t / 2, 0);
  add(1, 0.75, t, 0, 0.375, -0.35 + t / 2);
  add(1, 0.42, t, 0, 0.21, 0.35 - t / 2);
  add(t, 0.75, 0.7, -0.5 + t / 2, 0.375, 0);
  add(t, 0.75, 0.7, 0.5 - t / 2, 0.375, 0);
  // A rim along the front edge.
  add(1.04, 0.07, 0.1, 0, 0.42, 0.35);
  return mergeGeometries(parts)!;
}

export class Bins {
  readonly group = new THREE.Group();
  readonly stack: THREE.InstancedMesh;
  bins: BinVis[] = [];
  /** World size of one bin (its width). */
  private binW = 1;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private sc = new THREE.Vector3();
  private tubGeo = tubGeometry();
  private camera: THREE.PerspectiveCamera;
  /** Screen rect the bins take (pixels), set by layout. */
  rect = { x: 0, y: 0, w: 0, h: 0 };

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
    camera.add(this.group);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.42 });
    this.stack = new THREE.InstancedMesh(brickGeometry(true), mat, SLOTS * 8);
    this.stack.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * 8 * 3), 3);
    this.stack.count = 0;
    this.stack.frustumCulled = false;
    this.group.add(this.stack);
  }

  setColours(colours: THREE.Color[]) {
    for (const b of this.bins) this.group.remove(b.obj);
    this.bins = colours.map((c) => {
      const obj = new THREE.Group();
      const tubCol = c.clone().lerp(new THREE.Color('#ffffff'), 0.18);
      const tub = new THREE.Mesh(this.tubGeo, new THREE.MeshStandardMaterial({ color: tubCol, roughness: 0.5 }));
      obj.add(tub);
      this.group.add(obj);
      return { obj, tub, colour: c.clone(), shown: 0, bump: 0, pay: 0, base: new THREE.Vector3() };
    });
  }

  /**
   * Lay the bins out in a pixel rect (the strip above the shop), at a fixed
   * depth in front of the camera. Call after any resize or view offset change.
   */
  layout(x: number, y: number, w: number, h: number, screenW: number, screenH: number) {
    this.rect = { x, y, w, h };
    const cam = this.camera;
    cam.updateProjectionMatrix();
    const n = Math.max(1, this.bins.length);
    const gap = 10;
    const bw = Math.min(110, (w - gap * (n + 1)) / n, h * 1.35);
    const total = bw * n + gap * (n - 1);
    const x0 = x + (w - total) / 2;
    // Pixel -> camera-space point at DEPTH.
    const toCam = (px: number, py: number, out: THREE.Vector3) => {
      const ndc = new THREE.Vector3((px / screenW) * 2 - 1, -(py / screenH) * 2 + 1, 0.5);
      ndc.applyMatrix4(cam.projectionMatrixInverse);
      return out.copy(ndc).multiplyScalar(DEPTH / -ndc.z);
    };
    const a = toCam(0, 0, new THREE.Vector3());
    const b = toCam(bw, 0, new THREE.Vector3());
    this.binW = b.x - a.x;
    this.bins.forEach((bin, i) => {
      const cx = x0 + bw * i + gap * i + bw / 2;
      const cy = y + h * 0.5;
      toCam(cx, cy, bin.base);
      bin.obj.position.copy(bin.base);
      bin.obj.scale.setScalar(this.binW);
      bin.obj.rotation.set(0.5, 0, 0);
    });
  }

  /** World point a brick flies into for bin `i`. */
  mouth(i: number, out: THREE.Vector3): THREE.Vector3 {
    const b = this.bins[i];
    if (!b) return out.set(0, -100, 0);
    out.set(0, 0.55, 0);
    b.obj.localToWorld(out);
    return out;
  }

  /** World size of a brick inside a bin. */
  brickScale(): number {
    return (this.binW * 0.92) / SLOTS_X / 1.05;
  }

  /** Screen position of bin `i` (pixels), for coin effects. */
  screenOf(i: number): { x: number; y: number } {
    const r = this.rect;
    const n = Math.max(1, this.bins.length);
    const gap = 10;
    const bw = Math.min(110, (r.w - gap * (n + 1)) / n, r.h * 1.35);
    const total = bw * n + gap * (n - 1);
    return { x: r.x + (r.w - total) / 2 + bw * i + gap * i + bw / 2, y: r.y + r.h * 0.3 };
  }

  bumpBin(i: number) {
    const b = this.bins[i];
    if (b) b.bump = Math.min(1, b.bump + 0.35);
  }

  payBin(i: number) {
    const b = this.bins[i];
    if (b) {
      b.pay = 1;
      b.shown = 0;
    }
  }

  /** fills[i] in 0..1. */
  update(dt: number, fills: number[]) {
    let n = 0;
    const s = this.brickScale() / this.binW;
    for (let i = 0; i < this.bins.length; i++) {
      const b = this.bins[i];
      const want = Math.round((fills[i] ?? 0) * SLOTS);
      if (b.pay <= 0) b.shown = want;
      b.bump = Math.max(0, b.bump - dt * 4);
      b.pay = Math.max(0, b.pay - dt * 2.2);
      const hop = b.pay > 0 ? Math.sin((1 - b.pay) * Math.PI) * 0.35 : 0;
      const sq = b.bump * 0.06;
      b.obj.position.copy(b.base);
      b.obj.position.y += hop * this.binW;
      b.obj.scale.set(this.binW * (1 + sq), this.binW * (1 - sq * 1.5), this.binW * (1 + sq));
      b.obj.rotation.z = b.pay > 0 ? Math.sin(b.pay * 20) * 0.12 * b.pay : 0;
      b.obj.updateMatrix();
      // Stack: bottom layer first, left to right, back to front.
      for (let k = 0; k < b.shown && k < SLOTS; k++) {
        const layer = Math.floor(k / (SLOTS_X * SLOTS_Z));
        const r = k % (SLOTS_X * SLOTS_Z);
        const sx = r % SLOTS_X;
        const sz = Math.floor(r / SLOTS_X);
        this.v.set((sx - 1) * 0.3, 0.07 + s * 0.5 + layer * s * 1.05, (sz - 0.5) * 0.3);
        this.v.applyMatrix4(b.obj.matrix);
        this.q.setFromEuler(b.obj.rotation);
        this.sc.setScalar(s * this.binW * (1 + b.bump * 0.2));
        this.m.compose(this.v, this.q, this.sc);
        this.stack.setMatrixAt(n, this.m);
        this.stack.setColorAt(n, b.colour);
        n++;
      }
    }
    this.stack.count = n;
    this.stack.instanceMatrix.needsUpdate = true;
    if (this.stack.instanceColor) this.stack.instanceColor.needsUpdate = true;
  }
}
