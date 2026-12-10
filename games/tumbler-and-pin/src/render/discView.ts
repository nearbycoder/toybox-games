// Disc detainer padlock, cut open. Coloured discs turn about the lock's axis;
// each gate must come round to the top, under the sidebar. Links between
// discs are drawn as arcs underneath with their kind marked.

import * as THREE from 'three';
import { View, Spring, animate, ease } from './view';
import { geom, MAT, textSprite } from './assets';
import { HintArrow } from './fx';
import type { Ev } from '../locks/types';
import type { MechAction, MechState } from '../locks/mech';
import type { DiscDef, DiscState } from '../locks/disc';

export const PD = 0.85;
/** Disc spacing the body model was built with (it is stretched to PD). */
const MODEL_PD = 0.6;
export const DISC_COLORS = ['#e8584a', '#f2a33a', '#e6cf3a', '#55b868', '#4a90e0'];
const NOTCH = (Math.PI * 2) / 8;

interface Disc {
  m: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  ang: Spring;
  turns: number;
  ring: THREE.Mesh;
  gate: THREE.MeshBasicMaterial;
}

export class DiscView extends View {
  private d: DiscDef;
  private D: number;
  private discs: Disc[] = [];
  private sidebar: THREE.Mesh;
  private sideY = new Spring(1.14, 1.14, 300, 24);
  private shackle: THREE.Mesh;
  private arrow = new HintArrow();

  constructor(def: DiscDef) {
    super(def);
    this.d = def;
    this.D = def.start.length;
    this.camYaw = -0.55;
    this.camPitch = 0.22;
    const D = this.D;
    const cx = ((D - 1) * PD) / 2;
    const body = new THREE.Mesh(geom(`disc_body_${D}:disc_body`), MAT.paint(0x8b95a5));
    // Stretch the shell along the axis so the discs stand further apart.
    const bb = new THREE.Box3().setFromBufferAttribute(body.geometry.getAttribute('position') as THREE.BufferAttribute);
    const extra = (D - 1) * (PD - MODEL_PD);
    const sx = (bb.max.x - bb.min.x + extra) / (bb.max.x - bb.min.x);
    body.scale.x = sx;
    body.position.x = bb.min.x - bb.min.x * sx;
    (body.material as THREE.MeshStandardMaterial).metalness = 0.75;
    this.group.add(body);
    this.shackle = new THREE.Mesh(geom('shackle'), MAT.steel());
    this.shackle.position.x = cx - 0.9;
    this.group.add(this.shackle);
    const ringG = this.track(new THREE.TorusGeometry(1.03, 0.045, 8, 64));
    const gateG = this.track(new THREE.BoxGeometry(0.22, 0.07, 0.26));
    for (let k = 0; k < D; k++) {
      const mat = MAT.paint(DISC_COLORS[k % DISC_COLORS.length]);
      mat.metalness = 0.55;
      mat.roughness = 0.32;
      const m = new THREE.Mesh(geom('disc'), mat);
      m.position.x = k * PD;
      // A bright bar in the gate notch, so the gate is easy to find at any angle.
      const gateMat = MAT.glow(0xffffff, 0.95);
      const gate = new THREE.Mesh(gateG, gateMat);
      gate.position.y = 0.76;
      m.add(gate);
      this.group.add(m);
      // Selection ring.
      const ring = new THREE.Mesh(ringG, MAT.glow(0xffffff, 0.95));
      ring.rotation.y = Math.PI / 2;
      ring.position.x = k * PD - 0.1;
      ring.visible = false;
      this.group.add(ring);
      const hit = this.pickBox(PD * 0.95, 2.2, 2.2, 'disc', k);
      hit.position.x = k * PD;
      this.group.add(hit);
      this.discs.push({ m, mat, ang: new Spring(0, 0, 260, 22), turns: def.start[k], ring, gate: gateMat });
    }
    this.sidebar = new THREE.Mesh(this.track(new THREE.BoxGeometry(D * PD + 0.2, 0.22, 0.26)), MAT.brass());
    this.sidebar.position.set(cx, 1.14, 0);
    this.group.add(this.sidebar);
    // Target marks at the top of the body: where each gate must go.
    const markG = this.track(new THREE.ConeGeometry(0.09, 0.18, 12));
    for (let k = 0; k < D; k++) {
      const mk = new THREE.Mesh(markG, MAT.glow(0xffffff, 0.8));
      mk.rotation.z = Math.PI;
      mk.position.set(k * PD, 1.58, 0.15);
      this.group.add(mk);
    }
    this.buildLinks();
    this.group.add(this.arrow.obj);
    this.sync({ p: [...def.start], sel: 0 }, true);
  }

