// "Show me a step": the simplest tower the player can place right now, and
// why, in one short line. Uses the same deductions as the solver.
import { bit, boundMask, fullMask, lineOptions, linesFor, perms, popcount, single, solve, type Line, type Puzzle, type Side } from './towers';

export type StepKind = 'wrong' | 'clue1' | 'clueN' | 'last' | 'latin' | 'hidden' | 'bound' | 'line' | 'reveal';

export interface Step {
  kind: StepKind;
  cell: number;
  value: number;
  text: string;
  /** Cells to outline (besides the target). */
  cells: number[];
  clues: { side: Side; index: number }[];
}

const lineName = (ln: Line) => (ln.kind === 'row' ? 'row' : 'column');
const lower = (t: string) => t[0].toLowerCase() + t.slice(1);

/**
 * Why the tower in `cell` can't stay, judged only from the right towers on the
 * board: a repeat in its row or column, or one clue it breaks. Null when
 * nothing on the board rules it out yet. Round 2 playtest: Check mistakes
 * "took my wrong tower away before I could compare it with the clue".
 */
export function whyWrong(p: Puzzle, grid: number[], cell: number): { text: string; cells: number[]; clues: { side: Side; index: number }[] } | null {
  const { n, solution } = p;
  const v = grid[cell];
  if (!v) return null;
  const g = grid.map((x, i) => (x && x === solution[i] ? x : 0));
  const lines = linesFor(n);
  for (const ln of [lines[Math.floor(cell / n)], lines[n + (cell % n)]]) {
    const twin = ln.cells.find((j) => j !== cell && g[j] === v);
    if (twin !== undefined) return { text: `This ${lineName(ln)} already has a ${v}.`, cells: [twin], clues: [] };
  }
  const cand = new Array<number>(n * n).fill(fullMask(n));
  for (let i = 0; i < n * n; i++) if (g[i]) cand[i] = bit(g[i]);
  for (const ln of lines)
    for (const i of ln.cells) {
      if (!g[i]) continue;
      for (const j of ln.cells) if (j !== i && !g[j]) cand[j] &= ~bit(g[i]);
    }
  const r = reasonFor(p, cand, cell, v);
  if (!r) return null;
  const m = marks(p, [r], cell);
  return { text: `With a ${v} here, ${rest(p, r, true)}${forcedNote(p, r, cell)}.`, cells: m.cells, clues: m.clues };
}

