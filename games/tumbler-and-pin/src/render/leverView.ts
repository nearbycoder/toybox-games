// Lever lock, front cutaway. The levers are tinted clear plates stacked front
// to back; each window is outlined in its lever's colour. The bolt's stump (red)
// passes through every window. Lifting a lever slides its window down past the
// stump; moving the bolt slides the stump sideways.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { View, Spring, animate, ease } from './view';
import { geom, MAT } from './assets';
import { HintArrow } from './fx';
import type { Ev } from '../locks/types';
import type { MechAction, MechState } from '../locks/mech';
import { leverH, leverW, type LeverDef, type LeverState } from '../locks/lever';

export const C = 0.55;
export const LEVER_COLORS = ['#e8a33a', '#3f9be0', '#e0574a', '#4fb866'];
const DZ = 0.14;

interface Lever {
  g: THREE.Group;
  s: Spring;
  fill: THREE.MeshStandardMaterial;
  edge: THREE.MeshStandardMaterial;
  tab: THREE.Mesh;
  spring: THREE.Mesh;
}

export class LeverView extends View {
  private d: LeverDef;
  private W: number;
  private H: number;
  private levers: Lever[] = [];
  private bolt = new THREE.Group();
  private boltX: Spring;
  private stump: THREE.Mesh;
  private arrow = new HintArrow();
  private sel = 0;
  private caseTop: number;
  private plateTop = C / 2 + 0.3;
  private lockGroup = new THREE.Group();

