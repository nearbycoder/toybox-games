import * as THREE from 'three';
import type {
  BalanceDef,
  BoxState,
  BrickKind,
  Ev,
  FaceId,
  GearKind,
  GearsDef,
  ItemKind,
  LeverDef,
  MarbleDef,
  MechDef,
  RodDef,
  SliderDef,
  WinchDef,
  Accepts,
} from '../logic/types';
import type { Box } from '../logic/state';
import { contact, gearNodes, radius, TEETH } from '../logic/gears';
import type { PartLib } from './assets';
import { color } from './palette';
import { ease, lerp, type Tweens } from './tween';
import { hitBox, hitBall, PART_OF } from './items';
import type { Rect } from './strings';
import type { Edge } from './shell';
import type { DoorDef } from '../logic/types';

/** Where a socket's piece goes. BoxView owns the ghost and the placed mesh. */
export interface Anchor {
  id: string;
  mech: string;
  accepts: Accepts;
  /** Pick id while empty (balance slots share their pan's id). */
  pickId: string;
  parent: THREE.Object3D;
  /** Pose a natural-orientation item mesh in `parent`. */
  pose(obj: THREE.Object3D, kind: ItemKind): void;
  /** Own tap target while empty (null when shared, as on a pan). */
  hit: THREE.Object3D | null;
  /** The piece is the mechanism's handle: tapping it works the machine until it has done its job. */
  actuator?: boolean;
}

export interface MechCtx {
  lib: PartLib;
  box: Box;
  tw: Tweens;
  face: THREE.Group;
  /** Placed piece mesh in a socket, if any. */
  placed(socket: string): THREE.Object3D | undefined;
  /** Take a placed mesh out of BoxView's hands (the marble rolls away). */
  release(socket: string): THREE.Object3D | undefined;
  itemMesh(item: string): THREE.Object3D;
  sfx(name: string, opts?: { rate?: number; gain?: number }): void;
}

const pick = (o: THREE.Object3D, id: string) => {
  o.userData.pick = { kind: 'mech', id };
  return o;
};

const darkMat = new THREE.MeshStandardMaterial({ color: 0x343a43, roughness: 0.55 });
const stringMat = new THREE.MeshStandardMaterial({ color: 0x2e333a, roughness: 0.6 });

function plate(w: number, h: number, d = 0.18): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), darkMat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** A flat curved arrow showing which way something turns. */
function turnArrow(r: number, ccw: boolean, col: number): THREE.Mesh {
  const s = new THREE.Shape();
  const a0 = ccw ? -0.9 : 0.9 + Math.PI;
  const a1 = ccw ? 0.9 : Math.PI - 0.9;
  const w = 0.12;
  const steps = 18;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = lerp(a0, a1, i / steps);
    pts.push(new THREE.Vector2(Math.cos(a) * (r + w), Math.sin(a) * (r + w)));
  }
  const tip = a1 + (ccw ? 0.32 : -0.32);
  pts.push(new THREE.Vector2(Math.cos(a1) * (r + w * 3), Math.sin(a1) * (r + w * 3)));
  pts.push(new THREE.Vector2(Math.cos(tip) * r, Math.sin(tip) * r));
  pts.push(new THREE.Vector2(Math.cos(a1) * (r - w * 3), Math.sin(a1) * (r - w * 3)));
  for (let i = steps; i >= 0; i--) {
    const a = lerp(a0, a1, i / steps);
    pts.push(new THREE.Vector2(Math.cos(a) * (r - w), Math.sin(a) * (r - w)));
  }
  s.setFromPoints(pts);
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.z = 0.03;
  m.receiveShadow = true;
  return m;
}

export abstract class MechView {
  readonly group = new THREE.Group();
  readonly anchors: Anchor[] = [];
  constructor(
    readonly ctx: MechCtx,
    readonly def: MechDef,
  ) {
    ctx.face.add(this.group);
  }
  abstract sync(s: BoxState): void;
  /** Animate one event for this mechanism. */
  async play(_ev: Ev, _s: BoxState): Promise<void> {}
  update(_dt: number, _t: number): void {}
  /** Face point a latch string starts from, or null when the machine draws its own. */
  outPoint(_latch: string): { face: FaceId; u: number; v: number } | null {
    return null;
  }
  /** Areas on the face strings should go around. */
  footprint(): Rect[] {
    return [];
  }
  /** Edge of the door this machine's latch should sit on, if it cares. */
  latchSide(_door: DoorDef): Edge | undefined {
    return undefined;
  }
  /** Called after a piece is placed or removed. */
  changed(_s: BoxState): void {}
  /** World point for hints and the camera. */
  focus(): THREE.Vector3 {
    return this.group.localToWorld(new THREE.Vector3(...this.center()));
  }
  protected center(): [number, number, number] {
    return [0, 0, 0];
  }
  /** World point to tap to work the machine. */
  usePoint(): THREE.Vector3 {
    return this.focus();
  }
  protected fired(s: BoxState) {
    return s.fired.includes(this.def.id);
  }
}

// ---------------------------------------------------------------- lever

export class LeverView extends MechView {
  declare readonly def: LeverDef;
  private pivot = new THREE.Group();

