// Endless levels. Each one is made by construction: grow a silhouette with
// ledges, gaps and stems row by row, tile it with bricks that all grip, and
// use those bricks as the tray. Of several candidates, keep the one where
// the grip rule rules out the most wrong builds. Seeded by the level number,
// so "Endless #12" is the same for everyone.
import { buildLevel, pieceType, type Level, type PieceType } from './model.ts';
import { Solver } from './solver.ts';

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Theme = 'ledges' | 'bridges' | 'tiles' | 'tall';

function themeFor(n: number): Theme {
  if (n <= 4) return 'ledges';
  return (['ledges', 'bridges', 'tiles', 'tall'] as Theme[])[n % 4];
}

function palette(n: number, theme: Theme): [PieceType, number][] {
  const p: Record<string, number> = { '1': 0.7, '2': 3, '3': 3, '4': 2.2 };
  if (n > 3) {
    p['5'] = 1.2;
    p['6'] = 0.7;
  }
  if (theme === 'tiles') Object.assign(p, { t1: 0.6, t2: 1.4, t3: 1, t4: 0.5 });
  if (theme === 'tall') Object.assign(p, { '1x2': 1.2, '2x2': 1.4, '3x2': 0.6 });
  return Object.entries(p).map(([k, w]) => [pieceType(k), w]);
}

/** Grow a silhouette: one or two spans per row, each resting on the row below. */
function silhouette(R: () => number, W: number, H: number, theme: Theme, ground: Uint8Array): Uint8Array | null {
  const inside = new Uint8Array(W * H);
  const ri = (a: number, b: number) => a + Math.floor(R() * (b - a + 1));
  let spans: [number, number][] = [];
  if (theme === 'bridges' && W >= 7) {
    const g0 = ri(2, W - 5);
    const g1 = Math.min(W - 3, g0 + ri(1, 3));
    spans = [
      [ri(0, Math.max(0, g0 - 2)), g0 - 1],
      [g1 + 1, ri(Math.min(W - 1, g1 + 2), W - 1)],
    ];
  } else {
    // Start narrow so the build has to grow ledges to fill its outline.
    const w = ri(2, Math.max(2, Math.ceil(W * 0.6)));
    const a = ri(0, W - w);
    spans = [[a, a + w - 1]];
  }
  for (let y = 0; y < H; y++) {
    for (const [a, b] of spans) for (let x = a; x <= b; x++) inside[y * W + x] = 1;
    if (y === H - 1) break;
    // Next row: merge into a bridge, split, or nudge the edges out (ledges) or in.
    let next: [number, number][] = [];
    if (spans.length === 2 && R() < 0.55) {
      next = [[spans[0][0] + ri(-1, 1), spans[1][1] + ri(-1, 1)]];
    } else {
      for (const [a, b] of spans) {
        let na = a + ri(-2, 1);
        let nb = b + ri(-1, 2);
        // Now and then, a long arm out to one side.
        if (R() < 0.2) {
          if (R() < 0.5) na = a - ri(2, 4);
          else nb = b + ri(2, 4);
        }
        if (R() < 0.18) {
          const mid = ri(a, b);
          na = nb = mid;
        }
        next.push([na, nb]);
      }
      if (next.length === 1 && R() < 0.15 && next[0][1] - next[0][0] >= 4) {
        const [a, b] = next[0];
        const m = ri(a + 1, b - 2);
        next = [
          [a, m],
          [m + 2, b],
        ];
      }
    }
    spans = next
      .map(([a, b]) => [Math.max(0, Math.min(a, b)), Math.min(W - 1, Math.max(a, b))] as [number, number])
      .filter(([a, b]) => b >= a);
    if (!spans.length) return null;
    // Stop early sometimes, so shapes vary in height.
    if (y >= 2 && R() < 0.08) break;
  }
  // Clip empty columns at the sides away later by the caller; reject tiny shapes.
  let area = 0;
  for (let i = 0; i < inside.length; i++) area += inside[i];
  if (area < Math.max(8, W * H * 0.35)) return null;
  void ground;
  return inside;
}

