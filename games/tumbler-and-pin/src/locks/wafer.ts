// Wafer lock, opened with rakes. Each wafer hangs out of the plug by its
// target height. A rake pass lifts every wafer above one of its teeth to that
// tooth's height: a wafer lifted exactly level is caught by the tension and
// stays; any other unset wafer drops back. A set wafer is safe from shorter
// teeth, but a taller tooth pushes it out of the top and it falls.
// Choosing the rake, its depth and (on some locks) flipping it is free; each
// pass counts as one move.

import type { Ev, Step } from './types.ts';

export interface WaferDef {
  family: 'wafer';
  targets: number[];
  /** Tooth heights, front to back; 0 = no tooth. */
  rakes: number[][];
  /** The rake can be flipped end for end. */
  flip?: boolean;
}

export interface WaferState {
  set: boolean[];
  rake: number;
  off: number;
  flipped: boolean;
}

export type WaferAction =
  | { t: 'tool'; r: number }
  | { t: 'shift'; d: number }
  | { t: 'flip' }
  | { t: 'rake' }
  | { t: 'pass'; r: number; off: number; flipped: boolean };

export function profile(def: WaferDef, r: number, flipped: boolean): number[] {
  const p = def.rakes[r];
  return flipped ? [...p].reverse() : p;
}

/** How deep the rake can go: from just its tip inside, to its tip at the back wafer. */
export function offRange(def: WaferDef, r: number): [number, number] {
  const L = def.rakes[r].length;
  return [-(L - 1), def.targets.length - L];
}

/** Tooth height under each wafer for a pass. */
export function teethUnder(def: WaferDef, r: number, off: number, flipped: boolean): number[] {
  const p = profile(def, r, flipped);
  return def.targets.map((_, i) => {
    const j = i - off;
    return j >= 0 && j < p.length ? p[j] : 0;
  });
}

/** What a pass would do to each wafer: 'set' | 'knock' | 'miss' | 'none'. */
export function preview(def: WaferDef, s: WaferState, r = s.rake, off = s.off, flipped = s.flipped): string[] {
  const t = teethUnder(def, r, off, flipped);
  return def.targets.map((tg, i) => {
    const h = t[i];
    if (s.set[i]) return h > tg ? 'knock' : 'none';
    if (h === 0) return 'none';
    return h === tg ? 'set' : 'miss';
  });
}

export function initWafer(def: WaferDef): WaferState {
  const [lo] = offRange(def, 0);
  return { set: def.targets.map(() => false), rake: 0, off: Math.max(lo, 0), flipped: false };
}

function doPass(def: WaferDef, s: WaferState, r: number, off: number, flipped: boolean, ev: Ev[]) {
  const pv = preview(def, s, r, off, flipped);
  const setL: number[] = [];
  const knockL: number[] = [];
  const missL: number[] = [];
  pv.forEach((p, i) => {
    if (p === 'set') {
      s.set[i] = true;
      setL.push(i);
    } else if (p === 'knock') {
      s.set[i] = false;
      knockL.push(i);
    } else if (p === 'miss') missL.push(i);
  });
  ev.push({ type: 'rake', list: teethUnder(def, r, off, flipped) });
  if (setL.length) ev.push({ type: 'caught', list: setL });
  if (knockL.length) ev.push({ type: 'knock', list: knockL });
  if (missL.length) ev.push({ type: 'miss', list: missL });
  if (s.set.every(Boolean)) ev.push({ type: 'open' });
}

export function applyWafer(def: WaferDef, s0: WaferState, a: WaferAction): Step<WaferState> {
  const s: WaferState = { set: [...s0.set], rake: s0.rake, off: s0.off, flipped: s0.flipped };
  const ev: Ev[] = [];
  if (a.t === 'tool') {
    s.rake = a.r;
    const [lo, hi] = offRange(def, a.r);
    s.off = Math.min(hi, Math.max(lo, s.off));
    if (!def.flip) s.flipped = false;
    ev.push({ type: 'tool', i: a.r });
    return { s, ev, counted: false };
  }
  if (a.t === 'shift') {
    const [lo, hi] = offRange(def, s.rake);
    const o = Math.min(hi, Math.max(lo, s.off + a.d));
    if (o === s.off) ev.push({ type: 'bump' });
    else ev.push({ type: 'shift', d: a.d });
    s.off = o;
    return { s, ev, counted: false };
  }
  if (a.t === 'flip') {
    if (!def.flip) return { s, ev: [{ type: 'bump' }], counted: false };
    s.flipped = !s.flipped;
    ev.push({ type: 'flip' });
    return { s, ev, counted: false };
  }
  if (a.t === 'pass') {
    s.rake = a.r;
    s.off = a.off;
    s.flipped = a.flipped;
  }
  doPass(def, s, s.rake, s.off, s.flipped, ev);
  return { s, ev, counted: true };
}

export function waferOpen(_def: WaferDef, s: WaferState): boolean {
  return s.set.every(Boolean);
}

/** Every distinct pass this lock allows. */
export function allPasses(def: WaferDef): { r: number; off: number; flipped: boolean }[] {
  const out: { r: number; off: number; flipped: boolean }[] = [];
  const seen = new Set<string>();
  def.rakes.forEach((_, r) => {
    const [lo, hi] = offRange(def, r);
    for (const flipped of def.flip ? [false, true] : [false]) {
      for (let off = lo; off <= hi; off++) {
        const k = teethUnder(def, r, off, flipped).join(',');
        if (seen.has(k) || /^(0,)*0$/.test(k)) continue;
        seen.add(k);
        out.push({ r, off, flipped });
      }
    }
  });
  return out;
}

/** Breadth-first search over which wafers are set: the shortest list of passes. */
export function solveWafer(def: WaferDef, s0: WaferState): WaferAction[] | null {
  const n = def.targets.length;
  const passes = allPasses(def);
  const full = (1 << n) - 1;
  const mask0 = s0.set.reduce((m, v, i) => (v ? m | (1 << i) : m), 0);
  const prev = new Map<number, { from: number; p: number }>();
  prev.set(mask0, { from: -1, p: -1 });
  let frontier = [mask0];
  const effects = passes.map((p) => teethUnder(def, p.r, p.off, p.flipped));
  while (frontier.length && !prev.has(full)) {
    const next: number[] = [];
    for (const m of frontier) {
      effects.forEach((t, pi) => {
        let nm = m;
        for (let i = 0; i < n; i++) {
          const on = (m >> i) & 1;
          if (on && t[i] > def.targets[i]) nm &= ~(1 << i);
          else if (!on && t[i] === def.targets[i] && t[i] > 0) nm |= 1 << i;
        }
        if (!prev.has(nm)) {
          prev.set(nm, { from: m, p: pi });
          next.push(nm);
        }
      });
    }
    frontier = next;
  }
  if (!prev.has(full)) return null;
  const out: WaferAction[] = [];
  let m = full;
  while (m !== mask0) {
    const e = prev.get(m)!;
    const p = passes[e.p];
    out.unshift({ t: 'pass', r: p.r, off: p.off, flipped: p.flipped });
    m = e.from;
  }
  return out;
}
