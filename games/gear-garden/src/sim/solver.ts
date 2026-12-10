// Bounded search for solutions with the exact gear math (no physics), used by
// the level checker to prove par and by the daily generator. Moves grow the
// powered train: a gear meshing a powered gear, a gear anywhere plus a belt
// from a powered gear, a belt to a pre-mounted gear, or a lever on a slot.
import type { GearSize, LevelDef, Placement } from '../levels/types';
import { Board, boardFrom, key } from './board';

const OFFSETS: Record<number, [number, number][]> = {};
for (const s of [2, 3, 4, 5, 6]) {
  const list: [number, number][] = [];
  for (let dx = -s; dx <= s; dx++)
    for (let dy = -s; dy <= s; dy++) if (dx * dx + dy * dy === s * s) list.push([dx, dy]);
  OFFSETS[s] = list;
}

export interface SolveOpts {
  maxParts: number;
  /** Stop after this many solutions (default 50). */
  limit?: number;
  /** Visit cap (default 200k states). */
  budget?: number;
  /** Extra test on a logic-valid board (e.g. physics); default accepts. */
  accept?: (b: Board) => boolean;
  /** Levers count as solved only through `accept`. */
}

export interface SolveResult {
  solutions: Placement[][];
  minParts: number | null;
  visited: number;
  exhausted: boolean;
}

function canon(ps: Placement[]): string {
  return ps
    .map((p) => (p.t === 'gear' ? `g${p.x},${p.y},${p.r}` : p.t === 'belt' ? `b${[p.a.join(','), p.b.join(',')].sort().join('|')}${p.crossed ? 'x' : ''}` : `l${p.slot}${p.tilt}`))
    .sort()
    .join(';');
}

export function solve(lv: LevelDef, o: SolveOpts): SolveResult {
  const limit = o.limit ?? 50;
  const budget = o.budget ?? 200000;
  const seen = new Set<string>();
  const solutions: Placement[][] = [];
  let visited = 0;
  let exhausted = true;
  const sizes: GearSize[] = [1, 2, 3];
  const hasLevers = (lv.slots?.length ?? 0) > 0 && lv.kit.lever > 0;

  const isSolved = (b: Board) => {
    const m = b.evaluate();
    if (!m.devices.every((d) => d.ok)) return false;
    return o.accept ? o.accept(b) : !hasLevers;
  };

  // Iterative deepening so the first solutions found are the smallest.
  for (let depth = 0; depth <= o.maxParts; depth++) {
    const rec = (ps: Placement[]) => {
      if (solutions.length >= limit) return;
      if (visited >= budget) {
        exhausted = false;
        return;
      }
      const c = canon(ps);
      if (seen.has(`${depth}:${c}`)) return;
      seen.add(`${depth}:${c}`);
      visited++;
      const b = boardFrom(lv, ps);
      if (ps.length === depth) {
        if (isSolved(b) && !solutions.some((s) => canon(s) === c)) solutions.push(ps.slice());
        return;
      }
      const left = b.left();
      const m = b.evaluate();
      const powered = [...b.gears.entries()].filter(([k]) => m.omega.get(k));
      const tryGear = (x: number, y: number, r: GearSize) => {
        if ((r === 1 && left.s <= 0) || (r === 2 && left.m <= 0) || (r === 3 && left.l <= 0)) return false;
        if (!b.canPlaceGear(x, y, r).ok) return false;
        rec([...ps, { t: 'gear', x, y, r }]);
        return true;
      };
      // (a) gears meshing a powered gear
      for (const [, g] of powered)
        for (const r of sizes) for (const [dx, dy] of OFFSETS[g.r + r]) tryGear(g.x + dx, g.y + dy, r);
      // (b) a belt from a powered gear to an existing unpowered gear, or to a new gear
      if (left.belt > 0) {
        for (const [ka] of powered) {
          for (const [kb, gb] of b.gears) {
            if (m.omega.get(kb)) continue;
            for (const crossed of [false, true]) {
              if (!b.canBelt(ka, kb).ok) continue;
              const [ax, ay] = ka.split(',').map(Number);
              rec([...ps, { t: 'belt', a: [ax, ay], b: [gb.x, gb.y], crossed }]);
            }
          }
        }
        if (ps.length + 2 <= depth) {
          for (const [ka, ga] of powered)
            for (let x = 0; x < lv.w; x++)
              for (let y = 0; y < lv.h; y++)
                for (const r of sizes) {
                  if ((r === 1 && left.s <= 0) || (r === 2 && left.m <= 0) || (r === 3 && left.l <= 0)) continue;
                  if (!b.canPlaceGear(x, y, r).ok) continue;
                  const d = Math.hypot(ga.x - x, ga.y - y);
                  if (d < ga.r + r + 0.5 || d > 9) continue;
                  for (const crossed of [false, true]) rec([...ps, { t: 'gear', x, y, r }, { t: 'belt', a: ka.split(',').map(Number) as [number, number], b: [x, y], crossed }]);
                }
        }
      }
      // (c) gears on bare device axles that mesh nothing yet are only useful via belts; covered by (b).
      // (d) levers
      if (hasLevers && left.lever > 0)
        lv.slots!.forEach((_, i) => {
          if (b.levers.has(i)) return;
          for (const tilt of [1, -1] as const) rec([...ps, { t: 'lever', slot: i, tilt }]);
        });
    };
    rec([]);
    if (solutions.length) break;
  }
  return { solutions, minParts: solutions.length ? solutions[0].length : null, visited, exhausted };
}

export { key };
