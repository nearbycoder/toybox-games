// Geometry shared by the physics world, the renderer and the level checker.
// Everything in lattice units, y down. The board's pegs fill 0..w-1, 0..h-1;
// the garden bed hangs below the board panel and ends at the ground line.
import type { ConveyorDef, DeviceDef, LevelDef, PumpDef, SourceDef, Speed } from '../levels/types';

export const PANEL_PAD = 0.7;
/** Height of the garden bed, from the panel's bottom edge to the ground. */
export const BED = 3.5;
export const SOIL = 0.9;
export const GRAVITY = 18;

// Water jets: horizontal speed KJ*s, fixed upward kick, so flight time is
// constant and distance is linear in speed. JET_PER_SPEED units per ×1.
export const NOZZLE_UP = 1.5;
export const NOZZLE_OUT = 0.62;
export const JET_VUP = 3;
export const FLOWER_MID = 0.6; // height (above ground) where the flower catches
export const JET_T = (JET_VUP + Math.sqrt(JET_VUP * JET_VUP + 2 * GRAVITY * (NOZZLE_UP - FLOWER_MID))) / GRAVITY;
/** Jet reach in units at speed s: log-spaced so every gear ratio lands >= 0.75 apart. */
export const jetDist = (s: number) => Math.max(0.6, 3.6 + 1.8 * Math.log2(s));
export const jetVx = (s: number) => jetDist(s) / JET_T;

// Conveyors: the seed leaves the launch end with speed KC*s and no kick.
export const BELT_UP = 1.9; // belt top above ground
export const BELT_BACK = 1.0;
export const BELT_FRONT = 1.4;
export const SEED_R = 0.25;
export const POT_RIM = 0.85; // rim height above ground
export const POT_HALF = 0.5;
export const SEED_T = Math.sqrt((2 * (BELT_UP + SEED_R - POT_RIM)) / GRAVITY);
export const seedDist = (s: number) => Math.max(0.5, 3.0 + 1.5 * Math.log2(s));
export const beltV = (s: number) => seedDist(s) / SEED_T;

/** Gear outer edge may reach this far past the outer pegs (sides and top). */
export const GEAR_OVERHANG = 1.5;
/** ...and this far below the bottom row (into the top of the bed). */
export const GEAR_BOTTOM = 2.2;
export const TOOTH = 0.2; // addendum
export const ROCK_CLEAR = 0.6;
export const BELT_MAX = 9;

export const sv = (s: Speed) => s[0] / s[1];

export function boardTop(_lv: LevelDef) {
  return -PANEL_PAD;
}
export const panelBottom = (lv: LevelDef) => lv.h - 1 + PANEL_PAD;
export const ground = (lv: LevelDef) => panelBottom(lv) + BED;

export function nozzle(lv: LevelDef, p: PumpDef) {
  return { x: p.x + p.face * NOZZLE_OUT, y: ground(lv) - NOZZLE_UP };
}
export function flowerX(lv: LevelDef, p: PumpDef) {
  return nozzle(lv, p).x + p.face * jetDist(sv(p.speed));
}
export function beltEnds(c: ConveyorDef) {
  return { back: c.x - c.face * BELT_BACK, front: c.x + c.face * BELT_FRONT };
}
export function hopperX(c: ConveyorDef) {
  return c.x - c.face * (BELT_BACK - 0.35);
}
export function potXFor(c: ConveyorDef) {
  return beltEnds(c).front + c.face * seedDist(sv(c.speed));
}

export const isPump = (d: DeviceDef): d is PumpDef => d.kind === 'pump';
export const isConveyor = (d: DeviceDef): d is ConveyorDef => d.kind === 'conveyor';

export interface Goal {
  kind: 'flower' | 'pot';
  x: number;
  /** Device index that feeds it, or -1 for a lever-fed pot. */
  dev: number;
}

export function goalsOf(lv: LevelDef): Goal[] {
  const out: Goal[] = [];
  lv.devices.forEach((d, i) => {
    if (isPump(d)) out.push({ kind: 'flower', x: flowerX(lv, d), dev: i });
    else if (isConveyor(d)) out.push({ kind: 'pot', x: potXFor(d), dev: i });
  });
  for (const p of lv.pots ?? []) out.push({ kind: 'pot', x: p.x, dev: -1 });
  return out;
}

export const WHEEL_R = 1.3;

/** Horizontal extent of everything in the bed, for the camera and the overlap check. */
export function bedItems(lv: LevelDef): { what: string; x0: number; x1: number; solid: boolean }[] {
  const items: { what: string; x0: number; x1: number; solid: boolean }[] = [];
  for (const s of lv.sources) if (s.kind === 'wheel') items.push({ what: 'wheel', x0: s.x - WHEEL_R - 0.1, x1: s.x + WHEEL_R + 0.1, solid: true });
  lv.devices.forEach((d, i) => {
    if (d.kind === 'pump') items.push({ what: `pump${i}`, x0: d.x - 0.45, x1: d.x + 0.45, solid: true });
    if (d.kind === 'conveyor') {
      const e = beltEnds(d);
      items.push({ what: `conveyor${i}`, x0: Math.min(e.back, e.front) - 0.1, x1: Math.max(e.back, e.front) + 0.1, solid: true });
    }
    if (d.kind === 'gate') items.push({ what: `gate${i}`, x0: d.gx - 0.2, x1: d.gx + 0.2, solid: true });
  });
  for (const g of goalsOf(lv)) items.push({ what: g.kind, x0: g.x - (g.kind === 'pot' ? POT_HALF + 0.05 : 0.5), x1: g.x + (g.kind === 'pot' ? POT_HALF + 0.05 : 0.5), solid: true });
  for (const sl of lv.slots ?? []) items.push({ what: 'slot', x0: sl.x - 0.8, x1: sl.x + 0.8, solid: false });
  return items;
}

/** World rectangle the camera must show. */
export function worldBounds(lv: LevelDef) {
  let x0 = -PANEL_PAD - 0.6;
  let x1 = lv.w - 1 + PANEL_PAD + 0.6;
  for (const it of bedItems(lv)) {
    x0 = Math.min(x0, it.x0 - 0.4);
    x1 = Math.max(x1, it.x1 + 0.4);
  }
  for (const [a, b] of lv.ponds ?? []) {
    x0 = Math.min(x0, a);
    x1 = Math.max(x1, b);
  }
  const windmill = lv.sources.some((s: SourceDef) => s.kind === 'windmill');
  const y0 = windmill ? -PANEL_PAD - 2.6 : -PANEL_PAD - 0.5;
  const y1 = ground(lv) + SOIL;
  return { x0, x1, y0, y1 };
}
