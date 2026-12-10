import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { App } from '../app';
import type { Engine } from './engine';
import { Build, PLACE_ERROR_TEXT, decodeParts, placementOrder } from '../sim/build';
import { buildGeom, surfaceAt, type CourseGeom } from '../sim/geom';
import { Run, lowestPoint } from '../sim/run';
import { PARTS, PHYS } from '../sim/parts';
import { PART_ORDER, type Course, type FailReason, type PartKind, type Placed } from '../sim/types';
import { CourseView, STYLES } from '../render/courseView';
import { CartView } from '../render/cartView';
import { guessDevice } from '@core/device';
import { h, clear, button } from '../ui/dom';
import { icon } from '../ui/icons';
import { DAILY_AFTER, MAX_HINTS, todayKey } from '../progress';
import { profileSvg } from '../ui/profile';

export type State = 'intro' | 'build' | 'run' | 'result';

/** The tutorial course. */
const COURSE_ONE = '1-1';
/** Fast-forward multiplier. */
const FAST = 3;
/** Extra speed on calm, flat track. */
const CRUISE = 1.8;
/** Extra speed while a stopped cart waits for its "stuck" verdict. */
const STALL = 3;
/** Out of hints: this many runs on one visit earn a free hint. */
const FREE_HINT_TRIES = 3;

const FAIL_TITLE: Record<FailReason, string> = {
  spilled: 'Splash! Too much water spilled',
  fell: 'Plop! Into the pond',
  tipped: 'Whoops! The cart tipped over',
  stuck: 'Stuck! The cart ran out of push',
  floated: 'Up, up and away! Too many balloons',
  bonked: 'Bonk! Too tall for the tunnel',
};

/** Water left as a whole percent, rounded down so a miss never reads as the target. */
const waterPct = (w: number) => Math.floor(w * 100 + 1e-6);

const LAST_WORD: Record<FailReason, string> = {
  spilled: 'spilled',
  fell: 'fell in the pond',
  tipped: 'tipped over',
  stuck: 'got stuck',
  floated: 'floated away',
  bonked: 'hit the tunnel',
};

const FAIL_TIP: Record<FailReason, string> = {
  spilled: 'Keep the bowl low, spread the wheels out, or add a spring under the holder.',
  fell: 'The cart needs more speed or a softer landing to clear the gap.',
  tipped: 'A longer, lower cart is harder to tip.',
  stuck: 'Bricks touching the track drag. Try big wheels on rocks, or a fan for hills.',
  floated: 'Use fewer balloons, or add bricks to weigh the cart down.',
  bonked: 'Build lower: no spring and nothing stacked above the bowl holder.',
};

/** One open course: intro fly-over, build, run, result. */
export class Session {
  state: State = 'intro';
  readonly build: Build;
  readonly geom: CourseGeom;
  readonly view: CourseView;
  cart: CartView;
  run: Run | null = null;
  result: { delivered: boolean; reason: FailReason | null; water: number; stars: number; newStars: number } | null = null;
  selected: PartKind | null = null;
  paused = false;
  /** A result that came due while paused; Resume shows it. */
  private pendingResult: boolean | null = null;
  speed = 1;
  hintUsed = false;
  tries = 0;
  /** Runs on this visit since the last hint; out of hints, FREE_HINT_TRIES of them earn one. */
  private triesSinceHint = 0;
  private root: HTMLElement;
  private slotsEl: HTMLElement;
  private trayEl: HTMLElement;
  private actionsEl: HTMLElement;
  private tipEl: HTMLElement;
  private topEl: HTMLElement;
  private meterEl: HTMLElement;
  private profileEl: HTMLElement;
  private coachEl: HTMLElement;
  private coachFor: HTMLElement | null = null;
  private runHasSpring = false;
  private leapCam: { x: number; y: number; d: number } | null = null;
  private slotBtns: HTMLButtonElement[] = [];
  private cam = { x: 0, y: 0, d: 20, tx: 0, ty: 0, td: 20 };
  private introT = 0;
  /** Cells flashed red after Go finds loose parts. */
  private loose = new Set<string>();
  /** Cells whose parts came off with a removed brick; marked until the next edit. */
  private dropped = new Set<string>();
  /** The cell under the mouse, for the "these come off too" preview. */
  private hoverCell: { c: number; r: number } | null = null;
  /** Kit parts the player meets here for the first time without a course that introduces them (a Daily can). */
  private unmet: PartKind[] = [];
  /** The previous run on this visit, shown while editing. */
  /** The try before this one on this visit, for the result's comparison line. */
  private prevTry: { water: number; reason: FailReason | null } | null = null;
  private lastTry: { water: number; reason: FailReason | null; stopX: number; spillX: number | null; scraped: Set<string> } | null = null;
  /** Earlier builds on this visit, for Undo. */
  private undoStack: string[] = [];
  /** Skip pressed: simulate the rest of this run at once. */
  private skipping = false;
  /** Fly-over length: short the first time, shorter on a return visit. */
  private introLen = 1.3;
  /** Automatic speed-up on calm, flat track (1 = normal). */
  private cruise = 1;
  private acc = 0;
  private afterT = 0;
  private finale: ((dt: number) => boolean) | null = null;
  private lastRoll = 0;
  private lastSlosh = 0;
  private disposed = false;
  private animator = (dt: number) => this.tick(dt);
  private offResize: () => void;

  constructor(
    private app: App,
    private engine: Engine,
    readonly course: Course,
    readonly daily: boolean,
  ) {
    this.geom = buildGeom(course);
    // Resume the saved cart, re-placed by the rules (an invalid save starts empty).
    this.build = new Build(course);
    const order = placementOrder(course, decodeParts(app.progress.course(course.id).build));
    for (const p of order ?? []) this.build.place(p.kind, p.c, p.r);
    this.view = new CourseView(course, this.geom, engine.assets, engine.stage.quality === 'low');
    engine.stage.scene.add(this.view.group);
    engine.fx.floorAt = (x) => surfaceAt(this.geom, x);
    this.cart = this.makeCart();

    this.root = h('div.session');
    this.root.classList.add(`w-${course.world}`);
    this.topEl = h('div.topbar');
    this.profileEl = h('div.profile');
    this.slotsEl = h('div.slots');
    this.tipEl = h('div.tipline', { role: 'note' });
    this.trayEl = h('div.tray', { role: 'toolbar', 'aria-label': 'Parts' });
    this.actionsEl = h('div.actions');
    this.meterEl = h('div.meter', { 'aria-hidden': 'true' });
    this.coachEl = h('div.coach');
    this.root.append(this.slotsEl, this.topEl, this.profileEl, this.meterEl, this.tipEl, this.trayEl, this.actionsEl, this.coachEl);
    app.screenEl.append(this.root);
    this.offResize = app.onResize(() => this.layoutSlots());
    this.onKey = this.onKey.bind(this);
    window.addEventListener('keydown', this.onKey);
  }

  // ---------- lifecycle ----------

  start() {
    this.renderTop();
    this.profileEl.append(profileSvg(this.geom, this.course));
    this.setState('intro');
    this.introT = 0;
    const seen = this.app.progress.d.courses[this.course.id];
    this.introLen = seen && (seen.tries > 0 || seen.stars) ? 0.6 : 1.3;
    this.unmet = this.kitKinds().filter((k) => k !== this.course.newPart && !this.app.progress.d.seenParts.includes(k));
    this.speed = this.app.progress.d.fast ? FAST : 1;
    const st = STYLES[this.course.world];
    this.engine.setBackdrop(st);
    const g = this.geom;
    this.engine.setParallaxMid((g.gridX + g.finishX) / 2);
    this.cam.x = this.cam.tx = g.finishX;
    this.cam.y = this.cam.ty = (surfaceAt(g, g.finishX) ?? 0) + 1.5;
    this.cam.d = this.cam.td = 22;
    this.engine.stage.add(this.animator);
    // Skip the fly-over with a tap anywhere.
    this.root.addEventListener('pointerdown', this.skipIntro, { once: true });
    this.app.stageEl.addEventListener('pointerdown', this.skipIntro, { once: true });
    void this.engine.physics();
  }

  private skipIntro = () => {
    if (this.state === 'intro') this.introT = 99;
  };

  destroy() {
    this.disposed = true;
    this.engine.stage.remove(this.animator);
    this.offResize();
    window.removeEventListener('keydown', this.onKey);
    // The stage outlives the session: a listener left on it would keep this
    // whole session (cart, course view, DOM) alive until the next canvas tap.
    this.app.stageEl.removeEventListener('pointerdown', this.skipIntro);
    this.run?.dispose();
    this.pendingResult = null;
    this.run = null;
    this.cart.dispose();
    this.view.dispose();
    this.engine.fx.clear();
    this.root.remove();
    this.app.closeModal();
  }

  private setState(s: State) {
    this.state = s;
    this.root.dataset.state = s;
    this.app.root.dataset.state = s;
    this.renderTray();
    this.renderActions();
    this.renderTip();
    this.renderMeter();
    this.layoutSlots();
    this.updateCoach();
  }

