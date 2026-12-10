import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { PARTS, PHYS } from './parts';
import { Water } from './water';
import { buildGeom, surfaceAt, type CourseGeom } from './geom';
import type { Build } from './build';
import type { Course, FailReason, Placed, RunResult } from './types';

type R = typeof RAPIER_NS;
type Body = RAPIER_NS.RigidBody;

const G_WORLD = 0x0001;
const G_CART = 0x0002;
// membership << 16 | filter
const GROUP_WORLD = (G_WORLD << 16) | 0xffff;
const GROUP_CART = (G_CART << 16) | G_WORLD;

export interface Pose {
  x: number;
  y: number;
  a: number;
}

export type RunEvent =
  | { t: 'land'; power: number }
  | { t: 'spill'; amount: number; x: number; y: number }
  | { t: 'delivered' }
  | { t: 'fail'; reason: FailReason }
  | { t: 'squeak' };

/** Where things sit relative to the build grid's bottom-left corner. */
export function cellCenter(c: number, r: number) {
  return { x: c + 0.5, y: r + 0.5 };
}

/** Lowest point of a build, relative to the grid's bottom (wheels can hang below). */
export function lowestPoint(parts: Placed[]): number {
  let low = Infinity;
  for (const p of parts) {
    const R = PARTS[p.kind].wheelR;
    low = Math.min(low, R ? p.r + 0.5 - R : p.r);
  }
  return Number.isFinite(low) ? low : 0;
}

/**
 * One attempt: a Rapier world with the course and the cart, stepped at a fixed
 * 1/120 s. Deterministic for a given course + build (same calls, same order).
 */
export class Run {
  readonly world: RAPIER_NS.World;
  readonly geom: CourseGeom;
  readonly water = new Water();
  readonly chassis: Body;
  readonly wheels: { body: Body; part: Placed; r: number }[] = [];
  readonly parts: Placed[];
  /** Spawn offset of the grid's bottom-left corner. */
  readonly origin: { x: number; y: number };
  readonly holder: Placed;
  steps = 0;
  result: RunResult | null = null;
  /** Steps simulated after the result, for the splash/arrival animation. */
  afterSteps = 0;
  events: RunEvent[] = [];
  maxX = -Infinity;
  private stillSteps = 0;
  private lastProgressStep = 0;
  private lastProgressX = -Infinity;
  private prevVy = 0;
  private fans: Placed[];
  private balloons: Placed[];
  private tiltSteps = 0;
  private braking = false;
  private topPoints: [number, number][] = [];
  /** Bottom corners of blocks (cart-local) with their column. */
  private bottomPoints: { lx: number; ly: number; c: number; r: number }[] = [];

  constructor(
    private R: R,
    readonly course: Course,
    build: Build,
    geom?: CourseGeom,
  ) {
    this.geom = geom ?? buildGeom(course);
    this.parts = build.parts.map((p) => ({ ...p }));
    const holder = build.holder();
    if (!holder) throw new Error('no holder');
    this.holder = holder;
    const world = new R.World({ x: 0, y: -PHYS.gravity, z: 0 });
    world.timestep = PHYS.dt;
    this.world = world;

    // Course.
    for (const s of this.geom.slabs) {
      const half = s.angle / 2;
      const body = world.createRigidBody(
        R.RigidBodyDesc.fixed()
          .setTranslation(s.cx, s.cy, 0)
          .setRotation({ x: 0, y: 0, z: Math.sin(half), w: Math.cos(half) }),
      );
      world.createCollider(
        R.ColliderDesc.cuboid(s.hw, s.hh, 2)
          .setFriction(PHYS.trackFriction)
          .setRestitution(0)
          .setCollisionGroups(GROUP_WORLD),
        body,
      );
    }

    // Cart. Grid bottom-left corner sits so the lowest part just touches the pad.
    const low = lowestPoint(this.parts);
    this.origin = { x: this.geom.gridX, y: this.geom.gridY - low + 0.01 };
    const spring = this.parts.find((p) => p.kind === 'spring' && p.c === holder.c && p.r === holder.r - 1);
    const chassis = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(this.origin.x, this.origin.y, 0)
        .enabledTranslations(true, true, false)
        .enabledRotations(false, false, true)
        .setLinearDamping(0.02)
        .setAngularDamping(0.15)
        .setCcdEnabled(true),
    );
    this.chassis = chassis;
    const blockDesc = (mass: number, cx: number, cy: number, hy = 0.48, oy = 0) =>
      R.ColliderDesc.roundCuboid(0.44, hy - 0.04, 0.56, 0.04)
        .setTranslation(cx, cy + oy, 0)
        .setMass(mass)
        .setFriction(PHYS.brickFriction)
        .setRestitution(0)
        .setCollisionGroups(GROUP_CART);
    for (const p of this.parts) {
      const cc = cellCenter(p.c, p.r);
      const def = PARTS[p.kind];
      if (def.wheelR) continue;
      if (p.kind === 'holder') {
        world.createCollider(blockDesc(def.mass, cc.x, cc.y, 0.25, -0.23), chassis);
        world.createCollider(
          R.ColliderDesc.ball(PHYS.bowlR - 0.05)
            .setTranslation(cc.x, cc.y + PHYS.bowlRise, 0)
            .setMass(PHYS.bowlMass)
            .setFriction(0.4)
            .setCollisionGroups(GROUP_CART),
          chassis,
        );
        continue;
      }
      if (p.kind === 'balloon') {
        world.createCollider(blockDesc(def.mass, cc.x, cc.y, 0.25, -0.23), chassis);
        continue;
      }
      world.createCollider(blockDesc(def.mass, cc.x, cc.y), chassis);
    }

