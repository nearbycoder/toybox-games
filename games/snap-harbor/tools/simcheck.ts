// Plays the whole game headless with scripted players and checks the pacing.
//   node games/snap-harbor/tools/simcheck.ts [--verbose]
// Fails (exit 1) if any player cannot finish, takes too long or too short, or the
// pacing stalls: a long stretch with nothing snapped while the game is unfinished.
import { BUILDINGS, DISTRICT_ENDS, TOTAL_PIECES } from '../src/sim/content.ts';
import { freshSim, step, tap, buy, grabCrate, callFestival, light, allBuilt, upgradeCost, UPGRADE_IDS, supplyRate, available, hurry, DOCK_PHASE } from '../src/sim/economy.ts';
import type { Ev, Sim } from '../src/sim/economy.ts';

interface Player {
  name: string;
  /** Taps per second while there are bricks and something to snap. */
  tapRate: number;
  /** Buys upgrades? */
  buys: boolean;
  /** Chance to catch a crate / the festival boat. */
  grab: number;
  /** Boat hurries per second while looking. */
  hurry: number;
  /** Seconds of each minute spent looking away (no taps). */
  away: number;
  /** Bounds on finishing time, minutes. */
  min: number;
  max: number;
  /** Longest allowed gap with no piece snapped, seconds. */
  maxGap: number;
}

const PLAYERS: Player[] = [
  { name: 'eager', hurry: 0.3, tapRate: 4, buys: true, grab: 0.95, away: 0, min: 22, max: 40, maxGap: 15 },
  { name: 'casual', hurry: 0.1, tapRate: 2, buys: true, grab: 0.7, away: 15, min: 25, max: 45, maxGap: 25 },
  { name: 'relaxed', hurry: 0, tapRate: 1, buys: true, grab: 0.5, away: 30, min: 28, max: 55, maxGap: 30 },
  { name: 'no-upgrades', hurry: 0.1, tapRate: 2, buys: false, grab: 0.7, away: 15, min: 28, max: 75, maxGap: 30 },
];

const verbose = process.argv.includes('--verbose');
const DT = 0.1;
let fail = false;

function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
}

function run(p: Player, seed: number) {
  const s: Sim = freshSim(seed);
  const r = rng(seed * 7 + 3);
  const out: Ev[] = [];
  let tapAcc = 0;
  let lastSnap = 0;
  let maxGap = 0, gapAt = 0;
  let lastDone = 0;
  const durations: number[] = [];
  const doneAt: number[] = [];
  let crateSeen = false, festSeen = false;
  let crates = 0, fests = 0, idleNoStock = 0;
  while (!allBuilt(s) && s.t < 120 * 60) {
    out.length = 0;
    step(s, DT, out);
    const sec = s.t % 60;
    const looking = sec >= p.away;
    // Keep enough back for the next upgrade when it is within reach (~45 s of boats).
    let reserve = 0;
    if (p.buys && s.b >= 1 && s.helpers > 0) {
      const cheapest = Math.min(...UPGRADE_IDS.map((u) => upgradeCost(s, u) ?? Infinity));
      if (cheapest <= supplyRate(s) * 45 + 10) reserve = cheapest;
    }
    if (looking && available(s).length && s.stock >= 1 + reserve) {
      tapAcc += DT * p.tapRate;
      while (tapAcc >= 1) {
        tapAcc -= 1;
        if (s.stock >= 1 + reserve) tap(s, -1, out);
      }
    } else tapAcc = 0;
    if (s.stock < 1 && !allBuilt(s)) idleNoStock += DT;
    // Hurry boats on their way in (an engaged player taps them now and then).
    if (looking && r() < p.hurry * DT) {
      const i = s.boats.findIndex((b) => !b.hu && b.ph < DOCK_PHASE - 0.1);
      if (i >= 0) hurry(s, i);
    }
    if (p.buys && looking) {
      // Buy the cheapest affordable upgrade.
      let best: (typeof UPGRADE_IDS)[number] | null = null, bc = Infinity;
      for (const u of UPGRADE_IDS) {
        const c = upgradeCost(s, u);
        if (c != null && c <= s.stock && c < bc) {
          bc = c;
          best = u;
        }
      }
      if (best) buy(s, best, out);
    }
    if (s.crate && !crateSeen) {
      crateSeen = true;
      if (looking && r() < p.grab) {
        grabCrate(s, out);
        crates++;
      }
    }
    if (!s.crate) crateSeen = false;
    if (s.fest && !festSeen) {
      festSeen = true;
      if (r() < p.grab) {
        callFestival(s, out);
        fests++;
      }
    }
    if (!s.fest) festSeen = false;
    for (const e of out) {
      if (e.e === 'snap') {
        const gap = s.t - lastSnap;
        if (gap > maxGap) {
          maxGap = gap;
          gapAt = s.t;
        }
        lastSnap = s.t;
      }
      if (e.e === 'complete') {
        durations.push(s.t - lastDone);
        doneAt.push(s.t);
        lastDone = s.t;
      }
    }
  }
  const finished = allBuilt(s) && light(s);
  const min = s.t / 60;
  const ok = finished && min >= p.min && min <= p.max && maxGap <= p.maxGap;
  if (!ok) fail = true;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${p.name.padEnd(12)} seed ${seed}: ${finished ? 'lit the lighthouse' : 'DID NOT FINISH'} at ${min.toFixed(1)} min` +
      ` | taps ${s.taps}, longest gap ${maxGap.toFixed(1)} s (at ${(gapAt / 60).toFixed(1)} min), out of bricks ${((idleNoStock / s.t) * 100).toFixed(0)}%` +
      ` | crates ${crates}, festivals ${fests}, lv ${JSON.stringify(s.lv)}, helpers ${s.helpers}, boats ${s.boats.length}, supply ${supplyRate(s).toFixed(1)}/s`,
  );
  if (verbose) {
    BUILDINGS.forEach((b, i) => {
      const d = DISTRICT_ENDS.includes(i) ? ' *district*' : '';
      console.log(`     ${b.name.padEnd(24)} ${String(b.pieces.length).padStart(4)} pcs  ${durations[i]?.toFixed(0).padStart(4)} s  done ${((doneAt[i] ?? 0) / 60).toFixed(1)} min${d}`);
    });
  }
  return { min, durations };
}

console.log(`${BUILDINGS.length} buildings, ${TOTAL_PIECES} pieces`);
for (const p of PLAYERS) {
  for (const seed of [1, 2, 3]) run(p, seed);
}
if (fail) {
  console.log('\nPACING CHECK FAILED');
  process.exit(1);
}
console.log('\nAll scripted players lit the lighthouse within their time band, with no stalls.');
