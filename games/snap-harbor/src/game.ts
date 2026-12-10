import * as THREE from 'three';
import { World } from './render/world';
import { Bricks } from './render/bricks';
import { Town, BOXES } from './render/town';
import { Actors } from './render/actors';
import { Fx } from './render/fx';
import { softPoints } from './render/town';
import type { Assets } from './render/assets';
import { Hud } from './ui/hud';
import { h } from './ui/dom';
import type { GameAudio } from './gameAudio';
import {
  freshSim, step, tap, buy, hurry, grabCrate, callFestival, light, offline, available, lowest, allBuilt, upgradesOpen,
  UPGRADES, UPGRADE_IDS, DOCK_PHASE, WALK_PAUSE, DISTRICT_PAUSE, CALM_TIME,
} from './sim/economy';
import type { Sim, Ev, UpgradeId } from './sim/economy';
import { BUILDINGS, DISTRICTS, DISTRICT_ENDS, BOATS } from './sim/content';
import { PLATE, dims } from './sim/pieces';

export interface Tut {
  tap?: boolean;
  empty?: boolean;
  ups?: boolean;
  crate?: boolean;
  fest?: boolean;
}

export interface Stats {
  seconds: number;
  snapped: number;
  taps: number;
  delivered: number;
  helpers: number;
  boats: number;
}

const DIST_OF = BUILDINGS.map((B) => DISTRICTS.findIndex((d) => d.id === B.district));

/** Bounding info per building: centre, top, radius. */
const FRAME = BUILDINGS.map((B, b) => {
  const [x0, z0, x1, z1] = BOXES[b];
  let top = 0, bot = Infinity;
  for (const p of B.pieces) {
    top = Math.max(top, p.y + dims(p).h);
    bot = Math.min(bot, p.y);
  }
  const y0 = Math.max(0, (B.base + bot) * PLATE), y1 = (B.base + top) * PLATE;
  const r = Math.max(Math.hypot(x1 - x0, z1 - z0) / 2, (y1 - y0) * 0.62) + 2.5;
  return { c: new THREE.Vector3((x0 + x1) / 2, y0 + (y1 - y0) * 0.38, (z0 + z1) / 2), r, top: y1 };
});

const BOAT_NAMES: Record<string, string> = { dinghy: 'A dinghy', trawler: 'A trawler', barge: 'A brick barge', ferry: 'The big ferry' };

