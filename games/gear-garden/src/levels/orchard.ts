import type { LevelDef } from './types';
import { CW, CCW, S, M, L, windmill, pump, conveyor, gate, kit, G, B, X1, HALF } from './build';

const base = { garden: 'orchard' as const };

export const orchard: LevelDef[] = [
  {
    ...base, id: 'orchard-01', index: 0, name: "Windy Day", w: 7, h: 4,
    rows: [".......",".......",".......","......o"],
    sources: [windmill(4, 0, S, CCW)],
    devices: [pump(2, 2, 1, CCW, X1), pump(0, 2, -1, CW, X1)],
    kit: kit(4, 1, 0, 0),
    solution: [G(2, 0, S), G(2, 2, S), G(0, 2, S)],
    caption: "The windmill turns all by itself, up in the wind",
  },
  {
    ...base, id: 'orchard-02', index: 1, name: "Garden Gate", w: 5, h: 3,
    sources: [windmill(0, 0, S, CCW)],
    devices: [pump(0, 2, 1, CW, X1), gate(2, 2, CCW, 2.4)],
    kit: kit(3),
    solution: [G(0, 2, S), G(2, 2, S)],
    caption: "Turn the winch the arrow's way to lift the gate",
  },
  {
    ...base, id: 'orchard-03', index: 2, name: "Middle Gear", w: 7, h: 5,
    rows: ["....o.o",".......",".......",".......","......."],
    sources: [windmill(5, 0, S, CCW)],
    devices: [pump(0, 3, -1, CW, X1), pump(2, 3, 1, CCW, X1)],
    kit: kit(3, 2, 1, 0),
    solution: [G(5, 3, M), G(2, 3, S), G(0, 3, S)],
  },
  {
    ...base, id: 'orchard-04', index: 3, name: "Up and Over", w: 7, h: 4,
    rows: ["o......","......o",".......","......."],
    sources: [windmill(1, 0, S, CCW)],
    devices: [pump(4, 3, -1, CCW, X1), pump(6, 3, 1, CW, X1), gate(3, 0, CW, 1.6)],
    kit: kit(3, 2, 0, 0),
    solution: [G(3, 0, S), G(1, 3, M), G(4, 3, S), G(6, 3, S)],
  },
  {
    ...base, id: 'orchard-05', index: 4, name: "Gatekeeper", w: 6, h: 4,
    rows: ["....o.","......","..... ","......"],
    sources: [windmill(5, 0, S, CCW)],
    devices: [pump(0, 3, -1, CW, X1), pump(2, 3, 1, CCW, X1), gate(4, 3, CW, -2.4)],
    kit: kit(4, 1, 0, 1),
    solution: [G(0, 3, S), B([5,0], [0,3], true), G(2, 3, S), G(4, 3, S)],
  },
  {
    ...base, id: 'orchard-06', index: 5, name: "Seeds and Showers", w: 8, h: 4,
    rows: ["........",".. ....."," ......."," ......."],
    sources: [windmill(1, 0, S, CCW)],
    devices: [conveyor(5, 3, -1, CCW, X1), pump(7, 3, 1, CW, X1), gate(3, 0, CW, 9.4)],
    kit: kit(4, 1, 0, 1),
    solution: [G(3, 0, S), G(5, 3, S), B([1,0], [5,3]), G(7, 3, S)],
  },
  {
    ...base, id: 'orchard-07', index: 6, name: "Crossed Wires", w: 7, h: 5,
    rows: [".......",".......","......."," .. ...","......."],
    sources: [windmill(4, 0, S, CW)],
    devices: [pump(6, 4, -1, CCW, X1), pump(0, 4, -1, CCW, X1), gate(3, 4, CW, 3.6)],
    kit: kit(4, 1, 1, 1),
    solution: [G(0, 4, S), B([4,0], [0,4], true), G(3, 4, M), G(6, 4, S)],
  },
  {
    ...base, id: 'orchard-08', index: 7, name: "Apple Cart", w: 7, h: 5,
    rows: [".......","..... .","... ...",". .....","......."],
    sources: [windmill(2, 0, S, CW)],
    devices: [pump(4, 4, -1, CCW, X1), conveyor(6, 2, 1, CCW, X1), gate(0, 0, CCW, 1.6)],
    kit: kit(6, 0, 1, 0),
    solution: [G(0, 0, S), G(2, 2, S), G(4, 2, S), G(4, 4, S), G(6, 2, S)],
  },
  {
    ...base, id: 'orchard-09', index: 8, name: "Harvest Time", w: 8, h: 4,
    rows: ["........","...o....","........","........"],
    sources: [windmill(3, 0, S, CCW)],
    devices: [pump(7, 2, -1, CW, X1), pump(1, 3, -1, CCW, HALF), gate(5, 0, CW, 4.6)],
    kit: kit(5, 2, 0, 0),
    solution: [G(1, 0, S), G(5, 0, S), G(1, 3, M), G(5, 2, S), G(7, 2, S)],
  },
  {
    ...base, id: 'orchard-10', index: 9, name: "The Big Machine", w: 8, h: 4,
    rows: [".......o","........","........","........"],
    sources: [windmill(6, 0, S, CW)],
    devices: [conveyor(3, 3, 1, CW, X1), pump(0, 3, -1, CCW, X1), gate(4, 0, CCW, -2.4)],
    kit: kit(4, 1, 1, 1),
    solution: [G(4, 0, S), G(6, 3, M), G(3, 3, S), G(0, 3, S), B([6,0], [0,3], true)],
  },
];

void [M, L, CW, conveyor, B, HALF];