    // Wheels: balls on revolute joints about z.
    for (const p of this.parts) {
      const r = PARTS[p.kind].wheelR;
      if (!r) continue;
      const cc = cellCenter(p.c, p.r);
      const wb = world.createRigidBody(
        R.RigidBodyDesc.dynamic()
          .setTranslation(this.origin.x + cc.x, this.origin.y + cc.y, 0)
          // Only the chassis is plane-locked: Rapier stalls a joint whose two
          // bodies both have locked axes. The joints keep these in the plane.
          .setAngularDamping(0.05)
          .setCcdEnabled(true),
      );
      world.createCollider(
        R.ColliderDesc.ball(r)
          .setMass(PARTS[p.kind].mass)
          .setFriction(PHYS.wheelFriction)
          .setRestitution(0)
          .setCollisionGroups(GROUP_CART),
        wb,
      );
      world.createImpulseJoint(R.JointData.revolute({ x: cc.x, y: cc.y, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }), chassis, wb, true);
      this.wheels.push({ body: wb, part: p, r });
    }
    this.water.sprung = !!spring;
    for (const p of this.parts) {
      if (PARTS[p.kind].wheelR) continue;
      if (p.kind === 'balloon') this.topPoints.push([p.c + 0.5, p.r + 0.5 + 1.2 + 0.5]);
      else {
        this.topPoints.push([p.c + 0.06, p.r + 0.96], [p.c + 0.94, p.r + 0.96]);
        this.bottomPoints.push({ lx: p.c + 0.06, ly: p.r + 0.04, c: p.c, r: p.r }, { lx: p.c + 0.5, ly: p.r + 0.04, c: p.c, r: p.r }, { lx: p.c + 0.94, ly: p.r + 0.04, c: p.c, r: p.r });
      }
    }
    this.fans = this.parts.filter((p) => p.kind === 'fan');
    this.balloons = this.parts.filter((p) => p.kind === 'balloon');

