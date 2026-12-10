import { SaveStore } from '@core/save';
import { addDays, parseKey, SIZES, today } from './catalog';

export interface SaveData {
  v: 1;
  sfx: boolean;
  music: boolean;
  tutorialDone: boolean;
  hints: number;
  /** Date -> size -> first solve time in ms. */
  daily: Record<string, Record<string, number>>;
  /** Puzzle key -> board in progress (see encodeBoard). */
  partial: Record<string, string>;
  /** Puzzle key -> elapsed ms on the board in progress. */
  partialTime: Record<string, number>;
  /** Most recently touched in-progress keys, newest last (pruned to 40). */
  partialOrder: string[];
  streak: number;
  bestStreak: number;
  /** The last date that counted for the streak. */
  streakLast: string | null;
  /** Per size: solved count, best ms, the counter of the current endless puzzle. */
  endless: Record<string, { solved: number; best: number | null; at: number }>;
  totalSolved: number;
  sessions: number;
  lastKey: string | null;
  /** Dates whose full set was celebrated (last 14). */
  sets: string[];
  /** The step-hint tip was shown once. */
  stepTip: boolean;
  /** The first-5×5 coach (one move shown and explained) was shown. */
  bigTip?: boolean;
}

export const START_HINTS = 3;
export const MAX_HINTS = 5;

export function freshSave(): SaveData {
  return {
    v: 1,
    sfx: true,
    music: true,
    tutorialDone: false,
    hints: START_HINTS,
    daily: {},
    partial: {},
    partialTime: {},
    partialOrder: [],
    streak: 0,
    bestStreak: 0,
    streakLast: null,
    endless: { '4': { solved: 0, best: null, at: 0 }, '5': { solved: 0, best: null, at: 0 }, '6': { solved: 0, best: null, at: 0 } },
    totalSolved: 0,
    sessions: 0,
    lastKey: null,
    sets: [],
    stepTip: false,
  };
}

const NOTE_CHARS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_';

/** Heights (one digit per cell) then notes (one char per cell, bitmask). */
export function encodeBoard(vals: number[], notes: number[]): string {
  return vals.join('') + '|' + notes.map((m) => NOTE_CHARS[(m >> 1) & 63]).join('');
}
export function decodeBoard(s: string, size: number): { vals: number[]; notes: number[] } | null {
  const [a, b = ''] = s.split('|');
  if (a.length !== size * size || !/^[0-9]+$/.test(a)) return null;
  const vals = [...a].map(Number);
  const notes = Array.from({ length: size * size }, (_, i) => {
    const k = NOTE_CHARS.indexOf(b[i] ?? '0');
    return k > 0 ? k << 1 : 0;
  });
  return { vals, notes };
}

export class Progress {
  store: SaveStore<SaveData>;
  constructor() {
    this.store = new SaveStore<SaveData>('dailybrick.v1', freshSave);
  }
  load() {
    this.store.load();
    const d = this.store.get();
    // Guard against hand-edited or partial saves.
    const base = freshSave();
    for (const n of ['4', '5', '6']) d.endless[n] = { ...base.endless[n], ...(d.endless?.[n] ?? {}) };
    if (!Array.isArray(d.partialOrder)) d.partialOrder = [];
    if (!Array.isArray(d.sets)) d.sets = [];
    this.store.update((x) => x.sessions++);
  }
  get d(): SaveData {
    return this.store.get();
  }

  dailyTime(date: string, n: number): number | null {
    return this.d.daily[date]?.[n] ?? null;
  }
  solvedCount(date: string): number {
    return SIZES.filter((n) => this.dailyTime(date, n) != null).length;
  }

  /** The streak as it stands today: kept if the last streak day is today or yesterday. */
  currentStreak(): number {
    const last = this.d.streakLast;
    if (!last) return 0;
    const t = today();
    return last === t || last === addDays(t, -1) ? this.d.streak : 0;
  }

  /** Record a solve. Returns what changed, for the result card. */
  recordSolve(key: string, ms: number): { best: number | null; newBest: boolean; streakUp: boolean; fullSet: boolean; hintGained: boolean } {
    const info = parseKey(key);
    const out = { best: null as number | null, newBest: false, streakUp: false, fullSet: false, hintGained: false };
    if (!info || info.mode === 'lesson') return out;
    this.store.update((d) => {
      d.totalSolved++;
      delete d.partial[key];
      delete d.partialTime[key];
      d.partialOrder = d.partialOrder.filter((k) => k !== key);
      // Every new puzzle solved gives a hint back, up to the cap.
      const gainHint = () => {
        if (d.hints < MAX_HINTS) {
          d.hints++;
          out.hintGained = true;
        }
      };
      if (info.mode === 'daily') {
        const date = info.date!;
        const day = (d.daily[date] ??= {});
        const prev = day[info.n];
        if (prev == null) {
          day[info.n] = ms;
          gainHint();
        } else if (ms < prev) day[info.n] = ms;
        out.newBest = prev != null && ms < prev;
        out.best = Math.min(prev ?? ms, ms);
        const t = today();
        if (date === t && d.streakLast !== t) {
          d.streak = d.streakLast === addDays(t, -1) ? d.streak + 1 : 1;
          d.streakLast = t;
          d.bestStreak = Math.max(d.bestStreak, d.streak);
          out.streakUp = true;
        }
        if (SIZES.every((n) => day[n] != null) && !d.sets.includes(date)) {
          d.sets = [...d.sets, date].slice(-14);
          out.fullSet = true;
        }
      } else {
        const e = d.endless[info.n];
        e.solved++;
        out.newBest = e.best != null && ms < e.best;
        e.best = e.best == null ? ms : Math.min(e.best, ms);
        out.best = e.best;
        if (e.at === info.counter) {
          e.at++;
          gainHint();
        }
      }
    }, true);
    return out;
  }

  savePartial(key: string, board: string, elapsed: number) {
    this.store.update((d) => {
      d.partial[key] = board;
      d.partialTime[key] = Math.round(elapsed);
      d.partialOrder = [...d.partialOrder.filter((k) => k !== key), key];
      while (d.partialOrder.length > 40) {
        const old = d.partialOrder.shift()!;
        delete d.partial[old];
        delete d.partialTime[old];
      }
    });
  }
}
