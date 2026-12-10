import type { App, PlayTarget } from '../app.ts';
import type { Engine } from '../engine.ts';
import { Solver } from '../logic/solver.ts';
import { DIRS, isOpen, openDirs, pathDirs, type Puzzle } from '../logic/puzzle.ts';
import { h, button } from '../ui/dom.ts';
import { icon } from '../ui/icons.ts';
import { pieceColor } from '../render/palette.ts';
import { HINT_RECHARGE_MS, type Move } from '../progress.ts';
import { SETS, ALL, TOTAL, type Entry } from '../catalog.ts';
import { todayKey } from '../daily.ts';
import { PITCH_MAX } from '../render/stage.ts';
import type { Pick } from '../render/board.ts';
import type { Insets } from '../render/stage.ts';

const DEFAULT_PITCH = 0.62;

interface TrayItem {
  k: number;
  btn: HTMLButtonElement;
  canvas: HTMLCanvasElement;
}

type Drag =
  | { mode: 'orbit'; id: number; x: number; y: number; sx: number; sy: number; moved: boolean; pick: Pick }
  | { mode: 'arrow'; id: number; sx: number; sy: number; dir: number }
  | { mode: 'ghost'; id: number; sx: number; sy: number; dir: number | null }
  | { mode: 'tray'; id: number; sx: number; sy: number; k: number; out: boolean; dir: number | null; overGhost: boolean };

/** Keys that pick tray pieces, in tray order (the top row of a keyboard). */
const NUM_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-'];

/** One puzzle being played: state, HUD, input, and the moments in between. */
export class Session {
  readonly p: Puzzle;
  readonly solver: Solver;
  readonly entry: Entry;
  readonly daily: string | null;
  placed = 0;
  history: Move[] = [];
  selected: number | null = null;
  busy = false;
  done = false;
  usedUndo = false;
  usedHint = false;
  private el: HTMLElement;
  private top: HTMLElement;
  private dock: HTMLElement;
  private tray: HTMLElement;
  private toolsL: HTMLElement;
  private toolsR: HTMLElement;
  private items: TrayItem[] = [];
  private hintBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private restartBtn: HTMLButtonElement;
  private coach: HTMLElement;
  private coachTarget: (() => { x: number; y: number } | null) | null = null;
  private dragGhost: HTMLElement | null = null;
  private drag: Drag | null = null;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinch: { d: number; zoom: number } | null = null;
  private keyFocus = false;
  private hintTimer = 0;
  private offResize: () => void;
  private destroyed = false;
  private cleanup: (() => void)[] = [];