function tile(R: () => number, W: number, H: number, inside: Uint8Array, ground: Uint8Array, types: [PieceType, number][]): string[] | null {
  const occ = new Int8Array(W * H);
  const out: string[] = [];
  for (let i = 0; i < W * H; i++) {
    if (!inside[i] || occ[i]) continue;
    const x = i % W;
    const y = (i / W) | 0;
    const opts: [PieceType, number][] = [];
    for (const [pt, w] of types) {
      if (x + pt.w > W || y + pt.h > H) continue;
      let ok = true;
      for (let dy = 0; dy < pt.h && ok; dy++)
        for (let dx = 0; dx < pt.w; dx++) {
          const j = (y + dy) * W + x + dx;
          if (!inside[j] || occ[j]) {
            ok = false;
            break;
          }
        }
      if (!ok) continue;
      let grip = false;
      for (let dx = 0; dx < pt.w; dx++) if (y === 0 ? ground[x + dx] : occ[(y - 1) * W + x + dx] === 1) grip = true;
      if (grip) opts.push([pt, w]);
    }
    if (!opts.length) return null;
    let r = R() * opts.reduce((s, o) => s + o[1], 0);
    let pick = opts[0][0];
    for (const [pt, w] of opts) {
      r -= w;
      if (r <= 0) {
        pick = pt;
        break;
      }
    }
    for (let dy = 0; dy < pick.h; dy++) for (let dx = 0; dx < pick.w; dx++) occ[(y + dy) * W + x + dx] = pick.tile ? 2 : 1;
    out.push(pick.key);
  }
  return out;
}

/** Reward ledge undersides and gaps; penalise boxy, mostly-full outlines. */
function shapeScore(rows: string[]): number {
  const H = rows.length;
  const W = rows[0].length;
  let area = 0;
  let under = 0;
  for (let r = 0; r < H; r++)
    for (let x = 0; x < W; x++) {
      if (rows[r][x] !== '#') continue;
      area++;
      if (r < H - 1 && rows[r + 1][x] !== '#') under++;
    }
  const fill = area / (W * H);
  return under * 0.3 - Math.max(0, fill - 0.7) * 8;
}

function toRows(W: number, H: number, inside: Uint8Array): string[] {
  const rows: string[] = [];
  for (let y = H - 1; y >= 0; y--) {
    let s = '';
    for (let x = 0; x < W; x++) s += inside[y * W + x] ? '#' : '.';
    rows.push(s);
  }
  // Trim empty rows at the top and empty columns at both sides.
  while (rows.length && !rows[0].includes('#')) rows.shift();
  let l = 0;
  let r = W - 1;
  while (l < r && rows.every((s) => s[l] === '.')) l++;
  while (r > l && rows.every((s) => s[r] === '.')) r--;
  return rows.map((s) => s.slice(l, r + 1));
}

export function endlessLevel(n: number): Level {
  const R = rng(n * 7919 + 17);
  const theme = themeFor(n);
  const types = palette(n, theme);
  const W = Math.min(10, 6 + Math.floor(n / 6) + Math.floor(R() * 2));
  const H = Math.min(7, 4 + Math.floor(n / 8) + Math.floor(R() * 2));
  // Phase 1: many cheap candidates, ranked by shape alone.
  const cands: { level: Level; shape: number; tray: number }[] = [];
  for (let tries = 0; tries < 600 && cands.length < 24; tries++) {
    const ground = new Uint8Array(W).fill(1);
    if (theme === 'bridges' && R() < 0.7) {
      const a = 2 + Math.floor(R() * Math.max(1, W - 5));
      const len = 1 + Math.floor(R() * 3);
      for (let x = a; x < Math.min(W - 2, a + len); x++) ground[x] = 0;
    }
    const inside = silhouette(R, W, H, theme, ground);
    if (!inside) continue;
    const tray = tile(R, W, H, inside, ground, types);
    if (!tray) continue;
    if (theme === 'tiles' && !tray.some((k) => k.startsWith('t'))) continue;
    if (theme === 'tall' && !tray.some((k) => k.includes('x'))) continue;
    if (tray.length < 4 || tray.length > 16) continue;
    // Re-derive ground for the trimmed columns.
    const rows = toRows(W, H, inside);
    let left = 0;
    while (left < W - 1 && !Array.from({ length: H }, (_, y) => inside[y * W + left]).some(Boolean)) left++;
    let g = '';
    for (let x = left; x < left + rows[0].length; x++) g += ground[x] ? '#' : '~';
    const level = buildLevel(`e${n}`, { name: `Endless #${n}`, rows, ground: g, tray: tray.join(' ') });
    cands.push({ level, shape: shapeScore(rows), tray: tray.length });
  }
  cands.sort((a, b) => b.shape - a.shape);
  // Phase 2: of the best-looking few, keep the one where the grip rule rules
  // out the most wrong builds, and not too many right ones.
  let best: { level: Level; score: number } | null = null;
  for (const c of cands.slice(0, 5)) {
    const sols = new Solver(c.level).count({ cap: 800 });
    if (!sols) continue;
    const free = new Solver(c.level).count({ cap: 2e5, ignoreGrip: true });
    const score = Math.log(free + 1) - 0.7 * Math.log(sols) + c.level.area * 0.03 - Math.max(0, c.tray - 12) * 0.3 + c.shape;
    if (!best || score > best.score) best = { level: c.level, score };
  }
  if (best) return best.level;
  // Fallback (never expected): a plain wall.
  return buildLevel(`e${n}`, { name: `Endless #${n}`, rows: ['####', '####'], tray: '4 2 2' });
}
