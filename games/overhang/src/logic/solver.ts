// Exact solver for Overhang boards.
//
// It fills cells in scan order (bottom row first, left to right). The first
// empty cell must be the bottom-left corner of the next piece, and every cell
// before it is already filled, so the grip check against the row below is
// exact the moment a piece is tried. A memo keyed on the frontier (the next
// cells' occupancy, the studs of the previous W cells and the tray left)
// makes counting fast enough to run on every level, and at runtime for hints.
import type { Board, Level, PieceType } from './model.ts';

export interface Step {
  type: PieceType;
  x: number;
  y: number;
}

export interface SolveOpts {
  /** Stop counting at this many solutions. */
  cap?: number;
  /** Treat every piece as supported (for measuring how much the grip rule matters). */
  ignoreGrip?: boolean;
}

export class Solver {
  private readonly W: number;
  private readonly H: number;
  private readonly N: number;
  private readonly free: Uint8Array;
  private readonly stud: Uint8Array;
  private readonly ground: Uint8Array;
  private readonly types: PieceType[];
  private readonly counts: number[];
  private readonly win: number;
  private memo = new Map<string, number>();
  private cap = Infinity;
  private ignoreGrip = false;
  nodes = 0;

  constructor(level: Level, board?: Board) {
    const { W, H } = level;
    this.W = W;
    this.H = H;
    this.N = W * H;
    this.free = new Uint8Array(this.N);
    this.stud = new Uint8Array(this.N);
    this.ground = level.ground;
    this.types = level.tray.map((s) => s.type);
    this.counts = board ? board.remaining() : level.tray.map((s) => s.count);
    let maxH = 1;
    for (const t of this.types) maxH = Math.max(maxH, t.h);
    this.win = W * maxH;
    for (let i = 0; i < this.N; i++) {
      if (!level.inside[i]) continue;
      this.free[i] = 1;
    }
    // Anchors and placed pieces are fixed.
    const fixed = board ? [...board.pieces.values()] : level.anchors.map((a) => ({ type: { key: 'a', w: a.w, h: 1, tile: false }, x: a.x, y: a.y }));
    for (const p of fixed) {
      for (let dy = 0; dy < p.type.h; dy++)
        for (let dx = 0; dx < p.type.w; dx++) {
          const i = (p.y + dy) * W + p.x + dx;
          this.free[i] = 0;
          this.stud[i] = p.type.tile ? 0 : 1;
        }
    }
  }

  /** Number of ways to finish the board (distinct placements), up to `cap`. */
  count(opts: SolveOpts = {}): number {
    this.cap = opts.cap ?? 1e12;
    this.ignoreGrip = !!opts.ignoreGrip;
    this.memo.clear();
    this.nodes = 0;
    return this.rec(0);
  }

  /** One way to finish the board, in scan order, or null. */
  solve(opts: SolveOpts = {}): Step[] | null {
    this.cap = 1;
    this.ignoreGrip = !!opts.ignoreGrip;
    this.memo.clear();
    this.nodes = 0;
    const out: Step[] = [];
    return this.walk(0, out) ? out : null;
  }

  private key(i: number): string {
    let k = `${i}|${this.counts.join(',')}|`;
    const end = Math.min(this.N, i + this.win);
    for (let j = i; j < end; j++) k += this.free[j];
    k += '|';
    for (let j = Math.max(0, i - this.W); j < i; j++) k += this.stud[j];
    return k;
  }

  private canPut(t: PieceType, x: number, y: number): boolean {
    const { W, H } = this;
    if (x + t.w > W || y + t.h > H) return false;
    for (let dy = 0; dy < t.h; dy++)
      for (let dx = 0; dx < t.w; dx++) if (!this.free[(y + dy) * W + x + dx]) return false;
    if (this.ignoreGrip) return true;
    for (let dx = 0; dx < t.w; dx++) {
      if (y === 0 ? this.ground[x + dx] : this.stud[(y - 1) * W + x + dx]) return true;
    }
    return false;
  }

  private set(t: PieceType, x: number, y: number, on: boolean) {
    const { W } = this;
    for (let dy = 0; dy < t.h; dy++)
      for (let dx = 0; dx < t.w; dx++) {
        const i = (y + dy) * W + x + dx;
        this.free[i] = on ? 0 : 1;
        this.stud[i] = on && !t.tile ? 1 : 0;
      }
  }

  private rec(i: number): number {
    while (i < this.N && !this.free[i]) i++;
    if (i >= this.N) return 1;
    const k = this.key(i);
    const hit = this.memo.get(k);
    if (hit != null) return hit;
    this.nodes++;
    const x = i % this.W;
    const y = (i / this.W) | 0;
    let total = 0;
    for (let t = 0; t < this.types.length && total < this.cap; t++) {
      if (!this.counts[t]) continue;
      const pt = this.types[t];
      if (!this.canPut(pt, x, y)) continue;
      this.set(pt, x, y, true);
      this.counts[t]--;
      total += this.rec(i + 1);
      this.counts[t]++;
      this.set(pt, x, y, false);
    }
    this.memo.set(k, total);
    return total;
  }

  private walk(i: number, out: Step[]): boolean {
    while (i < this.N && !this.free[i]) i++;
    if (i >= this.N) return true;
    const k = this.key(i);
    if (this.memo.get(k) === 0) return false;
    this.nodes++;
    const x = i % this.W;
    const y = (i / this.W) | 0;
    for (let t = 0; t < this.types.length; t++) {
      if (!this.counts[t]) continue;
      const pt = this.types[t];
      if (!this.canPut(pt, x, y)) continue;
      this.set(pt, x, y, true);
      this.counts[t]--;
      out.push({ type: pt, x, y });
      const ok = this.walk(i + 1, out);
      this.counts[t]++;
      this.set(pt, x, y, false);
      if (ok) return true;
      out.pop();
    }
    this.memo.set(k, 0);
    return false;
  }
}
