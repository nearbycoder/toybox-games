import { SaveStore } from '@core/save';

export interface SaveData {
  v: number;
  /** Level id → 1 when built. */
  solved: Record<string, 1>;
  /** Level id → 1 when built with no undo, take-backs or hints. */
  stars: Record<string, 1>;
  /** Level id → the player's finished build, "key@x,y;…", for the level map. */
  builds: Record<string, string>;
  /** Coach tips already shown. */
  seen: Record<string, 1>;
  last: string | null;
  /** The next endless level number. */
  endless: number;
  /** How many times a brick has fallen (the first few explain why). */
  falls: number;
  sfx: boolean;
  music: boolean;
}

const fresh = (): SaveData => ({ v: 1, solved: {}, stars: {}, builds: {}, seen: {}, last: null, endless: 1, falls: 0, sfx: true, music: true });

export class Progress {
  readonly store = new SaveStore<SaveData>('overhang.v1', fresh);

  load() {
    this.store.load();
  }

  get d(): SaveData {
    return this.store.get();
  }
}
