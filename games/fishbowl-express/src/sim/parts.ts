import type { PartKind } from './types';

export interface PartDef {
  kind: PartKind;
  label: string;
  /** Short line for the tray card tooltip and the new-part chip. */
  blurb: string;
  /** Blocks connect to each other; wheels connect only to blocks. */
  block: boolean;
  mass: number;
  wheelR?: number;
}

export const PARTS: Record<PartKind, PartDef> = {
  brick: { kind: 'brick', label: 'Brick', blurb: 'Holds the cart together. Bricks that scrape the ground slow it down.', block: true, mass: 1.0 },
  wheel: { kind: 'wheel', label: 'Wheels', blurb: 'A pair of wheels. Put them next to a brick.', block: false, mass: 0.35, wheelR: 0.5 },
  bigwheel: { kind: 'bigwheel', label: 'Big wheels', blurb: 'Big wheels roll over rocks. Keep them apart from other wheels.', block: false, mass: 0.6, wheelR: 0.75 },
  holder: { kind: 'holder', label: 'Bowl holder', blurb: 'The fishbowl sits on top. The higher it rides, the more it sloshes.', block: true, mass: 0.5 },
  spring: { kind: 'spring', label: 'Spring', blurb: 'Put it right under the bowl holder to soak up bumps and landings.', block: true, mass: 0.4 },
  balloon: { kind: 'balloon', label: 'Balloon', blurb: 'Lifts the cart: longer, softer jumps. Too many and it floats away!', block: true, mass: 0.2 },
  fan: { kind: 'fan', label: 'Fan', blurb: 'Pushes the cart forward, even uphill.', block: true, mass: 0.7 },
};

/** Physics constants for the simulation. */
export const PHYS = {
  gravity: 20,
  dt: 1 / 120,
  bowlMass: 1.2,
  /** Bowl centre above the holder's cell centre. */
  bowlRise: 0.95,
  bowlR: 0.55,
  /** Upward pull per balloon, in mass units (× gravity). */
  balloonLift: 1.6,
  /** Forward push per fan, in mass units (× gravity). */
  fanThrust: 0.9,
  brickFriction: 0.45,
  wheelFriction: 1.1,
  trackFriction: 0.9,
  maxSeconds: 40,
};
