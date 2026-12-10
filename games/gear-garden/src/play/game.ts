import type { App } from '../app';
import type { GearSize, LevelDef, Placement } from '../levels/types';
import { gardenOf, todayKey } from '../levels/catalog';
import { Board, key, type Mech } from '../sim/board';
import { frac, speedLabel } from '../sim/frac';
import { RunSim, BLOOM_DROPS } from '../sim/physics';
import { ground, nozzle } from '../sim/layout';
import { Scene, type DrawState, type Diag, type GoalView, type Highlight } from '../render/scene';
import { Fx } from '../render/fx';
import { LOOKS, GEAR_COLORS } from '../render/palette';
import { h, clear, button } from '../ui/dom';
import { icon } from '../ui/icons';
import { starRow } from '../ui/map';
import { MAX_HINTS, HINT_EVERY, starsFor } from '../progress';

export type Tool = GearSize | 'belt' | 'lever' | null;
type Mode = 'edit' | 'run' | 'fail' | 'won';

const GEAR_NAMES: Record<GearSize, string> = { 1: 'Small gear', 2: 'Medium gear', 3: 'Large gear' };

/** Tray icon: a gear in its own colour, drawn at its relative size. */
function gearIcon(r: GearSize): SVGSVGElement {
  const c = GEAR_COLORS[r];
  const R = [0, 8.5, 11.5, 14.5][r];
  const n = [0, 8, 11, 14][r];
  const pts: string[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const w = (Math.PI / n) * 0.5;
    for (const [an, rr] of [
      [a - w * 1.3, R - 2.6],
      [a - w * 0.7, R],
      [a + w * 0.7, R],
      [a + w * 1.3, R - 2.6],
    ] as [number, number][])
      pts.push(`${(16 + Math.cos(an) * rr).toFixed(1)},${(16 + Math.sin(an) * rr).toFixed(1)}`);
  }
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="ic gearic" viewBox="0 0 32 32" aria-hidden="true"><path d="M${pts.join('L')}Z" fill="${c.fill}" stroke="${c.dark}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="16" cy="16" r="${(R * 0.32).toFixed(1)}" fill="#fff8e6" stroke="${c.dark}" stroke-width="1.4"/></svg>`;
  return wrap.firstChild as SVGSVGElement;
}

function beltIcon(): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="ic gearic" viewBox="0 0 32 32" aria-hidden="true"><path d="M9 9.5h14a6.5 6.5 0 0 1 0 13H9a6.5 6.5 0 0 1 0-13z" fill="none" stroke="#2e5e3c" stroke-width="3.4"/><circle cx="9" cy="16" r="3.6" fill="#d9c7a8" stroke="#5a4a3a" stroke-width="1.6"/><circle cx="23" cy="16" r="3.6" fill="#d9c7a8" stroke="#5a4a3a" stroke-width="1.6"/></svg>`;
  return wrap.firstChild as SVGSVGElement;
}

function leverIcon(): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="ic gearic" viewBox="0 0 32 32" aria-hidden="true"><path d="M16 17v10" stroke="#8d5a2b" stroke-width="3" stroke-linecap="round"/><rect x="3" y="12.5" width="26" height="5" rx="2.4" transform="rotate(-18 16 15)" fill="#e9b878" stroke="#8d5a2b" stroke-width="1.6"/><circle cx="16" cy="15" r="2.4" fill="#ffe6a0" stroke="#8a6417" stroke-width="1.2"/></svg>`;
  return wrap.firstChild as SVGSVGElement;
}

const WHY_TEXT: Record<string, string> = {
  nogear: 'Needs a gear',
  idle: 'Not connected',
  jam: 'Jammed',
  dir: 'Wrong way',
};

export class Game {
  readonly scene = new Scene();
  readonly fx = new Fx();
  board: Board;
  mech: Mech;
  tool: Tool = null;
  beltFrom: string | null = null;
  cursor: { x: number; y: number } | null = null;
  hover: { x: number; y: number } | null = null;
  mode: Mode = 'edit';
  sim: RunSim | null = null;
  private evIdx = 0;
  theta = 0;
  private rate = 0;
  time = 0;
  life: number;
  private lifeTarget: number;
  goalViews: GoalView[] = [];
  diag: Diag[] | null = null;
  jamT = 0;
  paused = false;
  runs = 0;
  private history: string[] = [];
  private offs: (() => void)[] = [];
  private raf = 0;
  private last = 0;
  /** The docked result card, while it is up. */
  private resultCard: HTMLElement | null = null;
  /** Sim clock, separate from the render clock so a run resolves in real time even when frames are throttled. */
  private simLast = 0;
  private lastFrame = 0;
  private validCache: { sig: string; list: Highlight['valid'] } = { sig: '', list: [] };
  private pop: HTMLElement | null = null;
  private popFor = '';
  private hand: HTMLElement | null = null;
  tutorial = false;
  private drag: { from: 'tray' | 'board'; r: GearSize; x0: number; y0: number; started: boolean; orig?: { x: number; y: number }; enc?: string } | null = null;
  private suppressClick = false;
  private hud!: {
    top: HTMLElement;
    bottom: HTMLElement;
    caption: HTMLElement;
    tray: HTMLElement;
    run: HTMLButtonElement;
    parts: HTMLElement;
    hint: HTMLButtonElement;
    undo: HTMLButtonElement;
    tools: Map<string, HTMLButtonElement>;
  };
  private wasJammed = false;
  private destroyed = false;

  constructor(
    readonly app: App,
    readonly lv: LevelDef,
    readonly daily: boolean,
  ) {
    const saved = app.progress.d.partial[lv.id];
    this.board = Board.decode(lv, saved);
    this.mech = this.board.evaluate();
    this.wasJammed = this.mech.jammed.size > 0;
    const g = gardenOf(lv);
    this.life = app.progress.solved(lv.id) ? 1 : 0;
    this.lifeTarget = this.life;
    this.scene.setLevel(lv, LOOKS[lv.garden]);
    this.goalViews = this.scene.goals.map(() => ({ drink: this.life, bloom: this.life }));
    app.setBackdrop(g?.bg ?? './bg-meadow.jpg', this.backdropLife());
  }

  get par(): number {
    return this.lv.par ?? this.lv.solution.length;
  }

  /** Backdrop colour: the garden's overall recovery, full once this level is fixed. */
  private backdropLife(): number {
    const g = gardenOf(this.lv);
    if (this.life >= 1 || this.mode === 'won') return 1;
    return g ? 0.15 + 0.6 * this.app.progress.gardenLife(g) : 0.4;
  }

  // ---------- lifecycle ----------

