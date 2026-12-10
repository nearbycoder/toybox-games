// The bench, the arm and the program runner. Pure logic: no DOM, so the level
// checker can run it under Node. Erasable TypeScript only (no enums).

/** Brick colours, as level-text letters. */
export type Color = 'r' | 'y' | 'b' | 'g' | 'w' | 'o';
export const COLORS: Color[] = ['r', 'y', 'b', 'g', 'w', 'o'];

/**
 * Commands.
 *  L/R  step left/right    G grab    D drop    T turn the held brick
 *  H    glide to the left end (home)            E glide to the right end
 *  S    seek: glide right until a brick to grab (empty claw) or a brick of the
 *       held colour (full claw) is below, or the rail ends
 */
export type Op = 'L' | 'R' | 'G' | 'D' | 'T' | 'H' | 'E' | 'S';
export const OPS: Op[] = ['G', 'D', 'L', 'R', 'T', 'H', 'E', 'S'];

export type Node = { op: Op } | { rep: number; body: Node[] };
export type Program = Node[];

export const MAX_BRICKS = 12;
export const MAX_DEPTH = 2; // repeats inside repeats, at most this deep
export const MAX_STEPS = 600;

export interface Brick {
  id: number;
  c: Color;
  len: 1 | 2 | 3;
  stand: boolean; // true: the long side points up
  x: number; // bottom-left cell
  y: number;
}

/** A brick in the claw. Cells are relative to the grip, dy <= 0 (hanging below). */
export interface Held {
  b: Brick;
  stand: boolean;
  off: number; // lying: column of the brick's left cell relative to the grip (0 or less)
}

export interface State {
  w: number;
  h: number;
  x: number; // arm column
  held: Held | null;
  bricks: Brick[]; // placed bricks
}

export function cellsOf(b: { len: number; stand: boolean; x: number; y: number }): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < b.len; i++) out.push(b.stand ? [b.x, b.y + i] : [b.x + i, b.y]);
  return out;
}

export function heldCells(hd: Held): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < hd.b.len; i++) out.push(hd.stand ? [0, -i] : [hd.off + i, 0]);
  return out;
}

export function cloneState(s: State): State {
  return {
    w: s.w,
    h: s.h,
    x: s.x,
    held: s.held ? { b: { ...s.held.b }, stand: s.held.stand, off: s.held.off } : null,
    bricks: s.bricks.map((b) => ({ ...b })),
  };
}

/** grid[x][y] = index into bricks, or -1. */
export function gridOf(s: State): number[][] {
  const g: number[][] = [];
  for (let x = 0; x < s.w; x++) g.push(new Array(s.h + 4).fill(-1));
  s.bricks.forEach((b, i) => {
    for (const [cx, cy] of cellsOf(b)) if (g[cx]) g[cx][cy] = i;
  });
  return g;
}

/** Height of column x: the first free row above its highest brick. */
export function colTop(g: number[][], x: number): number {
  const col = g[x];
  for (let y = col.length - 1; y >= 0; y--) if (col[y] >= 0) return y + 1;
  return 0;
}

// ---------- level text ----------

/**
 * Rows top to bottom. '.' empty; a lowercase colour letter is a 1x1 brick; an
 * uppercase letter starts a long brick: followed by '=' (one or two) it lies
 * to the right, with '|' (one or two) above it, it stands.
 */
export function parseBench(rows: string[], h: number): Brick[] {
  const H = rows.length;
  const w = rows[0].length;
  const at = (x: number, y: number) => (y >= 0 && y < H && x >= 0 && x < w ? rows[H - 1 - y][x] : '.');
  const out: Brick[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < w; x++) {
      const ch = at(x, y);
      if (ch === '.' || ch === '=' || ch === '|') continue;
      const lower = ch.toLowerCase() as Color;
      if (!COLORS.includes(lower)) throw new Error(`bad brick '${ch}'`);
      if (ch === lower) {
        out.push({ id: out.length, c: lower, len: 1, stand: false, x, y });
        continue;
      }
      let len = 1;
      let stand = false;
      if (at(x + 1, y) === '=') {
        len = at(x + 2, y) === '=' ? 3 : 2;
      } else if (at(x, y + 1) === '|') {
        stand = true;
        len = at(x, y + 2) === '|' ? 3 : 2;
      } else throw new Error(`long brick '${ch}' at ${x},${y} has no '=' or '|'`);
      out.push({ id: out.length, c: lower, len: len as 2 | 3, stand, x, y });
    }
  }
  if (H > h) throw new Error('bench rows taller than h');
  return out;
}

