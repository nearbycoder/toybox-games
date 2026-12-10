import * as THREE from 'three';
import type { Assets } from './assets';
import type { World } from './world';
import { WATER_Y } from './world';
import { BOXES } from './town';
import { BUILDINGS, DISTRICTS, BOATS } from '../sim/content';
import type { BoatKind } from '../sim/content';
import { DOCK_PHASE, FEST_LIFE, CRATE_LIFE } from '../sim/economy';
import type { Sim } from '../sim/economy';
import { PLATE } from '../sim/pieces';

// Boats on their trips, helpers at work, townsfolk, gulls, the driftwood crate
// and the festival boat. Everything here only follows the sim; it never changes it.

const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
const tmp2 = new THREE.Vector3();

const HULL: Record<BoatKind, number> = { dinghy: 0xe8503c, trawler: 0x2f7fc1, barge: 0x3c8a4a, ferry: 0xf2f0ea };
const BOAT_SCALE = 1.35;
const IN_END = DOCK_PHASE - 0.07;
const OUT_START = DOCK_PHASE + 0.12;

interface BoatVis {
  kind: BoatKind;
  group: THREE.Group;
  cargo: THREE.Mesh;
  vph: number;
  inPath: THREE.CatmullRomCurve3;
  outPath: THREE.CatmullRomCurve3;
  berth: THREE.Vector3;
  heading: number;
  wakeT: number;
  hurryT: number;
}

interface Walker {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  to: THREE.Vector3;
  face: number;
  mode: 'idle' | 'walk' | 'fetch' | 'back' | 'hop';
  t: number;
  hop: number;
  carry: THREE.Mesh | null;
  spot: THREE.Vector3;
  speed: number;
  phase: number;
}

interface Gull {
  g: THREE.Group;
  wl: THREE.Object3D;
  wr: THREE.Object3D;
  r: number;
  h: number;
  w: number;
  a: number;
  ph: number;
}

/** Footprint occupancy, for keeping walkers out of buildings. */
const OCC = new Set<number>();
function occKey(x: number, z: number) {
  return (Math.floor(x) + 200) * 1000 + Math.floor(z) + 200;
}
BOXES.forEach(([x0, z0, x1, z1]) => {
  for (let x = Math.floor(x0); x < Math.ceil(x1); x++) for (let z = Math.floor(z0); z < Math.ceil(z1); z++) OCC.add(occKey(x, z));
});