  // ---------- cart ----------

  private makeCart(): CartView {
    const cv = new CartView(this.engine.assets, this.build.parts);
    this.engine.stage.scene.add(cv.group);
    cv.placeStatic(this.restOrigin());
    return cv;
  }

  /** Grid corner while building: row 0 sits on the deck (big wheels lift it).
   *  At Go the physics spawn drops the cart onto its lowest part. */
  restOrigin() {
    const low = this.build.parts.length ? lowestPoint(this.build.parts) : 0;
    return { x: this.geom.gridX, y: this.geom.gridY - Math.min(0, low) + 0.01 };
  }

  private refreshCart() {
    this.cart.dispose();
    this.cart = this.makeCart();
    this.app.progress.store.update((d) => {
      const cs = (d.courses[this.course.id] ??= { stars: 0, best: 0, build: '', tries: 0 });
      cs.build = this.build.encode();
    });
  }

  // ---------- keyboard ----------

  /** Keyboard cursor over the build grid (null until an arrow key is used). */
  cursor: { c: number; r: number } | null = null;

  /**
   * Keyboard play: 1-9 pick a part, arrows move the cursor, Space or Enter
   * places or removes, Z undoes, G runs the cart, E edits, F fast-forwards, S skips to the result, H hint,
   * P pause. Escape is left to the browser (it leaves fullscreen).
   */
  private onKey(e: KeyboardEvent) {
    const app = this.app;
    if (this.disposed || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (app.modalOpen) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (this.state === 'intro') {
      this.introT = 99;
      return;
    }
    if (k === 'p' && (this.state === 'build' || this.state === 'run')) return this.pause();
    if (this.state === 'build') {
      const kinds = this.kitKinds();
      const n = Number(k);
      if (n >= 1 && n <= kinds.length) {
        const kind = kinds[n - 1];
        if (this.build.left(kind) <= 0) app.audio.play('invalid');
        else {
          this.select(kind);
          app.audio.play('ui_tap');
        }
        return;
      }
      const { cols, rows } = this.course.grid;
      const moves: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      if (moves[k]) {
        if (!this.cursor) this.cursor = this.firstOpenCell();
        else this.cursor = { c: Math.max(0, Math.min(cols - 1, this.cursor.c + moves[k][0])), r: Math.max(0, Math.min(rows - 1, this.cursor.r + moves[k][1])) };
        this.layoutSlots();
        return;
      }
      if (k === 'z' || k === 'u') return this.undo();
      if (k === ' ' || k === 'Enter') {
        if (!this.cursor) {
          this.cursor = this.firstOpenCell();
          this.layoutSlots();
          return;
        }
        this.tapCell(this.cursor.c, this.cursor.r);
        return;
      }
      if ((k === 'Backspace' || k === 'Delete') && this.cursor && this.build.at(this.cursor.c, this.cursor.r)) return this.tapCell(this.cursor.c, this.cursor.r);
      if (k === 'g') return void this.go();
      if (k === 'h') return this.openHint();
      return;
    }
    if (this.state === 'run') {
      if (k === 'e') return this.backToBuild();
      if (k === 'f') return (this.actionsEl.querySelector('[data-id=fast]') as HTMLButtonElement | null)?.click();
      if (k === 's') return (this.actionsEl.querySelector('[data-id=skip]') as HTMLButtonElement | null)?.click();
      return;
    }
  }

  /** Where the keyboard cursor starts: a cell the selected part fits, else the bottom-left. */
  private firstOpenCell(): { c: number; r: number } {
    const { cols, rows } = this.course.grid;
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) if (!this.build.at(c, r) && this.selected && this.build.canPlace(this.selected, c, r) === null) return { c, r };
    return { c: 0, r: 0 };
  }

  // ---------- build interactions ----------

  select(kind: PartKind | null) {
    if (this.state !== 'build') return;
    this.selected = kind;
    this.renderTray();
    this.layoutSlots();
    this.updateCoach();
  }

  tapCell(c: number, r: number) {
    if (this.state !== 'build' || this.paused) return;
    const at = this.build.at(c, r);
    if (at) {
      if (at.fixed) {
        this.app.toast('That part is fixed to the cart.');
        this.app.audio.play('invalid');
        return;
      }
      this.snapshot();
      const gone = this.build.remove(c, r);
      this.app.audio.play('part_pop');
      const n = gone.length - 1;
      if (n > 0) this.app.toast(`${n} loose part${n > 1 ? 's' : ''} came off too (marked red). Undo puts ${n > 1 ? 'them' : 'it'} back.`, 3200);
      if (!this.selected || this.build.left(this.selected) <= 0) this.selected = at.kind;
      this.afterChange();
      if (n > 0) {
        this.dropped = new Set(gone.filter((p) => p.c !== c || p.r !== r).map((p) => `${p.c},${p.r}`));
        this.layoutSlots();
      }
      return;
    }
    if (!this.selected) {
      this.app.audio.play('invalid');
      this.app.toast('Pick a part below first.');
      this.trayEl.classList.remove('nudge');
      void this.trayEl.offsetWidth;
      this.trayEl.classList.add('nudge');
      return;
    }
    const before = this.build.encode();
    const err = this.build.place(this.selected, c, r);
    if (!err) this.snapshot(before);
    if (err) {
      this.app.audio.play('invalid');
      this.app.toast(PLACE_ERROR_TEXT[err]);
      const b = this.slotBtns.find((x) => x.dataset.c === String(c) && x.dataset.r === String(r));
      if (b) {
        b.classList.remove('shake');
        void b.offsetWidth;
        b.classList.add('shake');
      }
      return;
    }
    this.app.audio.play('part_snap', { rate: 0.95 + Math.random() * 0.1 });
    if (this.build.left(this.selected) <= 0) {
      const next = this.kitKinds().find((k) => this.build.left(k) > 0) ?? null;
      this.selected = next;
    }
    this.afterChange();
  }

  /** Remember the cart before an edit (Undo brings it back). */
  private snapshot(code = this.build.encode()) {
    if (this.undoStack[this.undoStack.length - 1] === code) return;
    this.undoStack.push(code);
    if (this.undoStack.length > 40) this.undoStack.shift();
  }

  /** Put the cart back as it was before the last edit. */
  undo() {
    if (this.state !== 'build' || this.paused) return;
    const code = this.undoStack.pop();
    if (code == null) return;
    this.build.clear();
    for (const p of placementOrder(this.course, decodeParts(code)) ?? []) this.build.place(p.kind, p.c, p.r);
    this.app.audio.play('part_snap', { rate: 0.85 });
    if (!this.selected || this.build.left(this.selected) <= 0) this.selected = this.kitKinds().find((kk) => this.build.left(kk) > 0) ?? null;
    this.afterChange();
  }

  clearBuild() {
    if (this.state !== 'build') return;
    if (!this.build.count()) return;
    this.snapshot();
    this.build.clear();
    this.app.audio.play('part_pop');
    this.selected = this.kitKinds().find((k) => this.build.left(k) > 0) ?? null;
    this.afterChange();
  }

  private afterChange() {
    // Red "scraped here" marks are about the cart as it ran; an edit clears them.
    this.lastTry?.scraped.clear();
    this.dropped.clear();
    this.refreshCart();
    this.renderTray();
    this.renderActions();
    this.layoutSlots();
    this.updateCoach();
  }

  kitKinds(): PartKind[] {
    return PART_ORDER.filter((k) => (this.course.kit[k] ?? 0) > 0);
  }

  // ---------- hints ----------

