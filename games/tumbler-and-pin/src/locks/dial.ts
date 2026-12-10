// Combination dial with a wheel pack. The dial turns the drive cam; each wheel
// is only dragged along when the part in front of it has turned far enough to
// catch its drive pin (its slack, in notches, either way). The fence drops
// when every wheel's gate is at the top. Some locks also need the dial left on
// the cam's notch (the lever nose drops into it).
// Moves are counted as spins: each change of direction starts a new spin.

import type { Ev, Step } from './types.ts';

export interface DialDef {
  family: 'dial';
  /** Notches per turn. */
  n: number;
  /** Gate position on each wheel, wheel 0 nearest the dial. */
  gates: number[];
  /** Free play between a wheel and the part driving it. */
  slack: number[];
  /** Starting wheel angles (unwrapped notches); the dial starts at 0. */
  start: number[];
  /** Dial position (mod n) the cam needs; omitted = any. */
  cam?: number;
}

export interface DialState {
  dial: number;
  a: number[];
  /** Direction of the current spin: 1, -1, or 0 before the first. */
  dir: number;
}

export type DialAction = { t: 'turn'; d: number };

export const mod = (a: number, n: number) => ((a % n) + n) % n;

export function initDial(def: DialDef): DialState {
  return { dial: 0, a: [...def.start], dir: 0 };
}

export function gateAligned(def: DialDef, s: DialState, j: number): boolean {
  return mod(s.a[j] + def.gates[j], def.n) === 0;
}

export function dialOpen(def: DialDef, s: DialState): boolean {
  if (def.cam != null && mod(s.dial, def.n) !== mod(def.cam, def.n)) return false;
  return def.gates.every((_, j) => gateAligned(def, s, j));
}

export function applyDial(def: DialDef, s0: DialState, a: DialAction): Step<DialState> {
  const s: DialState = { dial: s0.dial + a.d, a: [...s0.a], dir: a.d };
  const ev: Ev[] = [];
  const picked: number[] = [];
  let prev = s.dial;
  for (let j = 0; j < s.a.length; j++) {
    const diff = prev - s.a[j];
    const S = def.slack[j];
    if (diff > S) {
      s.a[j] = prev - S;
      picked.push(j);
    } else if (diff < -S) {
      s.a[j] = prev + S;
      picked.push(j);
    }
    prev = s.a[j];
  }
  const counted = s0.dir !== a.d;
  ev.push({ type: 'turn', d: a.d, list: picked });
  // A wheel newly caught by the one in front of it: a deeper click.
  const caught = picked.filter((j) => {
    const p0 = j === 0 ? s0.dial : s0.a[j - 1];
    return Math.abs(p0 - s0.a[j]) < def.slack[j];
  });
  if (caught.length) ev.push({ type: 'pickup', list: caught });
  const nowAligned = def.gates.map((_, j) => j).filter((j) => gateAligned(def, s, j) && !gateAligned(def, s0, j));
  if (nowAligned.length) ev.push({ type: 'gate', list: nowAligned });
  if (dialOpen(def, s)) ev.push({ type: 'open' });
  return { s, ev, counted };
}

// ---------- solver: fewest spins, then fewest notches ----------

interface Node {
  dial: number;
  d: number[];
  dir: number;
}

function enc(def: DialDef, nd: Node): string {
  return mod(nd.dial, def.n) + '|' + nd.d.join(',') + '|' + nd.dir;
}

/** Turns the solver would make from s, as single-notch actions. */
export function solveDial(def: DialDef, s0: DialState): DialAction[] | null {
  if (dialOpen(def, s0)) return [];
  const toState = (nd: Node): DialState => {
    const a: number[] = [];
    let prev = nd.dial;
    for (let j = 0; j < nd.d.length; j++) {
      prev = prev - nd.d[j];
      a.push(prev);
    }
    return { dial: nd.dial, a, dir: nd.dir };
  };
  const fromState = (s: DialState): Node => {
    const d: number[] = [];
    let prev = s.dial;
    for (const aj of s.a) {
      d.push(prev - aj);
      prev = aj;
    }
    return { dial: s.dial, d, dir: s.dir };
  };
  const BIG = 1000;
  const start = fromState(s0);
  const dist = new Map<string, number>();
  const prev = new Map<string, { from: string; d: number }>();
  const nodes = new Map<string, Node>();
  const k0 = enc(def, start);
  dist.set(k0, 0);
  nodes.set(k0, start);
  // Bucketed Dijkstra: costs are 1 (same spin) or BIG+1 (new spin).
  const buckets = new Map<number, string[]>();
  const push = (c: number, k: string) => {
    let b = buckets.get(c);
    if (!b) buckets.set(c, (b = []));
    b.push(k);
  };
  push(0, k0);
  let goal: string | null = null;
  let c = 0;
  const maxCost = BIG * 12 + 2000;
  while (c <= maxCost && !goal) {
    const b = buckets.get(c);
    if (!b || !b.length) {
      buckets.delete(c);
      c++;
      continue;
    }
    const k = b.pop()!;
    if (dist.get(k) !== c) continue;
    const nd = nodes.get(k)!;
    const st = toState(nd);
    if (dialOpen(def, st)) {
      goal = k;
      break;
    }
    for (const d of [1, -1]) {
      const r = applyDial(def, st, { t: 'turn', d });
      const nn = fromState(r.s);
      const kn = enc(def, nn);
      const nc = c + (nd.dir === d ? 1 : BIG + 1);
      if (nc < (dist.get(kn) ?? Infinity)) {
        dist.set(kn, nc);
        nodes.set(kn, nn);
        prev.set(kn, { from: k, d });
        push(nc, kn);
      }
    }
  }
  if (!goal) return null;
  const out: DialAction[] = [];
  let k = goal;
  while (k !== k0) {
    const e = prev.get(k)!;
    out.unshift({ t: 'turn', d: e.d });
    k = e.from;
  }
  return out;
}

/** Number of spins in a list of turns, continuing from direction dir0. */
export function spins(acts: DialAction[], dir0 = 0): number {
  let n = 0;
  let dir = dir0;
  for (const a of acts) {
    if (a.d !== dir) n++;
    dir = a.d;
  }
  return n;
}