  constructor(ctx: MechCtx, def: LeverDef) {
    super(ctx, def);
    const { lib } = ctx;
    const mount = plate(1.3, 1.3);
    mount.position.set(def.u, def.v, 0.09);
    this.group.add(mount);
    this.pivot.position.set(def.u, def.v, 0.42);
    this.group.add(this.pivot);
    const arm = lib.mesh('lever', color(def.color));
    arm.rotation.z = Math.PI / 2;
    this.pivot.add(pick(arm, def.id));
    const hit = hitBox(1.1, def.len + 1.4, 0.9);
    hit.position.set(0, (def.len - 1) / 2, 0);
    this.pivot.add(pick(hit, def.id));
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.7, 14), darkMat);
    pin.rotation.x = Math.PI / 2;
    this.pivot.add(pin);
    const sid = `${def.id}.handle`;
    const sock = hitBox(2.3, 1.5, 1.2);
    sock.position.set(0, def.len + 0.6, 0);
    this.pivot.add(sock);
    this.anchors.push({
      id: sid,
      mech: def.id,
      accepts: def.handle,
      pickId: sid,
      parent: this.pivot,
      hit: sock,
      actuator: true,
      pose: (o) => {
        o.position.set(0, def.len + 0.6, 0);
        o.rotation.set(0, 0, 0);
      },
    });
  }

  protected center(): [number, number, number] {
    return [this.def.u, this.def.v + this.def.len / 2, 0.5];
  }

  usePoint() {
    return this.pivot.localToWorld(new THREE.Vector3(0, this.def.len * 0.5, 0.45));
  }

  outPoint() {
    return { face: this.def.face, u: this.def.u, v: this.def.v - 1.0 };
  }

  footprint(): Rect[] {
    const d = this.def;
    return [[d.u - 0.6, d.v - 0.7, d.u + 0.6, d.v + d.len + 1.3]];
  }

  sync(s: BoxState) {
    this.pivot.rotation.z = this.fired(s) ? THREE.MathUtils.degToRad(this.def.swing) : 0;
  }

  async play(ev: Ev) {
    if (ev.e !== 'lever') return;
    const sw = THREE.MathUtils.degToRad(this.def.swing);
    if (ev.ok) {
      this.ctx.sfx('lever');
      await this.ctx.tw.run(0.55, (k) => (this.pivot.rotation.z = sw * k), ease.back);
    } else {
      this.ctx.sfx('jiggle');
      await this.ctx.tw.run(0.45, (k) => (this.pivot.rotation.z = Math.sin(k * Math.PI * 3) * (1 - k) * 0.12), ease.linear);
    }
  }
}

// ---------------------------------------------------------------- winch

export class WinchView extends MechView {
  declare readonly def: WinchDef;
  private spool = new THREE.Group();
  private pulley!: THREE.Mesh;
  private string: THREE.Mesh[] = [];

  constructor(ctx: MechCtx, def: WinchDef) {
    super(ctx, def);
    const { lib } = ctx;
    const mount = plate(1.4, 1.4);
    mount.position.set(def.u, def.v, 0.09);
    this.group.add(mount);
    this.spool.position.set(def.u, def.v, 0.5);
    this.group.add(this.spool);
    this.spool.add(pick(lib.mesh('spool', color(def.color)), def.id));
    const arm = lib.mesh('crank_arm', color(def.color));
    arm.position.z = 0.45;
    this.spool.add(pick(arm, def.id));
    const hit = hitBall(1.4);
    this.spool.add(pick(hit, def.id));
    const sid = `${def.id}.handle`;
    const sock = hitBox(1.2, 1.2, 1.6);
    sock.position.set(1.1, 0, 1.2);
    this.spool.add(sock);
    this.anchors.push({
      id: sid,
      mech: def.id,
      accepts: def.handle,
      pickId: sid,
      parent: this.spool,
      hit: sock,
      actuator: true,
      pose: (o) => {
        o.rotation.set(Math.PI / 2, 0, 0);
        o.position.set(1.1, 0, 1.18);
      },
    });
    const pm = plate(0.7, 0.7);
    pm.position.set(def.pu, def.pv, 0.09);
    this.group.add(pm);
    this.pulley = lib.mesh('pulley');
    this.pulley.position.set(def.pu, def.pv, 0.5);
    this.group.add(pick(this.pulley, def.id));
  }

  protected center(): [number, number, number] {
    return [(this.def.u + this.def.pu) / 2, (this.def.v + this.def.pv) / 2, 0.6];
  }

  usePoint() {
    return this.spool.localToWorld(new THREE.Vector3(0, 0, 0.5));
  }

  footprint(): Rect[] {
    const d = this.def;
    return [
      [d.u - 1.4, d.v - 1.4, d.u + 1.4, d.v + 1.4],
      [d.pu - 0.6, d.pv - 0.6, d.pu + 0.6, d.pv + 0.6],
    ];
  }

  /** The winch draws its own string: spool → pulley → the latch. */
  attachString(latch: THREE.Vector3) {
    const d = this.def;
    const pts = [new THREE.Vector3(d.u + 0.3, d.v + 0.28, 0.5), new THREE.Vector3(d.pu + 0.32, d.pv + 0.1, 0.5), new THREE.Vector3(d.pu, d.pv + 0.34, 0.5), new THREE.Vector3(latch.x, latch.y, 0.25)];
    // Over the top of the pulley, then off to the latch.
    const path = [pts[0], pts[1], pts[2], pts[3]];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i];
      const b = path[i + 1];
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, a.distanceTo(b), 6), stringMat);
      seg.position.copy(a).add(b).multiplyScalar(0.5);
      seg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      this.group.add(seg);
      this.string.push(seg);
    }
  }

  sync(s: BoxState) {
    this.spool.rotation.z = this.fired(s) ? Math.PI * 4 : 0;
  }

  async play(ev: Ev) {
    if (ev.e !== 'winch') return;
    if (ev.ok) {
      this.ctx.sfx('winch');
      await this.ctx.tw.run(
        1.6,
        (k) => {
          this.spool.rotation.z = k * Math.PI * 4;
          this.pulley.rotation.z = -k * Math.PI * 6;
        },
        ease.inOut,
      );
    } else {
      this.ctx.sfx('jiggle');
      await this.ctx.tw.run(0.45, (k) => (this.spool.rotation.z = Math.sin(k * Math.PI * 3) * (1 - k) * 0.25), ease.linear);
    }
  }
}