  start() {
    this.app.stageEl.append(this.scene.canvas);
    this.buildHud();
    const stage = this.app.stageEl;
    this.listen(stage, 'pointerdown', this.onDown as EventListener);
    this.listen(window, 'pointermove', this.onMove as EventListener);
    this.listen(window, 'pointerup', this.onUp as EventListener);
    this.listen(window, 'pointercancel', this.onCancel as EventListener);
    this.listen(stage, 'pointerleave', ((e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !this.drag) this.hover = null;
    }) as EventListener);
    this.listen(window, 'keydown', this.onKey as EventListener);
    this.listen(window, 'pagehide', () => this.app.progress.store.flush());
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.app.progress.store.flush();
    });
    this.offs.push(this.app.onResize(() => this.layout()));
    this.tutorial = this.lv.id === 'meadow-01' && !this.app.progress.d.tutorialDone;
    if (this.tutorial) {
      this.hand = h('div.hand', { 'aria-hidden': 'true' }, icon('hand', 'ic'));
      this.app.screenEl.append(this.hand);
    }
    this.layout();
    requestAnimationFrame(() => this.layout());
    this.last = performance.now();
    // A throttled tab (1 fps in an occluded window, a slow device) must not slow
    // the run: when frames stall, a timer keeps the sim on real time.
    const watchdog = window.setInterval(() => {
      const now = performance.now();
      if (now - this.lastFrame > 120) this.tickSim(now);
    }, 100);
    this.offs.push(() => window.clearInterval(watchdog));
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    this.hum(false);
    cancelAnimationFrame(this.raf);
    for (const off of this.offs) off();
    this.offs = [];
    this.closePop();
    this.hand?.remove();
    this.hud.top.remove();
    this.hud.bottom.remove();
    this.scene.canvas.remove();
    this.app.progress.store.flush();
  }

  private listen(target: EventTarget, ev: string, fn: EventListener) {
    target.addEventListener(ev, fn, { passive: false });
    this.offs.push(() => target.removeEventListener(ev, fn));
  }

  layout() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.scene.resize(W, H, dpr);
    const ins = this.app.insetsAround([this.hud.top], [this.hud.bottom], 8);
    // Keep the fixed machine in view beside (landscape) or above (portrait) the result card.
    const card = this.resultCard?.isConnected ? this.resultCard.getBoundingClientRect() : null;
    if (card && card.width) {
      if (this.app.landscape) ins.right = Math.max(ins.right, W - card.left + 12);
      else ins.bottom = Math.max(ins.bottom, H - card.top + 8);
    }
    this.scene.fit(ins);
  }

  // ---------- HUD ----------

  private buildHud() {
    const lv = this.lv;
    const g = gardenOf(lv);
    const pause = button('round', icon('pause'), () => this.pause(), { 'aria-label': 'Pause' });
    const undo = button('round', icon('undo'), () => this.undo(), { 'aria-label': 'Undo' });
    const hint = button('round hintbtn', [icon('hint'), h('span.count', {}, String(this.app.progress.d.hints))], () => this.openHints(), {
      'aria-label': 'Hints',
    });
    const where = this.daily ? `Daily Machine · ${new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : `${g?.name ?? ''} · ${lv.index + 1}`;
    const title = h('div.lvtitle', {}, h('span.where', {}, where), h('span.name', {}, lv.name));
    const parts = h('div.goal');
    const top = h('div.hud-top', {}, h('div.grp', {}, pause, undo), title, h('div.grp', {}, parts, hint));

    const tools = new Map<string, HTMLButtonElement>();
    const tray = h('div.tray', { role: 'toolbar', 'aria-label': 'Parts' });
    const add = (id: string, t: Tool, iconEl: Element, label: string) => {
      const b = button('tool', [iconEl, h('span.n')], () => this.pickTool(t), { 'aria-label': label });
      b.addEventListener('pointerdown', (e) => this.trayDown(e, t));
      tools.set(id, b);
      tray.append(b);
    };
    const k = lv.kit;
    if (k.s) add('s', 1, gearIcon(1), GEAR_NAMES[1]);
    if (k.m) add('m', 2, gearIcon(2), GEAR_NAMES[2]);
    if (k.l) add('l', 3, gearIcon(3), GEAR_NAMES[3]);
    if (k.belt) add('belt', 'belt', beltIcon(), 'Belt');
    if (k.lever) add('lever', 'lever', leverIcon(), 'Lever');
    const run = button('primary big run', [icon('play'), h('span.lbl', {}, 'Run')], () => this.run());
    const caption = h('div.caption', { 'aria-live': 'polite' });
    const bottom = h('div.hud-bottom', {}, caption, h('div.bar', {}, tray, run));
    this.app.screenEl.append(top, bottom);
    this.hud = { top, bottom, caption, tray, run, parts, hint, undo, tools };
    this.refreshHud();
  }

  refreshHud() {
    if (!this.hud || this.destroyed) return;
    const left = this.board.left();
    const counts: Record<string, number> = { s: left.s, m: left.m, l: left.l, belt: left.belt, lever: left.lever };
    const toolId = (t: Tool) => (t === 1 ? 's' : t === 2 ? 'm' : t === 3 ? 'l' : t ?? '');
    for (const [id, b] of this.hud.tools) {
      const n = counts[id];
      (b.querySelector('.n') as HTMLElement).textContent = String(n);
      b.classList.toggle('on', toolId(this.tool) === id);
      b.classList.toggle('empty', n <= 0);
      b.setAttribute('aria-pressed', String(toolId(this.tool) === id));
      b.disabled = this.mode === 'run' || this.mode === 'won';
    }
    const used = this.board.partsUsed();
    clear(this.hud.parts);
    this.hud.parts.append(
      h('span.used', {}, `${used} part${used === 1 ? '' : 's'}`),
      h('span.par', { title: 'Three stars' }, icon('star', 'ic sm'), `≤ ${this.par}`),
    );
    this.hud.parts.classList.toggle('over', used > this.par);
    (this.hud.hint.querySelector('.count') as HTMLElement).textContent = String(this.app.progress.d.hints);
    this.hud.undo.disabled = !this.history.length || this.mode === 'run' || this.mode === 'won';
    const run = this.hud.run;
    run.replaceChildren(
      ...(this.mode === 'run'
        ? [icon('stop'), h('span.lbl', {}, 'Stop')]
        : this.mode === 'fail'
          ? [icon('restart'), h('span.lbl', {}, 'Edit')]
          : [icon('play'), h('span.lbl', {}, 'Run')]),
    );
    run.classList.toggle('alt', this.mode === 'run' || this.mode === 'fail');
    run.disabled = this.mode === 'won';
    // Pulse Run once every machine turns; whether it turns right stays a surprise.
    run.classList.toggle('ready', this.mode === 'edit' && this.runs === 0 && this.mech.devices.every((d) => d.why !== 'nogear' && d.why !== 'idle' && d.why !== 'jam'));
    this.setCaption();
  }

  private captionText(): string {
    if (this.mode === 'run') return 'Watch the garden…';
    if (this.mode === 'fail') return 'Not quite. Read the notes under the machine, then fix it.';
    if (this.mode === 'won') return '';
    if (this.tutorial) {
      const s = this.tutorialStep();
      return s === 0 ? 'Tap the gear below…' : s === 1 ? '…then tap the glowing peg to fit it.' : 'Now press Run!';
    }
    if (this.beltFrom) return 'Now tap a second gear to loop the belt around both.';
    if (this.tool === 'belt') return 'Tap a gear to start the belt.';
    if (this.tool === 'lever') return 'Tap a lever post to fit the lever.';
    return this.lv.caption ?? 'Match each arrow and speed, then press Run.';
  }

  private setCaption() {
    const t = this.captionText();
    if (this.hud.caption.textContent !== t) this.hud.caption.textContent = t;
    this.hud.caption.classList.toggle('empty', !t);
  }

  // ---------- tools ----------

  /** `keep`: a number key always selects (pressing it twice must not drop the part). */
  pickTool(t: Tool, keep = false) {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (this.mode === 'fail') this.backToEdit();
    if (this.mode !== 'edit') return;
    this.closePop();
    if (t !== null && this.leftOf(t) <= 0) {
      this.app.toast(this.emptyText(t));
      this.app.audio.play('invalid');
      this.shake(this.toolButton(t));
      return;
    }
    this.tool = keep || this.tool !== t ? t : null;
    this.beltFrom = null;
    this.app.audio.play('part_pick', { gain: 0.6 });
    this.refreshHud();
  }

  private emptyText(t: Tool): string {
    if (t === 'belt') return 'No belts left. Tap a belt’s middle knob, then Remove, to free one.';
    if (t === 'lever') return 'No levers left.';
    return `No ${GEAR_NAMES[t as GearSize].toLowerCase()}s left. Tap a placed gear to take it back.`;
  }

  private leftOf(t: Tool): number {
    const l = this.board.left();
    return t === 1 ? l.s : t === 2 ? l.m : t === 3 ? l.l : t === 'belt' ? l.belt : t === 'lever' ? l.lever : 0;
  }

  private toolButton(t: Tool) {
    const id = t === 1 ? 's' : t === 2 ? 'm' : t === 3 ? 'l' : String(t);
    return this.hud.tools.get(id) ?? null;
  }

  private shake(el: Element | null) {
    if (!el) return;
    el.classList.remove('shake');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('shake');
  }

  // ---------- board changes ----------

  private snapshot() {
    this.history.push(this.board.encode());
    if (this.history.length > 80) this.history.shift();
  }

  private changed() {
    this.mech = this.board.evaluate();
    const jam = this.mech.jammed.size > 0;
    if (jam && !this.wasJammed) {
      this.app.audio.play('jam');
      this.app.toast('Jammed! Those gears are pushing against each other.');
    }
    this.wasJammed = jam;
    if (this.tool !== null && this.leftOf(this.tool) <= 0) {
      this.tool = null;
      this.beltFrom = null;
    }
    this.validCache.sig = '';
    this.app.progress.store.update((d) => {
      const enc = this.board.encode();
      if (enc === '[]') delete d.partial[this.lv.id];
      else d.partial[this.lv.id] = enc;
    });
    this.refreshHud();
  }

  undo() {
    if (this.mode === 'fail') this.backToEdit();
    if (this.mode !== 'edit') return;
    const enc = this.history.pop();
    if (enc == null) return;
    this.closePop();
    this.board = Board.decode(this.lv, enc);
    this.beltFrom = null;
    this.app.audio.play('part_pick');
    this.changed();
  }

  restart() {
    this.app.closeModal();
    if (this.mode === 'run' || this.mode === 'fail') this.backToEdit();
    if (this.board.partsUsed() > 0) this.snapshot();
    this.board = new Board(this.lv);
    this.tool = null;
    this.beltFrom = null;
    this.changed();
    this.resume();
  }

  /** Fit a gear of the current tool size at a peg. */
  tryPlace(x: number, y: number, r: GearSize): boolean {
    const b = this.board;
    const k = key(x, y);
    const existing = b.gears.get(k);
    if (existing) {
      if (existing.fixed) {
        this.invalid(x, y, 'That gear is fixed to its axle.');
        return false;
      }
      if (existing.r === r) {
        this.pickUp(x, y);
        return false;
      }
      const chk = b.canPlaceGear(x, y, r, k);
      if (!chk.ok) {
        this.invalid(x, y, chk.why);
        return false;
      }
      this.snapshot();
      b.swapGear(x, y, r);
      this.placedFx(x, y, r, chk.meshes.length > 0);
      this.changed();
      return true;
    }
    if (this.leftOf(r) <= 0) {
      this.app.toast(this.emptyText(r));
      return false;
    }
    const chk = b.canPlaceGear(x, y, r);
    if (!chk.ok) {
      this.invalid(x, y, chk.why);
      return false;
    }
    this.snapshot();
    b.placeGear(x, y, r);
    this.placedFx(x, y, r, chk.meshes.length > 0);
    this.changed();
    return true;
  }

  private placedFx(x: number, y: number, r: GearSize, meshed: boolean) {
    // A little random pitch so the sounds heard most never repeat exactly.
    const jitter = () => 0.96 + Math.random() * 0.08;
    this.app.audio.play('part_place', { rate: [1.15, 1, 0.88][r - 1] * jitter() });
    if (meshed) setTimeout(() => this.app.audio.play('mesh', { gain: 0.8, rate: jitter() }), 45);
    this.fx.ring(x, y, '#fff6c8', r + 0.3);
    this.fx.puff(x, y + r * 0.6, 4, '#e9c48a');
  }

  private invalid(x: number, y: number, why: string) {
    this.app.audio.play('invalid');
    this.app.toast(why);
    this.fx.ring(x, y, '#ff6b5e', 0.5);
  }

  /** Take a placed gear back to the tray (its belts come off too). */
  pickUp(x: number, y: number) {
    const g = this.board.gears.get(key(x, y));
    if (!g || g.fixed) return;
    this.snapshot();
    this.board.removeGear(x, y);
    this.app.audio.play('part_pick');
    this.fx.puff(x, y, 5, '#e9c48a');
    this.tool = g.r;
    this.beltFrom = null;
    this.changed();
  }

  private beltTap(k: string) {
    const b = this.board;
    if (!b.gears.has(k)) return;
    const [x, y] = k.split(',').map(Number);
    if (!this.beltFrom) {
      this.beltFrom = k;
      this.app.audio.play('part_pick', { rate: 1.2 });
      this.refreshHud();
      return;
    }
    if (this.beltFrom === k) {
      this.beltFrom = null;
      this.refreshHud();
      return;
    }
    const chk = b.canBelt(this.beltFrom, k);
    if (!chk.ok) {
      this.invalid(x, y, chk.why ?? 'A belt can’t go there.');
      return;
    }
    this.snapshot();
    b.addBelt(this.beltFrom, k, false);
    b.alignAll();
    const [ax, ay] = this.beltFrom.split(',').map(Number);
    this.beltFrom = null;
    this.app.audio.play('belt');
    this.fx.sparkles((ax + x) / 2, (ay + y) / 2, 6);
    this.changed();
    if (!this.app.progress.d.tips.includes('twist')) {
      this.app.progress.store.update((d) => void d.tips.push('twist'));
      setTimeout(() => this.app.toast('Tap the belt’s white knob, then Twist: the far gear turns the other way.', 3600), 400);
    }
  }

  private placeLever(i: number) {
    if (this.leftOf('lever') <= 0) {
      this.app.toast(this.emptyText('lever'));
      return;
    }
    this.snapshot();
    this.board.apply({ t: 'lever', slot: i, tilt: 1 });
    this.app.audio.play('lever');
    const p = this.lv.slots![i];
    this.fx.puff(p.x, ground(this.lv) - p.up, 4, '#e9c48a');
    this.changed();
  }

  flipLever(i: number) {
    const t = this.board.levers.get(i);
    if (t == null) return;
    this.snapshot();
    this.board.levers.set(i, t > 0 ? -1 : 1);
    this.app.audio.play('lever', { rate: 1.1 });
    this.changed();
  }

  removeLever(i: number) {
    if (!this.board.levers.has(i)) return;
    this.snapshot();
    this.board.levers.delete(i);
    this.app.audio.play('part_pick');
    this.changed();
  }

  twistBelt(i: number) {
    const bl = this.board.belts[i];
    if (!bl) return;
    this.snapshot();
    bl.crossed = !bl.crossed;
    this.board.alignAll();
    this.app.audio.play('belt', { rate: bl.crossed ? 1.12 : 0.92 });
    this.changed();
  }

  removeBelt(i: number) {
    if (!this.board.belts[i]) return;
    this.snapshot();
    this.board.belts.splice(i, 1);
    this.app.audio.play('part_pick');
    this.changed();
  }

  // ---------- popover for belts and levers ----------

  private closePop() {
    this.pop?.remove();
    this.pop = null;
    this.popFor = '';
  }

  private openPop(id: string, x: number, y: number, items: [string, string, () => void][]) {
    this.closePop();
    const pop = h(
      'div.pop',
      { role: 'menu' },
      ...items.map(([ic, label, fn]) =>
        button('choice', [icon(ic), label], () => {
          this.closePop();
          fn();
        }, { role: 'menuitem' }),
      ),
    );
    this.app.screenEl.append(pop);
    const r = pop.getBoundingClientRect();
    const W = window.innerWidth;
    const top = this.hud.top.getBoundingClientRect().bottom + 6;
    let py = y - r.height - 26;
    if (py < top) py = y + 26;
    pop.style.left = `${Math.round(Math.max(8, Math.min(W - r.width - 8, x - r.width / 2)))}px`;
    pop.style.top = `${Math.round(py)}px`;
    this.pop = pop;
    this.popFor = id;
    pop.querySelector('button')?.focus({ preventScroll: true });
  }

  openBeltPop(i: number) {
    const p = this.scene.beltKnob(this.board, i);
    const crossed = this.board.belts[i].crossed;
    this.app.audio.play('part_pick', { rate: 1.3, gain: 0.5 });
    this.openPop(`belt:${i}`, p.x, p.y, [
      ['twist', crossed ? 'Untwist' : 'Twist', () => this.twistBelt(i)],
      ['trash', 'Remove', () => this.removeBelt(i)],
    ]);
  }

  openLeverPop(i: number) {
    const p = this.scene.slotXY(i);
    this.app.audio.play('part_pick', { rate: 1.3, gain: 0.5 });
    this.openPop(`lever:${i}`, p.x, p.y, [
      ['flip', 'Flip', () => this.flipLever(i)],
      ['trash', 'Remove', () => this.removeLever(i)],
    ]);
  }

  // ---------- input ----------

  /** The placed gear under a screen point, if any (biggest hit area wins ties). */
  private gearAt(px: number, py: number): string | null {
    const wx = this.scene.wx(px);
    const wy = this.scene.wy(py);
    let best: string | null = null;
    let bd = Infinity;
    for (const [k, g] of this.board.gears) {
      const d = Math.hypot(wx - g.x, wy - g.y);
      if (d > g.r + 0.25) continue;
      const score = d / (g.r + 0.25);
      if (score < bd) {
        bd = score;
        best = k;
      }
    }
    return best;
  }

  private knobAt(px: number, py: number): number {
    const rad = Math.max(20, 0.42 * this.scene.k);
    for (let i = 0; i < this.board.belts.length; i++) {
      const p = this.scene.beltKnob(this.board, i);
      if (Math.hypot(px - p.x, py - p.y) < rad) return i;
    }
    return -1;
  }

  private slotAt(px: number, py: number): number {
    const slots = this.lv.slots ?? [];
    const rad = Math.max(26, 0.9 * this.scene.k);
    for (let i = 0; i < slots.length; i++) {
      const p = this.scene.slotXY(i);
      if (Math.hypot(px - p.x, py - p.y) < rad) return i;
    }
    return -1;
  }

  /** The quiet machine loop: on while the machine runs. */
  private humming = false;
  private hum(on: boolean) {
    if (on === this.humming) return;
    this.humming = on;
    if (on) this.app.audio.startLoop('machine');
    else this.app.audio.stopLoop('machine');
  }

  private blocked() {
    return this.paused || this.app.modalOpen || this.destroyed;
  }

  private onDown = (e: PointerEvent) => {
    if (this.blocked()) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    this.cursor = null;
    if (this.mode === 'run' || this.mode === 'won') return;
    if (this.mode === 'fail') this.backToEdit();
    if (this.pop) {
      this.closePop();
      return;
    }
    this.tapAt(e.clientX, e.clientY, e);
  };

  /** One tap on the board at a screen point. */
  tapAt(px: number, py: number, e?: PointerEvent) {
    const lv = this.lv;
    const t = this.tool;
    // Belt knobs and levers first: they sit on top.
    if (t === null || t === 'belt') {
      const ki = this.knobAt(px, py);
      if (ki >= 0 && !this.beltFrom) {
        this.openBeltPop(ki);
        return;
      }
    }
    const si = this.slotAt(px, py);
    if (si >= 0 && (t === null || t === 'lever')) {
      if (this.board.levers.has(si)) this.openLeverPop(si);
      else if (t === 'lever') this.placeLever(si);
      else if (lv.kit.lever) {
        this.app.toast('Pick the lever below, then tap a lever post.');
        this.shake(this.toolButton('lever'));
      }
      return;
    }
    if (t === 'lever') {
      this.app.toast('Tap one of the round lever posts in the garden.');
      return;
    }
    if (typeof t === 'number') {
      const peg = this.scene.pegNear(px, py);
      if (peg && peg.d < 0.62 && this.board.hasPeg(peg.x, peg.y)) {
        this.tryPlace(peg.x, peg.y, t);
        return;
      }
      const gk = this.gearAt(px, py);
      if (gk) {
        const g = this.board.gears.get(gk)!;
        if (!g.fixed && g.r !== t) {
          this.tryPlace(g.x, g.y, t);
          return;
        }
      }
      this.app.toast('Tap a peg hole to fit the gear.');
      return;
    }
    const gk = this.gearAt(px, py);
    if (t === 'belt') {
      if (gk) this.beltTap(gk);
      else if (this.beltFrom) {
        this.beltFrom = null;
        this.refreshHud();
      }
      return;
    }
    // No tool: a placed gear picks up (tap) or moves (drag).
    if (gk) {
      const g = this.board.gears.get(gk)!;
      if (g.fixed) {
        this.app.audio.play('invalid', { gain: 0.6 });
        this.app.toast('That gear is fixed to its axle.');
        return;
      }
      if (e) this.drag = { from: 'board', r: g.r, x0: px, y0: py, started: false, orig: { x: g.x, y: g.y } };
      else this.pickUp(g.x, g.y);
      return;
    }
    const kitLeft = this.board.left();
    if (kitLeft.s + kitLeft.m + kitLeft.l + kitLeft.belt + kitLeft.lever > 0) {
      for (const b of this.hud.tools.values()) if (!b.classList.contains('empty')) this.shake(b);
      this.app.toast('Pick a part below first.');
    }
  }

  private trayDown(e: PointerEvent, t: Tool) {
    if (this.blocked() || typeof t !== 'number' || this.mode === 'run' || this.mode === 'won') return;
    if (this.leftOf(t) <= 0) return;
    this.drag = { from: 'tray', r: t, x0: e.clientX, y0: e.clientY, started: false };
  }

  private onMove = (e: PointerEvent) => {
    const d = this.drag;
    if (d) {
      if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 12) {
        d.started = true;
        if (d.from === 'tray') {
          if (this.mode === 'fail') this.backToEdit();
          this.suppressClick = true;
          this.closePop();
          this.tool = d.r;
          this.beltFrom = null;
          this.app.audio.play('part_pick');
          this.refreshHud();
        } else if (d.orig) {
          d.enc = this.board.encode();
          this.board.removeGear(d.orig.x, d.orig.y);
          this.mech = this.board.evaluate();
          this.validCache.sig = '';
          this.app.audio.play('part_pick');
        }
      }
      if (d.started) {
        const peg = this.scene.pegNear(e.clientX, e.clientY);
        this.hover = peg && peg.d < 0.75 ? { x: peg.x, y: peg.y } : null;
      }
      return;
    }
    if (e.pointerType !== 'mouse' || this.blocked()) return;
    if (typeof this.tool === 'number') {
      const peg = this.scene.pegNear(e.clientX, e.clientY);
      this.hover = peg && peg.d < 0.62 && this.board.hasPeg(peg.x, peg.y) ? { x: peg.x, y: peg.y } : null;
    } else this.hover = null;
  };

  private onUp = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.started) {
      if (d.from === 'board' && d.orig) this.pickUp(d.orig.x, d.orig.y);
      return;
    }
    const peg = this.scene.pegNear(e.clientX, e.clientY);
    const over = peg && peg.d < 0.75 && this.board.hasPeg(peg.x, peg.y) ? peg : null;
    this.hover = null;
    if (d.from === 'tray') {
      if (over) this.tryPlace(over.x, over.y, d.r);
      return;
    }
    // Moving a placed gear: drop it on a free peg, or it goes back where it was.
    const before = d.enc!;
    if (over && (over.x !== d.orig!.x || over.y !== d.orig!.y)) {
      const chk = this.board.canPlaceGear(over.x, over.y, d.r);
      if (chk.ok) {
        this.history.push(before);
        this.board.placeGear(over.x, over.y, d.r);
        this.placedFx(over.x, over.y, d.r, chk.meshes.length > 0);
        this.changed();
        return;
      }
      this.invalid(over.x, over.y, chk.why);
    }
    this.board = Board.decode(this.lv, before);
    this.mech = this.board.evaluate();
    this.validCache.sig = '';
    this.app.audio.play('part_place', { gain: 0.5 });
  };

  private onCancel = () => {
    const d = this.drag;
    this.drag = null;
    this.hover = null;
    if (d?.started && d.from === 'board' && d.enc) {
      this.board = Board.decode(this.lv, d.enc);
      this.mech = this.board.evaluate();
    }
  };

  private onKey = (e: KeyboardEvent) => {
    if (this.destroyed) return;
    const k = e.key.toLowerCase();
    if (this.paused || this.app.modalOpen) {
      if (k === 'p' && this.paused && this.app.modalOpen && this.mode !== 'won') this.resume();
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const lv = this.lv;
    const move = (dx: number, dy: number) => {
      if (this.mode === 'fail') this.backToEdit();
      const c = this.cursor ?? { x: Math.min(lv.w - 1, 1), y: lv.h - 1 };
      if (this.cursor) {
        c.x = Math.max(0, Math.min(lv.w - 1, c.x + dx));
        c.y = Math.max(0, Math.min(lv.h - 1, c.y + dy));
      }
      this.cursor = { ...c };
      this.closePop();
    };
    switch (k) {
      case 'arrowleft':
        move(-1, 0);
        break;
      case 'arrowright':
        move(1, 0);
        break;
      case 'arrowup':
        move(0, -1);
        break;
      case 'arrowdown':
        move(0, 1);
        break;
      case '1':
      case '2':
      case '3':
        if (this.lv.kit[(['s', 'm', 'l'] as const)[Number(k) - 1]]) this.pickTool(Number(k) as GearSize, true);
        break;
      case 'b':
        if (lv.kit.belt) this.pickTool('belt', true);
        break;
      case 'l':
        if (lv.kit.lever) this.pickTool('lever');
        break;
      case ' ':
      case 'enter': {
        if (e.target instanceof HTMLButtonElement) return;
        if (this.mode !== 'edit' && this.mode !== 'fail') return;
        if (this.mode === 'fail') this.backToEdit();
        if (!this.cursor) {
          move(0, 0);
          break;
        }
        this.keyAct();
        break;
      }
      case 't':
        this.keyBelt((i) => this.twistBelt(i));
        break;
      case 'x':
      case 'delete':
      case 'backspace':
        this.keyRemove();
        break;
      case 'f':
        this.keyLever((i) => this.flipLever(i));
        break;
      case 'r':
        this.run();
        break;
      case 'z':
        this.undo();
        break;
      case 'h':
        this.openHints();
        break;
      case 'p':
        this.pause();
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  private keyAct() {
    const c = this.cursor!;
    const t = this.tool;
    const gk = key(c.x, c.y);
    if (t === 'lever') {
      const i = this.nearestSlot(c.x);
      if (i < 0) return;
      if (this.board.levers.has(i)) this.flipLever(i);
      else this.placeLever(i);
      return;
    }
    if (typeof t === 'number') {
      if (this.board.hasPeg(c.x, c.y)) this.tryPlace(c.x, c.y, t);
      return;
    }
    if (t === 'belt') {
      if (this.board.gears.has(gk)) this.beltTap(gk);
      return;
    }
    const g = this.board.gears.get(gk);
    if (g && !g.fixed) this.pickUp(c.x, c.y);
    else if (!g && this.board.hasPeg(c.x, c.y)) {
      const keys = [this.lv.kit.s && '1 small', this.lv.kit.m && '2 medium', this.lv.kit.l && '3 large', this.lv.kit.belt && 'B belt'].filter(Boolean).join(', ');
      this.app.toast(`Pick a part first: ${keys}.`);
      this.app.audio.play('invalid');
    }
  }

  private nearestSlot(x: number): number {
    const slots = this.lv.slots ?? [];
    let best = -1;
    let bd = Infinity;
    slots.forEach((s, i) => {
      const d = Math.abs(s.x - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private keyBelt(fn: (i: number) => void) {
    if (this.mode !== 'edit' || !this.cursor) return;
    const gk = key(this.cursor.x, this.cursor.y);
    const i = this.board.belts.findIndex((b) => b.a === gk || b.b === gk);
    if (i >= 0) fn(i);
  }

  private keyLever(fn: (i: number) => void) {
    if (this.mode !== 'edit' || !this.cursor) return;
    const i = this.nearestSlot(this.cursor.x);
    if (i >= 0 && this.board.levers.has(i)) fn(i);
  }

  private keyRemove() {
    if (this.mode !== 'edit' || !this.cursor) return;
    const c = this.cursor;
    const gk = key(c.x, c.y);
    const g = this.board.gears.get(gk);
    if (g && !g.fixed) {
      this.pickUp(c.x, c.y);
      this.tool = null;
      this.refreshHud();
      return;
    }
    const bi = this.board.belts.findIndex((b) => b.a === gk || b.b === gk);
    if (bi >= 0) {
      this.removeBelt(bi);
      return;
    }
    const li = this.nearestSlot(c.x);
    if (li >= 0 && this.board.levers.has(li)) this.removeLever(li);
  }

  // ---------- run ----------

  run() {
    if (this.blocked()) return;
    this.closePop();
    if (this.mode === 'run') {
      this.backToEdit();
      return;
    }
    if (this.mode === 'fail') {
      this.backToEdit();
      return;
    }
    if (this.mode !== 'edit') return;
    this.mech = this.board.evaluate();
    if (this.mech.jammed.size) {
      this.jamT = 1.4;
      this.app.audio.play('jam');
      this.app.toast('Jammed! Those gears are pushing against each other. Take one off.');
      this.shake(this.hud.run);
      return;
    }
    this.beltFrom = null;
    this.sim = new RunSim(this.lv, this.board, this.mech);
    this.evIdx = 0;
    this.simLast = performance.now();
    this.mode = 'run';
    this.runs++;
    this.diag = null;
    this.hover = null;
    this.goalViews = this.scene.goals.map(() => ({ drink: 0, bloom: 0 }));
    this.app.audio.play('run');
    this.app.hideToast();
    this.refreshHud();
  }

  backToEdit() {
    if (this.mode === 'won') return;
    this.mode = 'edit';
    this.sim = null;
    this.diag = null;
    this.goalViews = this.scene.goals.map(() => ({ drink: this.life, bloom: this.life }));
    this.refreshHud();
  }

  private finishRun() {
    this.hum(false);
    const sim = this.sim!;
    if (sim.done === 'win') {
      this.mode = 'won';
      this.refreshHud();
      // Save at once (leaving a level right after a win must still count it);
      // only the celebration waits.
      const rec = this.recordWin();
      window.setTimeout(() => this.onWin(rec), 300);
      return;
    }
    this.mode = 'fail';
    const diag: Diag[] = [];
    this.lv.devices.forEach((d, i) => {
      const st = this.mech.devices[i];
      if (st.ok) {
        const gi = this.scene.goals.findIndex((g) => g.dev === i);
        const bloomed = gi < 0 || sim.goals[gi].bloomedAt != null;
        diag.push({ dev: i, text: bloomed ? (d.kind === 'gate' ? 'Open ✓' : 'Just right ✓') : 'Missed', good: bloomed });
        return;
      }
      let text = WHY_TEXT[st.why] ?? 'Not right';
      if ((st.why === 'slow' || st.why === 'fast') && st.omega) {
        const got = speedLabel(frac(Math.abs(st.omega.n), st.omega.d));
        text = `${st.why === 'slow' ? 'Too slow' : 'Too fast'}: ${got}`;
      }
      diag.push({ dev: i, text, good: false });
    });
    this.diag = diag;
    this.app.audio.play('fail');
    this.refreshHud();
  }

  private handleEvents() {
    const sim = this.sim!;
    const a = this.app.audio;
    const look = LOOKS[this.lv.garden];
    while (this.evIdx < sim.events.length) {
      const ev = sim.events[this.evIdx++];
      switch (ev.kind) {
        case 'spray': {
          a.play('spray', { minGapMs: 60 });
          const d = this.lv.devices[ev.dev ?? 0];
          if (d && d.kind === 'pump') {
            const n = nozzle(this.lv, d);
            this.fx.splash(n.x, n.y, 4);
          }
          break;
        }
        case 'absorb':
          // Every drop that lands splashes, so a hit is visible, not just counted.
          this.fx.splash(ev.x, ev.y - 0.45, 4, '#bfe9ff');
          break;
        case 'bloom': {
          const gi = ev.goal ?? 0;
          a.play('bloom', { rate: 1 + 0.1 * gi });
          this.fx.bloom(ev.x, ev.y - 0.9, look.petals, 24);
          this.fx.ring(ev.x, ev.y - 0.9, '#ffffff', 0.4);
          break;
        }
        case 'launch':
          a.play('launch', { minGapMs: 90 });
          break;
        case 'pot':
          a.play('pot', { minGapMs: 80 });
          this.fx.puff(ev.x, ev.y, 5, '#7a5030');
          break;
        case 'splash':
          a.play('splash', { minGapMs: 140 });
          this.fx.splash(ev.x, ev.y, 7);
          break;
        case 'drip':
          this.fx.puff(ev.x, ev.y, 1, '#6e4a2a');
          break;
        case 'gate':
          a.play('gate');
          this.fx.puff(ev.x, ev.y + 1, 6, '#c9a36b');
          break;
        case 'thud':
          this.fx.puff(ev.x, ev.y, 4, '#7a5030');
          break;
        default:
          break;
      }
    }
  }

  // ---------- win ----------

  private recordWin() {
    const app = this.app;
    const lv = this.lv;
    const parts = this.board.partsUsed();
    const stars = starsFor(parts, this.par);
    const first = !app.progress.solved(lv.id);
    let earned = false;
    let gardenDone = false;
    const g = gardenOf(lv);
    const today = todayKey();
    const dailyWasLocked = !this.daily && app.progress.dailyLeft() > 0;
    app.progress.store.update((d) => {
      d.stars[lv.id] = Math.max(d.stars[lv.id] ?? 0, stars);
      d.best[lv.id] = Math.min(d.best[lv.id] ?? Infinity, parts);
      delete d.partial[lv.id];
      if (lv.id === 'meadow-01') d.tutorialDone = true;
      if (first) {
        d.totalSolved++;
        d.hintSolves++;
        if (d.hintSolves >= HINT_EVERY) {
          d.hintSolves = 0;
          if (d.hints < MAX_HINTS) {
            d.hints++;
            earned = true;
          }
        }
      }
      if (this.daily) {
        if (d.dailyLast !== today) {
          const y = new Date();
          y.setDate(y.getDate() - 1);
          d.dailyStreak = d.dailyLast === todayKey(y) ? d.dailyStreak + 1 : 1;
          d.dailyLast = today;
        }
        d.dailyBest[today] = Math.min(d.dailyBest[today] ?? Infinity, parts);
        for (const k of Object.keys(d.dailyBest)) if (k < todayKey(new Date(Date.now() - 8 * 86400000))) delete d.dailyBest[k];
      }
      if (g && !d.gardensCelebrated.includes(g.id) && g.levels.every((l) => d.stars[l.id] != null)) {
        d.gardensCelebrated.push(g.id);
        gardenDone = true;
      }
    }, true);
    // This win opened the Daily: offer it right on the result card.
    const dailyOpened = dailyWasLocked && app.progress.dailyLeft() === 0;
    return { stars, parts, first, earned, gardenDone, g, dailyOpened };
  }

  private onWin(rec: ReturnType<Game['recordWin']>) {
    if (this.destroyed) return;
    const app = this.app;
    const lv = this.lv;
    const { stars, parts, first, earned, gardenDone, g, dailyOpened } = rec;
    this.lifeTarget = 1;
    if (g) app.setBackdrop(g.bg, 1);
    else app.setBackdrop(app.backdropEl.dataset.url ?? './bg-meadow.jpg', 1);
    app.audio.play('solved');
    const look = LOOKS[lv.garden];
    const wb = this.scene.goals;
    for (const goal of wb) this.fx.bloom(goal.x, ground(lv) - 1, look.petals, 16);
    for (let i = 0; i < 3; i++) {
      const gx = wb[i % Math.max(1, wb.length)]?.x ?? lv.w / 2;
      this.fx.addFly(gx, ground(lv) - 2.2 - i * 0.4, 1.4 + i * 0.3, 0.6, look.petals[(i + 1) % look.petals.length]);
    }
    if (gardenDone) window.setTimeout(() => app.audio.play('garden'), 900);
    // The card comes up quickly; the bloom keeps playing behind it.
    window.setTimeout(() => this.showResults(stars, parts, first, earned, gardenDone, dailyOpened), 900);
  }

  private showResults(stars: number, parts: number, _first: boolean, earned: boolean, gardenDone: boolean, dailyOpened = false) {
    if (this.destroyed) return;
    const app = this.app;
    const lv = this.lv;
    const row = starRow(0);
    const starEls = [...row.querySelectorAll('.st')];
    starEls.forEach((el, i) => {
      if (i < stars)
        window.setTimeout(() => {
          el.classList.add('on', 'starpop');
          app.audio.play('star', { rate: 1 + i * 0.12 });
        }, 350 + i * 260);
    });
    const parLine =
      stars === 3 ? `${parts} part${parts === 1 ? '' : 's'}. As few as possible!` : `${parts} parts used. Can you do it with ${this.par}?`;
    const g = gardenOf(lv);
    const pumps = lv.devices.some((d) => d.kind === 'pump');
    const seeds = lv.devices.some((d) => d.kind === 'conveyor');
    const what = pumps && seeds ? 'Watered and planted!' : pumps ? 'The garden drinks!' : seeds ? 'Seeds in the pots!' : 'The gate is open!';
    const kicker = this.daily ? 'Daily machine fixed!' : gardenDone ? `${g?.name} is in full bloom!` : what;
    const next = button('primary', [icon(this.daily ? 'home' : 'next'), this.daily ? 'Home' : 'Next'], () => void app.goNext(lv, this.daily));
    const replay = button('secondary', [icon('restart'), stars < 3 ? 'Try for 3 stars' : 'Play again'], () => void app.openLevel(lv.id, this.daily));
    const mapBtn = this.daily ? null : button('secondary', [icon('map'), 'Gardens'], () => app.showMap(lv.garden));
    const dailyBtn = dailyOpened ? button('secondary', [icon('calendar'), 'Daily Machine'], () => app.playDaily()) : null;
    const d = app.progress.d;
    const panel = h(
      'div.panel.solved',
      { role: 'dialog', 'aria-label': 'Solved' },
      h('p.kicker', {}, kicker),
      h('h2', {}, lv.name),
      row,
      h('p.sub', {}, parLine),
      this.daily ? h('p.note', {}, `Streak: ${d.dailyStreak} day${d.dailyStreak === 1 ? '' : 's'} · come back tomorrow for a new machine`) : null,
      earned ? h('p.note.earn', {}, icon('hint', 'ic sm'), ' +1 hint for fixing a new machine') : null,
      dailyOpened ? h('p.note.earn', {}, icon('calendar', 'ic sm'), ' The Daily Machine is open: a new mixed machine every day') : null,
      h('div.stack', {}, next, dailyBtn ?? (stars < 3 ? replay : null), mapBtn),
    );
    app.openModal(panel, 'side');
    this.resultCard = panel;
    this.layout();
  }

  // ---------- pause & hints ----------

  private enterPause() {
    this.paused = true;
    this.drag = null;
    this.hover = null;
    this.closePop();
  }

  resume() {
    this.app.closeModal();
    if (this.mode === 'won' || !this.paused) return;
    this.paused = false;
    this.last = performance.now();
    this.refreshHud();
  }

  pause() {
    if (this.mode === 'won' || this.paused || this.destroyed) return;
    this.enterPause();
    const g = gardenOf(this.lv);
    const restart = button('secondary', [icon('restart'), 'Clear board'], () => this.restart());
    restart.disabled = this.board.partsUsed() === 0;
    const panel = h(
      'div.panel',
      { role: 'dialog', 'aria-label': 'Paused' },
      h('h2', {}, 'Paused'),
      this.app.audioToggles(),
      h(
        'div.stack',
        {},
        button('primary', [icon('play'), 'Resume'], () => this.resume()),
        restart,
        this.daily ? null : button('secondary', [icon('map'), 'Gardens'], () => this.app.showMap(g?.id)),
        button('secondary', [icon('home'), 'Home'], () => this.app.showTitle()),
      ),
      this.app.touch ? null : h('p.keys', {}, 'Keys: 1 2 3 gears · B belt · L lever · arrows + Space place · T twist · F flip · X remove · R run · Z undo · H hint · P pause'),
    );
    this.app.openModal(panel);
  }

  openHints() {
    if (this.mode === 'won' || this.destroyed) return;
    if (this.mode === 'run') this.backToEdit();
    if (!this.paused) this.enterPause();
    this.renderHintPanel();
  }

  private renderHintPanel() {
    const d = this.app.progress.d;
    const bulbs = h(
      'div.bulbs',
      { 'aria-label': `${d.hints} of ${MAX_HINTS} hints` },
      ...Array.from({ length: MAX_HINTS }, (_, i) => icon('hint', 'ic bulb' + (i < d.hints ? ' lit' : ''))),
    );
    const body: (HTMLElement | null)[] = [];
    body.push(
      h(
        'div.stack',
        {},
        button('secondary', [icon('gear'), 'How gears work', h('span.free', {}, 'Free')], () => this.showRules()),
      ),
    );
    if (d.hints > 0) {
      body.push(
        h(
          'div.stack',
          {},
          button('primary alt', [icon('hint'), 'Fit one part for me'], () => this.useHint()),
          button('secondary', 'Back to the machine', () => this.resume()),
        ),
        h('p.note', {}, `A hint fits one part of a working machine and takes off parts that are in its way. Every new machine you fix earns a hint back (up to ${MAX_HINTS}).`),
      );
    } else {
      body.push(
        h('p', {}, 'You’re out of hints.'),
        h('p.note', {}, `Every new machine you fix earns a hint (up to ${MAX_HINTS}). Stuck? Try another open machine, then come back to this one.`),
        h(
          'div.stack',
          {},
          button('primary', 'Back to the machine', () => this.resume()),
          this.daily ? null : button('secondary', [icon('map'), 'Gardens'], () => this.app.showMap(gardenOf(this.lv)?.id)),
        ),
      );
    }
    const panel = h('div.panel', { role: 'dialog', 'aria-label': 'Hints' }, h('h2', {}, 'Hints'), bulbs, ...body);
    this.app.openModal(panel);
  }

  private showRules() {
    const rule = (iconEl: Element, text: string) => h('li', {}, iconEl, h('span', {}, text));
    const panel = h(
      'div.panel.rules',
      { role: 'dialog', 'aria-label': 'How gears work' },
      h('h2', {}, 'How gears work'),
      h(
        'ul.rules',
        {},
        rule(icon('gear', 'ic'), 'Gears that touch turn opposite ways.'),
        rule(gearIcon(3), 'Big gear turning a small one: faster. Small turning big: slower.'),
        rule(gearIcon(2), 'Only the gear on the wheel and the gear on the machine set the speed. Gears in between just pass it on.'),
        rule(beltIcon(), 'A belt keeps the direction. A twisted belt flips it.'),
        rule(icon('star', 'ic'), 'Fewer parts, more stars.'),
      ),
      h('div.stack', {}, button('primary', 'Got it', () => this.resume())),
    );
    this.app.openModal(panel);
  }

  private partSig(p: Placement): string {
    if (p.t === 'gear') return `g${p.x},${p.y},${p.r}`;
    if (p.t === 'belt') {
      const [a, b] = [p.a.join(','), p.b.join(',')].sort();
      return `b${a}|${b}|${p.crossed ? 1 : 0}`;
    }
    return `l${p.slot},${p.tilt}`;
  }

  /** Spend a hint: clear parts that don't fit the known solution, then fit its next part. */
  useHint() {
    const app = this.app;
    const sol = this.lv.solution;
    const want = new Set(sol.map((p) => this.partSig(p)));
    const have = this.board.placements();
    const keep = have.filter((p) => want.has(this.partSig(p)));
    const removed = have.length - keep.length;
    const haveSig = new Set(keep.map((p) => this.partSig(p)));
    const order = [...sol.filter((p) => p.t === 'gear'), ...sol.filter((p) => p.t === 'belt'), ...sol.filter((p) => p.t === 'lever')];
    const next = order.find((p) => !haveSig.has(this.partSig(p)));
    if (!next && !removed) {
      this.resume();
      app.toast('This machine should already work. Press Run!');
      return;
    }
    app.progress.store.update((d) => {
      d.hints--;
    }, true);
    this.resume();
    if (this.mode !== 'edit') this.backToEdit();
    this.snapshot();
    const nb = new Board(this.lv);
    for (const p of keep.filter((q) => q.t === 'gear')) nb.apply(p);
    for (const p of keep.filter((q) => q.t !== 'gear')) nb.apply(p);
    if (next) nb.apply(next);
    nb.alignAll();
    this.board = nb;
    app.audio.play('hint');
    if (next) {
      const at = next.t === 'gear' ? { x: next.x, y: next.y } : next.t === 'belt' ? { x: (next.a[0] + next.b[0]) / 2, y: (next.a[1] + next.b[1]) / 2 } : { x: this.lv.slots![next.slot].x, y: ground(this.lv) - this.lv.slots![next.slot].up };
      this.fx.sparkles(at.x, at.y, 14);
      this.fx.ring(at.x, at.y, '#fff6c8', next.t === 'gear' ? next.r + 0.4 : 0.8);
    }
    this.tool = null;
    this.beltFrom = null;
    this.changed();
    const why = next ? this.hintWhy(next) : 'Now press Run!';
    app.toast(removed ? `Took off ${removed} part${removed === 1 ? '' : 's'} that didn’t fit. ${why}` : why, 4200);
  }

  /** One line on why the hinted part works, so a hint teaches as well as helps. */
  private hintWhy(p: Placement): string {
    if (p.t === 'gear') {
      const size = ['small', 'medium', 'large'][p.r - 1];
      const dev = this.lv.devices.find((d) => d.x === p.x && d.y === p.y);
      if (dev?.kind === 'gate') return `A ${size} gear on the winch: turned the arrow’s way, it lifts the gate.`;
      if (dev) return `A ${size} gear on the ${dev.kind} turns it at ${speedLabel(frac(dev.speed[0], dev.speed[1]))}, the speed its badge asks for.`;
      return `A ${size} gear here passes the turn along and flips its direction.`;
    }
    if (p.t === 'belt') return p.crossed ? 'A twisted belt: the far gear turns the other way.' : 'A belt: both gears turn the same way, far apart.';
    return 'There: one part of a working machine.';
  }

  // ---------- tutorial ----------

  private tutorialStep(): number {
    const sol = this.lv.solution[0];
    if (sol && sol.t === 'gear' && this.board.gears.get(key(sol.x, sol.y))?.r === sol.r) return 2;
    return this.tool === (sol && sol.t === 'gear' ? sol.r : 1) ? 1 : 0;
  }

  private placeHand() {
    const hand = this.hand;
    if (!hand) return;
    if (!this.tutorial || this.mode !== 'edit' || this.paused || this.app.modalOpen) {
      hand.style.display = 'none';
      return;
    }
    const s = this.tutorialStep();
    let x = 0;
    let y = 0;
    if (s === 0) {
      const b = this.hud.tools.values().next().value?.getBoundingClientRect();
      if (!b) return;
      x = b.left + b.width / 2;
      y = b.top + b.height / 2;
    } else if (s === 1) {
      const sol = this.lv.solution[0] as { x: number; y: number };
      const p = this.scene.pegXY(sol.x, sol.y);
      x = p.x;
      y = p.y;
    } else {
      const b = this.hud.run.getBoundingClientRect();
      x = b.left + b.width / 2;
      y = b.top + b.height / 2;
    }
    hand.style.display = '';
    hand.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  // ---------- frame ----------

  /** Advance the run by real elapsed time (called by the frame and, when frames stall, by a timer). */
  private tickSim(now: number) {
    if (this.destroyed || this.mode !== 'run' || !this.sim) return;
    if (this.paused || document.hidden) {
      this.simLast = now;
      return;
    }
    const sdt = Math.min(0.25, Math.max(0, (now - this.simLast) / 1000));
    this.simLast = now;
    this.sim.advance(sdt, 16);
    this.handleEvents();
    if (this.sim.done) this.finishRun();
  }

  private frame = (now: number) => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.lastFrame = now;
    const frozen = this.paused;
    if (frozen) this.simLast = now;
    this.hum(!frozen && this.mode === 'run' && !!this.sim && !this.sim.done);
    if (!frozen) {
      this.time += dt;
      if (this.mode === 'run' && this.sim) {
        this.tickSim(now);
        const sim = this.sim;
        this.goalViews = sim.goals.map((g, i) => {
          const prev = this.goalViews[i] ?? { drink: 0, bloom: 0 };
          const drink = Math.min(1, g.drops / BLOOM_DROPS);
          const bloom = g.bloomedAt != null ? Math.min(1, prev.bloom + dt * 2.2) : 0;
          return { drink: prev.drink + (drink - prev.drink) * Math.min(1, dt * 8), bloom };
        });
      } else if (this.mode === 'won') {
        this.goalViews = this.goalViews.map((g) => ({ drink: 1, bloom: Math.min(1, g.bloom + dt * 2) }));
      }
      const powered = this.mech.sourcesLive.some(Boolean) || this.lv.sources.length > 0;
      const target = this.mode === 'run' ? 2.6 * (this.sim?.spin() ?? 1) : this.mode === 'won' ? 1.6 : this.mode === 'fail' ? 0.25 : powered ? 0.7 : 0;
      this.rate += (target - this.rate) * Math.min(1, dt * 3);
      this.theta += this.rate * dt;
      // The colour floods back quickly on a win, mostly before the card is up.
      this.life += (this.lifeTarget - this.life) * Math.min(1, dt * (this.mode === 'won' ? 2.4 : 1.2));
      this.jamT = this.mech.jammed.size ? 1 : Math.max(0, this.jamT - dt);
      this.fx.update(dt);
    }
    this.scene.draw(this.drawState());
    this.placeHand();
  };

  drawState(): DrawState {
    const sim = this.sim;
    const gateRise = this.lv.devices.map(() => 0);
    if (sim) for (const gt of sim.gates) gateRise[gt.dev] = gt.rise;
    else if (this.mode === 'won' || this.life >= 1) this.lv.devices.forEach((d, i) => d.kind === 'gate' && (gateRise[i] = 2.7));
    return {
      board: this.board,
      mech: this.mech,
      run: sim && (this.mode === 'run' || this.mode === 'fail' || this.mode === 'won') ? { t: sim.t, drops: sim.dropViews(), seeds: sim.seedViews(), gateRise, spin: sim.spin() } : null,
      theta: this.theta,
      goals: this.goalViews,
      life: this.life,
      time: this.time,
      hl: this.highlight(),
      diag: this.diag,
      fx: this.fx,
      jamT: this.jamT,
    };
  }

  private highlight(): Highlight {
    const t = this.tool;
    const hl: Highlight = {
      valid: [],
      ghost: null,
      cursor: this.cursor,
      beltFrom: this.beltFrom,
      beltTargets: [],
      slots: [],
      pulseAxles: typeof t === 'number' && this.mode === 'edit',
      picked: this.popFor || null,
    };
    if (this.mode !== 'edit') return hl;
    if (typeof t === 'number') {
      const sig = `${t}|${this.board.encode()}`;
      if (this.validCache.sig !== sig) {
        const list: Highlight['valid'] = [];
        for (let y = 0; y < this.lv.h; y++)
          for (let x = 0; x < this.lv.w; x++) {
            if (!this.board.hasPeg(x, y) || this.board.gears.has(key(x, y))) continue;
            const chk = this.board.canPlaceGear(x, y, t);
            if (chk.ok) list.push({ x, y, mesh: chk.meshes.length > 0 });
          }
        this.validCache = { sig, list };
      }
      hl.valid = this.validCache.list;
      const at = this.hover ?? (this.cursor && this.drag == null ? this.cursor : null);
      if (at && !this.board.gears.has(key(at.x, at.y))) {
        hl.ghost = { x: at.x, y: at.y, r: t, ok: this.validCache.list.some((v) => v.x === at.x && v.y === at.y) };
      }
    }
    if (this.drag?.started && this.drag.from === 'board' && this.hover) {
      hl.ghost = { x: this.hover.x, y: this.hover.y, r: this.drag.r, ok: this.board.canPlaceGear(this.hover.x, this.hover.y, this.drag.r).ok };
    }
    if (t === 'belt') {
      for (const k of this.board.gears.keys()) {
        if (k === this.beltFrom) continue;
        if (!this.beltFrom || this.board.canBelt(this.beltFrom, k).ok) hl.beltTargets.push(k);
      }
    }
    if (t === 'lever') (this.lv.slots ?? []).forEach((_, i) => !this.board.levers.has(i) && hl.slots.push(i));
    return hl;
  }
}
