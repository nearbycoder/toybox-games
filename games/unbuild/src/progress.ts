import { SaveStore } from '@core/save';
import type { SaveState } from './sim/game.ts';

export interface SaveData {
  v: 1;
  /** The run in progress (null before the first play). */
  game: SaveState | null;
  sfx: boolean;
  music: boolean;
  /** The ending was reached at least once (unlocks Encore). */
  finished: boolean;
  /** One-time tips already shown. */
  tips: string[];
  /** When the game was last open (ms), for the helpers' away earnings. */
  lastSeen: number;
}

export function freshSave(): SaveData {
  return { v: 1, game: null, sfx: true, music: true, finished: false, tips: [], lastSeen: 0 };
}

export class Progress {
  readonly store = new SaveStore<SaveData>('unbuild.v1', freshSave);
  d: SaveData = freshSave();

  load() {
    this.d = this.store.load();
    if (!Array.isArray(this.d.tips)) this.d.tips = [];
  }

  update(fn: (d: SaveData) => void, now = false) {
    this.store.update(fn, now);
    this.d = this.store.get();
  }

  tipSeen(id: string): boolean {
    return this.d.tips.includes(id);
  }

  markTip(id: string) {
    if (!this.tipSeen(id)) this.update((d) => d.tips.push(id));
  }
}
