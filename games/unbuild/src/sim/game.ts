// The game's rules: scooping, chains, the magnet, helpers, bins and coins.
// Pure logic driven by update(dt). The view reads its state and drains its
// events; the headless arc check drives the same class with a bot.
import { Grid, BRICK, type SculptureData } from './grid.ts';
import * as E from './econ.ts';
import type { Track } from './econ.ts';

export type PopSource = 'scoop' | 'chain' | 'helper' | 'magnet' | 'fall' | 'burst';

export type GameEvent =
  | { t: 'pop'; cell: number; colour: number; src: PopSource; flight: number; golden: boolean; gen: number; helper: number }
  | { t: 'arrive'; bin: number; golden: boolean }
  | { t: 'binFull'; bin: number; coins: number }
  | { t: 'scoop'; at: [number, number, number]; reach: number; count: number; magnet: boolean }
  | { t: 'magnetReady' }
  | { t: 'fall'; count: number; at: [number, number, number] }
  | { t: 'reveal' }
  | { t: 'found'; coins: number }
  | { t: 'goldenShow' }
  | { t: 'goldenStart' }
  | { t: 'goldenEnd' }
  | { t: 'goldenMiss' }
  | { t: 'buy'; track: Track; level: number }
  | { t: 'coreTap' };

export interface Bin {
  colour: number;
  count: number;
  /** Bricks until it pays out now; grows with each payout up to `full`. */
  cap: number;
  full: number;
  fills: number;
  value: number;
}

export interface Helper {
  target: number;
  fireAt: number;
  /** Where it was aiming last (grid space), so the next target is nearby. */
  pos: [number, number, number];
}

interface Arrival {
  at: number;
  bin: number;
  value: number;
  golden: boolean;
}

interface ChainStep {
  at: number;
  cell: number;
  gen: number;
  budget: { left: number };
}

export type Phase = 'play' | 'reveal' | 'found' | 'done';

export interface Levels {
  scoop: number;
  chain: number;
  magnet: number;
  helpers: number;
  turbo: number;
}

export interface SaveState {
  sculpture: number;
  coins: number;
  levels: Levels;
  removed: string;
  bins: [number, number, number?][];
  magnet: number;
  found: number;
  stats: Stats;
  nextGolden: number;
  phase: Phase;
}

