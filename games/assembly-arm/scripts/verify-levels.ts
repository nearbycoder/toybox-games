// Checks every level: its stored solution must build the blueprint, stay
// within the brick limit, and use only the level's own command bricks.
// Also searches the bench for the fewest possible steps, as a design aid.
//   node games/assembly-arm/scripts/verify-levels.ts [--bfs]
import { ALL, buildLevel, parOf, type LevelDef } from '../src/levels/levels.ts';
import {
  parseProgram,
  countBricks,
  depthOf,
  run,
  initialState,
  step,
  cloneState,
  benchKey,
  solved,
  MAX_BRICKS,
  MAX_DEPTH,
  type Program,
  type Op,
  type State,
} from '../src/sim/sim.ts';

const doBfs = process.argv.includes('--bfs');
let bad = 0;

function opsIn(p: Program, out = new Set<string>()): Set<string> {
  for (const nd of p) {
    if ('op' in nd) out.add(nd.op);
    else {
      out.add('rep');
      opsIn(nd.body, out);
    }
  }
  return out;
}

function key(s: State): string {
  const h = s.held ? `${s.held.b.c}${s.held.b.len}${s.held.stand ? 's' : 'l'}${s.held.off}` : '-';
  return `${s.x}|${h}|${benchKey(s.bricks)}`;
}

/** Fewest commands (no repeats) that build the blueprint, by breadth-first search. */
function bfs(d: LevelDef, limit = 400000): number | null {
  const lv = buildLevel(d);
  const ops = d.tools.filter((t) => t !== 'rep') as Op[];
  const s0 = initialState(lv);
  const seen = new Set([key(s0)]);
  let frontier: State[] = [s0];
  for (let depth = 1; depth <= 60; depth++) {
    const next: State[] = [];
    for (const s of frontier) {
      for (const op of ops) {
        const t = cloneState(s);
        const ev = step(t, op);
        if (ev.k === 'err') continue;
        if (solved(t, lv)) return depth;
        const k = key(t);
        if (seen.has(k)) continue;
        seen.add(k);
        next.push(t);
      }
    }
    if (seen.size > limit || !next.length) return null;
    frontier = next;
  }
  return null;
}

const ids = new Set<string>();
ALL.forEach((d, i) => {
  const problems: string[] = [];
  if (ids.has(d.id)) problems.push('duplicate id');
  ids.add(d.id);
  let lvOk = true;
  try {
    buildLevel(d);
  } catch (e) {
    problems.push(String(e));
    lvOk = false;
  }
  if (lvOk) {
    const prog = parseProgram(d.sol);
    const r = run(buildLevel(d), prog, false);
    if (r.outcome !== 'solved') problems.push(`solution ends with ${r.outcome}${r.err ? ` (${r.err})` : ''} after ${r.steps.length} steps`);
    const n = countBricks(prog);
    if (n > MAX_BRICKS) problems.push(`solution uses ${n} bricks`);
    if (depthOf(prog) > MAX_DEPTH) problems.push('repeats nested too deep');
    for (const op of opsIn(prog)) if (!(d.tools as string[]).includes(op)) problems.push(`uses ${op}, not in the level's tools`);
    const lv = buildLevel(d);
    const startKey = benchKey(lv.start);
    if (startKey === lv.goalKey) problems.push('already solved at the start');
    const colorsIn = (k: string) => k.split(' ').map((t) => t.slice(0, 2)).sort().join(',');
    if (colorsIn(startKey) !== colorsIn(lv.goalKey)) problems.push('start and goal use different bricks');
    if (d.given) {
      const g = parseProgram(d.given);
      const gr = run(lv, g, false);
      if (gr.outcome === 'solved') problems.push('the given program already solves it');
      if (countBricks(g) > MAX_BRICKS) problems.push('the given program is too long');
      for (const op of opsIn(g)) if (!(d.tools as string[]).includes(op)) problems.push(`given program uses ${op}`);
    }
    const par = parOf(d);
    const min = doBfs ? bfs(d) : null;
    const tag = problems.length ? 'FAIL' : 'ok  ';
    console.log(
      `${tag} ${String(i + 1).padStart(2)} ${d.id.padEnd(14)} bricks ${String(par.bricks).padStart(2)}  steps ${String(par.steps).padStart(3)}` +
        (doBfs ? `  fewest steps ${min ?? '?'}` : '') +
        `   ${d.sol}`,
    );
  } else console.log(`FAIL ${String(i + 1).padStart(2)} ${d.id}`);
  for (const p of problems) console.log(`       ✘ ${p}`);
  if (problems.length) bad++;
});
console.log(bad ? `\n${bad} level(s) failed` : `\nall ${ALL.length} levels check out`);
process.exitCode = bad ? 1 : 0;
