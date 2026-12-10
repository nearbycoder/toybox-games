// The sculpture as a grid of 1-unit cells. Pure logic, no rendering: the
// headless arc check runs this exact code.
//
// Cell (i, j, k) has id (j * Z + k) * X + i, spans [i, i+1] x [j, j+1] x
// [k, k+1] in grid space, and sits on the turntable at j = 0.

export const SEALED = 0; // air not yet reachable from outside (inside the sculpture)
export const AIR = 1; // open air, connected to the outside
export const BRICK = 2;
export const CORE = 3; // the hidden treasure: blocks taps, holds bricks up

export interface SculptureData {
  dims: [number, number, number];
  origin: [number, number, number];
  palette: string[];
  bricks: number;
  core: { cells: [number, number, number, number, number, number]; centre: [number, number, number]; size: [number, number, number] };
  rle: string;
}

export class Grid {
  readonly X: number;
  readonly Y: number;
  readonly Z: number;
  readonly N: number;
  readonly kind: Uint8Array;
  readonly colour: Uint8Array;
  /** Bricks that touch open air: the ones you can see and tap. */
  readonly exposedList: Int32Array;
  readonly exposedAt: Int32Array;
  exposedCount = 0;
  /** Bricks that hold the rest up: the bottom layer and the bricks around the core. */
  readonly anchor: Uint8Array;
  readonly total: number;
  bricks = 0;
  readonly paletteSize: number;
  readonly colourTotals: number[];
  readonly coreBox: [number, number, number, number, number, number];
  /** Called when a brick starts or stops touching open air. */
  onExpose: ((cell: number, on: boolean) => void) | null = null;
  private stack: Int32Array;
  private mark: Uint32Array;
  private stamp = 1;

  constructor(data: SculptureData) {
    const [X, Y, Z] = data.dims;
    this.X = X;
    this.Y = Y;
    this.Z = Z;
    this.N = X * Y * Z;
    this.kind = new Uint8Array(this.N);
    this.colour = new Uint8Array(this.N);
    this.exposedList = new Int32Array(this.N);
    this.exposedAt = new Int32Array(this.N).fill(-1);
    this.anchor = new Uint8Array(this.N);
    this.stack = new Int32Array(this.N);
    this.mark = new Uint32Array(this.N);
    this.paletteSize = data.palette.length;
    this.colourTotals = data.palette.map(() => 0);
    this.coreBox = data.core.cells;

    // Decode the run-length string: value char + base-36 count + '.'
    let c = 0;
    for (const run of data.rle.split('.')) {
      if (!run) continue;
      const v = run[0];
      const n = parseInt(run.slice(1), 36);
      for (let e = c + n; c < e; c++) {
        if (v === '0' || v === 'C') this.kind[c] = SEALED;
        else if (v === 'K') this.kind[c] = CORE;
        else {
          this.kind[c] = BRICK;
          const col = v.charCodeAt(0) - 97;
          this.colour[c] = col;
          this.colourTotals[col]++;
          this.bricks++;
        }
      }
    }
    this.total = this.bricks;

    // Anchors: the bottom layer, and every brick next to the core's box.
    const [i0, j0, k0, i1, j1, k1] = this.coreBox;
    for (let cell = 0; cell < this.N; cell++) {
      if (this.kind[cell] !== BRICK) continue;
      const i = cell % X;
      const k = Math.floor(cell / X) % Z;
      const j = Math.floor(cell / (X * Z));
      if (j === 0) this.anchor[cell] = 1;
      else if (i >= i0 - 1 && i <= i1 + 1 && j >= j0 - 1 && j <= j1 + 1 && k >= k0 - 1 && k <= k1 + 1) this.anchor[cell] = 1;
    }
    // Voxelizing can leave bits that only touch at an edge: glue them on.
    for (const cell of this.findLoose()) this.anchor[cell] = 1;

    // Open air: flood from every outside face except the bottom (the turntable).
    for (let cell = 0; cell < this.N; cell++) {
      if (this.kind[cell] !== SEALED) continue;
      const i = cell % X;
      const k = Math.floor(cell / X) % Z;
      const j = Math.floor(cell / (X * Z));
      if (i === 0 || i === X - 1 || k === 0 || k === Z - 1 || j === Y - 1) this.openFrom(cell);
    }
    // Bricks on the outer faces of the grid touch the outside too.
    for (let cell = 0; cell < this.N; cell++) if (this.kind[cell] === BRICK && this.touchesOutside(cell)) this.setExposed(cell, true);
  }

  xyz(cell: number): [number, number, number] {
    const X = this.X;
    return [cell % X, Math.floor(cell / (X * this.Z)), Math.floor(cell / X) % this.Z];
  }

  id(i: number, j: number, k: number): number {
    if (i < 0 || j < 0 || k < 0 || i >= this.X || j >= this.Y || k >= this.Z) return -1;
    return (j * this.Z + k) * this.X + i;
  }

