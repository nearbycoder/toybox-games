// Brick-tower puzzles: an n x n Latin square of heights 1..n with edge clues
// that count the towers visible from that side. Generation, a deduction-only
// solver (no guessing, so a solved result is the unique answer) and grading.
import { Rng } from './rng';

export type Level = 'easy' | 'medium' | 'hard';
export type Side = 'top' | 'bottom' | 'left' | 'right';

export interface Clues {
  /** Seen from above, per column (0 = no clue). */
  top: number[];
  bottom: number[];
  /** Seen from the left, per row. */
  left: number[];
  right: number[];
}

export interface Puzzle {
  key: string;
  n: number;
  level: Level;
  solution: number[];
  clues: Clues;
  /** Cell indices placed from the start (tutorial only, so far). */
  givens: number[];
}

/** A row or column, with the clue at its start and at its end. */
export interface Line {
  kind: 'row' | 'col';
  index: number;
  cells: number[];
  startSide: Side;
  endSide: Side;
}

const lineCache = new Map<number, Line[]>();
export function linesFor(n: number): Line[] {
  let ls = lineCache.get(n);
  if (ls) return ls;
  ls = [];
  for (let r = 0; r < n; r++) ls.push({ kind: 'row', index: r, cells: Array.from({ length: n }, (_, c) => r * n + c), startSide: 'left', endSide: 'right' });
  for (let c = 0; c < n; c++) ls.push({ kind: 'col', index: c, cells: Array.from({ length: n }, (_, r) => r * n + c), startSide: 'top', endSide: 'bottom' });
  lineCache.set(n, ls);
  return ls;
}

export function clueAt(cl: Clues, side: Side, i: number): number {
  return cl[side][i] ?? 0;
}

/** Towers visible when looking along `hs` from index 0 (0 = empty cell, skipped). */
export function visibleCount(hs: ArrayLike<number>): number {
  let max = 0;
  let n = 0;
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    if (h > max) {
      max = h;
      n++;
    }
  }
  return n;
}

/** Which positions are visible from index 0 (empty cells never). */
export function visibleMask(hs: ArrayLike<number>): boolean[] {
  let max = 0;
  const out: boolean[] = [];
  for (let i = 0; i < hs.length; i++) {
    const h = hs[i];
    if (h > max) {
      max = h;
      out.push(true);
    } else out.push(false);
  }
  return out;
}

// ---------- permutations ----------

interface PermSet {
  n: number;
  count: number;
  /** count * n heights. */
  vals: Uint8Array;
  visL: Uint8Array;
  visR: Uint8Array;
}
const permCache = new Map<number, PermSet>();
export function perms(n: number): PermSet {
  let p = permCache.get(n);
  if (p) return p;
  const list: number[][] = [];
  const a = Array.from({ length: n }, (_, i) => i + 1);
  const rec = (k: number) => {
    if (k === n) {
      list.push(a.slice());
      return;
    }
    for (let i = k; i < n; i++) {
      [a[k], a[i]] = [a[i], a[k]];
      rec(k + 1);
      [a[k], a[i]] = [a[i], a[k]];
    }
  };
  rec(0);
  const vals = new Uint8Array(list.length * n);
  const visL = new Uint8Array(list.length);
  const visR = new Uint8Array(list.length);
  list.forEach((q, i) => {
    vals.set(q, i * n);
    visL[i] = visibleCount(q);
    visR[i] = visibleCount(q.slice().reverse());
  });
  p = { n, count: list.length, vals, visL, visR };
  permCache.set(n, p);
  return p;
}

// ---------- candidates ----------

export const bit = (v: number) => 1 << v;
export const fullMask = (n: number) => ((1 << (n + 1)) - 1) & ~1;
export function single(m: number): number {
  if (m === 0 || m & (m - 1)) return 0;
  return 31 - Math.clz32(m);
}
export function popcount(m: number): number {
  let c = 0;
  while (m) {
    m &= m - 1;
    c++;
  }
  return c;
}

/** The clue-bound rule: with clue c, the tower d cells in is at most n-c+1+d. */
export function boundMask(n: number, clue: number, d: number): number {
  if (!clue) return fullMask(n);
  if (clue === 1 && d === 0) return bit(n);
  const max = Math.min(n, n - clue + 1 + d);
  return fullMask(max) & fullMask(n);
}

