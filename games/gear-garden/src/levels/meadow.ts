import type { LevelDef } from './types';
import { CW, CCW, S, M, L, wheel, pump, kit, G, X1, X2, HALF, THIRD } from './build';

const base = { garden: 'meadow' as const };

export const meadow: LevelDef[] = [
  {
    ...base, id: 'meadow-01', index: 0, name: 'First Drops', w: 5, h: 3,
    sources: [wheel(0, 2, S)],
    devices: [pump(2, 2, 1, CCW, X1)],
    kit: kit(1),
    solution: [G(2, 2, S)],
    caption: 'Tap the gear, then the glowing peg',
  },
  {
    ...base, id: 'meadow-02', index: 1, name: 'Turn Around', w: 6, h: 3,
    sources: [wheel(0, 2, S)],
    devices: [pump(4, 2, 1, CW, X1)],
    kit: kit(2),
    solution: [G(2, 2, S), G(4, 2, S)],
    caption: 'Each gear turns the next one the other way',
  },
  {
    ...base, id: 'meadow-03', index: 2, name: 'Faster!', w: 6, h: 4,
    sources: [wheel(0, 3, M)],
    devices: [pump(3, 3, 1, CCW, X2)],
    kit: kit(1, 1),
    solution: [G(3, 3, S)],
    caption: 'A big gear spins a small gear faster: water flies farther',
  },
  {
    ...base, id: 'meadow-04', index: 3, name: 'Gently Now', w: 7, h: 4,
    sources: [wheel(0, 3, S)],
    devices: [pump(5, 3, 1, CW, HALF)],
    kit: kit(3, 1),
    solution: [G(2, 3, S), G(5, 3, M)],
    caption: 'A medium gear on the pump turns it at half speed. Bridge the gap first',
  },
  {
    ...base, id: 'meadow-05', index: 4, name: "Pass It On", w: 8, h: 5,
    rows: [".. .....","........","........",".o.....o","........"],
    sources: [wheel(0, 3, S, CW)],
    devices: [pump(3, 4, 1, CCW, X1)],
    kit: kit(3, 2, 0, 0),
    solution: [G(0, 1, S), G(3, 1, M), G(3, 4, S)],
    caption: "Gears in the middle just pass the turn along",
  },
  {
    ...base, id: 'meadow-06', index: 5, name: "Two Thirsty Flowers", w: 7, h: 5,
    sources: [wheel(4, 3, S, CW)],
    devices: [pump(0, 3, -1, CW, X1), pump(6, 3, -1, CCW, X1)],
    kit: kit(4, 1, 0, 0),
    solution: [G(2, 3, S), G(6, 3, S), G(0, 3, S)],
    caption: "One wheel can water two flowers",
  },
  {
    ...base, id: 'meadow-07', index: 6, name: "The Long Way", w: 6, h: 4,
    rows: ["......","......","... ..","......"],
    sources: [wheel(4, 3, M, CW)],
    devices: [pump(0, 2, -1, CW, X2)],
    kit: kit(5, 1, 0, 0),
    solution: [G(4, 0, S), G(2, 0, S), G(0, 0, S), G(0, 2, S)],
    caption: "No room down here? Go around the top",
  },
  {
    ...base, id: 'meadow-08', index: 7, name: "Big and Slow", w: 8, h: 5,
    rows: ["........","........","........","........",".......o"],
    sources: [wheel(6, 4, S, CW)],
    devices: [pump(2, 2, 1, CW, THIRD)],
    kit: kit(2, 1, 1, 0),
    solution: [G(6, 2, S), G(2, 2, L)],
    caption: "A large gear turns slowly: a third of the speed",
  },
  {
    ...base, id: 'meadow-09', index: 8, name: "Half and Whole", w: 8, h: 4,
    sources: [wheel(7, 2, S, CCW)],
    devices: [pump(1, 3, 1, CW, HALF), pump(5, 2, 1, CW, X1)],
    kit: kit(5, 2, 0, 0),
    solution: [G(5, 2, S), G(5, 0, S), G(3, 0, S), G(1, 0, S), G(1, 3, M)],
    caption: "Every flower wants its own speed",
  },
  {
    ...base, id: 'meadow-10', index: 9, name: "Meadow Machine", w: 8, h: 5,
    sources: [wheel(7, 4, S, CW)],
    devices: [pump(5, 4, 1, CCW, X1), pump(1, 3, -1, CW, HALF)],
    kit: kit(7, 2, 0, 0),
    solution: [G(5, 4, S), G(5, 2, S), G(5, 0, S), G(3, 0, S), G(1, 0, S), G(1, 3, M)],
  },
];

