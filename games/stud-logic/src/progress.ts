import { SaveStore } from '@core/save';
import { shelves, type Shelf } from './catalog';

export interface SaveData {
  v: 1;
  /** Puzzle id -> best time in ms. */
  solved: Record<string, number>;
  /** Puzzle id -> board in progress, one char per cell ('0' unknown, '1' filled, '2' X). */
  partial: Record<string, string>;
  /** Puzzle id -> elapsed ms on the board in progress. */
  partialTime: Record<string, number>;
  hints: number;
  sfx: boolean;
  music: boolean;
  tutorialDone: boolean;
  lastPuzzle: string | null;
  dailyStreak: number;
  dailyLast: string | null;
  /** Date key -> best ms, last few days only. */
  dailyBest: Record<string, number>;
  /** Shelves whose completion was already celebrated. */
  shelvesCelebrated: string[];
  sessions: number;
  totalSolved: number;
  /** The first-big-board step tip was shown. */
  bigTip: boolean;
  /** The overlap step was shown on the first puzzle after the tutorial. */
  overlapTip: boolean;
}

export const START_HINTS = 3;
export const MAX_HINTS = 5;
/** Shelf n+1 opens when shelf n has this many solved. */
export const UNLOCK_AT = 10;
/**
 * The Daily (always a 10x10) opens after this many shelf puzzles, so a
 * newcomer meets a few small boards first (playtest: first-timers jumped from
 * the 5x5 tutorial to the Daily and stalled).
 */
export const DAILY_AFTER = 4;

export function freshSave(): SaveData {
  return {
    v: 1,
    solved: {},
    partial: {},
    partialTime: {},
    hints: START_HINTS,
    sfx: true,
    music: true,
    tutorialDone: false,
    lastPuzzle: null,
    dailyStreak: 0,
    dailyLast: null,
    dailyBest: {},
    shelvesCelebrated: [],
    sessions: 0,
    totalSolved: 0,
    bigTip: false,
    overlapTip: false,
  };
}

export class Progress {
  store: SaveStore<SaveData>;
  constructor() {
    this.store = new SaveStore<SaveData>('studlogic.v1', freshSave);
  }
  load() {
    this.store.load();
    this.store.update((d) => d.sessions++);
  }
  get d(): SaveData {
    return this.store.get();
  }

  solvedIn(shelf: Shelf): number {
    return shelf.puzzles.filter((p) => this.d.solved[p.id] != null).length;
  }

  shelfSolvedCount(): number {
    return Object.keys(this.d.solved).filter((id) => !id.startsWith('daily')).length;
  }

  /** Shelf puzzles still to solve before the Daily opens (0 = open). */
  dailyLeft(): number {
    if (this.d.dailyLast) return 0;
    return Math.max(0, DAILY_AFTER - this.shelfSolvedCount());
  }

  shelfUnlocked(i: number): boolean {
    if (i === 0) return true;
    return this.solvedIn(shelves[i - 1]) >= UNLOCK_AT;
  }

  /** The puzzle Play should open: the one in progress, else the next unsolved. */
  nextPuzzleId(): string | null {
    const last = this.d.lastPuzzle;
    if (last && this.d.partial[last] && this.d.solved[last] == null) return last;
    for (let i = 0; i < shelves.length; i++) {
      if (!this.shelfUnlocked(i)) break;
      for (const p of shelves[i].puzzles) if (this.d.solved[p.id] == null) return p.id;
    }
    return shelves[0]?.puzzles[0]?.id ?? null;
  }
}
