// Lever lock. A stump on the bolt sits inside a window cut through every
// lever. Levers slide up and down; the bolt slides left and right. Any move is
// allowed only while the stump stays inside every lever's window, so the
// windows together form a set of overlapping mazes. The lock opens when the
// stump reaches the far end (bolt fully withdrawn).
// Window rows: row r is where the stump sits when that lever is lifted r steps.

import type { Ev, Step } from './types.ts';

export interface LeverDef {
  family: 'lever';
  /** Per lever, rows of '.' (open) and '#' (solid); all the same size. */
  windows: string[][];
}

export interface LeverState {
  x: number;
  h: number[];
  sel: number;
}

export type LeverAction =
  | { t: 'bolt'; d: number }
  | { t: 'lever'; k: number; d: number }
  | { t: 'sel'; k: number };

export const leverW = (def: LeverDef) => def.windows[0][0].length;
export const leverH = (def: LeverDef) => def.windows[0].length;

export function openCell(def: LeverDef, k: number, x: number, r: number): boolean {
  const w = def.windows[k];
  return r >= 0 && r < w.length && x >= 0 && x < w[r].length && w[r][x] === '.';
}

export function initLever(def: LeverDef): LeverState {
  return { x: 0, h: def.windows.map(() => 0), sel: 0 };
}

/** Lever indexes whose window blocks the stump at (x, their height). */
export function blockers(def: LeverDef, s: LeverState, x: number): number[] {
  return def.windows.map((_, k) => k).filter((k) => !openCell(def, k, x, s.h[k]));
}

export function applyLever(def: LeverDef, s0: LeverState, a: LeverAction): Step<LeverState> {
  const s: LeverState = { x: s0.x, h: [...s0.h], sel: s0.sel };
  const ev: Ev[] = [];
  if (a.t === 'sel') {
    s.sel = Math.max(0, Math.min(def.windows.length - 1, a.k));
    ev.push({ type: 'sel', i: s.sel });
    return { s, ev, counted: false };
  }
  if (a.t === 'bolt') {
    const nx = s.x + a.d;
    if (nx < 0 || nx >= leverW(def)) {
      ev.push({ type: 'boltBlocked', d: a.d, list: [] });
      return { s, ev, counted: false };
    }
    const b = blockers(def, s, nx);
    if (b.length) {
      ev.push({ type: 'boltBlocked', d: a.d, list: b });
      return { s, ev, counted: false };
    }
    s.x = nx;
    ev.push({ type: 'bolt', d: a.d, i: nx });
    if (s.x === leverW(def) - 1) ev.push({ type: 'open' });
    return { s, ev, counted: true };
  }
  const k = a.k;
  s.sel = k;
  const nh = s.h[k] + a.d;
  if (nh < 0 || nh >= leverH(def) || !openCell(def, k, s.x, nh)) {
    ev.push({ type: 'leverBlocked', i: k, d: a.d });
    return { s, ev, counted: false };
  }
  s.h[k] = nh;
  ev.push({ type: 'lever', i: k, d: a.d });
  // A lever that lines its window up with the bolt's path ahead gets a soft tick.
  if (openCell(def, k, s.x + 1, nh)) ev.push({ type: 'gate', i: k });
  return { s, ev, counted: true };
}

export function leverOpen(def: LeverDef, s: LeverState): boolean {
  return s.x === leverW(def) - 1;
}

const keyOf = (s: LeverState) => s.x + ':' + s.h.join(',');

export function leverMoves(def: LeverDef): LeverAction[] {
  const out: LeverAction[] = [
    { t: 'bolt', d: 1 },
    { t: 'bolt', d: -1 },
  ];
  def.windows.forEach((_, k) => out.push({ t: 'lever', k, d: 1 }, { t: 'lever', k, d: -1 }));
  return out;
}

export function solveLever(def: LeverDef, s0: LeverState): LeverAction[] | null {
  const moves = leverMoves(def);
  const prev = new Map<string, { from: string; a: LeverAction; s: LeverState }>();
  const k0 = keyOf(s0);
  prev.set(k0, { from: '', a: moves[0], s: s0 });
  let frontier = [s0];
  let goal: string | null = leverOpen(def, s0) ? k0 : null;
  while (frontier.length && !goal) {
    const next: LeverState[] = [];
    for (const s of frontier) {
      for (const a of moves) {
        const st = applyLever(def, s, a);
        if (!st.counted) continue;
        const k = keyOf(st.s);
        if (prev.has(k)) continue;
        prev.set(k, { from: keyOf(s), a, s: st.s });
        if (leverOpen(def, st.s)) {
          goal = k;
          break;
        }
        next.push(st.s);
      }
      if (goal) break;
    }
    frontier = next;
  }
  if (!goal) return null;
  const out: LeverAction[] = [];
  let k = goal;
  while (k !== k0) {
    const e = prev.get(k)!;
    out.unshift(e.a);
    k = e.from;
  }
  return out;
}