  /** Place the next part of the known working build. */
  applyHint(): boolean {
    const sol = this.course.solution;
    const missing = sol.filter((p) => !this.build.parts.some((q) => q.kind === p.kind && q.c === p.c && q.r === p.r));
    if (!missing.length) return false;
    // Prefer a part that fits now, as far as possible from the player's parts
    // of the same kind ("add the other pair at the far end", not right beside).
    const far = (p: Placed) => Math.min(99, ...this.build.parts.filter((q) => q.kind === p.kind).map((q) => Math.abs(q.c - p.c) + Math.abs(q.r - p.r)));
    const free = missing.filter((p) => !this.build.canPlace(p.kind, p.c, p.r)).sort((a, b) => far(b) - far(a));
    const p = free[0] ?? missing[0];
    const k = sol.indexOf(p);
    this.snapshot();
    for (let tries = 0; tries < 6; tries++) {
      const err = this.build.canPlace(p.kind, p.c, p.r);
      if (!err) break;
      const inSol = (q: Placed) => sol.some((s) => s.kind === q.kind && s.c === q.c && s.r === q.r);
      if (err === 'occupied') this.build.remove(p.c, p.r);
      else if (err === 'none-left') {
        const extra = this.build.parts.find((q) => !q.fixed && q.kind === p.kind && !inSol(q));
        if (extra) this.build.remove(extra.c, extra.r);
      } else if (err === 'wheel-crowd') {
        for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const n = this.build.at(p.c + dc, p.r + dr);
          if (n && !n.fixed && PARTS[n.kind].wheelR && !inSol(n)) this.build.remove(n.c, n.r);
        }
      } else if (err === 'holder-roof') this.build.remove(p.c, p.r + 1);
      else if (err === 'bowl') {
        const hd = this.build.holder();
        if (hd && !hd.fixed) this.build.remove(hd.c, hd.r);
      } else break;
    }
    if (this.build.canPlace(p.kind, p.c, p.r)) {
      // Fall back to the solution prefix from scratch.
      this.build.clear();
      for (const q of sol.slice(0, k + 1)) this.build.place(q.kind, q.c, q.r);
    } else this.build.place(p.kind, p.c, p.r);
    this.hintUsed = true;
    this.triesSinceHint = 0;
    this.selected = this.kitKinds().find((kk) => this.build.left(kk) > 0) ?? null;
    this.afterChange();
    this.app.audio.play('hint');
    const b = this.slotBtns.find((x) => x.dataset.c === String(p.c) && x.dataset.r === String(p.r));
    b?.classList.add('sparkle');
    setTimeout(() => b?.classList.remove('sparkle'), 1400);
    return true;
  }

  openHint() {
    if (this.state !== 'build' && this.state !== 'result') return;
    const app = this.app;
    const d = app.progress.d;
    const allPlaced = this.course.solution.every((p) => this.build.parts.some((q) => q.kind === p.kind && q.c === p.c && q.r === p.r));
    const panel = h('div.panel.hint', { role: 'dialog', 'aria-label': 'Hint' });
    panel.append(h('h2', {}, icon('hint'), ' Hint'));
    const close = () => {
      app.closeModal();
      this.resumeFromModal();
    };
    this.pauseForModal();
    if (allPlaced) {
      panel.append(h('p', {}, 'Your cart already has every part of a working build. Press Go!'));
      panel.append(h('div.row', {}, button('primary', 'OK', close, { 'data-id': 'hint-ok' })));
    } else if (d.hints > 0) {
      panel.append(h('p', {}, 'A hint places one part of a cart that works.'), h('p.small', {}, `You have ${d.hints} of ${MAX_HINTS} hints.`));
      panel.append(
        h(
          'div.row',
          {},
          button('primary', [icon('hint'), ` Use a hint`], () => {
            app.progress.store.update((dd) => void (dd.hints = Math.max(0, dd.hints - 1)), true);
            app.closeModal();
            this.resumeFromModal();
            if (this.state === 'result') this.backToBuild();
            this.applyHint();
            this.renderTop();
          }, { 'data-id': 'hint-use' }),
          button('secondary', 'Not now', close, { 'data-id': 'hint-cancel' }),
        ),
      );
    } else if (this.triesSinceHint >= FREE_HINT_TRIES) {
      panel.append(h('p', {}, 'You are out of hints, but you have tried hard here. This one is free.'));
      panel.append(
        h(
          'div.row',
          {},
          button('primary', [icon('hint'), ' Use a free hint'], () => {
            app.closeModal();
            this.resumeFromModal();
            if (this.state === 'result') this.backToBuild();
            this.applyHint();
            this.renderTop();
          }, { 'data-id': 'hint-free' }),
          button('secondary', 'Not now', close, { 'data-id': 'hint-cancel' }),
        ),
      );
    } else {
      const left = FREE_HINT_TRIES - this.triesSinceHint;
      panel.append(
        h('p', {}, 'You are out of hints.'),
        h('p.small', {}, `Deliver a new course to earn one (up to ${MAX_HINTS}), or run this cart ${left} more time${left === 1 ? '' : 's'} for a free hint.`),
      );
      panel.append(h('div.row', {}, button('primary', 'OK', close, { 'data-id': 'hint-cancel' })));
    }
    app.openModal(panel);
  }

  private modalPaused = false;
  private pauseForModal() {
    this.modalPaused = true;
    this.slotsEl.classList.remove('on');
  }
  private resumeFromModal() {
    this.modalPaused = false;
    this.layoutSlots();
  }

  // ---------- run ----------

  async go() {
    if (this.state !== 'build' || this.paused) return;
    const err = this.build.readyError();
    if (err) {
      this.app.audio.play('invalid');
      const loose = this.build.looseParts();
      if (loose.length) {
        // Show exactly which parts float free of the cart.
        this.loose = new Set(loose.map((p) => `${p.c},${p.r}`));
        this.layoutSlots();
        window.setTimeout(() => {
          this.loose.clear();
          if (!this.disposed) this.layoutSlots();
        }, 2400);
        this.app.toast(`${err} The red ${loose.length === 1 ? 'one needs' : 'ones need'} a brick next to the cart.`, 3200);
      } else this.app.toast(err);
      return;
    }
    const R = await this.engine.physics();
    if (this.disposed || this.state !== 'build') return;
    this.startRun(R);
  }

  private startRun(R: typeof RAPIER_NS) {
    this.run?.dispose();
    this.pendingResult = null;
    this.engine.fx.clear();
    this.cart.dispose();
    this.cart = this.makeCart();
    this.run = new Run(R, this.course, this.build, this.geom);
    this.cart.fanOn = this.build.parts.some((p) => p.kind === 'fan');
    this.result = null;
    this.finale = null;
    this.acc = 0;
    this.afterT = 0;
    this.skipping = false;
    this.spillBins.clear();
    this.tries++;
    this.triesSinceHint++;
    this.selected = this.selected ?? null;
    this.setState('run');
    this.app.audio.play('go_launch');
    if (this.build.parts.some((p) => p.kind === 'balloon')) this.app.audio.play('balloon', { gain: 0.8 });
    this.runHasSpring = this.build.parts.some((p) => p.kind === 'spring');
    this.leapCam = null;
    // Plunger shove.
    const pl = this.view.plunger;
    if (pl) {
      const home = this.view.plungerHome;
      let t = 0;
      this.engine.stage.add((dt) => {
        t += dt;
        pl.position.x = home + Math.sin(Math.min(1, t / 0.35) * Math.PI) * 0.7;
        return t < 0.35 && !this.disposed;
      });
    }
    this.app.progress.store.update((d) => {
      const cs = (d.courses[this.course.id] ??= { stars: 0, best: 0, build: '', tries: 0 });
      cs.tries++;
    });
  }

  /** Stop the run and go back to editing. */
  backToBuild() {
    this.app.closeModal();
    this.run?.dispose();
    this.pendingResult = null;
    this.run = null;
    this.result = null;
    this.finale = null;
    this.engine.fx.clear();
    this.cart.dispose();
    this.cart = this.makeCart();
    this.setState('build');
  }

  retry() {
    this.app.closeModal();
    this.backToBuild();
    void this.go();
  }

  private stepRun(dt: number) {
    const run = this.run!;
    if (this.skipping && !run.result) {
      // Same fixed steps as a watched run, just all in one frame.
      let n = 0;
      while (!run.result && n < Math.ceil(PHYS.maxSeconds / PHYS.dt) + 10) {
        run.step();
        n++;
        this.binSpills(run);
        run.events = run.events.filter((e) => e.t === 'delivered' || e.t === 'fail');
      }
      this.skipping = false;
      this.acc = 0;
      if (run.result && !this.result) this.onResult();
    }
    // Calm, flat stretches roll by faster; bumps, gaps, tunnels and the
    // delivery play at the chosen speed. Steps stay fixed, so results match.
    // A cart that has all but stopped gets its verdict sooner, too.
    const target = run.result ? 1 : run.speed() < 0.3 && run.time > 1 ? STALL : this.calmAhead(run) ? CRUISE : 1;
    this.cruise += (target - this.cruise) * Math.min(1, dt * (target > this.cruise ? 2.5 : 10));
    this.acc += dt * this.speed * this.cruise;
    const maxSteps = Math.ceil(60 * this.speed * this.cruise);
    let n = 0;
    while (this.acc >= PHYS.dt && n < maxSteps) {
      run.step();
      this.acc -= PHYS.dt;
      n++;
      this.handleEvents(run);
      if (run.result && !this.result) this.onResult();
      if (this.result && run.afterSteps > 160) break;
    }
    if (n >= maxSteps) this.acc = 0;
    this.cart.setPose(run.chassisPose(), run.wheelPoses());
    const so = run.springOffset();
    this.cart.setSpring(so.up, so.side);
    this.cart.fill = run.water.fill;
    this.cart.psi = run.water.psi;
    this.renderMeter();
    const bp = run.bowlPose();
    const prog = (this.profileEl.querySelector('.marker') as SVGElement | null);
    if (prog) prog.setAttribute('transform', `translate(${this.profileX(bp.x)},0)`);
    // Rolling rumble while moving.
    const sp = run.speed();
    const now = performance.now();
    if (!run.result && sp > 1.2 && now - this.lastRoll > 330) {
      this.lastRoll = now;
      this.app.audio.play('roll', { gain: Math.min(1, sp / 6), rate: 0.85 + Math.min(0.4, sp / 15) });
    }
    if (!run.result && this.cart.fanOn && now - this.lastFan > 900) {
      this.lastFan = now;
      this.app.audio.play('fan', { gain: 0.8 });
    }
  }
  private lastFan = 0;

  /** True while the cart rolls level and the track ahead is flat and open. */
  private calmAhead(run: Run): boolean {
    const v = run.chassis.linvel();
    if (Math.abs(v.y) > 0.4 || v.x < 0.8) return false;
    const x = run.bowlPose().x;
    const g = this.geom;
    if (g.ceilings.some((c) => c.x1 > x - 1.5 && c.x0 < x + 4.5)) return false;
    let lo = Infinity;
    let hi = -Infinity;
    for (let dx = -1.5; dx <= 4.5; dx += 0.25) {
      const y = surfaceAt(g, x + dx);
      if (y == null) return false;
      lo = Math.min(lo, y);
      hi = Math.max(hi, y);
    }
    return hi - lo < 0.12;
  }

  /** Water lost per half-metre of track, to mark the worst spot. */
  private spillBins = new Map<number, number>();
  private binSpills(run: Run) {
    if (!run.events.length) return;
    let x: number | null = null;
    for (const e of run.events) {
      if (e.t !== 'spill') continue;
      x ??= run.bowlPose().x;
      const k = Math.round(x * 2);
      this.spillBins.set(k, (this.spillBins.get(k) ?? 0) + e.amount);
    }
  }

  private handleEvents(run: Run) {
    if (!run.events.length) return;
    this.binSpills(run);
    const bp = run.bowlPose();
    const bv = run.bowlVel();
    for (const e of run.events) {
      if (e.t === 'spill') {
        this.engine.fx.spill(bp.x, bp.y, bv.x, bv.y, e.amount, Math.sign(run.water.psi) * -1);
        const now = performance.now();
        if (now - this.lastSlosh > 260) {
          this.lastSlosh = now;
          this.app.audio.play('slosh', { gain: Math.min(1, 0.4 + e.amount * 40), rate: 0.9 + Math.random() * 0.2 });
        }
      } else if (e.t === 'land') {
        this.app.audio.play('land', { gain: 0.4 + e.power * 0.6, minGapMs: 150 });
        // The spring takes the landing: a boing, louder for harder drops.
        if (this.runHasSpring && e.power > 0.12) this.app.audio.play('spring', { gain: 0.45 + e.power * 0.55, rate: 0.95 + Math.random() * 0.1, minGapMs: 220 });
      }
    }
    run.events.length = 0;
  }

  private onResult() {
    const run = this.run!;
    const r = run.result!;
    const c = this.course;
    const cs = this.app.progress.course(c.id);
    const used = this.build.count();
    let stars = 0;
    if (r.delivered) {
      stars |= 1;
      if (r.water >= c.fullWater) stars |= 2;
      if (used <= c.par) stars |= 4;
    }
    const newStars = stars & ~cs.stars;
    const firstDelivery = r.delivered && !(cs.stars & 1);
    this.result = { delivered: r.delivered, reason: r.reason, water: r.water, stars, newStars };
    let spillX: number | null = null;
    let most = 0;
    for (const [k, v] of this.spillBins) if (v > most) [most, spillX] = [v, k / 2];
    // Only worth pointing at when a real share of the water went there.
    if (most < 0.04) spillX = null;
    this.prevTry = this.lastTry ? { water: this.lastTry.water, reason: this.lastTry.reason } : null;
    this.lastTry = { water: r.water, reason: r.reason, stopX: r.stopX ?? run.bowlPose().x, spillX, scraped: new Set((r.scrapeCells ?? []).map(([c, rr]) => `${c},${rr}`)) };
    // Show exactly where a stuck cart touched the track.
    for (const [x, y] of r.scrapePts ?? []) this.engine.fx.ring(x, y + 0.02, 0.62);
    this.markLastStop();
    this.markSpill();
    const app = this.app;
    app.progress.store.update((d) => {
      const s = (d.courses[c.id] ??= { stars: 0, best: 0, build: '', tries: 0 });
      s.stars |= stars;
      if (r.delivered) s.best = Math.max(s.best, r.water);
      if (firstDelivery) {
        d.totalDelivered++;
        if (!c.daily) d.hints = Math.min(MAX_HINTS, d.hints + 1);
      }
      if (c.daily && r.delivered) {
        const today = todayKey();
        const y = todayKey(new Date(Date.now() - 86400000));
        if (d.dailyLast !== today) d.dailyStreak = d.dailyLast === y ? d.dailyStreak + 1 : 1;
        d.dailyLast = today;
        d.dailyBest[today] = Math.max(d.dailyBest[today] ?? 0, r.water);
        for (const k of Object.keys(d.dailyBest)) if (k < todayKey(new Date(Date.now() - 7 * 86400000))) delete d.dailyBest[k];
      }
    }, true);
    this.renderTop();
    if (r.delivered) this.deliverFinale(firstDelivery && !c.daily);
    else this.failFinale(r.reason!);
  }

  /** Fish leaps from the bowl into the tank; confetti; stars. */
  private deliverFinale(earnedHint: boolean) {
    const app = this.app;
    app.audio.play('deliver');
    const fish = this.cart.fish;
    const start = new THREE.Vector3();
    let t = -0.3;
    let jumped = false;
    let s0 = 1;
    const end = this.view.tankPos.clone();
    this.finale = (dt) => {
      t += dt;
      if (t >= 0 && !jumped) {
        jumped = true;
        fish.getWorldPosition(start);
        this.engine.stage.scene.attach(fish);
        s0 = fish.scale.x;
        this.cart.fishFree = true;
        this.cart.setFlop(true);
        app.audio.play('fish_blub');
        this.leapCam = this.leapFrame(start, end);
      }
      if (jumped) {
        const k = Math.min(1, t / 1.1);
        fish.position.lerpVectors(start, end, k);
        fish.position.y += Math.sin(k * Math.PI) * 3.2;
        // Grows on the way so it reads clearly in the big tank.
        fish.scale.setScalar(THREE.MathUtils.lerp(s0, s0 * 2.2, k));
        fish.rotation.set(0, Math.PI / 2, -0.6 + k * 1.6);
        if (k >= 1 && t < 5) {
          t = 5;
          this.cart.fishOverWater();
          this.engine.fx.splash(end.x, end.y + 0.1, end.z, 0.5);
          this.engine.fx.confetti(end.x - 1.5, end.y + 1.2);
          this.engine.fx.confetti(end.x + 0.8, end.y + 1.6, 70);
          // Hold the close-up a moment on the landing, then ease out for the panel.
          setTimeout(() => (this.leapCam = null), 450);
          this.cart.setFlop(false);
          app.audio.play('splash', { gain: 0.6 });
          setTimeout(() => !this.disposed && this.showResult(earnedHint), 250);
        }
        if (t >= 5) fish.position.set(end.x + Math.sin(t * 2) * 0.5, end.y - 0.35, end.z + Math.cos(t * 2) * 0.4);
        if (t >= 5) fish.rotation.y = -t * 2;
      }
      return true;
    };
  }

  /** Comic splash: the fish pops out into a puddle and flops. */
  private failFinale(reason: FailReason) {
    const app = this.app;
    const fish = this.cart.fish;
    if (reason === 'stuck') {
      // The cart just stops with water in the bowl: the fish stays home and blubs.
      let t = 0;
      let shown = false;
      app.audio.play('fish_blub', { rate: 0.85 });
      this.finale = (dt) => {
        t += dt;
        if (t > 0.6 && !shown) {
          shown = true;
          this.showResult(false);
        }
        return true;
      };
      return;
    }
    let t = -0.25;
    let jumped = false;
    let s0 = 1;
    const start = new THREE.Vector3();
    const end = new THREE.Vector3();
    if (reason === 'bonked') app.audio.play('bonk');
    this.finale = (dt) => {
      t += dt;
      if (t >= 0 && !jumped) {
        jumped = true;
        fish.getWorldPosition(start);
        this.engine.stage.scene.attach(fish);
        this.cart.fishFree = true;
        this.cart.setFlop(true);
        const bp = this.cart.bowlWorld();
        // Land ahead of where the braking cart will stop, on the near edge of
        // the deck: it used to land under the cart's wheels, out of sight.
        const vx = Math.max(0, this.run?.chassis.linvel().x ?? 0);
        const x = bp.x + 1.3 + Math.min(2.5, vx * 0.35);
        const fy = reason === 'fell' ? this.view.groundY : surfaceAt(this.geom, x) ?? this.view.groundY;
        end.set(x, fy + 0.12, 1.1);
        this.engine.fx.splash(bp.x, bp.y, 0, 1);
        app.audio.play('splash');
        this.cart.fill = Math.min(this.cart.fill, 0.05);
        s0 = fish.scale.x;
      }
      if (jumped) {
        const k = Math.min(1, t / 0.7);
        if (t < 3) {
          fish.position.lerpVectors(start, end, k);
          fish.position.y += Math.sin(k * Math.PI) * 1.4;
          fish.rotation.set(0, 0.4, k * Math.PI * 2);
          // Grows on the way out so the flopping fish reads at a glance.
          fish.scale.setScalar(THREE.MathUtils.lerp(s0, s0 * 1.9, k));
        }
        if (k >= 1 && t < 3) {
          t = 3;
          this.engine.fx.ring(end.x, end.y - 0.08, end.z);
          this.engine.fx.puddle(end.x, end.y - 0.1, end.z);
          app.audio.play('fish_blub', { rate: 1.15 });
          setTimeout(() => !this.disposed && this.showResult(false), 400);
        }
        if (t >= 3) {
          fish.position.y = end.y + Math.abs(Math.sin(t * 7)) * 0.12;
          fish.rotation.set(Math.PI / 2, 0, Math.sin(t * 9) * 0.3);
        }
      }
      return true;
    };
  }

  private showResult(earnedHint: boolean) {
    if (this.state !== 'run' || !this.result) return;
    if (this.paused) {
      this.pendingResult = earnedHint;
      return;
    }
    this.setState('result');
    if (!this.result.delivered) this.app.audio.play('fail_sting');
    const app = this.app;
    const res = this.result;
    const c = this.course;
    const pct = waterPct(res.water);
    const panel = h('div.panel.result', { role: 'dialog', 'aria-label': res.delivered ? 'Delivered' : 'Not delivered', 'data-id': 'result' });
    if (res.delivered) {
      panel.classList.add('win');
      panel.append(h('h2', {}, c.daily ? 'Daily delivered!' : 'Delivered!'));
      panel.append(h('p.big', {}, `${pct}% of the water made it`));
      const prev = this.prevTry;
      if (prev && waterPct(prev.water) !== pct) {
        const was = prev.reason ? `${LAST_WORD[prev.reason]}, ${waterPct(prev.water)}% left` : `${waterPct(prev.water)}%`;
        const diff = pct - waterPct(prev.water);
        panel.append(h(`p.small${prev.reason || diff > 0 ? '.ok' : ''}`, { 'data-id': 'result-compare' }, prev.reason ? `Last try ${was}. This cart made it!` : `Last try ${was} → now ${pct}% (${diff > 0 ? '+' : ''}${diff}).`));
      }
      const row = h('div.stars');
      const items: [number, string][] = [
        [1, 'Delivered'],
        [2, `Full bowl: ${Math.round(c.fullWater * 100)}%+`],
        [4, `Par: ${c.par} part${c.par === 1 ? '' : 's'} or fewer`],
      ];
      items.forEach(([bit, label], i) => {
        const got = (res.stars & bit) !== 0;
        const st = h('div.star', { class: got ? 'got' : 'miss' }, icon('star'), h('span', {}, label));
        row.append(st);
        if (got) {
          st.style.animationDelay = `${0.15 + i * 0.28}s`;
          setTimeout(() => !this.disposed && app.audio.play('star', { rate: 1 + i * 0.12 }), 150 + i * 280);
        }
      });
      panel.append(row);
      if (earnedHint && app.progress.d.hints < MAX_HINTS + 1) panel.append(h('p.small', {}, `New course delivered: +1 hint (${app.progress.d.hints}/${MAX_HINTS}).`));
      if (c.daily) panel.append(h('p.small', {}, `Daily streak: ${app.progress.d.dailyStreak} day${app.progress.d.dailyStreak === 1 ? '' : 's'}.`));
      let dailyOpened = false;
      if (!c.daily && earnedHint) {
        // Point at the next goal: the Daily course.
        const left = app.progress.dailyLeft();
        const done = app.progress.d.dailyLast === todayKey();
        if (left > 0) panel.append(h('p.small', {}, `${left} more deliver${left === 1 ? 'y opens' : 'ies open'} today's Daily course.`));
        else if (app.progress.deliveredCount() === DAILY_AFTER && !done) {
          dailyOpened = true;
          panel.append(h('p.small.ok', {}, "Today's Daily course is open!"));
        }
      }
      const btns = h('div.row');
      if (c.daily) btns.append(button('primary', [icon('grid'), ' Courses'], () => app.showMap(), { 'data-id': 'result-map' }));
      else btns.append(button('primary', ['Next ', icon('next')], () => void app.goNext(c.id), { 'data-id': 'result-next' }));
      if (dailyOpened) btns.append(button('secondary.daily', [icon('calendar'), ' Play Daily'], () => app.playDaily(), { 'data-id': 'result-daily' }));
      btns.append(
        button('secondary', [icon('restart'), ' Run again'], () => this.retry(), { 'data-id': 'result-retry' }),
        button('secondary', [icon('wrench'), ' Edit cart'], () => this.backToBuild(), { 'data-id': 'result-edit' }),
      );
      panel.append(btns);
      this.celebrateWorld();
    } else {
      panel.classList.add('fail');
      const reason = res.reason ?? 'spilled';
      panel.append(h('h2', {}, FAIL_TITLE[reason]));
      const need = Math.round(c.minWater * 100);
      panel.append(h('p.big', {}, reason === 'spilled' ? `Only ${pct}% left. This course needs ${need}%.` : `The bowl needs to reach the finish with ${need}% of its water.`));
      const where = this.lastTry?.spillX != null && (reason === 'spilled' || reason === 'tipped') ? ' The blue line on the course map marks the biggest spill.' : '';
      panel.append(h('p.small', {}, this.failTip(reason) + where));
      const btns = h('div.row');
      btns.append(
        button('primary', [icon('wrench'), ' Edit cart'], () => this.backToBuild(), { 'data-id': 'result-edit' }),
        button('secondary', [icon('restart'), ' Try again'], () => this.retry(), { 'data-id': 'result-retry' }),
        button('secondary', [icon('hint'), ' Hint'], () => this.openHint(), { 'data-id': 'result-hint' }),
      );
      panel.append(btns);
    }
    app.openModal(panel, app.landscape ? 'side' : 'bottom');
  }

  /** The tip under a failed run, naming only parts this course's kit has. */
  private failTip(reason: FailReason): string {
    const kit = this.course.kit;
    if (reason === 'stuck') return this.stuckTip();
    if (reason === 'spilled' || reason === 'tipped') return this.spillTip(reason);
    if (reason === 'floated' && !kit.brick) return 'Use fewer balloons.';
    return FAIL_TIP[reason];
  }

  /** Advice for a stuck cart, from what actually stopped it. */
  private stuckTip(): string {
    const kit = this.course.kit;
    const r = this.run?.result;
    const parts = this.build.parts;
    const axles = parts.filter((p) => PARTS[p.kind].wheelR).length;
    if (axles < 2) return axles ? "One pair of wheels can't carry the cart. Add a second pair near the other end." : 'Bricks drag on the track. Give the cart wheels near both ends.';
    // A part sitting in the wheel row hangs below the cart and drags.
    const wheelRow = Math.min(...parts.filter((p) => PARTS[p.kind].wheelR).map((p) => p.r));
    const low = parts.find((p) => !PARTS[p.kind].wheelR && p.kind !== 'balloon' && p.r <= wheelRow);
    if (low?.kind === 'spring') return 'The spring sits in the wheel row and drags on the track (marked red). Raise the bowl holder one row and put the spring right under it, in the cart.';
    if (low) return `The ${PARTS[low.kind].label.toLowerCase()} in the wheel row drags on the track (marked red). Keep the bottom row for wheels.`;
    if (r?.scrape === 'front') return 'The front end scraped the track (marked red): it sticks out past the front wheels. Move a pair of wheels to the very front.';
    if (r?.scrape === 'back') return 'The back end scraped the track (marked red): it sticks out past the back wheels. Move a pair of wheels to the very back.';
    if (r?.scrape === 'belly') return kit.bigwheel ? 'The middle of the cart scraped the track (marked red). Big wheels lift it higher.' : 'The middle of the cart scraped on the track (marked red). Try the wheels closer together, or a pair in the middle.';
    const g = this.geom;
    const x = r?.stopX ?? 0;
    if (kit.bigwheel && !parts.some((p) => p.kind === 'bigwheel') && g.rocks.some((k) => x > k.x0 - 1.5 && x < k.x1 + 1.5)) return 'Small wheels catch on rocks. Try big wheels.';
    const up = (surfaceAt(g, x + 0.8) ?? 0) - (surfaceAt(g, x - 0.8) ?? 0) > 0.08;
    if (up && kit.fan && !parts.some((p) => p.kind === 'fan')) return 'The cart rolled back down the hill. A fan pushes it up.';
    return "The cart ran out of speed. Change the wheel spacing, so both pairs don't sink into the dips at the same time.";
  }

  /** Dashed line on the course strip where the last failed run stopped. */
  private markLastStop() {
    const svg = this.profileEl.querySelector('svg');
    if (!svg) return;
    let m = svg.querySelector('.pf-stop') as SVGLineElement | null;
    const t = this.lastTry;
    if (!t || !t.reason) {
      m?.remove();
      return;
    }
    if (!m) {
      m = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      m.setAttribute('class', 'pf-stop');
      m.setAttribute('y1', '4');
      m.setAttribute('y2', '96');
      svg.insertBefore(m, svg.querySelector('.marker'));
    }
    const px = this.profileX(t.stopX);
    m.setAttribute('x1', String(px));
    m.setAttribute('x2', String(px));
  }

  /** Blue dashed line on the course strip where the last run lost the most water. */
  private markSpill() {
    const svg = this.profileEl.querySelector('svg');
    if (!svg) return;
    let m = svg.querySelector('.pf-spill') as SVGLineElement | null;
    const x = this.lastTry?.spillX ?? null;
    if (x == null) {
      m?.remove();
      return;
    }
    if (!m) {
      m = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      m.setAttribute('class', 'pf-spill');
      m.setAttribute('y1', '4');
      m.setAttribute('y2', '96');
      svg.insertBefore(m, svg.querySelector('.marker'));
    }
    const px = this.profileX(x);
    m.setAttribute('x1', String(px));
    m.setAttribute('x2', String(px));
  }

  /** Advice for a spill or a tip-over, from the cart the player built. */
  private spillTip(reason: FailReason): string {
    const kit = this.course.kit;
    const parts = this.build.parts;
    const holder = parts.find((p) => p.kind === 'holder');
    const blocks = parts.filter((p) => !PARTS[p.kind].wheelR && p.kind !== 'balloon');
    const wheels = parts.filter((p) => PARTS[p.kind].wheelR).map((p) => p.c);
    if (!holder || !blocks.length || !wheels.length) return FAIL_TIP[reason];
    const lo = Math.min(...blocks.map((p) => p.c));
    const hi = Math.max(...blocks.map((p) => p.c));
    const springUnder = parts.some((p) => p.kind === 'spring' && p.c === holder.c && p.r === holder.r - 1);
    if (kit.spring && !parts.some((p) => p.kind === 'spring')) {
      const wheelRow = Math.min(...parts.filter((p) => PARTS[p.kind].wheelR).map((p) => p.r));
      if (holder.r - 1 <= wheelRow) return 'Bumps and drops slosh the water out. Raise the bowl holder one row and put a spring right under it, in the cart (not in the wheel row): it soaks them up.';
      return 'Bumps and drops slosh the water out. A spring right under the bowl holder soaks them up.';
    }
    const solHolder = this.course.solution.find((p) => p.kind === 'holder');
    if (solHolder && holder.r > solHolder.r && !springUnder) return 'The bowl rides high, so it sloshes a lot. Put the holder lower in the cart.';
    if (kit.brick && this.build.left('brick') > 0 && hi - lo + 1 < this.course.grid.cols) return 'A longer cart rocks less. Add spare bricks and put the wheels at the very ends.';
    if (Math.min(...wheels) > lo || Math.max(...wheels) < hi) return 'An end of the cart hangs past the wheels and rocks. Put the wheels at the very ends.';
    if (hi > lo && holder.c > (lo + hi) / 2) return 'The front of the cart dips on slopes and drops. Move the bowl back toward the middle.';
    return reason === 'tipped' ? FAIL_TIP.tipped : 'Try the bowl in another spot, or a different wheel spacing.';
  }

  private celebrateWorld() {
    const app = this.app;
    const w = this.course.world;
    if (this.course.daily || app.progress.d.worldsCelebrated.includes(w)) return;
    const all = app.worldCourses(w).every((c) => app.progress.delivered(c.id));
    if (!all) return;
    app.progress.store.update((d) => void d.worldsCelebrated.push(w), true);
    setTimeout(() => !this.disposed && app.toast(`${app.worldName(w)} complete! New courses are open.`, 3200), 1300);
  }

  // ---------- pause ----------

  pause() {
    if (this.paused || this.state === 'intro') return;
    this.paused = true;
    // The build grid hides behind the pause menu rather than glowing through it.
    this.slotsEl.classList.remove('on');
    const app = this.app;
    const panel = h('div.panel.pause', { role: 'dialog', 'aria-label': 'Paused' });
    panel.append(h('h2', {}, 'Paused'));
    const resume = () => {
      app.closeModal();
      this.paused = false;
      this.layoutSlots();
      if (this.pendingResult !== null) {
        const earned = this.pendingResult;
        this.pendingResult = null;
        this.showResult(earned);
      }
    };
    panel.append(
      h(
        'div.col',
        {},
        button('primary', [icon('play'), ' Resume'], resume, { 'data-id': 'pause-resume' }),
        button('secondary', [icon('grid'), ' Courses'], () => app.showMap(), { 'data-id': 'pause-map' }),
        button('secondary', [icon('home'), ' Title'], () => app.showTitle(), { 'data-id': 'pause-home' }),
      ),
      app.audioToggles(),
    );
    app.openModal(panel);
  }

  // ---------- per frame ----------

  private tick(dt: number): boolean {
    if (this.disposed) return false;
    if (this.state === 'intro') {
      this.introT += dt;
      const k = Math.min(1, this.introT / this.introLen);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      const b = this.buildFrame();
      const g = this.geom;
      const fy = (surfaceAt(g, g.finishX) ?? 0) + 1.5;
      this.cam.x = THREE.MathUtils.lerp(g.finishX, b.x, e);
      this.cam.y = THREE.MathUtils.lerp(fy, b.y, e);
      this.cam.d = THREE.MathUtils.lerp(Math.max(22, b.d), b.d, e);
      if (k >= 1) {
        this.setState('build');
        this.selected = this.kitKinds().find((kk) => this.build.left(kk) > 0) ?? null;
        this.renderTray();
        this.layoutSlots();
        this.updateCoach();
        this.app.audio.play('fish_blub', { gain: 0.5 });
      }
    } else if (this.state === 'build') {
      const b = this.buildFrame();
      this.cam.tx = b.x;
      this.cam.ty = b.y;
      this.cam.td = b.d;
      this.ease(dt, 6);
    } else if ((this.state === 'run' || this.state === 'result') && this.run) {
      if (!this.paused && !this.modalPaused) this.stepRun(dt);
      const bp = this.cart.fishFree && this.finale ? this.cart.bowlWorld() : this.run.bowlPose();
      const v = this.run.chassis.linvel();
      const f = this.leapCam ?? (this.result ? this.resultFrame(bp) : this.followFrame(bp.x + Math.max(-1, Math.min(2.5, v.x * 0.35)), bp.y));
      this.cam.tx = f.x;
      this.cam.ty = f.y;
      this.cam.td = f.d;
      this.ease(dt, this.leapCam ? 3.5 : this.state === 'result' ? 2 : 4);
    }
    if (this.finale && !this.paused) this.finale(dt);
    this.cart.update(dt);
    this.engine.fx.update(dt);
    this.applyCamera();
    if (this.state === 'build' || this.state === 'intro') this.positionSlots();
    return true;
  }

  private ease(dt: number, rate: number) {
    const k = 1 - Math.exp(-rate * dt);
    this.cam.x += (this.cam.tx - this.cam.x) * k;
    this.cam.y += (this.cam.ty - this.cam.y) * k;
    this.cam.d += (this.cam.td - this.cam.d) * k;
  }

  private applyCamera() {
    const cam = this.engine.stage.camera;
    const { x, y, d } = this.cam;
    cam.position.set(x - d * 0.1, y + d * 0.16, d);
    cam.lookAt(x, y, 0);
    this.engine.stage.followShadow(x, y);
    this.engine.parallax(x);
  }

  private insets() {
    const H = window.innerHeight;
    const top = Math.max(this.topEl.getBoundingClientRect().bottom, this.profileEl.getBoundingClientRect().bottom) + 8;
    let bottom = 16;
    for (const el of [this.trayEl, this.actionsEl, this.tipEl]) {
      const r = el.getBoundingClientRect();
      if (r.height > 0) bottom = Math.max(bottom, H - r.top + 8);
    }
    return { top, bottom: Math.min(bottom, H * 0.5) };
  }

  /** Camera that frames the build grid (plus bowl room) between the HUD bars. */
  private buildFrame() {
    const g = this.geom;
    const { cols, rows } = this.course.grid;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ins = this.insets();
    const fy = Math.max(0.3, (H - ins.top - ins.bottom) / H);
    const aspect = W / H;
    // Portrait is width-bound: a tighter side margin makes the cells bigger
    // (a wider margin left ~35 px slots on a phone).
    const needW = cols + (this.app.landscape ? 2.6 : 1.4);
    const needH = rows + 2.4;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.engine.stage.camera.fov / 2));
    const d = Math.max(needH / fy, needW / (0.94 * aspect)) / (2 * tan) + 1.2;
    const Hv = 2 * d * tan;
    const shift = ((ins.bottom - ins.top) / 2 / H) * Hv;
    const o = this.restOrigin();
    return { x: g.gridX + cols / 2, y: o.y + (rows + 1.2) / 2 - shift, d };
  }

  /**
   * After the run: frame the cart (and the tank, on a delivery) in the part of
   * the screen the result panel leaves free: left of it in landscape, above it
   * in portrait. Before the panel opens, its usual size is assumed.
   */
  private resultFrame(bp: { x: number; y: number }) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.engine.stage.camera.fov / 2));
    const won = !!this.result?.delivered;
    const tank = this.view.tankPos;
    const x0 = won ? Math.min(bp.x, tank.x) - 3.4 : bp.x - 4.5;
    const x1 = won ? Math.max(bp.x, tank.x) + 1.6 : bp.x + 4.5;
    const yc = won ? (bp.y + tank.y) / 2 + 0.4 : bp.y - 0.2;
    const panel = document.querySelector<HTMLElement>('.panel.result')?.getBoundingClientRect();
    const top = this.topEl.getBoundingClientRect().bottom + 8;
    let right = W;
    let bottom = H;
    if (this.app.landscape) right = panel && panel.width > 0 ? panel.left - 8 : W - Math.min(470, W * 0.4) - 24;
    else bottom = panel && panel.height > 0 ? panel.top - 8 : H * 0.5;
    const fw = Math.max(0.3, right / W);
    const fh = Math.max(0.3, (bottom - top) / H);
    const d = Math.max(6.5 / fh, (x1 - x0) / (fw * (W / H))) / (2 * tan);
    const wpp = (2 * d * tan) / H;
    return { x: (x0 + x1) / 2 - (right / 2 - W / 2) * wpp, y: yc + ((top + bottom) / 2 - H / 2) * wpp, d };
  }

  /** Close-up on the fish's leap from the bowl to the tank (from afar it reads as a tiny sprite). */
  private leapFrame(start: THREE.Vector3, end: THREE.Vector3) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.engine.stage.camera.fov / 2));
    const x0 = Math.min(start.x, end.x) - 1.3;
    const x1 = Math.max(start.x, end.x) + 1.3;
    const top = this.topEl.getBoundingClientRect().bottom + 8;
    const fh = Math.max(0.3, (H - top - 12) / H);
    const d = Math.max(5.6 / fh, (x1 - x0) / (0.95 * (W / H))) / (2 * tan);
    const wpp = (2 * d * tan) / H;
    return { x: (x0 + x1) / 2, y: (start.y + end.y) / 2 + 1.3 + ((top - 12) / 2) * wpp, d };
  }

  private followFrame(x: number, y: number) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const tan = Math.tan(THREE.MathUtils.degToRad(this.engine.stage.camera.fov / 2));
    const aspect = W / H;
    const needW = 13;
    const needH = 8.5;
    const d = Math.max(needH, needW / aspect) / (2 * tan);
    return { x, y: y - 0.4, d };
  }

  // ---------- HUD ----------

  private renderTop() {
    const app = this.app;
    const c = this.course;
    clear(this.topEl);
    const hints = app.progress.d.hints;
    this.topEl.append(
      button('round', icon('pause'), () => this.pause(), { 'aria-label': 'Pause', 'data-id': 'pause' }),
      h(
        'div.title',
        {},
        h('span.label', {}, c.daily ? 'Daily' : c.label),
        h('span.name', {}, c.daily ? c.name.replace('Daily: ', '') : c.name),
      ),
      h(
        'div.goals',
        { 'aria-label': 'Goals' },
        h('span.goal', { title: 'Water needed' }, icon('drop'), `${Math.round(c.minWater * 100)}%`),
        h('span.goal', { title: 'Par' }, icon('brick'), `${c.par}`),
      ),
      button('round.hintbtn', [icon('hint'), h('span.badge', {}, String(hints))], () => this.openHint(), {
        'aria-label': `Hint (${hints} left)`,
        'data-id': 'hint',
      }),
    );
  }

  private renderTip() {
    clear(this.tipEl);
    if (this.state !== 'build') return;
    const c = this.course;
    const meet = this.unmet[0];
    const meetText = meet ? `New part: ${PARTS[meet].label}. ${PARTS[meet].blurb}` : null;
    const text = this.coachText() ?? meetText ?? c.tip ?? `Get the fish to the tank with ${Math.round(c.minWater * 100)}% of its water.`;
    const t = this.lastTry;
    if (t) {
      const pct = `${waterPct(t.water)}%`;
      const what = t.reason ? `${LAST_WORD[t.reason]}, ${pct} water left` : `delivered with ${pct}`;
      const red = ' · red line: where it stopped';
      const mark = t.reason === 'stuck' ? red : t.spillX != null ? ' · blue line: biggest spill' : t.reason ? red : '';
      this.tipEl.append(h('span.last', {}, `Last try: ${what}${mark}`), h('br'));
    }
    this.tipEl.append(h('span', {}, text));
  }

  private coachText(): string | null {
    const c = this.course;
    if (!this.coaching()) return null;
    const missing = this.coachMissing();
    if (!missing.length) return 'Ready! Press Go.';
    // Say the same thing as the hand: pick the part first only if it isn't picked yet.
    const next = missing[0];
    const label = PARTS[next.kind].label;
    if (this.selected === next.kind) return `${label} ${label.endsWith('s') ? 'are' : 'is'} picked. Tap a glowing spot under the cart.`;
    return `Tap ${label}, then tap a glowing spot under the cart.`;
  }

  private renderTray() {
    clear(this.trayEl);
    this.root.classList.toggle('many', this.kitKinds().length > 4);
    this.root.dataset.kinds = String(this.kitKinds().length);
    if (this.state !== 'build') return;
    // The course that brings a part marks its card until it is delivered.
    const fresh = this.course.newPart && !(this.app.progress.course(this.course.id).stars & 1) ? this.course.newPart : null;
    for (const k of this.kitKinds()) {
      const left = this.build.left(k);
      const b = button(
        `card${this.selected === k ? ' on' : ''}${left <= 0 ? ' empty' : ''}${fresh === k ? ' new' : ''}`,
        [
          h('img', { src: this.engine.thumbs[k] ?? '', alt: '', draggable: 'false' }),
          h('span.lbl', {}, PARTS[k].label),
          h('span.count', {}, `×${left}`),
          fresh === k || this.unmet.includes(k) ? h('span.newtag', { 'aria-hidden': 'true' }, 'New') : null,
        ],
        () => {
          if (left <= 0) {
            this.app.audio.play('invalid');
            this.app.toast(`No ${PARTS[k].label.toLowerCase()} left. Tap a part on the cart to take it off.`);
            return;
          }
          this.select(k);
        },
        { 'aria-pressed': String(this.selected === k), 'aria-label': `${PARTS[k].label}, ${left} left`, 'data-id': `card-${k}`, title: PARTS[k].blurb },
      );
      this.trayEl.append(b);
    }
    if (guessDevice() === 'desktop') {
      const n = this.kitKinds().length;
      this.trayEl.append(h('p.keys', { 'aria-hidden': 'true' }, `Keys: ${n > 1 ? `1–${n}` : '1'} part · arrows + Space place · G go`));
    }
  }

  private renderActions() {
    clear(this.actionsEl);
    if (this.state === 'build') {
      const used = this.build.count();
      const clr = button('round', icon('trash'), () => this.clearBuild(), { 'aria-label': 'Clear cart', 'data-id': 'clear' });
      if (!used) clr.disabled = true;
      const ready = !this.build.readyError();
      const go = button(`go${ready ? ' ready' : ''}`, [icon('flag'), h('span', {}, 'Go!')], () => void this.go(), { 'aria-label': 'Go', 'data-id': 'go' });
      const count = h('span.used', { 'data-id': 'used' }, `${used} part${used === 1 ? '' : 's'}`);
      const undo = button('round', icon('undo'), () => this.undo(), { 'aria-label': 'Undo', 'data-id': 'undo' });
      if (!this.undoStack.length) undo.disabled = true;
      this.actionsEl.append(undo, clr, count, go);
    } else if (this.state === 'run') {
      this.actionsEl.append(
        button('secondary.stop', [icon('wrench'), ' Edit'], () => this.backToBuild(), { 'aria-label': 'Stop and edit', 'data-id': 'stop' }),
        this.fastButton(),
      );
      // From the second try on, the result is one tap away.
      if (this.app.progress.course(this.course.id).tries >= 1)
        this.actionsEl.append(
          button('secondary.skip', [icon('next'), h('span', {}, 'Skip')], () => {
            if (this.run && !this.run.result) this.skipping = true;
          }, { 'aria-label': 'Skip to the result', 'data-id': 'skip' }),
        );
    }
  }

  /** Fast-forward toggle. It stays on for later runs and courses. */
  private fastButton() {
    const on = this.speed > 1;
    const b = button(
      `secondary.fast${on ? '.on' : ''}`,
      [icon('fast'), h('span', {}, on ? `${FAST}×` : 'Fast')],
      () => {
        this.speed = this.speed > 1 ? 1 : FAST;
        const now = this.speed > 1;
        this.app.progress.store.update((d) => void (d.fast = now));
        this.app.audio.play('ui_tap');
        b.replaceWith(this.fastButton());
      },
      { 'aria-label': on ? 'Fast forward on' : 'Fast forward', 'aria-pressed': String(on), 'data-id': 'fast' },
    );
    return b;
  }

  private renderMeter() {
    const run = this.run;
    const show = this.state === 'run' || this.state === 'result';
    this.meterEl.classList.toggle('on', show);
    if (!show) return;
    // After the verdict the gauge holds the scored amount (the finale keeps spilling).
    const fill = this.result ? this.result.water : run ? run.water.fill : 1;
    if (!this.meterEl.firstChild) {
      this.meterEl.append(h('div.bar', {}, h('div.fill'), h('div.min'), h('div.full')), h('span.pct', {}));
      const minEl = this.meterEl.querySelector('.min') as HTMLElement;
      const fullEl = this.meterEl.querySelector('.full') as HTMLElement;
      minEl.style.left = `${this.course.minWater * 100}%`;
      fullEl.style.left = `${this.course.fullWater * 100}%`;
    }
    (this.meterEl.querySelector('.fill') as HTMLElement).style.width = `${Math.round(fill * 100)}%`;
    (this.meterEl.querySelector('.pct') as HTMLElement).textContent = `${waterPct(fill)}%`;
    this.meterEl.classList.toggle('low', fill < this.course.minWater + 0.05);
  }

  private profileX(x: number): number {
    const g = this.geom;
    return ((x - g.padX0) / (g.endX - g.padX0)) * 1000;
  }

  // ---------- slots (DOM buttons over the 3D grid) ----------

  private layoutSlots() {
    const show = this.state === 'build' && !this.paused && !this.modalPaused;
    this.slotsEl.classList.toggle('on', show);
    const { cols, rows } = this.course.grid;
    if (this.slotBtns.length !== cols * rows) {
      clear(this.slotsEl);
      this.slotBtns = [];
      for (let r = rows - 1; r >= 0; r--) {
        for (let c = 0; c < cols; c++) {
          const b = button('slot', h('span.dot'), () => this.tapCell(c, r), { 'data-c': c, 'data-r': r, 'data-id': `slot-${c}-${r}` });
          b.addEventListener('pointerenter', () => {
            b.classList.add('hover');
            this.hoverCell = { c, r };
            this.markWillDrop();
          });
          b.addEventListener('pointerleave', () => {
            b.classList.remove('hover');
            if (this.hoverCell?.c === c && this.hoverCell?.r === r) this.hoverCell = null;
            this.markWillDrop();
          });
          this.slotBtns.push(b);
          this.slotsEl.append(b);
        }
      }
    }
    for (const b of this.slotBtns) {
      const c = Number(b.dataset.c);
      const r = Number(b.dataset.r);
      const at = this.build.at(c, r);
      const bowl = this.build.bowlCell();
      const isBowl = !!bowl && bowl.c === c && bowl.r === r;
      const ok = !at && !!this.selected && this.build.canPlace(this.selected, c, r) === null;
      const cur = !!this.cursor && this.cursor.c === c && this.cursor.r === r;
      b.className = `slot${at ? ' full' : ''}${at?.fixed ? ' fixed' : ''}${ok ? ' ok' : ''}${isBowl ? ' bowl' : ''}${this.selected && !at && !ok ? ' no' : ''}${cur ? ' cursor' : ''}${this.loose.has(`${c},${r}`) || this.lastTry?.scraped.has(`${c},${r}`) ? ' loose' : ''}${this.dropped.has(`${c},${r}`) ? ' dropped' : ''}`;
      b.setAttribute(
        'aria-label',
        `Column ${c + 1}, row ${r + 1}: ${at ? `${PARTS[at.kind].label}${at.fixed ? ' (fixed)' : ', tap to remove'}` : isBowl ? 'fishbowl' : ok ? `add ${PARTS[this.selected!].label}` : 'empty'}`,
      );
    }
    this.markWillDrop();
    this.positionSlots();
  }

  /** Before a removal: mark the parts that would come off with the part under the mouse or cursor. */
  private markWillDrop() {
    const at = this.state === 'build' ? (this.hoverCell ?? this.cursor) : null;
    const p = at ? this.build.at(at.c, at.r) : undefined;
    const set = at && p && !p.fixed ? new Set(this.build.wouldRemove(at.c, at.r).slice(1).map((q) => `${q.c},${q.r}`)) : null;
    for (const b of this.slotBtns) b.classList.toggle('willdrop', !!set?.has(`${b.dataset.c},${b.dataset.r}`));
  }

  /** Project cell centres to the screen every frame while building. */
  private positionSlots() {
    if (!this.slotBtns.length || this.state !== 'build') return;
    const cam = this.engine.stage.camera;
    cam.updateMatrixWorld();
    const o = this.restOrigin();
    const W = window.innerWidth;
    const H = window.innerHeight;
    const v = new THREE.Vector3();
    const v2 = new THREE.Vector3();
    v.set(o.x, o.y, 0.62).project(cam);
    v2.set(o.x + 1, o.y, 0.62).project(cam);
    const sx = Math.abs(v2.x - v.x) * 0.5 * W;
    // Rows can project a little closer together than columns, and the
    // camera's tilt skews far columns a few pixels: size each slot at 94% of
    // the tighter spacing so neighbours never overlap.
    v2.set(o.x, o.y + 1, 0.62).project(cam);
    const sy = Math.abs(v2.y - v.y) * 0.5 * H;
    const px = Math.min(sx, sy) * 0.94;
    for (const b of this.slotBtns) {
      const c = Number(b.dataset.c);
      const r = Number(b.dataset.r);
      v.set(o.x + c + 0.5, o.y + r + 0.5, 0.62).project(cam);
      const x = (v.x * 0.5 + 0.5) * W;
      const y = (-v.y * 0.5 + 0.5) * H;
      b.style.transform = `translate(${(x - px / 2).toFixed(1)}px, ${(y - px / 2).toFixed(1)}px)`;
      b.style.width = b.style.height = `${px.toFixed(1)}px`;
    }
    this.positionCoach();
  }

  // ---------- coach (first courses) ----------

  /**
   * Solution parts the hand still points at. A kind with none left in the tray
   * is done, even if the player (or a hint) put it in another cell: the hand
   * moves on to Go instead of pointing at an empty card.
   */
  private coachMissing() {
    return this.course.solution.filter(
      (p) => this.build.left(p.kind) > 0 && !this.build.parts.some((q) => q.kind === p.kind && q.c === p.c && q.r === p.r),
    );
  }

  /** The hand walks the player through the first course only, until it is delivered. */
  private coaching(): boolean {
    const c = this.course;
    return c.id === COURSE_ONE && !!c.fixed && !this.daily && !(this.app.progress.course(c.id).stars & 1);
  }

  private coachTarget(): { el: HTMLElement; text: string } | null {
    const c = this.course;
    if (this.state !== 'build' || this.paused || !this.coaching()) return null;
    const missing = this.coachMissing()[0];
    if (!missing) return { el: this.actionsEl.querySelector('.go') as HTMLElement, text: 'Press Go!' };
    if (this.selected !== missing.kind) {
      const card = this.trayEl.querySelector(`[data-id="card-${missing.kind}"]`) as HTMLElement | null;
      return card ? { el: card, text: `Tap ${PARTS[missing.kind].label}` } : null;
    }
    const slot = this.slotBtns.find((x) => x.dataset.c === String(missing.c) && x.dataset.r === String(missing.r));
    return slot ? { el: slot, text: 'Tap the glowing spot' } : null;
  }

  private updateCoach() {
    this.renderTip();
    const t = this.coachTarget();
    this.coachEl.classList.toggle('on', !!t);
    if (!t) return;
    if (!this.coachEl.firstChild) this.coachEl.append(icon('hand', 'hand'), h('span.bubble', {}));
    (this.coachEl.querySelector('.bubble') as HTMLElement).textContent = t.text;
    // The hand jumps to a new target (no slide: a slow or throttled frame
    // rate would show it stranded halfway) and its bubble pops in.
    if (t.el !== this.coachFor) {
      this.coachFor = t.el;
      this.coachEl.classList.remove('pop');
      void this.coachEl.offsetWidth;
      this.coachEl.classList.add('pop');
    }
    this.positionCoach();
  }

  private positionCoach() {
    const t = this.coachTarget();
    if (!t || !t.el) return;
    const r = t.el.getBoundingClientRect();
    const x = r.left + r.width * 0.55;
    // Near the right edge the bubble opens to the left of the hand.
    this.coachEl.classList.toggle('flip', x > window.innerWidth * 0.6);
    this.coachEl.style.transform = `translate(${Math.round(x)}px, ${Math.round(r.top + r.height * 0.55)}px)`;
  }
}