  /** True if the brick has a face on the grid's outer boundary (not the bottom). */
  private touchesOutside(cell: number): boolean {
    const X = this.X;
    const i = cell % X;
    const k = Math.floor(cell / X) % this.Z;
    const j = Math.floor(cell / (X * this.Z));
    return i === 0 || i === X - 1 || k === 0 || k === this.Z - 1 || j === this.Y - 1;
  }

  /** The six face neighbours (-1 outside the grid). */
  neighbours(cell: number, out: Int32Array) {
    const X = this.X;
    const XZ = X * this.Z;
    const i = cell % X;
    const k = Math.floor(cell / X) % this.Z;
    const j = Math.floor(cell / XZ);
    out[0] = i > 0 ? cell - 1 : -1;
    out[1] = i < X - 1 ? cell + 1 : -1;
    out[2] = k > 0 ? cell - X : -1;
    out[3] = k < this.Z - 1 ? cell + X : -1;
    out[4] = j > 0 ? cell - XZ : -1;
    out[5] = j < this.Y - 1 ? cell + XZ : -1;
  }

  private nb = new Int32Array(6);

  private setExposed(cell: number, on: boolean) {
    const at = this.exposedAt[cell];
    if (on === at >= 0) return;
    if (on) {
      this.exposedAt[cell] = this.exposedCount;
      this.exposedList[this.exposedCount++] = cell;
    } else {
      const last = this.exposedList[--this.exposedCount];
      this.exposedList[at] = last;
      this.exposedAt[last] = at;
      this.exposedAt[cell] = -1;
    }
    this.onExpose?.(cell, on);
  }

  isExposed(cell: number): boolean {
    return this.exposedAt[cell] >= 0;
  }

  /** Mark a sealed pocket as open air, and the bricks around it as exposed. */
  private openFrom(start: number) {
    const st = this.stack;
    let n = 0;
    st[n++] = start;
    this.kind[start] = AIR;
    const nb = new Int32Array(6);
    while (n) {
      const cell = st[--n];
      this.neighbours(cell, nb);
      for (let q = 0; q < 6; q++) {
        const o = nb[q];
        if (o < 0) continue;
        const kd = this.kind[o];
        if (kd === SEALED) {
          this.kind[o] = AIR;
          st[n++] = o;
        } else if (kd === BRICK) this.setExposed(o, true);
      }
    }
  }

  /** Take a brick out. Returns false if it wasn't a brick. */
  remove(cell: number): boolean {
    if (this.kind[cell] !== BRICK) return false;
    this.kind[cell] = SEALED;
    this.setExposed(cell, false);
    this.bricks--;
    const nb = this.nb;
    this.neighbours(cell, nb);
    let open = this.touchesOutside(cell);
    for (let q = 0; q < 6 && !open; q++) if (nb[q] >= 0 && this.kind[nb[q]] === AIR) open = true;
    if (open) this.openFrom(cell);
    return true;
  }

  /**
   * Bricks no longer joined (face to face, through other bricks) to an
   * anchor. They fall off.
   */
  findLoose(): number[] {
    const st = this.stack;
    const stamp = ++this.stamp;
    const mark = this.mark;
    let n = 0;
    for (let cell = 0; cell < this.N; cell++)
      if (this.kind[cell] === BRICK && this.anchor[cell]) {
        mark[cell] = stamp;
        st[n++] = cell;
      }
    const nb = new Int32Array(6);
    while (n) {
      const cell = st[--n];
      this.neighbours(cell, nb);
      for (let q = 0; q < 6; q++) {
        const o = nb[q];
        if (o >= 0 && this.kind[o] === BRICK && mark[o] !== stamp) {
          mark[o] = stamp;
          st[n++] = o;
        }
      }
    }
    const loose: number[] = [];
    for (let cell = 0; cell < this.N; cell++) if (this.kind[cell] === BRICK && mark[cell] !== stamp) loose.push(cell);
    return loose;
  }

  /**
   * The `count` bricks nearest to a point (grid space), within `maxR`. This is
   * the scoop: a round dent around where you tapped.
   */
  nearest(px: number, py: number, pz: number, count: number, maxR: number, rnd: () => number): number[] {
    const r = Math.ceil(maxR);
    const ci = Math.floor(px);
    const cj = Math.floor(py);
    const ck = Math.floor(pz);
    const found: { c: number; d: number }[] = [];
    const r2 = maxR * maxR;
    for (let j = Math.max(0, cj - r); j <= Math.min(this.Y - 1, cj + r); j++)
      for (let k = Math.max(0, ck - r); k <= Math.min(this.Z - 1, ck + r); k++)
        for (let i = Math.max(0, ci - r); i <= Math.min(this.X - 1, ci + r); i++) {
          const cell = (j * this.Z + k) * this.X + i;
          if (this.kind[cell] !== BRICK) continue;
          const dx = i + 0.5 - px;
          const dy = j + 0.5 - py;
          const dz = k + 0.5 - pz;
          const d = dx * dx + dy * dy + dz * dz;
          if (d <= r2) found.push({ c: cell, d: d + rnd() * 0.35 });
        }
    found.sort((a, b) => a.d - b.d);
    const out: number[] = [];
    for (let q = 0; q < found.length && out.length < count; q++) out.push(found[q].c);
    return out;
  }

