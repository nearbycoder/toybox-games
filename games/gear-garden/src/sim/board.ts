// The pegboard: what is placed where, whether a placement is legal, and the
// exact gear math (directions, speed ratios, jams). No physics here.
import type { DeviceDef, GearSize, Kit, LevelDef, Placement } from '../levels/types';
import { frac, mul, neg, eq, sign, type Frac } from './frac';
import { BELT_MAX, GEAR_BOTTOM, GEAR_OVERHANG, ROCK_CLEAR, TOOTH } from './layout';

export const key = (x: number, y: number) => `${x},${y}`;
export const TEETH: Record<GearSize, number> = { 1: 10, 2: 20, 3: 30 };

export interface GearInst {
  x: number;
  y: number;
  r: GearSize;
  fixed: boolean;
  /** Visual angle (radians, clockwise) while building; kept meshed with neighbours. */
  angle: number;
}

export interface BeltInst {
  a: string;
  b: string;
  crossed: boolean;
}

export type Why = 'ok' | 'nogear' | 'idle' | 'jam' | 'dir' | 'slow' | 'fast';

export interface DeviceState {
  omega: Frac | null;
  jammed: boolean;
  ok: boolean;
  why: Why;
}

export interface Mech {
  omega: Map<string, Frac | null>;
  jammed: Set<string>;
  meshes: [string, string][];
  devices: DeviceState[];
  /** Source axle keys that have a gear (so the wheel can drive something). */
  sourcesLive: boolean[];
}

export type PlaceCheck = { ok: true; meshes: string[] } | { ok: false; why: string };

export function kitTotal(k: Kit) {
  return k.s + k.m + k.l + k.belt + k.lever;
}

export class Board {
  readonly gears = new Map<string, GearInst>();
  belts: BeltInst[] = [];
  readonly levers = new Map<number, 1 | -1>();
  private pegMap: string[];
  private axles = new Set<string>();

  constructor(readonly lv: LevelDef) {
    this.pegMap = lv.rows ?? Array.from({ length: lv.h }, () => '.'.repeat(lv.w));
    for (const s of lv.sources) {
      this.axles.add(key(s.x, s.y));
      if (s.gear) this.gears.set(key(s.x, s.y), { x: s.x, y: s.y, r: s.gear, fixed: true, angle: 0 });
    }
    for (const d of lv.devices) {
      this.axles.add(key(d.x, d.y));
      if (d.gear) this.gears.set(key(d.x, d.y), { x: d.x, y: d.y, r: d.gear, fixed: true, angle: 0 });
    }
    this.alignAll();
  }

  // ---------- pegs ----------

  hasPeg(x: number, y: number): boolean {
    if (!Number.isInteger(x) || !Number.isInteger(y)) return false;
    if (x < 0 || y < 0 || x >= this.lv.w || y >= this.lv.h) return false;
    const c = this.pegMap[y]?.[x] ?? '.';
    return c !== ' ' && c !== 'o';
  }
  isRock(x: number, y: number) {
    return this.pegMap[y]?.[x] === 'o';
  }
  rocks(): [number, number][] {
    const out: [number, number][] = [];
    this.pegMap.forEach((row, y) => [...row].forEach((c, x) => c === 'o' && out.push([x, y])));
    return out;
  }
  isAxle(x: number, y: number) {
    return this.axles.has(key(x, y));
  }

  // ---------- kit ----------

  used(): Kit {
    const k: Kit = { s: 0, m: 0, l: 0, belt: this.belts.length, lever: this.levers.size };
    for (const g of this.gears.values()) {
      if (g.fixed) continue;
      if (g.r === 1) k.s++;
      else if (g.r === 2) k.m++;
      else k.l++;
    }
    return k;
  }
  left(): Kit {
    const u = this.used();
    const k = this.lv.kit;
    return { s: k.s - u.s, m: k.m - u.m, l: k.l - u.l, belt: k.belt - u.belt, lever: k.lever - u.lever };
  }
  partsUsed(): number {
    return kitTotal(this.used());
  }

  // ---------- placement rules ----------

