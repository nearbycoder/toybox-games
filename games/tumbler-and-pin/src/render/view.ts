// Base for the five lock views. A view owns a Three.js group, turns lock
// state into spring targets, animates events and reports what was picked.

import * as THREE from 'three';
import type { Ev } from '../locks/types';
import type { MechAction, MechDef, MechState } from '../locks/mech';

/** A critically-damped-ish spring toward a target: the source of all the bounce. */
export class Spring {
  v = 0;
  constructor(
    public x = 0,
    public target = x,
    public k = 260,
    public c = 22,
  ) {}
  update(dt: number) {
    const n = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = this.k * (this.target - this.x) - this.c * this.v;
      this.v += a * h;
      this.x += this.v * h;
    }
  }
  snap(v: number) {
    this.x = this.target = v;
    this.v = 0;
  }
  kick(v: number) {
    this.v += v;
  }
}

/** Timed one-shot callbacks driven by the frame loop (so they pause with it). */
export class Timeline {
  private items: { t: number; fn: () => void }[] = [];
  private now = 0;
  after(sec: number, fn: () => void) {
    this.items.push({ t: this.now + sec, fn });
  }
  update(dt: number) {
    this.now += dt;
    const due = this.items.filter((i) => i.t <= this.now);
    if (!due.length) return;
    this.items = this.items.filter((i) => i.t > this.now);
    for (const d of due) d.fn();
  }
  clear() {
    this.items = [];
  }
}

export interface PickInfo {
  kind: string;
  i: number;
}

export abstract class View {
  readonly group = new THREE.Group();
  readonly pickables: THREE.Object3D[] = [];
  readonly tl = new Timeline();
  /** Per-frame tweens started by animate(). */
  readonly animators = new Set<(dt: number) => void>();
  camYaw = 0;
  camPitch = 0.12;
  /** Extra room around the bounds when framing. */
  margin = 1.08;
  protected disposables: { dispose(): void }[] = [];
  /** Brief glowing flashes: material, remaining time. */
  private flashes: { m: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial; t: number; base: THREE.Color; dur: number; c: THREE.Color }[] = [];

  constructor(readonly def: MechDef) {}

  abstract bounds(): THREE.Box3;
  /** Set spring targets from a state. `instant` snaps without animation. */
  abstract sync(s: MechState, instant?: boolean): void;
  /** Move from `prev` to `s` with animation, given what happened. */
  abstract step(ev: Ev[], s: MechState, prev: MechState): void;
  /** Point at the part a hint suggests (null clears). */
  abstract hint(a: MechAction | null, s: MechState): void;
  /** The opening animation; resolves when it's done. */
  abstract open(): Promise<void>;

  update(dt: number) {
    this.tl.update(dt);
    for (const a of [...this.animators]) a(dt);
    for (const f of this.flashes) {
      f.t -= dt;
      const k = Math.max(0, f.t / f.dur);
      const m = f.m as THREE.MeshStandardMaterial;
      if (m.emissive) m.emissive.copy(f.c).multiplyScalar(k * 0.9);
      else (f.m as THREE.MeshBasicMaterial).color.copy(f.base).lerp(f.c, k);
    }
    this.flashes = this.flashes.filter((f) => f.t > 0);
  }

  /** Make a material glow a colour for a moment. */
  flash(m: THREE.Material, color: THREE.ColorRepresentation, dur = 0.5) {
    const mm = m as THREE.MeshStandardMaterial;
    this.flashes = this.flashes.filter((f) => f.m !== mm);
    this.flashes.push({ m: mm, t: dur, dur, base: mm.color.clone(), c: new THREE.Color(color) });
  }

  protected track<T extends { dispose(): void }>(d: T): T {
    this.disposables.push(d);
    return d;
  }

  protected pickBox(w: number, h: number, d: number, kind: string, i: number): THREE.Mesh {
    const m = new THREE.Mesh(this.track(new THREE.BoxGeometry(w, h, d)), new THREE.MeshBasicMaterial({ visible: false }));
    m.userData.pick = { kind, i } satisfies PickInfo;
    this.pickables.push(m);
    return m;
  }

  dispose() {
    for (const d of this.disposables) d.dispose();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) mat.dispose();
      }
    });
  }
}

export function pickInfo(o: THREE.Object3D | null): PickInfo | null {
  while (o) {
    if (o.userData.pick) return o.userData.pick as PickInfo;
    o = o.parent;
  }
  return null;
}

export const ease = {
  outCubic: (t: number) => 1 - Math.pow(1 - t, 3),
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  outBack: (t: number) => 1 + 2.4 * Math.pow(t - 1, 3) + 1.4 * Math.pow(t - 1, 2),
};

/** Run fn(t) for t in 0..1 over `sec`, driven by the view's update loop. */
export function animate(view: View, sec: number, fn: (t: number) => void): Promise<void> {
  return new Promise((resolve) => {
    let t = 0;
    const step = (dt: number) => {
      t = Math.min(1, t + dt / sec);
      fn(t);
      if (t >= 1) {
        view.animators.delete(step);
        resolve();
      }
    };
    view.animators.add(step);
  });
}