export function nextStep(p: Puzzle, grid: number[]): Step | null {
  const { n, clues, solution } = p;
  const lines = linesFor(n);
  // 1. A tower that can't be right comes first.
  for (let i = 0; i < n * n; i++) {
    if (grid[i] && grid[i] !== solution[i]) {
      const why = whyWrong(p, grid, i);
      return why
        ? { kind: 'wrong', cell: i, value: solution[i], text: `This ${grid[i]} can’t stay: ${lower(why.text)} Take it off and look again.`, cells: why.cells, clues: why.clues }
        : { kind: 'wrong', cell: i, value: solution[i], text: 'This tower doesn’t fit. Take it off and look again.', cells: [], clues: [] };
    }
  }
  const empty = (i: number) => !grid[i];
  if (!grid.some((v, i) => !v && !p.givens.includes(i))) return null;

  // 2. Clue 1 and clue n.
  for (const ln of lines) {
    for (const [side, rev] of [[ln.startSide, false], [ln.endSide, true]] as [Side, boolean][]) {
      const c = clues[side][ln.index];
      if (!c) continue;
      const cells = rev ? [...ln.cells].reverse() : ln.cells;
      if (c === 1 && empty(cells[0])) {
        return { kind: 'clue1', cell: cells[0], value: n, text: `A 1 means only one tower is seen, so the tallest (${n}) stands first.`, cells: [], clues: [{ side, index: ln.index }] };
      }
      if (c === n) {
        const d = cells.findIndex((i) => empty(i));
        if (d >= 0) return { kind: 'clueN', cell: cells[d], value: d + 1, text: `${n} seen means every tower shows: they rise 1 to ${n} from here.`, cells: cells.filter((_, k) => k < d), clues: [{ side, index: ln.index }] };
      }
    }
  }

  // 3. Latin only: last empty square of a line, naked singles, hidden singles.
  const cand = new Array<number>(n * n).fill(fullMask(n));
  for (let i = 0; i < n * n; i++) if (grid[i]) cand[i] = bit(grid[i]);
  for (const ln of lines)
    for (const i of ln.cells) {
      if (!grid[i]) continue;
      for (const j of ln.cells) if (j !== i && !grid[j]) cand[j] &= ~bit(grid[i]);
    }
  for (const ln of lines) {
    const left = ln.cells.filter(empty);
    if (left.length === 1) {
      const v = single(cand[left[0]]);
      if (v) return { kind: 'last', cell: left[0], value: v, text: `Only ${v} is missing from this ${lineName(ln)}.`, cells: ln.cells.filter((i) => i !== left[0]), clues: [] };
    }
  }
  for (let i = 0; i < n * n; i++) {
    const v = single(cand[i]);
    if (empty(i) && v) {
      const r = Math.floor(i / n);
      const c = i % n;
      const peers = [...lines[r].cells, ...lines[n + c].cells].filter((j) => j !== i && grid[j]);
      return { kind: 'latin', cell: i, value: v, text: `Only ${v} is left here: its row and column use the other heights.`, cells: peers, clues: [] };
    }
  }
  const hidden = hiddenSingle(n, cand, lines, grid);
  if (hidden) {
    const { ln, cell, v } = hidden;
    return { kind: 'hidden', cell, value: v, text: `This ${lineName(ln)} needs a ${v}, and it only fits here.`, cells: ln.cells.filter((j) => j !== cell), clues: [] };
  }

  // 4–5. Clue bounds, then whole-line reasoning. Collect every tower these
  // settle, then show the one whose alternatives can each be ruled out by a
  // single clue the player can check, and say how ("a 5 here would let the 3
  // on the left see only 2"). Round 1 playtesters stalled on the first 5×5
  // when the step only said the clues "rule out the others".
  type Found = { cell: number; v: number; kind: 'bound' | 'line'; text: string; clues: { side: Side; index: number }[]; cells: number[] };
  const found: Found[] = [];
  const seen = new Set<number>();
  const bounded = cand.slice();
  const boundBy = new Map<number, { side: Side; index: number }>();
  for (const ln of lines) {
    for (const [side, rev] of [[ln.startSide, false], [ln.endSide, true]] as [Side, boolean][]) {
      const c = clues[side][ln.index];
      if (!c) continue;
      for (let d = 0; d < n; d++) {
        const i = rev ? ln.cells[n - 1 - d] : ln.cells[d];
        const m = bounded[i] & boundMask(n, c, d);
        if (m !== bounded[i]) {
          bounded[i] = m;
          boundBy.set(i, { side, index: ln.index });
        }
      }
    }
  }
  settle(n, bounded, lines);
  for (let i = 0; i < n * n; i++) {
    const v = single(bounded[i]);
    if (empty(i) && v && v === solution[i] && !seen.has(i)) {
      seen.add(i);
      const by = boundBy.get(i);
      found.push({ cell: i, v, kind: 'bound', text: by ? `Only ${v} fits: a taller tower here would hide too much from that clue.` : `Only ${v} fits here once the clues rule out the others.`, cells: [], clues: by ? [by] : [] });
    }
  }
  const hb = hiddenSingle(n, bounded, lines, grid);

  const work = bounded.slice();
  for (let pass = 0; pass < 30; pass++) {
    let changed = false;
    for (const ln of lines) {
      const cs = clues[ln.startSide][ln.index];
      const ce = clues[ln.endSide][ln.index];
      const { union } = lineOptions(n, work, ln, cs, ce);
      let narrowed = false;
      for (let k = 0; k < n; k++) {
        const i = ln.cells[k];
        const m = work[i] & union[k];
        if (m !== work[i]) {
          work[i] = m;
          narrowed = true;
        }
      }
      if (!narrowed) continue;
      changed = true;
      settle(n, work, lines);
      for (let i = 0; i < n * n; i++) {
        const v = single(work[i]);
        if (empty(i) && v && v === solution[i] && !seen.has(i)) {
          seen.add(i);
          const inLine = ln.cells.includes(i);
          const cl: { side: Side; index: number }[] = [];
          if (inLine && cs) cl.push({ side: ln.startSide, index: ln.index });
          if (inLine && ce) cl.push({ side: ln.endSide, index: ln.index });
          const what = cl.length === 2 ? 'both clues' : cl.length === 1 ? 'its clue' : 'the heights left';
          found.push(
            inLine
              ? { cell: i, v, kind: 'line', text: `Try the ways this ${lineName(ln)} can fit ${what}: every one puts a ${v} here.`, cells: ln.cells.filter((j) => j !== i), clues: cl }
              : { cell: i, v, kind: 'line', text: `Working through this ${lineName(ln)}'s options leaves only ${v} here.`, cells: ln.cells, clues: [] },
          );
        }
      }
    }
    if (!changed) break;
  }

  // The simplest fully explained tower: fewest reasons to read.
  // A tower can be explained by its own square (every other height fails) or
  // by its row or column (the height fits nowhere else there).
  let best: { f: Found; w: WhyNot } | null = null;
  const better = (a: WhyNot, b: WhyNot | undefined) => !b || a.cost < b.cost;
  for (const f of found) {
    const r = Math.floor(f.cell / n);
    const c = f.cell % n;
    for (const w of [whyNot(p, cand, f.cell, f.v), whyHere(p, cand, grid, lines[r], f.cell, f.v), whyHere(p, cand, grid, lines[n + c], f.cell, f.v)]) {
      if (w && better(w, best?.w)) best = { f, w };
    }
    if (best && best.w.groups === 1) break;
  }
  if (best) {
    const { f, w } = best;
    return { kind: f.kind, cell: f.cell, value: f.v, text: w.text, cells: w.cells, clues: w.clues };
  }
  const firstBound = found.find((f) => f.kind === 'bound');
  if (firstBound) return { kind: 'bound', cell: firstBound.cell, value: firstBound.v, text: firstBound.text, cells: firstBound.cells, clues: firstBound.clues };
  if (hb) {
    const w = whyHere(p, cand, grid, hb.ln, hb.cell, hb.v);
    if (w) return { kind: 'hidden', cell: hb.cell, value: hb.v, text: w.text, cells: w.cells, clues: w.clues };
    return { kind: 'hidden', cell: hb.cell, value: hb.v, text: `This ${lineName(hb.ln)} needs a ${hb.v}, and the clues leave one place for it.`, cells: hb.ln.cells.filter((j) => j !== hb.cell), clues: [] };
  }
  if (found.length) {
    const f = found[0];
    return { kind: f.kind, cell: f.cell, value: f.v, text: f.text, cells: f.cells, clues: f.clues };
  }

  // 6. Fallback (shouldn't happen on a graded puzzle).
  const first = grid.findIndex((v, i) => !v && !p.givens.includes(i));
  if (first < 0) return null;
  return { kind: 'reveal', cell: first, value: solution[first], text: `This square takes a ${solution[first]}.`, cells: [], clues: [] };
}

