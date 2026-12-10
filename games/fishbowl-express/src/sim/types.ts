// Shared data types for the simulation and the game.
// Units: 1 unit = 1 build cell. +x is forward along the course, +y is up.

export type PartKind = 'brick' | 'wheel' | 'bigwheel' | 'holder' | 'spring' | 'balloon' | 'fan';

export const PART_ORDER: PartKind[] = ['brick', 'wheel', 'bigwheel', 'holder', 'spring', 'balloon', 'fan'];

/** One part in the build grid. c = column (0 = back of the cart), r = row (0 = bottom). */
export interface Placed {
  kind: PartKind;
  c: number;
  r: number;
  /** Comes with the course; can't be removed and doesn't count toward par. */
  fixed?: boolean;
}

/** Track segments, laid left to right from the end of the start pad. */
export type Seg =
  | { t: 'flat'; len: number }
  | { t: 'slope'; len: number; dh: number }
  /** A pit (pond below). The next piece starts len later, dh higher. */
  | { t: 'gap'; len: number; dh?: number }
  /** A triangular hump, h high, len long. */
  | { t: 'bump'; len: number; h: number }
  /** n humps back to back. */
  | { t: 'bumps'; n: number; len: number; h: number }
  /** A vertical step up (dh > 0) or a drop (dh < 0). */
  | { t: 'step'; dh: number }
  /** Flat track with a ceiling `clear` above it. */
  | { t: 'tunnel'; len: number; clear: number }
  /** A smooth (eased) slope from the current height to +dh. */
  | { t: 'ease'; len: number; dh: number; n?: number }
  /** A smooth valley (h < 0) or crest (h > 0) that returns to the same height. */
  | { t: 'dip'; len: number; h: number; n?: number }
  /** Rocky stretch: `n` rounded humps `h` tall over `len`, base dropping `dh`. */
  | { t: 'rocks'; len: number; n: number; h: number; dh?: number };

export type WorldId = 'backyard' | 'playroom' | 'boardwalk';

export interface Course {
  id: string;
  world: WorldId;
  /** Display number, e.g. "1-3". */
  label: string;
  name: string;
  grid: { cols: number; rows: number };
  kit: Partial<Record<PartKind, number>>;
  fixed?: Placed[];
  /** Fraction of water that must arrive (0..1). */
  minWater: number;
  /** Fraction for the "full bowl" star. */
  fullWater: number;
  /** Parts (not counting fixed ones) for the par star. */
  par: number;
  /** Initial shove from the plunger, units/s. */
  push: number;
  track: Seg[];
  /** Known working build in a valid placement order (fixed parts excluded). */
  solution: Placed[];
  /** Cheap builds that must NOT deliver (the course is about something). */
  cheap?: Placed[][];
  /** One short line shown on the build screen. */
  tip?: string;
  /** Part introduced by this course (gets a one-line card). */
  newPart?: PartKind;
  daily?: boolean;
}

export type FailReason = 'spilled' | 'fell' | 'tipped' | 'stuck' | 'floated' | 'bonked';

export interface RunResult {
  delivered: boolean;
  reason: FailReason | null;
  water: number;
  timeSec: number;
  steps: number;
  /** Furthest bowl x reached, 0..1 of the course length. */
  progress: number;
  /** Bowl x when the run ended. */
  stopX?: number;
  /** For a stuck cart: which end (or the middle) had a block on the track. */
  scrape?: 'front' | 'back' | 'belly' | null;
  /** Grid cells of the parts touching the track when a stuck cart stopped. */
  scrapeCells?: [number, number][];
  /** World points where they touched (x, y). */
  scrapePts?: [number, number][];
}
