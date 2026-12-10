// Pin tumbler. Tension is always on, so exactly one unset pin binds: the
// first unset pin in the lock's (hidden) binding order. Lifting the binder
// raises it one step and friction holds it there; at its cut height the gap
// between key pin and driver reaches the shear line and the pin sets.
// Lifting any other unset pin does nothing useful: it springs straight back.
// Lifting a pin that is already set pushes its key pin across the shear line
// (overset) and jams the plug until tension is released, which drops every pin.
// Spool drivers false-set at the shear line: the plug kicks back, and the same
// pin needs one more lift to set. Lifting a different pin first drops the spool.

import type { Ev, Step } from './types.ts';

export interface PinsDef {
  family: 'pins';
  /** Lifts needed per pin, 1..4. */
  cuts: number[];
  /** Binding order: pin indexes, first binds first. */
  order: number[];
  /** Pins with spool drivers. */
  spools?: number[];
}

export interface PinsState {
  h: number[];
  set: boolean[];
  over: boolean[];
  /** Pin in false set, or -1. */
  fs: number;
  pick: number;
}

export type PinsAction = { t: 'lift'; i: number } | { t: 'sel'; i: number } | { t: 'reset' };

export function initPins(def: PinsDef): PinsState {
  const n = def.cuts.length;
  return { h: Array(n).fill(0), set: Array(n).fill(false), over: Array(n).fill(false), fs: -1, pick: 0 };
}

export function binder(def: PinsDef, s: PinsState): number {
  if (s.over.some(Boolean)) return -1;
  for (const i of def.order) if (!s.set[i]) return i;
  return -1;
}

export const isSpool = (def: PinsDef, i: number) => !!def.spools?.includes(i);

export function applyPins(def: PinsDef, s0: PinsState, a: PinsAction): Step<PinsState> {
  const s: PinsState = { h: [...s0.h], set: [...s0.set], over: [...s0.over], fs: s0.fs, pick: s0.pick };
  const ev: Ev[] = [];
  if (a.t === 'sel') {
    s.pick = a.i;
    ev.push({ type: 'pick', i: a.i });
    return { s, ev, counted: false };
  }
  if (a.t === 'reset') {
    const had = s.h.some((v) => v > 0) || s.over.some(Boolean);
    s.h.fill(0);
    s.set.fill(false);
    s.over.fill(false);
    s.fs = -1;
    ev.push({ type: 'reset' });
    return { s, ev, counted: had };
  }
  const i = a.i;
  s.pick = i;
  ev.push({ type: 'pick', i });
  if (s.over.some(Boolean)) {
    ev.push({ type: 'jammed', i });
    return { s, ev, counted: true };
  }
  if (s.fs >= 0 && s.fs !== i) {
    // The plug relaxes out of its false set and the spool falls.
    ev.push({ type: 'spoolDrop', i: s.fs });
    s.h[s.fs] = 0;
    s.fs = -1;
  }
  if (s.set[i]) {
    s.over[i] = true;
    s.set[i] = false;
    ev.push({ type: 'overset', i });
    return { s, ev, counted: true };
  }
  const b = binder(def, s);
  if (i !== b) {
    ev.push({ type: 'spring', i });
    return { s, ev, counted: true };
  }
  if (s.fs === i) {
    s.fs = -1;
    s.set[i] = true;
    ev.push({ type: 'set', i, d: 1 });
  } else {
    s.h[i] += 1;
    if (s.h[i] >= def.cuts[i]) {
      if (isSpool(def, i)) {
        s.fs = i;
        ev.push({ type: 'falseSet', i });
      } else {
        s.set[i] = true;
        ev.push({ type: 'set', i });
      }
    } else ev.push({ type: 'hold', i });
  }
  if (s.set.every(Boolean)) ev.push({ type: 'open' });
  return { s, ev, counted: true };
}

export function pinsOpen(_def: PinsDef, s: PinsState): boolean {
  return s.set.every(Boolean);
}

/** The best next lift, knowing the binding order (the hint's stethoscope). */
export function solvePins(def: PinsDef, s0: PinsState): PinsAction[] {
  let s = s0;
  const out: PinsAction[] = [];
  if (s.over.some(Boolean)) {
    out.push({ t: 'reset' });
    s = applyPins(def, s, { t: 'reset' }).s;
  }
  let guard = 0;
  while (!pinsOpen(def, s) && guard++ < 200) {
    const b = s.fs >= 0 ? s.fs : binder(def, s);
    const a: PinsAction = { t: 'lift', i: b };
    out.push(a);
    s = applyPins(def, s, a).s;
  }
  return out;
}

/** Fewest lifts with perfect knowledge, plus a worst-case allowance for probing. */
export function parPins(def: PinsDef): number {
  const n = def.cuts.length;
  const lifts = def.cuts.reduce((a, b) => a + b, 0) + (def.spools?.length ?? 0);
  return lifts + Math.floor((n * (n - 1)) / 2);
}
