// Overhang's rules, with no DOM: pieces, levels and the board.
//
// The grid is a side view. Row 0 sits on the baseplate; y grows upward.
// A piece covers w×h cells. It stays only if its bottom row grips at least one
// stud directly below it: the baseplate (where there is ground) or the top of
// a brick. Tiles are smooth, so nothing can grip them.

export interface PieceType {
  key: string;
  w: number;
  h: number;
  tile: boolean;
}

/** '3' is a 3-stud brick, 't2' a 2-wide tile, '2x2' a brick two rows tall. */
export function pieceType(key: string): PieceType {
  let m = /^t(\d+)$/.exec(key);
  if (m) return { key, w: +m[1], h: 1, tile: true };
  m = /^(\d+)x(\d+)$/.exec(key);
  if (m) return { key, w: +m[1], h: +m[2], tile: false };
  m = /^(\d+)$/.exec(key);
  if (m) return { key, w: +m[1], h: 1, tile: false };
  throw new Error(`bad piece key ${key}`);
}

export function pieceName(t: PieceType): string {
  if (t.tile) return `${t.w}-wide tile`;
  if (t.h > 1) return `tall ${t.w}×${t.h} brick`;
  return `${t.w}-stud brick`;
}

export interface LevelDef {
  name: string;
  /** Top row first. '#' fill, '.' air, '=' a fixed brick (runs of '=' are one brick). */
  rows: string[];
  /** One char per column: '#' baseplate, '~' water (no studs). Default: all baseplate. */
  ground?: string;
  /** Space-separated piece keys, repeats allowed: '4 3 3 t2 2x2'. */
  tray: string;
  /** A short coaching line shown when the level opens. */
  tip?: string;
}

export interface Anchor {
  x: number;
  y: number;
  w: number;
}

export interface TraySlot {
  type: PieceType;
  count: number;
}

export interface Level {
  id: string;
  name: string;
  tip?: string;
  W: number;
  H: number;
  /** 1 where the outline must be filled. */
  inside: Uint8Array;
  /** Per column: 1 where the baseplate has studs. */
  ground: Uint8Array;
  anchors: Anchor[];
  tray: TraySlot[];
  /** Cells to fill. */
  area: number;
}

/** Tray order: bricks by width, then tall bricks, then tiles. */
function trayRank(t: PieceType): number {
  return (t.tile ? 2000 : t.h > 1 ? 1000 : 0) + t.w * 10 + t.h;
}

export function buildLevel(id: string, def: LevelDef): Level {
  const H = def.rows.length;
  const W = Math.max(...def.rows.map((r) => r.length));
  const inside = new Uint8Array(W * H);
  const anchors: Anchor[] = [];
  for (let y = 0; y < H; y++) {
    const row = def.rows[H - 1 - y].padEnd(W, '.');
    let run = -1;
    for (let x = 0; x <= W; x++) {
      const ch = x < W ? row[x] : '.';
      if (ch === '#') inside[y * W + x] = 1;
      else if (ch !== '.' && ch !== '=') throw new Error(`${id}: bad cell '${ch}'`);
      if (ch === '=' && run < 0) run = x;
      if (ch !== '=' && run >= 0) {
        anchors.push({ x: run, y, w: x - run });
        run = -1;
      }
    }
  }
  const ground = new Uint8Array(W);
  const g = (def.ground ?? '').padEnd(W, '#');
  for (let x = 0; x < W; x++) ground[x] = g[x] === '~' ? 0 : 1;
  const counts = new Map<string, number>();
  for (const k of def.tray.trim().split(/\s+/)) counts.set(k, (counts.get(k) ?? 0) + 1);
  const tray = [...counts.entries()].map(([k, count]) => ({ type: pieceType(k), count })).sort((a, b) => trayRank(a.type) - trayRank(b.type));
  let area = 0;
  for (let i = 0; i < inside.length; i++) area += inside[i];
  return { id, name: def.name, tip: def.tip, W, H, inside, ground, anchors, tray, area };
}

export function trayArea(level: Level): number {
  return level.tray.reduce((s, t) => s + t.type.w * t.type.h * t.count, 0);
}

export interface Placed {
  /** Unique per board. Anchors use ids from 1,000,000 up. */
  id: number;
  type: PieceType;
  x: number;
  y: number;
  anchor?: boolean;
}