export interface SolveResult {
  solved: boolean;
  contradiction: boolean;
  cand: number[];
  /** Passes of whole-line reasoning that were needed. */
  lineSteps: number;
  /** Total propagation rounds. */
  rounds: number;
}

/**
 * Deduction only. Easy: clue bounds, naked and hidden singles. Medium/hard add
 * whole-line reasoning (every arrangement of a line that fits its clues and
 * the current candidates). Never branches.
 */
export function solve(n: number, clues: Clues, level: Level, fixed: Map<number, number> | number[] = new Map()): SolveResult {
  const cand = new Array<number>(n * n).fill(fullMask(n));
  const lines = linesFor(n);
  const entries: [number, number][] = Array.isArray(fixed) ? fixed.map((v, i) => [i, v] as [number, number]).filter(([, v]) => v > 0) : [...fixed.entries()];
  for (const [i, v] of entries) cand[i] = bit(v);
  // Clue bounds, applied once (they don't change).
  for (const ln of lines) {
    const cs = clues[ln.startSide][ln.index];
    const ce = clues[ln.endSide][ln.index];
    for (let d = 0; d < n; d++) {
      cand[ln.cells[d]] &= boundMask(n, cs, d);
      cand[ln.cells[n - 1 - d]] &= boundMask(n, ce, d);
    }
  }
  let lineSteps = 0;
  let rounds = 0;
  const res = (): SolveResult => {
    const contradiction = cand.some((m) => m === 0);
    return { solved: !contradiction && cand.every((m) => single(m) > 0), contradiction, cand, lineSteps, rounds };
  };
  for (;;) {
    rounds++;
    if (rounds > 400) break;
    if (cand.some((m) => m === 0)) return res();
    if (easyPass(n, cand, lines)) continue;
    if (level === 'easy') break;
    if (linePass(n, cand, clues, lines)) {
      lineSteps++;
      continue;
    }
    break;
  }
  return res();
}

/** Latin elimination, naked singles, hidden singles. True when anything changed. */
function easyPass(n: number, cand: number[], lines: Line[]): boolean {
  let changed = false;
  for (const ln of lines) {
    // Eliminate decided values from peers.
    for (const i of ln.cells) {
      const v = single(cand[i]);
      if (!v) continue;
      for (const j of ln.cells) {
        if (j !== i && cand[j] & bit(v)) {
          cand[j] &= ~bit(v);
          changed = true;
        }
      }
    }
    // Hidden singles.
    for (let v = 1; v <= n; v++) {
      let where = -1;
      let cnt = 0;
      for (const i of ln.cells) {
        if (cand[i] & bit(v)) {
          cnt++;
          where = i;
        }
      }
      if (cnt === 1 && cand[where] !== bit(v)) {
        cand[where] = bit(v);
        changed = true;
      }
    }
  }
  return changed;
}

