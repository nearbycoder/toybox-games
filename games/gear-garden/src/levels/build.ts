// Small helpers so level files read like a parts list.
import type { ConveyorDef, Dir, GateDef, GearSize, Kit, Placement, PumpDef, SourceDef, Speed } from './types';

export const CW: Dir = 1;
export const CCW: Dir = -1;
export const S: GearSize = 1;
export const M: GearSize = 2;
export const L: GearSize = 3;

export const wheel = (x: number, y: number, gear: GearSize | null, dir: Dir = CW): SourceDef => ({ kind: 'wheel', x, y, gear, dir });
export const windmill = (x: number, y: number, gear: GearSize | null, dir: Dir = CCW): SourceDef => ({ kind: 'windmill', x, y, gear, dir });
export const pump = (x: number, y: number, face: 1 | -1, dir: Dir, speed: Speed, gear: GearSize | null = null): PumpDef => ({ kind: 'pump', x, y, face, dir, speed, gear });
export const conveyor = (x: number, y: number, face: 1 | -1, dir: Dir, speed: Speed, gear: GearSize | null = null, hopper = true): ConveyorDef => ({ kind: 'conveyor', x, y, face, dir, speed, gear, hopper });
export const gate = (x: number, y: number, dir: Dir, gx: number, gear: GearSize | null = null): GateDef => ({ kind: 'gate', x, y, dir, gx, gear });
export const kit = (s: number, m = 0, l = 0, belt = 0, lever = 0): Kit => ({ s, m, l, belt, lever });
export const G = (x: number, y: number, r: GearSize): Placement => ({ t: 'gear', x, y, r });
export const B = (a: [number, number], b: [number, number], crossed = false): Placement => ({ t: 'belt', a, b, crossed });
export const LV = (slot: number, tilt: 1 | -1): Placement => ({ t: 'lever', slot, tilt });
export const X1: Speed = [1, 1];
export const X2: Speed = [2, 1];
export const X3: Speed = [3, 1];
export const HALF: Speed = [1, 2];
export const THIRD: Speed = [1, 3];
export const X3_2: Speed = [3, 2];
export const X2_3: Speed = [2, 3];
