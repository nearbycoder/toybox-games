// Checks every lock in the catalog: each stage is solvable, the solver's
// solution replays through the game's own rules to an open lock, and the par
// is sane. Pin locks are also played by a probing player who doesn't know the
// binding order, to check the par leaves room for honest probing.
//   node games/tumbler-and-pin/tools/verify.ts
import { days } from '../src/locks/catalog.ts';
import { applyMech, initMech, mechOpen, parMech, solveMech, type MechDef, type MechState } from '../src/locks/mech.ts';
import { applyPins, initPins, type PinsDef, type PinsState } from '../src/locks/pins.ts';
import type { LeverDef } from '../src/locks/lever.ts';
import type { DialDef } from '../src/locks/dial.ts';

let failures = 0;
const fail = (msg: string) => {
  failures++;
  console.log('  ✗ ' + msg);
};

/** Probes pins left to right, remembering which ones sprang back since the last set. */
function probingPlayer(def: PinsDef): number {
  let s: PinsState = initPins(def);
  let lifts = 0;
  let loose = new Set<number>();
  while (!s.set.every(Boolean) && lifts < 500) {
    const i = s.fs >= 0 ? s.fs : s.h.findIndex((_, k) => !s.set[k] && !loose.has(k) && s.h[k] > 0);
    const pick = i >= 0 ? i : s.h.findIndex((_, k) => !s.set[k] && !loose.has(k));
    const r = applyPins(def, s, { t: 'lift', i: pick });
    lifts++;
    if (r.ev.some((e) => e.type === 'spring')) loose.add(pick);
    if (r.ev.some((e) => e.type === 'set')) loose = new Set();
    s = r.s;
  }
  return lifts;
}

function checkShape(def: MechDef) {
  if (def.family === 'lever') {
    const d = def as LeverDef;
    const W = d.windows[0][0].length;
    const H = d.windows[0].length;
    d.windows.forEach((w, k) => {
      if (w.length !== H || w.some((r) => r.length !== W)) fail(`lever ${k} window is not ${W}x${H}`);
      if (w[0][0] !== '.') fail(`lever ${k} has no room for the stump at rest`);
    });
  }
  if (def.family === 'dial') {
    const d = def as DialDef;
    let prev = 0;
    d.start.forEach((a, j) => {
      if (Math.abs(prev - a) > d.slack[j]) fail(`dial wheel ${j} starts outside its slack`);
      prev = a;
    });
  }
  if (def.family === 'pins') {
    const d = def as PinsDef;
    if ([...d.order].sort().join() !== d.cuts.map((_, i) => i).join()) fail('binding order is not a permutation');
    if (d.cuts.some((c) => c < 1 || c > 4)) fail('cut out of range 1..4');
  }
}

let n = 0;
for (const day of days) {
  console.log(`\n${day.title}`);
  for (const lock of day.locks) {
    n++;
    const parts: string[] = [];
    lock.stages.forEach((def, si) => {
      checkShape(def);
      let s: MechState = initMech(def);
      if (mechOpen(def, s)) fail(`${lock.id} stage ${si + 1} starts open`);
      const sol = solveMech(def, s);
      if (!sol) {
        fail(`${lock.id} stage ${si + 1} (${def.family}) has no solution`);
        return;
      }
      for (const a of sol) s = applyMech(def, s, a).s;
      if (!mechOpen(def, s)) fail(`${lock.id} stage ${si + 1}: the replayed solution does not open it`);
      const par = parMech(def);
      let extra = '';
      if (def.family === 'pins') {
        const probe = probingPlayer(def as PinsDef);
        extra = ` (probing player ${probe})`;
        if (probe > par) fail(`${lock.id}: probing player needs ${probe} > par ${par}`);
      }
      parts.push(`${def.family} par ${par}${extra}`);
    });
    console.log(`  ✓ ${String(n).padStart(2)} ${lock.id.padEnd(11)} ${parts.join(' + ')}`);
  }
}
console.log(failures ? `\n${failures} problem(s)` : `\nAll ${n} locks open with a replayed solution.`);
process.exit(failures ? 1 : 0);
