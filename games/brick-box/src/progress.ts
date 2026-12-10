import { SaveStore } from '@core/save';
import type { BoxState } from './logic/types';

export interface BoxSave {
  /** Box in progress (null: not started, or finished and closed again). */
  state: BoxState | null;
  /** Seconds played on the current run. */
  time: number;
  /** Opened at least once. */
  done: boolean;
  /** Best time in seconds. */
  best: number | null;
  /** Hints used on the current run. */
  hints: number;
}

export interface SaveData {
  v: 1;
  current: string | null;
  boxes: Record<string, BoxSave>;
  /** Hint charges, and when the next one started filling (ms epoch). */
  hints: number;
  hintAt: number;
  sfx: boolean;
  music: boolean;
}

export const MAX_HINTS = 3;
/** One hint charge refills every this many seconds of play. */
export const HINT_REFILL = 75;

export function freshSave(): SaveData {
  return { v: 1, current: null, boxes: {}, hints: MAX_HINTS, hintAt: 0, sfx: true, music: true };
}

export const store = new SaveStore<SaveData>('brickbox.v1', freshSave);

export function boxSave(id: string): BoxSave {
  const d = store.get();
  d.boxes[id] ??= { state: null, time: 0, done: false, best: null, hints: 0 };
  return d.boxes[id];
}