// ---------------------------------------------------------------- gears

interface GearSlot {
  key: string;
  u: number;
  v: number;
  rotor: THREE.Group;
  /** Angle at phase 0 of the current turn. */
  base: number;
  kind: GearKind | null;
}

export class GearsView extends MechView {
  declare readonly def: GearsDef;
  private slots = new Map<string, GearSlot>();
  private crankArm = new THREE.Group();
  private omega: Record<string, number> = {};
  private pawls = new Map<string, THREE.Object3D>();

  constructor(ctx: MechCtx, def: GearsDef) {
    super(ctx, def);
    const { lib } = ctx;
    const mk = (key: string, u: number, v: number, kind: GearKind | null, tint?: number) => {
      const peg = lib.mesh('peg');
      peg.position.set(u, v, 0);
      this.group.add(peg);
      const rotor = new THREE.Group();
      rotor.position.set(u, v, 0.34);
      this.group.add(rotor);
      if (kind) {
        const g = lib.mesh(PART_OF[kind], tint);
        g.rotation.x = Math.PI / 2;
        rotor.add(pick(g, def.id));
      }
      this.slots.set(key, { key, u, v, rotor, base: 0, kind });
      return rotor;
    };
    // Crank: a fixed gear with an arm on the front.
    const crank = mk('crank', def.crank.u, def.crank.v, def.crank.gear, color('red'));
    this.crankArm.position.z = 0.36;
    crank.add(this.crankArm);
    this.crankArm.add(pick(ctx.lib.mesh('crank_arm', color('red')), def.id));
    const ch = hitBall(radius(def.crank.gear) + 0.5);
    crank.add(pick(ch, def.id));
    if (def.crank.handle) {
      const sid = `${def.id}.handle`;
      const sock = hitBox(1.0, 1.0, 2.4);
      sock.position.set(1.1, 0, 1.3);
      this.crankArm.add(sock);
      this.anchors.push({
        id: sid,
        mech: def.id,
        accepts: def.crank.handle,
        pickId: sid,
        parent: this.crankArm,
        hit: sock,
        actuator: true,
        pose: (o) => {
          o.rotation.set(0, -Math.PI / 2, 0);
          o.position.set(1.1, 0, 1.25);
        },
      });
    } else this.crankArm.add(pick(ctx.lib.mesh('crank_knob'), def.id));
    const crankDir = turnArrow(radius(def.crank.gear) + 0.45, false, 0xffffff);
    crankDir.position.set(def.crank.u, def.crank.v, 0.03);
    this.group.add(crankDir);
    // Outputs: ratchet gears with a pawl and an arrow showing the only way they turn.
    for (const o of def.outs) {
      mk(o.id, o.u, o.v, o.gear, color('grey'));
      const arrow = turnArrow(radius(o.gear) + 0.42, o.need === 'ccw', 0xffd23f);
      arrow.position.set(o.u, o.v, 0.03);
      this.group.add(arrow);
      const pawl = lib.mesh('latch');
      pawl.scale.setScalar(0.55);
      const r = radius(o.gear) + 0.55;
      // Sits above the gear, its tip resting on the teeth.
      pawl.position.set(o.u + (o.need === 'ccw' ? -0.75 : 0.75), o.v + r, 0.36);
      pawl.rotation.z = o.need === 'ccw' ? 0 : Math.PI;
      pawl.scale.y = o.need === 'ccw' ? 0.55 : -0.55;
      this.group.add(pawl);
      this.pawls.set(o.id, pawl);
    }
    for (const p of def.pegs) {
      const rotor = mk(p.id, p.u, p.v, null);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.06, 8, 24), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false }));
      ring.position.set(p.u, p.v, 0.06);
      ring.userData.pegRing = p.id;
      this.group.add(ring);
      const hit = hitBox(1.3, 1.3, 1.0);
      hit.position.set(p.u, p.v, 0.4);
      this.group.add(hit);
      this.anchors.push({
        id: p.id,
        mech: def.id,
        accepts: 'gear',
        pickId: p.id,
        parent: rotor,
        hit,
        pose: (o) => {
          o.rotation.set(Math.PI / 2, 0, 0);
          o.position.set(0, 0, 0);
        },
      });
    }
  }

  usePoint() {
    return this.slots.get('crank')!.rotor.localToWorld(new THREE.Vector3(0, 0, 0.4));
  }

  protected center(): [number, number, number] {
    const xs = [...this.slots.values()];
    return [xs.reduce((a, s) => a + s.u, 0) / xs.length, xs.reduce((a, s) => a + s.v, 0) / xs.length, 0.5];
  }

  outPoint(latch: string) {
    const o = this.def.outs.find((x) => x.id === latch)!;
    return { face: this.def.face, u: o.u, v: o.v };
  }

  footprint(): Rect[] {
    const d = this.def;
    const sq = (u: number, v: number, r: number): Rect => [u - r, v - r, u + r, v + r];
    return [
      sq(d.crank.u, d.crank.v, radius(d.crank.gear) + 0.3),
      ...d.outs.map((o) => sq(o.u, o.v, radius(o.gear) + 0.2)),
      ...d.pegs.map((p) => sq(p.u, p.v, 0.8)),
    ];
  }

  /** Line up the teeth of every gear the crank reaches. */
  private phase(s: BoxState) {
    const nodes = gearNodes(this.def, s, this.ctx.box.gearKindOf);
    for (const sl of this.slots.values()) sl.kind = nodes.find((n) => n.key === sl.key)?.kind ?? null;
    const seen = new Set(['crank']);
    const q = ['crank'];
    const crank = this.slots.get('crank')!;
    crank.base = crank.rotor.rotation.z;
    while (q.length) {
      const k = q.shift()!;
      const a = nodes.find((n) => n.key === k)!;
      const sa = this.slots.get(k)!;
      for (const b of nodes) {
        if (seen.has(b.key) || contact(a, b) !== 'mesh') continue;
        seen.add(b.key);
        q.push(b.key);
        const sb = this.slots.get(b.key)!;
        const th = Math.atan2(b.v - a.v, b.u - a.u);
        const pa = (2 * Math.PI) / TEETH[a.kind];
        const pb = (2 * Math.PI) / TEETH[b.kind];
        let ph = (th - sa.base) / pa;
        ph -= Math.floor(ph);
        sb.base = th + Math.PI - ph * pb - 0.5 * pb;
        sb.rotor.rotation.z = sb.base;
      }
    }
  }

  changed(s: BoxState) {
    this.phase(s);
  }

  sync(s: BoxState) {
    this.phase(s);
  }

  private turn(phi: number) {
    for (const sl of this.slots.values()) {
      const w = this.omega[sl.key];
      if (w != null) sl.rotor.rotation.z = sl.base + w * phi;
    }
  }

  async play(ev: Ev, s: BoxState) {
    if (ev.e !== 'gears') return;
    const tw = this.ctx.tw;
    if (ev.mode === 'nohandle') {
      this.ctx.sfx('jiggle');
      await tw.run(0.45, (k) => (this.crankArm.rotation.z = Math.sin(k * Math.PI * 3) * (1 - k) * 0.2), ease.linear);
      return;
    }
    this.phase(s);
    this.omega = ev.omega;
    if (ev.mode === 'jam') {
      this.ctx.sfx('gears', { rate: 0.9 });
      await tw.run(0.35, (k) => this.turn(k * 0.3), ease.out);
      this.ctx.sfx('jam');
      const pawl = ev.jamAt ? this.pawls.get(ev.jamAt) : null;
      const jam = ev.jamAt ? this.slots.get(ev.jamAt) : null;
      await tw.run(
        0.5,
        (k) => {
          const w = Math.sin(k * Math.PI * 7) * (1 - k);
          this.turn(0.3 + w * 0.04);
          if (pawl) pawl.position.z = 0.36 + Math.abs(w) * 0.15;
          if (jam) jam.rotor.position.z = 0.34 + Math.abs(w) * 0.12;
        },
        ease.linear,
      );
      await tw.run(0.4, (k) => this.turn(0.3 * (1 - k)), ease.inOut);
      return;
    }
    this.ctx.sfx('gears');
    await tw.run(2.0, (k) => this.turn(k * Math.PI * 2), ease.inOut);
    for (const sl of this.slots.values()) sl.base = sl.rotor.rotation.z;
  }
}

