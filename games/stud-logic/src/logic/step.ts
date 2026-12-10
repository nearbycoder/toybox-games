import { solveLine, lineClue, UNKNOWN, FILLED, EMPTY, type Clues } from './nonogram';

export type StepKind = 'zero' | 'full' | 'overlap' | 'complete' | 'edge' | 'logic';

/** One line-logic deduction the player can make next, for the teaching hint. */
export interface Step {
  line: 'row' | 'col';
  index: number;
  kind: StepKind;
  clue: number[];
  /** Line length. */
  n: number;
  /** Board cell indexes that must be bricks / must be empty. */
  fill: number[];
  empty: number[];
  /** Forced cells the player currently has wrong. */
  wrong: number;
  /** For 'edge': which end the run touches. */
  fromEnd?: boolean;
}

const RANK: Record<StepKind, number> = { full: 6, zero: 5, overlap: 4, edge: 3, complete: 2, logic: 1 };

/**
 * Find the most teachable next deduction. Only the player's correct cells
 * count as known, so a step never builds on a mistake.
 */
export function findStep(w: number, h: number, cells: Uint8Array, solution: Uint8Array, clues: Clues): Step | null {
  const known = knownCells(w * h, cells, solution);
  let best: Step | null = null;
  let bestScore = -1;
  const consider = (line: 'row' | 'col', index: number) => {
    const s = stepFor(w, h, cells, known, line, index, line === 'row' ? clues.rows[index] : clues.cols[index]);
    if (!s) return;
    const size = s.fill.length + s.empty.length;
    // Bricks beat X-only steps; then simpler reasons; then (capped) progress.
    const score = (s.fill.length ? 10000 : 0) + RANK[s.kind] * 100 + Math.min(size, 20) - s.wrong * 5;
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  };
  for (let r = 0; r < h; r++) consider('row', r);
  for (let c = 0; c < w; c++) consider('col', c);
  return best;
}

/** The deduction one given line offers right now, or null if it offers none. */
export function lineStep(w: number, h: number, cells: Uint8Array, solution: Uint8Array, clues: Clues, line: 'row' | 'col', index: number): Step | null {
  return stepFor(w, h, cells, knownCells(w * h, cells, solution), line, index, line === 'row' ? clues.rows[index] : clues.cols[index]);
}

function knownCells(n: number, cells: Uint8Array, solution: Uint8Array) {
  const known = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const want = solution[i] ? FILLED : EMPTY;
    known[i] = cells[i] === want ? want : UNKNOWN;
  }
  return known;
}

function stepFor(w: number, h: number, cells: Uint8Array, known: Uint8Array, line: 'row' | 'col', index: number, clue: number[]): Step | null {
  const idxs = line === 'row' ? Array.from({ length: w }, (_, c) => index * w + c) : Array.from({ length: h }, (_, r) => r * w + index);
  const n = idxs.length;
  const cur = new Uint8Array(n);
  for (let k = 0; k < n; k++) cur[k] = known[idxs[k]];
  const res = solveLine(cur, clue);
  if (!res) return null;
  const fill: number[] = [];
  const empty: number[] = [];
  let wrong = 0;
  for (let k = 0; k < n; k++) {
    if (cur[k] !== UNKNOWN || res[k] === UNKNOWN) continue;
    (res[k] === FILLED ? fill : empty).push(idxs[k]);
    if (cells[idxs[k]] !== UNKNOWN) wrong++;
  }
  if (!fill.length && !empty.length) return null;
  const blank = cur.every((v) => v === UNKNOWN);
  const sum = clue.reduce((a, b) => a + b, 0);
  const span = sum + clue.length - 1;
  let kind: StepKind;
  let fromEnd = false;
  if (clue.length === 1 && clue[0] === 0) kind = 'zero';
  else if (blank) kind = span === n ? 'full' : 'overlap';
  else if (!fill.length && sameClue(cur, clue)) kind = 'complete';
  else if (cur[0] === FILLED && fill.some((i) => idxs.indexOf(i) <= clue[0])) kind = 'edge';
  else if (cur[n - 1] === FILLED && fill.some((i) => idxs.indexOf(i) >= n - 1 - clue[clue.length - 1])) {
    kind = 'edge';
    fromEnd = true;
  } else kind = 'logic';
  return { line, index, kind, clue, n, fill, empty, wrong, fromEnd };
}

