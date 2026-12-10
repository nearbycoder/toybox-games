// Combination dial with an exposed wheel pack. The dial (front) turns the
// cam; each wheel behind it is dragged only when the part in front catches
// its drive pin. The fence above drops when every gate is at the top.

import * as THREE from 'three';
import { View, Spring, animate, ease } from './view';
import { geom, MAT } from './assets';
import { HintArrow } from './fx';
import type { Ev } from '../locks/types';
import type { MechAction, MechState } from '../locks/mech';
import { gateAligned, mod, type DialDef, type DialState } from '../locks/dial';

export const WP = 0.55;
export const WHEEL_COLORS = ['#e8584a', '#f2a33a', '#55b868', '#4a90e0'];
const STEP_ANG = (Math.PI * 2) / 12;
/** Turning "right" (d = +1) turns the dial clockwise as seen from the front. */
const SIGN = 1;

export class DialView extends View {
  private d: DialDef;
  private W: number;
  private dial = new THREE.Group();
  private dialAng = new Spring(0, 0, 500, 36);
  private wheels: { m: THREE.Mesh; mat: THREE.MeshStandardMaterial; ang: Spring; gate: THREE.MeshBasicMaterial }[] = [];
  private cam: THREE.Mesh | null = null;
  private camAng = new Spring(0, 0, 500, 36);
  private fence: THREE.Mesh;
  private fenceY = new Spring(0, 0, 300, 22);
  private arrow = new HintArrow();
  private state: DialState;

