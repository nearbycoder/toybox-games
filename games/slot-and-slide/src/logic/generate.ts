import { build, coords, idx, inBounds, type Piece, type Puzzle } from './puzzle.ts';
import { Solver, type Analysis } from './solver.ts';

// Puzzle generator: cut a solid into random connected pieces, pick a key that
// can still slide in last, and let the solver judge the result. Used offline
// by tools/design.ts to find the hand-tuned sets, and in the game for the
// daily puzzle (every candidate is solver-checked, so it always has a finish).

export interface Shape {
  sx: number;
  sy: number;
  sz: number;
  target: number[];
  frame: number[];
}

/** Layers bottom to top, rows back to front joined by '/': '+' solid, '#' frame, '.' empty. */
export function shapeFromLayers(layers: string[]): Shape {
  const L = layers.map((l) => l.split('/'));
  const sy = L.length;
  const sz = L[0].length;
  const sx = L[0][0].length;
  const target: number[] = [];
  const frame: number[] = [];
  for (let y = 0; y < sy; y++)
    for (let z = 0; z < sz; z++)
      for (let x = 0; x < sx; x++) {
        const ch = L[y][z][x];
        const i = (y * sz + z) * sx + x;
        if (ch === '#') frame.push(i);
        else if (ch !== '.') target.push(i);
      }
  return { sx, sy, sz, target, frame };
}

const NB: [number, number, number][] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

function neighbors(s: Shape, c: number): number[] {
  const [x, y, z] = coords(s, c);
  const out: number[] = [];
  for (const [dx, dy, dz] of NB) if (inBounds(s, x + dx, y + dy, z + dz)) out.push(idx(s, x + dx, y + dy, z + dz));
  return out;
}

export function partition(s: Shape, rnd: () => number, minS: number, maxS: number): number[][] | null {
  const free = new Set(s.target);
  const deg = (c: number) => neighbors(s, c).filter((n) => free.has(n)).length;
  const pieces: number[][] = [];
  while (free.size) {
    let best: number[] = [];
    let bd = 99;
    for (const c of free) {
      const d = deg(c);
      if (d < bd) {
        bd = d;
        best = [c];
      } else if (d === bd) best.push(c);
    }
    const seed = best[Math.floor(rnd() * best.length)];
    const size = minS + Math.floor(rnd() * (maxS - minS + 1));
    const piece = [seed];
    free.delete(seed);
    while (piece.length < size) {
      const front = new Set<number>();
      for (const c of piece) for (const n of neighbors(s, c)) if (free.has(n)) front.add(n);
      if (!front.size) break;
      const opts = [...front];
      // Prefer cells that would otherwise be cut off, with plenty of chance.
      const w = opts.map((c) => 1 / (1 + deg(c)) + 0.35 * rnd());
      let bi = 0;
      for (let i = 1; i < opts.length; i++) if (w[i] > w[bi]) bi = i;
      piece.push(opts[bi]);
      free.delete(opts[bi]);
    }
    pieces.push(piece);
  }
  // Merge pieces that came out too small into a neighbour.
  for (let guard = 0; guard < 40; guard++) {
    const small = pieces.findIndex((p) => p.length < minS);
    if (small < 0) break;
    const owner = new Map<number, number>();
    pieces.forEach((p, k) => p.forEach((c) => owner.set(c, k)));
    let target = -1;
    for (const c of pieces[small])
      for (const n of neighbors(s, c)) {
        const o = owner.get(n);
        if (o != null && o !== small && (target < 0 || pieces[o].length < pieces[target].length)) target = o;
      }
    if (target < 0) return null;
    pieces[target].push(...pieces[small]);
    pieces.splice(small, 1);
  }
  if (pieces.some((p) => p.length < minS || p.length > maxS + 1)) return null;
  return pieces;
}

const LETTERS = 'abcdefghijmnopqrstuvwxyz';

export function assemble(s: Shape, parts: number[][], key: number, id = 'gen', name = 'Generated'): Puzzle {
  const order = parts.map((_, i) => i).filter((i) => i !== key);
  order.push(key);
  const pieces: Piece[] = order.map((i, n) => ({ ch: i === key ? 'k' : LETTERS[n], cells: [...parts[i]].sort((a, b) => a - b), key: i === key }));
  return build(id, name, s.sx, s.sy, s.sz, s.frame, pieces);
}

/** Pieces whose path is clear even with everything else in: candidates for the key. */
export function keyCandidates(s: Shape, parts: number[][]): number[] {
  const p = assemble(s, parts, 0);
  // assemble() moved part 0 to the end; map back by cell sets.
  const out: number[] = [];
  parts.forEach((cells, i) => {
    const k = p.pieces.findIndex((pc) => pc.cells.includes(cells[0]));
    let ok = false;
    for (let d = 0; d < p.staticBlocked[k].length; d++) if (!p.staticBlocked[k][d] && p.blockers[k][d] === 0) ok = true;
    if (ok) out.push(i);
  });
  return out;
}

/** Straight bars read as dull; bends and branches are what interlock. */
export function isBar(cells: number[], s: Shape): boolean {
  const cs = cells.map((c) => coords(s, c));
  const same = (a: number) => cs.every((c) => c[a] === cs[0][a]);
  return [same(0), same(1), same(2)].filter(Boolean).length >= 2;
}

export interface Candidate {
  puzzle: Puzzle;
  a: Analysis;
}

export function generate(
  s: Shape,
  rnd: () => number,
  opt: { minS: number; maxS: number; pieces: [number, number]; tries: number; accept?: (c: Candidate) => boolean },
): Candidate[] {
  const out: Candidate[] = [];
  for (let t = 0; t < opt.tries; t++) {
    const parts = partition(s, rnd, opt.minS, opt.maxS);
    if (!parts || parts.length < opt.pieces[0] || parts.length > opt.pieces[1]) continue;
    for (const key of keyCandidates(s, parts)) {
      const puzzle = assemble(s, parts, key);
      const a = new Solver(puzzle).analyze();
      if (!a.solvable) continue;
      const c = { puzzle, a };
      if (!opt.accept || opt.accept(c)) out.push(c);
    }
  }
  return out;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
