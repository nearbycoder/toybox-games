import { SaveStore } from '@core/save';
import { gardens, type Garden } from './levels/catalog';
import type { LevelDef } from './levels/types';

export interface SaveData {
  v: 1;
  /** Level id -> best stars (1..3). */
  stars: Record<string, number>;
  /** Level id -> fewest parts used in a win. */
  best: Record<string, number>;
  /** Level id -> board in progress (Board.encode). */
  partial: Record<string, string>;
  hints: number;
  /** First-time solves since the last free hint. */
  hintSolves: number;
  sfx: boolean;
  music: boolean;
  tutorialDone: boolean;
  lastLevel: string | null;
  dailyStreak: number;
  dailyLast: string | null;
  /** Date key -> fewest parts, last few days only. */
  dailyBest: Record<string, number>;
  /** Gardens whose full bloom was already celebrated. */
  gardensCelebrated: string[];
  sessions: number;
  totalSolved: number;
  /** One-time tips already shown (belt, crossed belt, lever, ...). */
  tips: string[];
}

export const START_HINTS = 3;
export const MAX_HINTS = 5;
/** A free hint comes back every this many first-time solves. */
export const HINT_EVERY = 1;
/** The next garden opens when this many levels of the one before are solved. */
export const UNLOCK_AT = 7;
/** The Daily Machine opens after this many garden levels. */
/** The Daily opens once seeds and belts are taught (Sunny Meadow plus Lily Pond 1-2): its machines use belts and several outputs. */
export const DAILY_AFTER = 12;

export function freshSave(): SaveData {
  return {
    v: 1,
    stars: {},
    best: {},
    partial: {},
    hints: START_HINTS,
    hintSolves: 0,
    sfx: true,
    music: true,
    tutorialDone: false,
    lastLevel: null,
    dailyStreak: 0,
    dailyLast: null,
    dailyBest: {},
    gardensCelebrated: [],
    sessions: 0,
    totalSolved: 0,
    tips: [],
  };
}

export function starsFor(parts: number, par: number): number {
  return parts <= par ? 3 : parts <= par + 1 ? 2 : 1;
}

export class Progress {
  store: SaveStore<SaveData>;
  constructor() {
    this.store = new SaveStore<SaveData>('geargarden.v1', freshSave);
  }
  load() {
    this.store.load();
    this.store.update((d) => d.sessions++);
  }
  get d(): SaveData {
    return this.store.get();
  }

  solved(id: string) {
    return this.d.stars[id] != null;
  }

  solvedIn(g: Garden): number {
    return g.levels.filter((l) => this.solved(l.id)).length;
  }

  starsIn(g: Garden): number {
    return g.levels.reduce((a, l) => a + (this.d.stars[l.id] ?? 0), 0);
  }

  gardenSolvedCount(): number {
    return gardens.reduce((a, g) => a + this.solvedIn(g), 0);
  }

  gardenUnlocked(i: number): boolean {
    if (i === 0) return true;
    return this.solvedIn(gardens[i - 1]) >= UNLOCK_AT;
  }

  /** A level is open when it is first, or one of the two before it is solved. */
  levelOpen(lv: LevelDef): boolean {
    const gi = gardens.findIndex((g) => g.id === lv.garden);
    if (gi < 0) return true;
    if (!this.gardenUnlocked(gi)) return false;
    const list = gardens[gi].levels;
    const i = list.indexOf(lv);
    if (i <= 0) return true;
    return this.solved(list[i - 1].id) || (i >= 2 && this.solved(list[i - 2].id));
  }

  /** Garden levels still to solve before the Daily opens (0 = open). */
  dailyLeft(): number {
    if (this.d.dailyLast) return 0;
    return Math.max(0, DAILY_AFTER - this.gardenSolvedCount());
  }

  /** Garden life 0..1 for the backdrop: how much of it is back in bloom. */
  gardenLife(g: Garden): number {
    return g.levels.length ? this.solvedIn(g) / g.levels.length : 0;
  }

  /** The level Play should open: the one in progress, else the next unsolved open one. */
  nextLevelId(): string | null {
    const last = this.d.lastLevel;
    if (last && this.d.partial[last] && !this.solved(last)) return last;
    for (let i = 0; i < gardens.length; i++) {
      if (!this.gardenUnlocked(i)) break;
      for (const l of gardens[i].levels) if (!this.solved(l.id) && this.levelOpen(l)) return l.id;
    }
    // Everything open is solved: the first level short of three stars.
    for (let i = 0; i < gardens.length; i++) {
      if (!this.gardenUnlocked(i)) break;
      for (const l of gardens[i].levels) if ((this.d.stars[l.id] ?? 0) < 3) return l.id;
    }
    return gardens[0]?.levels[0]?.id ?? null;
  }
}
