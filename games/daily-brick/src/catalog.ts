// Puzzle keys, dates and the generation cache.
//   daily:  d:YYYY-MM-DD:N   (N = 4, 5 or 6)
//   endless: e:N:COUNTER
//   lesson: lesson
import { generate, tutorialPuzzle, type Level, type Puzzle } from './logic/towers';

export const SIZES = [4, 5, 6] as const;
export type Size = (typeof SIZES)[number];
export const LEVEL: Record<number, Level> = { 4: 'easy', 5: 'medium', 6: 'hard' };
export const LEVEL_NAME: Record<number, string> = { 4: 'Easy', 5: 'Medium', 6: 'Hard' };
export const WORLD: Record<number, World> = { 3: 'midday', 4: 'sunrise', 5: 'midday', 6: 'dusk' };
export type World = 'sunrise' | 'midday' | 'dusk';

/** The first day in the archive. */
export const EPOCH = '2026-01-01';

export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Today in the player's own calendar (the daily is the same for a date everywhere). */
export function today(): string {
  return dateKey(new Date());
}

export function parseDate(k: string): Date {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function addDays(k: string, n: number): string {
  const d = parseDate(k);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const monthName = (m: number) => MONTHS[m];
export function longDate(k: string): string {
  const d = parseDate(k);
  return `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function shortDate(k: string): string {
  const d = parseDate(k);
  return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
}

export const dailyKey = (date: string, n: number) => `d:${date}:${n}`;
export const endlessKey = (n: number, counter: number) => `e:${n}:${counter}`;

export interface KeyInfo {
  mode: 'daily' | 'endless' | 'lesson';
  n: number;
  date?: string;
  counter?: number;
}
export function parseKey(key: string): KeyInfo | null {
  if (key === 'lesson') return { mode: 'lesson', n: 3 };
  const d = /^d:(\d{4}-\d{2}-\d{2}):([456])$/.exec(key);
  if (d) return { mode: 'daily', n: Number(d[2]), date: d[1] };
  const e = /^e:([456]):(\d+)$/.exec(key);
  if (e) return { mode: 'endless', n: Number(e[1]), counter: Number(e[2]) };
  return null;
}

const cache = new Map<string, Puzzle>();
/** Build (or reuse) the puzzle for a key. Deterministic from the key alone. */
export function puzzleFor(key: string): Puzzle | null {
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const info = parseKey(key);
  if (!info) return null;
  const p = info.mode === 'lesson' ? tutorialPuzzle() : generate(info.mode === 'daily' ? `daily:${info.date}:${info.n}` : `endless:${info.n}:${info.counter}`, info.n, LEVEL[info.n]);
  p.key = key;
  cache.set(key, p);
  if (cache.size > 40) cache.delete(cache.keys().next().value as string);
  return p;
}

export function titleFor(key: string): { mode: string; detail: string } {
  const i = parseKey(key);
  if (!i) return { mode: '', detail: '' };
  if (i.mode === 'lesson') return { mode: 'Lesson', detail: '3×3' };
  if (i.mode === 'endless') return { mode: 'Endless', detail: `${i.n}×${i.n}` };
  const isToday = i.date === today();
  return { mode: isToday ? 'Today' : shortDate(i.date!), detail: `${i.n}×${i.n}` };
}

export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}