export interface Stats {
  popped: number;
  earned: number;
  playTime: number;
  bought: number;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Game {
  readonly sculptures: SculptureData[];
  grid!: Grid;
  original!: Uint8Array;
  sculpture = 0;
  phase: Phase = 'play';
  t = 0;
  coins = 0;
  levels: Levels = { scoop: 1, chain: 0, magnet: 0, helpers: 0, turbo: 0 };
  bins: Bin[] = [];
  helpers: Helper[] = [];
  magnetCharge = 0;
  magnetReady = false;
  goldenVisibleUntil = 0;
  goldenUntil = 0;
  nextGoldenAt = 0;
  /** Treasures found so far (= sculptures finished). */
  found = 0;
  stats: Stats = { popped: 0, earned: 0, playTime: 0, bought: 0 };
  events: GameEvent[] = [];
  record = true;
  rnd: () => number;
  private arrivals: Arrival[] = [];
  private chainQ: ChainStep[] = [];
  private looseDirty = false;
  private looseTimer = 0;
  private revealTimer = 0;
  private nb = new Int32Array(6);

  constructor(sculptures: SculptureData[], seed = 1) {
    this.sculptures = sculptures;
    this.rnd = mulberry32(seed);
    this.load(0);
  }

  get info(): E.SculptureInfo {
    return E.SCULPTURES[this.sculpture];
  }

  get golden(): boolean {
    return this.t < this.goldenUntil;
  }

  get goldenVisible(): boolean {
    return this.t < this.goldenVisibleUntil;
  }

  get remaining(): number {
    return this.grid.bricks;
  }

  /** Share of the sculpture taken apart, 0..1 (reaches 1 at the reveal). */
  get progress(): number {
    const g = this.grid;
    const end = E.revealAt(g.total);
    return Math.min(1, (g.total - g.bricks) / Math.max(1, g.total - end));
  }

  private emit(e: GameEvent) {
    if (this.record) this.events.push(e);
  }

  /** Set up sculpture `index` from scratch. */
  load(index: number) {
    this.sculpture = index;
    this.grid = new Grid(this.sculptures[index]);
    this.original = this.grid.brickMap();
    this.bins = this.grid.colourTotals.map((n, colour) => {
      const full = E.binCapacity(n);
      return { colour, count: 0, cap: E.binCap(full, 0), full, fills: 0, value: 0 };
    });
    this.arrivals = [];
    this.chainQ = [];
    this.phase = 'play';
    this.looseDirty = false;
    this.goldenVisibleUntil = 0;
    if (index >= E.GOLDEN.unlockAt) this.nextGoldenAt = this.t + (index === E.GOLDEN.unlockAt ? E.GOLDEN.firstAt : this.rollGolden());
    else this.nextGoldenAt = Infinity;
    this.syncHelpers();
  }

  private rollGolden(): number {
    const [a, b] = E.GOLDEN.every;
    return a + this.rnd() * (b - a);
  }

  /** Make sure there is one helper per level, each with a target. */
  syncHelpers() {
    while (this.helpers.length < this.levels.helpers) {
      const h: Helper = { target: -1, fireAt: this.t + 0.6 + this.rnd() * 1.2, pos: [this.grid.X / 2, this.grid.Y / 2, this.grid.Z / 2] };
      this.retarget(h);
      this.helpers.push(h);
    }
    for (const h of this.helpers) if (h.target < 0 || this.grid.kind[h.target] !== BRICK) this.retarget(h);
  }

  private retarget(h: Helper) {
    const g = this.grid;
    if (!g.exposedCount) {
      h.target = -1;
      return;
    }
    let best = -1;
    let bestD = Infinity;
    for (let q = 0; q < 10; q++) {
      const c = g.exposedList[Math.floor(this.rnd() * g.exposedCount)];
      const [i, j, k] = g.xyz(c);
      const d = (i - h.pos[0]) ** 2 + (j - h.pos[1]) ** 2 + (k - h.pos[2]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    h.target = best;
    const [i, j, k] = g.xyz(best);
    h.pos = [i, j, k];
  }

  // ---------- actions ----------

  /** The player taps a brick (or the core). Returns how many bricks came off. */
  tap(cell: number, at?: [number, number, number]): number {
    if (this.phase !== 'play') return 0;
    const g = this.grid;
    if (cell < 0) return 0;
    if (g.kind[cell] !== BRICK) {
      // The treasure peeks through: it tinks, and the scoop still takes the bricks around it.
      this.emit({ t: 'coreTap' });
      if (!at) return 0;
    }
    const p = at ?? g.faceOf(cell);
    const magnet = this.magnetReady;
    const x = E.scoopCount(this.levels.scoop) * (this.golden ? E.GOLDEN.scoopMul : 1);
    let count = Math.floor(x) + (this.rnd() < x - Math.floor(x) ? 1 : 0);
    if (magnet) count = E.magnetGrab(this.levels.magnet) + count;
    const reach = E.scoopReach(count) * (magnet ? 1.15 : 1);
    const cells = g.nearest(p[0], p[1], p[2], count, reach, this.rnd);
    if (!cells.length) return 0;
    this.emit({ t: 'scoop', at: p, reach, count: cells.length, magnet });
    if (magnet) {
      this.magnetReady = false;
      this.magnetCharge = 0;
    }
    const budget = { left: E.chainBudget(this.levels.chain) };
    for (const c of cells) this.pop(c, magnet ? 'magnet' : 'scoop', 0, budget, -1);
    if (!magnet) this.charge(cells.length);
    this.afterRemoval();
    return cells.length;
  }

  private charge(n: number) {
    if (this.levels.magnet <= 0 || this.magnetReady) return;
    this.magnetCharge += n;
    if (this.magnetCharge >= E.magnetNeed(this.levels.magnet)) {
      this.magnetCharge = E.magnetNeed(this.levels.magnet);
      this.magnetReady = true;
      this.emit({ t: 'magnetReady' });
    }
  }

  tapGolden(): boolean {
    if (!this.goldenVisible || this.phase !== 'play') return false;
    this.goldenVisibleUntil = 0;
    this.goldenUntil = this.t + E.GOLDEN.lasts;
    this.nextGoldenAt = this.t + E.GOLDEN.lasts + this.rollGolden();
    this.emit({ t: 'goldenStart' });
    return true;
  }

  visible(track: Track): boolean {
    return this.found >= E.DEFS[track].unlockAt || this.levels[track] > E.DEFS[track].start;
  }

  price(track: Track): number {
    const lv = this.levels[track];
    if (lv >= E.DEFS[track].max) return Infinity;
    return E.DEFS[track].cost(lv);
  }

  canBuy(track: Track): boolean {
    return this.visible(track) && this.coins >= this.price(track) && (track !== 'turbo' || this.levels.helpers > 0);
  }

  buy(track: Track): boolean {
    if (!this.canBuy(track)) return false;
    this.coins -= this.price(track);
    this.levels[track]++;
    this.stats.bought++;
    if (track === 'helpers') this.syncHelpers();
    if (track === 'magnet' && !this.magnetReady) this.charge(0);
    this.emit({ t: 'buy', track, level: this.levels[track] });
    return true;
  }

  // ---------- internals ----------

  private pop(cell: number, src: PopSource, gen: number, budget: { left: number } | null, helper: number) {
    const g = this.grid;
    if (!g.remove(cell)) return;
    const colour = g.colour[cell];
    const golden = this.golden && src !== 'burst' && src !== 'fall';
    const base = src === 'burst' ? 1.6 : src === 'fall' ? 1.35 : src === 'magnet' ? 1.25 : 0.95;
    const flight = base + this.rnd() * 0.45;
    this.stats.popped++;
    this.emit({ t: 'pop', cell, colour, src, flight, golden, gen, helper });
    const value = this.info.value * (golden ? E.GOLDEN.valueMul : 1);
    this.arrivals.push({ at: this.t + flight, bin: colour, value, golden });
    this.looseDirty = true;
    // Chains: a popped brick may set off matching neighbours a beat later.
    if (budget && budget.left > 0 && (src === 'scoop' || src === 'helper' || src === 'chain')) {
      if (this.rnd() < E.chainChance(this.levels.chain)) {
        g.neighbours(cell, this.nb);
        let spread = 0;
        for (let q = 0; q < 6 && spread < 2 && budget.left > 0; q++) {
          const o = this.nb[(q + Math.floor(this.rnd() * 6)) % 6];
          if (o < 0 || g.kind[o] !== BRICK || g.colour[o] !== colour) continue;
          if (this.chainQ.some((s) => s.cell === o)) continue;
          budget.left--;
          spread++;
          this.chainQ.push({ at: this.t + 0.06 + this.rnd() * 0.03, cell: o, gen: gen + 1, budget });
        }
      }
    }
  }

  private afterRemoval() {
    if (this.phase === 'play' && this.grid.bricks <= E.revealAt(this.grid.total)) this.startReveal();
  }

  private startReveal() {
    this.phase = 'reveal';
    this.chainQ = [];
    this.goldenVisibleUntil = 0;
    this.emit({ t: 'reveal' });
    for (const c of this.grid.allBricks()) this.pop(c, 'burst', 0, null, -1);
    this.revealTimer = 0;
  }

  private payBin(b: Bin) {
    if (!b.count) return;
    const coins = Math.round(b.value);
    this.coins += coins;
    this.stats.earned += coins;
    this.emit({ t: 'binFull', bin: b.colour, coins });
    b.count = 0;
    b.value = 0;
    b.fills++;
    b.cap = E.binCap(b.full, b.fills);
  }

  /** Move on from the found treasure to the next sculpture (or the ending). */
  next() {
    if (this.phase !== 'found') return;
    if (this.sculpture + 1 >= this.sculptures.length) {
      this.phase = 'done';
      return;
    }
    this.load(this.sculpture + 1);
  }

  update(dt: number) {
    this.t += dt;
    if (this.phase === 'play' || this.phase === 'reveal') this.stats.playTime += dt;

    // Chain steps due now.
    if (this.chainQ.length) {
      const due = this.chainQ.filter((s) => s.at <= this.t);
      if (due.length) {
        this.chainQ = this.chainQ.filter((s) => s.at > this.t);
        for (const s of due) this.pop(s.cell, 'chain', s.gen, s.budget, -1);
        this.afterRemoval();
      }
    }

    // Helpers.
    if (this.phase === 'play') {
      const iv = E.helperInterval(this.levels.turbo);
      for (let hi = 0; hi < this.helpers.length; hi++) {
        const h = this.helpers[hi];
        if (this.t < h.fireAt) continue;
        h.fireAt = this.t + iv * (0.85 + this.rnd() * 0.3);
        if (h.target < 0 || this.grid.kind[h.target] !== BRICK) this.retarget(h);
        if (h.target < 0) continue;
        const budget = { left: E.chainBudget(this.levels.chain) >> 1 };
        this.pop(h.target, 'helper', 0, budget, hi);
        this.retarget(h);
        this.afterRemoval();
        if (this.phase !== 'play') break;
      }
    }

    // Loose chunks fall.
    this.looseTimer -= dt;
    if (this.looseDirty && this.looseTimer <= 0 && this.phase === 'play') {
      this.looseDirty = false;
      this.looseTimer = 0.3;
      const loose = this.grid.findLoose();
      if (loose.length) {
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (const c of loose) {
          const [i, j, k] = this.grid.xyz(c);
          sx += i;
          sy += j;
          sz += k;
        }
        const n = loose.length;
        this.emit({ t: 'fall', count: n, at: [sx / n + 0.5, sy / n + 0.5, sz / n + 0.5] });
        for (const c of loose) this.pop(c, 'fall', 0, null, -1);
        this.afterRemoval();
      }
    }

    // Bricks land in their bins.
    if (this.arrivals.length) {
      let keep = 0;
      for (let q = 0; q < this.arrivals.length; q++) {
        const a = this.arrivals[q];
        if (a.at > this.t) {
          this.arrivals[keep++] = a;
          continue;
        }
        const b = this.bins[a.bin];
        b.count++;
        b.value += a.value;
        this.emit({ t: 'arrive', bin: a.bin, golden: a.golden });
        if (b.count >= b.cap) this.payBin(b);
      }
      this.arrivals.length = keep;
    }

    // Golden balloon.
    if (this.phase === 'play') {
      if (this.goldenUntil && this.t >= this.goldenUntil) {
        this.goldenUntil = 0;
        this.emit({ t: 'goldenEnd' });
      }
      if (!this.goldenVisible && !this.golden && this.t >= this.nextGoldenAt) {
        this.goldenVisibleUntil = this.t + E.GOLDEN.float;
        this.nextGoldenAt = this.t + E.GOLDEN.float + this.rollGolden();
        this.emit({ t: 'goldenShow' });
      } else if (this.goldenVisibleUntil && this.t >= this.goldenVisibleUntil) {
        this.goldenVisibleUntil = 0;
        this.emit({ t: 'goldenMiss' });
      }
    }

    // The reveal ends once every brick has landed: last bins pay, core bonus.
    if (this.phase === 'reveal' && !this.arrivals.length) {
      this.revealTimer += dt;
      if (this.revealTimer > 0.3) {
        for (const b of this.bins) this.payBin(b);
        const bonus = Math.round(this.grid.total * this.info.value * E.CORE_BONUS);
        this.coins += bonus;
        this.stats.earned += bonus;
        this.found = Math.max(this.found, this.sculpture + 1);
        this.goldenUntil = 0;
        this.phase = 'found';
        this.emit({ t: 'found', coins: bonus });
      }
    }
  }

  // ---------- saves ----------

  save(): SaveState {
    // Bricks still in the air count as landed (without touching the live run).
    const bins = this.bins.map((b) => [b.count, b.value, b.fills] as [number, number, number]);
    for (const a of this.arrivals) {
      const b = bins[a.bin];
      b[0] = Math.min(this.bins[a.bin].cap - 1, b[0] + 1);
      b[1] += a.value;
    }
    return {
      sculpture: this.sculpture,
      coins: this.coins,
      levels: { ...this.levels },
      removed: this.grid.removedMask(this.original),
      bins,
      magnet: this.magnetCharge,
      found: this.found,
      stats: { ...this.stats },
      nextGolden: Math.max(20, this.nextGoldenAt - this.t),
      phase: this.phase,
    };
  }

  restore(s: SaveState) {
    this.levels = { ...this.levels, ...s.levels };
    this.coins = s.coins;
    this.found = s.found;
    this.stats = { ...this.stats, ...s.stats };
    this.helpers = [];
    this.load(Math.min(s.sculpture, this.sculptures.length - 1));
    const record = this.record;
    this.record = false;
    for (const c of Grid.maskCells(this.original, s.removed)) this.grid.remove(c);
    this.record = record;
    s.bins.forEach(([count, value, fills], i) => {
      const b = this.bins[i];
      if (!b) return;
      b.fills = fills ?? 8;
      b.cap = E.binCap(b.full, b.fills);
      b.count = Math.min(count, b.cap - 1);
      b.value = value;
    });
    this.magnetCharge = s.magnet;
    if (this.levels.magnet > 0 && this.magnetCharge >= E.magnetNeed(this.levels.magnet)) this.magnetReady = true;
    if (Number.isFinite(this.nextGoldenAt)) this.nextGoldenAt = this.t + (s.nextGolden || 60);
    this.syncHelpers();
    if (s.phase === 'found' || s.phase === 'done' || s.phase === 'reveal') {
      // A save made after the reveal: the treasure is found, go straight on.
      this.found = Math.max(this.found, this.sculpture + 1);
      this.phase = s.phase === 'done' ? 'done' : 'found';
    } else this.afterRemoval();
    this.looseDirty = true;
  }
}