// ---------------------------------------------------------------- slider

export class SliderView extends MechView {
  declare readonly def: SliderDef;
  private block = new THREE.Group();
  private stop!: THREE.Mesh;

  constructor(ctx: MechCtx, def: SliderDef) {
    super(ctx, def);
    const { lib } = ctx;
    const tint = color(def.color);
    // Rail: a row of bricks with gaps in it.
    const gaps = [...def.gaps].sort((a, b) => a.u - b.u);
    let x = def.u0;
    const runs: [number, number][] = [];
    for (const g of gaps) {
      runs.push([x, g.u]);
      x = g.u + g.len;
    }
    runs.push([x, def.u1]);
    for (const [a, b] of runs) {
      let p = a;
      while (b - p > 0.01) {
        const left = Math.round((b - p) * 100) / 100;
        const len = left >= 6 ? 4 : left > 4 ? Math.ceil(left / 2) : left;
        const L = Math.max(1, Math.min(4, Math.round(len)));
        const real = Math.min(L, left);
        const br = lib.mesh(`brick_1x${L}`, tint);
        br.scale.x = real / L;
        br.position.set(p + real / 2, def.v - 0.6, 0.5);
        this.group.add(br);
        p += real;
      }
    }
    for (const g of gaps) {
      const hit = hitBox(g.len + 0.2, 1.6, 1.4);
      hit.position.set(g.u + g.len / 2, def.v - 0.6, 0.6);
      this.group.add(hit);
      const notch = plate(g.len, 0.25, 0.1);
      notch.position.set(g.u + g.len / 2, def.v - 1.12, 0.05);
      this.group.add(notch);
      this.anchors.push({
        id: g.id,
        mech: def.id,
        accepts: `b1x${g.len}` as BrickKind,
        pickId: g.id,
        parent: this.group,
        hit,
        pose: (o) => {
          o.rotation.set(0, 0, 0);
          o.position.set(g.u + g.len / 2, def.v - 0.6, 0.5);
        },
      });
    }
    this.block.add(ctx.lib.mesh('slider', color('red')));
    this.block.add(ctx.lib.mesh('slider_knob'));
    const bh = hitBox(2.4, 1.6, 2.2);
    bh.position.set(0, 0.4, 0.4);
    this.block.add(bh);
    this.block.traverse((o) => pick(o, def.id));
    this.block.position.set(def.u0 + 1, def.v + 0.17, 0.5);
    this.group.add(this.block);
    this.stop = plate(0.3, 1.3, 1.0);
    this.stop.position.set(def.u1 + 0.15, def.v + 0.5, 0.5);
    this.group.add(this.stop);
  }