  /** Can a gear of radius r go on (x, y)? `ignore` lets a size swap test against itself. */
  canPlaceGear(x: number, y: number, r: GearSize, ignore?: string): PlaceCheck {
    if (!this.hasPeg(x, y)) return { ok: false, why: 'No peg here' };
    const k = key(x, y);
    if (this.gears.has(k) && k !== ignore) return { ok: false, why: 'Peg taken' };
    const out = r + TOOTH;
    const lv = this.lv;
    if (x - out < -GEAR_OVERHANG || x + out > lv.w - 1 + GEAR_OVERHANG || y - out < -GEAR_OVERHANG || y + out > lv.h - 1 + GEAR_BOTTOM)
      return { ok: false, why: 'Too big for this spot' };
    for (const [rx, ry] of this.rocks()) {
      if (Math.hypot(rx - x, ry - y) < r + ROCK_CLEAR) return { ok: false, why: 'A rock is in the way' };
    }
    for (const a of this.axles) {
      if (a === k) continue;
      if (this.gears.has(a)) continue; // covered by the gear-gear test
      const [ax, ay] = a.split(',').map(Number);
      if (Math.hypot(ax - x, ay - y) < r + 0.3) return { ok: false, why: 'That would cover a machine axle' };
    }
    const meshes: string[] = [];
    for (const [gk, g] of this.gears) {
      if (gk === k || gk === ignore) continue;
      const d2 = (g.x - x) ** 2 + (g.y - y) ** 2;
      const s = g.r + r;
      if (d2 === s * s) meshes.push(gk);
      else if (d2 < (s + 2 * TOOTH + 0.05) ** 2) return { ok: false, why: d2 < s * s ? 'Gears would overlap' : 'Teeth would clash' };
    }
    return { ok: true, meshes };
  }

  placeGear(x: number, y: number, r: GearSize): boolean {
    const c = this.canPlaceGear(x, y, r);
    if (!c.ok) return false;
    const g: GearInst = { x, y, r, fixed: false, angle: 0 };
    this.gears.set(key(x, y), g);
    if (c.meshes.length) g.angle = this.meshAngle(this.gears.get(c.meshes[0])!, g);
    return true;
  }

  /** Swap a placed gear's size, keeping belts. */
  swapGear(x: number, y: number, r: GearSize): boolean {
    const k = key(x, y);
    const g = this.gears.get(k);
    if (!g || g.fixed || g.r === r) return false;
    const c = this.canPlaceGear(x, y, r, k);
    if (!c.ok) return false;
    g.r = r;
    // Belts that would now be too short go.
    this.belts = this.belts.filter((b) => (b.a !== k && b.b !== k) || this.beltLenOk(b.a, b.b));
    if (c.meshes.length) g.angle = this.meshAngle(this.gears.get(c.meshes[0])!, g);
    return true;
  }

  removeGear(x: number, y: number): { gear: GearInst; belts: BeltInst[] } | null {
    const k = key(x, y);
    const g = this.gears.get(k);
    if (!g || g.fixed) return null;
    this.gears.delete(k);
    const gone = this.belts.filter((b) => b.a === k || b.b === k);
    this.belts = this.belts.filter((b) => b.a !== k && b.b !== k);
    return { gear: g, belts: gone };
  }

  private beltLenOk(a: string, b: string) {
    const ga = this.gears.get(a);
    const gb = this.gears.get(b);
    if (!ga || !gb) return false;
    const d = Math.hypot(ga.x - gb.x, ga.y - gb.y);
    return d >= ga.r + gb.r + 0.5 && d <= BELT_MAX;
  }

  canBelt(a: string, b: string): { ok: boolean; why?: string } {
    if (a === b) return { ok: false, why: 'Pick a second gear' };
    if (!this.gears.has(a) || !this.gears.has(b)) return { ok: false, why: 'Belts go between two gears' };
    if (this.belts.some((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a))) return { ok: false, why: 'Already belted' };
    const ga = this.gears.get(a)!;
    const gb = this.gears.get(b)!;
    const d = Math.hypot(ga.x - gb.x, ga.y - gb.y);
    if (d < ga.r + gb.r + 0.5) return { ok: false, why: 'Too close for a belt' };
    if (d > BELT_MAX) return { ok: false, why: 'Too far for a belt' };
    return { ok: true };
  }

  addBelt(a: string, b: string, crossed = false): boolean {
    if (!this.canBelt(a, b).ok) return false;
    this.belts.push({ a, b, crossed });
    return true;
  }

  // ---------- mechanics ----------

