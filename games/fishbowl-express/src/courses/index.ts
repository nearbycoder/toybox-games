import { decodeParts } from '../sim/build';
import type { Course, PartKind, Seg, WorldId } from '../sim/types';

// Track pieces (units = grid cells).
const F = (len: number): Seg => ({ t: 'flat', len });
const S = (len: number, dh: number): Seg => ({ t: 'slope', len, dh });
const E = (len: number, dh: number): Seg => ({ t: 'ease', len, dh });
const D = (len: number, h: number): Seg => ({ t: 'dip', len, h });
const B = (n: number, len: number, h: number): Seg => ({ t: 'bumps', n, len, h });
const R = (len: number, n: number, h: number, dh = 0): Seg => ({ t: 'rocks', len, n, h, dh });
const G = (len: number, dh = 0): Seg => ({ t: 'gap', len, dh });
const T = (len: number, clear: number): Seg => ({ t: 'tunnel', len, clear });
const P = (dh: number): Seg => ({ t: 'step', dh });

interface Def {
  grid: [number, number];
  kit: Partial<Record<PartKind, number>>;
  fixed?: string;
  sol: string;
  cheap?: string[];
  /** Defaults to the solution's part count. */
  par?: number;
  push?: number;
  min: number;
  full: number;
  track: Seg[];
  tip?: string;
  newPart?: PartKind;
}

function course(world: WorldId, label: string, name: string, d: Def, daily = false): Course {
  return {
    id: daily ? `d${label}` : label,
    world,
    label,
    name,
    grid: { cols: d.grid[0], rows: d.grid[1] },
    kit: d.kit,
    fixed: d.fixed ? decodeParts(d.fixed, true) : undefined,
    minWater: d.min,
    fullWater: d.full,
    par: d.par ?? decodeParts(d.sol).length,
    push: d.push ?? 3,
    track: d.track,
    solution: decodeParts(d.sol),
    cheap: d.cheap?.map((s) => decodeParts(s)),
    tip: d.tip,
    newPart: d.newPart,
    daily,
  };
}

const W1 = 'backyard' as const;
const W2 = 'playroom' as const;
const W3 = 'boardwalk' as const;

