import * as THREE from 'three';
import { BRICK, CORE } from '../sim/grid.ts';
import type { SculptureView } from './sculptureView.ts';
import type { PopSource } from '../sim/game.ts';
import { brickGeometry } from './sculptureView.ts';

/**
 * Popped bricks in flight. A fixed pool drawn as one instanced mesh, living in
 * the sculpture's model space. Each brick tumbles (bouncing off the bricks
 * still standing and the turntable), then arcs into its bin, landing exactly
 * when the game counts it. When the pool is full the oldest brick is
 * recycled, so the cost stays capped however big the pop.
 */
interface Flyer {
  on: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  age: number;
  tumble: number;
  arrive: number;
  bin: number;
  golden: boolean;
  colour: THREE.Color;
  mode: 0 | 1 | 2; // 0 tumble, 1 home, 2 rise to magnet
  from: THREE.Vector3;
  fromVel: THREE.Vector3;
  t0: number;
  magnet: THREE.Vector3 | null;
  bounced: number;
  serial: number;
}

const GOLD = new THREE.Color('#ffb400');
const G = 46;

export interface FlyerHost {
  view: SculptureView;
  /** Where bin `i` takes bricks, in world space. */
  binMouth(i: number, out: THREE.Vector3): THREE.Vector3;
  /** World size of a brick sitting in a bin. */
  binBrickScale(): number;
  /** A brick bounced (for a soft clack). */
  onBounce?(speed: number): void;
}

export class Flyers {
  readonly mesh: THREE.InstancedMesh;
  private pool: Flyer[] = [];
  private cap: number;
  private serial = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private s = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private tmp2 = new THREE.Vector3();
  private inv = new THREE.Matrix4();
  private c = new THREE.Color();
  active = 0;