function sameClue(cur: Uint8Array, clue: number[]): boolean {
  const got = lineClue(Array.from(cur, (v) => (v === FILLED ? 1 : 0)));
  return got.length === clue.length && got.every((v, i) => v === clue[i]);
}

/** A short, plain explanation of why the step's cells are forced. */
export function explainStep(s: Step, fromClue = false): string {
  const name = `${s.line === 'row' ? 'Row' : 'Column'} ${s.index + 1}`;
  const clue = s.clue.join(' ');
  const across = s.line === 'row' ? 'row' : 'column';
  const ends = s.line === 'row' ? ['left', 'right'] : ['top', 'bottom'];
  let text: string;
  switch (s.kind) {
    case 'zero':
      text = `${name} has a 0: no bricks at all. Mark its cells with X.`;
      break;
    case 'full':
      text =
        s.clue.length === 1
          ? `${name} needs ${s.n} bricks in ${s.n} cells: fill the whole ${across}.`
          : `${name} (${clue}): the runs plus one gap between each add up to ${s.n}, the whole ${across}. They fit only one way.`;
      break;
    case 'overlap': {
      if (s.clue.length === 1) {
        const c = s.clue[0];
        const k = s.fill.length;
        text = `${name} needs a run of ${c} in ${s.n} cells. Slide it all the way ${ends[0]} or ${ends[1]}: ${k === 1 ? 'the glowing cell is' : `the ${k} glowing cells are`} covered either way.`;
      } else {
        const span = s.clue.reduce((a, b) => a + b, 0) + s.clue.length - 1;
        text = `${name} (${clue}): packed tight, the runs take ${span} of ${s.n} cells, so they can only shift ${s.n - span}. The glowing cells are covered wherever they go.`;
      }
      break;
    }
    case 'complete':
      text = `${name} (${clue}) already has all its bricks. The rest must be empty: mark them with X.`;
      break;
    case 'edge': {
      const run = s.fromEnd ? s.clue[s.clue.length - 1] : s.clue[0];
      const end = s.fromEnd ? ends[1] : ends[0];
      text = `${name} has a brick touching the ${end} edge, so its ${s.fromEnd ? 'last' : 'first'} run (${run}) starts right there. Make it ${run} long and close it with an X.`;
      break;
    }
    default: {
      const runs = s.clue.length === 1 ? `the ${s.clue[0]}` : 'the runs';
      const fits = s.clue.length === 1 ? 'every place the ' + s.clue[0] + ' fits' : 'every way the runs fit';
      if (!s.fill.length)
        text = `${name} (${clue}): with the bricks and X's already there, ${runs} can't reach the glowing cells. They must be empty: mark them with X.`;
      else if (!s.empty.length)
        text = `${name} (${clue}): try ${fits} around the bricks and X's already there. Every one covers the glowing cells, so they must be bricks.`;
      else
        text = `${name} (${clue}): try ${fits} around the bricks and X's already there. Blue cells are bricks in every one, grey cells in none.`;
    }
  }
  if (fromClue) text += ' Place them yourself, or tap Fill.';
  else if (s.kind === 'full' || s.kind === 'zero' || s.kind === 'complete') text += " Tip: tap a settled line's clue for its step and a Fill button.";
  if (s.wrong) text += s.wrong === 1 ? ' One cell there is wrong now: fix it.' : ` ${s.wrong} cells there are wrong now: fix them.`;
  return text;
}