export const COURSES: Course[] = [
  // ── World 1 · Backyard: wheels, holder, bricks ────────────────────────────
  course(W1, '1-1', 'First Delivery', {
    grid: [4, 2], kit: { wheel: 2 }, fixed: 'k01.h11.k21.k31', sol: 'w00.w30', cheap: [''],
    min: 0.5, full: 0.9, track: [F(2), E(6, -1), F(3)],
    tip: 'Tap Wheels, then tap a glowing spot under the cart.', newPart: 'wheel',
  }),
  course(W1, '1-2', 'Hold the Bowl', {
    grid: [4, 3], kit: { wheel: 2, holder: 1 }, fixed: 'k01.k11.k21.k31', sol: 'w00.w30.h12', cheap: ['w00.w30.h32'],
    min: 0.5, full: 0.68, track: [F(2), E(4, -1), B(3, 1.2, 0.16), F(3)],
    tip: 'The front of the cart dips on the slope. Where should the bowl ride?', newPart: 'holder',
  }),
  course(W1, '1-3', 'Long and Low', {
    grid: [5, 3], kit: { brick: 4, wheel: 2, holder: 1 }, sol: 'k01.k11.h21.k31.k41.w00.w40',
    cheap: [],
    min: 0.5, full: 0.75, track: [F(1.5), S(3, -1.3), F(1.5), S(2, -0.7), F(3)],
    tip: 'Short carts tip on sharp corners. Spread the wheels out.', newPart: 'brick',
  }),
  course(W1, '1-4', 'Bumpy Lawn', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, holder: 1 }, sol: 'k01.h11.k21.k31.w00.w30',
    cheap: ['k01.h11.k21.w00.w20'],
    min: 0.65, full: 0.7, track: [F(1), E(4, -1), B(4, 1.4, 0.18), F(3)],
  }),
  course(W1, '1-5', 'Hedge Tunnel', {
    grid: [5, 4], kit: { brick: 6, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.w00.w40',
    cheap: ['k01.k11.k21.k31.k41.h22.w00.w40'],
    min: 0.5, full: 0.9, track: [F(1), E(4, -1), F(2), T(5, 3.4), B(2, 1.2, 0.14), F(3)],
    tip: 'The hedge is low. Anything tall will hit it.',
  }),
  course(W1, '1-6', 'Sprinkler Slope', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.w00.w50',
    cheap: ['k01.h11.k21.w00.w20', 'k01.h11.k21.k31.w00.w30'],
    min: 0.6, full: 0.65, track: [F(2), S(3, -1.8), F(2), S(2, -0.8), F(3)],
  }),
  course(W1, '1-7', 'Watering Can Drop', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.w00.w50',
    cheap: ['k01.h11.k21.k31.w00.w30'], push: 4,
    min: 0.42, full: 0.5, track: [F(2), P(-1.2), F(6)],
  }),
  course(W1, '1-8', 'Gnome Hill', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.w00.w40.w20',
    cheap: ['k01.h11.k21.w00.w20', 'k01.h11.k21.k31.w00.w30'],
    min: 0.5, full: 0.56, track: [F(1), E(5, -1.6), F(1), D(4, 0.7), F(1), E(3, -0.4), F(3)],
  }),
  course(W1, '1-9', 'Paddling Pool', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.w00.w50',
    cheap: ['k01.h11.k21.w00.w20', 'k01.h11.k21.k31.w00.w30'], push: 3.5,
    min: 0.52, full: 0.6, track: [F(1), E(5, -1.8), S(1.2, 0.3), G(1.8, -0.6), F(6)],
  }),
  course(W1, '1-10', 'Shed Run', {
    grid: [6, 4], kit: { brick: 7, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.w00.w50',
    cheap: ['k01.h11.k21.w00.w20', 'k01.h11.k21.k31.w00.w30', 'k01.k11.h12.k21.k31.w00.w30'],
    min: 0.6, full: 0.8, track: [F(1), S(3, -1.4), F(2), T(4, 3.4), B(3, 1.3, 0.16), E(3, -0.6), F(3)],
  }),

  // ── World 2 · Playroom: springs, big wheels ──────────────────────────────
  course(W2, '2-1', 'Spring Loaded', {
    grid: [4, 3], kit: { spring: 1, holder: 1 }, fixed: 'k01.k21.k31.w00.w30', sol: 's11.h12', cheap: ['h11'], push: 4,
    min: 0.5, full: 0.65, track: [F(2), P(-1.2), F(6)],
    tip: 'Put the spring right under the bowl holder.', newPart: 'spring',
  }),
  course(W2, '2-2', 'Toy Track Drop', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.s11.k21.k31.h12.w00.w30',
    cheap: ['k01.h11.k21.k31.w00.w30'], push: 3.5,
    min: 0.55, full: 0.7, track: [F(2), P(-1.0), F(3), P(-1.0), F(5)],
  }),
  course(W2, '2-3', 'Block Bumps', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.w00.w40',
    cheap: ['k01.h11.k21.k31.w00.w30', 'k01.h11.k21.w00.w20'],
    min: 0.55, full: 0.64, track: [F(1), E(4, -1.6), B(5, 1.5, 0.2), F(3)],
  }),
  course(W2, '2-4', 'Big Wheels', {
    grid: [4, 2], kit: { bigwheel: 2, wheel: 2 }, fixed: 'k01.h11.k21.k31', sol: 'W00.W30', cheap: ['w00.w30'],
    min: 0.5, full: 0.8, track: [F(1), E(3, -0.5), S(2, -0.4), R(8, 6, 0.25, -0.8), E(3, -0.3), F(3)],
    tip: 'Big wheels roll over rocks that stop small ones.', newPart: 'bigwheel',
  }),
  course(W2, '2-5', 'Marble Run', {
    grid: [5, 3], kit: { brick: 5, wheel: 2, bigwheel: 2, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.W00.W40',
    cheap: ['k01.h11.k21.w00.w20', 'k01.k11.h21.k31.k41.W00.W40'], push: 3.5,
    min: 0.6, full: 0.75, track: [F(1), E(3, -0.6), R(6, 5, 0.25, -0.6), F(2), P(-1.0), F(5)],
  }),
  course(W2, '2-6', 'Under the Bed', {
    grid: [6, 4], kit: { brick: 6, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.w00.w50',
    cheap: ['k01.h11.k21.w00.w20', 'k01.k11.s21.h22.k31.k41.k51.w00.w50'],
    min: 0.6, full: 0.78, track: [F(1), E(4, -1), B(3, 1.3, 0.2), F(2), T(5, 3.4), F(3)],
    tip: 'A spring makes the cart taller. Will it fit under the bed?',
  }),
  course(W2, '2-7', 'Rug Ripples', {
    grid: [6, 3], kit: { brick: 6, wheel: 2, bigwheel: 2, spring: 1, holder: 1 }, sol: 'k01.k11.s21.k31.k41.k51.h22.W00.W50',
    cheap: ['k01.h11.k21.w00.w20'],
    min: 0.6, full: 0.85, track: [F(1), S(3, -1.2), F(1), R(7, 5, 0.22, -0.7), E(3, -0.5), F(3)],
  }),
  course(W2, '2-8', 'Train Set', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.k51.w00.w50',
    cheap: ['k01.h11.k21.w00.w20', 'k01.k11.h21.k31.k41.w00.w40'],
    min: 0.5, full: 0.65, track: [F(1), E(5, -1.8), D(4, 0.6), F(1), P(-0.9), F(5)],
  }),
  course(W2, '2-9', 'Bookshelf Slide', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.k51.w00.w50',
    cheap: ['k11.h01.w00.w10', 'k01.h11.k21.w00.w20'],
    min: 0.55, full: 0.7, track: [F(2), S(4, -2.2), F(2), P(-0.9), F(5)],
  }),
  course(W2, '2-10', 'Toy Box', {
    grid: [6, 4], kit: { brick: 6, wheel: 3, bigwheel: 2, spring: 1, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.W00.W50',
    cheap: ['k01.h11.k21.w00.w20', 'k01.k11.h21.k31.k41.w00.w40', 'k01.k11.s21.h22.k31.k41.k51.W00.W50'],
    min: 0.65, full: 0.72, track: [F(1), E(3, -0.8), R(6, 5, 0.24, -0.6), F(2), T(4, 3.4), P(-0.8), F(4)],
  }),

  // ── World 3 · Boardwalk: balloons, fans ──────────────────────────────────
  course(W3, '3-1', 'Balloon Ride', {
    grid: [4, 3], kit: { balloon: 3 }, fixed: 'k01.h11.k21.k31.w00.w30', sol: 'b02.b22.b32', cheap: ['', 'b02.b32'], push: 4,
    min: 0.4, full: 0.7, track: [F(2), P(-1.8), F(6)],
    tip: 'Balloons make the cart lighter, so it lands softly.', newPart: 'balloon',
  }),
  course(W3, '3-2', 'Pier Jump', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, balloon: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.b02.b42.b12.w00.w40.w20',
    cheap: ['k01.h11.k21.k31.w00.w30'], push: 4,
    min: 0.4, full: 0.52, track: [E(6, -2), S(1.5, 0.4), G(3, -0.8), F(6)],
  }),
  course(W3, '3-3', 'Seagull Drop', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, balloon: 3, spring: 1, holder: 1 }, sol: 'k01.s11.k21.k31.h12.b02.b32.b22.w00.w30',
    cheap: ['k01.h11.k21.w00.w20', 'k01.h11.k21.k31.w00.w30.b02'], push: 4,
    min: 0.5, full: 0.75, track: [F(2), P(-2.5), F(6)],
  }),
  course(W3, '3-4', 'Fan Power', {
    grid: [4, 3], kit: { fan: 1 }, fixed: 'k01.h11.k21.k31.w00.w30', sol: 'f02', cheap: [''],
    min: 0.5, full: 0.9, track: [F(2), E(6, 1.0), F(5)],
    tip: 'Fans push the cart along, even uphill.', newPart: 'fan',
  }),
  course(W3, '3-5', 'Gangway', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, fan: 2, holder: 1 }, sol: 'f01.h11.k21.k31.w00.w30',
    cheap: ['k01.h11.k21.k31.w00.w30'],
    min: 0.5, full: 0.8, track: [F(2), E(6, 2.0), F(5)],
  }),
  course(W3, '3-6', 'Harbour Hop', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, fan: 2, balloon: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.f02.f42.w00.w40',
    cheap: ['k01.h11.k21.k31.w00.w30.f02'],
    min: 0.35, full: 0.48, track: [F(2), E(4, 0.6), F(1), S(1.2, 0.3), G(2, -1), F(6)],
  }),
  course(W3, '3-7', 'Rope Bridge', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, fan: 1, spring: 1, holder: 1 }, sol: 'f01.k11.s21.k31.k41.k51.h22.w00.w50',
    cheap: ['k01.k11.h21.k31.k41.k51.w00.w50'],
    min: 0.6, full: 0.8, track: [F(2), D(4, -0.6), D(4, -0.6), E(4, 0.8), F(4)],
  }),
  course(W3, '3-8', 'Pier Tunnel', {
    grid: [5, 4], kit: { brick: 5, wheel: 3, fan: 2, holder: 1 }, sol: 'f01.k11.h21.k31.k41.w00.w40',
    cheap: ['k01.h11.k21.k31.w00.w30', 'k01.k11.k21.h12.k31.f02.w00.w30'],
    min: 0.6, full: 0.88, track: [F(2), E(4, 1.0), F(2), T(5, 3.4), F(4)],
  }),
  course(W3, '3-9', 'Boardwalk Rocks', {
    grid: [6, 3], kit: { brick: 6, wheel: 2, bigwheel: 2, balloon: 2, spring: 1, holder: 1 }, sol: 'k01.k11.s21.k31.k41.k51.h22.b02.W00.W50',
    cheap: ['k01.k11.h21.k31.k41.k51.W00.W50', 'k01.h11.k21.w00.w20'], push: 3.5,
    min: 0.55, full: 0.7, track: [F(1), E(3, -0.8), R(6, 5, 0.24, -0.6), F(1), P(-1.5), F(5)],
  }),
  course(W3, '3-10', 'Grand Delivery', {
    grid: [6, 4], kit: { brick: 6, wheel: 3, bigwheel: 2, fan: 2, balloon: 3, spring: 1, holder: 1 }, sol: 'k01.k11.h21.k31.k41.f02.W00.W40',
    cheap: ['k01.k11.h21.k31.k41.k51.w00.w50'],
    min: 0.6, full: 0.72, track: [F(2), E(5, 1.2), F(2), T(4, 3.4), E(3, -1.2), P(-1.0), F(5)],
  }),
];

