// The whole game state and its rules: bricks arrive by boat, taps and helpers snap them
// into the active blueprint, finished buildings add boats and helpers. Deterministic
// (seeded RNG, fixed steps), so tools/simcheck.ts can play the full game in Node.
import { BUILDINGS, BOATS, DISTRICT_ENDS } from './content.ts';
import type { BoatKind } from './content.ts';
import { dims } from './pieces.ts';

export const UPGRADES = {
  snap: {
    name: 'Snap',
    /** Pieces snapped per tap. */
    val: [1, 2, 3, 4, 5, 6],
    cost: [20, 70, 180, 400, 800],
  },
  help: {
    name: 'Helpers',
    /** Seconds per piece, per helper. */
    val: [13, 11, 9.3, 7.9, 6.7, 5.7],
    cost: [40, 120, 300, 650, 1200],
  },
  cargo: {
    name: 'Cargo',
    /** Boat load multiplier. */
    val: [1, 1.2, 1.4, 1.6, 1.8],
    cost: [50, 150, 350, 750],
  },
} as const;
export type UpgradeId = keyof typeof UPGRADES;
export const UPGRADE_IDS = Object.keys(UPGRADES) as UpgradeId[];

export const START_STOCK = 50;
/** Boat trip phase (0..1) at which it is moored and unloads. */
export const DOCK_PHASE = 0.45;
export const CRATE_LIFE = 14;
export const FEST_LIFE = 20;
export const CALM_TIME = 30;
export const WALK_PAUSE = 3;
/** A finished district: a longer pause while the camera flies to the next one. */
export const DISTRICT_PAUSE = 7;
export const OFFLINE_CAP = 600;

export interface Boat {
  kind: BoatKind;
  ph: number;
  /** Already hurried on this trip (a tap gives each boat one push per trip). */
  hu?: boolean;
}

export interface Sim {
  v: 1;
  t: number;
  stock: number;
  /** Active building index; BUILDINGS.length once everything is built. */
  b: number;
  placed: number[];
  lv: Record<UpgradeId, number>;
  boats: Boat[];
  helpers: number;
  helperAcc: number;
  pause: number;
  crate: { left: number; value: number; lane: number } | null;
  crateIn: number;
  fest: { left: number } | null;
  festIn: number;
  calm: number;
  rng: number;
  snapped: number;
  taps: number;
  delivered: number;
  lit: boolean;
  litT: number;
}

export type Ev =
  | { e: 'snap'; piece: number; b: number; by: number; chain: number }
  | { e: 'deliver'; boat: number; n: number }
  | { e: 'complete'; b: number }
  | { e: 'district'; d: number }
  | { e: 'allbuilt' }
  | { e: 'crate'; on: boolean; got?: number }
  | { e: 'fest'; on: boolean; got?: boolean }
  | { e: 'calm'; on: boolean }
  | { e: 'empty' }
  | { e: 'buy'; u: UpgradeId };

export function freshSim(seed = 1): Sim {
  return {
    v: 1,
    t: 0,
    stock: START_STOCK,
    b: 0,
    placed: [],
    lv: { snap: 0, help: 0, cargo: 0 },
    boats: [],
    helpers: 1,
    helperAcc: 0,
    pause: 0,
    crate: null,
    crateIn: 30,
    fest: null,
    festIn: 0,
    calm: 0,
    rng: seed >>> 0 || 1,
    snapped: 0,
    taps: 0,
    delivered: 0,
    lit: false,
    litT: 0,
  };
}

