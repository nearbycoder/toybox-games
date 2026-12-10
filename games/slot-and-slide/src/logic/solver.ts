import { NDIR, isOpen, type Puzzle } from './puzzle.ts';

// The state is the set of pieces already in (a bitmask). A path, once
// blocked, stays blocked: pieces only ever get added. So the whole game tree
// is at most 2^n states and the solver checks all of them.

export interface Analysis {
  solvable: boolean;
  /** Distinct finishing orders (direction choices not counted). */
  orders: number;
  /** States a player can reach. */
  reachable: number;
  /** Reachable states that can no longer be finished. */
  deadEnds: number;
  /** Chance a player who picks any piece that fits still finishes. */
  pRandom: number;
  /** Same, for a player who never makes a move that strands a piece at once. */
  pSmart: number;
  /** One finishing order: piece index and direction per step. */
  solution: { piece: number; dir: number }[];
}

export class Solver {
  readonly n: number;
  readonly full: number;
  readonly keyBit: number;
  private memo: Int8Array;
  readonly p: Puzzle;

  constructor(p: Puzzle) {
    this.p = p;
    this.n = p.pieces.length;
    this.full = (1 << this.n) - 1;
    this.keyBit = 1 << p.keyIndex;
    this.memo = new Int8Array(1 << this.n).fill(-1);
  }

  /** Can this piece go in now? (The key waits until it's the only one left.) */
  allowed(k: number, placed: number): boolean {
    if (placed & (1 << k)) return false;
    if (k === this.p.keyIndex && placed !== (this.full ^ this.keyBit)) return false;
    return true;
  }

  canPlace(k: number, placed: number): boolean {
    if (!this.allowed(k, placed)) return false;
    for (let d = 0; d < NDIR; d++) if (isOpen(this.p, k, d, placed)) return true;
    return false;
  }

  moves(placed: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < this.n; k++) if (this.canPlace(k, placed)) out.push(k);
    return out;
  }

  /** Can the puzzle still be finished from here? */
  good(placed: number): boolean {
    if (placed === this.full) return true;
    const m = this.memo[placed];
    if (m >= 0) return m === 1;
    let ok = false;
    for (let k = 0; k < this.n && !ok; k++) if (this.canPlace(k, placed) && this.good(placed | (1 << k))) ok = true;
    this.memo[placed] = ok ? 1 : 0;
    return ok;
  }

  /**
   * A piece with no open path that isn't the key: it can never go in now.
   * (The key only needs its path open at the very end.)
   */
  stranded(placed: number): boolean {
    for (let k = 0; k < this.n; k++) {
      if (placed & (1 << k)) continue;
      let open = false;
      for (let d = 0; d < NDIR && !open; d++) if (isOpen(this.p, k, d, placed)) open = true;
      if (!open) return true;
    }
    return false;
  }

  /** The next move toward a finish, preferring a direction that's open. */
  nextMove(placed: number): { piece: number; dir: number } | null {
    if (!this.good(placed)) return null;
    for (let k = 0; k < this.n; k++) {
      if (!this.canPlace(k, placed) || !this.good(placed | (1 << k))) continue;
      for (let d = 0; d < NDIR; d++) if (isOpen(this.p, k, d, placed)) return { piece: k, dir: d };
    }
    return null;
  }

  analyze(): Analysis {
    const N = 1 << this.n;
    const solvable = this.good(0);
    const ways = new Float64Array(N);
    const pr = new Float64Array(N);
    const ps = new Float64Array(N);
    // Masks in decreasing popcount order work as a reverse topological order
    // because a move only adds bits; plain descending numeric order also works.
    for (let m = N - 1; m >= 0; m--) {
      if (m === this.full) {
        ways[m] = 1;
        pr[m] = 1;
        ps[m] = 1;
        continue;
      }
      const mv = this.moves(m);
      let w = 0;
      let r = 0;
      for (const k of mv) {
        w += ways[m | (1 << k)];
        r += pr[m | (1 << k)];
      }
      ways[m] = w;
      pr[m] = mv.length ? r / mv.length : 0;
      const safe = mv.filter((k) => !this.stranded(m | (1 << k)));
      let s = 0;
      for (const k of safe) s += ps[m | (1 << k)];
      ps[m] = safe.length ? s / safe.length : 0;
    }
    // Reachable states from empty.
    const seen = new Uint8Array(N);
    const stack = [0];
    seen[0] = 1;
    let reachable = 0;
    let deadEnds = 0;
    while (stack.length) {
      const m = stack.pop()!;
      reachable++;
      if (!this.good(m)) deadEnds++;
      for (const k of this.moves(m)) {
        const nm = m | (1 << k);
        if (!seen[nm]) {
          seen[nm] = 1;
          stack.push(nm);
        }
      }
    }
    const solution: { piece: number; dir: number }[] = [];
    let m = 0;
    while (solvable && m !== this.full) {
      const mv = this.nextMove(m);
      if (!mv) break;
      solution.push(mv);
      m |= 1 << mv.piece;
    }
    return { solvable, orders: ways[0], reachable, deadEnds, pRandom: pr[0], pSmart: ps[0], solution };
  }
}
