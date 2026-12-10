// Brick Box data model. A box is a 10×10×10 cube (1 unit = 1 stud) centred
// on the origin. Every part sits on one face, in that face's own (u, v)
// coordinates: u runs to the right and v runs up when you look straight at
// the face (the top face is seen from the front, so its v runs away from you).

export type FaceId = 'F' | 'R' | 'B' | 'L' | 'T';
export type BrickKind = 'b1x1' | 'b1x2' | 'b1x3' | 'b1x4' | 'b2x2';
export type GearKind = 'gS' | 'gM' | 'gL';
export type ItemKind = BrickKind | GearKind | 'ramp' | 'marble' | 'rod' | 'trophy';
/** What a socket takes: one exact kind, or any brick / any gear. */
export type Accepts = ItemKind | 'brick' | 'gear';

export const HALF = 5;

/** A thing you can pick up: loose on a face, or inside a compartment. */
export interface PickupDef {
  id: string;
  kind: ItemKind;
  /** Colour name from the palette. */
  color: string;
  face: FaceId;
  u: number;
  v: number;
  /** Door whose compartment holds it. Absent: loose on the face. */
  in?: string;
  /** In a side compartment: how far in from the opening its centre sits (default: halfway). */
  z?: number;
  /** Turn about the face normal, degrees. */
  rot?: number;
  /** In a compartment: lie flat on the floor, or stand facing out (gears default to standing). */
  pose?: 'flat' | 'stand';
}

export type DoorKind = 'hinge' | 'drawer' | 'flap' | 'slide' | 'lid' | 'gate';

export interface DoorDef {
  id: string;
  face: FaceId;
  kind: DoorKind;
  /** Centre and size of the opening on the face; depth of the compartment. */
  u: number;
  v: number;
  w: number;
  h: number;
  depth: number;
  /** Side the hinge is on (hinge, lid); `flap` always hinges at the bottom. */
  hinge?: 'left' | 'right' | 'top' | 'bottom';
  /** Direction a slide panel moves. */
  slide?: 'left' | 'right';
  /** Opens with a tap: no latch. */
  free?: boolean;
  color: string;
}

interface MechBase {
  id: string;
  face: FaceId;
  /** Door that must be open before you can reach this mechanism. */
  within?: string;
}

/** A lever whose long arm is missing its handle brick. */
export interface LeverDef extends MechBase {
  type: 'lever';
  u: number;
  v: number;
  len: number;
  /** Swing when pulled, degrees (+ = anticlockwise as you face it). */
  swing: number;
  handle: Accepts;
  opens: string[];
  color: string;
}

/** A winch whose crank is missing its knob; winding it lifts a gate. */
export interface WinchDef extends MechBase {
  type: 'winch';
  u: number;
  v: number;
  /** Pulley the string runs over. */
  pu: number;
  pv: number;
  handle: Accepts;
  opens: string[];
  color: string;
}

export interface GearSpot {
  u: number;
  v: number;
}
export interface GearOut extends GearSpot {
  id: string;
  gear: GearKind;
  /** The ratchet lets this gear turn one way only. */
  need: 'cw' | 'ccw';
  opens: string[];
}

/** A crank, a row of empty pegs and one or more ratchet gears that lift latches. */
export interface GearsDef extends MechBase {
  type: 'gears';
  crank: GearSpot & { gear: GearKind; handle?: Accepts };
  pegs: (GearSpot & { id: string })[];
  outs: GearOut[];
  color: string;
}

/** A block on a rail with gaps that need bricks before it can slide through. */
export interface SliderDef extends MechBase {
  type: 'slider';
  v: number;
  u0: number;
  u1: number;
  /** Gap start (left edge) and length in studs. */
  gaps: { id: string; u: number; len: 1 | 2 | 3 | 4 }[];
  opens: string[];
  color: string;
}

/** A balance: a fixed counterweight against a pan you load with bricks. */
export interface BalanceDef extends MechBase {
  type: 'balance';
  u: number;
  v: number;
  arm: number;
  counter: BrickKind[];
  slots: number;
  opens: string[];
  color: string;
}