  constructor(def: DialDef) {
    super(def);
    this.d = def;
    this.W = def.gates.length;
    this.camYaw = -0.78;
    this.camPitch = 0.42;
    const knob = new THREE.Mesh(geom('knob'), MAT.dark());
    const skirt = new THREE.Mesh(geom('skirt'), MAT.steel());
    // Numbers on the skirt face: 0, 5, 10 ... 55.
    const face = this.numberFace();
    face.position.x = -0.55;
    face.rotation.y = -Math.PI / 2;
    this.dial.add(knob, skirt, face);
    this.group.add(this.dial);
    const idx = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.1, 0.24, 3)), MAT.paint(0xe0402a));
    idx.rotation.z = Math.PI;
    idx.position.set(-0.5, 1.36, 0);
    this.group.add(idx);
    const spindle = new THREE.Mesh(geom('spindle'), MAT.steel());
    this.group.add(spindle);
    const gateG = this.track(new THREE.BoxGeometry(0.2, 0.07, 0.24));
    for (let j = 0; j < this.W; j++) {
      const mat = MAT.paint(WHEEL_COLORS[j % WHEEL_COLORS.length]);
      mat.metalness = 0.55;
      mat.roughness = 0.35;
      const m = new THREE.Mesh(geom('wheel'), mat);
      m.position.x = 0.4 + j * WP;
      // A bright bar in the gate, so you can watch it come round to the fence.
      const gateMat = MAT.glow(0xffffff, 0.95);
      const gate = new THREE.Mesh(gateG, gateMat);
      gate.position.y = 0.79;
      m.add(gate);
      this.group.add(m);
      this.wheels.push({ m, mat, ang: new Spring(0, 0, 500, 36), gate: gateMat });
      const hit = this.pickBox(WP * 0.9, 2.2, 2.2, 'wheel', j);
      hit.position.x = m.position.x;
      this.group.add(hit);
    }
    if (def.cam != null) {
      const cm = new THREE.Mesh(geom('wheel'), MAT.brass());
      cm.scale.set(0.8, 0.82, 0.82);
      cm.position.x = 0.4 + this.W * WP;
      this.cam = cm;
      this.group.add(cm);
    }
    this.fence = new THREE.Mesh(geom('fence'), MAT.brass());
    // The fence bar (modelled from x = -0.35 to 1.85) stretched over the pack.
    const left = 0.15;
    const right = 0.4 + (this.W - 1 + (def.cam != null ? 1 : 0)) * WP + 0.25;
    const sx = (right - left) / 2.2;
    this.fence.scale.x = sx;
    this.fence.position.x = left + 0.35 * sx;
    this.group.add(this.fence);
    // Whole dial is a big tap target too (drag to spin).
    const dh = this.pickBox(0.6, 2.6, 2.6, 'dial', 0);
    dh.position.x = -0.6;
    this.group.add(dh);
    this.group.add(this.arrow.obj);
    this.state = { dial: 0, a: [...def.start], dir: 0 };
    this.sync(this.state, true);
  }

  private numberFace(): THREE.Mesh {
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const x = c.getContext('2d')!;
    x.translate(256, 256);
    x.fillStyle = '#f4f1ea';
    x.beginPath();
    x.arc(0, 0, 250, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = '#23303e';
    x.fillStyle = '#23303e';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = '600 50px Fredoka, sans-serif';
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const major = i % 5 === 0;
      x.lineWidth = major ? 6 : 3;
      x.beginPath();
      x.moveTo(Math.sin(a) * 244, -Math.cos(a) * 244);
      x.lineTo(Math.sin(a) * (major ? 214 : 228), -Math.cos(a) * (major ? 214 : 228));
      x.stroke();
      if (major) {
        x.save();
        x.rotate(a);
        x.fillText(String(i), 0, -178);
        x.restore();
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const m = new THREE.Mesh(
      this.track(new THREE.RingGeometry(0.5, 1.18, 64)),
      new THREE.MeshStandardMaterial({ map: tex, metalness: 0.1, roughness: 0.5, transparent: true }),
    );
    // Map the ring's UVs radially from the square texture.
    const g = m.geometry as THREE.RingGeometry;
    const pos = g.getAttribute('position');
    const uv = g.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 2.36 + 0.5, pos.getY(i) / 2.36 + 0.5);
    return m;
  }

  bounds(): THREE.Box3 {
    const back = 0.4 + (this.W - 1 + (this.d.cam != null ? 1 : 0)) * WP + 0.3;
    return new THREE.Box3(new THREE.Vector3(-0.95, -1.25, -1.2), new THREE.Vector3(back, 1.85, 1.2));
  }

  /** Dial reading under the index: 0..55 in fives. */
  reading(s: DialState): number {
    return mod(-s.dial, 12) * 5;
  }

  sync(st: MechState, instant = false) {
    const s = st as DialState;
    this.state = s;
    this.dialAng.target = s.dial * STEP_ANG * SIGN;
    if (instant) this.dialAng.snap(this.dialAng.target);
    s.a.forEach((a, j) => {
      const w = this.wheels[j];
      w.ang.target = (a + this.d.gates[j]) * STEP_ANG * SIGN;
      if (instant) w.ang.snap(w.ang.target);
      w.gate.color.setHex(gateAligned(this.d, s, j) ? 0x3ddc6a : 0xffffff);
    });
    if (this.cam) {
      this.camAng.target = (s.dial - (this.d.cam ?? 0)) * STEP_ANG * SIGN;
      if (instant) this.camAng.snap(this.camAng.target);
    }
  }

  step(ev: Ev[], st: MechState) {
    this.sync(st);
    for (const e of ev) {
      if (e.type === 'pickup') for (const j of e.list ?? []) this.flash(this.wheels[j].mat, 0xffffff, 0.25);
      if (e.type === 'gate') for (const j of e.list ?? []) this.flash(this.wheels[j].mat, 0x7dffa0, 0.6);
    }
  }

  hint(a: MechAction | null) {
    if (!a || a.t !== 'turn') return this.arrow.hide();
    this.arrow.show(new THREE.Vector3(-0.6, 1.75, 0));
  }

  async open() {
    this.arrow.hide();
    this.fenceY.target = -0.24;
    await animate(this, 0.3, () => {});
    // The bolt-work goes: the whole pack spins one turn together.
    const base = this.wheels.map((w) => w.ang.x);
    const d0 = this.dialAng.x;
    await animate(this, 0.9, (t) => {
      const k = ease.inOut(t) * Math.PI * 2;
      this.dialAng.snap(d0 + k);
      this.wheels.forEach((w, j) => w.ang.snap(base[j] + k));
    });
  }

  update(dt: number) {
    super.update(dt);
    this.arrow.update(dt);
    this.dialAng.update(dt);
    this.dial.rotation.x = this.dialAng.x;
    for (const w of this.wheels) {
      w.ang.update(dt);
      w.m.rotation.x = w.ang.x;
    }
    if (this.cam) {
      this.camAng.update(dt);
      this.cam.rotation.x = this.camAng.x;
    }
    this.fenceY.update(dt);
    this.fence.position.y = this.fenceY.x;
  }
}
