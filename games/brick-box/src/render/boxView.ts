import * as THREE from 'three';
import type { BoxState, DoorDef, Ev, FaceId, ItemKind, PickupDef } from '../logic/types';
import { isGear, type Box } from '../logic/state';
import { clashes, gearNodes } from '../logic/gears';
import type { PartLib } from './assets';
import { buildDoor, buildShell, buildString, buildStuds, type DoorView, type LatchView } from './shell';
import { routeString, type Rect } from './strings';
import { makeMech, WinchView, type Anchor, type MechCtx, type MechView } from './mechs';
import { ghostMats, gearOuter, hitBall, itemMesh, PART_OF, restHeight } from './items';
import { color, FACE_BASIS, faceMatrix } from './palette';
import { ease, type Tweens } from './tween';

export const FACES: FaceId[] = ['F', 'R', 'B', 'L', 'T'];

export type PickKind = 'pickup' | 'socket' | 'placed' | 'mech' | 'door';
export interface Picked {
  kind: PickKind;
  id: string;
}

export interface BoxViewOpts {
  lib: PartLib;
  box: Box;
  tw: Tweens;
  sfx: (name: string, opts?: { rate?: number; gain?: number }) => void;
  wood: THREE.Texture | null;
}

const GLOW = new THREE.Color(0xffc53d);

function shown(o: THREE.Object3D | null): boolean {
  for (let x = o; x; x = x.parent) if (!x.visible) return false;
  return true;
}

function pickOf(o: THREE.Object3D | null): Picked | null {
  for (let x = o; x; x = x.parent) if (x.userData.pick) return x.userData.pick as Picked;
  return null;
}

/** The whole box: shell, doors, latches, strings, machines and loose pieces. */
export class BoxView {
  /** Turns with the view (yaw); holds the turntable and the box. */
  readonly root = new THREE.Group();
  readonly faces = {} as Record<FaceId, THREE.Group>;
  readonly doors = new Map<string, DoorView>();
  readonly latchViews: LatchView[] = [];
  readonly mechs = new Map<string, MechView>();
  readonly anchors = new Map<string, Anchor>();
  private ghosts = new Map<string, THREE.Mesh>();
  private placed = new Map<string, THREE.Object3D>();
  private pickups = new Map<string, THREE.Object3D>();
  private strings = new Map<string, THREE.MeshStandardMaterial>();
  private latchMats = new Map<LatchView, THREE.MeshStandardMaterial>();
  private glowing = new Map<THREE.MeshStandardMaterial, number>();
  private ray = new THREE.Raycaster();
  private held: string | null = null;
  private state: BoxState | null = null;
  private time = 0;
  readonly box: Box;
  private o: BoxViewOpts;