  protected center(): [number, number, number] {
    return [(this.def.u0 + this.def.u1) / 2, this.def.v, 0.6];
  }

  usePoint() {
    return this.block.localToWorld(new THREE.Vector3(0, 0.3, 0.6));
  }

  outPoint() {
    return { face: this.def.face, u: this.def.u1 + 0.35, v: this.def.v + 0.5 };
  }

  footprint(): Rect[] {
    const d = this.def;
    return [[d.u0 - 0.1, d.v - 1.25, d.u1 + 0.35, d.v + 0.95]];
  }

  sync(s: BoxState) {
    this.block.position.x = this.fired(s) ? this.def.u1 - 1 : this.def.u0 + 1;
    this.block.rotation.z = 0;
  }

  async play(ev: Ev) {
    if (ev.e !== 'slider') return;
    const tw = this.ctx.tw;
    const x0 = this.def.u0 + 1;
    this.ctx.sfx('slide');
    if (ev.ok) {
      const x1 = this.def.u1 - 1;
      await tw.run(0.25 + (x1 - x0) * 0.09, (k) => (this.block.position.x = lerp(x0, x1, k)), ease.in);
      this.ctx.sfx('clunk');
      await tw.run(0.3, (k) => (this.stop.position.x = this.def.u1 + 0.15 + Math.sin(k * Math.PI) * 0.12), ease.out);
    } else {
      const x1 = ev.stopAt - 1 + 0.35;
      await tw.run(0.2 + Math.max(0, x1 - x0) * 0.08, (k) => (this.block.position.x = lerp(x0, x1, k)), ease.out);
      this.ctx.sfx('jiggle');
      await tw.run(0.45, (k) => (this.block.rotation.z = -Math.sin(k * Math.PI) * 0.22), ease.inOut);
      await tw.run(0.45, (k) => (this.block.position.x = lerp(x1, x0, k)), ease.inOut);
    }
  }
}

// ---------------------------------------------------------------- balance

export class BalanceView extends MechView {
  declare readonly def: BalanceDef;
  private beam = new THREE.Group();
  private left = new THREE.Group();
  private right = new THREE.Group();
  private button!: THREE.Mesh;
  private angle = 0;
  static readonly MAX = THREE.MathUtils.degToRad(14);
  /** How far the pans hang below the beam ends. */
  static readonly HANG = 4.0;
  /** Pan depth offset from the beam (out of the face). */
  static readonly PZ = 0.28;

  constructor(ctx: MechCtx, def: BalanceDef) {
    super(ctx, def);
    const { lib } = ctx;
    const H = BalanceView.HANG;
    const PZ = BalanceView.PZ;
    const post = lib.mesh('post');
    post.position.set(def.u, def.v, 0.25);
    this.group.add(post);
    this.beam.position.set(def.u, def.v, 0.72);
    this.group.add(this.beam);
    const beam = lib.mesh('beam', color(def.color));
    this.beam.add(pick(beam, def.id));
    const bh = hitBox(6.6, 0.9, 1.0);
    this.beam.add(pick(bh, def.id));
    for (const side of [this.left, this.right]) {
      const pan = lib.mesh('pan');
      pan.position.set(0, -H, PZ);
      side.add(pan);
      for (const sx of [-1.05, 1.05]) {
        const a = new THREE.Vector3(0, 0, PZ);
        const b = new THREE.Vector3(sx, -H + 0.28, PZ);
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, a.distanceTo(b), 6), stringMat);
        str.position.copy(a).add(b).multiplyScalar(0.5);
        str.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        side.add(str);
      }
      side.position.z = 0.72;
      this.group.add(side);
    }
    // The counterweight: fixed grey bricks in the left pan.
    let y = -H + 0.04;
    for (const k of def.counter) {
      const br = lib.mesh(PART_OF[k], color('grey'));
      br.position.set(0, y + 0.6, PZ);
      this.left.add(br);
      y += 1.2;
    }
    const panHit = hitBox(3.0, 4.4, 2.4);
    panHit.position.set(0, -H + 1.9, PZ + 0.2);
    panHit.userData.pick = { kind: 'socket', id: `${def.id}.pan` };
    this.right.add(panHit);
    for (let i = 0; i < def.slots; i++) {
      const sid = `${def.id}.s${i}`;
      this.anchors.push({
        id: sid,
        mech: def.id,
        accepts: 'brick',
        pickId: `${def.id}.pan`,
        parent: this.right,
        hit: null,
        pose: (o) => {
          o.rotation.set(0, 0, 0);
          o.position.set(0, -H + 0.64 + i * 1.2, PZ);
        },
      });
    }
    // The button the pan presses when it goes all the way down, and the
    // little arm that pulls the latch string.
    const bx = def.u + def.arm;
    const by = def.v - H - 0.94;
    const base = plate(1.2, 0.3, 0.9);
    base.position.set(bx, by - 0.3, 0.5);
    this.group.add(base);
    const arm = plate(1.5, 0.18, 0.3);
    arm.position.set(bx + 0.75, by - 0.3, 0.6);
    this.group.add(arm);
    this.button = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.3, 16), new THREE.MeshStandardMaterial({ color: color('red'), roughness: 0.35 }));
    this.button.position.set(bx, by, 0.5);
    this.button.castShadow = true;
    this.group.add(this.button);
    this.pose(0);
  }

  protected center(): [number, number, number] {
    return [this.def.u, this.def.v - 2.0, 0.8];
  }

  usePoint() {
    return this.beam.localToWorld(new THREE.Vector3(-1.4, 0, 0.3));
  }

  outPoint() {
    const d = this.def;
    return { face: d.face, u: d.u + d.arm + 1.45, v: d.v - BalanceView.HANG - 1.24 };
  }

  footprint(): Rect[] {
    const d = this.def;
    return [[d.u - d.arm - 1.4, d.v - BalanceView.HANG - 1.45, d.u + d.arm + 1.4, d.v + 0.5]];
  }

  private pose(a: number) {
    this.angle = a;
    this.beam.rotation.z = a;
    const d = this.def;
    this.left.position.set(d.u - d.arm * Math.cos(a), d.v - d.arm * Math.sin(a), 0.72);
    this.right.position.set(d.u + d.arm * Math.cos(a), d.v + d.arm * Math.sin(a), 0.72);
  }

  /** Re-stack the pan so bricks always sit on each other. */
  private restack() {
    let y = -BalanceView.HANG + 0.04;
    for (let i = 0; i < this.def.slots; i++) {
      const m = this.ctx.placed(`${this.def.id}.s${i}`);
      if (!m) continue;
      m.position.y = y + 0.6;
      y += 1.2;
    }
  }

  changed() {
    this.restack();
  }

  sync(s: BoxState) {
    const t = this.ctx.box.balanceTilt(s, this.def);
    this.pose(-t * BalanceView.MAX);
    this.button.position.y = this.def.v - BalanceView.HANG - 0.94 - (this.fired(s) ? 0.12 : 0);
    this.restack();
  }

  async play(ev: Ev) {
    if (ev.e !== 'balance') return;
    this.restack();
    const from = this.angle;
    const to = -ev.tilt * BalanceView.MAX;
    if (Math.abs(to - from) > 1e-3) this.ctx.sfx('creak', { rate: 0.9 + Math.random() * 0.2 });
    await this.ctx.tw.run(0.8, (k) => this.pose(lerp(from, to, k)), ease.back);
    if (ev.ok) {
      this.ctx.sfx('clunk');
      const y0 = this.def.v - BalanceView.HANG - 0.94;
      await this.ctx.tw.run(0.2, (k) => (this.button.position.y = y0 - 0.12 * k), ease.out);
    }
  }
}

