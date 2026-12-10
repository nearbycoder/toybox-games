// Level design aid. Each spec is a jig drawn by hand ('+' solid to cut into
// pieces, '#' frame, '.' air) plus how many pieces and how hard. The tool cuts
// the solid many ways, solves every cut, and prints the best fits. With
// --emit it freezes the best cut of every jig into src/puzzles/cut.ts.
//   node games/slot-and-slide/tools/design.ts [specId ...] [--emit]
import { shapeFromLayers, generate, mulberry32, isBar, type Candidate, type Shape } from '../src/logic/generate.ts';
import { toDef, coords } from '../src/logic/puzzle.ts';
import { SPECS } from './specs.ts';

function shapeKey(cells: number[], s: Shape): string {
  // Translation-invariant shape signature (no rotations: orientation matters here).
  const cs = cells.map((c) => coords(s, c));
  const m = [0, 1, 2].map((a) => Math.min(...cs.map((c) => c[a])));
  return cs
    .map((c) => c.map((v, a) => v - m[a]).join(','))
    .sort()
    .join(';');
}

function score(c: Candidate, s: Shape, spec: (typeof SPECS)[number]): number {
  const { a, puzzle } = c;
  const bars = puzzle.pieces.filter((p) => isBar(p.cells, s)).length;
  const key = puzzle.pieces[puzzle.keyIndex];
  const shapes = new Set(puzzle.pieces.map((p) => shapeKey(p.cells, s))).size;
  const [lo, hi] = spec.pSmart;
  const mid = (lo + hi) / 2;
  let sc = -Math.abs(a.pSmart - mid) * 8;
  if (a.pSmart < lo || a.pSmart > hi) sc -= 5;
  if (spec.pRandom) {
    const [rl, rh] = spec.pRandom;
    if (a.pRandom < rl) sc -= (rl - a.pRandom) * 10;
    if (a.pRandom > rh) sc -= (a.pRandom - rh) * 10;
  }
  sc -= Math.max(0, bars - (spec.maxBars ?? 1)) * 1.5;
  sc += (shapes / puzzle.pieces.length) * 1.5;
  if (key.cells.length < 2 || key.cells.length > 4) sc -= 1;
  // A key that drops in from the top or the front reads best.
  const dirs = [0, 1, 2, 3, 4].filter((d) => !puzzle.staticBlocked[puzzle.keyIndex][d]);
  if (dirs.length === 1) sc += 0.6;
  // Dead ends are where the puzzle lives.
  sc += Math.min(1, a.deadEnds / Math.max(1, a.reachable)) * (spec.dead ?? 1.5);
  return sc;
}

import { writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const emit = args.includes('--emit');
const only = args.filter((a) => !a.startsWith('--'));
const picked: Record<string, ReturnType<typeof toDef>> = {};
for (const spec of SPECS) {
  if (only.length && !only.includes(spec.id)) continue;
  const s = shapeFromLayers(spec.jig);
  const rnd = mulberry32(spec.seed ?? 1);
  const t0 = Date.now();
  const cands = generate(s, rnd, { minS: spec.size[0], maxS: spec.size[1], pieces: spec.pieces, tries: spec.tries ?? 3000 });
  const scored = cands.map((c) => ({ c, sc: score(c, s, spec) })).sort((x, y) => y.sc - x.sc);
  console.log(`\n### ${spec.id} ${spec.name}: ${cands.length} solvable cuts in ${Date.now() - t0} ms`);
  const seen = new Set<string>();
  let shown = 0;
  for (const { c, sc } of scored) {
    const def = toDef(c.puzzle);
    const k = def.layers.join('|');
    if (seen.has(k)) continue;
    seen.add(k);
    const a = c.a;
    console.log(
      `  score ${sc.toFixed(2)} pieces ${c.puzzle.pieces.length} orders ${a.orders} dead ${a.deadEnds}/${a.reachable} pRand ${a.pRandom.toFixed(3)} pSmart ${a.pSmart.toFixed(3)} bars ${c.puzzle.pieces.filter((p) => isBar(p.cells, s)).length}`,
    );
    console.log(`    { id: '${spec.id}', name: '${spec.name}', key: 'k', layers: ${JSON.stringify(def.layers).replace(/"/g, "'").replace(/,/g, ', ')} },`);
    if (shown === 0) picked[spec.id] = { ...def, id: spec.id, name: spec.name };
    if (++shown >= (spec.show ?? 2)) break;
  }
}
if (emit) {
  const body = Object.entries(picked)
    .map(([id, d]) => `  ${id}: { id: '${id}', name: '${d.name}', key: 'k', layers: ${JSON.stringify(d.layers).replace(/"/g, "'").replace(/,/g, ', ')} },`)
    .join('\n');
  const file = new URL('../src/puzzles/cut.ts', import.meta.url);
  writeFileSync(
    file,
    `// Written by tools/design.ts --emit from the jigs in tools/specs.ts: the\n// best-scoring cut of each jig, frozen here. tools/check.ts re-proves them.\nimport type { PuzzleDef } from '../logic/puzzle.ts';\n\nexport const CUT: Record<string, PuzzleDef> = {\n${body}\n};\n`,
  );
  console.log('wrote', file.pathname);
}