  constructor(
    readonly app: App,
    readonly engine: Engine,
    t: PlayTarget,
  ) {
    this.entry = t.entry;
    this.daily = t.daily ?? null;
    this.p = t.entry.puzzle;
    this.solver = new Solver(this.p);

    const board = engine.board;
    board.load(this.p, 0);
    engine.thumbs.load(this.p);
    engine.stage.zoom = 1.12;
    engine.stage.yaw = 0.62;
    engine.stage.pitch = DEFAULT_PITCH;

    // ----- HUD -----
    const back = button('round', icon('back'), () => this.leave(), { 'aria-label': 'Back to levels', title: 'Levels (Esc)' });
    const setName = this.daily ? `Daily · ${this.daily}` : SETS[this.entry.set].name;
    const title = h(
      'div.ptitle',
      {},
      h('span.lvl', { style: `background:${this.daily ? '#2f7fe0' : SETS[this.entry.set]?.accent ?? '#e8473d'}` }, this.entry.label),
      h('span.names', {}, h('span.name', {}, this.p.name), h('span.setname', {}, setName)),
    );
    this.hintBtn = button('round hint', [icon('hint'), h('span.ring')], () => this.hint(), { 'aria-label': 'Hint', title: 'Hint (H)' });
    this.top = h('div.topbar', { 'data-inset': '' }, back, title, this.hintBtn);

    this.undoBtn = button('round', icon('undo'), () => void this.undo(), { 'aria-label': 'Undo', title: 'Undo (Z)' });
    this.restartBtn = button('round', icon('restart'), () => void this.restart(), { 'aria-label': 'Start over', title: 'Start over (R)' });
    const turnL = button('round', icon('turnL'), () => this.turn(-1), { 'aria-label': 'Turn left', title: 'Turn (Q)' });
    const turnR = button('round', icon('turnR'), () => this.turn(1), { 'aria-label': 'Turn right', title: 'Turn (E)' });
    const topV = button('round', icon('top'), () => this.toggleTop(), { 'aria-label': 'Top view', title: 'Top view (T)' });
    this.toolsL = h('div.tools.left', { 'data-inset': '' }, this.undoBtn, this.restartBtn);
    this.toolsR = h('div.tools.right', { 'data-inset': '' }, turnL, topV, turnR);
    this.tray = h('div.tray', { 'data-inset': '', role: 'toolbar', 'aria-label': 'Pieces' });
    this.dock = h('div.dock', {}, this.toolsL, this.tray, this.toolsR);
    this.coach = h('div.coach', { 'aria-hidden': 'true' }, h('div.hand', {}, icon('hand', 'ic hand-ic')), h('div.bubble'));
    this.el = h('div.screen.play', {}, this.top, this.dock, this.coach);
    app.screenEl.append(this.el);

    this.buildTray();
    // Every puzzle starts with a hint ready; it recharges within the puzzle.
    if (app.progress.d.hintReadyAt > Date.now()) app.progress.store.update((d) => (d.hintReadyAt = 0));
    // Resume a puzzle left half-done.
    const saved = app.progress.d.partial[this.p.id];
    if (saved && saved.length) this.restore(saved);
    this.refresh();
    this.relayout();
    this.offResize = app.onResize(() => this.relayout());

    // ----- input -----
    const canvas = app.stageEl;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, ev: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, opts);
      this.cleanup.push(() => t.removeEventListener(ev, fn as EventListener, opts));
    };
    on(canvas, 'pointerdown', (e) => this.down(e));
    on(window, 'pointermove', (e) => this.move(e));
    on(window, 'pointerup', (e) => this.up(e));
    on(window, 'pointercancel', (e) => this.up(e, true));
    on(canvas, 'wheel', (e) => {
      e.preventDefault();
      this.engine.stage.setZoom(this.engine.stage.zoom * Math.pow(0.999, e.deltaY));
    }, { passive: false });
    on(window, 'keydown', (e) => this.key(e));

    this.hintTimer = window.setInterval(() => this.refreshHint(), 250);
    this.introCoach();
  }

  destroy() {
    this.destroyed = true;
    for (const c of this.cleanup) c();
    this.offResize();
    clearInterval(this.hintTimer);
    this.dragGhost?.remove();
    this.engine.board.stopSpin();
    this.engine.board.clear();
    this.app.stageEl.style.cursor = '';
    this.el.remove();
  }

  // ---------- layout ----------

  relayout() {
    if (this.destroyed) return;
    requestAnimationFrame(() => {
      if (this.destroyed) return;
      this.engine.stage.setInsets(this.hudInsets());
      this.drawThumbs();
      this.placeCoach();
    });
  }

  /** Room the HUD takes on each side, for framing the puzzle. */
  private hudInsets(): Insets {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const m = 6;
    const r = (el: Element) => el.getBoundingClientRect();
    const ins: Insets = { top: r(this.top).bottom + m, right: m, bottom: m, left: m };
    if (this.app.root.classList.contains('short') && this.app.landscape) {
      ins.left = r(this.toolsL).right + m;
      ins.right = W - Math.min(r(this.tray).left, r(this.toolsR).left) + m;
    } else {
      const tops = [this.tray, this.toolsL, this.toolsR].map((e) => r(e)).filter((b) => b.height > 0).map((b) => b.top);
      ins.bottom = H - Math.min(...tops) + m;
    }
    return ins;
  }

  onCameraSettle() {
    this.drawThumbs();
  }

  onCameraMove() {
    this.placeCoach();
  }

  // ---------- tray ----------

  private buildTray() {
    this.tray.replaceChildren();
    this.tray.classList.toggle('many', this.p.pieces.length > 8);
    this.items = [];
    this.p.pieces.forEach((pc, k) => {
      const canvas = h('canvas', { width: 160, height: 160 });
      const btn = h(
        'button.piece',
        { type: 'button', 'aria-label': pc.key ? 'Gold key piece' : `Piece ${k + 1}`, style: `--pc:${pieceColor(k, pc.key)}` },
        canvas,
        h('span.num', {}, ''),
        pc.key ? h('span.tag.keytag', {}, icon('key')) : null,
        h('span.tag.stuck', {}, icon('x')),
      );
      btn.addEventListener('pointerdown', (e) => this.trayDown(e, k));
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        // Pointer users are handled in trayDown; this is for keyboard activation.
        if ((e as MouseEvent).detail === 0) this.choose(k);
      });
      this.tray.append(btn);
      this.items.push({ k, btn, canvas });
    });
  }

  private drawThumbs() {
    const st = this.engine.stage;
    for (const it of this.items) {
      if (this.placed & (1 << it.k)) continue;
      this.engine.thumbs.draw(it.k, st.yaw, st.pitch, it.canvas);
    }
  }

  /** Visible tray pieces in order (for number keys and Tab). */
  private trayOrder(): number[] {
    return this.items.filter((it) => !(this.placed & (1 << it.k))).map((it) => it.k);
  }

  private refresh() {
    const order = this.trayOrder();
    const keyWaiting = order.length > 1;
    for (const it of this.items) {
      const placed = (this.placed & (1 << it.k)) !== 0;
      it.btn.hidden = placed;
      it.btn.classList.toggle('sel', this.selected === it.k);
      const isKey = this.p.pieces[it.k].key;
      it.btn.classList.toggle('waiting', isKey && keyWaiting);
      const stuck = !placed && !isKey && openDirs(this.p, it.k, this.placed).length === 0;
      it.btn.classList.toggle('stuck', stuck);
      const n = order.indexOf(it.k);
      (it.btn.querySelector('.num') as HTMLElement).textContent = n >= 0 && n < NUM_KEYS.length ? NUM_KEYS[n] : '';
    }
    this.undoBtn.disabled = this.history.length === 0 || this.done;
    this.restartBtn.disabled = this.history.length === 0 || this.done;
    const stuck = this.isStuck();
    this.undoBtn.classList.toggle('pulse', stuck && !this.done);
    this.refreshHint();
  }

  private isStuck(): boolean {
    return this.solver.stranded(this.placed);
  }

  private refreshHint() {
    const left = this.app.progress.d.hintReadyAt - Date.now();
    const ready = left <= 0;
    this.hintBtn.classList.toggle('charging', !ready);
    this.hintBtn.style.setProperty('--charge', String(ready ? 1 : 1 - left / HINT_RECHARGE_MS));
    this.hintBtn.disabled = this.done;
  }

  // ---------- selection & moves ----------

  choose(k: number | null) {
    if (this.done) return;
    if (k != null && this.placed & (1 << k)) return;
    if (k != null && this.p.pieces[k].key && this.trayOrder().length > 1) {
      this.app.audio.play('nope');
      this.items[k].btn.classList.remove('shake');
      void this.items[k].btn.offsetWidth;
      this.items[k].btn.classList.add('shake');
      this.say('The gold key goes in last', this.items[k].btn, 1800);
      return;
    }
    if (k != null && k !== this.selected) this.app.audio.play('select');
    this.selected = k;
    this.engine.board.select(k, this.placed);
    if (k != null) {
      // Preselect a path for keyboard users.
      if (this.keyFocus) {
        const dirs = this.engine.board.arrowDirs();
        const first = dirs.find((d) => d.open) ?? dirs[0];
        if (first) this.engine.board.setFocus(first.dir);
      }
    }
    this.refresh();
    this.stepCoach();
  }

  /** Slide the selected piece along a path; bump if it's blocked. */
  async act(k: number, d: number) {
    if (this.busy || this.done) return;
    if (!pathDirs(this.p, k).includes(d)) return;
    this.busy = true;
    this.hideCoach();
    const board = this.engine.board;
    const audio = this.app.audio;
    if (isOpen(this.p, k, d, this.placed)) {
      audio.play('slide', { rate: 0.95 + Math.random() * 0.1 });
      const isKey = this.p.pieces[k].key;
      await board.slideIn(k, d);
      if (this.destroyed) return;
      this.placed |= 1 << k;
      this.history.push({ piece: k, dir: d });
      const prog = this.history.length / this.p.pieces.length;
      if (isKey) audio.play('lock');
      else audio.play('place', { rate: 0.94 + prog * 0.22 });
      this.selected = null;
      this.save();
      this.refresh();
      this.busy = false;
      if (this.placed === this.solver.full) {
        void this.finish();
        return;
      }
      if (this.isStuck()) this.onStuck();
      else if (this.trayOrder().length === 1) {
        // Only the key is left: hand it over.
        this.choose(this.p.keyIndex);
      }
      this.stepCoach();
    } else {
      audio.play('slide', { rate: 0.9 });
      const bumped = board.bump(k, d);
      window.setTimeout(() => audio.play('bonk'), 120);
      await bumped;
      this.busy = false;
      if (this.destroyed) return;
      if (!this.app.progress.tip('bump')) {
        this.app.progress.markTip('bump');
        this.say('Blocked! The striped cells show what is in the way', null, 2600);
      }
    }
  }

  /** Slide in by whichever path is open (tap on the ghost, Enter with no path picked). */
  private actAny(k: number) {
    const dirs = pathDirs(this.p, k);
    const open = dirs.filter((d) => isOpen(this.p, k, d, this.placed));
    // Prefer dropping in from the top: it reads best.
    const d = open.includes(2) ? 2 : open[0] ?? dirs[0];
    if (d != null) void this.act(k, d);
  }

  async undo() {
    if (this.busy || this.done) return;
    const m = this.history.pop();
    if (!m) {
      this.app.audio.play('nope');
      return;
    }
    this.busy = true;
    this.usedUndo = true;
    this.engine.board.select(null, this.placed);
    this.selected = null;
    this.app.audio.play('undo');
    this.placed &= ~(1 << m.piece);
    this.refresh();
    await this.engine.board.slideOut(m.piece, m.dir);
    if (this.destroyed) return;
    this.busy = false;
    this.save();
    this.drawThumbs();
    this.refresh();
    this.stepCoach();
  }

  async restart() {
    if (this.busy || this.done || !this.history.length) return;
    this.busy = true;
    this.usedUndo = true;
    this.engine.board.select(null, this.placed);
    this.selected = null;
    this.app.audio.play('undo', { rate: 0.85 });
    const moves = [...this.history].reverse();
    this.history = [];
    this.placed = 0;
    this.refresh();
    await Promise.all(
      moves.map((m, i) => new Promise<void>((r) => setTimeout(() => void this.engine.board.slideOut(m.piece, m.dir).then(r), i * 55))),
    );
    if (this.destroyed) return;
    this.busy = false;
    this.save();
    this.drawThumbs();
    this.refresh();
    this.stepCoach();
  }

  private restore(moves: Move[]) {
    let placed = 0;
    const good: Move[] = [];
    for (const m of moves) {
      if (m.piece >= this.p.pieces.length || placed & (1 << m.piece)) break;
      if (!this.solver.allowed(m.piece, placed) || !isOpen(this.p, m.piece, m.dir, placed)) break;
      placed |= 1 << m.piece;
      good.push(m);
    }
    if (placed === this.solver.full) return;
    this.placed = placed;
    this.history = good;
    this.engine.board.setPlaced(placed);
  }

  private save() {
    if (this.done) return;
    const id = this.p.id;
    const moves = this.history.map((m) => ({ ...m }));
    this.app.progress.store.update((d) => {
      if (moves.length) d.partial[id] = moves;
      else delete d.partial[id];
    });
  }

  private onStuck() {
    this.app.audio.play('nope', { rate: 0.9 });
    if (this.app.progress.d.tips.filter((t) => t === 'stuck').length === 0) {
      this.app.progress.markTip('stuck');
      this.say('Stuck! A brick has no way in now. Undo', this.undoBtn, 3200);
    }
  }

  // ---------- hint ----------

  async hint() {
    if (this.busy || this.done) return;
    const left = this.app.progress.d.hintReadyAt - Date.now();
    if (left > 0) {
      this.app.audio.play('nope');
      this.app.toast(`Hint ready in ${Math.ceil(left / 1000)} s`);
      return;
    }
    this.usedHint = true;
    this.app.progress.store.update((d) => (d.hintReadyAt = Date.now() + HINT_RECHARGE_MS));
    this.app.audio.play('hint');
    // Rewind out of a dead end first.
    let back = 0;
    while (!this.solver.good(this.placed) && this.history.length) {
      const m = this.history.pop()!;
      this.placed &= ~(1 << m.piece);
      back++;
      this.engine.board.select(null, this.placed);
      this.selected = null;
      this.refresh();
      this.busy = true;
      await this.engine.board.slideOut(m.piece, m.dir);
      this.busy = false;
      if (this.destroyed) return;
    }
    if (back) {
      this.usedUndo = true;
      this.save();
      this.drawThumbs();
    }
    const next = this.solver.nextMove(this.placed);
    this.refresh();
    if (!next) return;
    this.selected = next.piece;
    this.engine.board.select(next.piece, this.placed);
    this.engine.board.setFocus(next.dir);
    this.refresh();
    const why = back === 0 ? '' : back === 1 ? 'Dead end, so one brick came back out. ' : `Dead end, so ${back} bricks came back out. `;
    this.showCoach(() => this.engine.board.arrowScreen(next.dir), `${why}Next: this brick, along this arrow`, true);
  }

  // ---------- finish ----------

  private async finish() {
    this.done = true;
    this.el.classList.add('done');
    this.hideCoach();
    this.refresh();
    const stars = this.usedHint ? 1 : this.usedUndo ? 2 : 3;
    const app = this.app;
    const wasSolved = app.progress.solved(this.p.id);
    if (this.daily) {
      const key = this.daily;
      app.progress.store.update((d) => {
        const yest = new Date();
        yest.setDate(yest.getDate() - 1);
        const y = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;
        if (d.dailyLast !== key) d.dailyStreak = d.dailyLast === y ? d.dailyStreak + 1 : 1;
        d.dailyLast = key;
        d.daily[key] = Math.max(d.daily[key] ?? 0, stars);
        delete d.partial[this.p.id];
        // Keep the last few weeks only.
        const keys = Object.keys(d.daily).sort();
        while (keys.length > 40) delete d.daily[keys.shift()!];
      }, true);
    } else app.progress.record(this.p.id, stars);

    let setDone = false;
    if (!this.daily && !wasSolved) {
      const set = SETS[this.entry.set];
      if (set.entries.every((e) => app.progress.solved(e.puzzle.id)) && !app.progress.d.setsCelebrated.includes(set.id)) {
        setDone = true;
        app.progress.store.update((d) => d.setsCelebrated.push(set.id), true);
      }
    }

    await this.engine.board.celebrate((i) => app.audio.play('tick', { rate: 1 + i * 0.07, gain: 0.8, minGapMs: 0 }));
    if (this.destroyed) return;
    app.audio.play(setDone ? 'set_done' : 'solved');
    this.result(stars, setDone);
  }

  private nextEntry(): Entry | null {
    if (this.daily) return null;
    const i = ALL.indexOf(this.entry);
    for (let j = i + 1; j < ALL.length; j++) if (this.app.isOpen(ALL[j])) return ALL[j];
    // Past the end: send them back to anything they skipped.
    const back = this.app.nextUnsolved();
    return this.app.progress.solved(back.puzzle.id) ? null : back;
  }

  private result(stars: number, setDone: boolean) {
    const app = this.app;
    const starRow = h(
      'div.stars',
      {},
      ...[0, 1, 2].map((i) => h(`span.star${i < stars ? '.on' : ''}`, { style: `animation-delay:${0.15 + i * 0.18}s` }, icon('star'))),
    );
    const line = (ok: boolean, text: string) => h(`li${ok ? '.ok' : ''}`, {}, icon(ok ? 'check' : 'x', 'ic sm'), text);
    const list = h('ul.crit', {}, line(true, 'Locked'), line(!this.usedHint, 'No hints'), line(!this.usedUndo, 'No undos'));
    const next = this.nextEntry();
    const dailyNext = !this.daily && !next && app.dailyOpen() && !(app.progress.d.daily[todayKey()] > 0);
    const set = this.daily ? null : SETS[this.entry.set];
    const allDone = setDone && app.solvedCount() === TOTAL;
    const head = allDone ? `All ${TOTAL} locked!` : setDone ? `${set!.name} complete!` : this.daily ? 'Daily locked!' : 'Locked!';
    const sub = this.daily
      ? `Streak: ${app.progress.d.dailyStreak} day${app.progress.d.dailyStreak === 1 ? '' : 's'}. A new one tomorrow.`
      : `${this.entry.label} · ${this.p.name}`;
    const buttons = h(
      'div.row',
      {},
      button('secondary', [icon('grid'), 'Levels'], () => app.showLevels()),
      button('secondary', [icon('restart'), 'Replay'], () => (this.daily ? void app.playDaily() : void app.play(this.entry))),
      next
        ? button('primary', ['Next', icon('next')], () => void app.play(next))
        : dailyNext
          ? button('primary', [icon('calendar'), 'Daily'], () => void app.playDaily())
          : null,
    );
    const card = h('div.card.result', { role: 'dialog', 'aria-label': head }, h('h2', {}, head), h('p.sub', {}, sub), starRow, list, buttons);
    // The modal sits low so the spinning block stays visible above it.
    app.openModal(h('div.result-wrap', {}, card));
    requestAnimationFrame(() => this.engine.stage.setInsets(app.insetsAround([this.top, card], 8)));
    (buttons.querySelector('button.primary') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }

  leave() {
    this.save();
    this.app.showLevels();
  }

  // ---------- camera ----------

  turn(s: number) {
    const st = this.engine.stage;
    this.app.audio.play('turn', { minGapMs: 120 });
    st.turnTo(st.yaw + (s * Math.PI) / 2, st.pitch > 1.2 ? st.pitch : st.pitch);
    this.markTurned();
  }

  toggleTop() {
    const st = this.engine.stage;
    this.app.audio.play('turn', { minGapMs: 120 });
    st.turnTo(st.yaw, st.pitch > 1.1 ? DEFAULT_PITCH : PITCH_MAX);
    this.markTurned();
  }

  private markTurned() {
    if (!this.app.progress.d.turned) this.app.progress.store.update((d) => (d.turned = true));
    if (this.coachTip === 'turn') this.hideCoach();
  }

  // ---------- pointer input ----------

  private down(e: PointerEvent) {
    if (this.destroyed || this.app.modalEl.classList.contains('open')) return;
    this.keyFocus = false;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.engine.stage.zoom };
      if (this.drag?.mode === 'orbit') this.drag = null;
      return;
    }
    if (this.pointers.size > 2) return;
    const pick = this.done ? null : this.engine.board.pick(e.clientX, e.clientY);
    if (pick?.kind === 'arrow' && this.selected != null) {
      this.drag = { mode: 'arrow', id: e.pointerId, sx: e.clientX, sy: e.clientY, dir: pick.dir };
      this.engine.board.setFocus(pick.dir);
    } else if (pick?.kind === 'ghost' && this.selected != null) {
      this.drag = { mode: 'ghost', id: e.pointerId, sx: e.clientX, sy: e.clientY, dir: null };
    } else {
      this.drag = { mode: 'orbit', id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, pick };
    }
  }

  private move(e: PointerEvent) {
    if (this.destroyed) return;
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.engine.stage.setZoom(this.pinch.zoom * (d / Math.max(10, this.pinch.d)));
      return;
    }
    const dr = this.drag;
    if (!dr) {
      if (e.pointerType === 'mouse' && e.target === this.app.stageEl.querySelector('canvas')) this.hover(e);
      return;
    }
    if (dr.id !== e.pointerId) return;
    if (dr.mode === 'orbit') {
      const dx = e.clientX - dr.x;
      const dy = e.clientY - dr.y;
      if (!dr.moved && Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy) < 6) return;
      dr.moved = true;
      dr.x = e.clientX;
      dr.y = e.clientY;
      this.engine.stage.orbit(-dx * 0.0085, dy * 0.0065);
      this.markTurned();
    } else if (dr.mode === 'ghost') {
      const dir = this.flickDir(e.clientX - dr.sx, e.clientY - dr.sy);
      if (dir !== dr.dir) {
        dr.dir = dir;
        this.engine.board.setFocus(dir);
      }
    } else if (dr.mode === 'tray') {
      this.trayMove(e, dr);
    }
  }

  private up(e: PointerEvent, cancel = false) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    const dr = this.drag;
    if (!dr || dr.id !== e.pointerId) return;
    this.drag = null;
    if (cancel || this.destroyed) {
      this.dragGhost?.remove();
      this.dragGhost = null;
      return;
    }
    if (dr.mode === 'arrow') {
      const far = Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy) > 90;
      if (!far && this.selected != null) void this.act(this.selected, dr.dir);
      else this.engine.board.setFocus(null);
    } else if (dr.mode === 'ghost') {
      if (this.selected == null) return;
      const dist = Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy);
      if (dist > 22 && dr.dir != null) void this.act(this.selected, dr.dir);
      else if (dist <= 22) this.actAny(this.selected);
      else this.engine.board.setFocus(null);
    } else if (dr.mode === 'orbit') {
      if (dr.moved) return;
      // A tap on the scene: a tap on nothing puts the piece back in the tray.
      if (dr.pick?.kind === 'piece') {
        this.engine.board.flash(dr.pick.k, 0.25);
        this.app.audio.play('nope', { gain: 0.6 });
      } else if (this.selected != null) this.choose(null);
    } else if (dr.mode === 'tray') {
      this.trayUp(e, dr);
    }
  }

  private hover(e: PointerEvent) {
    if (this.busy || this.done) return;
    const pick = this.engine.board.pick(e.clientX, e.clientY);
    const cv = this.app.stageEl;
    if (pick?.kind === 'arrow') {
      cv.style.cursor = 'pointer';
      if (this.engine.board.focusDir !== pick.dir) this.engine.board.setFocus(pick.dir);
    } else {
      cv.style.cursor = pick?.kind === 'ghost' ? 'grab' : '';
      if (this.engine.board.focusDir != null && !this.keyFocus) this.engine.board.setFocus(null);
    }
  }

  /** The path whose on-screen direction best matches a drag. */
  private flickDir(dx: number, dy: number): number | null {
    if (this.selected == null || Math.hypot(dx, dy) < 14) return null;
    const dirs = this.engine.board.screenDirs(this.selected);
    let best: number | null = null;
    let bs = 0.35;
    const len = Math.hypot(dx, dy);
    for (const { dir, v } of dirs) {
      const vl = v.length();
      if (vl < 1) continue;
      const cos = (dx * v.x + dy * v.y) / (len * vl);
      if (cos > bs) {
        bs = cos;
        best = dir;
      }
    }
    return best;
  }

  // ----- dragging from the tray -----

  private trayDown(e: PointerEvent, k: number) {
    if (this.busy || this.done) return;
    e.preventDefault();
    this.keyFocus = false;
    this.choose(k);
    if (this.selected !== k) return;
    this.drag = { mode: 'tray', id: e.pointerId, sx: e.clientX, sy: e.clientY, k, out: false, dir: null, overGhost: false };
  }

  private trayMove(e: PointerEvent, dr: Extract<Drag, { mode: 'tray' }>) {
    if (!dr.out) {
      if (Math.hypot(e.clientX - dr.sx, e.clientY - dr.sy) < 14) return;
      dr.out = true;
      const img = h('canvas.drag-ghost', { width: 160, height: 160 });
      const src = this.items[dr.k].canvas;
      img.getContext('2d')?.drawImage(src, 0, 0);
      this.dragGhost = img;
      document.body.append(img);
    }
    if (this.dragGhost) this.dragGhost.style.transform = `translate(${e.clientX - 40}px, ${e.clientY - 40}px)`;
    const pick = this.engine.board.pick(e.clientX, e.clientY);
    const dir = pick?.kind === 'arrow' ? pick.dir : null;
    dr.overGhost = pick?.kind === 'ghost';
    if (dir !== dr.dir) {
      dr.dir = dir;
      this.engine.board.setFocus(dir);
    }
    this.dragGhost?.classList.toggle('hot', dir != null || dr.overGhost);
  }

  private trayUp(_e: PointerEvent, dr: Extract<Drag, { mode: 'tray' }>) {
    this.dragGhost?.remove();
    this.dragGhost = null;
    if (!dr.out) return;
    if (dr.dir != null) void this.act(dr.k, dr.dir);
    else if (dr.overGhost) this.actAny(dr.k);
  }

  // ---------- keyboard ----------

  private key(e: KeyboardEvent) {
    if (this.destroyed || e.ctrlKey && e.key !== 'z' || e.metaKey || e.altKey) return;
    if (this.app.modalEl.classList.contains('open')) return;
    const k = e.key;
    const order = this.trayOrder();
    if (k === 'Escape') {
      if (this.selected != null) this.choose(null);
      else this.leave();
      return;
    }
    if (this.done) return;
    if (k === 'z' || k === 'Z' || k === 'Backspace' || k === 'u') {
      void this.undo();
      return;
    }
    if (k === 'r' || k === 'R') return void this.restart();
    if (k === 'h' || k === 'H') return void this.hint();
    if (k === 'q' || k === 'Q') return this.turn(-1);
    if (k === 'e' || k === 'E') return this.turn(1);
    if (k === 't' || k === 'T') return this.toggleTop();
    if (NUM_KEYS.includes(k)) {
      const i = NUM_KEYS.indexOf(k);
      if (i < order.length) {
        this.keyFocus = true;
        this.choose(order[i]);
      }
      return;
    }
    if (k === 'Tab') {
      e.preventDefault();
      this.keyFocus = true;
      const cand = order.filter((x) => !(this.p.pieces[x].key && order.length > 1));
      if (!cand.length) return;
      const i = this.selected == null ? -1 : cand.indexOf(this.selected);
      const n = e.shiftKey ? (i <= 0 ? cand.length - 1 : i - 1) : (i + 1) % cand.length;
      this.choose(cand[n]);
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'a', 'd', 'w', 's'].includes(k)) {
      this.keyFocus = true;
      if (this.selected == null) {
        const first = order.find((x) => !(this.p.pieces[x].key && order.length > 1));
        if (first != null) this.choose(first);
        return;
      }
      const dirs = this.engine.board.arrowDirs();
      if (!dirs.length) return;
      const cur = dirs.findIndex((d) => d.dir === this.engine.board.focusDir);
      const step = k === 'ArrowLeft' || k === 'ArrowUp' || k === 'a' || k === 'w' ? -1 : 1;
      const n = cur < 0 ? 0 : (cur + step + dirs.length) % dirs.length;
      this.engine.board.setFocus(dirs[n].dir);
      return;
    }
    if (k === 'Enter' || k === ' ') {
      this.keyFocus = true;
      if (this.selected == null) {
        const first = order.find((x) => !(this.p.pieces[x].key && order.length > 1));
        if (first != null) this.choose(first);
        return;
      }
      const f = this.engine.board.focusDir;
      if (f != null) void this.act(this.selected, f);
      else this.actAny(this.selected);
    }
  }

  // ---------- coaching ----------

  private coachTip: string | null = null;

  /** First puzzle: walk through pick, slide, key. Later: a nudge to turn the view. */
  private introCoach() {
    const prog = this.app.progress;
    if (this.entry.set === 0 && this.entry.n === 0 && !prog.solved(this.p.id)) {
      this.coachTip = 'intro';
      this.stepCoach();
    } else if (!prog.d.turned && this.entry.set === 0 && (this.entry.n === 2 || this.entry.n === 3)) {
      this.coachTip = 'turn';
      window.setTimeout(() => {
        if (this.destroyed || prog.d.turned || this.coachTip !== 'turn') return;
        this.showCoach(() => {
          const ins = this.hudInsets();
          return { x: (ins.left + window.innerWidth - ins.right) / 2, y: ins.top + 40 };
        }, this.app.touch ? 'Drag the background to turn the view' : 'Drag the background (or press Q/E) to turn the view', true);
      }, 900);
    }
  }

  private stepCoach() {
    if (this.coachTip !== 'intro' || this.done) return;
    const touch = this.app.touch;
    if (this.selected == null) {
      const order = this.trayOrder();
      const k = order.find((x) => !(this.p.pieces[x].key && order.length > 1));
      if (k == null) return this.hideCoach();
      const isKey = this.p.pieces[k].key;
      this.showCoach(() => {
        const r = this.items[k].btn.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + 8 };
      }, isKey ? 'The gold key goes in last. Tap it' : touch ? 'Tap a brick' : 'Click a brick');
    } else {
      const k = this.selected;
      const d = openDirs(this.p, k, this.placed)[0];
      if (d == null) return this.hideCoach();
      this.showCoach(() => this.engine.board.arrowScreen(d), touch ? 'Tap the arrow to slide it in' : 'Click the arrow to slide it in');
    }
  }

  private showCoach(target: () => { x: number; y: number } | null, text: string, brief = false) {
    this.coachTarget = target;
    (this.coach.querySelector('.bubble') as HTMLElement).textContent = text;
    this.coach.classList.add('show');
    this.coach.classList.toggle('brief', brief);
    this.placeCoach();
    if (brief) window.setTimeout(() => this.coachTarget === target && this.hideCoach(), Math.max(3800, text.length * 75));
  }

  private hideCoach() {
    this.coachTarget = null;
    this.coach.classList.remove('show');
  }

  private placeCoach() {
    if (!this.coachTarget) return;
    const pt = this.coachTarget();
    if (!pt) return this.hideCoach();
    const W = window.innerWidth;
    const H = window.innerHeight;
    this.coach.style.transform = `translate(${Math.round(pt.x)}px, ${Math.round(pt.y)}px)`;
    // Keep the bubble on screen: flip it left or above near the edges.
    this.coach.classList.toggle('flip-x', pt.x > W - 170);
    this.coach.classList.toggle('flip-x2', pt.x < 150);
    this.coach.classList.toggle('flip-y', pt.y > H - 140);
  }

  /** A short line near an element (or the top of the screen). */
  private say(text: string, near: HTMLElement | null, ms = 2000) {
    if (!near) {
      this.app.toast(text, ms);
      return;
    }
    const target = () => {
      const r = near.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + 6 };
    };
    this.showCoach(target, text, true);
  }
}