// ---------------------------------------------------------------- marble run

const RAMP_TILT = 0.42;

export class MarbleView extends MechView {
  declare readonly def: MarbleDef;
  private arms = new Map<string, THREE.Group>();
  private holder = new THREE.Group();
  private gate!: THREE.Mesh;
  private cup = new THREE.Group();
  private ball: THREE.Object3D | null = null;
  private btn!: THREE.Object3D;

  constructor(ctx: MechCtx, def: MarbleDef) {
    super(ctx, def);
    const { lib } = ctx;
    const X = (k: number) => def.u0 + k * def.dx;
    const Y = (r: number) => def.v0 - r * def.dy;
    // A pegboard of low mounting studs: the marble rolls in front of them.
    const pegMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.4, metalness: 0.3 });
    const pegGeo = new THREE.CylinderGeometry(0.16, 0.16, 0.2, 14);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry((def.lanes - 1) * def.dx + 1.2, (def.rows - 1) * def.dy + 1.4, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x3a4150, roughness: 0.7 }),
    );
    board.position.set(X((def.lanes - 1) / 2), Y((def.rows - 1) / 2) + 0.1, 0.04);
    board.receiveShadow = true;
    this.group.add(board);
    for (let r = 0; r < def.rows; r++)
      for (let k = r % 2 === def.start % 2 ? 0 : 1; k < def.lanes; k += 2) {
        const p = new THREE.Mesh(pegGeo, pegMat);
        p.rotation.x = Math.PI / 2;
        p.position.set(X(k), Y(r), 0.18);
        this.group.add(p);
      }
    const fixedTint = color('grey');
    const ringMat = new THREE.MeshStandardMaterial({ color: color(def.color), roughness: 0.4 });
    for (const c of def.cells) {
      const cell = new THREE.Group();
      cell.position.set(X(c.k), Y(c.r), 0.5);
      this.group.add(cell);
      const arm = new THREE.Group();
      cell.add(arm);
      const dir = c.fixed ?? c.dir ?? 'R';
      this.setArm(arm, dir === 'R' ? 1 : -1);
      if (c.fixed) {
        const ramp = lib.mesh('ramp', fixedTint);
        ramp.position.set(0.6, 0.1, 0);
        ramp.rotation.y = Math.PI;
        arm.add(ramp);
      } else if (c.socket) {
        this.arms.set(c.socket, arm);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 8, 20), ringMat);
        ring.position.z = -0.3;
        cell.add(ring);
        const hit = hitBox(1.7, 1.2, 1.2);
        hit.position.set(0, -0.2, 0.2);
        cell.add(hit);
        this.anchors.push({
          id: c.socket,
          mech: def.id,
          accepts: 'ramp',
          pickId: c.socket,
          parent: arm,
          hit,
          pose: (o) => {
            o.rotation.set(0, Math.PI, 0);
            o.position.set(0.6, 0.1, 0);
          },
        });
      }
    }
    // Holder with a gate at the top of the start lane.
    this.holder.position.set(X(def.start), def.v0 + 0.8, 0.5);
    this.group.add(this.holder);
    const hcup = lib.mesh('cup');
    hcup.scale.set(0.85, 0.7, 0.85);
    this.holder.add(pick(hcup, def.id));
    this.gate = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.08, 0.7), new THREE.MeshStandardMaterial({ color: color('red'), roughness: 0.4 }));
    this.gate.position.set(0, -0.02, 0);
    this.holder.add(pick(this.gate, def.id));
    const hh = hitBox(1.3, 1.3, 1.3);
    hh.position.set(0, 0.3, 0.2);
    this.holder.add(hh);
    const sid = `${def.id}.holder`;
    this.anchors.push({
      id: sid,
      mech: def.id,
      accepts: 'marble',
      pickId: sid,
      parent: this.holder,
      hit: hh,
      actuator: true,
      pose: (o) => {
        o.rotation.set(0, 0, 0);
        o.position.set(0, 0.33, 0);
      },
    });
    // A release button beside the holder.
    const btn = lib.mesh('plunger', color('red'));
    btn.rotation.z = Math.PI;
    btn.scale.setScalar(0.7);
    btn.position.set(X(def.start) - 1.0, def.v0 + 0.95, 0.5);
    this.group.add(pick(btn, def.id));
    const bh = hitBox(1.2, 1.0, 1.0);
    bh.position.copy(btn.position);
    this.group.add(pick(bh, def.id));
    this.btn = btn;
    // Cup under the goal lane; a trough under the rest.
    const yb = this.binY();
    this.cup.position.set(X(def.goal), yb, 0.5);
    this.group.add(this.cup);
    const c = lib.mesh('cup');
    this.cup.add(c);
    const trough = (x0: number, x1: number) => {
      if (x1 - x0 < 0.2) return;
      const t = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.14, 0.9), darkMat);
      t.position.set((x0 + x1) / 2, yb - 0.02, 0.5);
      t.castShadow = true;
      this.group.add(t);
      for (const ex of [x0, x1]) {
        const lip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.9), darkMat);
        lip.position.set(ex, yb + 0.15, 0.5);
        this.group.add(lip);
      }
    };
    trough(X(0) - 0.55, X(def.goal) - 0.7);
    trough(X(def.goal) + 0.7, X(def.lanes - 1) + 0.55);
  }

  usePoint() {
    return this.btn.localToWorld(new THREE.Vector3(0, 0, 0));
  }

  private binY() {
    return this.def.v0 - this.def.rows * this.def.dy - 0.05;
  }

  protected center(): [number, number, number] {
    const d = this.def;
    return [d.u0 + ((d.lanes - 1) * d.dx) / 2, d.v0 - ((d.rows - 1) * d.dy) / 2, 0.6];
  }

  outPoint() {
    const d = this.def;
    return { face: d.face, u: d.u0 + d.goal * d.dx, v: this.binY() - 0.3 };
  }

  footprint(): Rect[] {
    const d = this.def;
    return [[d.u0 - 0.6, this.binY() - 0.2, d.u0 + (d.lanes - 1) * d.dx + 0.6, d.v0 + 1.5]];
  }

  /** The cup hangs over the door: its latch goes on the side nearest the cup. */
  latchSide(door: DoorDef): Edge {
    return this.def.u0 + this.def.goal * this.def.dx <= door.u ? 'left' : 'right';
  }

  private setArm(arm: THREE.Group, s: number) {
    arm.scale.x = s;
    arm.rotation.z = -RAMP_TILT * s;
  }

  sync(s: BoxState) {
    for (const [sid, arm] of this.arms) {
      const cell = this.def.cells.find((c) => c.socket === sid)!;
      const dir = s.flip[sid] ?? cell.dir ?? 'R';
      this.setArm(arm, dir === 'R' ? 1 : -1);
    }
    const inCup = s.cups[this.def.id];
    if (inCup && !this.ball) {
      this.ball = this.ctx.itemMesh(inCup);
      this.ball.position.set(0, 0.3, 0);
      this.cup.add(this.ball);
      this.cup.position.y = this.binY() - 0.22;
    }
    this.gate.rotation.x = 0;
  }

  async play(ev: Ev, s: BoxState) {
    const tw = this.ctx.tw;
    if (ev.e === 'flip') {
      const arm = this.arms.get(ev.socket);
      if (!arm) return;
      const from = arm.scale.x;
      const to = ev.dir === 'R' ? 1 : -1;
      this.ctx.sfx('flip');
      await tw.run(0.28, (k) => this.setArm(arm, lerp(from, to, k)), ease.inOut);
      return;
    }
    if (ev.e !== 'marble') return;
    const d = this.def;
    this.ctx.sfx('click');
    await tw.run(0.22, (k) => (this.gate.rotation.x = k * 1.3), ease.out);
    if (ev.result === 'empty') {
      await tw.run(0.3, (k) => (this.gate.rotation.x = (1 - k) * 1.3), ease.inOut);
      return;
    }
    const ball = this.ctx.release(`${d.id}.holder`) ?? new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), darkMat);
    this.group.add(ball);
    const X = (k: number) => d.u0 + k * d.dx;
    const Y = (r: number) => d.v0 - r * d.dy;
    const pts: THREE.Vector3[] = [new THREE.Vector3(X(d.start), d.v0 + 1.13, 0.5)];
    const drop = Math.sin(RAMP_TILT) * 1.3;
    for (const st of ev.path) {
      if (st.from === st.to) continue;
      const dir = st.to > st.from ? 1 : -1;
      pts.push(new THREE.Vector3(X(st.from) + dir * 0.05, Y(st.r) + 0.42, 0.5));
      pts.push(new THREE.Vector3(X(st.from) + dir * 1.12, Y(st.r) + 0.42 - drop, 0.5));
      pts.push(new THREE.Vector3(X(st.to), Y(st.r) - 0.15 - drop, 0.5));
    }
    const yb = this.binY();
    const goal = ev.result === 'goal';
    pts.push(new THREE.Vector3(X(ev.end), yb + (goal ? 0.3 : 0.38), 0.5));
    // Roll along the path: falls speed up, ramps roll steady.
    let last = pts[0].clone();
    ball.position.copy(last);
    this.ctx.sfx('roll');
    for (let i = 1; i < pts.length; i++) {
      const a = last.clone();
      const b = pts[i];
      const len = a.distanceTo(b);
      const falling = Math.abs(b.y - a.y) > Math.abs(b.x - a.x) * 1.5;
      const dur = Math.max(0.06, len / (falling ? 9 : 6));
      await tw.run(
        dur,
        (k) => {
          ball.position.lerpVectors(a, b, k);
          ball.rotation.z -= ((b.x - a.x) / 0.3) * (1 / 60);
        },
        falling ? ease.in : ease.linear,
      );
      if (!falling) this.ctx.sfx('ramptick', { rate: 0.9 + Math.random() * 0.3 });
      last = b.clone();
    }
    await tw.run(0.25, (k) => (this.gate.rotation.x = (1 - k) * 1.3), ease.inOut);
    if (goal) {
      this.cup.attach(ball);
      this.ball = ball;
      this.ctx.sfx('plink');
      await tw.run(0.35, (k) => (this.cup.position.y = yb - 0.22 * k), ease.out);
    } else {
      this.ctx.sfx('thud');
      // Rolls along the trough and back out to the tray.
      await tw.run(0.4, (k) => (ball.position.x = lerp(X(ev.end), X(ev.end) + (ev.end < d.goal ? -0.4 : 0.4), k)), ease.out);
      ball.removeFromParent();
    }
    void s;
  }
}

