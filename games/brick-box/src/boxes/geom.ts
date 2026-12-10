import { radius } from '../logic/gears.ts';
import type { GearKind } from '../logic/types.ts';

export interface P {
  u: number;
  v: number;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** The point `dist` away from `p` at `deg` (0 = right, 90 = up). */
export function from(p: P, dist: number, deg: number): P {
  const a = (deg * Math.PI) / 180;
  return { u: r3(p.u + dist * Math.cos(a)), v: r3(p.v + dist * Math.sin(a)) };
}

/** Centre distance at which two gears mesh. */
export const mesh = (a: GearKind, b: GearKind) => radius(a) + radius(b);

/** A point `ra` from `a` and `rb` from `b`; `side` picks which of the two (+1 = left of a→b). */
export function meet(a: P, ra: number, b: P, rb: number, side: 1 | -1): P {
  const dx = b.u - a.u;
  const dy = b.v - a.v;
  const d = Math.hypot(dx, dy);
  const x = (ra * ra - rb * rb + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, ra * ra - x * x));
  const ux = dx / d;
  const uy = dy / d;
  return { u: r3(a.u + ux * x - uy * h * side), v: r3(a.v + uy * x + ux * h * side) };
}
