// Proves every level can be built, and prints how tight each one is.
//   node games/overhang/src/check.ts
// For each level: the tray covers the outline exactly, the solver finds a
// build where every brick grips a stud, and it reports the number of builds
// with and without the grip rule (the gap is how much the rule bites).
// It also generates endless levels and proves those the same way.
import { ALL, getLevel } from './logic/levels.ts';
import { trayArea } from './logic/model.ts';
import { Solver } from './logic/solver.ts';
import { endlessLevel } from './logic/gen.ts';

let bad = 0;
for (const ref of ALL) {
  const L = getLevel(ref.id)!;
  const area = trayArea(L);
  const sol = new Solver(L).solve();
  const n = new Solver(L).count({ cap: 1e6 });
  const free = new Solver(L).count({ cap: 1e9, ignoreGrip: true });
  const pieces = L.tray.reduce((s, t) => s + t.count, 0);
  const ok = area === L.area && sol !== null && n > 0;
  if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${ref.id.padEnd(5)} ${ref.def.name.padEnd(16)} ${L.W}x${L.H}  ${String(pieces).padStart(2)} pieces  ${String(n).padStart(6)} builds  ${String(free).padStart(9)} ignoring grip${area !== L.area ? `  AREA ${area} != ${L.area}` : ''}`);
}

const N = 200;
let maxMs = 0;
for (let k = 1; k <= N; k++) {
  const t = performance.now();
  const L = endlessLevel(k);
  maxMs = Math.max(maxMs, performance.now() - t);
  const ok = trayArea(L) === L.area && new Solver(L).solve() !== null;
  if (!ok) {
    bad++;
    console.log(`BAD endless ${k}`);
  }
}
console.log(`endless: ${N} levels checked, slowest generation ${maxMs.toFixed(0)} ms`);

if (bad) throw new Error(`${bad} level(s) failed`);
console.log(`all ${ALL.length} levels solvable`);