  private buildLinks() {
    const byPair = new Map<string, number>();
    this.d.links.forEach(([a, b, mode]) => {
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      const lane = byPair.get(key) ?? 0;
      byPair.set(key, lane + 1);
      const span = Math.abs(b - a);
      const y0 = -1.2;
      const depth = 0.35 + span * 0.18 + lane * 0.22;
      const z = 0.9;
      const p0 = new THREE.Vector3(a * PD, y0, z);
      const p2 = new THREE.Vector3(b * PD, y0, z);
      const p1 = new THREE.Vector3(((a + b) / 2) * PD, y0 - depth * 2, z);
      const curve = new THREE.QuadraticBezierCurve3(p0, p1, p2);
      const color = DISC_COLORS[a % DISC_COLORS.length];
      const tube = new THREE.Mesh(this.track(new THREE.TubeGeometry(curve, 24, 0.045, 8, false)), MAT.paint(color));
      const head = new THREE.Mesh(this.track(new THREE.ConeGeometry(0.11, 0.24, 14)), MAT.paint(color));
      const tan = curve.getTangent(1);
      head.position.copy(p2);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
      const dot = new THREE.Mesh(this.track(new THREE.SphereGeometry(0.08, 12, 8)), MAT.paint(color));
      dot.position.copy(p0);
      const icon = textSprite(mode === 'both' ? '=' : mode === 'cw' ? '↻' : '⇄', '#23303e', 'rgba(255,253,248,0.95)', 0.42);
      icon.position.copy(curve.getPoint(0.5));
      this.group.add(tube, head, dot, icon);
    });
  }

  bounds(): THREE.Box3 {
    const linkDepth = this.d.links.length ? 1.2 + this.D * 0.18 : 0;
    return new THREE.Box3(new THREE.Vector3(-0.6, -1.55 - linkDepth, -1.4), new THREE.Vector3((this.D - 1) * PD + 0.6, 3.15, 1.2));
  }

  sync(st: MechState, instant = false) {
    const s = st as DiscState;
    this.discs.forEach((dk, k) => {
      if (instant) {
        dk.turns = s.p[k];
        dk.ang.snap(dk.turns * NOTCH);
      }
      dk.ring.visible = k === s.sel;
      const aligned = s.p[k] === 0;
      dk.gate.color.setHex(aligned ? 0x3ddc6a : 0xffffff);
    });
    const all = s.p.every((v) => v === 0);
    this.sideY.target = all ? 0.9 : 1.14;
    if (instant) this.sideY.snap(this.sideY.target);
  }

  step(ev: Ev[], st: MechState) {
    const s = st as DiscState;
    for (const e of ev) {
      if (e.type === 'turn') {
        (e.list ?? []).forEach((amt, k) => {
          if (!amt) return;
          const dk = this.discs[k];
          dk.turns += amt;
          dk.ang.target = dk.turns * NOTCH;
          if (k !== e.i) this.flash(dk.mat, 0xffffff, 0.3);
        });
      }
      if (e.type === 'gate') for (const k of e.list ?? []) this.flash(this.discs[k].mat, 0x7dffa0, 0.5);
    }
    this.sync(s);
  }

  hint(a: MechAction | null) {
    if (!a || a.t !== 'turn' || !('k' in a)) return this.arrow.hide();
    this.arrow.show(new THREE.Vector3(a.k * PD, 2.05, 0.2));
  }

  async open() {
    this.arrow.hide();
    this.sideY.target = 0.9;
    await animate(this, 0.25, () => {});
    // The shackle pops up.
    const y0 = this.shackle.position.y;
    await animate(this, 0.6, (t) => {
      this.shackle.position.y = y0 + 0.9 * ease.outBack(t);
    });
  }

  update(dt: number) {
    super.update(dt);
    this.arrow.update(dt);
    this.sideY.update(dt);
    this.sidebar.position.y = this.sideY.x;
    for (const dk of this.discs) {
      dk.ang.update(dt);
      dk.m.rotation.x = dk.ang.x;
    }
  }
}
