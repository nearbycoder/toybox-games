// The Run: water drops, seeds, gates and levers in a planck.js world, stepped
// at a fixed 1/60 s so the result never depends on the frame rate.
// Gear speeds come from the exact mechanics (board.ts); physics only carries
// their consequences. It can also run headless, with no canvas.
import { World, Box, Circle, Edge, Vec2, type Body, type Contact, type Fixture } from 'planck';
import type { ConveyorDef, GateDef, LevelDef, PumpDef } from '../levels/types';
import type { Board, Mech } from './board';
import { sign, val } from './frac';
import {
  BELT_UP,
  FLOWER_MID,
  GRAVITY,
  JET_VUP,
  beltV,
  jetVx,
  POT_HALF,
  POT_RIM,
  SEED_R,
  beltEnds,
  goalsOf,
  ground,
  hopperX,
  nozzle,
  panelBottom,
  worldBounds,
  type Goal,
} from './layout';

export const DT = 1 / 60;
export const T_MAX = 4.8;
export const BLOOM_DROPS = 6;
const SPIN_UP = 0.35;
const EMIT_FROM = 0.42;
const EMIT_RATE = 22;
const GATE_RISE = 2.7;
const GATE_SPEED = 4.5;

const CAT_WORLD = 1;
const CAT_DROP = 2;
const CAT_SEED = 4;
const CAT_SENSOR = 8;

export type SimEventKind = 'spray' | 'absorb' | 'bloom' | 'launch' | 'pot' | 'splash' | 'drip' | 'gate' | 'seed' | 'thud' | 'dry';

export interface SimEvent {
  t: number;
  kind: SimEventKind;
  x: number;
  y: number;
  goal?: number;
  dev?: number;
}

interface Tag {
  kind: 'drop' | 'seed' | 'ground' | 'flower' | 'pot' | 'pond' | 'belt' | 'gate' | 'solid' | 'lever';
  goal?: number;
  dev?: number;
}

export interface DropView {
  x: number;
  y: number;
  vx: number;
  vy: number;
}
export interface SeedView {
  x: number;
  y: number;
  a: number;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export interface GoalState {
  goal: Goal;
  drops: number;
  bloomedAt: number | null;
}

export class RunSim {
  readonly world: World;
  readonly events: SimEvent[] = [];
  readonly goals: GoalState[];
  readonly gates: { def: GateDef; body: Body; rise: number; opening: boolean; dev: number }[] = [];
  t = 0;
  steps = 0;
  done: 'win' | 'fail' | null = null;
  private acc = 0;
  private drops = new Set<Body>();
  private seeds = new Map<Body, { carried: boolean; launched: boolean; rest: number; dev: number }>();
  private kill = new Set<Body>();
  private rand: () => number;
  private emitAcc: number[];
  private sprayed = new Set<number>();
  private belts: { body: Body; v: number; def: ConveyorDef; dev: number; front: number }[] = [];
  private hoppersLeft: { x: number; at: number; dev: number }[] = [];
  readonly g: number;

  constructor(
    readonly lv: LevelDef,
    readonly board: Board,
    readonly mech: Mech,
  ) {
    this.g = ground(lv);
    this.rand = mulberry32(hash(lv.id));
    this.world = new World({ gravity: Vec2(0, GRAVITY) });
    this.goals = goalsOf(lv).map((goal) => ({ goal, drops: 0, bloomedAt: null }));
    this.emitAcc = lv.devices.map(() => 0);
    this.build();
    this.world.on('begin-contact', (c) => this.onContact(c));
    this.world.on('pre-solve', (c) => this.preSolve(c));
  }

  private tagOf(f: Fixture): Tag {
    return (f.getUserData() as Tag) ?? { kind: 'solid' };
  }

  private staticBox(cx: number, cy: number, hw: number, hh: number, tag: Tag, angle = 0, sensor = false) {
    const b = this.world.createBody({ type: 'static', position: Vec2(cx, cy), angle });
    b.createFixture({
      shape: new Box(hw, hh),
      isSensor: sensor,
      friction: 0.6,
      restitution: 0.1,
      userData: tag,
      filterCategoryBits: sensor ? CAT_SENSOR : CAT_WORLD,
      filterMaskBits: CAT_DROP | CAT_SEED,
    });
    return b;
  }