/** Arrangements of one line that fit its clues and candidates. */
export function lineOptions(n: number, cand: number[], ln: Line, cs: number, ce: number): { union: number[]; count: number } {
  const P = perms(n);
  const union = new Array<number>(n).fill(0);
  let count = 0;
  for (let p = 0; p < P.count; p++) {
    if (cs && P.visL[p] !== cs) continue;
    if (ce && P.visR[p] !== ce) continue;
    const base = p * n;
    let ok = true;
    for (let k = 0; k < n; k++) {
      if (!(cand[ln.cells[k]] & bit(P.vals[base + k]))) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    count++;
    for (let k = 0; k < n; k++) union[k] |= bit(P.vals[base + k]);
  }
  return { union, count };
}

function linePass(n: number, cand: number[], clues: Clues, lines: Line[]): boolean {
  let changed = false;
  for (const ln of lines) {
    const { union } = lineOptions(n, cand, ln, clues[ln.startSide][ln.index], clues[ln.endSide][ln.index]);
    for (let k = 0; k < n; k++) {
      const i = ln.cells[k];
      const m = cand[i] & union[k];
      if (m !== cand[i]) {
        cand[i] = m;
        changed = true;
      }
    }
  }
  return changed;
}

// ---------- generation ----------

/**
 * Random Latin square, row by row: each row is a random permutation that
 * clashes with no column so far. A Latin rectangle can always be completed
 * (Hall's theorem), so this never dead-ends.
 */
export function randomLatin(n: number, rng: Rng): number[] {
  const P = perms(n);
  const g = new Array<number>(n * n).fill(0);
  const colUsed = new Array<number>(n).fill(0);
  const order = Array.from({ length: P.count }, (_, i) => i);
  for (let r = 0; r < n; r++) {
    rng.shuffle(order);
    let pick = -1;
    for (const p of order) {
      let ok = true;
      for (let c = 0; c < n; c++) {
        if (colUsed[c] & bit(P.vals[p * n + c])) {
          ok = false;
          break;
        }
      }
      if (ok) {
        pick = p;
        break;
      }
    }
    for (let c = 0; c < n; c++) {
      const v = P.vals[pick * n + c];
      g[r * n + c] = v;
      colUsed[c] |= bit(v);
    }
  }
  return g;
}

export function cluesOf(n: number, sol: number[]): Clues {
  const row = (r: number) => sol.slice(r * n, r * n + n);
  const col = (c: number) => Array.from({ length: n }, (_, r) => sol[r * n + c]);
  return {
    top: Array.from({ length: n }, (_, c) => visibleCount(col(c))),
    bottom: Array.from({ length: n }, (_, c) => visibleCount(col(c).reverse())),
    left: Array.from({ length: n }, (_, r) => visibleCount(row(r))),
    right: Array.from({ length: n }, (_, r) => visibleCount(row(r).reverse())),
  };
}

const SIDES: Side[] = ['top', 'right', 'bottom', 'left'];

/** Target shape per level: how much whole-line reasoning a puzzle must need. */
function gradeOk(level: Level, r: SolveResult, n: number): boolean {
  if (level === 'easy') return true;
  if (level === 'medium') return r.lineSteps >= 1 && r.lineSteps <= 4;
  return r.lineSteps >= 2 || n < 6;
}

export function clueCount(cl: Clues): number {
  return SIDES.reduce((a, s) => a + cl[s].filter((x) => x > 0).length, 0);
}

/**
 * Deterministic: the same key, size and level always give the same puzzle.
 * Clues are removed in seeded order while the puzzle stays solvable by
 * deduction at the target level, so every result has exactly one answer.
 */
export function generate(key: string, n: number, level: Level): Puzzle {
  let fallback: Puzzle | null = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const rng = new Rng(`${key}#${attempt}`);
    const sol = randomLatin(n, rng);
    const clues = cluesOf(n, sol);
    if (!solve(n, clues, level).solved) continue;
    const slots: [Side, number][] = [];
    for (const s of SIDES) for (let i = 0; i < n; i++) slots.push([s, i]);
    rng.shuffle(slots);
    // Keep a few more clues on small easy boards, so they read friendly.
    const minClues = level === 'easy' ? Math.ceil(n * 1.5) : 0;
    for (const [s, i] of slots) {
      if (clueCount(clues) <= minClues) break;
      const keep = clues[s][i];
      clues[s][i] = 0;
      if (!solve(n, clues, level).solved) clues[s][i] = keep;
    }
    const r = solve(n, clues, level);
    if (!r.solved) continue;
    const p: Puzzle = { key, n, level, solution: sol, clues, givens: [] };
    if (gradeOk(level, r, n)) return p;
    fallback ??= p;
  }
  if (fallback) return fallback;
  // Keep looking for any square whose full clue ring solves at this level.
  for (let k = 0; ; k++) {
    const sol = randomLatin(n, new Rng(`${key}#last${k}`));
    const clues = cluesOf(n, sol);
    if (solve(n, clues, level).solved) return { key, n, level, solution: sol, clues, givens: [] };
  }
}

/** The 3x3 lesson board: two towers stand, six clues. */
export function tutorialPuzzle(): Puzzle {
  // Row 0: 2 3 1   Row 1: 3 1 2   Row 2: 1 2 3
  // Step 1 fills the 1 in row 0 (one of each height); its right clue (2)
  // shows the 3 hiding the 2. Row 2's left clue (3) means 1, 2, 3.
  const solution = [2, 3, 1, 3, 1, 2, 1, 2, 3];
  // Row 0 has a 2 at both ends: the paired-clue step (the 3 stands in the middle).
  const clues: Clues = { top: [0, 0, 0], bottom: [0, 0, 0], left: [2, 0, 3], right: [2, 0, 0] };
  return { key: 'lesson', n: 3, level: 'easy', solution, clues, givens: [0, 1, 4] };
}