export type Fit = 'ok' | 'unsupported' | 'blocked';

/** The live board: who covers each cell. */
export class Board {
  readonly occ: Int32Array;
  readonly pieces = new Map<number, Placed>();
  private nextId = 1;
  readonly level: Level;

  constructor(level: Level) {
    this.level = level;
    this.occ = new Int32Array(level.W * level.H).fill(-1);
    level.anchors.forEach((a, k) => {
      const p: Placed = { id: 1_000_000 + k, type: { key: `a${a.w}`, w: a.w, h: 1, tile: false }, x: a.x, y: a.y, anchor: true };
      this.put(p);
    });
  }

  get W() {
    return this.level.W;
  }
  get H() {
    return this.level.H;
  }

  at(x: number, y: number): Placed | null {
    if (x < 0 || y < 0 || x >= this.W || y >= this.H) return null;
    const id = this.occ[y * this.W + x];
    return id < 0 ? null : this.pieces.get(id) ?? null;
  }

  /** A stud on top of cell (x, y): the baseplate below row 0, or a non-tile piece. */
  studAt(x: number, y: number): boolean {
    if (y < 0) return this.level.ground[x] === 1;
    const p = this.at(x, y);
    return !!p && !p.type.tile;
  }

  fits(t: PieceType, x: number, y: number): boolean {
    const { W, H, inside } = this.level;
    if (x < 0 || y < 0 || x + t.w > W || y + t.h > H) return false;
    for (let dy = 0; dy < t.h; dy++)
      for (let dx = 0; dx < t.w; dx++) {
        const i = (y + dy) * W + x + dx;
        if (!inside[i] || this.occ[i] >= 0) return false;
      }
    return true;
  }

  /** Columns under the piece's bottom row that have a stud to grip. */
  grips(t: PieceType, x: number, y: number): number[] {
    const out: number[] = [];
    for (let dx = 0; dx < t.w; dx++) if (this.studAt(x + dx, y - 1)) out.push(x + dx);
    return out;
  }

  check(t: PieceType, x: number, y: number): Fit {
    if (!this.fits(t, x, y)) return 'blocked';
    return this.grips(t, x, y).length ? 'ok' : 'unsupported';
  }

  private put(p: Placed) {
    this.pieces.set(p.id, p);
    for (let dy = 0; dy < p.type.h; dy++) for (let dx = 0; dx < p.type.w; dx++) this.occ[(p.y + dy) * this.W + p.x + dx] = p.id;
  }

  place(t: PieceType, x: number, y: number, id?: number): Placed {
    const p: Placed = { id: id ?? this.nextId++, type: t, x, y };
    if (id != null) this.nextId = Math.max(this.nextId, id + 1);
    this.put(p);
    return p;
  }

  /** Take a piece off. Returns it plus everything that lost its grip, in fall order. */
  remove(id: number): Placed[] {
    const p = this.pieces.get(id);
    if (!p || p.anchor) return [];
    const gone = [p];
    this.unput(p);
    for (;;) {
      const loose = [...this.pieces.values()].filter((q) => !q.anchor && !this.grips(q.type, q.x, q.y).length);
      if (!loose.length) break;
      loose.sort((a, b) => a.y - b.y);
      for (const q of loose) {
        this.unput(q);
        gone.push(q);
      }
    }
    return gone;
  }

  private unput(p: Placed) {
    this.pieces.delete(p.id);
    for (let dy = 0; dy < p.type.h; dy++) for (let dx = 0; dx < p.type.w; dx++) this.occ[(p.y + dy) * this.W + p.x + dx] = -1;
  }

  /** Player pieces only, oldest first. */
  placed(): Placed[] {
    return [...this.pieces.values()].filter((p) => !p.anchor).sort((a, b) => a.id - b.id);
  }

  full(): boolean {
    const { inside } = this.level;
    for (let i = 0; i < inside.length; i++) if (inside[i] && this.occ[i] < 0) return false;
    return true;
  }

  /** How many of each tray slot are still in the tray. */
  remaining(): number[] {
    const used = new Map<string, number>();
    for (const p of this.placed()) used.set(p.type.key, (used.get(p.type.key) ?? 0) + 1);
    return this.level.tray.map((s) => s.count - (used.get(s.type.key) ?? 0));
  }

  clear() {
    for (const p of this.placed()) this.unput(p);
  }
}