export class Game {
  readonly world: World;
  readonly bricks: Bricks;
  readonly town: Town;
  readonly actors: Actors;
  readonly fx: Fx;
  readonly hud: Hud;
  sim: Sim;
  tut: Tut = {};
  playing = false;
  /** On the title screen: the camera drifts around the harbor. */
  attract = true;
  private time = 0;
  private acc = 0;
  private shownB = -1;
  private celebrate: { b: number; t: number; district: boolean; end: boolean } | null = null;
  private moodT = 0;
  private lit = 0;
  private availKey = '';
  private combo = 0;
  private lastTap = 0;
  private emptyT = 0;
  private hintFor: string | null = null;
  private hintT = 0;
  private fireT = 0;
  private endT = -1;
  private hold: { id: number; x: number; y: number; t: number; next: number } | null = null;
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t0: number; moved: boolean }>();
  private pinch = 0;
  private ray = new THREE.Raycaster();
  private lastSave = 0;
  private hiddenAt = 0;
  private raf = 0;
  private lastFrame = 0;
  private ended = false;
  /** Seconds played (for the end card). */
  play = 0;
  onSave: () => void = () => {};
  onEnd: (s: Stats) => void = () => {};
  onMenu: () => void = () => {};

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly overlay: HTMLElement,
    readonly assets: Assets,
    readonly audio: GameAudio,
    lowPower: boolean,
  ) {
    this.world = new World(canvas, lowPower);
    this.bricks = new Bricks(assets);
    this.world.scene.add(this.bricks.group);
    this.town = new Town(assets, this.world);
    this.world.scene.add(this.town.group);
    this.actors = new Actors(assets, this.world, (b) => this.town.rubbleSpot(b), softPoints(0xffffff));
    this.actors.onScreen = (p) => {
      const v = p.clone().project(this.world.camera);
      return v.z < 1 && Math.abs(v.x) < 0.75 && v.y > -0.5 && v.y < 0.45;
    };
    this.world.scene.add(this.actors.group);
    const fxGeo = assets.merged('b2');
    fxGeo.deleteAttribute('color');
    this.fx = new Fx(fxGeo, this.bricks.mats.inst);
    this.world.scene.add(this.fx.group);
    this.bricks.onLand = (p, b, i) => this.landed(p, b, i);
    this.hud = new Hud(overlay, {
      buy: (u) => this.buy(u),
      menu: () => this.onMenu(),
      light: () => this.lightUp(),
    });
    this.hud.visible = false;
    this.sim = freshSim(Date.now() % 100000);
    this.bindInput();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.hiddenAt = Date.now();
        this.onSave();
      } else if (this.hiddenAt) {
        const away = (Date.now() - this.hiddenAt) / 1000;
        this.hiddenAt = 0;
        this.welcomeBack(away);
      }
    });
  }

  // ---------- setup ----------

  /** Show a saved (or new) harbor. */
  load(sim: Sim | null, tut: Tut, play: number) {
    this.sim = sim ?? freshSim((Date.now() % 100000) + 1);
    this.tut = tut;
    this.play = play;
    this.actors.reset();
    this.bricks.reset(this.sim.b, this.sim.placed);
    this.shownB = this.sim.b;
    this.celebrate = null;
    this.availKey = '';
    this.ended = false;
    this.endT = -1;
    this.lit = this.sim.lit ? 1 : 0;
    this.moodT = this.moodTarget();
    this.world.setMood(this.moodT);
    this.focusBuilding(Math.min(this.sim.b, BUILDINGS.length - 1), true);
    if (this.sim.lit) this.focusWide();
    this.world.settle();
    this.hud.showLight(allBuilt(this.sim) && !this.sim.lit);
  }

  welcomeBack(seconds: number) {
    if (!this.playing) return;
    const n = offline(this.sim, seconds);
    if (n > 0) {
      this.hud.toast(`While you were away, the boats brought ${n} bricks`, 'boat', 4200);
      this.audio.play('coins');
    }
  }

  start() {
    this.playing = true;
    this.attract = false;
    this.hud.visible = true;
    this.canvas.focus?.();
    if (!this.sim.lit && !allBuilt(this.sim)) this.focusBuilding(this.sim.b);
  }

  stop() {
    this.playing = false;
    this.attract = true;
    this.hud.visible = false;
    this.hud.hint(null);
    this.hud.point(null);
  }

  run() {
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - (this.lastFrame || now)) / 1000);
      this.lastFrame = now;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize(w: number, h: number) {
    this.world.resize(w, h);
    if (this.shownB >= 0 && !this.celebrate) this.focusBuilding(Math.min(this.shownB, BUILDINGS.length - 1));
  }

  // ---------- camera ----------

  private focusBuilding(b: number, district = false) {
    const F = FRAME[Math.min(b, BUILDINGS.length - 1)];
    const portrait = this.world.camera.aspect < 1;
    const dist = Math.max(portrait ? 40 : 32, Math.min(120, this.world.fitDistance(F.r) * (portrait ? 1.05 : 1.2)));
    const D = DISTRICTS[DIST_OF[Math.min(b, BUILDINGS.length - 1)]];
    this.world.focus(F.c, dist, district ? D.yaw : undefined, district ? 0.62 : undefined);
  }

  /** The district from above (after finishing it). */
  private focusDistrict(d: number) {
    const D = DISTRICTS[d];
    const xs = D.land.flatMap((l) => [l[0], l[2]]), zs = D.land.flatMap((l) => [l[1], l[3]]);
    const c = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, 2, (Math.min(...zs) + Math.max(...zs)) / 2);
    const r = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2;
    this.world.focus(c, this.world.fitDistance(r) * 0.85, D.yaw + 0.3, 0.78);
  }

  private focusWide() {
    this.world.focus(new THREE.Vector3(2, 4, -12), this.world.fitDistance(58) * 0.8, 0.15, 0.5);
  }

  // ---------- progress ----------

  private life(): number[] {
    const s = this.sim;
    return DISTRICTS.map((_, d) => {
      const list = BUILDINGS.map((_, i) => i).filter((i) => DIST_OF[i] === d);
      let n = 0;
      for (const i of list) {
        if (i < this.shownB || i < s.b) n += i < s.b ? 1 : 0;
        else if (i === s.b) n += s.placed.length / BUILDINGS[i].pieces.length;
      }
      return n / list.length;
    });
  }

  private moodTarget(): number {
    const s = this.sim;
    if (s.lit) return 5;
    if (allBuilt(s)) return 4;
    const f = s.b + s.placed.length / BUILDINGS[s.b].pieces.length;
    if (f < 1.5) return f / 1.5;
    if (f < 6) return 1 + (f - 1.5) / 4.5;
    if (f < 14) return 2;
    return 2 + Math.min(1, (f - 14) / 6.5);
  }

  // ---------- actions ----------

  private events: Ev[] = [];

  private handle() {
    const s = this.sim;
    for (const e of this.events) {
      switch (e.e) {
        case 'snap': {
          if (e.by < 0) {
            this.bricks.snap(e.b, e.piece, null, e.chain * 0.06);
          } else {
            const from = this.actors.hands(e.by);
            this.bricks.snap(e.b, e.piece, from);
            this.audio.play('hop', { gain: 0.25, rate: 1.1 + Math.random() * 0.3, minGapMs: 140 });
          }
          break;
        }
        case 'deliver': {
          const p = this.actors.boatPos(e.boat);
          if (p) {
            const sc = this.project(p);
            if (sc) this.hud.float(`+${e.n}`, sc.x, sc.y, 'gold');
            const to = this.actors.siteCenter().add(new THREE.Vector3(0, 1, 0));
            const n = Math.min(6, e.n);
            for (let i = 0; i < n; i++) this.fx.fly(p, to.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3)), [2, 4, 6, 8, 0, 7][i % 6], i * 0.07);
          }
          this.audio.play('coins', { rate: 0.9 + Math.random() * 0.2, minGapMs: 120 });
          this.audio.play('horn', { gain: 0.8, rate: 0.95 + Math.random() * 0.15, minGapMs: 6000 });
          break;
        }
        case 'complete': {
          const B = BUILDINGS[e.b];
          const end = e.b === BUILDINGS.length - 1;
          const district = DISTRICT_ENDS.includes(e.b);
          this.celebrate = { b: e.b, t: 0, district, end };
          this.bricks.celebrate(e.b);
          const top = FRAME[e.b].c.clone().setY(FRAME[e.b].top + 1);
          this.fx.sparkle(top, 40, 6);
          this.fx.confettiBurst(top, district ? 160 : 70);
          this.world.shake = 0.6;
          this.audio.play(district ? 'district' : 'built');
          const r = B.reward;
          const gifts: string[] = [];
          if (r.boat) gifts.push(`${BOAT_NAMES[r.boat]} joins the fleet`);
          if (r.helpers) gifts.push(`+${r.helpers} helper`);
          if (r.gift) gifts.push(r.gift);
          if (!district) this.hud.banner(`${B.name} restored!`, gifts.join(' · '));
          if (r.boat) window.setTimeout(() => this.audio.play('horn'), 900);
          if (r.helpers || r.gift) window.setTimeout(() => this.audio.play('bloom'), 1200);
          this.onSave();
          break;
        }
        case 'district': {
          const D = DISTRICTS[e.d];
          const next = DISTRICTS[e.d + 1];
          const B = BUILDINGS[DISTRICT_ENDS[e.d]];
          const r = B.reward;
          const gift = r.boat ? `${BOAT_NAMES[r.boat]} joins the fleet` : r.helpers ? `+${r.helpers} helper` : r.gift ?? '';
          this.hud.banner(`${D.name} is back!`, next ? `${gift ? gift + ' · ' : ''}Next: ${next.name}` : 'Every street is bright again', true);
          break;
        }
        case 'allbuilt':
          break;
        case 'crate':
          if (e.on) {
            this.audio.play('pop', { rate: 0.8 });
            if (!this.tut.crate) this.say('crate', 'A crate of bricks is drifting by. Tap it!');
          } else if (e.got) {
            const p = this.actors.crateScreen() ?? this.actors.siteCenter();
            const sc = this.project(p);
            if (sc) this.hud.float(`+${e.got}`, sc.x, sc.y, 'gold');
            this.fx.sparkle(p, 20, 3);
            this.audio.play('splash');
            this.audio.play('coins', { rate: 1.2 });
            this.tut.crate = true;
            this.clearSay('crate');
          }
          break;
        case 'fest':
          if (e.on) {
            this.audio.play('horn', { rate: 1.15 });
            if (!this.tut.fest) this.say('fest', 'The festival boat! Tap it for calm seas.');
            else this.hud.toast('The festival boat is passing!', 'flag');
          } else if (e.got) {
            const p = this.actors.festScreen();
            if (p) this.fx.confettiBurst(p.clone().setY(p.y + 2), 120, 11);
            this.tut.fest = true;
            this.clearSay('fest');
          }
          break;
        case 'calm':
          if (e.on) {
            this.audio.play('calm');
            this.hud.banner('Calm seas!', `Boats sail twice as fast for ${CALM_TIME} seconds`);
          } else this.hud.toast('The sea is back to normal', 'boat');
          break;
        case 'empty':
          this.audio.play('empty', { minGapMs: 500, gain: 0.6 });
          if (performance.now() - this.emptyT > 4000) {
            this.emptyT = performance.now();
            // Only suggest tapping a boat when one is sailing in where the player can see it.
            const seen = s.boats.some((b, i) => {
              if (b.hu || b.ph >= DOCK_PHASE - 0.02) return false;
              const at = this.actors.boatScreen(i);
              const p = at && this.project(at);
              return !!p && p.x > 20 && p.y > 20 && p.x < this.canvas.clientWidth - 20 && p.y < this.canvas.clientHeight - 20;
            });
            const docked = s.boats.some((b) => b.ph >= DOCK_PHASE - 0.02);
            if (!this.tut.empty && seen) this.say('empty', 'Out of bricks! Boats bring more. Tap a boat to hurry it.');
            else
              this.hud.toast(
                seen ? 'Out of bricks. Tap a boat to hurry it!' : docked ? 'Out of bricks. A boat is unloading!' : s.boats.length ? 'Out of bricks. The next boat is on its way.' : 'Out of bricks. Your helper keeps salvaging.',
                'boat',
                2000,
              );
          }
          break;
        case 'buy':
          this.audio.play('upgrade', { gain: 0.8 });
          this.hud.flashUpgrade(e.u);
          this.hud.toast(`${UPGRADES[e.u].name} upgraded!`, e.u === 'snap' ? 'snap' : e.u === 'help' ? 'helper' : 'cargo', 1800);
          this.onSave();
          break;
      }
    }
    this.events.length = 0;
  }

  private landed(p: THREE.Vector3, b: number, i: number) {
    this.fx.land(p, false);
    void b;
    void i;
  }

  private snapAt(target: number) {
    const s = this.sim;
    if (!this.playing || s.pause > 0 || allBuilt(s) || this.shownB !== s.b) return;
    const now = performance.now();
    this.combo = now - this.lastTap < 650 ? this.combo + 1 : 0;
    this.lastTap = now;
    const n = tap(s, target, this.events);
    if (n > 0) {
      this.audio.play('snap', { rate: 1 + Math.min(14, this.combo) * 0.035, minGapMs: 30 });
      if (n > 1) window.setTimeout(() => this.audio.play('snap', { rate: 1.25 + Math.min(14, this.combo) * 0.035, gain: 0.7, minGapMs: 0 }), 70);
      if (s.taps >= 5 && !this.tut.tap) {
        this.tut.tap = true;
        this.clearSay('tap');
      }
    }
    this.handle();
  }

  buy(u: UpgradeId) {
    if (!this.playing) return;
    if (!upgradesOpen(this.sim)) {
      this.hud.toast('Upgrades open once the Jetty is built', 'lock', 2000);
      return;
    }
    if (!buy(this.sim, u, this.events)) {
      this.audio.play('empty', { gain: 0.5, minGapMs: 300 });
      this.hud.toast('Not enough bricks yet', 'brick', 1500);
    }
    this.handle();
  }

  private hurryBoat(i: number) {
    if (hurry(this.sim, i)) {
      this.actors.hurried(i);
      this.audio.play('horn', { rate: 1.1 + Math.random() * 0.15, gain: 0.7, minGapMs: 300 });
      this.audio.play('splash', { gain: 0.4, rate: 1.3, minGapMs: 200 });
      const p = this.actors.boatPos(i);
      const sc = p && this.project(p);
      if (sc) this.hud.float('Full steam!', sc.x, sc.y, 'blue');
      if (this.hintFor === 'empty') this.clearSay('empty');
      this.tut.empty = true;
      return true;
    }
    return false;
  }

  lightUp() {
    if (!light(this.sim)) return;
    this.hud.showLight(false);
    this.hintFor = null;
    this.hud.hint(null);
    this.hud.point(null);
    this.audio.play('lighthouse');
    this.world.shake = 0.5;
    this.fx.sparkle(this.town.lampPos, 60, 8, 0xffe9a0);
    this.endT = 0;
    this.onSave();
  }

  // ---------- hints ----------

  private say(id: string, text: string) {
    this.hintFor = id;
    this.hintT = 0;
    this.hud.hint(text);
  }

  private clearSay(id: string) {
    if (this.hintFor !== id) return;
    this.hintFor = null;
    this.hud.hint(null);
    this.hud.point(null);
  }

  private updateHints(dt: number) {
    const s = this.sim;
    this.hintT += dt;
    if (!this.playing) return;
    if (!this.tut.tap && !this.hintFor && s.b === 0 && this.shownB === 0) this.say('tap', 'Tap the glowing bricks to snap them into place!');
    if (!this.tut.ups && upgradesOpen(s) && !this.hintFor && !this.celebrate) {
      this.tut.ups = true;
      this.say('ups', 'Upgrades are open! Spend bricks to snap more per tap, speed up helpers, or fill boats fuller.');
    }
    let at: THREE.Vector3 | null = null;
    let el: Element | null = null;
    switch (this.hintFor) {
      case 'tap': {
        const i = lowest(s);
        if (i >= 0 && this.shownB === s.b) at = this.bricks.center(s.b, i);
        break;
      }
      case 'empty': {
        const ib = s.boats.findIndex((b) => !b.hu && b.ph < DOCK_PHASE - 0.03 && b.ph > 0.05);
        if (ib >= 0) at = this.actors.boatPos(ib);
        if (this.hintT > 12) this.clearSay('empty');
        break;
      }
      case 'ups':
        el = document.querySelector('.upbar .up.can') ?? null;
        if (this.hintT > 7) this.clearSay('ups');
        break;
      case 'crate':
        at = this.actors.crateScreen();
        if (!s.crate) this.clearSay('crate');
        break;
      case 'fest':
        at = this.actors.festScreen();
        if (!s.fest) this.clearSay('fest');
        break;
    }
    if (at) {
      const p = this.project(at);
      this.hud.point(p ? p.x : null, p ? p.y : 0);
    } else if (el) {
      const r = el.getBoundingClientRect();
      const o = this.overlay.getBoundingClientRect();
      this.hud.point(r.left + r.width / 2 - o.left, r.top - o.top + 6);
    } else this.hud.point(null);
  }

  // ---------- input ----------

  /** World point to overlay CSS pixels (null if behind the camera). */
  project(p: THREE.Vector3): { x: number; y: number } | null {
    const v = p.clone().project(this.world.camera);
    if (v.z > 1) return null;
    const r = this.canvas.getBoundingClientRect();
    return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
  }

  private near(p: THREE.Vector3 | null, x: number, y: number, r: number): number {
    if (!p) return Infinity;
    const q = this.project(p);
    if (!q) return Infinity;
    const d = Math.hypot(q.x - x, q.y - y);
    return d <= r ? d : Infinity;
  }

  /** A tap or click at canvas CSS pixels. */
  tapAt(x: number, y: number, fromHold = false) {
    const s = this.sim;
    if (!this.playing) return;
    const R = Math.max(46, Math.min(70, this.canvas.clientWidth * 0.09));
    if (!fromHold) {
      if (this.near(this.actors.festScreen(), x, y, R * 1.3) < Infinity && callFestival(s, this.events)) {
        this.handle();
        return;
      }
      if (this.near(this.actors.crateScreen(), x, y, R * 1.2) < Infinity && grabCrate(s, this.events)) {
        this.handle();
        return;
      }
      let best = -1, bd = Infinity;
      s.boats.forEach((b, i) => {
        if (b.hu || b.ph >= DOCK_PHASE - 0.02) return;
        const d = this.near(this.actors.boatScreen(i), x, y, R);
        if (d < bd) {
          bd = d;
          best = i;
        }
      });
      if (best >= 0 && this.hurryBoat(best)) return;
    }
    if (allBuilt(s) || this.shownB !== s.b) return;
    // The blueprint: the ghost under the finger, else the nearest glowing piece.
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2((x / r.width) * 2 - 1, -(y / r.height) * 2 + 1), this.world.camera);
    const hit = this.bricks.pick(this.ray);
    const av = available(s);
    let target = -1;
    if (hit && av.includes(hit.piece)) target = hit.piece;
    else {
      let bd = Infinity;
      for (const i of av) {
        const d = this.near(this.bricks.center(s.b, i), x, y, 9999);
        if (d < bd) {
          bd = d;
          target = i;
        }
      }
      // Taps far from the building do nothing (so camera drags stay safe).
      const F = FRAME[s.b];
      const c = this.project(F.c);
      const edge = this.project(F.c.clone().add(this.world.camera.up.clone().multiplyScalar(F.r)));
      const rad = c && edge ? Math.hypot(edge.x - c.x, edge.y - c.y) : 200;
      if (!hit && (!c || Math.hypot(c.x - x, c.y - y) > rad * 1.25 + 40)) target = -2;
    }
    if (target === -2) return;
    if (!fromHold) this.ping(x, y);
    this.snapAt(target);
  }

  private ping(x: number, y: number) {
    const p = h('div.ping');
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    this.overlay.append(p);
    window.setTimeout(() => p.remove(), 500);
  }

  private bindInput() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    const pos = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    c.addEventListener('pointerdown', (e) => {
      const p = pos(e);
      c.setPointerCapture?.(e.pointerId);
      this.pointers.set(e.pointerId, { x: p.x, y: p.y, sx: p.x, sy: p.y, t0: performance.now(), moved: false });
      if (this.pointers.size === 1) this.hold = { id: e.pointerId, x: p.x, y: p.y, t: 0, next: 0.38 };
      else {
        this.hold = null;
        const [a, b] = [...this.pointers.values()];
        this.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    c.addEventListener('pointermove', (e) => {
      const q = this.pointers.get(e.pointerId);
      if (!q) return;
      const p = pos(e);
      const dx = p.x - q.x, dy = p.y - q.y;
      q.x = p.x;
      q.y = p.y;
      if (Math.hypot(p.x - q.sx, p.y - q.sy) > 10) {
        q.moved = true;
        if (this.hold?.id === e.pointerId) this.hold = null;
      }
      if (this.pointers.size === 1 && q.moved) this.world.orbit(dx, dy);
      else if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch > 0) this.world.zoomBy(this.pinch / d);
        this.pinch = d;
      }
    });
    const up = (e: PointerEvent) => {
      const q = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (this.hold?.id === e.pointerId) {
        const held = this.hold.t > 0.38;
        this.hold = null;
        if (held) return;
      }
      if (q && !q.moved && e.type === 'pointerup' && this.pointers.size === 0 && performance.now() - q.t0 < 700) this.tapAt(q.x, q.y);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('wheel', (e) => this.world.zoomBy(e.deltaY > 0 ? 1.08 : 1 / 1.08), { passive: true });
    window.addEventListener('keydown', (e) => {
      if (!this.playing || e.repeat && !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' ', 'Enter'].includes(e.key)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'BUTTON' || t.tagName === 'A') && (e.key === ' ' || e.key === 'Enter')) return;
      const s = this.sim;
      switch (e.key) {
        case ' ':
        case 'Enter':
          if (allBuilt(s) && !s.lit) this.lightUp();
          else this.snapAt(-1);
          break;
        case '1':
        case '2':
        case '3':
          this.buy(UPGRADE_IDS[Number(e.key) - 1]);
          break;
        case 'b':
        case 'B': {
          const i = s.boats.findIndex((b) => !b.hu && b.ph < DOCK_PHASE - 0.02);
          if (i >= 0) this.hurryBoat(i);
          break;
        }
        case 'c':
        case 'C':
          grabCrate(s, this.events);
          this.handle();
          break;
        case 'f':
        case 'F':
          callFestival(s, this.events);
          this.handle();
          break;
        case 'l':
        case 'L':
          this.lightUp();
          break;
        case 'ArrowLeft':
          this.world.orbit(-40, 0);
          break;
        case 'ArrowRight':
          this.world.orbit(40, 0);
          break;
        case 'ArrowUp':
          this.world.orbit(0, 30);
          break;
        case 'ArrowDown':
          this.world.orbit(0, -30);
          break;
        case '+':
        case '=':
          this.world.zoomBy(1 / 1.12);
          break;
        case '-':
        case '_':
          this.world.zoomBy(1.12);
          break;
        case 'Escape':
          this.onMenu();
          break;
      }
    });
  }

  // ---------- frame ----------

  private frame(dt: number) {
    this.time += dt;
    const s = this.sim;
    if (this.playing) {
      this.play += dt;
      // Fixed steps keep the sim the same as the scripted checks.
      this.acc += dt;
      while (this.acc >= 0.05) {
        this.acc -= 0.05;
        step(s, 0.05, this.events);
      }
      this.handle();
      // Hold to keep snapping.
      if (this.hold) {
        this.hold.t += dt;
        if (this.hold.t >= this.hold.next) {
          this.hold.next += 0.16;
          this.tapAt(this.hold.x, this.hold.y, true);
        }
      }
      if (performance.now() - this.lastSave > 4000) {
        this.lastSave = performance.now();
        this.onSave();
      }
    } else if (this.attract) {
      // On the title: a slow look around the harbor.
      this.world.goal.yaw += dt * 0.05;
    }

    // Celebrations, then the next blueprint.
    if (this.celebrate) {
      const c = this.celebrate;
      c.t += dt;
      if (c.t < 0.05) this.focusBuilding(c.b);
      const wait = c.end ? 2.6 : c.district ? DISTRICT_PAUSE - 1.6 : WALK_PAUSE - 1.0;
      if (c.district && !c.end && c.t > 1.4 && c.t < 1.4 + dt * 1.5) this.focusDistrict(DIST_OF[c.b]);
      if (c.t >= wait) {
        this.celebrate = null;
        if (c.end) {
          this.hud.showLight(true);
          this.say('light', 'Every building is back. Light the lighthouse!');
          this.focusBuilding(BUILDINGS.length - 1);
          this.world.goal.dist *= 1.15;
        } else {
          this.shownB = s.b;
          this.bricks.setActive(s.b);
          this.availKey = '';
          this.focusBuilding(s.b, c.district);
        }
      }
    } else if (this.shownB !== s.b && !allBuilt(s)) {
      this.shownB = s.b;
      this.bricks.setActive(s.b);
      this.availKey = '';
    }

    // Glowing pieces.
    if (this.shownB === s.b && !allBuilt(s)) {
      const key = `${s.b}:${s.placed.length}`;
      if (key !== this.availKey) {
        this.availKey = key;
        this.bricks.setAvailable(available(s));
      }
    }

    // Mood and life.
    const mt = this.moodTarget();
    this.moodT += (mt - this.moodT) * Math.min(1, dt * (s.lit ? 0.6 : 0.35));
    if (Math.abs(mt - this.moodT) < 0.002) this.moodT = mt;
    this.world.setMood(this.moodT);
    const night = this.world.mood.night;
    (this.bricks.mats.glass as THREE.MeshStandardMaterial).emissiveIntensity = night * 1.1;
    (this.bricks.mats.lamp as THREE.MeshStandardMaterial).emissiveIntensity = 0.15 + this.lit * 4;
    (this.bricks.mats.lglass as THREE.MeshStandardMaterial).emissiveIntensity = this.lit * 1.5;
    const wu = this.world.waterU.uCalm;
    wu.value += ((s.calm > 0 ? 1 : 0) - wu.value) * Math.min(1, dt * 2);
    this.audio.setRain(this.playing ? this.world.mood.rain : this.world.mood.rain * 0.5);
    const life = this.life();
    this.world.setLife(life.map((l) => 0.15 + 0.85 * l));
    if (s.lit) this.lit = Math.min(1, this.lit + dt * 0.5);
    this.town.lit = this.lit;

    // The ending: fireworks over the harbor, then the end card.
    if (this.endT >= 0) {
      this.endT += dt;
      if (this.endT > 1.2 && this.endT < 2) this.focusWide();
      this.fireT -= dt;
      if (this.endT > 2 && this.fireT <= 0) {
        this.fireT = this.endT < 25 ? 0.35 + Math.random() * 0.6 : 2 + Math.random() * 4;
        const p = new THREE.Vector3(-20 + Math.random() * 50, 22 + Math.random() * 12, -40 + Math.random() * 50);
        this.fx.firework(p);
        this.audio.boom();
      }
      if (this.endT > 8 && !this.ended) {
        this.ended = true;
        this.onEnd({ seconds: this.play, snapped: s.snapped, taps: s.taps, delivered: s.delivered, helpers: s.helpers, boats: s.boats.length });
      }
    }

    const done = Math.min(s.b, this.shownB < 0 ? s.b : Math.max(this.shownB, 0));
    const lookoutDone = s.b > BUILDINGS.findIndex((B) => B.id === 'lookout');
    this.world.update(dt, this.time);
    this.bricks.update(dt, this.time, this.world.camera.position);
    this.town.update(dt, this.time, life, s.b, night);
    this.actors.update(dt, this.time, s, {
      done,
      life,
      gulls: Math.min(10, 3 + Math.floor(done / 4) + (lookoutDone ? 4 : 0)),
      focus: this.world.target,
      yaw: this.world.yaw,
      cam: this.world.camera.position,
    });
    this.fx.update(dt);
    this.updateHints(dt);
    this.hud.update(s, s.stock);
    this.world.render();
  }

  stats(): Stats {
    const s = this.sim;
    return { seconds: this.play, snapped: s.snapped, taps: s.taps, delivered: s.delivered, helpers: s.helpers, boats: s.boats.length };
  }
}

export { BOATS };
