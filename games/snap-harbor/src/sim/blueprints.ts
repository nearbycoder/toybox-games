// Blueprint generators: houses, piers, stalls, towers... each returns a list of pieces
// on a local grid. Pure functions; the same seed always gives the same building.
import { C, dims } from './pieces.ts';
import type { Kind, Piece } from './pieces.ts';

type Side = 's' | 'n' | 'e' | 'w';
export interface Opening {
  side: Side;
  /** Offset along the side from its min end (x0 for s/n, z0 for e/w). */
  at: number;
  k: 'win' | 'door';
  /** First course (0-based) the opening occupies. */
  course: number;
  c?: number;
}

/** Small deterministic hash in [0, 1). */
export function hash3(x: number, y: number, z: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export class Plan {
  pieces: Piece[] = [];
  private occ = new Set<string>();
  occupied(x: number, y: number, z: number): boolean {
    return this.occ.has(`${x},${y},${z}`);
  }
  /** Adds a piece unless it would overlap one already placed (a chimney cuts through a roof this way). */
  add(k: Kind, x: number, y: number, z: number, r = 0, c = 0): this {
    const p = { k, x, y, z, r, c };
    const d = dims(p);
    const keys: string[] = [];
    for (let i = 0; i < d.l; i++) for (let j = 0; j < d.d; j++) for (let h = 0; h < d.h; h++) keys.push(`${x + i},${y + h},${z + j}`);
    if (keys.some((key) => this.occ.has(key))) return this;
    for (const key of keys) this.occ.add(key);
    this.pieces.push(p);
    return this;
  }
  /** Lengths for a run of n cells: 4s with a 3 or 2 to finish, never a lone 1 unless n is 1. */
  static fill(n: number, stagger: boolean): number[] {
    const out: number[] = [];
    let rem = n;
    if (stagger && rem >= 4) {
      out.push(2);
      rem -= 2;
    }
    while (rem > 0) {
      const L = rem >= 4 ? (rem === 5 ? 3 : 4) : rem;
      out.push(L);
      rem -= L;
    }
    return out;
  }
  /** A straight run of bricks along x (alongX) or z, starting at (x, z). */
  run(x: number, y: number, z: number, n: number, alongX: boolean, c: number | ((i: number) => number), stagger = false) {
    let o = 0;
    for (const L of Plan.fill(n, stagger)) {
      const k = (['b1', 'b2', 'b3', 'b4'] as const)[L - 1];
      const col = typeof c === 'function' ? c(o) : c;
      if (alongX) this.add(k, x + o, y, z, 0, col);
      else this.add(k, x, y, z + o, 1, col);
      o += L;
    }
  }
  /** Plates covering a w x d rectangle (rows along x). */
  deck(x0: number, y: number, z0: number, w: number, d: number, c: number | ((row: number) => number)) {
    for (let j = 0; j < d; j++) {
      let o = 0;
      let rem = w;
      while (rem > 0) {
        const L = rem >= 4 ? (rem === 6 ? 2 : 4) : rem >= 2 ? 2 : 1;
        const col = typeof c === 'function' ? c(j) : c;
        this.add(L === 4 ? 'p4' : L === 2 ? 'p2' : 'p1', x0 + o, y, z0 + j, 0, col);
        o += L;
        rem -= L;
      }
    }
  }
}

/** Interlocking walls around a w x d rectangle, with windows and doors cut in. */
export function walls(P: Plan, x0: number, z0: number, w: number, d: number, y0: number, courses: number, cc: number | ((course: number) => number), openings: Opening[] = [], alt = -1) {
  for (let cr = 0; cr < courses; cr++) {
    const y = y0 + cr * 3;
    const even = cr % 2 === 0;
    const c = typeof cc === 'function' ? cc(cr) : cc;
    for (const o of openings) {
      if (o.course !== cr) continue;
      const side = o.side;
      const r = { s: 0, e: 1, n: 2, w: 3 }[side];
      const px = side === 's' || side === 'n' ? x0 + o.at : side === 'e' ? x0 + w - 1 : x0;
      const pz = side === 'e' || side === 'w' ? z0 + o.at : side === 's' ? z0 + d - 1 : z0;
      P.add(o.k, px, y, pz, r, o.c ?? (o.k === 'win' ? C.white : C.blue));
    }
    for (const side of ['s', 'n', 'e', 'w'] as Side[]) {
      const alongX = side === 's' || side === 'n';
      const len = alongX ? w : d;
      const ownsCorners = alongX === even;
      const a = ownsCorners ? 0 : 1;
      const b = ownsCorners ? len : len - 1;
      const cell = (i: number): [number, number] =>
        alongX ? [x0 + i, side === 's' ? z0 + d - 1 : z0] : [side === 'e' ? x0 + w - 1 : x0, z0 + i];
      const blocked = (i: number) => {
        const [gx, gz] = cell(i);
        return P.occupied(gx, y, gz);
      };
      let i = a;
      while (i < b) {
        if (blocked(i)) {
          i++;
          continue;
        }
        let j = i;
        while (j < b && !blocked(j)) j++;
        const n = j - i;
        const start = i;
        const col = (o: number) => {
          const [gx, gz] = cell(start + o);
          return alt >= 0 && hash3(gx, y, gz, 7) < 0.16 ? alt : c;
        };
        const [sx, sz] = cell(i);
        P.run(sx, y, sz, n, alongX, col, !even && n >= 6);
        i = j;
      }
    }
  }
  return y0 + courses * 3;
}

/** Pyramid roof of wedge rings, stepping in one stud per course. Returns the top y. */
export function hipRoof(P: Plan, x0: number, z0: number, w: number, d: number, y0: number, c: number | ((x: number, z: number) => number), maxRings = 99) {
  let y = y0;
  const col = (x: number, z: number) => (typeof c === 'function' ? c(x, z) : c);
  for (let k = 0; k < maxRings; k++) {
    const ax = x0 + k, az = z0 + k, wk = w - 2 * k, dk = d - 2 * k;
    if (wk <= 0 || dk <= 0) break;
    if (wk === 1 || dk === 1) {
      P.run(ax, y, az, wk === 1 ? dk : wk, wk !== 1, col(ax, az));
      y += 3;
      break;
    }
    const bx = ax + wk - 1, bz = az + dk - 1;
    P.add('wc', bx, y, bz, 0, col(bx, bz));
    P.add('wc', bx, y, az, 1, col(bx, az));
    P.add('wc', ax, y, az, 2, col(ax, az));
    P.add('wc', ax, y, bz, 3, col(ax, bz));
    for (let x = ax + 1; x < bx; x++) {
      P.add('wg', x, y, bz, 0, col(x, bz));
      P.add('wg', x, y, az, 2, col(x, az));
    }
    for (let z = az + 1; z < bz; z++) {
      P.add('wg', bx, y, z, 1, col(bx, z));
      P.add('wg', ax, y, z, 3, col(ax, z));
    }
    y += 3;
  }
  return y;
}

/** Gable roof: wedges slope toward +z and -z, stepped brick gables at the ends. */
export function gableRoof(P: Plan, x0: number, z0: number, w: number, d: number, y0: number, c: number, wallC: number) {
  let y = y0;
  for (let k = 0; ; k++) {
    const zn = z0 + k, zs = z0 + d - 1 - k;
    if (zn > zs) break;
    if (zn === zs) {
      P.run(x0, y, zn, w, true, c);
      y += 3;
      break;
    }
    for (let x = x0; x < x0 + w; x++) {
      P.add('wg', x, y, zs, 0, c);
      P.add('wg', x, y, zn, 2, c);
    }
    const inner = zs - zn - 1;
    if (inner > 0) {
      P.run(x0, y, zn + 1, inner, false, wallC);
      P.run(x0 + w - 1, y, zn + 1, inner, false, wallC);
    }
    y += 3;
  }
  return y;
}

/** A pier along z: posts in the water, a plate deck at y = -1 (top flush with the land), bollards. */
export function pier(P: Plan, x0: number, z0: number, w: number, len: number, deckC = C.wood, postC = C.dwood) {
  const rows: number[] = [];
  for (let z = 0; z < len; z += 3) rows.push(z);
  if (rows[rows.length - 1] !== len - 1) rows.push(len - 1);
  for (const z of rows) {
    for (const x of [0, w - 1]) {
      P.add('r1', x0 + x, -7, z0 + z, 0, postC);
      P.add('r1', x0 + x, -4, z0 + z, 0, postC);
    }
  }
  P.deck(x0, -1, z0, w, len, (j) => (hash3(j, 3, len, 1) < 0.25 ? C.dwood : deckC));
  for (const z of [rows[1] ?? 0, len - 1]) {
    P.add('r1', x0, 0, z0 + z, 0, C.charcoal);
    P.add('r1', x0 + w - 1, 0, z0 + z, 0, C.charcoal);
  }
}

/** Market stall: four posts, a counter, a striped awning. */
export function stall(P: Plan, x0: number, z0: number, w: number, d: number, a: number, b: number, counterC: number, postC = C.wood) {
  for (const [x, z] of [[0, 0], [w - 1, 0], [0, d - 1], [w - 1, d - 1]]) {
    for (let cr = 0; cr < 3; cr++) P.add('r1', x0 + x, cr * 3, z0 + z, 0, postC);
  }
  P.run(x0 + 1, 0, z0 + d - 1, w - 2, true, counterC);
  P.run(x0 + 1, 0, z0, w - 2, true, counterC);
  P.run(x0 + 1, 3, z0, w - 2, true, counterC);
  hipRoof(P, x0, z0, w, d, 9, (x) => ((x - x0) % 2 ? a : b), 2);
}

/** Rotate a plan by quarter turns (Three.js sense) and centre it on (0, 0). */
/** The last finish() transform, so markers given in plan space (flags, chimneys) can follow. */
export const lastFinish = { R: 0, cx: 0, cz: 0 };

/** A point given in plan space, moved the way finish() moved the pieces. */
export function finishPoint(x: number, z: number): [number, number] {
  for (let t = 0; t < ((lastFinish.R % 4) + 4) % 4; t++) [x, z] = [z, -x];
  return [x - lastFinish.cx, z - lastFinish.cz];
}

export function finish(P: Plan, R = 0): Piece[] {
  let ps = P.pieces.map((p) => ({ ...p }));
  for (let t = 0; t < ((R % 4) + 4) % 4; t++) {
    ps = ps.map((p) => {
      const { l } = dims(p);
      return { ...p, x: p.z, z: -p.x - l, r: (p.r + 1) % 4 };
    });
  }
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of ps) {
    const { l, d } = dims(p);
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x + l);
    minZ = Math.min(minZ, p.z);
    maxZ = Math.max(maxZ, p.z + d);
  }
  const cx = Math.floor((minX + maxX) / 2), cz = Math.floor((minZ + maxZ) / 2);
  lastFinish.R = R;
  lastFinish.cx = cx;
  lastFinish.cz = cz;
  return ps.map((p) => ({ ...p, x: p.x - cx, z: p.z - cz }));
}

/**
 * For each piece, the pieces it rests on (top touching its bottom, footprints overlapping).
 * A piece with nothing directly under it rests on the whole layer below it.
 */
export function supports(ps: Piece[]): number[][] {
  const box = ps.map((p) => {
    const d = dims(p);
    return { x0: p.x, x1: p.x + d.l, z0: p.z, z1: p.z + d.d, y0: p.y, y1: p.y + d.h };
  });
  const minY = Math.min(...box.map((b) => b.y0));
  return ps.map((_, i) => {
    const a = box[i];
    if (a.y0 === minY) return [];
    const under: number[] = [];
    box.forEach((b, j) => {
      if (j !== i && b.y1 === a.y0 && b.x0 < a.x1 && a.x0 < b.x1 && b.z0 < a.z1 && a.z0 < b.z1) under.push(j);
    });
    if (under.length) return under;
    // Overhang: rests on whatever is highest below its level.
    let best = -Infinity;
    for (const b of box) if (b.y1 <= a.y0 && b.y1 > best) best = b.y1;
    box.forEach((b, j) => {
      if (j !== i && b.y1 === best) under.push(j);
    });
    return under;
  });
}
