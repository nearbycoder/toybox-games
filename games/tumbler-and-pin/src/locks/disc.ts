// Disc detainer. Each disc has a gate cut in its rim; the sidebar drops in
// when every gate sits under it (position 0). Turning a disc one notch turns
// every disc linked to it too: 'both' links follow either way, 'cw' links
// only follow a clockwise turn, 'rev' links turn the other way (geared).

import type { Ev, Step } from './types.ts';

export type LinkMode = 'both' | 'cw' | 'rev';

export interface DiscDef {
  family: 'disc';
  /** Notches per turn. */
  n: number;
  /** Starting position of each disc (0 = gate under the sidebar). */
  start: number[];
  links: [number, number, LinkMode][];
}

export interface DiscState {
  p: number[];
  sel: number;
}

export type DiscAction = { t: 'turn'; k: number; d: number } | { t: 'sel'; k: number };

export function initDisc(def: DiscDef): DiscState {
  return { p: [...def.start], sel: 0 };
}

const mod = (a: number, n: number) => ((a % n) + n) % n;

/** How far each disc turns when disc k turns by d. */
export function turnEffect(def: DiscDef, k: number, d: number): number[] {
  const eff = def.start.map(() => 0);
  eff[k] = d;
  for (const [a, b, m] of def.links) {
    if (a !== k) continue;
    if (m === 'both') eff[b] += d;
    else if (m === 'cw' && d > 0) eff[b] += d;
    else if (m === 'rev') eff[b] -= d;
  }
  return eff;
}

export function applyDisc(def: DiscDef, s0: DiscState, a: DiscAction): Step<DiscState> {
  const s: DiscState = { p: [...s0.p], sel: s0.sel };
  const ev: Ev[] = [];
  if (a.t === 'sel') {
    s.sel = Math.max(0, Math.min(def.start.length - 1, a.k));
    ev.push({ type: 'sel', i: s.sel });
    return { s, ev, counted: false };
  }
  s.sel = a.k;
  const eff = turnEffect(def, a.k, a.d);
  const before = s.p.map((v) => v === 0);
  eff.forEach((e, i) => (s.p[i] = mod(s.p[i] + e, def.n)));
  ev.push({ type: 'turn', i: a.k, d: a.d, list: eff });
  const gates = s.p.map((v, i) => (v === 0 && !before[i] ? i : -1)).filter((i) => i >= 0);
  if (gates.length) ev.push({ type: 'gate', list: gates });
  if (s.p.every((v) => v === 0)) ev.push({ type: 'open' });
  return { s, ev, counted: true };
}

export function discOpen(_def: DiscDef, s: DiscState): boolean {
  return s.p.every((v) => v === 0);
}

export function solveDisc(def: DiscDef, s0: DiscState): DiscAction[] | null {
  const D = def.start.length;
  const moves: DiscAction[] = [];
  for (let k = 0; k < D; k++) moves.push({ t: 'turn', k, d: 1 }, { t: 'turn', k, d: -1 });
  const enc = (p: number[]) => p.reduce((a, v) => a * def.n + v, 0);
  const k0 = enc(s0.p);
  const prev = new Map<number, { from: number; a: DiscAction }>();
  prev.set(k0, { from: -1, a: moves[0] });
  let frontier = [s0.p];
  const goal = 0;
  while (frontier.length && !prev.has(goal)) {
    const next: number[][] = [];
    for (const p of frontier) {
      const kp = enc(p);
      for (const a of moves) {
        if (a.t !== 'turn') continue;
        const eff = turnEffect(def, a.k, a.d);
        const np = p.map((v, i) => mod(v + eff[i], def.n));
        const kn = enc(np);
        if (prev.has(kn)) continue;
        prev.set(kn, { from: kp, a });
        next.push(np);
      }
    }
    frontier = next;
  }
  if (!prev.has(goal)) return null;
  const out: DiscAction[] = [];
  let k = goal;
  while (k !== k0) {
    const e = prev.get(k)!;
    out.unshift(e.a);
    k = e.from;
  }
  return out;
}