function hiddenSingle(n: number, cand: number[], lines: Line[], grid: number[]) {
  for (const ln of lines) {
    for (let v = 1; v <= n; v++) {
      if (ln.cells.some((i) => grid[i] === v)) continue;
      const spots = ln.cells.filter((i) => !grid[i] && cand[i] & bit(v));
      if (spots.length === 1) return { ln, cell: spots[0], v };
    }
  }
  return null;
}

/** Latin elimination and hidden singles to a fixpoint (in place). */
function settle(n: number, cand: number[], lines: Line[]) {
  for (let guard = 0; guard < 50; guard++) {
    let changed = false;
    for (const ln of lines) {
      for (const i of ln.cells) {
        const v = single(cand[i]);
        if (!v) continue;
        for (const j of ln.cells) if (j !== i && cand[j] & bit(v)) ((cand[j] &= ~bit(v)), (changed = true));
      }
      for (let v = 1; v <= n; v++) {
        const spots = ln.cells.filter((i) => cand[i] & bit(v));
        if (spots.length === 1 && popcount(cand[spots[0]]) > 1) ((cand[spots[0]] = bit(v)), (changed = true));
      }
    }
    if (!changed) return;
  }
}

/** True when the puzzle can be finished from this (correct) grid by deduction. */
export function stillSolvable(p: Puzzle, grid: number[]): boolean {
  return solve(p.n, p.clues, 'hard', grid).solved;
}

