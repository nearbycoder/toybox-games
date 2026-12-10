import type { BoxDef } from '../logic/types.ts';
import { from, mesh } from './geom.ts';

// Box 1: one idea per side. A lever missing its handle, one gear to fit,
// a rail with a gap, and a balance that needs more weight than you think.

const crank = { u: -2.7, v: 1.5 };
const peg = from(crank, mesh('gM', 'gM'), 0);
const out = from(peg, mesh('gM', 'gS'), 0);

export const RED: BoxDef = {
  id: 'red',
  name: 'The Red Box',
  blurb: 'Lever, gear, rail and balance',
  shell: { main: 'red', accents: ['white', 'yellow', 'red'], trim: 'white' },
  background: 'bg_attic.jpg',
  trophy: 'cup',
  startYaw: -28,
  doors: [
    { id: 'd1', face: 'F', kind: 'hinge', hinge: 'left', u: -2.1, v: -0.6, w: 3.6, h: 3.8, depth: 3.0, color: 'white' },
    { id: 'd2', face: 'R', kind: 'drawer', u: 0, v: -2.8, w: 4.4, h: 2.0, depth: 3.0, color: 'yellow' },
    { id: 'd3', face: 'B', kind: 'flap', u: 0.2, v: -2.0, w: 4.6, h: 2.8, depth: 2.6, color: 'white' },
    { id: 'lid', face: 'T', kind: 'lid', hinge: 'top', u: -0.6, v: 0.9, w: 4.6, h: 4.6, depth: 3.4, color: 'yellow' },
  ],
  mechs: [
    { id: 'lever', type: 'lever', face: 'F', u: 3.0, v: -1.2, len: 3.3, swing: 35, handle: 'b1x2', opens: ['d1'], color: 'yellow' },
    {
      id: 'gears',
      type: 'gears',
      face: 'R',
      crank: { ...crank, gear: 'gM' },
      pegs: [{ id: 'gears.p1', ...peg }],
      outs: [{ id: 'gears.out', ...out, gear: 'gS', need: 'cw', opens: ['d2'] }],
      color: 'white',
    },
    { id: 'rail', type: 'slider', face: 'B', v: 2.2, u0: -4.4, u1: 3.6, gaps: [{ id: 'rail.gap', u: -1.4, len: 3 }], opens: ['d3'], color: 'blue' },
    { id: 'scale', type: 'balance', face: 'L', u: 0, v: 1.2, arm: 3.0, counter: ['b1x2', 'b1x2'], slots: 2, opens: ['lid'], color: 'yellow' },
  ],
  pickups: [
    { id: 'handle', kind: 'b1x2', color: 'blue', face: 'T', u: 2.6, v: -2.9 },
    { id: 'gear', kind: 'gM', color: 'yellow', face: 'F', u: -2.1, v: 0, in: 'd1' },
    { id: 'step', kind: 'b1x3', color: 'green', face: 'R', u: 0, v: 0, in: 'd2' },
    { id: 'weight', kind: 'b2x2', color: 'orange', face: 'B', u: 0.2, v: 0, in: 'd3' },
    { id: 'trophy', kind: 'trophy', color: 'bronze', face: 'T', u: -0.6, v: 0.9, in: 'lid' },
  ],
  solution: [
    { t: 'take', id: 'handle' },
    { t: 'place', item: 'handle', socket: 'lever.handle' },
    { t: 'use', id: 'lever' },
    { t: 'take', id: 'gear' },
    { t: 'place', item: 'gear', socket: 'gears.p1' },
    { t: 'use', id: 'gears' },
    { t: 'take', id: 'step' },
    { t: 'place', item: 'step', socket: 'rail.gap' },
    { t: 'use', id: 'rail' },
    { t: 'take', id: 'weight' },
    { t: 'place', item: 'weight', socket: 'scale.pan' },
    { t: 'remove', socket: 'lever.handle' },
    { t: 'place', item: 'handle', socket: 'scale.pan' },
    { t: 'take', id: 'trophy' },
  ],
};