  meshPairs(): [string, string][] {
    const list = [...this.gears.entries()];
    const out: [string, string][] = [];
    for (let i = 0; i < list.length; i++)
      for (let j = i + 1; j < list.length; j++) {
        const [ka, a] = list[i];
        const [kb, b] = list[j];
        const s = a.r + b.r;
        if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 === s * s) out.push([ka, kb]);
      }
    return out;
  }

  /** Angle for gear b so its teeth sit in a's gaps at the contact point. */
  meshAngle(a: GearInst, b: GearInst): number {
    const alpha = Math.atan2(b.y - a.y, b.x - a.x);
    const na = TEETH[a.r];
    const nb = TEETH[b.r];
    const ua = ((((alpha - a.angle) * na) / (2 * Math.PI)) % 1 + 1) % 1;
    return alpha + Math.PI - ((0.5 - ua) * 2 * Math.PI) / nb;
  }

  /** Re-mesh every train from its root so the teeth interlock (after a load). */
  alignAll() {
    const adj = new Map<string, string[]>();
    for (const [a, b] of this.meshPairs()) {
      adj.set(a, [...(adj.get(a) ?? []), b]);
      adj.set(b, [...(adj.get(b) ?? []), a]);
    }
    const seen = new Set<string>();
    const roots = [...this.lv.sources.map((s) => key(s.x, s.y)), ...[...this.gears.keys()].sort()];
    for (const r of roots) {
      if (seen.has(r) || !this.gears.has(r)) continue;
      seen.add(r);
      const q = [r];
      while (q.length) {
        const k = q.shift()!;
        for (const n of adj.get(k) ?? []) {
          if (seen.has(n)) continue;
          seen.add(n);
          this.gears.get(n)!.angle = this.meshAngle(this.gears.get(k)!, this.gears.get(n)!);
          q.push(n);
        }
      }
    }
  }

  evaluate(): Mech {
    const meshes = this.meshPairs();
    type Edge = { to: string; f: Frac };
    const adj = new Map<string, Edge[]>();
    const link = (a: string, b: string, f: Frac) => {
      adj.set(a, [...(adj.get(a) ?? []), { to: b, f }]);
    };
    for (const [a, b] of meshes) {
      const ga = this.gears.get(a)!;
      const gb = this.gears.get(b)!;
      link(a, b, frac(-ga.r, gb.r));
      link(b, a, frac(-gb.r, ga.r));
    }
    for (const bl of this.belts) {
      const ga = this.gears.get(bl.a)!;
      const gb = this.gears.get(bl.b)!;
      const s = bl.crossed ? -1 : 1;
      link(bl.a, bl.b, frac(s * ga.r, gb.r));
      link(bl.b, bl.a, frac(s * gb.r, ga.r));
    }
    const omega = new Map<string, Frac | null>();
    const jammed = new Set<string>();
    const comp = new Map<string, number>();
    let ci = 0;
    for (const k of this.gears.keys()) {
      if (comp.has(k)) continue;
      const stack = [k];
      comp.set(k, ci);
      while (stack.length) {
        const c = stack.pop()!;
        for (const e of adj.get(c) ?? []) if (!comp.has(e.to)) {
          comp.set(e.to, ci);
          stack.push(e.to);
        }
      }
      ci++;
    }
    const members: string[][] = Array.from({ length: ci }, () => []);
    for (const [k, c] of comp) members[c].push(k);
    const sourcesLive = this.lv.sources.map((s) => this.gears.has(key(s.x, s.y)));
    for (let c = 0; c < ci; c++) {
      const srcs = this.lv.sources.filter((s) => comp.get(key(s.x, s.y)) === c);
      if (!srcs.length) {
        for (const k of members[c]) omega.set(k, null);
        continue;
      }
      const val = new Map<string, Frac>();
      const s0 = srcs[0];
      const k0 = key(s0.x, s0.y);
      val.set(k0, frac(s0.dir));
      const q = [k0];
      while (q.length) {
        const k = q.shift()!;
        for (const e of adj.get(k) ?? []) {
          if (val.has(e.to)) continue;
          val.set(e.to, mul(val.get(k)!, e.f));
          q.push(e.to);
        }
      }
      let bad = false;
      for (const s of srcs) if (!eq(val.get(key(s.x, s.y))!, frac(s.dir))) bad = true;
      for (const k of members[c]) for (const e of adj.get(k) ?? []) if (!eq(val.get(e.to)!, mul(val.get(k)!, e.f))) bad = true;
      for (const k of members[c]) {
        if (bad) {
          jammed.add(k);
          omega.set(k, null);
        } else omega.set(k, val.get(k)!);
      }
    }
    const devices = this.lv.devices.map((d) => this.deviceState(d, omega, jammed));
    return { omega, jammed, meshes, devices, sourcesLive };
  }

  private deviceState(d: DeviceDef, omega: Map<string, Frac | null>, jammed: Set<string>): DeviceState {
    const k = key(d.x, d.y);
    if (!this.gears.has(k)) return { omega: null, jammed: false, ok: false, why: 'nogear' };
    if (jammed.has(k)) return { omega: null, jammed: true, ok: false, why: 'jam' };
    const w = omega.get(k) ?? null;
    if (!w) return { omega: null, jammed: false, ok: false, why: 'idle' };
    if (sign(w) !== d.dir) return { omega: w, jammed: false, ok: false, why: 'dir' };
    if (d.kind === 'gate') return { omega: w, jammed: false, ok: true, why: 'ok' };
    const need = frac(d.speed[0], d.speed[1]);
    const got = Math.abs(w.n / w.d);
    const want = need.n / need.d;
    if (eq(frac(Math.abs(w.n), w.d), need)) return { omega: w, jammed: false, ok: true, why: 'ok' };
    return { omega: w, jammed: false, ok: false, why: got < want ? 'slow' : 'fast' };
  }

  // ---------- serialisation ----------

  apply(p: Placement): boolean {
    if (p.t === 'gear') return this.placeGear(p.x, p.y, p.r);
    if (p.t === 'belt') return this.addBelt(key(...p.a), key(...p.b), p.crossed);
    if (p.t === 'lever') {
      if (!this.lv.slots?.[p.slot] || this.levers.has(p.slot)) return false;
      this.levers.set(p.slot, p.tilt);
      return true;
    }
    return false;
  }

  placements(): Placement[] {
    const out: Placement[] = [];
    for (const g of this.gears.values()) if (!g.fixed) out.push({ t: 'gear', x: g.x, y: g.y, r: g.r });
    for (const b of this.belts) {
      const [ax, ay] = b.a.split(',').map(Number);
      const [bx, by] = b.b.split(',').map(Number);
      out.push({ t: 'belt', a: [ax, ay], b: [bx, by], crossed: b.crossed });
    }
    for (const [slot, tilt] of this.levers) out.push({ t: 'lever', slot, tilt });
    return out;
  }

  encode(): string {
    return JSON.stringify(this.placements().map((p) => (p.t === 'gear' ? ['g', p.x, p.y, p.r] : p.t === 'belt' ? ['b', ...p.a, ...p.b, p.crossed ? 1 : 0] : ['l', p.slot, p.tilt])));
  }

  static decode(lv: LevelDef, s: string | null | undefined): Board {
    const b = new Board(lv);
    if (!s) return b;
    try {
      const arr = JSON.parse(s) as (string | number)[][];
      // Gears first, belts after (belts need their gears).
      for (const e of arr) if (e[0] === 'g') b.placeGear(Number(e[1]), Number(e[2]), Number(e[3]) as GearSize);
      for (const e of arr) if (e[0] === 'b') b.addBelt(key(Number(e[1]), Number(e[2])), key(Number(e[3]), Number(e[4])), e[5] === 1);
      for (const e of arr) if (e[0] === 'l') b.apply({ t: 'lever', slot: Number(e[1]), tilt: Number(e[2]) === -1 ? -1 : 1 });
      const left = b.left();
      if (left.s < 0 || left.m < 0 || left.l < 0 || left.belt < 0 || left.lever < 0) return new Board(lv);
      b.alignAll();
    } catch {
      return new Board(lv);
    }
    return b;
  }
}

/** Apply a whole solution to a fresh board. */
export function boardFrom(lv: LevelDef, parts: Placement[]): Board {
  const b = new Board(lv);
  for (const p of parts.filter((q) => q.t === 'gear')) b.apply(p);
  for (const p of parts.filter((q) => q.t !== 'gear')) b.apply(p);
  return b;
}

export { neg };
