import { PARTS } from './parts';
import type { Course, PartKind, Placed } from './types';

const key = (c: number, r: number) => `${c},${r}`;
const NB = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export type PlaceError = 'occupied' | 'bowl' | 'loose' | 'none-left' | 'wheel-crowd' | 'holder-roof' | 'outside';

export const PLACE_ERROR_TEXT: Record<PlaceError, string> = {
  occupied: 'That slot is taken.',
  bowl: 'The fishbowl needs that space.',
  loose: 'Parts must touch the cart.',
  'none-left': 'None of those left in the kit.',
  'wheel-crowd': 'Big wheels need room: no wheels right next to them.',
  'holder-roof': 'The bowl needs open space above the holder.',
  outside: 'Outside the build area.',
};

/**
 * The cart being built: placement rules, connectivity and kit counts.
 * Pure data, no rendering or physics.
 */
export class Build {
  parts: Placed[] = [];
  constructor(readonly course: Course) {
    for (const f of course.fixed ?? []) this.parts.push({ ...f, fixed: true });
  }

  static from(course: Course, placed: Placed[]): Build {
    const b = new Build(course);
    for (const p of placed) if (!p.fixed) b.parts.push({ kind: p.kind, c: p.c, r: p.r });
    return b;
  }

  get cols() {
    return this.course.grid.cols;
  }
  get rows() {
    return this.course.grid.rows;
  }

  at(c: number, r: number): Placed | undefined {
    return this.parts.find((p) => p.c === c && p.r === r);
  }

  holder(): Placed | undefined {
    return this.parts.find((p) => p.kind === 'holder');
  }

  /** The cell the bowl occupies (above the holder), if any. */
  bowlCell(): { c: number; r: number } | null {
    const h = this.holder();
    return h ? { c: h.c, r: h.r + 1 } : null;
  }

  used(kind: PartKind): number {
    return this.parts.filter((p) => p.kind === kind && !p.fixed).length;
  }

  left(kind: PartKind): number {
    return (this.course.kit[kind] ?? 0) - this.used(kind);
  }

  /** Parts placed by the player (fixed ones excluded). */
  count(): number {
    return this.parts.filter((p) => !p.fixed).length;
  }

  private isWheel(k: PartKind) {
    return k === 'wheel' || k === 'bigwheel';
  }

  canPlace(kind: PartKind, c: number, r: number): PlaceError | null {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 'outside';
    if (this.left(kind) <= 0) return 'none-left';
    if (this.at(c, r)) return 'occupied';
    const bowl = this.bowlCell();
    if (bowl && bowl.c === c && bowl.r === r) return 'bowl';
    if (kind === 'holder') {
      if (this.at(c, r + 1)) return 'holder-roof';
    }
    if (this.isWheel(kind)) {
      for (const [dc, dr] of NB) {
        const n = this.at(c + dc, r + dr);
        if (!n) continue;
        if (kind === 'bigwheel' && this.isWheel(n.kind)) return 'wheel-crowd';
        if (n.kind === 'bigwheel') return 'wheel-crowd';
      }
    }
    if (this.parts.length === 0) return null;
    const def = PARTS[kind];
    let touches = false;
    for (const [dc, dr] of NB) {
      const n = this.at(c + dc, r + dr);
      if (!n) continue;
      // Blocks join blocks and wheels; wheels join blocks only.
      if (PARTS[n.kind].block || def.block) touches = true;
    }
    return touches ? null : 'loose';
  }

  place(kind: PartKind, c: number, r: number): PlaceError | null {
    const err = this.canPlace(kind, c, r);
    if (err) return err;
    this.parts.push({ kind, c, r });
    return null;
  }

  /** Remove a part; parts left hanging go back too. Returns everything removed. */
  remove(c: number, r: number): Placed[] {
    const p = this.at(c, r);
    if (!p || p.fixed) return [];
    this.parts = this.parts.filter((x) => x !== p);
    const loose = this.looseParts();
    this.parts = this.parts.filter((x) => !loose.includes(x));
    return [p, ...loose];
  }

