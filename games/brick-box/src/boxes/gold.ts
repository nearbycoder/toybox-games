import type { BoxDef } from '../logic/types.ts';
import { from, meet, mesh } from './geom.ts';

// Box 3: everything at once. The lid has three bolts, one per side, and each
// side's machine pulls one back. The right-side gear train drives two ratchets.

const C = { u: -3.6, v: 2.6 };
const p1 = from(C, mesh('gS', 'gL'), 0);
const p2 = from(p1, mesh('gL', 'gS'), 0);
const o1 = from(p2, mesh('gS', 'gM'), -90);
const p4 = from(o1, mesh('gM', 'gM'), -150);
const o2 = from(p4, mesh('gM', 'gS'), -170);
const p3 = meet(C, mesh('gS', 'gL'), o1, mesh('gL', 'gM'), -1);

export const GOLD: BoxDef = {
  id: 'gold',
  name: 'The Gold Box',
  blurb: 'Three bolts, one on each side',
  shell: { main: 'yellow', accents: ['white', 'orange', 'yellow'], trim: 'blue' },
  background: 'bg_greenhouse.jpg',
  trophy: 'crown',
  startYaw: -30,
  doors: [
    { id: 'gate', face: 'F', kind: 'hinge', hinge: 'left', u: -1.8, v: -0.3, w: 4.0, h: 4.2, depth: 2.8, color: 'blue' },
    { id: 'gdrawer', face: 'R', kind: 'drawer', u: 2.7, v: -3.6, w: 3.6, h: 2.0, depth: 2.6, color: 'blue' },
    { id: 'mdrawer', face: 'B', kind: 'drawer', u: 0.3, v: -3.8, w: 5.2, h: 1.6, depth: 4.2, color: 'blue' },
    { id: 'lid', face: 'T', kind: 'lid', hinge: 'top', u: 0, v: 0.6, w: 5.0, h: 5.0, depth: 3.0, color: 'blue' },
  ],
  mechs: [
    { id: 'winch', type: 'winch', face: 'F', u: 2.8, v: -1.0, pu: 1.4, pv: 2.6, handle: 'b1x1', opens: ['gate'], color: 'blue' },
    { id: 'rail', type: 'slider', face: 'F', v: -3.2, u0: -4.6, u1: 3.4, gaps: [{ id: 'rail.gap', u: -1.6, len: 4 }], opens: ['lid'], color: 'white' },
    {
      id: 'train',
      type: 'gears',
      face: 'R',
      crank: { ...C, gear: 'gS' },
      pegs: [
        { id: 'train.p1', ...p1 },
        { id: 'train.p2', ...p2 },
        { id: 'train.p3', ...p3 },
        { id: 'train.p4', ...p4 },
      ],
      outs: [
        { id: 'train.o1', ...o1, gear: 'gM', need: 'ccw', opens: ['gdrawer'] },
        { id: 'train.o2', ...o2, gear: 'gS', need: 'ccw', opens: ['lid'] },
      ],
      color: 'white',
    },
    {
      id: 'run',
      type: 'marble',
      face: 'B',
      u0: -4,
      v0: 3.4,
      dx: 1,
      dy: 1.2,
      lanes: 9,
      rows: 5,
      start: 4,
      goal: 3,
      cells: [
        { r: 0, k: 4, socket: 'run.x', dir: 'R' },
        { r: 1, k: 3, fixed: 'L' },
        { r: 1, k: 5, fixed: 'R' },
        { r: 2, k: 2, socket: 'run.y', dir: 'L' },
        { r: 2, k: 4, fixed: 'R' },
        { r: 2, k: 6, fixed: 'R' },
        { r: 3, k: 1, fixed: 'L' },
        { r: 3, k: 3, fixed: 'R' },
        { r: 3, k: 5, fixed: 'R' },
        { r: 3, k: 7, fixed: 'L' },
        { r: 4, k: 0, fixed: 'R' },
        { r: 4, k: 2, fixed: 'L' },
        { r: 4, k: 4, socket: 'run.z', dir: 'L' },
        { r: 4, k: 6, fixed: 'L' },
      ],
      opens: ['mdrawer'],
      color: 'white',
    },
    { id: 'scale', type: 'balance', face: 'L', u: 0, v: 1.2, arm: 3.0, counter: ['b2x2', 'b1x2'], slots: 3, opens: ['lid'], color: 'blue' },
  ],
  pickups: [
    { id: 'knob', kind: 'b1x1', color: 'red', face: 'T', u: 3.3, v: -3.4 },
    { id: 'small', kind: 'gS', color: 'red', face: 'F', u: -2.7, v: 0, in: 'gate', z: 0.85 },
    { id: 'large', kind: 'gL', color: 'white', face: 'F', u: -1.8, v: 0, in: 'gate', z: 2.2 },
    { id: 'rampC', kind: 'ramp', color: 'white', face: 'F', u: -0.8, v: 0, in: 'gate', z: 0.85 },
    { id: 'marble', kind: 'marble', color: 'steel', face: 'R', u: 1.5, v: 0, in: 'gdrawer', z: 1.3 },
    { id: 'rampA', kind: 'ramp', color: 'white', face: 'R', u: 3.2, v: 0, in: 'gdrawer', z: 0.75 },
    { id: 'rampB', kind: 'ramp', color: 'white', face: 'R', u: 3.2, v: 0, in: 'gdrawer', z: 1.85 },
    { id: 'long', kind: 'b1x4', color: 'blue', face: 'B', u: 0.3, v: 0, in: 'mdrawer', z: 3.55 },
    { id: 'heavy', kind: 'b2x2', color: 'red', face: 'B', u: -1.2, v: 0, in: 'mdrawer', z: 1.2 },
    { id: 'medium', kind: 'gM', color: 'red', face: 'B', u: 1.3, v: 0, in: 'mdrawer', pose: 'flat', z: 1.5 },
    { id: 'trophy', kind: 'trophy', color: 'gold', face: 'T', u: 0, v: 0.6, in: 'lid' },
  ],
  solution: [
    { t: 'take', id: 'knob' },
    { t: 'place', item: 'knob', socket: 'winch.handle' },
    { t: 'use', id: 'winch' },
    { t: 'take', id: 'small' },
    { t: 'take', id: 'large' },
    { t: 'take', id: 'rampC' },
    { t: 'place', item: 'large', socket: 'train.p1' },
    { t: 'place', item: 'small', socket: 'train.p2' },
    { t: 'use', id: 'train' },
    { t: 'take', id: 'marble' },
    { t: 'take', id: 'rampA' },
    { t: 'take', id: 'rampB' },
    { t: 'place', item: 'marble', socket: 'run.holder' },
    { t: 'place', item: 'rampA', socket: 'run.x' },
    { t: 'flip', socket: 'run.x' },
    { t: 'place', item: 'rampB', socket: 'run.y' },
    { t: 'flip', socket: 'run.y' },
    { t: 'place', item: 'rampC', socket: 'run.z' },
    { t: 'use', id: 'run' },
    { t: 'take', id: 'long' },
    { t: 'take', id: 'heavy' },
    { t: 'take', id: 'medium' },
    { t: 'place', item: 'long', socket: 'rail.gap' },
    { t: 'use', id: 'rail' },
    { t: 'place', item: 'medium', socket: 'train.p4' },
    { t: 'use', id: 'train' },
    { t: 'place', item: 'heavy', socket: 'scale.pan' },
    { t: 'remove', socket: 'rail.gap' },
    { t: 'place', item: 'long', socket: 'scale.pan' },
    { t: 'take', id: 'trophy' },
  ],
};
