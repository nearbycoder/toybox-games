// Headless arc check: bots play Unbuild from the first tap to the ending with
// the game's own rules (src/sim), and the run fails if any sculpture can't be
// finished or the pacing stalls.
//   node games/unbuild/test/arc.ts            all profiles, summary
//   node games/unbuild/test/arc.ts --verbose  plus every purchase
import { Game } from '../src/sim/game.ts';
import { TRACKS, SCULPTURES, type Track } from '../src/sim/econ.ts';
import { SCULPTURE_DATA } from '../src/data/sculptures.ts';

declare const process: { argv: string[]; exitCode: number };

interface Profile {
  name: string;
  /** Scoops per second while playing (a held finger fires 3 per second). */
  taps: number;
  /** Chance the bot notices and taps the golden balloon. */
  golden: number;
  /** Seconds between looks at the shop. */
  shopEvery: number;
  /** Total time must land in this window (minutes). */
  minutes: [number, number];
  /** Longest wait between purchases or reveals, in seconds. */
  maxGap: number;
}

const PROFILES: Profile[] = [
  { name: 'eager (holds the finger down)', taps: 3, golden: 0.9, shopEvery: 3, minutes: [18, 35], maxGap: 80 },
  { name: 'steady (taps ~2/s)', taps: 2, golden: 0.7, shopEvery: 6, minutes: [26, 45], maxGap: 105 },
  { name: 'relaxed (taps ~1.3/s, shops rarely)', taps: 1.3, golden: 0.4, shopEvery: 20, minutes: [34, 60], maxGap: 150 },
];

const verbose = process.argv.includes('--verbose');

function play(p: Profile, seed: number) {
  const g = new Game(SCULPTURE_DATA, seed);
  g.record = false;
  const dt = 0.05;
  let tapAcc = 0;
  let shopAcc = 0;
  let foundWait = 0;
  let lastNews = 0;
  let maxGap = 0;
  let gapAt = '';
  const perSculpture: number[] = [];
  let sculptureStart = 0;
  const buys: string[] = [];
  let goldenSeen = false;
  const rnd = g.rnd;
  let guard = 0;
  while (g.phase !== 'done' && guard++ < 20 * 60 * 120) {
    g.update(dt);
    const play = g.stats.playTime;
    if (g.phase === 'play') {
      tapAcc += dt * p.taps;
      while (tapAcc >= 1) {
        tapAcc -= 1;
        const gr = g.grid;
        if (!gr.exposedCount) break;
        const cell = gr.exposedList[Math.floor(rnd() * gr.exposedCount)];
        g.tap(cell);
      }
      if (g.goldenVisible && !goldenSeen) {
        goldenSeen = true;
        if (rnd() < p.golden) g.tapGolden();
      }
      if (!g.goldenVisible) goldenSeen = false;
      shopAcc += dt;
      if (shopAcc >= p.shopEvery) {
        shopAcc = 0;
        // Buy the cheapest thing on offer, repeatedly.
        for (;;) {
          let best: Track | null = null;
          for (const t of TRACKS) if (g.canBuy(t) && (!best || g.price(t) < g.price(best))) best = t;
          if (!best) break;
          const price = g.price(best);
          g.buy(best);
          buys.push(`${fmt(play)} ${SCULPTURES[g.sculpture].id.padEnd(10)} ${best} ${g.levels[best]} (${price})`);
          const gap = play - lastNews;
          if (gap > maxGap) {
            maxGap = gap;
            gapAt = `${fmt(play)} in ${SCULPTURES[g.sculpture].id}`;
          }
          lastNews = play;
        }
      }
    }
    if (g.phase === 'found') {
      foundWait += dt;
      if (foundWait >= 4) {
        foundWait = 0;
        perSculpture.push(play - sculptureStart);
        sculptureStart = play;
        const gap = play - lastNews;
        if (gap > maxGap) {
          maxGap = gap;
          gapAt = `${fmt(play)} (reveal of ${SCULPTURES[g.sculpture].id})`;
        }
        lastNews = play;
        g.next();
      }
    }
  }
  return { g, perSculpture, maxGap, gapAt, buys, total: g.stats.playTime };
}

function fmt(s: number) {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
}

let failed = 0;
for (const p of PROFILES) {
  for (const seed of [1, 2, 3]) {
    const r = play(p, seed);
    const done = r.g.phase === 'done' && r.perSculpture.length === SCULPTURES.length;
    const min = r.total / 60;
    const okTime = min >= p.minutes[0] && min <= p.minutes[1];
    const okGap = r.maxGap <= p.maxGap;
    const ok = done && okTime && okGap;
    if (!ok) failed++;
    console.log(
      `${ok ? '✔' : '✘'} ${p.name} seed ${seed}: ${done ? 'finished all ' + r.perSculpture.length : 'DID NOT FINISH (' + r.perSculpture.length + ')'} in ${fmt(r.total)}` +
        ` | per sculpture ${r.perSculpture.map(fmt).join(' ')} | longest wait ${Math.round(r.maxGap)}s at ${r.gapAt}` +
        ` | final ${JSON.stringify(r.g.levels)} coins ${r.g.coins}`,
    );
    if (!okTime) console.log(`   time ${min.toFixed(1)} min outside ${p.minutes[0]}–${p.minutes[1]}`);
    if (!okGap) console.log(`   pacing stalled: ${Math.round(r.maxGap)} s without a purchase or reveal (limit ${p.maxGap})`);
    if (verbose && seed === 1) for (const b of r.buys) console.log('   ' + b);
  }
}
if (failed) {
  console.log(`\n${failed} run(s) failed`);
  process.exitCode = 1;
} else console.log('\nAll runs finished every sculpture with no stalls.');
