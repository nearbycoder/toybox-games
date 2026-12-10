// Proves every puzzle in src/puzzles/sets.ts can be finished, and prints how
// hard each one is. Run from the repo root:  node games/slot-and-slide/tools/check.ts
import { SET_DEFS } from '../src/puzzles/sets.ts';
import { parseDef, coords, DIRS, pathDirs } from '../src/logic/puzzle.ts';
import { Solver } from '../src/logic/solver.ts';

let bad = 0;
const ids = new Set<string>();
let n = 0;
for (const set of SET_DEFS) {
  console.log(`\n== ${set.name}`);
  for (const def of set.puzzles) {
    n++;
    const errs: string[] = [];
    if (ids.has(def.id)) errs.push('duplicate id');
    ids.add(def.id);
    let p;
    try {
      p = parseDef(def);
    } catch (e) {
      console.log(`  ${def.id} PARSE ERROR ${(e as Error).message}`);
      bad++;
      continue;
    }
    if (p.keyIndex < 0) errs.push('no key piece');
    // Every piece must be one connected lump.
    for (const pc of p.pieces) {
      const cells = new Set(pc.cells);
      const seen = new Set([pc.cells[0]]);
      const st = [pc.cells[0]];
      while (st.length) {
        const c = st.pop()!;
        const [x, y, z] = coords(p, c);
        for (const [dx, dy, dz] of [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]) {
          const nx = x + dx, ny = y + dy, nz = z + dz;
          if (nx < 0 || ny < 0 || nz < 0 || nx >= p.sx || ny >= p.sy || nz >= p.sz) continue;
          const ni = (ny * p.sz + nz) * p.sx + nx;
          if (cells.has(ni) && !seen.has(ni)) { seen.add(ni); st.push(ni); }
        }
      }
      if (seen.size !== cells.size) errs.push(`piece ${pc.ch} is not connected`);
      if (pathDirs(p, p.pieces.indexOf(pc)).length === 0) errs.push(`piece ${pc.ch} has no path at all`);
    }
    const a = new Solver(p).analyze();
    if (!a.solvable) errs.push('NOT SOLVABLE');
    if (errs.length) bad++;
    const sol = a.solution.map((m) => p.pieces[m.piece].ch + DIRS[m.dir].id).join(' ');
    console.log(
      `  ${def.id.padEnd(4)} ${def.name.padEnd(18)} ${p.sx}x${p.sy}x${p.sz} pieces ${String(p.pieces.length).padStart(2)}  orders ${String(a.orders).padStart(6)}  dead ${String(a.deadEnds).padStart(4)}/${String(a.reachable).padEnd(5)} pRand ${a.pRandom.toFixed(3)} pSmart ${a.pSmart.toFixed(3)}  ${sol}${errs.length ? '  !! ' + errs.join(', ') : ''}`,
    );
  }
}
console.log(`\n${n} puzzles, ${bad} with problems`);
process.exit(bad ? 1 : 0);
