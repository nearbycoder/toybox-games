// Pin tumbler cutaway: housing and plug cut in half, pin stacks with springs,
// a hook pick in the keyway and a tension wrench. Shear line at y = 0.

import * as THREE from 'three';
import { View, Spring, animate, ease } from './view';
import { geom, MAT } from './assets';
import { HintArrow } from './fx';
import type { Ev } from '../locks/types';
import type { MechAction, MechState } from '../locks/mech';
import { binder, isSpool, type PinsDef, type PinsState } from '../locks/pins';

const STEP = 0.2;
const CHAMBER_TOP = 1.7;

interface Stack {
  key: THREE.Mesh;
  driver: THREE.Mesh;
  spring: THREE.Mesh;
  keyS: Spring;
  drvS: Spring;
  jig: Spring;
  led: THREE.Mesh;
  ledMat: THREE.MeshStandardMaterial;
  drvMat: THREE.MeshStandardMaterial;
  keyMat: THREE.MeshStandardMaterial;
}

export class PinsView extends View {
  private d: PinsDef;
  private n: number;
  private plugPivot = new THREE.Group();
  private plugRot = new Spring(0, 0, 160, 16);
  private stacks: Stack[] = [];
  private pick = new THREE.Group();
  private hook: THREE.Mesh;
  private pickX: Spring;
  private arrow = new HintArrow();
  private wrench = new THREE.Group();
  private sel = 0;
  private openT = 0;

