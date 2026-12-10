import { UNKNOWN, FILLED, EMPTY, lineMatches } from './logic/nonogram';
import { findStep, type Step } from './logic/step';
import type { Puzzle } from './catalog';

export { UNKNOWN, FILLED, EMPTY };

export interface Change {
  i: number;
  prev: number;
  next: number;
}

export interface StrokeResult {
  changes: Change[];
  rowsDone: number[];
  colsDone: number[];
  rowsUndone: number[];
  colsUndone: number[];
}

/** The player's board: cells, undo history and which lines match their clues. */
export class BoardState {
  readonly w: number;
  readonly h: number;
  readonly cells: Uint8Array;
  readonly rowDone: boolean[];
  readonly colDone: boolean[];
  private history: Change[][] = [];

  constructor(readonly puzzle: Puzzle, saved?: string) {
    this.w = puzzle.w;
    this.h = puzzle.h;
    this.cells = new Uint8Array(this.w * this.h);
    if (saved && saved.length === this.cells.length) {
      for (let i = 0; i < saved.length; i++) {
        const v = saved.charCodeAt(i) - 48;
        this.cells[i] = v === FILLED || v === EMPTY ? v : UNKNOWN;
      }
    }
    this.rowDone = Array.from({ length: this.h }, (_, r) => this.rowMatches(r));
    this.colDone = Array.from({ length: this.w }, (_, c) => this.colMatches(c));
  }

  get(r: number, c: number): number {
    return this.cells[r * this.w + c];
  }

  row(r: number): Uint8Array {
    return this.cells.subarray(r * this.w, r * this.w + this.w);
  }
  col(c: number): Uint8Array {
    const out = new Uint8Array(this.h);
    for (let r = 0; r < this.h; r++) out[r] = this.cells[r * this.w + c];
    return out;
  }
  rowMatches(r: number) {
    return lineMatches(this.row(r), this.puzzle.clues.rows[r]);
  }
  colMatches(c: number) {
    return lineMatches(this.col(c), this.puzzle.clues.cols[c]);
  }

  /** Apply a set of cell changes as one undoable step. */
  apply(sets: { r: number; c: number; v: number }[], record = true): StrokeResult {
    const changes: Change[] = [];
    for (const s of sets) {
      const i = s.r * this.w + s.c;
      if (this.cells[i] === s.v) continue;
      changes.push({ i, prev: this.cells[i], next: s.v });
      this.cells[i] = s.v;
    }
    if (record && changes.length) this.history.push(changes);
    if (this.history.length > 200) this.history.shift();
    return this.refresh(changes);
  }

  /** Extend the last recorded step (a drag stroke in progress). */
  extendLast(sets: { r: number; c: number; v: number }[]): StrokeResult {
    const res = this.apply(sets, false);
    if (res.changes.length) {
      const last = this.history[this.history.length - 1];
      if (last) last.push(...res.changes);
      else this.history.push(res.changes);
    }
    return res;
  }

  beginStroke() {
    this.history.push([]);
  }
  endStroke() {
    if (this.history.length && this.history[this.history.length - 1].length === 0) this.history.pop();
  }

  /** Undo history, kept in memory when the player leaves and comes back. */
  exportHistory(): Change[][] {
    return this.history.filter((s) => s.length).map((s) => s.map((c) => ({ ...c })));
  }
  importHistory(h: Change[][]) {
    this.history = h.map((s) => s.map((c) => ({ ...c })));
  }

  /** The next teachable line deduction, or null. */
  nextStep(): Step | null {
    return findStep(this.w, this.h, this.cells, this.puzzle.solution, this.puzzle.clues);
  }

  canUndo() {
    return this.history.some((h) => h.length > 0);
  }

  undo(): StrokeResult | null {
    let step = this.history.pop();
    while (step && step.length === 0) step = this.history.pop();
    if (!step) return null;
    const changes: Change[] = [];
    for (let k = step.length - 1; k >= 0; k--) {
      const ch = step[k];
      changes.push({ i: ch.i, prev: this.cells[ch.i], next: ch.prev });
      this.cells[ch.i] = ch.prev;
    }
    return this.refresh(changes);
  }

  private refresh(changes: Change[]): StrokeResult {
    const rows = new Set<number>();
    const cols = new Set<number>();
    for (const ch of changes) {
      rows.add(Math.floor(ch.i / this.w));
      cols.add(ch.i % this.w);
    }
    const res: StrokeResult = { changes, rowsDone: [], colsDone: [], rowsUndone: [], colsUndone: [] };
    for (const r of rows) {
      const m = this.rowMatches(r);
      if (m !== this.rowDone[r]) (m ? res.rowsDone : res.rowsUndone).push(r);
      this.rowDone[r] = m;
    }
    for (const c of cols) {
      const m = this.colMatches(c);
      if (m !== this.colDone[c]) (m ? res.colsDone : res.colsUndone).push(c);
      this.colDone[c] = m;
    }
    return res;
  }

  isSolved(): boolean {
    return this.rowDone.every(Boolean) && this.colDone.every(Boolean);
  }

  encode(): string {
    let s = '';
    for (let i = 0; i < this.cells.length; i++) s += String.fromCharCode(48 + this.cells[i]);
    return s;
  }

  isBlank(): boolean {
    return !this.cells.some((v) => v !== UNKNOWN);
  }

  /** Filled where the answer is empty, or X where the answer is filled. */
  mistakes(): number[] {
    const out: number[] = [];
    const sol = this.puzzle.solution;
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] === FILLED && !sol[i]) out.push(i);
      else if (this.cells[i] === EMPTY && sol[i]) out.push(i);
    }
    return out;
  }

  /** The unfinished line with the most cells still to fix: what a hint reveals. */
  hintLine(): { kind: 'row' | 'col'; index: number; sets: { r: number; c: number; v: number }[] } | null {
    const sol = this.puzzle.solution;
    let best: { kind: 'row' | 'col'; index: number; wrong: number } | null = null;
    const consider = (kind: 'row' | 'col', index: number, idxs: number[]) => {
      let wrong = 0;
      for (const i of idxs) {
        const want = sol[i] ? FILLED : EMPTY;
        if (this.cells[i] !== want) wrong++;
      }
      if (wrong > 0 && (!best || wrong > best.wrong)) best = { kind, index, wrong };
    };
    for (let r = 0; r < this.h; r++) consider('row', r, Array.from({ length: this.w }, (_, c) => r * this.w + c));
    for (let c = 0; c < this.w; c++) consider('col', c, Array.from({ length: this.h }, (_, r) => r * this.w + c));
    if (!best) return null;
    const b = best as { kind: 'row' | 'col'; index: number };
    const sets: { r: number; c: number; v: number }[] = [];
    if (b.kind === 'row') for (let c = 0; c < this.w; c++) sets.push({ r: b.index, c, v: sol[b.index * this.w + c] ? FILLED : EMPTY });
    else for (let r = 0; r < this.h; r++) sets.push({ r, c: b.index, v: sol[r * this.w + b.index] ? FILLED : EMPTY });
    return { kind: b.kind, index: b.index, sets };
  }
}