  /** The point just outside an exposed brick's open face, for aiming at it. */
  faceOf(cell: number): [number, number, number] {
    const [i, j, k] = this.xyz(cell);
    const nb = this.nb;
    this.neighbours(cell, nb);
    const dirs = [
      [-1, 0, 0],
      [1, 0, 0],
      [0, 0, -1],
      [0, 0, 1],
      [0, -1, 0],
      [0, 1, 0],
    ];
    for (let q = 0; q < 6; q++) {
      const o = nb[q];
      if (q === 4 && o < 0) continue;
      if (o < 0 || this.kind[o] === AIR) {
        const d = dirs[q];
        return [i + 0.5 + d[0] * 0.45, j + 0.5 + d[1] * 0.45, k + 0.5 + d[2] * 0.45];
      }
    }
    return [i + 0.5, j + 0.5, k + 0.5];
  }

  /**
   * Walk a ray through the grid (grid space). Returns the first brick or
   * core cell it enters, or -1.
   */
  raycast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
    // Clip the ray to the grid box first.
    let t0 = 0;
    let t1 = 1e9;
    const lo = [0, 0, 0];
    const hi = [this.X, this.Y, this.Z];
    const o = [ox, oy, oz];
    const d = [dx, dy, dz];
    for (let a = 0; a < 3; a++) {
      if (Math.abs(d[a]) < 1e-9) {
        if (o[a] < lo[a] || o[a] > hi[a]) return -1;
        continue;
      }
      let ta = (lo[a] - o[a]) / d[a];
      let tb = (hi[a] - o[a]) / d[a];
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta);
      t1 = Math.min(t1, tb);
      if (t0 > t1) return -1;
    }
    const t = t0 + 1e-6;
    const p = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    const cell = [0, 0, 0];
    const step = [0, 0, 0];
    const tMax = [0, 0, 0];
    const tDelta = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      cell[a] = Math.min(hi[a] - 1, Math.max(0, Math.floor(p[a])));
      step[a] = d[a] > 0 ? 1 : -1;
      tDelta[a] = Math.abs(d[a]) < 1e-9 ? 1e9 : Math.abs(1 / d[a]);
      const next = d[a] > 0 ? cell[a] + 1 : cell[a];
      tMax[a] = Math.abs(d[a]) < 1e-9 ? 1e9 : t + (next - p[a]) / d[a];
    }
    for (let guard = 0; guard < 512; guard++) {
      const id = (cell[1] * this.Z + cell[2]) * this.X + cell[0];
      const kd = this.kind[id];
      if (kd === BRICK || kd === CORE) return id;
      const a = tMax[0] < tMax[1] ? (tMax[0] < tMax[2] ? 0 : 2) : tMax[1] < tMax[2] ? 1 : 2;
      cell[a] += step[a];
      if (cell[a] < 0 || cell[a] >= hi[a]) return -1;
      tMax[a] += tDelta[a];
    }
    return -1;
  }

  /** Every brick still standing. */
  allBricks(): number[] {
    const out: number[] = [];
    for (let cell = 0; cell < this.N; cell++) if (this.kind[cell] === BRICK) out.push(cell);
    return out;
  }

  /** Bricks gone, as a bit string in base 64 (for saves). */
  removedMask(original: Uint8Array): string {
    let bits = '';
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    let acc = 0;
    let nb = 0;
    for (let cell = 0; cell < this.N; cell++) {
      if (!original[cell]) continue;
      acc = (acc << 1) | (this.kind[cell] === BRICK ? 0 : 1);
      if (++nb === 6) {
        bits += chars[acc];
        acc = 0;
        nb = 0;
      }
    }
    if (nb) bits += chars[acc << (6 - nb)];
    return bits;
  }

  /** Which cells start as bricks (1) — the key for removedMask. */
  brickMap(): Uint8Array {
    const m = new Uint8Array(this.N);
    for (let cell = 0; cell < this.N; cell++) m[cell] = this.kind[cell] === BRICK ? 1 : 0;
    return m;
  }

  /** Bricks listed in a removedMask (call on a fresh grid). */
  static maskCells(original: Uint8Array, mask: string): number[] {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const out: number[] = [];
    let q = 0;
    for (let cell = 0; cell < original.length; cell++) {
      if (!original[cell]) continue;
      const ch = chars.indexOf(mask[Math.floor(q / 6)] ?? 'A');
      if ((ch >> (5 - (q % 6))) & 1) out.push(cell);
      q++;
    }
    return out;
  }
}
