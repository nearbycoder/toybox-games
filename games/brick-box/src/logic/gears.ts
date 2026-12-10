import type { GearKind, GearsDef, BoxState } from './types.ts';

/** Tooth size shared by every gear, so any two gears can mesh. */
export const MODULE = 0.125;
export const TEETH: Record<GearKind, number> = { gS: 12, gM: 20, gL: 28 };
export const radius = (g: GearKind) => (MODULE * TEETH[g]) / 2;
/** Centre distances within this of r1 + r2 mesh; closer than that, the gears would overlap. */
export const MESH_TOL = 0.06;

export interface GearNode {
  key: string;
  u: number;
  v: number;
  kind: GearKind;
}

/** Every gear on the mechanism right now: crank, outputs and filled pegs. */
export function gearNodes(def: GearsDef, state: BoxState, kindOf: (item: string) => GearKind | null): GearNode[] {
  const out: GearNode[] = [{ key: 'crank', u: def.crank.u, v: def.crank.v, kind: def.crank.gear }];
  for (const o of def.outs) out.push({ key: o.id, u: o.u, v: o.v, kind: o.gear });
  for (const p of def.pegs) {
    const item = state.sockets[p.id];
    const k = item ? kindOf(item) : null;
    if (k) out.push({ key: p.id, u: p.u, v: p.v, kind: k });
  }
  return out;
}

export function contact(a: GearNode, b: GearNode): 'mesh' | 'clash' | 'none' {
  const d = Math.hypot(a.u - b.u, a.v - b.v);
  const s = radius(a.kind) + radius(b.kind);
  if (Math.abs(d - s) <= MESH_TOL) return 'mesh';
  if (d < s - MESH_TOL) return 'clash';
  return 'none';
}

export interface TrainResult {
  /** Angular speed per gear key (+ = anticlockwise as you face it); crank is -1 (clockwise). */
  omega: Record<string, number>;
  mode: 'turn' | 'jam';
  /** Where it jams: an output whose ratchet blocks it, or a gear locked in a loop. */
  jamAt?: string;
  /** Outputs the crank drives the right way. */
  driven: string[];
}

/** Turn the crank clockwise and see what happens. */
export function runTrain(def: GearsDef, nodes: GearNode[]): TrainResult {
  const omega: Record<string, number> = { crank: -1 };
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const queue = ['crank'];
  let jamAt: string | undefined;
  while (queue.length) {
    const k = queue.shift()!;
    const a = byKey.get(k)!;
    for (const b of nodes) {
      if (b.key === k || contact(a, b) !== 'mesh') continue;
      const w = (-omega[k] * radius(a.kind)) / radius(b.kind);
      if (omega[b.key] == null) {
        omega[b.key] = w;
        queue.push(b.key);
      } else if (Math.abs(omega[b.key] - w) > 1e-6) {
        // A loop that tries to turn a gear two ways at once locks solid.
        jamAt ??= b.key;
      }
    }
  }
  const driven: string[] = [];
  for (const o of def.outs) {
    const w = omega[o.id];
    if (w == null) continue;
    const ok = o.need === 'ccw' ? w > 0 : w < 0;
    if (ok) driven.push(o.id);
    else jamAt ??= o.id;
  }
  return { omega, mode: jamAt ? 'jam' : 'turn', jamAt, driven };
}

/** Would a gear of this kind on this peg overlap a gear already there? */
export function clashes(def: GearsDef, nodes: GearNode[], peg: string, kind: GearKind): string | null {
  const p = def.pegs.find((x) => x.id === peg);
  if (!p) return null;
  const me: GearNode = { key: peg, u: p.u, v: p.v, kind };
  for (const n of nodes) if (n.key !== peg && contact(me, n) === 'clash') return n.key;
  return null;
}
