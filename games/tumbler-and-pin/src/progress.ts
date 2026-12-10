import { SaveStore } from '@core/save';
import { allLocks } from './locks/catalog';

export interface LockRecord {
  /** Best stars, 1..3. */
  stars: number;
  /** Fewest moves. */
  moves: number;
}

export interface SaveData {
  v: 1;
  solved: Record<string, LockRecord>;
  hints: number;
  /** When the next hint started recharging (ms since epoch). */
  hintClock: number;
  sfx: boolean;
  music: boolean;
  /** Lock last opened from Play. */
  last: string | null;
  /** Coach tips already shown. */
  tips: string[];
  /** Keys earned but not yet looked at in the cabinet. */
  newKeys: string[];
  /** The finale was celebrated. */
  finale: boolean;
}

export const MAX_HINTS = 3;
/** One hint comes back every this many ms. */
export const HINT_RECHARGE = 45_000;

export function freshSave(): SaveData {
  return { v: 1, solved: {}, hints: MAX_HINTS, hintClock: 0, sfx: true, music: true, last: null, tips: [], newKeys: [], finale: false };
}

export class Progress {
  store = new SaveStore<SaveData>('tumblerpin.v1', freshSave);

  load() {
    this.store.load();
    this.recharge();
  }

  get d(): SaveData {
    return this.store.get();
  }

  solvedCount(): number {
    return allLocks.filter((l) => this.d.solved[l.id]).length;
  }

  stars(): number {
    return allLocks.reduce((a, l) => a + (this.d.solved[l.id]?.stars ?? 0), 0);
  }

  /**
   * A lock opens up once the one before it is solved. One unsolved lock may be
   * skipped, so a stuck player can always move on.
   */
  unlocked(i: number): boolean {
    if (i <= 0) return true;
    let unsolvedBefore = 0;
    for (let k = 0; k < i; k++) if (!this.d.solved[allLocks[k].id]) unsolvedBefore++;
    return unsolvedBefore <= 1;
  }

  /** The lock Play should open: the first unsolved one that's open. */
  nextLock(): string {
    for (let i = 0; i < allLocks.length; i++) if (!this.d.solved[allLocks[i].id] && this.unlocked(i)) return allLocks[i].id;
    return allLocks[allLocks.length - 1].id;
  }

  /** Refill hints from the clock. */
  recharge(): void {
    const d = this.d;
    const now = Date.now();
    if (d.hints >= MAX_HINTS) {
      d.hintClock = now;
      return;
    }
    if (!d.hintClock) d.hintClock = now;
    const gained = Math.floor((now - d.hintClock) / HINT_RECHARGE);
    if (gained > 0) {
      d.hints = Math.min(MAX_HINTS, d.hints + gained);
      d.hintClock = d.hints >= MAX_HINTS ? now : d.hintClock + gained * HINT_RECHARGE;
      this.store.update(() => {});
    }
  }

  /** ms until the next hint, or 0 if full. */
  nextHintIn(): number {
    if (this.d.hints >= MAX_HINTS) return 0;
    return Math.max(0, this.d.hintClock + HINT_RECHARGE - Date.now());
  }

  useHint(): boolean {
    this.recharge();
    if (this.d.hints <= 0) return false;
    this.store.update((d) => {
      if (d.hints >= MAX_HINTS) d.hintClock = Date.now();
      d.hints--;
    });
    return true;
  }

  record(id: string, stars: number, moves: number): { first: boolean; better: boolean } {
    const old = this.d.solved[id];
    const first = !old;
    const better = !old || stars > old.stars || moves < old.moves;
    this.store.update((d) => {
      d.solved[id] = { stars: Math.max(stars, old?.stars ?? 0), moves: Math.min(moves, old?.moves ?? Infinity) };
      if (first && !d.newKeys.includes(id)) d.newKeys.push(id);
      // A solved lock refunds a hint: the reward for finishing is help with the next one.
      d.hints = Math.min(MAX_HINTS, d.hints + 1);
    }, true);
    return { first, better };
  }
}
