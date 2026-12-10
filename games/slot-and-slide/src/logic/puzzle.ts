// Puzzle model: a 3D grid with fixed frame cells and brick pieces.
// Every piece has a home. It slides in from outside the grid along one axis,
// in a straight line, and the cells it passes through must be empty.
// Pieces never come up from below: the puzzle sits on a table.
//
// Coordinates: x to the right, y up, z toward the viewer (front).
// Cell index: (y * sz + z) * sx + x.

export type V3 = [number, number, number];

/** Motion directions. A piece moving `v` enters from the opposite side. */
export const DIRS: { id: string; v: V3; from: string }[] = [
  { id: 'R', v: [1, 0, 0], from: 'left' },
  { id: 'L', v: [-1, 0, 0], from: 'right' },
  { id: 'D', v: [0, -1, 0], from: 'top' },
  { id: 'F', v: [0, 0, 1], from: 'back' },
  { id: 'B', v: [0, 0, -1], from: 'front' },
];
export const NDIR = DIRS.length;

/**
 * A puzzle as written in the source. `layers` run bottom to top; each layer is
 * rows joined by '/', back row first. '.' is empty, '#' is frame, any letter is
 * a piece; `key` names the piece that goes in last.
 */
export interface PuzzleDef {
  id: string;
  name: string;
  layers: string[];
  key: string;
}

export interface Piece {
  ch: string;
  cells: number[];
  key: boolean;
}

export interface Puzzle {
  id: string;
  name: string;
  sx: number;
  sy: number;
  sz: number;
  frame: number[];
  pieces: Piece[];
  keyIndex: number;
  /** cell -> piece index, -1 empty, -2 frame */
  occ: Int16Array;
  /** [piece][dir] -> cells passed through on the way in (not its own home cells) */
  sweep: number[][][];
  /** [piece][dir] -> the frame is in the way, so this path never opens */
  staticBlocked: boolean[][];
  /** [piece][dir] -> bitmask of the pieces whose home is in the way */
  blockers: number[][];
}

export function idx(p: { sx: number; sz: number }, x: number, y: number, z: number): number {
  return (y * p.sz + z) * p.sx + x;
}

export function coords(p: { sx: number; sz: number }, i: number): V3 {
  const x = i % p.sx;
  const r = (i - x) / p.sx;
  const z = r % p.sz;
  const y = (r - z) / p.sz;
  return [x, y, z];
}

export function inBounds(p: { sx: number; sy: number; sz: number }, x: number, y: number, z: number): boolean {
  return x >= 0 && y >= 0 && z >= 0 && x < p.sx && y < p.sy && z < p.sz;
}

export function parseDef(def: PuzzleDef): Puzzle {
  const layers = def.layers.map((l) => l.split('/'));
  const sy = layers.length;
  const sz = layers[0].length;
  const sx = layers[0][0].length;
  for (const l of layers) {
    if (l.length !== sz) throw new Error(`${def.id}: layer depth differs`);
    for (const r of l) if (r.length !== sx) throw new Error(`${def.id}: row width differs`);
  }
  const frame: number[] = [];
  const byCh = new Map<string, number[]>();
  for (let y = 0; y < sy; y++)
    for (let z = 0; z < sz; z++)
      for (let x = 0; x < sx; x++) {
        const ch = layers[y][z][x];
        const i = (y * sz + z) * sx + x;
        if (ch === '.') continue;
        if (ch === '#') frame.push(i);
        else {
          if (!byCh.has(ch)) byCh.set(ch, []);
          byCh.get(ch)!.push(i);
        }
      }
  const chars = [...byCh.keys()].sort((a, b) => (a === def.key ? 1 : b === def.key ? -1 : a.localeCompare(b)));
  const pieces: Piece[] = chars.map((ch) => ({ ch, cells: byCh.get(ch)!, key: ch === def.key }));
  return build(def.id, def.name, sx, sy, sz, frame, pieces);
}

/** Fill in the derived tables (occupancy, sweeps, blockers). */
export function build(id: string, name: string, sx: number, sy: number, sz: number, frame: number[], pieces: Piece[]): Puzzle {
  const keyIndex = pieces.findIndex((p) => p.key);
  const p: Puzzle = { id, name, sx, sy, sz, frame, pieces, keyIndex, occ: new Int16Array(sx * sy * sz).fill(-1), sweep: [], staticBlocked: [], blockers: [] };
  for (const c of frame) p.occ[c] = -2;
  pieces.forEach((pc, k) => pc.cells.forEach((c) => (p.occ[c] = k)));
  for (let k = 0; k < pieces.length; k++) {
    const own = new Set(pieces[k].cells);
    const sw: number[][] = [];
    const sb: boolean[] = [];
    const bl: number[] = [];
    for (const d of DIRS) {
      const cells = new Set<number>();
      for (const c of pieces[k].cells) {
        const [x, y, z] = coords(p, c);
        for (let s = 1; ; s++) {
          const nx = x - d.v[0] * s;
          const ny = y - d.v[1] * s;
          const nz = z - d.v[2] * s;
          if (!inBounds(p, nx, ny, nz)) break;
          const n = idx(p, nx, ny, nz);
          if (!own.has(n)) cells.add(n);
        }
      }
      let blocked = false;
      let mask = 0;
      for (const n of cells) {
        const o = p.occ[n];
        if (o === -2) blocked = true;
        else if (o >= 0) mask |= 1 << o;
      }
      sw.push([...cells]);
      sb.push(blocked);
      bl.push(mask);
    }
    p.sweep.push(sw);
    p.staticBlocked.push(sb);
    p.blockers.push(bl);
  }
  return p;
}

/** Directions this piece could ever use (the frame isn't in the way). */
export function pathDirs(p: Puzzle, k: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < NDIR; d++) if (!p.staticBlocked[k][d]) out.push(d);
  return out;
}

/** Is the path open right now, given the pieces already in? */
export function isOpen(p: Puzzle, k: number, d: number, placed: number): boolean {
  return !p.staticBlocked[k][d] && (p.blockers[k][d] & placed) === 0;
}

export function openDirs(p: Puzzle, k: number, placed: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < NDIR; d++) if (isOpen(p, k, d, placed)) out.push(d);
  return out;
}

/** Placed pieces sitting in this path. */
export function blockersOf(p: Puzzle, k: number, d: number, placed: number): number[] {
  const out: number[] = [];
  const m = p.blockers[k][d] & placed;
  for (let j = 0; j < p.pieces.length; j++) if (m & (1 << j)) out.push(j);
  return out;
}

/** Back to the source form, for the design tool and the daily puzzle. */
export function toDef(p: Puzzle): PuzzleDef {
  const layers: string[] = [];
  for (let y = 0; y < p.sy; y++) {
    const rows: string[] = [];
    for (let z = 0; z < p.sz; z++) {
      let r = '';
      for (let x = 0; x < p.sx; x++) {
        const o = p.occ[idx(p, x, y, z)];
        r += o === -2 ? '#' : o === -1 ? '.' : p.pieces[o].ch;
      }
      rows.push(r);
    }
    layers.push(rows.join('/'));
  }
  return { id: p.id, name: p.name, layers, key: p.pieces[p.keyIndex].ch };
}