/** A canonical key for a bench, for comparing with the blueprint. */
export function benchKey(bricks: Brick[]): string {
  return bricks
    .map((b) => `${b.c}${b.len}${b.len > 1 && b.stand ? 's' : 'l'}@${b.x},${b.y}`)
    .sort()
    .join(' ');
}

// ---------- stepping ----------

export type ErrCode = 'wall' | 'full' | 'empty' | 'nothing' | 'blocked' | 'tall' | 'turnwall' | 'limit';

export const ERR_TEXT: Record<ErrCode, string> = {
  wall: 'Bump! That’s the end of the rail.',
  full: 'The claw is already holding a brick.',
  empty: 'The claw is empty. Grab a brick first.',
  nothing: 'Nothing here to grab.',
  blocked: 'Something is sitting on that brick.',
  tall: 'Too tall! That would hit the rail.',
  turnwall: 'No room to turn here: the brick would hit the end.',
  limit: 'The arm ran out of time.',
};

export type Ev =
  | { k: 'move'; from: number; to: number }
  | { k: 'grab'; x: number; brick: Brick; held: Held }
  | { k: 'drop'; x: number; brick: Brick }
  | { k: 'turn'; before: Held; after: Held }
  | { k: 'err'; code: ErrCode; x: number; tryTo?: number };

function heldSpan(hd: Held | null): [number, number] {
  if (!hd) return [0, 0];
  let lo = 0;
  let hi = 0;
  for (const [dx] of heldCells(hd)) {
    lo = Math.min(lo, dx);
    hi = Math.max(hi, dx);
  }
  return [lo, hi];
}

function canBeAt(s: State, x: number): boolean {
  const [lo, hi] = heldSpan(s.held);
  return x + lo >= 0 && x + hi <= s.w - 1;
}

/** Run one command on s (mutating it). Returns what happened. */
export function step(s: State, op: Op): Ev {
  switch (op) {
    case 'L':
    case 'R': {
      const to = s.x + (op === 'L' ? -1 : 1);
      if (!canBeAt(s, to)) return { k: 'err', code: 'wall', x: s.x, tryTo: to };
      const from = s.x;
      s.x = to;
      return { k: 'move', from, to };
    }
    case 'H':
    case 'E': {
      const from = s.x;
      const d = op === 'H' ? -1 : 1;
      while (canBeAt(s, s.x + d)) s.x += d;
      return { k: 'move', from, to: s.x };
    }
    case 'S': {
      const from = s.x;
      while (canBeAt(s, s.x + 1)) {
        s.x += 1;
        const g = gridOf(s);
        const top = colTop(g, s.x);
        if (top === 0) continue;
        if (!s.held) break;
        const b = s.bricks[g[s.x][top - 1]];
        if (b.c === s.held.b.c) break;
      }
      return { k: 'move', from, to: s.x };
    }
    case 'G': {
      if (s.held) return { k: 'err', code: 'full', x: s.x };
      const g = gridOf(s);
      const top = colTop(g, s.x);
      if (top === 0) return { k: 'err', code: 'nothing', x: s.x };
      const bi = g[s.x][top - 1];
      const b = s.bricks[bi];
      for (const [cx, cy] of cellsOf(b)) {
        const above = g[cx][cy + 1];
        if (above >= 0 && above !== bi) return { k: 'err', code: 'blocked', x: s.x };
      }
      s.bricks.splice(bi, 1);
      const held: Held = { b, stand: b.len > 1 && b.stand, off: b.len > 1 && !b.stand ? b.x - s.x : 0 };
      s.held = held;
      return { k: 'grab', x: s.x, brick: { ...b }, held: { ...held, b: { ...b } } };
    }
    case 'D': {
      if (!s.held) return { k: 'err', code: 'empty', x: s.x };
      const hd = s.held;
      const g = gridOf(s);
      const rel = heldCells(hd);
      // Lowest held cell per column, then the grip height that rests on everything.
      const minDy = new Map<number, number>();
      for (const [dx, dy] of rel) minDy.set(dx, Math.min(minDy.get(dx) ?? 0, dy));
      let gy = -Infinity;
      for (const [dx, dy] of minDy) gy = Math.max(gy, colTop(g, s.x + dx) - dy);
      let maxY = -Infinity;
      let minX = Infinity;
      let minY = Infinity;
      for (const [dx, dy] of rel) {
        maxY = Math.max(maxY, gy + dy);
        minX = Math.min(minX, s.x + dx);
        minY = Math.min(minY, gy + dy);
      }
      if (maxY > s.h - 1) return { k: 'err', code: 'tall', x: s.x };
      const b: Brick = { ...hd.b, stand: hd.stand, x: minX, y: minY };
      s.bricks.push(b);
      s.held = null;
      return { k: 'drop', x: s.x, brick: { ...b } };
    }
    case 'T': {
      if (!s.held) return { k: 'err', code: 'empty', x: s.x };
      const before: Held = { ...s.held, b: { ...s.held.b } };
      if (s.held.b.len === 1) return { k: 'turn', before, after: before };
      const next: Held = s.held.stand ? { b: s.held.b, stand: false, off: 0 } : { b: s.held.b, stand: true, off: 0 };
      const trial: State = { ...s, held: next };
      if (!canBeAt(trial, s.x)) return { k: 'err', code: 'turnwall', x: s.x };
      s.held = next;
      return { k: 'turn', before, after: { ...next, b: { ...next.b } } };
    }
  }
}