// ---------- "why not": one clue the player can check, per wrong height ----------

interface WhyNot {
  text: string;
  /** Distinct reasons (clauses) in the text. */
  groups: number;
  /** Lower reads easier: fewer reasons, shorter lists, shorter text. */
  cost: number;
  cells: number[];
  clues: { side: Side; index: number }[];
}

const where: Record<Side, string> = { left: 'on the left', right: 'on the right', top: 'at the top', bottom: 'at the bottom' };
const orList = (ws: number[]) => (ws.length === 1 ? `${ws[0]}` : `${ws.slice(0, -1).join(', ')} or ${ws[ws.length - 1]}`);

type Reason = {
  key: string;
  kind: 'few' | 'many' | 'exact' | 'both' | 'latin';
  ln: Line;
  side: Side | null;
  clue: number;
  min: number;
  max: number;
  /** Another open square of the line that this height would force, if just one. */
  forced?: { cell: number; v: number };
};

/**
 * Why height `w` can't stand in `cell`, from its row or its column alone (with
 * the towers already placed): what that line's clue would see instead.
 */
function reasonFor(p: Puzzle, cand: number[], cell: number, w: number): Reason | null {
  const { n, clues } = p;
  const lines = linesFor(n);
  const P = perms(n);
  for (const ln of [lines[Math.floor(cell / n)], lines[n + (cell % n)]]) {
    const k = ln.cells.indexOf(cell);
    const cs = clues[ln.startSide][ln.index];
    const ce = clues[ln.endSide][ln.index];
    let any = false;
    let minL = 99, maxL = 0, minR = 99, maxR = 0;
    let hitL = false, hitR = false, hitBoth = false;
    const union = new Array<number>(n).fill(0);
    for (let q = 0; q < P.count; q++) {
      const base = q * n;
      if (P.vals[base + k] !== w) continue;
      let ok = true;
      for (let j = 0; j < n; j++) {
        if (j !== k && !(cand[ln.cells[j]] & bit(P.vals[base + j]))) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      any = true;
      for (let j = 0; j < n; j++) union[j] |= bit(P.vals[base + j]);
      const L = P.visL[q];
      const R = P.visR[q];
      minL = Math.min(minL, L);
      maxL = Math.max(maxL, L);
      minR = Math.min(minR, R);
      maxR = Math.max(maxR, R);
      if (L === cs) hitL = true;
      if (R === ce) hitR = true;
      if ((!cs || L === cs) && (!ce || R === ce)) hitBoth = true;
    }
    const id = `${ln.kind}${ln.index}`;
    // Open squares (not yet forced by the placed towers) that this height pins down.
    const pinned: { cell: number; v: number }[] = [];
    for (let j = 0; j < n; j++) {
      const cj = ln.cells[j];
      if (j === k || single(cand[cj])) continue;
      const v = single(union[j]);
      if (v) pinned.push({ cell: cj, v });
    }
    const forced = pinned.length === 1 ? pinned[0] : undefined;
    const side = (sd: Side, clue: number, min: number, max: number): Reason => ({
      forced,
      key: `${max < clue ? 'few' : min > clue ? 'many' : 'exact'}:${sd}${ln.index}`,
      kind: max < clue ? 'few' : min > clue ? 'many' : 'exact',
      ln,
      side: sd,
      clue,
      min,
      max,
    });
    if (!any) return { key: `latin:${id}`, kind: 'latin', ln, side: null, clue: 0, min: 0, max: 0 };
    if (cs && !hitL) return side(ln.startSide, cs, minL, maxL);
    if (ce && !hitR) return side(ln.endSide, ce, minR, maxR);
    if (!hitBoth) return { key: `both:${id}`, kind: 'both', ln, side: null, clue: 0, min: 0, max: 0 };
  }
  return null;
}

/** One clause: "with a 4 here, the 3 on the left would see at most 2". */
/** Where a crossing line's clue sits, seen from the square in question. */
const whereOf: Record<Side, string> = { left: 'to its left', right: 'to its right', top: 'above it', bottom: 'below it' };

/** What goes wrong, e.g. "the 3 on the left would see at most 2". */
function rest(p: Puzzle, r: Reason, one: boolean, cross = false): string {
  const at = r.side ? `the ${r.clue} ${(cross ? whereOf : where)[r.side]}` : '';
  switch (r.kind) {
    case 'few':
      return `${at} would see ${one ? (r.max === 1 ? 'only 1 tower' : `at most ${r.max}`) : 'too few'}`;
    case 'many':
      return `${at} would see ${one ? `at least ${r.min}` : 'too many'}`;
    case 'exact':
      return `${at} can't see exactly ${r.clue}`;
    case 'both': {
      const cs = p.clues[r.ln.startSide][r.ln.index];
      const ce = p.clues[r.ln.endSide][r.ln.index];
      return `the ${cs} ${where[r.ln.startSide]} and the ${ce} ${where[r.ln.endSide]} can't both be right`;
    }
    default:
      return `this ${lineName(r.ln)} couldn't hold every height once`;
  }
}

/** "(and so a 4 below it)": the one other square this height would force. */
function forcedNote(p: Puzzle, r: Reason, cell: number): string {
  if (!r.forced || (r.kind !== 'few' && r.kind !== 'many')) return '';
  const n = p.n;
  const rel = r.ln.kind === 'row' ? (r.forced.cell % n < cell % n ? 'to its left' : 'to its right') : Math.floor(r.forced.cell / n) < Math.floor(cell / n) ? 'above it' : 'below it';
  return ` (so a ${r.forced.v} ${rel})`;
}

function marks(p: Puzzle, rs: Reason[], skip: number) {
  const cl: { side: Side; index: number }[] = [];
  const cells = new Set<number>();
  const add = (side: Side, index: number) => {
    if (p.clues[side][index] && !cl.some((c) => c.side === side && c.index === index)) cl.push({ side, index });
  };
  for (const r of rs) {
    if (r.side) add(r.side, r.ln.index);
    else if (r.kind === 'both') (add(r.ln.startSide, r.ln.index), add(r.ln.endSide, r.ln.index));
    for (const j of r.ln.cells) if (j !== skip) cells.add(j);
  }
  return { clues: cl, cells: [...cells] };
}

const sentence = (parts: string[], tail: string) => {
  const t = parts.join('; ');
  return t[0].toUpperCase() + t.slice(1) + '. ' + tail;
};

/**
 * Every other height the player could still put in `cell` (by the towers
 * already placed), each ruled out by its row or its column alone. Null when
 * some height needs a longer chain, or it takes more than two reasons.
 */
function whyNot(p: Puzzle, cand: number[], cell: number, v: number): WhyNot | null {
  const groups = new Map<string, { r: Reason; rs: Reason[]; ws: number[] }>();
  for (let w = 1; w <= p.n; w++) {
    if (w === v || !(cand[cell] & bit(w))) continue;
    const r = reasonFor(p, cand, cell, w);
    if (!r) return null;
    const g = groups.get(r.key);
    if (g) (g.ws.push(w), g.rs.push(r));
    else groups.set(r.key, { r, rs: [r], ws: [w] });
  }
  if (!groups.size || groups.size > 2) return null;
  const gs = [...groups.values()];
  const text = sentence(
    gs.map((g) => {
      const one = g.ws.length === 1;
      // Every height in the group pins the same other square: say so.
      const f0 = g.rs[0].forced;
      const same = !!f0 && g.rs.every((r) => r.forced && r.forced.cell === f0.cell && r.forced.v === f0.v);
      return `with a ${orList(g.ws)} here${same ? forcedNote(p, g.r, cell) : ''}, ${rest(p, g.r, one)}`;
    }),
    `So it's a ${v}.`,
  );
  const alts = gs.reduce((a, g) => a + g.ws.length, 0);
  return { text, groups: gs.length, cost: gs.length * 1000 + text.length + 15 * Math.max(0, alts - 2), ...marks(p, gs.map((g) => g.r), cell) };
}

/**
 * A line needs a v and it fits nowhere else in it: each other open square
 * fails by its own row or column (at most two reasons).
 */
function whyHere(p: Puzzle, cand: number[], grid: number[], ln: Line, cell: number, v: number): WhyNot | null {
  if (ln.cells.some((j) => grid[j] === v)) return null;
  const n = p.n;
  // Squares whose reason is the same kind of clue on their own crossing line
  // ("the 3 above it") share one clause.
  const groups = new Map<string, { r: Reason; rs: Reason[]; at: number[]; cross: boolean }>();
  // Open squares whose crossing line already holds a v (cand is Latin from the
  // placed towers, so that is the only way v drops out here). Round 2 playtest:
  // leaving them unsaid read as a gap in the argument.
  const blocked: number[] = [];
  const blockers: number[] = [];
  let open = 0;
  for (let k = 0; k < ln.cells.length; k++) {
    const j = ln.cells[k];
    if (j === cell || grid[j]) continue;
    if (!(cand[j] & bit(v))) {
      const cross = ln.kind === 'row' ? linesFor(n)[n + (j % n)] : linesFor(n)[Math.floor(j / n)];
      const b = cross.cells.find((i) => grid[i] === v);
      if (b === undefined) return null;
      blocked.push(k);
      blockers.push(b);
      continue;
    }
    open++;
    const r = reasonFor(p, cand, j, v);
    if (!r) return null;
    const cross = r.ln !== ln;
    const key = cross && r.side ? `x:${r.kind}:${r.side}:${r.clue}:${r.kind === 'few' ? r.max : r.kind === 'many' ? r.min : 0}` : r.key;
    const g = groups.get(key);
    if (g) (g.at.push(k), g.rs.push(r));
    else groups.set(key, { r, rs: [r], at: [k], cross });
  }
  if (groups.size > 2 || (!groups.size && !blocked.length)) return null;
  const gs = [...groups.values()];
  const named = gs.length > 1 || blocked.length > 0;
  const parts = gs.map((g, gi) => {
    const where = !named
      ? open === 1 ? 'in the other open square' : 'anywhere else'
      : `in the ${orWords(g.at.map((k) => ORD[k]))}${gi === 0 ? (g.at.length > 1 ? ' squares' : ' square') : ''}`;
    return `${where}, ${rest(p, bound(g.rs), true, g.cross)}`;
  });
  if (blocked.length) {
    const other = ln.kind === 'row' ? 'column' : 'row';
    const many = blocked.length > 1;
    parts.push(
      !gs.length && open === 0
        ? `every other open square already has a ${v} in its ${other}`
        : `the ${andWords(blocked.map((k) => ORD[k]))} already ${many ? 'have' : 'has'} a ${v} in ${many ? `their ${other}s` : `its ${other}`}`,
    );
  }
  const text = `This ${lineName(ln)} needs a ${v}. ` + sentence(parts, `So it goes here.`);
  const m = marks(p, gs.flatMap((g) => g.rs), cell);
  const cells = [...new Set([...ln.cells.filter((j) => j !== cell), ...blockers])];
  return { text, groups: Math.max(1, gs.length), cost: Math.max(1, gs.length) * 1000 + text.length + 15 * Math.max(0, open - 2), clues: m.clues, cells };
}

/**
 * One clause for several squares failing by the same clue: quote a count that
 * holds for every one of them (round 4 playtest: "In the 1st or 2nd squares,
 * the 4 at the top would see only 1 tower" was false for the 2nd, which sees 2).
 */
function bound(rs: Reason[]): Reason {
  const r = rs[0];
  if (rs.length === 1) return r;
  if (r.kind === 'few') return { ...r, max: Math.max(...rs.map((x) => x.max)) };
  if (r.kind === 'many') return { ...r, min: Math.min(...rs.map((x) => x.min)) };
  return r;
}

const ORD = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
const orWords = (ws: string[]) => (ws.length === 1 ? ws[0] : `${ws.slice(0, -1).join(', ')} or ${ws[ws.length - 1]}`);
const andWords = (ws: string[]) => (ws.length === 1 ? ws[0] : `${ws.slice(0, -1).join(', ')} and ${ws[ws.length - 1]}`);