  constructor(def: PinsDef) {
    super(def);
    this.d = def;
    this.n = def.cuts.length;
    this.camYaw = 0.22;
    this.camPitch = 0.1;
    const n = this.n;
    const g = this.group;

    const housing = new THREE.Mesh(geom(`pin_body_${n}:housing`), MAT.housing());
    const plug = new THREE.Mesh(geom(`pin_body_${n}:plug`), MAT.plug());
    this.plugPivot.position.set(0, -1.1, 0);
    plug.position.set(0, 1.1, 0);
    this.plugPivot.add(plug);
    g.add(housing, this.plugPivot);

    // Shear line: where plug meets housing.
    const shear = new THREE.Mesh(this.track(new THREE.BoxGeometry(n + 0.5, 0.025, 0.01)), MAT.glow(0xffffff, 0.55));
    shear.position.set((n - 1) / 2, 0, 0.26);
    g.add(shear);

    const springGeom = geom('spring');
    for (let i = 0; i < n; i++) {
      const c = def.cuts[i];
      const keyMat = MAT.brass();
      const drvMat = isSpool(def, i) ? MAT.spool() : MAT.steel();
      const key = new THREE.Mesh(geom(`keypin_${c}`), keyMat);
      const driver = new THREE.Mesh(geom(isSpool(def, i) ? 'spool' : 'driver'), drvMat);
      const spring = new THREE.Mesh(springGeom, MAT.steel());
      key.position.x = driver.position.x = spring.position.x = i;
      // Key pins ride in the plug (they turn with it when it opens).
      this.plugPivot.add(key);
      g.add(driver, spring);
      const ledMat = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, metalness: 0.2, roughness: 0.4, emissive: 0x000000 });
      const led = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.13, 20, 12)), ledMat);
      led.position.set(i, 1.98, 0.32);
      g.add(led);
      const hit = this.pickBox(0.92, 4.4, 1.2, 'pin', i);
      hit.position.set(i, -0.1, 0.1);
      g.add(hit);
      const rest = -STEP * c;
      this.stacks.push({
        key,
        driver,
        spring,
        keyS: new Spring(rest, rest, 320, 20),
        drvS: new Spring(rest, rest, 320, 20),
        jig: new Spring(0, 0, 900, 14),
        led,
        ledMat,
        drvMat,
        keyMat,
      });
    }

    // Hook pick: shaft along the keyway floor, hook tip under the chosen pin.
    const steel = MAT.steel();
    const shaft = new THREE.Mesh(this.track(new THREE.BoxGeometry(6, 0.09, 0.12)), steel);
    shaft.position.set(-3.0, 0, 0.05);
    this.hook = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.12, 1, 0.12)), steel);
    this.hook.position.set(0, 0.5, 0.05);
    const handle = new THREE.Mesh(this.track(new THREE.CapsuleGeometry(0.16, 1.6, 6, 16)), MAT.paint(0x2f9aa8));
    handle.rotation.z = Math.PI / 2;
    handle.position.set(-6.2, 0, 0.05);
    this.pick.add(shaft, this.hook, handle);
    this.pick.position.set(0, -1.75, 0);
    this.pickX = new Spring(0, 0, 300, 26);
    g.add(this.pick);

    // Tension wrench at the bottom of the keyway, turning the plug.
    const wmat = MAT.dark();
    const wA = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.5, 0.1, 0.14)), wmat);
    wA.position.set(-0.75, -0.75, 0.05);
    const wB = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.1, 1.2, 0.14)), wmat);
    wB.position.set(-1.0, -1.3, 0.05);
    this.wrench.add(wA, wB);
    this.plugPivot.add(this.wrench);

    g.add(this.arrow.obj);
    this.sync(this.initial(), true);
  }

  private initial(): PinsState {
    return { h: this.d.cuts.map(() => 0), set: this.d.cuts.map(() => false), over: this.d.cuts.map(() => false), fs: -1, pick: 0 };
  }

  bounds(): THREE.Box3 {
    return new THREE.Box3(new THREE.Vector3(-1.6, -2.75, -1.2), new THREE.Vector3(this.n - 0.1, 2.3, 0.6));
  }

  sync(st: MechState, instant = false) {
    const s = st as PinsState;
    this.sel = s.pick;
    s.h.forEach((h, i) => {
      const c = this.d.cuts[i];
      const rest = -STEP * c;
      let key = rest + STEP * h;
      let drv = key;
      if (s.set[i]) {
        key = rest;
        drv = 0.03;
      } else if (s.over[i]) {
        key = 0.12;
        drv = 0.12;
      } else if (s.fs === i) {
        key = -0.08;
        drv = -0.08;
      }
      const st = this.stacks[i];
      if (instant) {
        st.keyS.snap(key);
        st.drvS.snap(drv);
      } else {
        st.keyS.target = key;
        st.drvS.target = drv;
      }
      const led = s.over[i] ? 0xff3b30 : s.set[i] ? 0x3ddc6a : s.fs === i ? 0xffaa00 : 0x000000;
      st.ledMat.emissive.setHex(led);
      st.ledMat.color.setHex(led ? led : 0x5b4a3a);
    });
    const setCount = s.set.filter(Boolean).length;
    this.plugRot.target = s.over.some(Boolean) ? 0 : s.fs >= 0 ? -0.06 : setCount * 0.012;
    if (instant) this.plugRot.snap(this.plugRot.target);
    this.pickX.target = s.pick;
    if (instant) this.pickX.snap(s.pick);
  }

  step(ev: Ev[], st: MechState) {
    const s = st as PinsState;
    this.sync(s);
    for (const e of ev) {
      const i = e.i ?? 0;
      const stk = this.stacks[i];
      switch (e.type) {
        case 'spring': {
          // A loose pin shoots up and springs straight back.
          const up = 0.5;
          stk.keyS.target += up;
          stk.drvS.target += up;
          this.tl.after(0.09, () => this.sync(s));
          stk.jig.kick(4);
          break;
        }
        case 'hold':
          stk.jig.kick(2.5);
          break;
        case 'set':
          this.flash(stk.drvMat, 0x3ddc6a, 0.6);
          this.plugRot.kick(0.6);
          break;
        case 'falseSet':
          this.flash(stk.drvMat, 0xffaa00, 0.8);
          this.plugRot.kick(-1.5);
          break;
        case 'spoolDrop':
          this.flash(stk.drvMat, 0xffaa00, 0.4);
          break;
        case 'overset':
        case 'jammed': {
          const over = s.over.findIndex(Boolean);
          if (over >= 0) {
            this.flash(this.stacks[over].keyMat, 0xff3b30, 0.7);
            this.stacks[over].jig.kick(6);
          }
          break;
        }
        case 'reset':
          this.stacks.forEach((k, j) => this.tl.after(j * 0.04, () => k.jig.kick(3)));
          break;
      }
    }
  }

  hint(a: MechAction | null, st: MechState) {
    const s = st as PinsState;
    if (!a || a.t !== 'lift') {
      this.arrow.hide();
      return;
    }
    // Over a set pin the hint means "release first"; the HUD shows that.
    if (s.over.some(Boolean)) return this.arrow.hide();
    this.arrow.show(new THREE.Vector3(a.i, 2.35, 0.3));
  }

  /** The binder, for the coach. */
  binderOf(s: PinsState) {
    return binder(this.d, s);
  }

  async open() {
    this.arrow.hide();
    this.openT = 1;
    const r0 = this.plugPivot.rotation.x;
    await animate(this, 0.75, (t) => {
      this.plugRot.snap(r0 + (-Math.PI / 2 - r0) * ease.outBack(t));
    });
  }

  update(dt: number) {
    super.update(dt);
    this.arrow.update(dt);
    this.plugRot.update(dt);
    this.plugPivot.rotation.x = this.plugRot.x;
    this.pickX.update(dt);
    this.pick.position.x = this.pickX.x;
    // The hook reaches up to the bottom of the selected key pin.
    const keyBottom = this.stacks[this.sel].keyS.x - (1.15 - STEP * this.d.cuts[this.sel]);
    const hookH = this.openT ? 0.12 : Math.max(0.12, keyBottom - 0.02 - this.pick.position.y);
    this.hook.scale.y = hookH;
    this.hook.position.y = hookH / 2;
    this.stacks.forEach((k, i) => {
      k.keyS.update(dt);
      k.drvS.update(dt);
      k.jig.update(dt);
      const keyTop = k.keyS.x;
      const drvBottom = Math.max(k.drvS.x, keyTop);
      // Key pins live in the plug's frame (offset by its pivot at y = -1.1).
      k.key.position.y = keyTop + 1.1;
      k.driver.position.y = drvBottom;
      const top = drvBottom + 0.6;
      k.spring.position.y = top;
      k.spring.scale.y = Math.max(0.2, CHAMBER_TOP - top);
      const j = k.jig.x * 0.01;
      k.driver.position.x = i + j;
      k.key.position.x = i + j;
    });
  }
}