export class Actors {
  readonly group = new THREE.Group();
  private boats: BoatVis[] = [];
  private helpers: Walker[] = [];
  private folk: Walker[] = [];
  private gulls: Gull[] = [];
  private boatGeo = new Map<BoatKind, { hull: THREE.BufferGeometry; cargo: THREE.BufferGeometry }>();
  private vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 });
  private helperGeo: THREE.BufferGeometry[] = [];
  private carryGeo: THREE.BufferGeometry;
  private crate: { g: THREE.Group; ring: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; t: number; out: number } | null = null;
  private fest: { g: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; t: number; out: number } | null = null;
  private wake: THREE.Points;
  private wakeP: { p: THREE.Vector3; t: number; s: number }[] = [];
  private wakeI = 0;
  private site = new THREE.Vector3();
  private siteB = -1;
  private rubble: THREE.Vector3 | null = null;
  private festGeo: THREE.BufferGeometry;
  private crateGeo: THREE.BufferGeometry;
  /** Is a world point comfortably inside the view (set by the game)? */
  onScreen: ((p: THREE.Vector3) => boolean) | null = null;
  /** Where helpers stand, around the active blueprint. */
  private spots: THREE.Vector3[] = [];

  constructor(private assets: Assets, private world: World, private rubbleSpot: (b: number) => THREE.Vector3 | null, wakeMat: THREE.ShaderMaterial) {
    for (const k of Object.keys(BOATS) as BoatKind[]) {
      this.boatGeo.set(k, {
        hull: this.assets.merged(k, { skip: ['cargo', 'cargo2'], colors: { hull: HULL[k] } }),
        cargo: this.assets.merged(k, { only: ['cargo', 'cargo2'] }),
      });
    }
    const shirts = [0xff8a1f, 0x2f7fc1, 0xe8503c, 0x3c9a4a, 0x8a5ad0, 0xffc21a, 0x19a7a0, 0xe86aa0];
    for (const c of shirts) this.helperGeo.push(this.assets.merged('helper', { colors: { torso: c } }));
    this.carryGeo = this.assets.merged('b2');
    this.festGeo = this.assets.merged('festival');
    this.crateGeo = this.assets.merged('crate');

    const N = 160;
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    wg.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(N), 1));
    wg.setAttribute('aAlpha', new THREE.BufferAttribute(new Float32Array(N), 1));
    this.wake = new THREE.Points(wg, wakeMat);
    this.wake.frustumCulled = false;
    this.group.add(this.wake);
    for (let i = 0; i < N; i++) this.wakeP.push({ p: new THREE.Vector3(), t: 9, s: 1 });

    // Gulls.
    const body = this.assets.merged('gull', { skip: ['wing_l', 'wing_r'] });
    const wing = (side: 'wing_l' | 'wing_r', hx: number) => this.assets.merged('gull', { only: [side] }).translate(-hx, -0.1, 0);
    const wl = wing('wing_l', 0.15), wr = wing('wing_r', -0.15);
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(body, this.vc));
      const pl = new THREE.Object3D(), pr = new THREE.Object3D();
      pl.position.set(0.15, 0.1, 0);
      pr.position.set(-0.15, 0.1, 0);
      pl.add(new THREE.Mesh(wl, this.vc));
      pr.add(new THREE.Mesh(wr, this.vc));
      g.add(pl, pr);
      g.scale.setScalar(1.2);
      g.visible = false;
      this.group.add(g);
      this.gulls.push({ g, wl: pl, wr: pr, r: 12 + Math.random() * 14, h: 9 + Math.random() * 6, w: (0.25 + Math.random() * 0.2) * (Math.random() < 0.5 ? -1 : 1), a: Math.random() * 6.28, ph: Math.random() * 6 });
    }
  }

  // ---------- boats ----------

  private boatPaths(i: number, kind: BoatKind, b: number) {
    const B = BUILDINGS[Math.min(b, BUILDINGS.length - 1)];
    const D = DISTRICTS.find((d) => d.id === B.district)!;
    const [bx, bz, hd] = D.berths[i % D.berths.length];
    const bow = new THREE.Vector3(-Math.sin(hd), 0, -Math.cos(hd));
    const side = new THREE.Vector3(bow.z, 0, -bow.x);
    const slot = [0, 1, -1][Math.floor(i / D.berths.length) % 3] * (2.4 + BOATS[kind].cap * 0.12) * 2;
    const berth = new THREE.Vector3(bx, WATER_Y, bz).addScaledVector(side, slot);
    const lane = ((i * 37) % 11) - 5;
    const S = new THREE.Vector3(6 + lane * 4, WATER_Y, 150);
    const M = new THREE.Vector3(4 + lane * 1.5, WATER_Y, 34);
    const A = berth.clone().addScaledVector(bow, -9);
    const inPath = new THREE.CatmullRomCurve3([S, M, A.clone().addScaledVector(side, 2), berth.clone().addScaledVector(bow, -2.5), berth]);
    const O1 = berth.clone().addScaledVector(bow, -4).addScaledVector(side, -5);
    const O2 = new THREE.Vector3(10 + lane * 1.5, WATER_Y, 30);
    const S2 = new THREE.Vector3(22 + lane * 4, WATER_Y, 150);
    const outPath = new THREE.CatmullRomCurve3([berth, berth.clone().addScaledVector(bow, 1.5).addScaledVector(side, -2.5), O1, O2, S2]);
    return { inPath, outPath, berth, heading: hd };
  }

  private syncBoats(s: Sim) {
    while (this.boats.length < s.boats.length) {
      const i = this.boats.length;
      const kind = s.boats[i].kind;
      const geo = this.boatGeo.get(kind)!;
      const group = new THREE.Group();
      const hull = new THREE.Mesh(geo.hull, this.vc);
      const cargo = new THREE.Mesh(geo.cargo, this.vc);
      hull.castShadow = cargo.castShadow = true;
      group.add(hull, cargo);
      group.scale.setScalar(BOAT_SCALE);
      this.group.add(group);
      const p = this.boatPaths(i, kind, s.b);
      this.boats.push({ kind, group, cargo, vph: s.boats[i].ph, ...p, wakeT: 0, hurryT: 0 });
    }
  }

  /** Where boat i is, and its heading, at trip phase ph. */
  private boatAt(v: BoatVis, ph: number, out: THREE.Vector3): number {
    if (ph < IN_END) {
      const x = ph / IN_END;
      const u = 1 - (1 - x) * (1 - x);
      v.inPath.getPointAt(u, out);
      const t = v.inPath.getTangentAt(Math.min(0.999, u), tmp2);
      return Math.atan2(-t.x, -t.z);
    }
    if (ph < OUT_START) {
      out.copy(v.berth);
      return v.heading;
    }
    const x = (ph - OUT_START) / (1 - OUT_START);
    const u = x * x;
    v.outPath.getPointAt(u, out);
    const t = v.outPath.getTangentAt(Math.max(0.001, u), tmp2);
    return Math.atan2(-t.x, -t.z);
  }

  boatScreen(i: number): THREE.Vector3 | null {
    const v = this.boats[i];
    if (!v || !v.group.visible) return null;
    return v.group.position.clone().setY(WATER_Y + 1.2);
  }

  /** A little speed-up splash when the player taps a boat. */
  hurried(i: number) {
    const v = this.boats[i];
    if (v) v.hurryT = 0.8;
  }

  private updateBoats(dt: number, time: number, s: Sim) {
    this.syncBoats(s);
    this.boats.forEach((v, i) => {
      const ph = s.boats[i]?.ph ?? 0;
      let diff = ph - v.vph;
      if (diff < -0.5) diff += 1;
      if (diff > 0.5) diff -= 1;
      // Chase the sim's phase (hurries catch up quickly, but smoothly).
      const step = diff > 0.02 ? diff * Math.min(1, dt * 3.5) : diff;
      v.vph += step;
      if (v.vph >= 1) {
        v.vph -= 1;
        Object.assign(v, this.boatPaths(i, v.kind, s.b));
      }
      if (v.vph < 0) v.vph += 1;
      const hd = this.boatAt(v, v.vph, v.group.position);
      // Turn smoothly.
      let dh = hd - v.group.rotation.y;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      v.group.rotation.y += dh * Math.min(1, dt * 6);
      const bob = Math.sin(time * 1.9 + i * 1.3) * 0.09;
      v.group.position.y = WATER_Y - 0.28 + bob;
      v.group.rotation.z = Math.sin(time * 1.4 + i) * 0.04;
      v.group.rotation.x = Math.sin(time * 1.1 + i * 2) * 0.03;
      v.cargo.visible = v.vph < DOCK_PHASE;
      // Hidden far out at sea.
      v.group.visible = v.group.position.z < 135;
      const moving = v.vph < IN_END - 0.01 || v.vph > OUT_START + 0.01;
      v.hurryT = Math.max(0, v.hurryT - dt);
      if (moving && v.group.visible) {
        v.wakeT -= dt;
        if (v.wakeT <= 0) {
          v.wakeT = v.hurryT > 0 ? 0.03 : 0.12;
          const back = tmp.set(0, 0, 1).applyAxisAngle(UP, v.group.rotation.y).multiplyScalar(2.2 * BOAT_SCALE);
          this.puff(v.group.position.clone().add(back).setY(WATER_Y + 0.05), v.hurryT > 0 ? 1.6 : 1);
        }
      }
    });
  }

  private puff(p: THREE.Vector3, s: number) {
    const w = this.wakeP[this.wakeI++ % this.wakeP.length];
    w.p.copy(p);
    w.p.x += (Math.random() - 0.5) * 0.6;
    w.p.z += (Math.random() - 0.5) * 0.6;
    w.t = 0;
    w.s = s;
  }

  private updateWake(dt: number) {
    const P = this.wake.geometry.attributes.position as THREE.BufferAttribute;
    const S = this.wake.geometry.attributes.aSize as THREE.BufferAttribute;
    const A = this.wake.geometry.attributes.aAlpha as THREE.BufferAttribute;
    this.wakeP.forEach((w, i) => {
      w.t += dt;
      const f = w.t / 1.8;
      P.setXYZ(i, w.p.x, w.p.y, w.p.z);
      S.setX(i, f < 1 ? (0.7 + f * 2.2) * w.s : 0);
      A.setX(i, f < 1 ? (1 - f) * 0.7 : 0);
    });
    P.needsUpdate = S.needsUpdate = A.needsUpdate = true;
  }

  // ---------- helpers ----------

  /** Ground spots around building b where helpers can stand. */
  private findSpots(b: number) {
    const B = BUILDINGS[b];
    const [x0, z0, x1, z1] = BOXES[b];
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const want = B.base * PLATE;
    const out: THREE.Vector3[] = [];
    for (let ring = 2; ring < 14 && out.length < 14; ring += 1.4) {
      const rx = (x1 - x0) / 2 + ring, rz = (z1 - z0) / 2 + ring;
      const n = Math.round((rx + rz) * 1.4);
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + ring;
        const x = cx + Math.cos(a) * rx, z = cz + Math.sin(a) * rz;
        const h = this.world.groundAt(x, z);
        if (h == null || Math.abs(h - want) > 0.6 || OCC.has(occKey(x, z))) continue;
        if (out.some((o) => o.distanceTo(tmp.set(x, h, z)) < 2.2)) continue;
        out.push(new THREE.Vector3(x, h, z));
      }
    }
    // Helpers stand on the side the camera looks from, so they're seen working.
    const yaw = DISTRICTS.find((d) => d.id === B.district)!.yaw;
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    const face = (v: THREE.Vector3) => ((v.x - cx) * fx + (v.z - cz) * fz) / (Math.hypot(v.x - cx, v.z - cz) || 1);
    const front = out.filter((v) => face(v) > 0.15).sort((a, c) => Math.atan2(a.z - cz, a.x - cx) - Math.atan2(c.z - cz, c.x - cx));
    const back = out.filter((v) => face(v) <= 0.15);
    // Spread the order so the first few helpers stand apart.
    const spread: THREE.Vector3[] = [];
    const step = Math.max(1, Math.floor(front.length / 3));
    for (let o = 0; o < step; o++) for (let k = o; k < front.length; k += step) spread.push(front[k]);
    spread.push(...back);
    return spread.length ? spread : [new THREE.Vector3(cx, want, cz + (z1 - z0) / 2 + 2)];
  }

  private makeWalker(i: number, at: THREE.Vector3, folk: boolean): Walker {
    const g = new THREE.Group();
    const geo = folk ? this.assets.merged('helper', { skip: ['hat'], colors: { torso: [0xf4a6b8, 0x7fb8e6, 0xb5d86a, 0xffd36a, 0xc9a4e8, 0xf2f0ea][i % 6], legs: [0x3a4a6a, 0x6a4a3a, 0x2a2a35][i % 3] } }) : this.helperGeo[i % this.helperGeo.length];
    const m = new THREE.Mesh(geo, this.vc);
    m.castShadow = true;
    g.add(m);
    g.scale.setScalar(folk ? 0.7 : 0.78);
    g.position.copy(at);
    this.group.add(g);
    return { mesh: g, pos: at.clone(), to: at.clone(), face: 0, mode: 'idle', t: Math.random() * 2, hop: 0, carry: null, spot: at.clone(), speed: folk ? 1.6 : 3.4, phase: Math.random() * 6 };
  }

  /** Where a helper's tossed brick starts. */
  hands(by: number): THREE.Vector3 | null {
    const w = this.helpers[by % Math.max(1, this.helpers.length)];
    if (!w) return null;
    w.hop = 0.35;
    if (w.carry) w.carry.visible = false;
    return w.mesh.position.clone().setY(w.mesh.position.y + 1.9);
  }

  private setSite(b: number) {
    if (b === this.siteB) return;
    this.siteB = b;
    if (b >= BUILDINGS.length) b = BUILDINGS.length - 1;
    this.spots = this.findSpots(b);
    this.rubble = this.rubbleSpot(b);
    const [x0, z0, x1, z1] = BOXES[b];
    this.site.set((x0 + x1) / 2, BUILDINGS[b].base * PLATE, (z0 + z1) / 2);
    this.helpers.forEach((w, i) => {
      w.spot = this.spots[i % this.spots.length];
      w.to.copy(w.spot);
      w.mode = w.pos.distanceTo(w.spot) > 18 || this.blocked(w.pos, w.spot) ? 'hop' : 'walk';
    });
  }

  /** Would a straight walk from a to b cross a building or the sea? */
  private blocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    for (let f = 0.05; f < 0.96; f += 0.05) {
      const x = a.x + (b.x - a.x) * f, z = a.z + (b.z - a.z) * f;
      if (OCC.has(occKey(x, z)) || this.world.groundAt(x, z) == null) return true;
    }
    return false;
  }

  private updateWalker(w: Walker, dt: number, time: number) {
    const d = tmp.copy(w.to).sub(w.pos);
    d.y = 0;
    const dist = d.length();
    const moving = dist > 0.08;
    let y = 0;
    if (moving) {
      const sp = w.mode === 'hop' ? 11 : w.speed;
      d.normalize();
      w.pos.addScaledVector(d, Math.min(dist, sp * dt));
      w.face = Math.atan2(d.x, d.z);
      w.phase += dt * (w.mode === 'hop' ? 6 : 11);
      const gy = this.world.groundAt(w.pos.x, w.pos.z);
      if (w.mode === 'hop') {
        // Big bouncy hops when crossing to a far site.
        y = Math.abs(Math.sin(w.phase * 0.5)) * 3.2;
        w.pos.y += ((gy ?? w.to.y) - w.pos.y) * Math.min(1, dt * 4);
      } else {
        y = Math.abs(Math.sin(w.phase)) * 0.18;
        if (gy != null) w.pos.y += (gy - w.pos.y) * Math.min(1, dt * 10);
      }
    }
    if (w.hop > 0) {
      w.hop = Math.max(0, w.hop - dt);
      y += Math.sin((w.hop / 0.35) * Math.PI) * 0.6;
    }
    w.mesh.position.set(w.pos.x, w.pos.y + y, w.pos.z);
    let df = w.face - w.mesh.rotation.y;
    df = Math.atan2(Math.sin(df), Math.cos(df));
    w.mesh.rotation.y += df * Math.min(1, dt * 10);
    w.mesh.rotation.z = moving ? Math.sin(w.phase) * 0.06 : 0;
    return moving;
  }

  private updateHelpers(dt: number, time: number, s: Sim) {
    this.setSite(s.b);
    const want = Math.min(10, s.helpers);
    while (this.helpers.length < want) {
      const i = this.helpers.length;
      const spot = this.spots[i % this.spots.length];
      // New helpers arrive from the rubble pile.
      const from = (this.rubble ?? spot).clone();
      const w = this.makeWalker(i, from, false);
      w.spot = spot;
      w.to.copy(spot);
      w.mode = 'walk';
      w.mesh.scale.setScalar(0.01);
      this.helpers.push(w);
    }
    const busy = s.pause <= 0 && s.b < BUILDINGS.length;
    this.helpers.forEach((w, i) => {
      const sc = w.mesh.scale.x;
      if (sc < 0.78) w.mesh.scale.setScalar(Math.min(0.78, sc + dt * 1.5));
      const moving = this.updateWalker(w, dt, time);
      w.t -= dt;
      if (!moving) {
        if (w.mode === 'fetch' && w.pos.distanceTo(w.spot) > 0.5) {
          // Picked up a brick at the rubble pile: carry it back.
          w.mode = 'back';
          w.to.copy(w.spot);
          if (!w.carry) {
            w.carry = new THREE.Mesh(this.carryGeo, this.vc);
            w.carry.position.set(0, 2.75, 0);
            w.carry.scale.setScalar(0.9);
            w.mesh.add(w.carry);
          }
          w.carry.visible = true;
        } else if (w.mode !== 'idle') {
          w.mode = 'idle';
          w.t = 1 + Math.random() * 3;
        } else {
          // Face the building and wait for the next brick.
          w.face = Math.atan2(this.site.x - w.pos.x, this.site.z - w.pos.z);
          if (w.t <= 0 && busy && this.rubble && Math.random() < 0.5) {
            w.to.copy(this.rubble).add(tmp.set((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2));
            w.mode = this.blocked(w.pos, w.to) ? 'idle' : 'fetch';
            if (w.mode === 'idle') {
              w.to.copy(w.pos);
              w.t = 2;
            }
          } else if (w.t <= 0) w.t = 1 + Math.random() * 3;
        }
      }
      if (!busy && w.carry) w.carry.visible = false;
      // A cheer while the building is finished.
      if (s.pause > 0 && !moving && w.hop <= 0 && Math.random() < dt * 0.9) w.hop = 0.35;
    });
  }

  // ---------- townsfolk ----------

  private updateFolk(dt: number, time: number, done: number, life: number[]) {
    const want = Math.min(14, Math.floor(done * 0.75));
    const cells = this.world.cells;
    while (this.folk.length < want) {
      const live = cells.filter((c) => c.kind !== 0 && life[c.d] >= 0.5 && !OCC.has(occKey(c.x + 0.5, c.z + 0.5)));
      if (!live.length) break;
      const c = live[Math.floor(Math.random() * live.length)];
      this.folk.push(this.makeWalker(this.folk.length, new THREE.Vector3(c.x + 0.5, c.h, c.z + 0.5), true));
    }
    for (const w of this.folk) {
      const moving = this.updateWalker(w, dt, time);
      w.t -= dt;
      if (!moving && w.t <= 0) {
        // Stroll somewhere nearby without walking through a building.
        for (let k = 0; k < 8; k++) {
          const a = Math.random() * 6.28, r = 3 + Math.random() * 7;
          const x = w.pos.x + Math.cos(a) * r, z = w.pos.z + Math.sin(a) * r;
          const h = this.world.groundAt(x, z);
          if (h == null || Math.abs(h - w.pos.y) > 0.3) continue;
          let ok = true;
          for (let f = 0.1; f <= 1; f += 0.1) {
            const px = w.pos.x + (x - w.pos.x) * f, pz = w.pos.z + (z - w.pos.z) * f;
            if (OCC.has(occKey(px, pz)) || this.world.groundAt(px, pz) == null) ok = false;
          }
          if (ok) {
            w.to.set(x, h, z);
            break;
          }
        }
        w.t = 2 + Math.random() * 5;
      }
    }
  }

  // ---------- gulls ----------

  private updateGulls(dt: number, time: number, n: number, focus: THREE.Vector3, cam: THREE.Vector3) {
    this.gulls.forEach((g, i) => {
      g.g.visible = i < n;
      if (!g.g.visible) return;
      g.a += g.w * dt;
      const cx = focus.x + Math.sin(i * 2.1) * 6, cz = focus.z + Math.cos(i * 1.7) * 6;
      const x = cx + Math.cos(g.a) * g.r, z = cz + Math.sin(g.a) * g.r;
      const y = focus.y + g.h + Math.sin(time * 0.7 + i) * 1.2;
      tmp.set(x, y, z);
      // Never right in front of the lens.
      const away = tmp2.subVectors(tmp, cam);
      const d = away.length();
      if (d < 16) tmp.addScaledVector(away.normalize(), 16 - d);
      g.g.position.lerp(tmp, Math.min(1, dt * 1.5));
      // Fly along the circle (the model faces -z).
      const tx = -Math.sin(g.a) * Math.sign(g.w), tz = Math.cos(g.a) * Math.sign(g.w);
      g.g.rotation.y = Math.atan2(-tx, -tz);
      g.g.rotation.z = -Math.sign(g.w) * 0.25;
      const glide = Math.sin(time * 0.5 + g.ph) > 0.3;
      const f = glide ? 0.15 : Math.sin(time * 9 + g.ph) * 0.7;
      g.wl.rotation.z = f;
      g.wr.rotation.z = -f;
    });
  }

  // ---------- crate and festival boat ----------

  /** A stretch of open water near the focus that the camera can see. */
  private waterNear(focus: THREE.Vector3, camYaw: number, len: number): { a: THREE.Vector3; b: THREE.Vector3 } {
    const near = this.waterPath(focus, camYaw, len, true) ?? this.waterPath(focus, camYaw, len, false);
    if (near) return near;
    // Open water in the middle of the harbor is always clear.
    return { a: new THREE.Vector3(-8, WATER_Y, 13), b: new THREE.Vector3(-8 + len, WATER_Y, 13) };
  }

  private waterPath(focus: THREE.Vector3, camYaw: number, len: number, seen: boolean): { a: THREE.Vector3; b: THREE.Vector3 } | null {
    for (let tries = 0; tries < 80; tries++) {
      const ang = camYaw + (Math.random() - 0.5) * 2.4;
      const r = 6 + Math.random() * 16;
      const mid = new THREE.Vector3(focus.x + Math.sin(ang) * r, WATER_Y, focus.z + Math.cos(ang) * r);
      const dir = new THREE.Vector3(Math.cos(camYaw), 0, -Math.sin(camYaw)).applyAxisAngle(UP, (Math.random() - 0.5) * 0.6);
      const a = mid.clone().addScaledVector(dir, -len / 2), b = mid.clone().addScaledVector(dir, len / 2);
      let ok = true;
      for (let f = 0; f <= 1.0001; f += 0.1) {
        tmp.lerpVectors(a, b, f);
        if (this.world.groundAt(tmp.x, tmp.z) != null) ok = false;
        for (const [dx, dz] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (this.world.groundAt(tmp.x + dx, tmp.z + dz) != null) ok = false;
        if (OCC.has(occKey(tmp.x, tmp.z))) ok = false;
      }
      // It has to cross the screen where the player can tap it.
      const fs = len < 12 ? [0, 0.25, 0.5, 0.75, 1] : [0.3, 0.5, 0.7];
      if (ok && seen && this.onScreen) for (const f of fs) if (!this.onScreen(tmp.lerpVectors(a, b, f).setY(WATER_Y + 0.5))) ok = false;
      if (ok) return { a, b };
    }
    return null;
  }

  crateScreen(): THREE.Vector3 | null {
    return this.crate && this.crate.out === 0 ? this.crate.g.position.clone().setY(WATER_Y + 0.8) : null;
  }
  festScreen(): THREE.Vector3 | null {
    return this.fest && this.fest.out === 0 ? this.fest.g.position.clone().setY(WATER_Y + 2) : null;
  }

  private updateExtras(dt: number, time: number, s: Sim, focus: THREE.Vector3, camYaw: number) {
    // Crate.
    if (s.crate && !this.crate) {
      const path = this.waterNear(focus, camYaw, 8);
      const g = new THREE.Group();
      const m = new THREE.Mesh(this.crateGeo, this.vc);
      m.castShadow = true;
      g.add(m);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.9, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff2a0, transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.y = 0.32;
      g.add(ring);
      g.scale.setScalar(1.25);
      this.group.add(g);
      const { a, b } = path;
      this.crate = { g, ring, from: a, to: b, t: CRATE_LIFE - s.crate.left, out: 0 };
    }
    if (this.crate) {
      const c = this.crate;
      if (!s.crate && c.out === 0) c.out = 0.001;
      c.t += dt;
      const f = Math.min(1, c.t / CRATE_LIFE);
      tmp.lerpVectors(c.from, c.to, f);
      c.g.position.set(tmp.x, WATER_Y - 0.35 + Math.sin(time * 2.2) * 0.12, tmp.z);
      c.g.rotation.y = time * 0.3;
      c.g.rotation.z = Math.sin(time * 1.7) * 0.08;
      const pulse = 1 + Math.sin(time * 5) * 0.12;
      c.ring.scale.set(pulse, 1, pulse);
      (c.ring.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(time * 5) * 0.3;
      // Sinks (missed) or pops away (collected).
      if (c.out > 0) {
        c.out += dt;
        c.g.scale.setScalar(Math.max(0.001, 1.25 * (1 - c.out * 3)));
        if (c.out > 0.34) {
          this.group.remove(c.g);
          this.crate = null;
        }
      } else if (f > 0.85) c.g.scale.setScalar(1.25 * Math.max(0.05, (1 - f) / 0.15));
    }
    // Festival boat.
    if (s.fest && !this.fest) {
      const path = this.waterNear(focus, camYaw, 30);
      const g = new THREE.Group();
      const m = new THREE.Mesh(this.festGeo, this.vc);
      m.castShadow = true;
      g.add(m);
      g.scale.setScalar(1.6);
      this.group.add(g);
      const { a, b } = path;
      this.fest = { g, from: a, to: b, t: FEST_LIFE - s.fest.left, out: 0 };
    }
    if (this.fest) {
      const c = this.fest;
      if (!s.fest && c.out === 0) c.out = 0.001;
      c.t += dt;
      const f = Math.min(1, c.t / FEST_LIFE);
      tmp.lerpVectors(c.from, c.to, f);
      c.g.position.set(tmp.x, WATER_Y - 0.3 + Math.sin(time * 1.8) * 0.1, tmp.z);
      tmp2.subVectors(c.to, c.from);
      c.g.rotation.y = Math.atan2(-tmp2.x, -tmp2.z);
      c.g.rotation.z = Math.sin(time * 1.3) * 0.06;
      if (c.out > 0) {
        c.out += dt;
        c.g.position.y += c.out * 2;
        c.g.scale.setScalar(Math.max(0.001, 1.6 * (1 - c.out * 1.5)));
        if (c.out > 0.66) {
          this.group.remove(c.g);
          this.fest = null;
        }
      }
    }
  }

  /** Boat positions for the brick fly-ups when they unload. */
  boatPos(i: number): THREE.Vector3 | null {
    const v = this.boats[i];
    return v ? v.group.position.clone().setY(WATER_Y + 1.5) : null;
  }

  siteCenter(): THREE.Vector3 {
    return this.site.clone();
  }

  update(dt: number, time: number, s: Sim, info: { done: number; life: number[]; gulls: number; focus: THREE.Vector3; yaw: number; cam: THREE.Vector3 }) {
    this.updateBoats(dt, time, s);
    this.updateWake(dt);
    this.updateHelpers(dt, time, s);
    this.updateFolk(dt, time, info.done, info.life);
    this.updateGulls(dt, time, info.gulls, info.focus, info.cam);
    this.updateExtras(dt, time, s, info.focus, info.yaw);
  }

  /** Forget everything (new game). */
  reset() {
    for (const v of this.boats) this.group.remove(v.group);
    for (const w of [...this.helpers, ...this.folk]) this.group.remove(w.mesh);
    if (this.crate) this.group.remove(this.crate.g);
    if (this.fest) this.group.remove(this.fest.g);
    this.boats = [];
    this.helpers = [];
    this.folk = [];
    this.crate = null;
    this.fest = null;
    this.siteB = -1;
  }
}
