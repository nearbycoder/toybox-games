// Wafer lock cutaway. Wafers hang out of the bottom of the plug by their
// target height (the striped notches on each tail). The rake waits in the tray
// under the lock, lined up with the wafers; its teeth are coloured by what a
// pass would do. A pass slides the real rake in, lifts, and draws it out.

import * as THREE from 'three';
import { View, Spring, animate, ease } from './view';
import { geom, MAT } from './assets';
import { HintArrow } from './fx';
import type { Ev } from '../locks/types';
import type { MechAction, MechState } from '../locks/mech';
import { preview, profile, teethUnder, type WaferDef, type WaferState } from '../locks/wafer';

export const P = 0.8;
const U = 0.25;
const YK = -0.45;
const LOWER = 0.78;
const TRAY_Y = -2.85;
const LED_Y = 2.05;

const OUTCOME: Record<string, number> = { set: 0x3ddc6a, knock: 0xff4a3d, miss: 0xffb020, none: 0xb9c0cc, out: 0xb9c0cc };

function rakeMesh(prof: number[], ghost: boolean, track: <T extends { dispose(): void }>(d: T) => T): { g: THREE.Group; teeth: THREE.Mesh[][] } {
  const g = new THREE.Group();
  const mat = ghost ? new THREE.MeshStandardMaterial({ color: 0xdfe4ec, metalness: 0.6, roughness: 0.35, transparent: true, opacity: 0.85 }) : MAT.steel();
  const L = prof.length;
  const tipX = (L - 1) * P + 0.3;
  const bodyLen = ghost ? tipX + 0.7 : tipX + 6;
  const body = new THREE.Mesh(track(new THREE.BoxGeometry(bodyLen, 0.12, 0.12)), mat);
  body.position.set(tipX - bodyLen / 2, -0.06, 0.05);
  g.add(body);
  const teeth: THREE.Mesh[][] = [];
  const blockG = track(new THREE.BoxGeometry(0.34, U - 0.05, 0.14));
  prof.forEach((h, j) => {
    const col: THREE.Mesh[] = [];
    for (let k = 0; k < h; k++) {
      const m = new THREE.Mesh(blockG, ghost ? new THREE.MeshStandardMaterial({ color: 0xb9c0cc, metalness: 0.3, roughness: 0.4 }) : mat);
      m.position.set(j * P, k * U + (U - 0.05) / 2 + 0.02, 0.05);
      g.add(m);
      col.push(m);
    }
    teeth.push(col);
  });
  if (!ghost) {
    const handle = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.16, 1.6, 6, 16)), MAT.paint(0xe2683c));
    handle.rotation.z = Math.PI / 2;
    handle.position.set(tipX - bodyLen - 0.6, -0.06, 0.05);
    g.add(handle);
  }
  return { g, teeth };
}

export class WaferView extends View {
  private d: WaferDef;
  private n: number;
  private plugPivot = new THREE.Group();
  private wafers: { m: THREE.Mesh; s: Spring; mat: THREE.MeshStandardMaterial; led: THREE.MeshStandardMaterial }[] = [];
  private ghost: { g: THREE.Group; teeth: THREE.Mesh[][] } | null = null;
  private ghostX = new Spring(0, 0, 300, 26);
  private real: { g: THREE.Group; teeth: THREE.Mesh[][] } | null = null;
  private realKey = '';
  private arrow = new HintArrow();
  private state: WaferState;
  /** Set flags currently shown (they lag the state during a pass). */
  private shown: boolean[];
  /** Rake pass in progress: wafer lift follows the rake's height. */
  private pass: { teeth: number[]; lift: number } | null = null;
  private passToken = 0;