  constructor(cap: number) {
    this.cap = cap;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0 });
    this.mesh = new THREE.InstancedMesh(brickGeometry(true), mat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.count = 0;
    for (let i = 0; i < cap; i++)
      this.pool.push({
        on: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        spin: new THREE.Vector3(),
        age: 0,
        tumble: 0,
        arrive: 0,
        bin: 0,
        golden: false,
        colour: new THREE.Color(),
        mode: 0,
        from: new THREE.Vector3(),
        fromVel: new THREE.Vector3(),
        t0: 0,
        magnet: null,
        bounced: 0,
        serial: 0,
      });
  }

  /** Launch a popped brick from `pos` (model space). `now` is game time; it lands at now + flight. */
  spawn(o: {
    pos: THREE.Vector3;
    colour: THREE.Color;
    bin: number;
    now: number;
    flight: number;
    src: PopSource;
    golden: boolean;
    away: THREE.Vector3;
    magnet?: THREE.Vector3 | null;
  }) {
    let f = this.pool.find((p) => !p.on);
    if (!f) {
      // Recycle the oldest one; its brick still counts in the game.
      f = this.pool.reduce((a, b) => (a.serial < b.serial ? a : b));
    } else this.active++;
    f.on = true;
    f.serial = ++this.serial;
    f.pos.copy(o.pos);
    f.age = 0;
    f.arrive = o.now + o.flight;
    f.bin = o.bin;
    f.golden = o.golden;
    f.colour.copy(o.colour);
    f.bounced = 0;
    f.magnet = o.magnet ?? null;
    const r = () => Math.random() * 2 - 1;
    f.rot.set(0, 0, 0);
    f.spin.set(r() * 9, r() * 9, r() * 9);
    const away = this.tmp.copy(o.away);
    switch (o.src) {
      case 'burst':
        f.vel.copy(away).multiplyScalar(11 + Math.random() * 7).add(this.tmp2.set(r() * 3, 9 + Math.random() * 7, r() * 3));
        f.tumble = Math.min(o.flight - 0.55, 1.05);
        break;
      case 'fall':
        f.vel.copy(away).multiplyScalar(1.5).add(this.tmp2.set(r() * 1.2, -1 - Math.random() * 2, r() * 1.2));
        f.spin.multiplyScalar(0.5);
        f.tumble = Math.min(o.flight - 0.5, 0.9);
        break;
      case 'magnet':
        f.vel.set(0, 0, 0);
        f.tumble = o.flight * 0.5;
        break;
      case 'helper':
        f.vel.copy(away).multiplyScalar(3 + Math.random() * 2).add(this.tmp2.set(r(), 5 + Math.random() * 3, r()));
        f.tumble = Math.min(o.flight - 0.5, 0.65);
        break;
      case 'chain':
        f.vel.copy(away).multiplyScalar(2.5).add(this.tmp2.set(r() * 1.5, 7 + Math.random() * 3, r() * 1.5));
        f.tumble = Math.min(o.flight - 0.5, 0.6);
        break;
      default:
        f.vel.copy(away).multiplyScalar(4.5 + Math.random() * 2.5).add(this.tmp2.set(r() * 1.8, 7 + Math.random() * 4, r() * 1.8));
        f.tumble = Math.min(o.flight - 0.5, 0.62);
    }
    f.tumble = Math.max(0.2, f.tumble);
    f.mode = o.src === 'magnet' && f.magnet ? 2 : 0;
    f.from.copy(f.pos);
    f.t0 = o.now;
  }

  /** Drop everything in flight (sculpture change). */
  clear() {
    for (const f of this.pool) f.on = false;
    this.active = 0;
    this.mesh.count = 0;
  }

  update(dt: number, now: number, host: FlyerHost) {
    const view = host.view;
    const grid = view.grid;
    const [ox, oy, oz] = view.data.origin;
    this.inv.copy(view.group.matrixWorld).invert();
    const binScale = host.binBrickScale();
    let n = 0;
    const tableR = view.radius;
    for (const f of this.pool) {
      if (!f.on) continue;
      f.age += dt;
      if (now >= f.arrive) {
        f.on = false;
        this.active--;
        continue;
      }
      let scale = 1;
      if (f.mode === 2 && f.magnet) {
        // Rise to the magnet, bunching up under it.
        const k = Math.min(1, f.age / f.tumble);
        const e = k * k * (3 - 2 * k);
        f.pos.lerpVectors(f.from, this.tmp.copy(f.magnet).add(this.tmp2.set(Math.sin(f.serial) * 0.9, -0.6 - (f.serial % 3) * 0.35, Math.cos(f.serial) * 0.9)), e);
        f.rot.x += f.spin.x * dt * 0.4;
        f.rot.y += f.spin.y * dt * 0.4;
        if (f.age >= f.tumble) {
          f.mode = 1;
          f.from.copy(f.pos);
          f.fromVel.set(0, 4, 0);
          f.t0 = now;
        }
      } else if (f.mode === 0) {
        f.vel.y -= G * dt;
        // Axis by axis so a brick slides off the bricks it lands on.
        for (let a = 0; a < 3; a++) {
          const d = a === 0 ? f.vel.x * dt : a === 1 ? f.vel.y * dt : f.vel.z * dt;
          if (a === 0) f.pos.x += d;
          else if (a === 1) f.pos.y += d;
          else f.pos.z += d;
          const gi = Math.floor(f.pos.x - ox);
          const gj = Math.floor(f.pos.y - oy);
          const gk = Math.floor(f.pos.z - oz);
          const cell = grid.id(gi, gj, gk);
          const solid = cell >= 0 && (grid.kind[cell] === BRICK || grid.kind[cell] === CORE);
          const r2 = f.pos.x * f.pos.x + f.pos.z * f.pos.z;
          const floor = r2 < tableR * tableR ? 0.45 : -1.3 + 0.45;
          if (solid || (a === 1 && f.pos.y < floor)) {
            if (a === 0) {
              f.pos.x -= d;
              f.vel.x *= -0.35;
            } else if (a === 1) {
              f.pos.y -= d;
              if (f.pos.y < floor) f.pos.y = floor;
              const sp = Math.abs(f.vel.y);
              f.vel.y *= -0.38;
              f.vel.x *= 0.7;
              f.vel.z *= 0.7;
              f.spin.multiplyScalar(0.7);
              if (sp > 6 && f.bounced < 2) host.onBounce?.(sp);
              f.bounced++;
            } else {
              f.pos.z -= d;
              f.vel.z *= -0.35;
            }
          }
        }
        f.rot.x += f.spin.x * dt;
        f.rot.y += f.spin.y * dt;
        f.rot.z += f.spin.z * dt;
        if (f.age < 0.1) scale = 1 + Math.sin((f.age / 0.1) * Math.PI) * 0.3;
        if (f.age >= f.tumble) {
          f.mode = 1;
          f.from.copy(f.pos);
          f.fromVel.copy(f.vel);
          f.t0 = now;
        }
      }
      if (f.mode === 1) {
        // Arc into the bin, arriving on the game's clock.
        const T = Math.max(0.05, f.arrive - f.t0);
        const s = Math.min(1, (now - f.t0) / T);
        const target = host.binMouth(f.bin, this.tmp).applyMatrix4(this.inv);
        const endVel = this.tmp2.set(0, -10, 0);
        const s2 = s * s;
        const s3 = s2 * s;
        const h00 = 2 * s3 - 3 * s2 + 1;
        const h10 = s3 - 2 * s2 + s;
        const h01 = -2 * s3 + 3 * s2;
        const h11 = s3 - s2;
        f.pos.set(
          h00 * f.from.x + h10 * T * f.fromVel.x * 0.5 + h01 * target.x + h11 * T * endVel.x,
          h00 * f.from.y + h10 * T * (f.fromVel.y * 0.5 + 12) + h01 * target.y + h11 * T * endVel.y,
          h00 * f.from.z + h10 * T * f.fromVel.z * 0.5 + h01 * target.z + h11 * T * endVel.z,
        );
        f.rot.x += f.spin.x * dt * (1 - s);
        f.rot.y += f.spin.y * dt * (1 - s);
        f.rot.z += f.spin.z * dt * (1 - s);
        scale = 1 + (binScale - 1) * s * s;
      }
      this.q.setFromEuler(f.rot);
      this.s.setScalar(scale);
      this.m.compose(f.pos, this.q, this.s);
      this.mesh.setMatrixAt(n, this.m);
      if (f.golden) this.c.copy(f.colour).lerp(GOLD, 0.85);
      else this.c.copy(f.colour);
      this.mesh.setColorAt(n, this.c);
      n++;
    }
    this.mesh.count = n;
    if (n) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.clearUpdateRanges();
      this.mesh.instanceColor!.addUpdateRange(0, n * 3);
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }
}
