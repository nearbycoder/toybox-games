// Nonogram logic: clues, a line solver, full line-logic propagation and a
// uniqueness counter. Shared by the game (hints, checks) and the puzzle tools.

export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;
export type Cell = typeof UNKNOWN | typeof FILLED | typeof EMPTY;

/** Run lengths of filled cells in a line. An empty line has the clue [0]. */
export function lineClue(line: ArrayLike<boolean | number>): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === true || line[i] === FILLED) run++;
    else if (run) {
      out.push(run);
      run = 0;
    }
  }
  if (run) out.push(run);
  return out.length ? out : [0];
}

export interface Clues {
  rows: number[][];
  cols: number[][];
}

/** solution[r][c] is true when the cell is filled. */
export function cluesFor(solution: boolean[][]): Clues {
  const h = solution.length;
  const w = solution[0].length;
  const rows = solution.map((row) => lineClue(row));
  const cols: number[][] = [];
  for (let c = 0; c < w; c++) {
    const col: boolean[] = [];
    for (let r = 0; r < h; r++) col.push(solution[r][c]);
    cols.push(lineClue(col));
  }
  return { rows, cols };
}

/**
 * Deduce everything line logic can about one line.
 * Returns the updated line, or null when the line contradicts its clue.
 */
export function solveLine(cells: ArrayLike<number>, clue: number[]): Uint8Array | null {
  const n = cells.length;
  const blocks = clue.length === 1 && clue[0] === 0 ? [] : clue;
  const k = blocks.length;
  // emptyBefore[i] = number of cells in [0, i) known EMPTY (blocks can't cover them).
  const emptyBefore = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) emptyBefore[i + 1] = emptyBefore[i] + (cells[i] === EMPTY ? 1 : 0);
  const canFillRange = (a: number, b: number) => emptyBefore[b] - emptyBefore[a] === 0;
  const canEmpty = (i: number) => cells[i] !== FILLED;

  // f[j*(n+2)+i]: cells [i, n) can hold blocks j..k-1. i may be n or n+1 (past the end).
  const W = n + 2;
  const f = new Uint8Array((k + 1) * W);
  for (let j = k; j >= 0; j--) {
    f[j * W + n + 1] = j === k ? 1 : 0;
    f[j * W + n] = j === k ? 1 : 0;
    for (let i = n - 1; i >= 0; i--) {
      let ok = false;
      if (canEmpty(i) && f[j * W + i + 1]) ok = true;
      if (!ok && j < k) {
        const c = blocks[j];
        const end = i + c;
        if (end <= n && canFillRange(i, end)) {
          if (end === n) ok = j + 1 === k;
          else ok = canEmpty(end) && f[(j + 1) * W + end + 1] === 1;
        }
      }
      f[j * W + i] = ok ? 1 : 0;
    }
  }
  if (!f[0]) return null;

  const mayFill = new Uint8Array(n);
  const mayEmpty = new Uint8Array(n);
  const reach = new Uint8Array((k + 1) * W);
  reach[0] = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= k; j++) {
      if (!reach[j * W + i] || !f[j * W + i]) continue;
      if (canEmpty(i) && f[j * W + i + 1]) {
        mayEmpty[i] = 1;
        reach[j * W + i + 1] = 1;
      }
      if (j < k) {
        const c = blocks[j];
        const end = i + c;
        if (end > n || !canFillRange(i, end)) continue;
        if (end === n) {
          if (j + 1 !== k) continue;
          for (let t = i; t < end; t++) mayFill[t] = 1;
        } else if (canEmpty(end) && f[(j + 1) * W + end + 1]) {
          for (let t = i; t < end; t++) mayFill[t] = 1;
          mayEmpty[end] = 1;
          reach[(j + 1) * W + end + 1] = 1;
        }
      }
    }
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (mayFill[i] && mayEmpty[i]) out[i] = UNKNOWN;
    else if (mayFill[i]) out[i] = FILLED;
    else if (mayEmpty[i]) out[i] = EMPTY;
    else return null;
  }
  return out;
}

export interface SolveResult {
  /** Every cell decided by line logic alone. */
  solved: boolean;
  contradiction: boolean;
  grid: Uint8Array; // row-major, h*w
  /** Full sweeps over all lines that changed something: a rough difficulty measure. */
  rounds: number;
  /** Line-solver calls that changed at least one cell. */
  steps: number;
}