// ---------- programs ----------

/** Bricks a program uses: every command and every repeat head. */
export function countBricks(p: Program): number {
  let n = 0;
  for (const nd of p) n += 'op' in nd ? 1 : 1 + countBricks(nd.body);
  return n;
}

export function depthOf(p: Program): number {
  let d = 0;
  for (const nd of p) if ('rep' in nd) d = Math.max(d, 1 + depthOf(nd.body));
  return d;
}

/** "G 3(R) D" style text, used for stored solutions and saves. */
export function parseProgram(src: string): Program {
  const toks = src.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter(Boolean);
  let i = 0;
  const list = (): Program => {
    const out: Program = [];
    while (i < toks.length && toks[i] !== ')') {
      const t = toks[i++];
      if (/^\d+$/.test(t)) {
        if (toks[i++] !== '(') throw new Error(`expected ( after ${t}`);
        const body = list();
        if (toks[i++] !== ')') throw new Error('expected )');
        out.push({ rep: Number(t), body });
      } else if ((OPS as string[]).includes(t)) out.push({ op: t as Op });
      else throw new Error(`bad token ${t}`);
    }
    return out;
  };
  const p = list();
  if (i !== toks.length) throw new Error('unbalanced )');
  return p;
}

export function formatProgram(p: Program): string {
  return p.map((nd) => ('op' in nd ? nd.op : `${nd.rep}(${formatProgram(nd.body)})`)).join(' ');
}

// ---------- running ----------

export interface Level {
  id: string;
  name: string;
  w: number;
  h: number;
  arm: number;
  start: Brick[];
  goal: Brick[];
  goalKey: string;
}

export function initialState(lv: Level): State {
  return { w: lv.w, h: lv.h, x: lv.arm, held: null, bricks: lv.start.map((b) => ({ ...b })) };
}

export function solved(s: State, lv: Level): boolean {
  return !s.held && benchKey(s.bricks) === lv.goalKey;
}

/** One executed command, with where it sits in the program. */
export interface TraceStep {
  op: Op;
  path: number[]; // index path to the command node
  loops: { path: number[]; i: number; n: number }[]; // the repeats around it, with the pass number
  ev: Ev;
  after: State;
}

export interface RunResult {
  steps: TraceStep[];
  outcome: 'solved' | 'error' | 'finished' | 'limit';
  err?: ErrCode;
}

/** Runs the whole program from the level start, stopping as soon as the model matches. */
export function run(lv: Level, prog: Program, keepStates = true): RunResult {
  const s = initialState(lv);
  const steps: TraceStep[] = [];
  let outcome: RunResult['outcome'] = 'finished';
  let err: ErrCode | undefined;
  const loops: { path: number[]; i: number; n: number }[] = [];
  const walk = (p: Program, base: number[]): boolean => {
    for (let k = 0; k < p.length; k++) {
      const nd = p[k];
      const path = [...base, k];
      if ('rep' in nd) {
        for (let i = 0; i < nd.rep; i++) {
          loops.push({ path, i, n: nd.rep });
          const stop = walk(nd.body, path);
          loops.pop();
          if (stop) return true;
        }
        continue;
      }
      if (steps.length >= MAX_STEPS) {
        outcome = 'limit';
        err = 'limit';
        return true;
      }
      const ev = step(s, nd.op);
      steps.push({ op: nd.op, path, loops: loops.map((l) => ({ ...l })), ev, after: keepStates ? cloneState(s) : (null as unknown as State) });
      if (ev.k === 'err') {
        outcome = 'error';
        err = ev.code;
        return true;
      }
      if (solved(s, lv)) {
        outcome = 'solved';
        return true;
      }
    }
    return false;
  };
  walk(prog, []);
  return { steps, outcome, err };
}