  private build() {
    const lv = this.lv;
    const G = this.g;
    const wb = worldBounds(lv);
    // Ground with a lip at both ends so nothing rolls away for ever.
    const gb = this.world.createBody({ type: 'static' });
    gb.createFixture({ shape: new Edge(Vec2(wb.x0 - 6, G), Vec2(wb.x1 + 6, G)), friction: 0.8, userData: { kind: 'ground' } as Tag, filterCategoryBits: CAT_WORLD, filterMaskBits: CAT_DROP | CAT_SEED });
    for (const [a, b] of lv.ponds ?? []) this.staticBox((a + b) / 2, G - 0.06, (b - a) / 2, 0.08, { kind: 'pond' }, 0, true);
    lv.devices.forEach((d, i) => {
      const st = this.mech.devices[i];
      const w = st.omega;
      if (d.kind === 'pump') {
        this.staticBox(d.x, (panelBottom(lv) + G) / 2, 0.42, (G - panelBottom(lv)) / 2, { kind: 'solid' });
      } else if (d.kind === 'conveyor') {
        const e = beltEnds(d);
        const top = G - BELT_UP;
        const body = this.staticBox((e.back + e.front) / 2, top + 0.15, Math.abs(e.front - e.back) / 2, 0.15, { kind: 'belt', dev: i });
        const dirOk = w ? (sign(w) === d.dir ? 1 : -1) : 0;
        const v = w ? d.face * dirOk * beltV(Math.abs(val(w))) : 0;
        this.belts.push({ body, v, def: d, dev: i, front: e.front });
        if (d.hopper !== false) this.hoppersLeft.push({ x: hopperX(d), at: 0.25, dev: i });
      } else if (d.kind === 'gate') {
        const body = this.world.createBody({ type: 'kinematic', position: Vec2(d.gx, G - GATE_RISE / 2 - 0.02) });
        body.createFixture({ shape: new Box(0.12, GATE_RISE / 2), friction: 0.3, restitution: 0.2, userData: { kind: 'gate', dev: i } as Tag, filterCategoryBits: CAT_WORLD, filterMaskBits: CAT_DROP | CAT_SEED });
        this.gates.push({ def: d, body, rise: 0, opening: !!w && st.ok, dev: i });
      }
    });
    for (const h of lv.hoppers ?? []) this.hoppersLeft.push({ x: h.x, at: h.delay ?? 0.25, dev: -1 });
    this.goals.forEach((gs, gi) => {
      if (gs.goal.kind === 'flower') {
        this.staticBox(gs.goal.x, G - FLOWER_MID, 0.32, 0.14, { kind: 'flower', goal: gi }, 0, true);
      } else {
        const x = gs.goal.x;
        // Pot: two walls and a floor, a sensor inside.
        this.staticBox(x - POT_HALF + 0.05, G - POT_RIM / 2, 0.06, POT_RIM / 2, { kind: 'solid' });
        this.staticBox(x + POT_HALF - 0.05, G - POT_RIM / 2, 0.06, POT_RIM / 2, { kind: 'solid' });
        this.staticBox(x, G - 0.06, POT_HALF, 0.06, { kind: 'solid' });
        this.staticBox(x, G - 0.4, POT_HALF - 0.14, 0.24, { kind: 'pot', goal: gi }, 0, true);
      }
    });
    (lv.slots ?? []).forEach((s, i) => {
      const tilt = this.board.levers.get(i);
      if (tilt) this.staticBox(s.x, G - s.up, 0.8, 0.07, { kind: 'lever' }, tilt * 0.42);
    });
  }

