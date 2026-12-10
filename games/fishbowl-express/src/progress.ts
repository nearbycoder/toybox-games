import { SaveStore } from '@core/save';
import { COURSES, DAILY } from './courses';
import type { Course, PartKind, WorldId } from './sim/types';

export interface CourseSave {
  /** Bit 1 delivered, bit 2 full bowl, bit 4 par. */
  stars: number;
  /** Best water delivered, 0..1 (0 = never delivered). */
  best: number;
  /** Current build (encoded, fixed parts excluded). */
  build: string;
  tries: number;
}

export interface SaveData {
  v: 1;
  courses: Record<string, CourseSave>;
  hints: number;
  sfx: boolean;
  music: boolean;
  lastCourse: string | null;
  dailyStreak: number;
  dailyLast: string | null;
  /** Date key -> best water on that day's daily. */
  dailyBest: Record<string, number>;
  sessions: number;
  totalDelivered: number;
  /** Parts whose intro card was shown. */
  seenParts: PartKind[];
  worldsCelebrated: WorldId[];
  /** First-course coach steps done. */
  coachDone: boolean;
  /** Fast-forward stays on between runs once the player turns it on. */
  fast: boolean;
}

export const START_HINTS = 3;
export const MAX_HINTS = 5;
/** The Daily opens after this many delivered courses. */
export const DAILY_AFTER = 3;

export const WORLDS: { id: WorldId; name: string; parts: string }[] = [
  { id: 'backyard', name: 'Backyard', parts: 'Wheels, bricks, bowl holder' },
  { id: 'playroom', name: 'Playroom', parts: 'Springs, big wheels' },
  { id: 'boardwalk', name: 'Boardwalk', parts: 'Balloons, fans' },
];

export function freshSave(): SaveData {
  return {
    v: 1,
    courses: {},
    hints: START_HINTS,
    sfx: true,
    music: true,
    lastCourse: null,
    dailyStreak: 0,
    dailyLast: null,
    dailyBest: {},
    sessions: 0,
    totalDelivered: 0,
    seenParts: [],
    worldsCelebrated: [],
    coachDone: false,
    fast: false,
  };
}

export function todayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

export function dailyFor(key: string): Course {
  const days = Math.floor(Date.parse(`${key}T00:00:00Z`) / 86400000);
  return DAILY[((days % DAILY.length) + DAILY.length) % DAILY.length];
}

export class Progress {
  store: SaveStore<SaveData>;
  constructor() {
    this.store = new SaveStore<SaveData>('fishbowlexpress.v1', freshSave);
  }
  load() {
    this.store.load();
    this.store.update((d) => d.sessions++);
  }
  get d(): SaveData {
    return this.store.get();
  }
  course(id: string): CourseSave {
    return this.d.courses[id] ?? { stars: 0, best: 0, build: '', tries: 0 };
  }
  delivered(id: string): boolean {
    return (this.course(id).stars & 1) === 1;
  }
  starCount(id: string): number {
    const s = this.course(id).stars;
    return (s & 1) + ((s >> 1) & 1) + ((s >> 2) & 1);
  }
  /** A course opens once the one before it (in the list) is delivered. */
  unlocked(id: string): boolean {
    const i = COURSES.findIndex((c) => c.id === id);
    if (i <= 0) return i === 0;
    return this.delivered(COURSES[i - 1].id);
  }
  worldOpen(w: WorldId): boolean {
    const first = COURSES.find((c) => c.world === w);
    return !!first && this.unlocked(first.id);
  }
  deliveredCount(): number {
    return COURSES.filter((c) => this.delivered(c.id)).length;
  }
  totalStars(): number {
    return COURSES.reduce((a, c) => a + this.starCount(c.id), 0);
  }
  dailyLeft(): number {
    if (this.d.dailyLast) return 0;
    return Math.max(0, DAILY_AFTER - this.deliveredCount());
  }
  /** The course Play opens: the last one if unfinished, else the first undelivered open one. */
  nextCourseId(): string {
    const last = this.d.lastCourse;
    if (last && !last.startsWith('d') && this.unlocked(last) && !this.delivered(last)) return last;
    for (const c of COURSES) if (this.unlocked(c.id) && !this.delivered(c.id)) return c.id;
    return last && !last.startsWith('d') ? last : COURSES[0].id;
  }
  nextAfter(id: string): string | null {
    const i = COURSES.findIndex((c) => c.id === id);
    if (i < 0) return this.nextCourseId();
    for (let k = i + 1; k < COURSES.length; k++) if (!this.delivered(COURSES[k].id) && this.unlocked(COURSES[k].id)) return COURSES[k].id;
    for (let k = 0; k < COURSES.length; k++) if (!this.delivered(COURSES[k].id) && this.unlocked(COURSES[k].id)) return COURSES[k].id;
    return i + 1 < COURSES.length ? COURSES[i + 1].id : null;
  }
}
