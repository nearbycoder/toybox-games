import { shapeFromLayers, generate, mulberry32, hashString, isBar, type Candidate } from './logic/generate.ts';
import { toDef } from './logic/puzzle.ts';
import { ALL, type Entry } from './catalog.ts';

// The daily puzzle: a jig picked by the date, cut into random pieces, kept
// only if the solver finds a finish with the key last. Same date, same puzzle.

const JIGS: { name: string; layers: string[] }[] = [
  { name: 'Tunnel', layers: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '##+##/##+##/##+##'] },
  { name: 'Lid Box', layers: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+#+#/#+++#/#+#+#'] },
  { name: 'Back Door', layers: ['##.##/#+++#/#+++#/#+++#', '#####/#+++#/#+++#/#+++#', '#####/#+++#/#+++#/#+#+#'] },
  { name: 'Crossbeam', layers: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '##+##/#+++#/#+++#'] },
  { name: 'Chimney', layers: ['#+++#/#+++#', '#+++#/#+++#', '#+++#/#+++#', '#+#+#/#+++#'] },
  { name: 'Belfry', layers: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+#+#', '#+++#/#+++#/#+++#', '#+++#/#+#+#/#+++#'] },
  { name: 'Lantern', layers: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+++#/#+++#/#####'] },
  { name: 'Arches', layers: ['#+.+#/#+.+#/#+.+#', '#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+#+#/#+++#/#+#+#'] },
];

export function todayKey(d = new Date()): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function score(c: Candidate, bars: number): number {
  // Mid-set difficulty: some deep traps, plenty of shallow ones, few straight bars.
  const a = c.a;
  return -Math.abs(a.pSmart - 0.45) * 4 - Math.max(0, a.pRandom - 0.12) * 8 - bars * 0.3 - Math.abs(c.puzzle.pieces.length - 7) * 0.25;
}

export function dailyEntry(key: string): Entry {
  const seed = hashString('slotslide:' + key);
  const rnd = mulberry32(seed);
  const jig = JIGS[seed % JIGS.length];
  const shape = shapeFromLayers(jig.layers);
  let best: Candidate | null = null;
  let bestScore = -Infinity;
  for (let round = 0; round < 3 && (!best || bestScore < -0.6); round++) {
    const cands = generate(shape, rnd, { minS: 3, maxS: 5, pieces: [6, 8], tries: 220 });
    for (const c of cands) {
      const bars = c.puzzle.pieces.filter((p) => isBar(p.cells, shape)).length;
      const s = score(c, bars);
      if (s > bestScore) {
        bestScore = s;
        best = c;
      }
    }
  }
  if (!best) {
    // Never seen in testing; a fixed puzzle keeps the day playable regardless.
    const fallback = ALL[Math.min(10, ALL.length - 1)];
    return { ...fallback, label: 'Daily' };
  }
  const puzzle = best.puzzle;
  puzzle.id = `daily-${key}`;
  // Named for the day, so it never shares a name with a level from the sets.
  const [y, mo, d] = key.split('-').map(Number);
  puzzle.name = new Date(y, mo - 1, d).toLocaleDateString('en', { weekday: 'long', month: 'short', day: 'numeric' });
  return { puzzle, def: toDef(puzzle), set: -1, n: 0, label: 'Daily' };
}