  private onContact(c: Contact) {
    const a = c.getFixtureA();
    const b = c.getFixtureB();
    for (const [me, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const tm = this.tagOf(me);
      const to = this.tagOf(other);
      const body = me.getBody();
      if (tm.kind === 'drop') {
        if (to.kind === 'flower' && to.goal != null) {
          const gs = this.goals[to.goal];
          gs.drops++;
          const p = body.getPosition();
          this.events.push({ t: this.t, kind: 'absorb', x: p.x, y: p.y, goal: to.goal });
          this.kill.add(body);
          if (gs.drops >= BLOOM_DROPS && gs.bloomedAt == null) this.bloom(to.goal);
        } else if (to.kind === 'ground' || to.kind === 'pond') {
          const p = body.getPosition();
          this.events.push({ t: this.t, kind: to.kind === 'pond' ? 'splash' : 'drip', x: p.x, y: this.g });
          this.kill.add(body);
        }
      } else if (tm.kind === 'seed') {
        const s = this.seeds.get(body);
        if (!s) continue;
        const p = body.getPosition();
        if (to.kind === 'pot' && to.goal != null) {
          this.events.push({ t: this.t, kind: 'pot', x: p.x, y: p.y, goal: to.goal });
          this.kill.add(body);
          if (this.goals[to.goal].bloomedAt == null) this.bloom(to.goal);
        } else if (to.kind === 'pond') {
          this.events.push({ t: this.t, kind: 'splash', x: p.x, y: this.g });
          this.kill.add(body);
        } else if (to.kind === 'ground' || to.kind === 'gate' || to.kind === 'solid' || to.kind === 'lever') {
          this.events.push({ t: this.t, kind: 'thud', x: p.x, y: p.y });
        }
      }
    }
  }

  private preSolve(c: Contact) {
    // Seeds ride the belt at its surface speed.
    const a = c.getFixtureA();
    const b = c.getFixtureB();
    const ta = this.tagOf(a);
    const tb = this.tagOf(b);
    const seedF = ta.kind === 'seed' ? a : tb.kind === 'seed' ? b : null;
    const beltF = ta.kind === 'belt' ? a : tb.kind === 'belt' ? b : null;
    if (!seedF || !beltF) return;
    const s = this.seeds.get(seedF.getBody());
    if (s) s.carried = true;
  }

  private bloom(gi: number) {
    const gs = this.goals[gi];
    gs.bloomedAt = this.t;
    this.events.push({ t: this.t, kind: 'bloom', x: gs.goal.x, y: this.g, goal: gi });
  }

  /** Spin-up factor 0..1 for the machine's visual speed. */
  spin(t = this.t) {
    const u = Math.min(1, t / SPIN_UP);
    return u * u * (3 - 2 * u);
  }

  /** Advance by real time (seconds); runs whole fixed steps only. */
  advance(dt: number, maxSteps = 5) {
    this.acc = Math.min(this.acc + dt, DT * maxSteps);
    while (this.acc >= DT - 1e-9) {
      this.acc -= DT;
      this.step();
    }
  }

  step() {
    if (this.done) return;
    const lv = this.lv;
    const t = this.t;
    // Hoppers drop their seeds.
    for (const h of this.hoppersLeft) {
      if (h.at < 0 || t < h.at) continue;
      h.at = -1;
      const body = this.world.createBody({ type: 'dynamic', position: Vec2(h.x, panelBottom(lv) + 0.55), bullet: true });
      body.createFixture({ shape: new Circle(SEED_R), density: 1, friction: 0.7, restitution: 0.18, userData: { kind: 'seed' } as Tag, filterCategoryBits: CAT_SEED, filterMaskBits: CAT_WORLD | CAT_SEED | CAT_SENSOR });
      this.seeds.set(body, { carried: false, launched: false, rest: 0, dev: h.dev });
      this.events.push({ t, kind: 'seed', x: h.x, y: panelBottom(lv) + 0.55, dev: h.dev });
    }
    // Pumps spray while turning the right way.
    if (t >= EMIT_FROM) {
      lv.devices.forEach((d, i) => {
        if (d.kind !== 'pump') return;
        const st = this.mech.devices[i];
        const w = st.omega;
        if (!w || sign(w) !== d.dir) return;
        // Once per pump, on its first spraying step (a time window here could
        // fall between two 1/60 s steps and never fire).
        if (!this.sprayed.has(i)) {
          this.sprayed.add(i);
          this.events.push({ t, kind: 'spray', x: nozzle(lv, d).x, y: nozzle(lv, d).y, dev: i });
        }
        this.emitAcc[i] += EMIT_RATE * DT;
        while (this.emitAcc[i] >= 1) {
          this.emitAcc[i] -= 1;
          this.spawnDrop(d, Math.abs(val(w)));
        }
      });
    } else if (t < DT / 2) {
      lv.devices.forEach((d, i) => {
        if (d.kind !== 'pump') return;
        const w = this.mech.devices[i].omega;
        if (w && sign(w) !== d.dir) this.events.push({ t, kind: 'dry', x: nozzle(lv, d).x, y: nozzle(lv, d).y, dev: i });
      });
    }
    // Gates.
    for (const gt of this.gates) {
      if (!gt.opening || gt.rise >= GATE_RISE) continue;
      if (gt.rise === 0) this.events.push({ t, kind: 'gate', x: gt.def.gx, y: this.g - 1, dev: gt.dev });
      gt.rise = Math.min(GATE_RISE, gt.rise + GATE_SPEED * DT);
      gt.body.setPosition(Vec2(gt.def.gx, this.g - GATE_RISE / 2 - 0.02 - gt.rise));
    }
    // Belts carry seeds; a seed passing the front end is launched flat.
    for (const [body, s] of this.seeds) {
      if (!s.carried) continue;
      s.carried = false;
      const p = body.getPosition();
      let belt = null as (typeof this.belts)[number] | null;
      for (const bl of this.belts) {
        const e = beltEnds(bl.def);
        const lo = Math.min(e.back, e.front) - SEED_R;
        const hi = Math.max(e.back, e.front) + SEED_R;
        if (p.x >= lo && p.x <= hi) belt = bl;
      }
      if (!belt) continue;
      const v = body.getLinearVelocity();
      body.setLinearVelocity(Vec2(belt.v, Math.min(v.y, 0.4)));
      body.setAngularVelocity(belt.v / SEED_R);
      if (!s.launched && belt.v !== 0 && Math.sign(belt.v) === belt.def.face && (p.x - belt.front) * belt.def.face >= 0) {
        s.launched = true;
        body.setLinearVelocity(Vec2(belt.v, 0));
        this.events.push({ t, kind: 'launch', x: p.x, y: p.y, dev: belt.dev });
      }
    }
    this.world.step(DT, 8, 3);
    for (const b of this.kill) {
      this.drops.delete(b);
      this.seeds.delete(b);
      this.world.destroyBody(b);
    }
    this.kill.clear();
    // Drops that wander off the world.
    const wb = worldBounds(lv);
    for (const b of this.drops) {
      const p = b.getPosition();
      if (p.y > this.g + 2 || p.x < wb.x0 - 4 || p.x > wb.x1 + 4) {
        this.drops.delete(b);
        this.world.destroyBody(b);
      }
    }
    for (const [b, s] of this.seeds) {
      const v = b.getLinearVelocity();
      s.rest = Math.hypot(v.x, v.y) < 0.05 ? s.rest + DT : 0;
    }
    this.t += DT;
    this.steps++;
    this.checkDone();
  }

  private spawnDrop(d: PumpDef, s: number) {
    const n = nozzle(this.lv, d);
    const jx = 1 + (this.rand() - 0.5) * 0.03;
    const jy = (this.rand() - 0.5) * 0.2;
    const body = this.world.createBody({ type: 'dynamic', position: Vec2(n.x, n.y + (this.rand() - 0.5) * 0.08), bullet: false });
    body.createFixture({ shape: new Circle(0.06), density: 0.4, friction: 0, restitution: 0, userData: { kind: 'drop' } as Tag, filterCategoryBits: CAT_DROP, filterMaskBits: CAT_WORLD | CAT_SENSOR });
    body.setLinearVelocity(Vec2(d.face * jetVx(s) * jx, -JET_VUP + jy));
    this.drops.add(body);
  }

  private checkDone() {
    if (this.goals.length && this.goals.every((g) => g.bloomedAt != null)) {
      this.done = 'win';
      return;
    }
    if (this.t >= T_MAX) {
      this.done = 'fail';
      return;
    }
    // Nothing left that could still score: stop early.
    const spraying = this.lv.devices.some((d, i) => d.kind === 'pump' && this.mech.devices[i].omega && sign(this.mech.devices[i].omega!) === d.dir);
    const seedsMoving = [...this.seeds.values()].some((s) => s.rest < 0.4);
    const hoppersPending = this.hoppersLeft.some((h) => h.at >= 0);
    if (!spraying && !seedsMoving && !hoppersPending && this.t > 1.4) this.done = 'fail';
  }

  dropViews(): DropView[] {
    const out: DropView[] = [];
    for (const b of this.drops) {
      const p = b.getPosition();
      const v = b.getLinearVelocity();
      out.push({ x: p.x, y: p.y, vx: v.x, vy: v.y });
    }
    return out;
  }
  seedViews(): SeedView[] {
    const out: SeedView[] = [];
    for (const b of this.seeds.keys()) {
      const p = b.getPosition();
      out.push({ x: p.x, y: p.y, a: b.getAngle() });
    }
    return out;
  }

  /** Run to the end headless; returns which goals bloomed. */
  static runHeadless(lv: LevelDef, board: Board, mech: Mech) {
    const sim = new RunSim(lv, board, mech);
    let guard = 0;
    while (!sim.done && guard++ < 2000) sim.step();
    return { win: sim.done === 'win', bloomed: sim.goals.map((g) => g.bloomedAt != null), t: sim.t, events: sim.events };
  }
}
