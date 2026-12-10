import { parseDef, type Puzzle, type PuzzleDef } from './logic/puzzle.ts';
import { SET_DEFS } from './puzzles/sets.ts';

export interface Entry {
  puzzle: Puzzle;
  def: PuzzleDef;
  set: number;
  n: number;
  /** "2-5" */
  label: string;
}

export interface SetInfo {
  id: string;
  name: string;
  tagline: string;
  accent: string;
  entries: Entry[];
}

export const SETS: SetInfo[] = SET_DEFS.map((s, si) => ({
  id: s.id,
  name: s.name,
  tagline: s.tagline,
  accent: s.accent,
  entries: s.puzzles.map((def, n) => ({ puzzle: parseDef(def), def, set: si, n, label: `${si + 1}-${n + 1}` })),
}));

export const ALL: Entry[] = SETS.flatMap((s) => s.entries);
export const byId = new Map(ALL.map((e) => [e.puzzle.id, e]));
export const TOTAL = ALL.length;

/** A set opens once the one before it has this many solved. */
export const SET_UNLOCK = 4;
/** The daily puzzle opens after this many solves. */
export const DAILY_AFTER = 6;