  constructor(def: WaferDef) {
    super(def);
    this.d = def;
    this.n = def.targets.length;
    this.camYaw = 0.2;
    this.camPitch = 0.08;
    const n = this.n;
    const housing = new THREE.Mesh(geom(`wafer_body_${n}:whousing`), MAT.housing());
    const plug = new THREE.Mesh(geom(`wafer_body_${n}:wplug`), MAT.plug());
    this.plugPivot.add(plug);
    this.group.add(housing, this.plugPivot);
    const bandG = this.track(new THREE.BoxGeometry(0.34, U - 0.07, 0.03));
    def.targets.forEach((t, i) => {
      const mat = MAT.steel();
      const m = new THREE.Mesh(geom(`wafer_${t}`), mat);
      m.position.set(i * P, -U * t, 0);
      // Striped notches on the tail: one per step the wafer hangs down.
      for (let k = 0; k < t; k++) {
        const b = new THREE.Mesh(bandG, MAT.paint(0x3a4452));
        b.position.set(0, -1.05 + U * k + U / 2 + 0.01, 0.07);
        m.add(b);
      }
      this.plugPivot.add(m);
      // A lamp over each wafer: green once it's caught at the shear line.
      const led = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, metalness: 0.2, roughness: 0.4 });
      const lamp = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.13, 20, 12)), led);
      lamp.position.set(i * P, LED_Y, 0.36);
      this.group.add(lamp);
      this.wafers.push({ m, s: new Spring(-U * t, -U * t, 340, 18), mat, led });
      const hit = this.pickBox(P * 0.95, 3.2, 1, 'wafer', i);
      hit.position.set(i * P, 0, 0.2);
      this.group.add(hit);
    });
    // The tray hit area: drag the waiting rake left and right.
    const tray = this.pickBox(n * P + 3, 1.2, 1, 'tray', 0);
    tray.position.set((n - 1) * P / 2, TRAY_Y + 0.3, 0.2);
    this.group.add(tray);
    this.group.add(this.arrow.obj);
    this.state = { set: def.targets.map(() => false), rake: 0, off: 0, flipped: false };
    this.shown = [...this.state.set];
  }

  bounds(): THREE.Box3 {
    return new THREE.Box3(new THREE.Vector3(-1.2, TRAY_Y - 0.25, -1.5), new THREE.Vector3((this.n - 1) * P + 1.2, 2.2, 0.6));
  }

  private buildGhost(s: WaferState) {
    if (this.ghost) this.group.remove(this.ghost.g);
    this.ghost = rakeMesh(profile(this.d, s.rake, s.flipped), true, (d) => this.track(d));
    this.ghost.g.position.y = TRAY_Y;
    this.group.add(this.ghost.g);
  }

  sync(st: MechState, instant = false) {
    const s = st as WaferState;
    const toolChanged = !this.ghost || s.rake !== this.state.rake || s.flipped !== this.state.flipped;
    this.state = s;
    if (toolChanged) this.buildGhost(s);
    this.ghostX.target = s.off * P;
    if (instant || toolChanged) this.ghostX.snap(s.off * P);
    this.shown = [...s.set];
    s.set.forEach((on, i) => {
      const w = this.wafers[i];
      w.s.target = on ? 0 : -U * this.d.targets[i];
      if (instant) w.s.snap(w.s.target);
    });
    this.colorGhost();
  }

  private colorGhost() {
    if (!this.ghost) return;
    const s = this.state;
    const pv = preview(this.d, s);
    const prof = profile(this.d, s.rake, s.flipped);
    prof.forEach((_, j) => {
      const i = s.off + j;
      const out = i < 0 || i >= this.n ? 'out' : pv[i];
      for (const m of this.ghost!.teeth[j]) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.color.setHex(OUTCOME[out]);
        mat.emissive.setHex(out === 'set' ? 0x0f4d22 : out === 'knock' ? 0x551010 : 0x000000);
        mat.opacity = out === 'out' ? 0.4 : 1;
        mat.transparent = out === 'out';
      }
    });
  }

  step(ev: Ev[], st: MechState, prev: MechState) {
    const s = st as WaferState;
    const rake = ev.find((e) => e.type === 'rake');
    if (rake) {
      // Show the old wafers until the rake lets go; the tray shows the new preview.
      const shown = [...(prev as WaferState).set];
      this.sync(s);
      this.shown = shown;
      void this.runPass(rake.list ?? [], s);
    } else {
      if (this.pass) {
        // Something else happened mid-pass: finish it at once.
        this.passToken++;
        this.pass = null;
        if (this.real) this.real.g.visible = false;
      }
      this.sync(s);
    }
    if (ev.some((e) => e.type === 'bump')) this.ghostX.kick(1.5);
  }

  private async runPass(teeth: number[], s: WaferState) {
    const token = ++this.passToken;
    const prof = profile(this.d, s.rake, s.flipped);
    const key = prof.join(',');
    if (!this.real || this.realKey !== key) {
      if (this.real) this.group.remove(this.real.g);
      this.real = rakeMesh(prof, false, (d) => this.track(d));
      this.realKey = key;
      this.plugPivot.add(this.real.g);
    }
    const g = this.real.g;
    g.visible = true;
    const x1 = s.off * P;
    const x0 = x1 - (this.n + 2) * P;
    this.pass = { teeth, lift: 0 };
    // Hold the set targets until the rake lets go.
    const live = () => token === this.passToken;
    await animate(this, 0.16, (t) => {
      if (!live()) return;
      g.position.set(x0 + (x1 - x0) * ease.outCubic(t), YK - LOWER, 0);
    });
    if (!live()) return;
    await animate(this, 0.11, (t) => {
      if (!live()) return;
      this.pass!.lift = ease.outCubic(t) * LOWER;
      g.position.y = YK - LOWER + this.pass!.lift;
    });
    if (!live()) return;
    await animate(this, 0.1, () => {});
    if (!live()) return;
    this.pass = null;
    // Caught wafers stay level; the rest drop back.
    this.sync(s);
    await animate(this, 0.1, (t) => {
      if (!live()) return;
      g.position.y = YK - LOWER * t;
    });
    await animate(this, 0.2, (t) => {
      if (!live()) return;
      g.position.x = x1 + (x0 - x1) * ease.inOut(t);
    });
    if (live()) g.visible = false;
  }

  hint(a: MechAction | null) {
    if (!a || a.t !== 'pass') {
      this.arrow.hide();
      return;
    }
    // Point at the rake's tip where it should go.
    const L = this.d.rakes[a.r].length;
    this.arrow.show(new THREE.Vector3((a.off + L - 1) * P, TRAY_Y + 1.25, 0.3));
  }

  /** The teeth heights the hint wants, to line up the tray. */
  teethFor(a: MechAction): number[] {
    if (a.t !== 'pass') return [];
    return teethUnder(this.d, a.r, a.off, a.flipped);
  }

  async open() {
    this.arrow.hide();
    if (this.ghost) this.ghost.g.visible = false;
    await animate(this, 0.75, (t) => {
      this.plugPivot.rotation.x = (-Math.PI / 2) * ease.outBack(t);
    });
  }

  update(dt: number) {
    super.update(dt);
    this.arrow.update(dt);
    this.ghostX.update(dt);
    if (this.ghost) this.ghost.g.position.x = this.ghostX.x;
    this.wafers.forEach((w, i) => {
      if (this.pass) {
        // Window top rests on the rake bar; a tooth of height r lifts it r notches.
        const r = this.pass.teeth[i] ?? 0;
        const t = this.d.targets[i];
        const contact = Math.max(0, U * r - (LOWER - this.pass.lift));
        const base = this.shown[i] ? 0 : -U * t;
        const want = Math.max(base, -U * t + contact);
        w.s.target = want;
      }
      w.s.update(dt);
      w.m.position.y = w.s.x;
      const on = this.shown[i];
      w.led.color.setHex(on ? 0x3ddc6a : 0x5b4a3a);
      w.led.emissive.setHex(on ? 0x3ddc6a : 0x000000);
      w.mat.emissive.setHex(on ? 0x1d5a2e : 0x000000);
    });
  }
}