export interface MarbleCell {
  /** Row (0 = top) and lane. Cells sit on lanes of the same parity as their row. */
  r: number;
  k: number;
  /** Fixed ramp direction. */
  fixed?: 'L' | 'R';
  /** Socket for a ramp brick the player adds; `dir` is how it sits when placed. */
  socket?: string;
  dir?: 'L' | 'R';
}

/**
 * A marble run on a staggered pegboard. The marble drops down a lane; a ramp
 * in its row knocks it one lane left or right, an empty spot lets it fall
 * straight on. It must land in the cup under the goal lane.
 */
export interface MarbleDef extends MechBase {
  type: 'marble';
  /** Lane 0 / row 0 position, lane spacing and row spacing. */
  u0: number;
  v0: number;
  dx: number;
  dy: number;
  lanes: number;
  rows: number;
  start: number;
  goal: number;
  cells: MarbleCell[];
  opens: string[];
  color: string;
}

/** A push rod in a groove across the top; a plunger at one end, a latch at the other. */
export interface RodDef extends MechBase {
  type: 'rod';
  face: 'T';
  u: number;
  v0: number;
  v1: number;
  gaps: { id: string; v: number; len: number }[];
  opens: string[];
  color: string;
}

export type MechDef = LeverDef | WinchDef | GearsDef | SliderDef | BalanceDef | MarbleDef | RodDef;

export type Action =
  | { t: 'take'; id: string }
  | { t: 'place'; item: string; socket: string }
  | { t: 'remove'; socket: string }
  | { t: 'flip'; socket: string }
  | { t: 'use'; id: string }
  | { t: 'open'; door: string };

export interface BoxDef {
  id: string;
  name: string;
  /** Short line under the name. */
  blurb: string;
  /** Shell colour scheme. */
  shell: { main: string; accents: string[]; trim: string };
  background: string;
  trophy: 'cup' | 'star' | 'crown';
  /** View yaw (degrees) the box starts at. */
  startYaw: number;
  doors: DoorDef[];
  mechs: MechDef[];
  pickups: PickupDef[];
  /** A full playthrough, replayed by the checker and used by hints. */
  solution: Action[];
}

export interface BoxState {
  /** Pickups taken from the box. */
  taken: string[];
  /** Items in the tray, in order. */
  tray: string[];
  /** Socket id → item id. */
  sockets: Record<string, string>;
  /** Ramp sockets: which way the ramp points. */
  flip: Record<string, 'L' | 'R'>;
  /** Latches released (lever, slider... ids, or gear output ids). */
  fired: string[];
  /** Doors open. */
  open: string[];
  /** Marbles that reached their cup (mech id → item id). */
  cups: Record<string, string>;
  done: boolean;
}

export type GearMode = 'turn' | 'jam' | 'nohandle';

export type Ev =
  | { e: 'take'; id: string }
  | { e: 'place'; item: string; socket: string }
  | { e: 'remove'; item: string; socket: string }
  | { e: 'flip'; socket: string; dir: 'L' | 'R' }
  | { e: 'lever'; id: string; ok: boolean }
  | { e: 'winch'; id: string; ok: boolean }
  | { e: 'gears'; id: string; mode: GearMode; omega: Record<string, number>; jamAt?: string }
  | { e: 'slider'; id: string; ok: boolean; stopAt: number }
  | { e: 'balance'; id: string; tilt: number; ok: boolean }
  | { e: 'marble'; id: string; result: 'goal' | 'lost' | 'empty'; path: { r: number; from: number; to: number }[]; end: number }
  | { e: 'rod'; id: string; ok: boolean; stopAt: number }
  | { e: 'latch'; id: string; mech: string }
  | { e: 'door'; id: string }
  | { e: 'denied'; why: 'locked' | 'nofit' | 'clash' | 'reach' | 'full' | 'fixed'; target: string }
  | { e: 'complete' };