    // Plunger shove.
    const v0 = course.push;
    for (const b of this.allBodies()) b.setLinvel({ x: v0, y: 0, z: 0 }, true);
    for (const w of this.wheels) w.body.setAngvel({ x: 0, y: 0, z: -v0 / w.r }, true);
    const bv = this.bowlVel();
    this.water.prime(bv.x, bv.y);
  }

  allBodies(): Body[] {
    return [this.chassis, ...this.wheels.map((w) => w.body)];
  }

  /** The body carrying the bowl and the bowl centre in that body's local frame. */
  private bowlCarrier(): { body: Body; lx: number; ly: number } {
    const cc = cellCenter(this.holder.c, this.holder.r);
    return { body: this.chassis, lx: cc.x, ly: cc.y + PHYS.bowlRise };
  }

  private static angleOf(b: Body) {
    const q = b.rotation();
    return 2 * Math.atan2(q.z, q.w);
  }

  bowlPose(): Pose {
    const { body, lx, ly } = this.bowlCarrier();
    const t = body.translation();
    const a = Run.angleOf(body);
    const c = Math.cos(a);
    const s = Math.sin(a);
    return { x: t.x + c * lx - s * ly, y: t.y + s * lx + c * ly, a };
  }

  bowlVel(): { x: number; y: number } {
    const { body } = this.bowlCarrier();
    const p = this.bowlPose();
    const com = body.worldCom();
    const v = body.linvel();
    const w = body.angvel().z;
    return { x: v.x - w * (p.y - com.y), y: v.y + w * (p.x - com.x) };
  }

  chassisPose(): Pose {
    const t = this.chassis.translation();
    return { x: t.x, y: t.y, a: Run.angleOf(this.chassis) };
  }

  /** Spring-mount offset of the bowl along the cart's up and right axes. */
  springOffset(): { up: number; side: number } {
    return { up: this.water.s, side: this.water.q };
  }

  wheelPoses(): Pose[] {
    return this.wheels.map((w) => {
      const t = w.body.translation();
      return { x: t.x, y: t.y, a: Run.angleOf(w.body) };
    });
  }

  speed(): number {
    const v = this.chassis.linvel();
    return Math.hypot(v.x, v.y);
  }

  get time() {
    return this.steps * PHYS.dt;
  }

  /** Progress of the bowl along the course, 0..1. */
  progress(): number {
    const g = this.geom;
    const x = this.bowlPose().x;
    return Math.max(0, Math.min(1, (x - g.gridX) / (g.finishX - g.gridX)));
  }

  step() {
    const R = this.R;
    const g = PHYS.gravity;
    const ch = this.chassis;
    ch.resetForces(true);
    ch.resetTorques(true);
    if (!this.braking) {
      const cp = this.chassisPose();
      const c = Math.cos(cp.a);
      const s = Math.sin(cp.a);
      for (const f of this.fans) {
        const cc = cellCenter(f.c, f.r);
        const px = cp.x + c * cc.x - s * cc.y;
        const py = cp.y + s * cc.x + c * cc.y;
        const ramp = Math.min(1, this.time / 0.4);
        const F = PHYS.fanThrust * g * ramp;
        ch.addForceAtPoint({ x: c * F, y: s * F, z: 0 }, { x: px, y: py, z: 0 }, true);
      }
      for (const b of this.balloons) {
        const cc = cellCenter(b.c, b.r);
        const px = cp.x + c * cc.x - s * cc.y;
        const py = cp.y + s * cc.x + c * cc.y + 1.2;
        ch.addForceAtPoint({ x: 0, y: PHYS.balloonLift * g, z: 0 }, { x: px, y: py, z: 0 }, true);
      }
    }
    this.world.step();
    this.steps++;
    void R;

    // Water.
    const bp = this.bowlPose();
    const bv = this.bowlVel();
    const before = this.water.fill;
    const lost = this.result?.delivered ? 0 : this.water.step(PHYS.dt, bv.x, bv.y, bp.a, g);
    if (this.result?.delivered) this.water.fill = before;
    if (lost > 0.0005) this.events.push({ t: 'spill', amount: lost, x: bp.x, y: bp.y });
    const vy = ch.linvel().y;
    const dv = vy - this.prevVy;
    this.prevVy = vy;
    if (dv > 2.2 && this.steps > 2) this.events.push({ t: 'land', power: Math.min(1, dv / 8) });

    if (this.result) {
      this.afterSteps++;
      // A cart that spills just short of the line used to coast on past it,
      // off the end of the deck and through the tank. Brake it
      // once it reaches the finish; only the look after the result changes.
      if (!this.result.delivered && !this.braking && bp.x >= this.geom.finishX - 0.5) this.brake();
      return;
    }
    // Outcome.
    this.maxX = Math.max(this.maxX, bp.x);
    const geom = this.geom;
    const cosA = Math.cos(bp.a);
    this.tiltSteps = cosA < 0.2 ? this.tiltSteps + 1 : 0;
    if (bp.y < geom.pondY + 0.35) return this.finish(false, 'fell');
    if (bp.y > geom.maxY + 9) return this.finish(false, 'floated');
    for (const c of geom.ceilings) {
      // Bowl (circle) against the tunnel roof (box from c.y up).
      const dx = bp.x < c.x0 ? c.x0 - bp.x : bp.x > c.x1 ? bp.x - c.x1 : 0;
      const dy = Math.max(0, c.y - bp.y);
      if (Math.hypot(dx, dy) < PHYS.bowlR - 0.02 || this.roofHit(c)) {
        this.water.fill *= 0.15;
        return this.finish(false, 'bonked');
      }
    }
    if (this.water.fill < this.course.minWater) return this.finish(false, this.tiltSteps > 6 ? 'tipped' : 'spilled');
    if (bp.x >= geom.finishX) return this.finish(true, null);
    if (this.speed() < 0.25 && this.time > 1) this.stillSteps++;
    else this.stillSteps = 0;
    if (bp.x > this.lastProgressX + 0.25) {
      this.lastProgressX = bp.x;
      this.lastProgressStep = this.steps;
    }
    const stalled = (this.steps - this.lastProgressStep) * PHYS.dt > 4;
    if (this.stillSteps * PHYS.dt > 2.2 || stalled || this.time > PHYS.maxSeconds) {
      return this.finish(false, this.tiltSteps > 30 ? 'tipped' : 'stuck');
    }
  }

  /** Any top corner of a block (or a balloon) inside a tunnel roof. */
  private roofHit(c: { x0: number; x1: number; y: number }): boolean {
    const cp = this.chassisPose();
    const cs = Math.cos(cp.a);
    const sn = Math.sin(cp.a);
    for (const [lx, ly] of this.topPoints) {
      const x = cp.x + cs * lx - sn * ly;
      const y = cp.y + sn * lx + cs * ly;
      if (x > c.x0 && x < c.x1 && y > c.y - 0.02) return true;
    }
    return false;
  }

  /** Which part of the cart rests on the track: an end past the wheels, the middle, or none. */
  scrapeAt(): { where: 'front' | 'back' | 'belly' | null; cells: [number, number][]; pts: [number, number][] } {
    const cp = this.chassisPose();
    const cs = Math.cos(cp.a);
    const sn = Math.sin(cp.a);
    const cols = new Set<number>();
    const cells = new Map<string, [number, number]>();
    const pts: [number, number][] = [];
    for (const b of this.bottomPoints) {
      const x = cp.x + cs * b.lx - sn * b.ly;
      const y = cp.y + sn * b.lx + cs * b.ly;
      // Highest track just around the point: a part resting on a step's edge counts.
      let s: number | null = null;
      for (const dx of [-0.2, 0, 0.2]) {
        const v = surfaceAt(this.geom, x + dx);
        if (v != null && (s == null || v > s)) s = v;
      }
      if (s != null && y - s < 0.12) {
        cols.add(b.c);
        cells.set(`${b.c},${b.r}`, [b.c, b.r]);
        pts.push([x, y]);
      }
    }
    return { where: this.scrapeWhere(cols), cells: [...cells.values()], pts };
  }

  private scrapeWhere(cols: Set<number>): 'front' | 'back' | 'belly' | null {
    if (!cols.size) return null;
    const wc = this.wheels.map((w) => w.part.c);
    const lo = wc.length ? Math.min(...wc) : Infinity;
    const hi = wc.length ? Math.max(...wc) : -Infinity;
    if ([...cols].some((c) => c > hi)) return 'front';
    if ([...cols].some((c) => c < lo)) return 'back';
    return 'belly';
  }

  private finish(delivered: boolean, reason: FailReason | null) {
    this.result = {
      delivered,
      reason,
      water: this.water.fill,
      timeSec: this.time,
      steps: this.steps,
      progress: this.progress(),
      stopX: this.bowlPose().x,
    };
    if (reason === 'stuck') {
      const sc = this.scrapeAt();
      this.result.scrape = sc.where;
      this.result.scrapeCells = sc.cells;
      this.result.scrapePts = sc.pts;
    }
    this.events.push(delivered ? { t: 'delivered' } : { t: 'fail', reason: reason! });
    if (delivered) this.brake();
    // A spill ends the run: the cart pulls up rather than rolling on without
    // its fish, so the fish's splash lands in view.
    else if (reason === 'spilled' || reason === 'tipped') this.brake(3.5);
  }

  private brake(damping = 2.5) {
    this.braking = true;
    for (const b of this.allBodies()) {
      b.setLinearDamping(damping);
      b.setAngularDamping(damping);
    }
  }

  dispose() {
    this.world.free();
  }
}