  constructor(def: LeverDef) {
    super(def);
    this.d = def;
    this.W = leverW(def);
    this.H = leverH(def);
    this.camYaw = 0.28;
    this.camPitch = 0.1;
    this.margin = 1.04;
    const { W, H } = this;
    const K = def.windows.length;
    const plateBottom = -(H - 1) * C - C / 2 - 0.3;
    this.caseTop = this.plateTop + (H - 1) * C + 0.25 + 0.55;
    const caseL = -0.75;
    const caseR = (W - 1) * C + 0.75;
    const caseB = plateBottom - 0.25;
    this.group.add(this.lockGroup);

    // Case: back plate and rim.
    // A dark back plate, so the coloured levers and their windows stand out.
    const caseMat = new THREE.MeshStandardMaterial({ color: 0x2f3b4a, metalness: 0.25, roughness: 0.6 });
    const back = new THREE.Mesh(this.track(new THREE.BoxGeometry(caseR - caseL + 0.3, this.caseTop - caseB + 0.3, 0.12)), caseMat);
    back.position.set((caseL + caseR) / 2, (this.caseTop + caseB) / 2, -0.5);
    const rimMat = MAT.housing();
    const rimT = new THREE.Mesh(this.track(new THREE.BoxGeometry(caseR - caseL + 0.3, 0.16, 0.7)), rimMat);
    rimT.position.set((caseL + caseR) / 2, this.caseTop + 0.07, -0.15);
    const rimB = rimT.clone();
    rimB.position.y = caseB - 0.07;
    const rimR = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.16, this.caseTop - caseB + 0.3, 0.7)), rimMat);
    rimR.position.set(caseR + 0.07, (this.caseTop + caseB) / 2, -0.15);
    const rimL = rimR.clone();
    rimL.position.x = caseL - 0.07;
    this.lockGroup.add(back, rimT, rimB, rimR, rimL);

    // Bolt: a bar behind the levers carrying the stump; it pokes out of the left side when locked.
    const boltLen = (W - 1) * C + 2.2;
    const boltBar = new THREE.Mesh(this.track(new THREE.BoxGeometry(boltLen, 0.42, 0.18)), MAT.steel());
    boltBar.position.set(-boltLen / 2 + 0.3, 0, -0.32);
    this.stump = new THREE.Mesh(this.track(new THREE.CylinderGeometry(0.17, 0.17, K * DZ + 0.5, 24)), MAT.paint(0xf6f1e6));
    this.stump.rotation.x = Math.PI / 2;
    this.stump.position.set(0, 0, (K * DZ) / 2 - 0.15);
    this.bolt.add(boltBar, this.stump);
    this.lockGroup.add(this.bolt);
    this.boltX = new Spring(0, 0, 320, 26);
    // The keeper the bolt shoots into.
    const keeper = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.7, 1.0, 0.9)), MAT.wood());
    keeper.position.set(caseL - 1.0, 0, -0.3);
    this.group.add(keeper);

    // Levers.
    const springG = geom('spring');
    def.windows.forEach((win, k) => {
      const color = new THREE.Color(LEVER_COLORS[k % LEVER_COLORS.length]);
      const fill = new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.35, transparent: true, opacity: 0.3, depthWrite: false });
      const edge = new THREE.MeshStandardMaterial({ color, metalness: 0.4, roughness: 0.35, emissive: color.clone().multiplyScalar(0.4) });
      const g = new THREE.Group();
      const z = k * DZ;
      // Solid cells and border as one merged mesh.
      const parts: THREE.BufferGeometry[] = [];
      const box = (cx: number, cy: number, w: number, h: number) => {
        const b = new THREE.BoxGeometry(w, h, 0.05);
        b.translate(cx, cy, 0);
        parts.push(b);
      };
      const left = -C / 2 - 0.3;
      const right = (W - 1) * C + C / 2 + 0.3;
      box((left + right) / 2, this.plateTop - 0.15, right - left, 0.3);
      box((left + right) / 2, plateBottom + 0.15, right - left, 0.3);
      box(left + 0.15, (this.plateTop + plateBottom) / 2, 0.3, this.plateTop - plateBottom);
      box(right - 0.15, (this.plateTop + plateBottom) / 2, 0.3, this.plateTop - plateBottom);
      for (let r = 0; r < H; r++) for (let x = 0; x < W; x++) if (win[r][x] !== '.') box(x * C, -r * C, C, C);
      const plate = new THREE.Mesh(mergeGeometries(parts), fill);
      parts.forEach((p) => p.dispose());
      this.track(plate.geometry);
      plate.renderOrder = 2 + k;
      // Window outline: a stroke on every edge between an open and a solid cell.
      const edges: THREE.BufferGeometry[] = [];
      const T = 0.09;
      const isOpen = (x: number, r: number) => r >= 0 && r < H && x >= 0 && x < W && win[r][x] === '.';
      for (let r = 0; r < H; r++)
        for (let x = 0; x < W; x++) {
          if (!isOpen(x, r)) continue;
          const cx = x * C;
          const cy = -r * C;
          const add = (ex: number, ey: number, w: number, h: number) => {
            const b = new THREE.BoxGeometry(w, h, 0.08);
            b.translate(ex, ey, 0.01);
            edges.push(b);
          };
          if (!isOpen(x, r - 1)) add(cx, cy + C / 2, C + T, T);
          if (!isOpen(x, r + 1)) add(cx, cy - C / 2, C + T, T);
          if (!isOpen(x - 1, r)) add(cx - C / 2, cy, T, C + T);
          if (!isOpen(x + 1, r)) add(cx + C / 2, cy, T, C + T);
        }
      const outline = new THREE.Mesh(mergeGeometries(edges), edge);
      edges.forEach((e) => e.dispose());
      this.track(outline.geometry);
      // Tab on top (tap to choose this lever), spring above it.
      const tabX = ((k + 0.5) / K) * (W - 1) * C;
      const tab = new THREE.Mesh(this.track(new THREE.BoxGeometry(0.5, 0.3, 0.1)), this.track(edge.clone()));
      edge.transparent = true;
      tab.position.set(tabX, this.plateTop + 0.12, 0);
      const spring = new THREE.Mesh(springG, MAT.steel());
      spring.scale.set(1.2, 1, 1.2);
      spring.position.set(tabX, this.plateTop + 0.27, 0);
      g.add(plate, outline, tab);
      g.position.z = z;
      this.lockGroup.add(g);
      this.lockGroup.add(spring);
      spring.position.z = z;
      const hit = this.pickBox(Math.max(0.6, ((W - 1) * C) / K), 1.4, 0.6, 'lever', k);
      hit.position.set(tabX, this.plateTop + 0.3, 0.6);
      g.add(hit);
      this.levers.push({ g, s: new Spring(0, 0, 300, 24), fill, edge, tab, spring });
    });
    this.group.add(this.arrow.obj);
    this.sync({ x: 0, h: def.windows.map(() => 0), sel: 0 }, true);
  }

  bounds(): THREE.Box3 {
    const plateBottom = -(this.H - 1) * C - C / 2 - 0.3;
    return new THREE.Box3(new THREE.Vector3(-2.0, plateBottom - 0.4, -0.6), new THREE.Vector3((this.W - 1) * C + 0.9, this.caseTop + 0.2, 0.7));
  }

  sync(st: MechState, instant = false) {
    const s = st as LeverState;
    this.sel = s.sel;
    this.boltX.target = s.x * C;
    if (instant) this.boltX.snap(s.x * C);
    this.levers.forEach((l, k) => {
      l.s.target = s.h[k] * C;
      if (instant) l.s.snap(l.s.target);
      const on = k === s.sel;
      l.fill.opacity = on ? 0.5 : 0.12;
      l.edge.opacity = on ? 1 : 0.35;
      l.edge.emissiveIntensity = on ? 2.2 : 1;
      l.tab.scale.set(on ? 1.25 : 1, on ? 1.25 : 1, 1);
    });
  }

  step(ev: Ev[], st: MechState) {
    const s = st as LeverState;
    this.sync(s);
    for (const e of ev) {
      if (e.type === 'boltBlocked') {
        this.boltX.kick((e.d ?? 1) * 2.5);
        for (const k of e.list ?? []) this.flash(this.levers[k].edge, 0xff2020, 0.5);
      } else if (e.type === 'leverBlocked') {
        this.levers[e.i ?? 0].s.kick((e.d ?? 1) * 1.6);
        this.flash(this.levers[e.i ?? 0].edge, 0xff2020, 0.45);
      } else if (e.type === 'gate') {
        this.flash(this.levers[e.i ?? 0].edge, 0x50ff80, 0.4);
      }
    }
  }

  hint(a: MechAction | null, st: MechState) {
    const s = st as LeverState;
    if (!a) return this.arrow.hide();
    if (a.t === 'lever') {
      const l = this.levers[a.k];
      const p = l.tab.getWorldPosition(new THREE.Vector3());
      // Above the tab, pointing the way the lever should go.
      this.arrow.show(p.add(new THREE.Vector3(0, 0.75, 0.3)), new THREE.Vector3(0, a.d > 0 ? 1 : -1, 0));
    } else if (a.t === 'bolt') {
      this.arrow.show(new THREE.Vector3(s.x * C + (a.d > 0 ? 0.5 : -0.5), 0, 1.0), new THREE.Vector3(a.d > 0 ? 1 : -1, 0, 0));
    }
  }

  async open() {
    this.arrow.hide();
    // The levers drop, then the door swings open on its hinge.
    await animate(this, 0.3, () => {});
    const pivot = new THREE.Group();
    const hinge = (this.W - 1) * C + 0.85;
    pivot.position.set(hinge, 0, 0);
    this.group.add(pivot);
    this.lockGroup.position.x -= hinge;
    pivot.add(this.lockGroup);
    await animate(this, 0.8, (t) => {
      pivot.rotation.y = -1.1 * ease.outBack(t);
    });
  }

  update(dt: number) {
    super.update(dt);
    this.arrow.update(dt);
    this.boltX.update(dt);
    this.bolt.position.x = this.boltX.x;
    this.levers.forEach((l) => {
      l.s.update(dt);
      l.g.position.y = l.s.x;
      const tabTop = this.plateTop + 0.27 + l.s.x;
      l.spring.position.y = tabTop;
      l.spring.scale.y = Math.max(0.15, this.caseTop - tabTop);
    });
  }

  /** Screen anchor for the coach: the stump. */
  stumpWorld(): THREE.Vector3 {
    return this.stump.getWorldPosition(new THREE.Vector3());
  }
}
