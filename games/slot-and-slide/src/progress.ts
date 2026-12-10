import { SaveStore } from '@core/save';

export interface Move {
  piece: number;
  dir: number;
}

export interface SaveData {
  v: 1;
  /** Puzzle id -> best stars (1-3). */
  stars: Record<string, number>;
  /** Puzzle id -> moves made so far on an unfinished puzzle. */
  partial: Record<string, Move[]>;
  sfx: boolean;
  music: boolean;
  last: string | null;
  /** Epoch ms when the hint is ready again. */
  hintReadyAt: number;
  dailyLast: string | null;
  dailyStreak: number;
  /** Date key -> stars, last few weeks only. */
  daily: Record<string, number>;
  setsCelebrated: string[];
  /** Coach tips already shown. */
  tips: string[];
  /** Did the player ever turn the camera? */
  turned: boolean;
}

export function freshSave(): SaveData {
  return {
    v: 1,
    stars: {},
    partial: {},
    sfx: true,
    music: true,
    last: null,
    hintReadyAt: 0,
    dailyLast: null,
    dailyStreak: 0,
    daily: {},
    setsCelebrated: [],
    tips: [],
    turned: false,
  };
}

export const HINT_RECHARGE_MS = 25_000;

export class Progress {
  readonly store = new SaveStore<SaveData>('slotslide.v1', freshSave);

  load() {
    this.store.load();
  }

  get d(): SaveData {
    return this.store.get();
  }

  solved(id: string): boolean {
    return (this.d.stars[id] ?? 0) > 0;
  }

  record(id: string, stars: number) {
    this.store.update((d) => {
      d.stars[id] = Math.max(d.stars[id] ?? 0, stars);
      delete d.partial[id];
    }, true);
  }

  tip(name: string): boolean {
    return this.d.tips.includes(name);
  }

  markTip(name: string) {
    if (this.tip(name)) return;
    this.store.update((d) => d.tips.push(name));
  }
}
