import type { BoxDef } from '../logic/types.ts';
import { from, meet, mesh } from './geom.ts';

// Box 2: gears that must turn the right way, a marble run, a push rod over
// the top, and a crank that needs gears borrowed from the first machine.

// Right side: crank → two gears → ratchet. One spare peg turns it the wrong way.
const rC = { u: -2.8, v: 0.6 };
const rO = { u: 2.8, v: 0.6 };
const rP3 = meet(rC, mesh('gM', 'gL'), rO, mesh('gL', 'gM'), 1);
const rP2 = from(rO, mesh('gS', 'gM'), -120);
const rP1 = meet(rC, mesh('gM', 'gL'), rP2, mesh('gL', 'gS'), -1);

// Back: crank (needs a handle) → M → S → big ratchet gear.
const bC = { u: -3.2, v: -2.0 };
const bO = { u: 2.4, v: -2.4 };
const bQ1 = from(bC, mesh('gS', 'gM'), 30);
const bQ2 = meet(bQ1, mesh('gM', 'gS'), bO, mesh('gS', 'gL'), -1);

export const BLUE: BoxDef = {
  id: 'blue',
  name: 'The Blue Box',
  blurb: 'Gears, marbles and a push rod',
  shell: { main: 'blue', accents: ['white', 'yellow', 'blue'], trim: 'yellow' },
  background: 'bg_study.jpg',
  trophy: 'star',
  startYaw: -30,
  doors: [
    { id: 'panel', face: 'L', kind: 'slide', slide: 'right', free: true, u: 0, v: 0, w: 4.6, h: 4.2, depth: 2.4, color: 'white' },
    { id: 'gdoor', face: 'R', kind: 'hinge', hinge: 'right', u: 3.0, v: -3.7, w: 3.0, h: 1.8, depth: 2.6, color: 'yellow' },
    { id: 'drawer', face: 'F', kind: 'drawer', u: 0, v: -3.9, w: 6.0, h: 1.6, depth: 3.0, color: 'yellow' },
    { id: 'bdoor', face: 'B', kind: 'hinge', hinge: 'left', u: 2.2, v: 2.6, w: 3.6, h: 3.0, depth: 2.2, color: 'white' },
    { id: 'lid', face: 'T', kind: 'lid', hinge: 'top', u: 0.6, v: 0.2, w: 4.6, h: 4.6, depth: 3.0, color: 'yellow' },
  ],
  mechs: [
    {
      id: 'right',
      type: 'gears',
      face: 'R',
      crank: { ...rC, gear: 'gM' },
      pegs: [
        { id: 'right.p1', ...rP1 },
        { id: 'right.p2', ...rP2 },
        { id: 'right.p3', ...rP3 },
      ],
      outs: [{ id: 'right.out', ...rO, gear: 'gM', need: 'ccw', opens: ['gdoor'] }],
      color: 'white',
    },
    {
      id: 'run',
      type: 'marble',
      face: 'F',
      u0: -4,
      v0: 3.4,
      dx: 1,
      dy: 1.2,
      lanes: 9,
      rows: 5,
      start: 2,
      goal: 3,
      cells: [
        { r: 0, k: 2, fixed: 'R' },
        { r: 1, k: 3, socket: 'run.a', dir: 'L' },
        { r: 2, k: 2, fixed: 'L' },
        { r: 2, k: 4, fixed: 'R' },
        { r: 3, k: 1, fixed: 'R' },
        { r: 3, k: 3, fixed: 'L' },
        { r: 3, k: 5, socket: 'run.b', dir: 'R' },
        { r: 4, k: 2, fixed: 'L' },
        { r: 4, k: 4, fixed: 'L' },
        { r: 4, k: 6, fixed: 'R' },
      ],
      opens: ['drawer'],
      color: 'white',
    },
    { id: 'rod', type: 'rod', face: 'T', u: -3.6, v0: -4.6, v1: 4.6, gaps: [{ id: 'rod.gap', v: -0.6, len: 2 }], opens: ['bdoor'], color: 'yellow' },
    {
      id: 'back',
      type: 'gears',
      face: 'B',
      crank: { ...bC, gear: 'gS', handle: 'b1x2' },
      pegs: [
        { id: 'back.q1', ...bQ1 },
        { id: 'back.q2', ...bQ2 },
      ],
      outs: [{ id: 'back.out', ...bO, gear: 'gL', need: 'ccw', opens: ['lid'] }],
      color: 'white',
    },
  ],
  pickups: [
    { id: 'rampA', kind: 'ramp', color: 'red', face: 'T', u: 2.6, v: -3.5 },
    { id: 'small', kind: 'gS', color: 'red', face: 'L', u: 1.25, v: 0, in: 'panel', z: 0.7 },
    { id: 'large', kind: 'gL', color: 'yellow', face: 'L', u: -0.4, v: 0, in: 'panel', z: 1.8 },
    { id: 'marble', kind: 'marble', color: 'steel', face: 'R', u: 2.4, v: 0, in: 'gdoor' },
    { id: 'rampB', kind: 'ramp', color: 'red', face: 'R', u: 3.4, v: 0, in: 'gdoor', pose: 'flat' },
    { id: 'rod', kind: 'rod', color: 'yellow', face: 'F', u: -1.4, v: 0, in: 'drawer' },
    { id: 'handle', kind: 'b1x2', color: 'red', face: 'F', u: 1.6, v: 0, in: 'drawer' },
    { id: 'medium', kind: 'gM', color: 'blue', face: 'B', u: 2.2, v: 0, in: 'bdoor' },
    { id: 'trophy', kind: 'trophy', color: 'silver', face: 'T', u: 0.6, v: 0.2, in: 'lid' },
  ],
  solution: [
    { t: 'take', id: 'rampA' },
    { t: 'open', door: 'panel' },
    { t: 'take', id: 'small' },
    { t: 'take', id: 'large' },
    { t: 'place', item: 'large', socket: 'right.p1' },
    { t: 'place', item: 'small', socket: 'right.p2' },
    { t: 'use', id: 'right' },
    { t: 'take', id: 'marble' },
    { t: 'take', id: 'rampB' },
    { t: 'place', item: 'marble', socket: 'run.holder' },
    { t: 'place', item: 'rampA', socket: 'run.a' },
    { t: 'flip', socket: 'run.a' },
    { t: 'place', item: 'rampB', socket: 'run.b' },
    { t: 'flip', socket: 'run.b' },
    { t: 'use', id: 'run' },
    { t: 'take', id: 'rod' },
    { t: 'take', id: 'handle' },
    { t: 'place', item: 'rod', socket: 'rod.gap' },
    { t: 'use', id: 'rod' },
    { t: 'take', id: 'medium' },
    { t: 'place', item: 'handle', socket: 'back.handle' },
    { t: 'place', item: 'medium', socket: 'back.q1' },
    { t: 'remove', socket: 'right.p2' },
    { t: 'place', item: 'small', socket: 'back.q2' },
    { t: 'use', id: 'back' },
    { t: 'take', id: 'trophy' },
  ],
};