/** Daily pool: one per day (UTC), opens after 4 deliveries. Mixed parts. */
export const DAILY: Course[] = [
  course(W1, '1', 'Daily: Garden Gallop', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.k51.w00.w50',
    min: 0.5, full: 0.85, track: [F(1), E(4, -1.2), B(3, 1.4, 0.2), F(1), P(-0.9), F(4)],
  }, true),
  course(W2, '2', 'Daily: Pillow Fort', {
    grid: [6, 4], kit: { brick: 6, wheel: 3, bigwheel: 2, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.W00.W50',
    min: 0.6, full: 0.88, track: [F(1), E(3, -0.6), R(5, 4, 0.24, -0.5), F(2), T(4, 3.4), F(3)],
  }, true),
  course(W3, '3', 'Daily: Sea Breeze', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, fan: 2, holder: 1 }, sol: 'k01.k11.h21.k31.k41.f02.w00.w40',
    min: 0.6, full: 0.85, track: [F(2), E(5, 1.4), F(2), E(4, -0.8), F(3)],
  }, true),
  course(W1, '4', 'Daily: Hose Hop', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.k51.w00.w50',
    push: 3.5, min: 0.5, full: 0.7, track: [F(1), E(5, -1.8), S(1.2, 0.3), G(1.6, -0.6), F(2), P(-0.8), F(4)],
  }, true),
  course(W2, '5', 'Daily: Crayon Canyon', {
    grid: [6, 3], kit: { brick: 6, wheel: 2, bigwheel: 2, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.k51.W00.W50',
    min: 0.5, full: 0.8, track: [F(1), S(3, -1.2), R(5, 4, 0.24, -0.4), F(1), P(-1.0), F(4)],
  }, true),
  course(W3, '6', 'Daily: Gull Glide', {
    grid: [5, 3], kit: { brick: 5, wheel: 3, balloon: 3, holder: 1 }, sol: 'k01.h11.k21.k31.b02.b32.b22.w00.w30',
    push: 4, min: 0.35, full: 0.45, track: [F(2), P(-1.6), F(2), P(-1.2), F(5)],
  }, true),
  course(W1, '7', 'Daily: Fence Line', {
    grid: [6, 4], kit: { brick: 7, wheel: 3, holder: 1 }, sol: 'k01.k11.h21.k31.k41.k51.w00.w50',
    min: 0.55, full: 0.72, track: [F(1), S(2.5, -1.2), F(2), T(4, 3.4), S(2.5, -1), F(3)],
  }, true),
  course(W2, '8', 'Daily: Stair Car', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, spring: 1, holder: 1 }, sol: 'k01.k11.s21.h22.k31.k41.k51.w00.w50',
    push: 3.5, min: 0.5, full: 0.75, track: [F(2), P(-0.8), F(2.5), P(-0.8), F(2.5), P(-0.8), F(4)],
  }, true),
  course(W3, '9', 'Daily: Pier Climb', {
    grid: [6, 3], kit: { brick: 6, wheel: 3, fan: 2, spring: 1, holder: 1 }, sol: 'f01.k11.s21.k31.k41.k51.h22.w00.w50',
    min: 0.6, full: 0.92, track: [F(2), E(4, 1.0), B(3, 1.3, 0.16), E(4, 0.6), F(4)],
  }, true),
  course(W2, '10', 'Daily: Block Party', {
    grid: [6, 4], kit: { brick: 6, wheel: 3, bigwheel: 2, spring: 1, balloon: 2, holder: 1 }, sol: 'k01.k11.s21.k31.k41.k51.h22.W00.W50',
    min: 0.55, full: 0.8, track: [F(1), E(3, -0.8), R(5, 4, 0.24, -0.5), F(1), P(-1.2), F(4)],
  }, true),
];

export const ALL_COURSES = [...COURSES, ...DAILY];
export const courseById = (id: string) => ALL_COURSES.find((c) => c.id === id);
