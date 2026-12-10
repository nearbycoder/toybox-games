// Level data. Coordinates are lattice units: pegs sit at integer (x, y),
// 0 <= x < w, 0 <= y < h, y pointing down. Devices and sources hang off pegs;
// the garden bed (water, seeds, flowers, pots) lies below the board.

export type GardenId = 'meadow' | 'pond' | 'orchard' | 'daily';
export type GearSize = 1 | 2 | 3;
/** +1 = clockwise on screen, -1 = counter-clockwise. */
export type Dir = 1 | -1;
/** Exact required speed, as [numerator, denominator]. */
export type Speed = [number, number];

export interface SourceDef {
  kind: 'wheel' | 'windmill';
  x: number;
  y: number;
  /** A gear already mounted (locked, not counted). null = bare axle. */
  gear: GearSize | null;
  dir: Dir;
}

export interface PumpDef {
  kind: 'pump';
  x: number;
  y: number;
  /** Nozzle side: +1 sprays right, -1 left. */
  face: 1 | -1;
  /** The pump only pumps while turning this way. */
  dir: Dir;
  speed: Speed;
  gear?: GearSize | null;
}

export interface ConveyorDef {
  kind: 'conveyor';
  x: number;
  y: number;
  /** Launch end: +1 right, -1 left. Turning `dir` moves the belt toward `face`. */
  face: 1 | -1;
  dir: Dir;
  speed: Speed;
  gear?: GearSize | null;
  /** A seed bag above the back end (default true). */
  hopper?: boolean;
}

export interface GateDef {
  kind: 'gate';
  /** Winch axle peg. */
  x: number;
  y: number;
  /** Turning this way lifts the gate. Any speed. */
  dir: Dir;
  /** Where the gate stands in the bed (x). */
  gx: number;
  gear?: GearSize | null;
}

export type DeviceDef = PumpDef | ConveyorDef | GateDef;

export interface HopperDef {
  x: number;
  /** Drop delay in seconds (default 0.25). */
  delay?: number;
}

export interface PotDef {
  x: number;
}

export interface SlotDef {
  x: number;
  /** Height of the pivot above the ground. */
  up: number;
}

export interface Kit {
  s: number;
  m: number;
  l: number;
  belt: number;
  lever: number;
}

export type Placement =
  | { t: 'gear'; x: number; y: number; r: GearSize }
  | { t: 'belt'; a: [number, number]; b: [number, number]; crossed: boolean }
  | { t: 'lever'; slot: number; tilt: 1 | -1 };

export interface LevelDef {
  id: string;
  garden: GardenId;
  index: number;
  name: string;
  w: number;
  h: number;
  /** Optional peg map, h rows of w chars: '.' peg, ' ' no peg, 'o' rock. */
  rows?: string[];
  sources: SourceDef[];
  devices: DeviceDef[];
  hoppers?: HopperDef[];
  pots?: PotDef[];
  slots?: SlotDef[];
  /** Pond stretches in the bed, [x0, x1]: lost seeds and drops splash here. */
  ponds?: [number, number][];
  kit: Kit;
  solution: Placement[];
  /** One-line teaching caption shown in the caption strip. */
  caption?: string;
  /** Parts for 3 stars (default: solution length). */
  par?: number;
}