/** Propagate line logic over the whole grid until nothing changes. */
export function propagate(clues: Clues, start?: Uint8Array): SolveResult {
  const h = clues.rows.length;
  const w = clues.cols.length;
  const grid = start ? start.slice() : new Uint8Array(w * h);
  let rounds = 0;
  let steps = 0;
  const rowDirty = new Uint8Array(h).fill(1);
  const colDirty = new Uint8Array(w).fill(1);
  let changed = true;
  while (changed) {
    changed = false;
    let roundChanged = false;
    for (let r = 0; r < h; r++) {
      if (!rowDirty[r]) continue;
      rowDirty[r] = 0;
      const line = grid.subarray(r * w, r * w + w);
      const res = solveLine(line, clues.rows[r]);
      if (!res) return { solved: false, contradiction: true, grid, rounds, steps };
      let any = false;
      for (let c = 0; c < w; c++) {
        if (res[c] !== line[c]) {
          grid[r * w + c] = res[c];
          colDirty[c] = 1;
          any = true;
        }
      }
      if (any) {
        steps++;
        roundChanged = true;
      }
    }
    const col = new Uint8Array(h);
    for (let c = 0; c < w; c++) {
      if (!colDirty[c]) continue;
      colDirty[c] = 0;
      for (let r = 0; r < h; r++) col[r] = grid[r * w + c];
      const res = solveLine(col, clues.cols[c]);
      if (!res) return { solved: false, contradiction: true, grid, rounds, steps };
      let any = false;
      for (let r = 0; r < h; r++) {
        if (res[r] !== col[r]) {
          grid[r * w + c] = res[r];
          rowDirty[r] = 1;
          any = true;
        }
      }
      if (any) {
        steps++;
        roundChanged = true;
      }
    }
    if (roundChanged) {
      rounds++;
      changed = true;
    }
  }
  const solved = !grid.includes(UNKNOWN);
  return { solved, contradiction: false, grid, rounds, steps };
}

/** Count solutions up to `limit` with propagation plus backtracking. */
export function countSolutions(clues: Clues, limit = 2, start?: Uint8Array): number {
  const res = propagate(clues, start);
  if (res.contradiction) return 0;
  if (res.solved) return 1;
  const idx = res.grid.indexOf(UNKNOWN);
  let total = 0;
  for (const v of [FILLED, EMPTY]) {
    const next = res.grid.slice();
    next[idx] = v;
    total += countSolutions(clues, limit - total, next);
    if (total >= limit) return total;
  }
  return total;
}

/** True when the line's filled cells exactly match its clue (unknown and X count as empty). */
export function lineMatches(cells: ArrayLike<number>, clue: number[]): boolean {
  const got = lineClue(Array.from(cells, (v) => v === FILLED));
  if (got.length !== clue.length) return false;
  for (let i = 0; i < got.length; i++) if (got[i] !== clue[i]) return false;
  return true;
}

/**
 * Which clue runs the player has visibly finished: runs read from either end
 * of the line, each closed off by an X or the edge, with the right length.
 * Lets the clue numbers grey out one by one.
 */
export function settledRuns(cells: ArrayLike<number>, clue: number[]): boolean[] {
  const k = clue.length;
  const done = new Array<boolean>(k).fill(false);
  if (k === 1 && clue[0] === 0) return done;
  const n = cells.length;
  let i = 0;
  let j = 0;
  while (i < n && j < k) {
    if (cells[i] === EMPTY) {
      i++;
      continue;
    }
    if (cells[i] !== FILLED) break;
    let e = i;
    while (e < n && cells[e] === FILLED) e++;
    if ((e < n && cells[e] !== EMPTY) || e - i !== clue[j]) break;
    done[j++] = true;
    i = e;
  }
  let a = n - 1;
  let b = k - 1;
  while (a >= 0 && b >= 0 && !done[b]) {
    if (cells[a] === EMPTY) {
      a--;
      continue;
    }
    if (cells[a] !== FILLED) break;
    let s = a;
    while (s >= 0 && cells[s] === FILLED) s--;
    if ((s >= 0 && cells[s] !== EMPTY) || a - s !== clue[b]) break;
    done[b--] = true;
    a = s;
  }
  return done;
}
