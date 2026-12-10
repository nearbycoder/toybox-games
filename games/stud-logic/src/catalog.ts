import type { ShelfDef, PuzzleDef } from './puzzles/types';
import { PALETTE } from './puzzles/palette';
import { cluesFor, type Clues } from './logic/nonogram';

export interface Puzzle {
  id: string;
  name: string;
  w: number;
  h: number;
  /** 1 = filled, row-major. */
  solution: Uint8Array;
  /** Hex colour per cell ('' for empty). */
  colors: string[];
  /** Relief height per filled cell, 1..3 (0 for empty). */
  heights: Uint8Array;
  clues: Clues;
  shelfId: string;
  index: number;
  filledCount: number;
}

export interface Shelf {
  id: string;
  name: string;
  accent: string;
  puzzles: Puzzle[];
}

const SHELF_ORDER = ['garden', 'woodland', 'pets', 'kitchen', 'ocean', 'town', 'space', 'workshop'];

const modules = import.meta.glob('./puzzles/shelves/*.ts', { eager: true }) as Record<string, { default: ShelfDef }>;

function build(def: PuzzleDef, shelfId: string, index: number): Puzzle {
  const h = def.art.length;
  const w = def.art[0].length;
  const solution = new Uint8Array(w * h);
  const colors: string[] = new Array(w * h).fill('');
  const grid: boolean[][] = [];
  let filledCount = 0;
  for (let r = 0; r < h; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < w; c++) {
      const ch = def.art[r][c];
      const on = ch !== '.';
      row.push(on);
      if (on) {
        solution[r * w + c] = 1;
        colors[r * w + c] = PALETTE[ch]?.hex ?? '#888888';
        filledCount++;
      }
    }
    grid.push(row);
  }
  return {
    id: def.id,
    name: def.name,
    w,
    h,
    solution,
    colors,
    heights: reliefHeights(solution, w, h),
    clues: cluesFor(grid),
    shelfId,
    index,
    filledCount,
  };
}

/**
 * A pillowy relief: cells deeper inside the silhouette stand taller.
 * Depth = steps to the nearest empty cell or the edge (4-neighbour BFS).
 */
function reliefHeights(sol: Uint8Array, w: number, h: number): Uint8Array {
  const depth = new Int16Array(w * h).fill(-1);
  const q: number[] = [];
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const i = r * w + c;
      if (!sol[i]) continue;
      const edge =
        r === 0 || c === 0 || r === h - 1 || c === w - 1 || !sol[i - 1] || !sol[i + 1] || !sol[i - w] || !sol[i + w];
      if (edge) {
        depth[i] = 1;
        q.push(i);
      }
    }
  for (let qi = 0; qi < q.length; qi++) {
    const i = q[qi];
    const r = Math.floor(i / w);
    const c = i % w;
    for (const [dr, dc] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= h || cc >= w) continue;
      const j = rr * w + cc;
      if (sol[j] && depth[j] < 0) {
        depth[j] = depth[i] + 1;
        q.push(j);
      }
    }
  }
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) out[i] = sol[i] ? Math.min(3, Math.max(1, depth[i])) : 0;
  return out;
}

const defs = Object.values(modules).map((m) => m.default);

export const shelves: Shelf[] = SHELF_ORDER.map((id) => defs.find((d) => d.id === id))
  .filter((d): d is ShelfDef => !!d)
  .map((d) => ({
    id: d.id,
    name: d.name,
    accent: PALETTE[d.accent]?.hex ?? '#3aa655',
    puzzles: d.puzzles.map((p, i) => build(p, d.id, i)),
  }));

const dailyDef = defs.find((d) => d.id === 'daily');
export const dailyPool: Puzzle[] = dailyDef ? dailyDef.puzzles.map((p, i) => build(p, 'daily', i)) : [];

export const byId = new Map<string, Puzzle>();
for (const s of shelves) for (const p of s.puzzles) byId.set(p.id, p);
for (const p of dailyPool) byId.set(p.id, p);

export const totalShelfPuzzles = shelves.reduce((n, s) => n + s.puzzles.length, 0);

/** UTC date string YYYY-MM-DD. */
export function todayKey(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function dailyFor(dateKey: string): Puzzle | null {
  if (!dailyPool.length) return null;
  const day = Math.floor(Date.parse(dateKey + 'T00:00:00Z') / 86400000);
  // A fixed shuffle so neighbouring days don't follow file order.
  const idx = ((day * 7919) % dailyPool.length + dailyPool.length) % dailyPool.length;
  return dailyPool[idx];
}

export function shelfOf(p: Puzzle): Shelf | undefined {
  return shelves.find((s) => s.id === p.shelfId);
}