// ---------------------------------------------------------------- push rod

export class RodView extends MechView {
  declare readonly def: RodDef;
  private train = new THREE.Group();
  static readonly PUSH = 0.7;

  constructor(ctx: MechCtx, def: RodDef) {
    super(ctx, def);
    const { lib } = ctx;
    this.group.add(this.train);
    const tint = color(def.color);
    const mat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.35 });
    const gaps = [...def.gaps].sort((a, b) => a.v - b.v);
    let v = def.v0 + 0.55;
    const runs: [number, number][] = [];
    for (const g of gaps) {
      runs.push([v, g.v]);
      v = g.v + g.len;
    }
    runs.push([v, def.v1]);
    for (const [a, b] of runs) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, b - a - 0.04, 16), mat);
      seg.position.set(def.u, (a + b) / 2, -0.1);
      seg.castShadow = true;
      this.train.add(pick(seg, def.id));
    }
    const pl = lib.mesh('plunger', color('red'));
    pl.rotation.z = Math.PI / 2;
    pl.scale.setScalar(0.9);
    pl.position.set(def.u, def.v0, -0.05);
    this.train.add(pick(pl, def.id));
    const ph = hitBox(1.6, 1.8, 1.6);
    ph.position.set(def.u, def.v0, 0.2);
    this.train.add(pick(ph, def.id));
    for (const g of gaps) {
      const hit = hitBox(1.2, g.len + 0.3, 1.2);
      hit.position.set(def.u, g.v + g.len / 2, 0.2);
      this.group.add(hit);
      this.anchors.push({
        id: g.id,
        mech: def.id,
        accepts: 'rod',
        pickId: g.id,
        parent: this.train,
        hit,
        pose: (o) => {
          o.rotation.set(0, 0, Math.PI / 2);
          o.position.set(def.u, g.v + g.len / 2, -0.1);
        },
      });
    }
  }

  protected center(): [number, number, number] {
    return [this.def.u, (this.def.v0 + this.def.v1) / 2, 0.3];
  }

  usePoint() {
    return this.train.localToWorld(new THREE.Vector3(this.def.u, this.def.v0, 0.25));
  }

  outPoint() {
    return { face: this.def.face, u: this.def.u, v: this.def.v1 - 0.2 };
  }

  footprint(): Rect[] {
    const d = this.def;
    return [[d.u - 0.5, d.v0 - 0.7, d.u + 0.5, d.v1 - 0.3]];
  }

  sync(s: BoxState) {
    this.train.position.y = this.fired(s) ? RodView.PUSH : 0;
  }

  async play(ev: Ev) {
    if (ev.e !== 'rod') return;
    const tw = this.ctx.tw;
    this.ctx.sfx('slide');
    if (ev.ok) {
      await tw.run(0.45, (k) => (this.train.position.y = RodView.PUSH * k), ease.back);
      this.ctx.sfx('clunk');
    } else {
      await tw.run(0.2, (k) => (this.train.position.y = 0.3 * k), ease.out);
      this.ctx.sfx('jiggle');
      await tw.run(0.35, (k) => (this.train.position.y = 0.3 * (1 - k)), ease.bounce);
    }
  }
}

export function makeMech(ctx: MechCtx, def: MechDef): MechView {
  switch (def.type) {
    case 'lever':
      return new LeverView(ctx, def);
    case 'winch':
      return new WinchView(ctx, def);
    case 'gears':
      return new GearsView(ctx, def);
    case 'slider':
      return new SliderView(ctx, def);
    case 'balance':
      return new BalanceView(ctx, def);
    case 'marble':
      return new MarbleView(ctx, def);
    case 'rod':
      return new RodView(ctx, def);
  }
}