  /** What `remove(c, r)` would take off, without changing the cart. */
  wouldRemove(c: number, r: number): Placed[] {
    const keep = this.parts;
    const gone = this.remove(c, r);
    this.parts = keep;
    return gone;
  }

  clear(): Placed[] {
    const gone = this.parts.filter((p) => !p.fixed);
    this.parts = this.parts.filter((p) => p.fixed);
    return gone;
  }

  /** Parts not connected to the main body (the one with the holder, else the fixed parts, else the biggest). */
  looseParts(): Placed[] {
    if (this.parts.length === 0) return [];
    const comps = this.components();
    if (comps.length <= 1) return [];
    const score = (comp: Placed[]) =>
      (comp.some((p) => p.kind === 'holder') ? 1000 : 0) + (comp.some((p) => p.fixed) ? 500 : 0) + comp.length;
    comps.sort((a, b) => score(b) - score(a));
    return comps.slice(1).flat().filter((p) => !p.fixed);
  }

  components(): Placed[][] {
    const seen = new Set<Placed>();
    const out: Placed[][] = [];
    const byKey = new Map(this.parts.map((p) => [key(p.c, p.r), p]));
    for (const start of this.parts) {
      if (seen.has(start)) continue;
      const comp: Placed[] = [];
      const stack = [start];
      seen.add(start);
      while (stack.length) {
        const p = stack.pop()!;
        comp.push(p);
        for (const [dc, dr] of NB) {
          const n = byKey.get(key(p.c + dc, p.r + dr));
          if (!n || seen.has(n)) continue;
          if (!PARTS[p.kind].block && !PARTS[n.kind].block) continue;
          seen.add(n);
          stack.push(n);
        }
      }
      out.push(comp);
    }
    return out;
  }

  /** Null when the cart can go; otherwise what's missing. */
  readyError(): string | null {
    if (!this.holder()) return 'Add the bowl holder first.';
    if (this.components().length > 1) return 'Some parts are not attached.';
    return null;
  }

  encode(): string {
    return encodeParts(this.parts.filter((p) => !p.fixed));
  }

  static decode(course: Course, s: string): Build {
    const b = new Build(course);
    for (const p of decodeParts(s)) if (!b.canPlace(p.kind, p.c, p.r)) b.parts.push(p);
    return b;
  }
}

const CODE: Record<PartKind, string> = { brick: 'k', wheel: 'w', bigwheel: 'W', holder: 'h', spring: 's', balloon: 'b', fan: 'f' };
const KIND: Record<string, PartKind> = Object.fromEntries(Object.entries(CODE).map(([k, v]) => [v, k as PartKind]));

/** Compact build text: "k01.h11.w00" = brick at col 0 row 1, holder at 1,1, wheel at 0,0. */
export function encodeParts(parts: Placed[]): string {
  return parts.map((p) => `${CODE[p.kind]}${p.c}${p.r}`).join('.');
}

export function decodeParts(s: string, fixed = false): Placed[] {
  const out: Placed[] = [];
  if (!s) return out;
  for (const tok of s.split('.')) {
    const m = /^([kwWhsbf])(\d)(\d)$/.exec(tok.trim());
    if (!m) continue;
    out.push(fixed ? { kind: KIND[m[1]], c: Number(m[2]), r: Number(m[3]), fixed: true } : { kind: KIND[m[1]], c: Number(m[2]), r: Number(m[3]) });
  }
  return out;
}

/** Order parts so each one can be placed after the ones before it (null if impossible). */
export function placementOrder(course: Course, parts: Placed[]): Placed[] | null {
  const b = new Build(course);
  const left = parts.filter((p) => !p.fixed).map((p) => ({ kind: p.kind, c: p.c, r: p.r }));
  const out: Placed[] = [];
  // Holder first only if nothing else can go; blocks before wheels keeps big-wheel rules simple.
  const rank = (p: Placed) => (PARTS[p.kind].block ? 0 : 1);
  left.sort((a, b2) => rank(a) - rank(b2));
  while (left.length) {
    const i = left.findIndex((p) => b.canPlace(p.kind, p.c, p.r) === null);
    if (i < 0) return null;
    const [p] = left.splice(i, 1);
    b.place(p.kind, p.c, p.r);
    out.push(p);
  }
  return out;
}
