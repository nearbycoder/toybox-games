// Numbers for the whole arc: sculptures, upgrades and prices. Tuned with the
// headless arc check (test/arc.ts), which plays the game start to finish.

export type Track = 'scoop' | 'chain' | 'magnet' | 'helpers' | 'turbo';
export const TRACKS: Track[] = ['scoop', 'helpers', 'chain', 'magnet', 'turbo'];

export interface TrackDef {
  name: string;
  /** What the next level does, in a few words. */
  blurb: string;
  max: number;
  /** Price of buying level `lv + 1` when you own `lv`. */
  cost: (lv: number) => number;
  /** Sculpture index (0-based) where it first shows up in the shop. */
  unlockAt: number;
  start: number;
}

const geo = (base: number, growth: number) => (lv: number) => {
  const raw = base * Math.pow(growth, lv);
  // Round to friendly numbers: 2 significant digits.
  const mag = Math.pow(10, Math.max(0, Math.floor(Math.log10(raw)) - 1));
  return Math.round(raw / mag) * mag;
};

export const DEFS: Record<Track, TrackDef> = {
  scoop: { name: 'Scoop', blurb: 'Bigger scoop', max: 17, start: 1, unlockAt: 0, cost: (lv) => geo(20, 1.75)(lv - 1) },
  helpers: { name: 'Helpers', blurb: 'A robot that pops on its own', max: 10, start: 0, unlockAt: 0, cost: geo(80, 2.27) },
  chain: { name: 'Chain', blurb: 'Pops spread to matching bricks', max: 10, start: 0, unlockAt: 1, cost: geo(700, 1.85) },
  magnet: { name: 'Magnet', blurb: 'Charges as you pop, then rips out a chunk', max: 10, start: 0, unlockAt: 2, cost: geo(6500, 1.57) },
  turbo: { name: 'Turbo', blurb: 'Helpers work faster', max: 10, start: 0, unlockAt: 3, cost: geo(19000, 1.45) },
};

/** Bricks taken per tap, by scoop level (1-based); the fraction is a chance of one more. */
export const scoopCount = (lv: number) => 1.5 + 0.5 * lv;
/** Furthest a scoop reaches from the tap, in bricks. */
export const scoopReach = (n: number) => 1.2 + Math.cbrt(n) * 1.05;

/** Chance a popped brick sets off its matching neighbours, and the most extra bricks one tap can chain. */
export const chainChance = (lv: number) => (lv <= 0 ? 0 : Math.min(0.4, 0.06 + 0.034 * lv));
export const chainBudget = (lv: number) => (lv <= 0 ? 0 : 1 + lv);

/** Bricks of popping to charge the magnet, and how much one grab rips out. */
export const magnetNeed = (lv: number) => Math.max(90, 180 - 9 * lv);
export const magnetGrab = (lv: number) => 10 + 4 * lv;

/** Seconds between a helper's zaps. */
export const helperInterval = (turbo: number) => 2.0 / (1 + 0.25 * turbo);

/** One held finger pops this often (seconds). */
export const HOLD_INTERVAL = 1 / 3;

export interface SculptureInfo {
  id: string;
  name: string;
  core: string;
  coreBlurb: string;
  /** The treasure's name in a word, for the shelf. */
  short: string;
  /** Coins per brick. */
  value: number;
  backdrop: string;
}

export const SCULPTURES: SculptureInfo[] = [
  { id: 'duck', name: 'Rubber Duck', core: 'Golden Egg', short: 'Egg', coreBlurb: 'Still warm. Somebody laid it in there.', value: 1, backdrop: 'bg-playroom.jpg' },
  { id: 'lighthouse', name: 'Lighthouse', core: 'Brass Lantern', short: 'Lantern', coreBlurb: 'The light that guides the ships home.', value: 2, backdrop: 'bg-seaside.jpg' },
  { id: 'whale', name: 'Whale', core: 'Giant Pearl', short: 'Pearl', coreBlurb: 'The whale was keeping it safe.', value: 4, backdrop: 'bg-bay.jpg' },
  { id: 'rocket', name: 'Rocket', core: 'Little Astronaut', short: 'Astro', coreBlurb: 'Ready for launch since forever.', value: 7, backdrop: 'bg-night.jpg' },
  { id: 'castle', name: 'Castle', core: 'Royal Crown', short: 'Crown', coreBlurb: 'Hidden in the keep, just as the legends said.', value: 11, backdrop: 'bg-meadow.jpg' },
  { id: 'dragon', name: 'Dragon', core: 'Dragon Egg', short: 'Dragon', coreBlurb: 'It wobbles. Something is about to happen…', value: 16, backdrop: 'bg-twilight.jpg' },
];

/** Bricks a colour's bin holds before it turns into coins: each bin fills about 8 times per sculpture. */
export const binCapacity = (colourTotal: number) => Math.max(6, Math.round(colourTotal / 8));
/** Bins start small so the first coins come quickly, then grow to full size. */
export const binCap = (full: number, fills: number) => Math.min(full, Math.round(8 * Math.pow(1.7, fills)));

/** When this few bricks remain, the rest burst off and the core shows. */
export const revealAt = (total: number) => Math.max(12, Math.ceil(total * 0.03));

/** Coins for finding a core, as a share of the sculpture's brick value. */
export const CORE_BONUS = 0.2;

/** Golden scoop: a balloon floats by; tap it for a bigger scoop and triple coins. */
export const GOLDEN = { firstAt: 50, every: [80, 130] as [number, number], float: 11, lasts: 20, scoopMul: 2, valueMul: 3, unlockAt: 1 };