  constructor(o: BoxViewOpts) {
    this.o = o;
    this.box = o.box;
    const { lib, box } = o;
    const def = box.def;
    for (const f of FACES) {
      const g = new THREE.Group();
      faceMatrix(f).decompose(g.position, g.quaternion, g.scale);
      this.root.add(g);
      this.faces[f] = g;
    }

    const shell = buildShell(lib, def);
    shell.mesh.userData.block = true;
    this.root.add(shell.mesh);
    this.root.add(this.turntable(o.wood));

    // Machines first: doors ask them where their latches go.
    for (const m of def.mechs) {
      const ctx: MechCtx = {
        lib,
        box,
        tw: o.tw,
        face: this.faces[m.face],
        placed: (sid) => this.placed.get(sid),
        release: (sid) => {
          const mesh = this.placed.get(sid);
          this.placed.delete(sid);
          if (mesh) mesh.userData.pick = null;
          return mesh;
        },
        itemMesh: (item) => this.itemFor(item),
        sfx: o.sfx,
      };
      const mv = makeMech(ctx, m);
      this.mechs.set(m.id, mv);
      for (const a of mv.anchors) {
        this.anchors.set(a.id, a);
        if (a.hit) a.hit.userData.pick = { kind: 'socket', id: a.pickId };
      }
    }

    for (const d of def.doors) {
      const from = (box.latches.get(d.id) ?? []).map((l) => {
        const mech = box.mechs.get(box.latchMech.get(l)!)!;
        return { id: l, face: mech.face, edge: this.mechs.get(mech.id)!.latchSide(d) };
      });
      const dv = buildDoor(lib, def, d, this.faces[d.face], from);
      dv.pivot.traverse((x) => {
        if ((x.userData.pick as Picked | undefined)?.kind === 'door') x.userData.doorPick = x.userData.pick;
      });
      this.doors.set(d.id, dv);
      for (const lv of dv.latches) {
        this.latchViews.push(lv);
        const hook = lv.group.children[0] as THREE.Mesh;
        const mat = (hook.material as THREE.MeshStandardMaterial).clone();
        hook.material = mat;
        this.latchMats.set(lv, mat);
      }
    }

    // Strings from each machine to the latches it lifts.
    for (const lv of this.latchViews) {
      const mv = this.mechs.get(box.latchMech.get(lv.id)!)!;
      const out = mv.outPoint(lv.id);
      if (!out) {
        if (mv instanceof WinchView) mv.attachString(lv.at);
        continue;
      }
      const pts = routeString(out.face, [out.u, out.v], lv.face, [lv.at.x, lv.at.y], (f) => this.obstacles(f, lv));
      const g = buildString(pts, 0x2e333a, 0.065);
      const mat = (g.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
      this.strings.set(lv.id + ':' + lv.door, mat);
      this.root.add(g);
    }

    // Studs on the top plate, except over lids and grooves.
    const topDoors = def.doors.filter((d) => d.face === 'T');
    const rods = def.mechs.filter((m) => m.type === 'rod');
    const studs = buildStuds(shell.plate, (u, v) => {
      for (const d of topDoors) if (Math.abs(u - d.u) < d.w / 2 + 0.15 && Math.abs(v - d.v) < d.h / 2 + 0.15) return true;
      for (const r of rods) if (Math.abs(u - (r as { u: number }).u) < 0.6) return true;
      return false;
    });
    this.root.add(studs);

    for (const p of def.pickups) this.addPickup(p);
  }

  private turntable(wood: THREE.Texture | null): THREE.Object3D {
    const g = new THREE.Group();
    const side = new THREE.MeshStandardMaterial({ color: 0x8a5a33, roughness: 0.6 });
    const top = new THREE.MeshStandardMaterial({ color: wood ? 0xffffff : 0xb07a48, map: wood, roughness: 0.55 });
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(8.4, 8.6, 0.7, 72), [side, top, side]);
    disc.position.y = -5.35;
    disc.receiveShadow = true;
    disc.castShadow = true;
    disc.userData.block = true;
    g.add(disc);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(8.45, 0.12, 8, 72), new THREE.MeshStandardMaterial({ color: 0xf2c14e, roughness: 0.3, metalness: 0.4 }));
    rim.rotation.x = Math.PI / 2;
    rim.position.y = -5.0;
    g.add(rim);
    return g;
  }

  /** Rects strings should avoid on a face. */
  private obstacles(f: FaceId, skip: LatchView): Rect[] {
    const out: Rect[] = [];
    for (const d of this.box.def.doors) if (d.face === f) out.push([d.u - d.w / 2 - 0.1, d.v - d.h / 2 - 0.1, d.u + d.w / 2 + 0.1, d.v + d.h / 2 + 0.1]);
    for (const mv of this.mechs.values()) if (mv.def.face === f) out.push(...mv.footprint());
    for (const lv of this.latchViews) if (lv.face === f && lv !== skip) out.push([lv.at.x - 0.45, lv.at.y - 0.45, lv.at.x + 0.45, lv.at.y + 0.45]);
    for (const p of this.box.def.pickups) if (p.face === f && !p.in) out.push([p.u - 1.1, p.v - 0.8, p.u + 1.1, p.v + 0.8]);
    return out;
  }

  // ------------------------------------------------------------ items

  itemFor(item: string): THREE.Object3D {
    const p = this.box.pickups.get(item)!;
    return itemMesh(this.o.lib, p.kind, p.color, this.box.def.trophy);
  }

  /** Where a pickup rests: loose on a face, or inside its compartment. */
  private addPickup(p: PickupDef) {
    const mesh = this.itemFor(p.id);
    const holder = new THREE.Group();
    holder.add(mesh);
    holder.userData.pick = { kind: 'pickup', id: p.id };
    const pad = hitBall(p.kind === 'trophy' ? 1.6 : 0.95);
    pad.position.y = p.kind === 'trophy' ? 1.2 : 0;
    holder.add(pad);
    const rot = THREE.MathUtils.degToRad(p.rot ?? 0);
    const d = p.in ? this.box.door(p.in) : null;
    const dv = d ? this.doors.get(d.id)! : null;
    const parent = dv ? dv.content : this.faces[p.face];
    const k = p.kind;
    if (!d || d.face === 'T') {
      // Lying on the face (or the floor of a top compartment): natural up = out of the face.
      const z = d ? -d.depth : 0.2;
      holder.rotation.set(Math.PI / 2, rot, 0, 'XYZ');
      holder.position.set(p.u, d ? p.v : p.v, z + (k === 'trophy' ? 0.02 : restHeight(k)));
    } else {
      // On the floor of a side compartment (a drawer's floor is a little higher).
      const floor = d.v - d.h / 2 + (d.kind === 'drawer' ? 0.18 : 0.03);
      const back = d.kind === 'drawer' ? 0.1 : 0;
      const z = -(p.z ?? d.depth / 2) - back;
      const stand = isGear(k) && p.pose !== 'flat';
      if (stand) {
        holder.rotation.set(Math.PI / 2, 0, rot, 'XYZ');
        holder.position.set(p.u, floor + gearOuter(k), p.z != null ? z : Math.min(z, -0.45));
      } else {
        holder.rotation.set(0, rot, 0);
        holder.position.set(p.u, floor + (k === 'trophy' ? 0 : restHeight(k)), z);
      }
    }
    parent.add(holder);
    this.pickups.set(p.id, holder);
  }

  private placeMesh(sid: string, item: string): THREE.Object3D {
    const a = this.anchors.get(sid)!;
    const m = this.itemFor(item);
    a.pose(m, this.box.kind(item));
    m.userData.pick = { kind: 'placed', id: sid };
    m.userData.item = item;
    a.parent.add(m);
    this.placed.set(sid, m);
    return m;
  }

  // ------------------------------------------------------------ state

  /** Snap every part to a state (no animation). */
  sync(s: BoxState) {
    this.state = s;
    for (const [id, h] of this.pickups) {
      h.visible = !s.taken.includes(id);
      h.scale.setScalar(1);
    }
    for (const [sid, a] of this.anchors) {
      const item = s.sockets[sid];
      const cur = this.placed.get(sid);
      if (cur && cur.userData.item !== item) {
        cur.removeFromParent();
        this.placed.delete(sid);
      }
      if (item && !this.placed.has(sid)) this.placeMesh(sid, item);
      if (a.hit) a.hit.userData.pick = item ? { kind: 'placed', id: sid } : { kind: 'socket', id: a.pickId };
    }
    for (const dv of this.doors.values()) {
      dv.pose(s.open.includes(dv.def.id) ? 1 : 0);
      for (const lv of dv.latches) lv.lift(s.fired.includes(lv.id) ? 1 : 0);
      this.doorHit(dv, s.open.includes(dv.def.id));
    }
    for (const mv of this.mechs.values()) {
      mv.sync(s);
      mv.changed(s);
    }
    this.refreshGhosts();
  }

  /** An open door stops catching taps. */
  private doorHit(dv: DoorView, open: boolean) {
    dv.pivot.traverse((o) => {
      if (o.userData.doorPick) o.userData.pick = open ? null : o.userData.doorPick;
    });
  }

  setHeld(item: string | null) {
    this.held = item;
    this.refreshGhosts();
  }

  private mechDone(s: BoxState, mech: string): boolean {
    let any = false;
    for (const [l, m] of this.box.latchMech) {
      if (m !== mech) continue;
      any = true;
      if (!s.fired.includes(l)) return false;
    }
    return any;
  }

  private refreshGhosts() {
    const s = this.state;
    if (!s) return;
    const box = this.box;
    const heldKind = this.held ? box.kind(this.held) : null;
    for (const [sid, a] of this.anchors) {
      const mech = box.mechs.get(a.mech)!;
      const info = box.sockets.get(sid)!;
      let show: { kind: ItemKind; mat: THREE.Material } | null = null;
      const empty = !s.sockets[sid];
      const usable = box.reachable(s, mech.within) && !(mech.type === 'marble' && a.accepts === 'marble' && s.fired.includes(mech.id));
      if (empty && usable) {
        if (heldKind && box.fits(a.accepts, heldKind) && (!info.group || box.resolveSocket(s, info.group) === sid)) {
          const bad = mech.type === 'gears' && isGear(heldKind) && !!clashes(mech, gearNodes(mech, s, box.gearKindOf), sid, heldKind);
          show = { kind: heldKind, mat: bad ? ghostMats.bad : ghostMats.ready };
        } else if (a.accepts !== 'brick' && a.accepts !== 'gear' && !this.mechDone(s, mech.id)) {
          show = { kind: a.accepts as ItemKind, mat: ghostMats.idle };
        }
      }
      let g = this.ghosts.get(sid);
      if (!show) {
        if (g) g.visible = false;
        continue;
      }
      if (show.kind === 'trophy') continue;
      const geo = this.o.lib.geometry(PART_OF[show.kind]);
      if (!g) {
        g = new THREE.Mesh(geo, show.mat);
        g.renderOrder = 5;
        g.userData.pick = { kind: 'socket', id: a.pickId };
        a.parent.add(g);
        this.ghosts.set(sid, g);
      }
      g.geometry = geo;
      g.material = show.mat;
      a.pose(g, show.kind);
      g.visible = true;
    }
  }

  // ------------------------------------------------------------ picking

  pick(ndc: THREE.Vector2, camera: THREE.Camera): Picked | null {
    this.ray.setFromCamera(ndc, camera);
    const hits = this.ray.intersectObject(this.root, true);
    const cands: { p: Picked; d: number }[] = [];
    for (const h of hits) {
      if (!shown(h.object)) continue;
      if (h.object.userData.block) break;
      const p = pickOf(h.object);
      if (p) cands.push({ p, d: h.distance });
    }
    if (!cands.length) return null;
    const near = cands.filter((c) => c.d <= cands[0].d + 1.3);
    const s = this.state!;
    const heldKind = this.held ? this.box.kind(this.held) : null;
    const accepts = (p: Picked) => {
      if (!heldKind || p.kind !== 'socket') return false;
      const sid = this.box.resolveSocket(s, p.id);
      const info = sid ? this.box.sockets.get(sid) : null;
      return !!info && this.box.fits(info.accepts, heldKind);
    };
    const order: PickKind[] = heldKind ? ['pickup', 'mech', 'placed', 'door', 'socket'] : ['pickup', 'placed', 'mech', 'door', 'socket'];
    const fit = near.find((c) => accepts(c.p));
    if (fit) return fit.p;
    for (const k of order) {
      const c = near.find((x) => x.p.kind === k && (k !== 'pickup' || this.box.pickupReachable(s, x.p.id)));
      if (c) return c.p;
    }
    return near[0].p;
  }

  // ------------------------------------------------------------ where things are

  worldOf(p: Picked): THREE.Vector3 {
    const v = new THREE.Vector3();
    const s = this.state!;
    switch (p.kind) {
      case 'pickup': {
        const h = this.pickups.get(p.id);
        if (h) h.getWorldPosition(v);
        if (this.box.kind(p.id) === 'trophy') v.y += 1;
        return v;
      }
      case 'placed': {
        const m = this.placed.get(p.id);
        if (m) return m.getWorldPosition(v);
        return this.worldOf({ kind: 'socket', id: p.id });
      }
      case 'socket': {
        const sid = this.box.resolveSocket(s, p.id) ?? p.id;
        const a = this.anchors.get(sid) ?? [...this.anchors.values()].find((x) => x.pickId === p.id);
        if (!a) return v;
        const dummy = new THREE.Object3D();
        a.parent.add(dummy);
        a.pose(dummy, a.accepts === 'brick' ? 'b1x2' : a.accepts === 'gear' ? 'gM' : (a.accepts as ItemKind));
        dummy.getWorldPosition(v);
        dummy.removeFromParent();
        return v;
      }
      case 'mech':
        return this.mechs.get(p.id)?.usePoint() ?? v;
      case 'door': {
        const d = this.box.door(p.id);
        return this.faces[d.face].localToWorld(v.set(d.u, d.v, 0.4));
      }
    }
  }

  /** The face a pick target is on. */
  faceOf(p: Picked): FaceId {
    const box = this.box;
    switch (p.kind) {
      case 'pickup':
        return box.pickups.get(p.id)!.face;
      case 'door':
        return box.door(p.id).face;
      case 'mech':
        return box.mechs.get(p.id)!.face;
      case 'socket':
      case 'placed': {
        const sid = box.resolveSocket(this.state!, p.id) ?? p.id;
        const info = box.sockets.get(sid) ?? [...box.sockets.values()].find((x) => x.group === p.id);
        return box.mechs.get(info!.mech)!.face;
      }
    }
  }

  // ------------------------------------------------------------ animation

  glow(mat: THREE.MeshStandardMaterial, dur = 1.6) {
    this.glowing.set(mat, dur);
  }

  /** Light up a door's latches and the strings to the machines that hold them. */
  /** Light up the latches still holding a door, and the strings back to their machines. */
  showLocks(door: string, s: BoxState) {
    for (const lv of this.latchViews) {
      if (lv.door !== door || s.fired.includes(lv.id)) continue;
      const m = this.latchMats.get(lv);
      if (m) this.glow(m, 4);
      const sm = this.strings.get(lv.id + ':' + lv.door);
      if (sm) this.glow(sm, 4);
    }
  }

  update(dt: number) {
    this.time += dt;
    const k = 0.5 + 0.5 * Math.sin(this.time * 6);
    ghostMats.ready.opacity = 0.35 + 0.3 * k;
    for (const [m, t] of this.glowing) {
      const left = t - dt;
      const amt = Math.max(0, Math.min(1, left / 0.4)) * (0.55 + 0.45 * Math.sin(this.time * 12));
      m.emissive.copy(GLOW).multiplyScalar(amt);
      if (left <= 0) {
        m.emissive.setRGB(0, 0, 0);
        this.glowing.delete(m);
      } else this.glowing.set(m, left);
    }
    for (const mv of this.mechs.values()) mv.update(dt, this.time);
  }

  get animating() {
    return this.glowing.size > 0;
  }

  /** Animate one event. `s` is the state after the action. */
  async play(ev: Ev, s: BoxState) {
    const tw = this.o.tw;
    this.state = s;
    switch (ev.e) {
      case 'take': {
        const h = this.pickups.get(ev.id);
        if (!h) return;
        this.o.sfx('take');
        const p0 = h.position.clone();
        // Up out of its spot (parents are face-aligned: +z is out).
        const up = new THREE.Vector3(0, 0, 1);
        await tw.run(
          0.32,
          (k) => {
            h.position.copy(p0).addScaledVector(up, k * 1.8);
            h.scale.setScalar(1 - 0.75 * k);
          },
          ease.in,
        );
        h.visible = false;
        h.position.copy(p0);
        h.scale.setScalar(1);
        return;
      }
      case 'place': {
        const m = this.placeMesh(ev.socket, ev.item);
        const a = this.anchors.get(ev.socket)!;
        if (a.hit) a.hit.userData.pick = { kind: 'placed', id: ev.socket };
        this.refreshGhosts();
        const p1 = m.position.clone();
        this.mechs.get(a.mech)!.changed(s);
        const p2 = m.position.clone();
        void p1;
        this.o.sfx('place');
        await tw.run(
          0.22,
          (k) => {
            m.position.copy(p2).setZ(p2.z + (1 - k) * 1.3);
            m.scale.setScalar(0.7 + 0.3 * k);
          },
          ease.out,
        );
        m.position.copy(p2);
        m.scale.setScalar(1);
        return;
      }
      case 'remove': {
        const m = this.placed.get(ev.socket);
        const a = this.anchors.get(ev.socket)!;
        this.placed.delete(ev.socket);
        if (a.hit) a.hit.userData.pick = { kind: 'socket', id: a.pickId };
        this.o.sfx('remove');
        if (m) {
          const p0 = m.position.clone();
          m.userData.pick = null;
          await tw.run(
            0.22,
            (k) => {
              m.position.copy(p0).setZ(p0.z + k * 1.4);
              m.scale.setScalar(1 - 0.7 * k);
            },
            ease.in,
          );
          m.removeFromParent();
        }
        this.mechs.get(a.mech)!.changed(s);
        this.refreshGhosts();
        return;
      }
      case 'flip': {
        const info = this.box.sockets.get(ev.socket)!;
        await this.mechs.get(info.mech)!.play(ev, s);
        return;
      }
      case 'lever':
      case 'winch':
      case 'gears':
      case 'slider':
      case 'balance':
      case 'marble':
      case 'rod': {
        await this.mechs.get(ev.id)!.play(ev, s);
        this.refreshGhosts();
        return;
      }
      case 'latch': {
        const lvs = this.latchViews.filter((l) => l.id === ev.id);
        this.o.sfx('unlatch');
        for (const lv of lvs) {
          const sm = this.strings.get(lv.id + ':' + lv.door);
          if (sm) this.glow(sm, 0.8);
        }
        await tw.run(0.32, (k) => lvs.forEach((l) => l.lift(k)), ease.back);
        return;
      }
      case 'door': {
        const dv = this.doors.get(ev.id)!;
        const kind = dv.def.kind;
        this.o.sfx(kind === 'drawer' || kind === 'slide' ? 'drawer' : 'door');
        await tw.run(kind === 'drawer' ? 0.6 : 0.75, (k) => dv.pose(k), kind === 'drawer' || kind === 'slide' ? ease.out : ease.back);
        this.doorHit(dv, true);
        this.refreshGhosts();
        return;
      }
      case 'denied': {
        if (ev.why === 'locked') {
          const dv = this.doors.get(ev.target);
          if (!dv) return;
          this.o.sfx('locked');
          this.showLocks(ev.target, s);
          const lvs = dv.latches;
          await tw.run(
            0.45,
            (k) => {
              dv.rattle(k);
              const w = Math.sin(k * Math.PI * 6) * (1 - k) * 0.12;
              lvs.forEach((l) => l.lift(Math.abs(w)));
            },
            ease.linear,
          );
          dv.pose(0);
          lvs.forEach((l) => l.lift(0));
        } else if (ev.why === 'nofit' || ev.why === 'clash' || ev.why === 'full') {
          this.o.sfx('invalid');
          const sid = this.box.resolveSocket(s, ev.target) ?? ev.target;
          const g = this.ghosts.get(sid);
          if (g && g.visible) {
            const keep = g.material;
            g.material = ghostMats.bad;
            await tw.wait(0.35);
            g.material = keep;
          }
        } else this.o.sfx('invalid');
        return;
      }
      case 'complete':
        return;
    }
  }

  /** Mesh of a pickup still in the box (for the trophy reveal). */
  pickupMesh(id: string) {
    return this.pickups.get(id);
  }

  /** How squarely a face looks at the camera (1 = straight on). */
  facing(f: FaceId, camera: THREE.Camera): number {
    const n = FACE_BASIS[f].ez.clone().transformDirection(this.root.matrixWorld);
    const toCam = camera.position.clone().sub(this.root.getWorldPosition(new THREE.Vector3())).normalize();
    return n.dot(toCam);
  }

  doorOf(id: string): DoorDef {
    return this.box.door(id);
  }

  /** Small coloured dot for the hint hand to point at, by colour name. */
  static tint(name: string) {
    return color(name);
  }
}