function rand(s: Sim): number {
  let t = (s.rng = (s.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const allBuilt = (s: Sim) => s.b >= BUILDINGS.length;

export function snapPower(s: Sim) {
  return UPGRADES.snap.val[s.lv.snap];
}
export function helperPace(s: Sim) {
  return UPGRADES.help.val[s.lv.help];
}
export function cargoMult(s: Sim) {
  return UPGRADES.cargo.val[s.lv.cargo];
}
export function boatLoad(s: Sim, k: BoatKind) {
  return Math.round(BOATS[k].cap * cargoMult(s));
}
/** Bricks per second from all boats (without calm seas). */
export function supplyRate(s: Sim) {
  return s.boats.reduce((n, b) => n + boatLoad(s, b.kind) / BOATS[b.kind].trip, 0);
}
export function upgradeCost(s: Sim, u: UpgradeId): number | null {
  const c = UPGRADES[u].cost[s.lv[u]];
  return c ?? null;
}

// ---------- availability ----------

const cache = new WeakMap<Sim, { key: string; val: number[] }>();

/** Pieces of the active building whose supports are all in place. */
export function available(s: Sim): number[] {
  if (allBuilt(s)) return [];
  const key = `${s.b}:${s.placed.length}`;
  const hit = cache.get(s);
  if (hit && hit.key === key) return hit.val;
  const B = BUILDINGS[s.b];
  const done = new Uint8Array(B.pieces.length);
  for (const i of s.placed) done[i] = 1;
  const out: number[] = [];
  for (let i = 0; i < B.pieces.length; i++) {
    if (done[i]) continue;
    if (B.deps[i].every((j) => done[j])) out.push(i);
  }
  cache.set(s, { key, val: out });
  return out;
}

function center(b: number, i: number): [number, number, number] {
  const p = BUILDINGS[b].pieces[i];
  const d = dims(p);
  return [p.x + d.l / 2, p.y + d.h / 2, p.z + d.d / 2];
}

/** The lowest available piece, nearest the middle: the default target for keys and helpers. */
export function lowest(s: Sim, near?: number): number {
  const av = available(s);
  if (!av.length) return -1;
  const B = BUILDINGS[s.b];
  let best = av[0], bestScore = Infinity;
  const ref = near != null && near >= 0 ? center(s.b, near) : null;
  for (const i of av) {
    const c = center(s.b, i);
    const score = ref
      ? Math.hypot(c[0] - ref[0], (c[1] - ref[1]) * 0.6, c[2] - ref[2])
      : B.pieces[i].y * 100 + Math.hypot(c[0], c[2]);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

// ---------- actions ----------

/** by: -1 for the player's tap (costs a brick), or a helper index (helpers salvage their own). */
function place(s: Sim, i: number, by: number, chain: number, out: Ev[]) {
  s.placed.push(i);
  if (by < 0) s.stock -= 1;
  s.snapped += 1;
  out.push({ e: 'snap', piece: i, b: s.b, by, chain });
  const B = BUILDINGS[s.b];
  if (s.placed.length < B.pieces.length) return;
  // Finished: rewards, then on to the next blueprint.
  s.helpers += B.reward.helpers;
  if (B.reward.boat) s.boats.push({ kind: B.reward.boat, ph: 0 });
  out.push({ e: 'complete', b: s.b });
  const d = DISTRICT_ENDS.indexOf(s.b);
  if (d >= 0) out.push({ e: 'district', d });
  s.b += 1;
  s.placed = [];
  s.helperAcc = 0;
  s.pause = d >= 0 ? DISTRICT_PAUSE : WALK_PAUSE;
  if (allBuilt(s)) out.push({ e: 'allbuilt' });
}

/** A tap on the blueprint: snaps `snapPower` pieces, starting at `target` if it is available. */
export function tap(s: Sim, target: number, out: Ev[]): number {
  if (allBuilt(s) || s.pause > 0) return 0;
  const av = available(s);
  if (!av.length) return 0;
  if (s.stock < 1) {
    out.push({ e: 'empty' });
    return 0;
  }
  s.taps += 1;
  const b = s.b;
  let first = av.includes(target) ? target : lowest(s);
  let n = 0;
  const P = snapPower(s);
  while (n < P && s.stock >= 1 && s.b === b) {
    const i = n === 0 ? first : lowest(s, first);
    if (i < 0) break;
    place(s, i, -1, n, out);
    if (n === 0) first = i;
    n++;
  }
  return n;
}

/** Upgrades open once the first boat sails (so the opening bricks can't be spent away). */
export const upgradesOpen = (s: Sim) => s.b >= 1;

export function buy(s: Sim, u: UpgradeId, out: Ev[]): boolean {
  if (!upgradesOpen(s)) return false;
  const c = upgradeCost(s, u);
  if (c == null || s.stock < c) return false;
  s.stock -= c;
  s.lv[u] += 1;
  out.push({ e: 'buy', u });
  return true;
}

/** Tap a boat on its way in: it hurries, skipping part of its trip. */
export const HURRY = 0.2;
export function hurry(s: Sim, i: number): boolean {
  const bt = s.boats[i];
  if (!bt || bt.hu || bt.ph >= DOCK_PHASE - 0.02) return false;
  bt.hu = true;
  bt.ph = Math.min(DOCK_PHASE - 0.02, bt.ph + HURRY);
  return true;
}

export function grabCrate(s: Sim, out: Ev[]): number {
  if (!s.crate) return 0;
  const v = s.crate.value;
  s.stock += v;
  s.delivered += v;
  s.crate = null;
  out.push({ e: 'crate', on: false, got: v });
  return v;
}

export function callFestival(s: Sim, out: Ev[]): boolean {
  if (!s.fest) return false;
  s.fest = null;
  s.calm = CALM_TIME;
  out.push({ e: 'fest', on: false, got: true });
  out.push({ e: 'calm', on: true });
  return true;
}

export function light(s: Sim): boolean {
  if (!allBuilt(s) || s.lit) return false;
  s.lit = true;
  s.litT = s.t;
  return true;
}

/** Bricks the boats bring while the game is closed: half rate, capped at ten minutes. */
export function offline(s: Sim, seconds: number): number {
  if (allBuilt(s) || seconds < 30) return 0;
  const n = Math.floor(supplyRate(s) * Math.min(seconds, OFFLINE_CAP) * 0.5);
  s.stock += n;
  s.delivered += n;
  return n;
}

// ---------- time ----------

export function step(s: Sim, dt: number, out: Ev[]) {
  s.t += dt;
  // Calm seas: boats sail twice as fast.
  if (s.calm > 0) {
    s.calm -= dt;
    if (s.calm <= 0) {
      s.calm = 0;
      out.push({ e: 'calm', on: false });
    }
  }
  const speed = s.calm > 0 ? 2 : 1;
  s.boats.forEach((bt, i) => {
    const before = bt.ph;
    bt.ph += (dt * speed) / BOATS[bt.kind].trip;
    if (before < DOCK_PHASE && bt.ph >= DOCK_PHASE) {
      const n = boatLoad(s, bt.kind);
      s.stock += n;
      s.delivered += n;
      out.push({ e: 'deliver', boat: i, n });
    }
    if (bt.ph >= 1) {
      bt.ph -= 1;
      bt.hu = false;
    }
  });

  // Helpers snap pieces while there are bricks to snap.
  if (s.pause > 0) s.pause = Math.max(0, s.pause - dt);
  else if (!allBuilt(s) && s.helpers > 0) {
    s.helperAcc += (dt * s.helpers) / helperPace(s);
    let who = 0;
    while (s.helperAcc >= 1 && !allBuilt(s) && s.pause <= 0) {
      const av = available(s);
      if (!av.length) break;
      // Helpers work bottom-up, a little at random.
      const minY = Math.min(...av.map((i) => BUILDINGS[s.b].pieces[i].y));
      const low = av.filter((i) => BUILDINGS[s.b].pieces[i].y === minY);
      const pick = low[Math.floor(rand(s) * low.length)];
      s.helperAcc -= 1;
      place(s, pick, who++ % Math.max(1, s.helpers), 0, out);
    }
  }

  // Driftwood crates bob past now and then.
  if (s.crate) {
    s.crate.left -= dt;
    if (s.crate.left <= 0) {
      s.crate = null;
      out.push({ e: 'crate', on: false });
    }
  } else if (!allBuilt(s) && s.b >= 1) {
    s.crateIn -= dt;
    if (s.crateIn <= 0) {
      s.crate = { left: CRATE_LIFE, value: Math.max(5, Math.round(supplyRate(s) * 6)), lane: rand(s) };
      s.crateIn = 40 + rand(s) * 20;
      out.push({ e: 'crate', on: true });
    }
  }

  // The festival boat: tap it for calm seas.
  if (s.fest) {
    s.fest.left -= dt;
    if (s.fest.left <= 0) {
      s.fest = null;
      out.push({ e: 'fest', on: false });
    }
  } else if (!allBuilt(s) && s.b >= 4 && s.calm <= 0) {
    if (s.festIn <= 0 && s.festIn > -1) s.festIn = 20; // first one soon after it unlocks
    s.festIn -= dt;
    if (s.festIn <= 0) {
      s.fest = { left: FEST_LIFE };
      s.festIn = 170 + rand(s) * 60;
      out.push({ e: 'fest', on: true });
    }
  }
}
