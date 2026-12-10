import type { App } from '../app';
import type { Engine } from './engine';
import type { BoardView } from '../render/boardView';
import { shelfOf, shelves, todayKey, type Puzzle } from '../catalog';
import { BoardState, FILLED, EMPTY, UNKNOWN, type StrokeResult } from '../board';
import { solveLine } from '../logic/nonogram';
import { lineStep } from '../logic/step';
import { MAX_HINTS } from '../progress';
import { h, button, formatTime } from '../ui/dom';
import { icon } from '../ui/icons';
import { Tutorial } from './tutorial';
import { drawMini } from '../render/mini';
import { StepCoach } from './stepCoach';
import { ClueCallout } from './clueCallout';

type Cell = { r: number; c: number };

/** Height of a two-line step caption in CSS px (17 px text, 1.25 line height, padding). */
const CAPTION_2_LINES = 66;

interface Stroke {
  pointerId: number; // -1 = keyboard
  start: Cell;
  axis: 'row' | 'col' | null;
  /** Value written to each cell in the stroke. */
  action: number;
  /** Only cells that held this value when the stroke started are changed. */
  from: number;
  applied: Map<number, number>;
  count: number;
}

/** One puzzle being played: input, HUD, hints, pause, solve. */
export class Session {
  readonly board: BoardState;
  mode: 'fill' | 'x' = 'fill';
  solved = false;
  paused = false;
  hoverCell: Cell | null = null;
  cursor: Cell = { r: 0, c: 0 };
  elapsed = 0;
  /** The free top-up for an empty hint bank was taken on this puzzle. */
  freeHintTaken = false;
  tutorial: Tutorial | null = null;
  coach: StepCoach | null = null;
  readonly hud: {
    top: HTMLElement;
    tools: HTMLElement;
    timer: HTMLElement;
    label: HTMLElement;
    fill: HTMLButtonElement;
    x: HTMLButtonElement;
    undo: HTMLButtonElement;
    hint: HTMLButtonElement;
    hintCount: HTMLElement;
  };
  private stroke: Stroke | null = null;
  private keyHeld: string | null = null;
  private lastTick = performance.now();
  private timerId = 0;
  private offs: (() => void)[] = [];
  private solvedPanel: HTMLElement | null = null;

  constructor(
    readonly app: App,
    readonly engine: Engine,
    readonly view: BoardView,
    readonly puzzle: Puzzle,
    readonly daily: boolean,
  ) {
    const d = app.progress.d;
    this.board = new BoardState(puzzle, d.partial[puzzle.id]);
    const cached = app.undoCache.get(puzzle.id);
    if (cached && cached.enc === this.board.encode()) this.board.importHistory(cached.history);
    this.elapsed = d.partialTime[puzzle.id] ?? 0;
    this.hud = this.buildHud();
  }

  get wantsPointer() {
    return !this.solved;
  }

  // ---------- lifecycle ----------

  start() {
    this.view.syncAll(this.board.cells);
    this.listen(this.app.stageEl, 'pointerdown', this.onDown as EventListener);
    this.listen(window, 'pointermove', this.onMove as EventListener);
    this.listen(window, 'pointerup', this.onUp as EventListener);
    this.listen(window, 'pointercancel', this.onUp as EventListener);
    this.listen(this.app.stageEl, 'pointerleave', ((e: PointerEvent) => {
      if (e.pointerType === 'mouse' && !this.stroke) this.setHover(null);
    }) as EventListener);
    this.listen(window, 'keydown', this.onKey as EventListener);
    this.listen(window, 'keyup', this.onKeyUp as EventListener);
    this.listen(window, 'pagehide', () => this.save(true));
    this.listen(document, 'visibilitychange', () => {
      if (document.hidden) this.save(true);
    });
    this.offs.push(this.app.onResize(() => this.layout(true)));
    this.callout = new ClueCallout(this.app.screenEl);
    this.timerId = window.setInterval(() => this.tick(), 250);
    this.tick();
    if (this.puzzle.id === shelves[0]?.puzzles[0]?.id && !this.app.progress.d.tutorialDone && this.board.isBlank()) {
      this.tutorial = new Tutorial(this);
    } else if (this.puzzle.id === shelves[0]?.puzzles[1]?.id && !this.app.progress.d.overlapTip && this.board.isBlank()) {
      // First puzzle after the tutorial has no full line: show the overlap
      // trick up front (playtest round 5: the free step that taught it was
      // the best moment, but it sat behind Hint).
      this.app.progress.store.update((d) => {
        d.overlapTip = true;
      });
      this.showStep('No full lines here. Try the overlap trick:');
    } else if (this.puzzle.w >= 8 && !this.app.progress.d.bigTip && this.board.isBlank()) {
      // First big board (often the Daily): teach the overlap trick with a free step.
      this.app.progress.store.update((d) => {
        d.bigTip = true;
      });
      this.showStep('Bigger board! Start with the biggest numbers.');
    }
    this.layout();
    requestAnimationFrame(() => this.layout());
  }

  destroy() {
    if (!this.solved) {
      this.save(true);
      this.app.undoCache.set(this.puzzle.id, { enc: this.board.encode(), history: this.board.exportHistory() });
    } else this.app.undoCache.delete(this.puzzle.id);
    this.coach?.destroy();
    this.coach = null;
    for (const off of this.offs) off();
    this.offs = [];
    clearInterval(this.timerId);
    this.tutorial?.destroy();
    this.tutorial = null;
    this.callout?.destroy();
    this.hud.top.remove();
    this.hud.tools.remove();
  }

  private listen(target: EventTarget, ev: string, fn: EventListener) {
    target.addEventListener(ev, fn, { passive: false });
    this.offs.push(() => target.removeEventListener(ev, fn));
  }

  private captionTop = 0;
  private captionSlotRect: { top: number; height: number } | null = null;
  private callout: ClueCallout | null = null;

  /**
   * Where a clue-tap caption sits at this screen size: its top edge and its
   * height, measured once per size from a hidden copy. The clue caption is
   * the one players see while tapping fast (3 lines on a 390 px phone,
   * 4 on a 360 px one).
   */
  private captionSlot(): { top: number; height: number } {
    if (!this.captionSlotRect) {
      const probe = h(
        'div.coach.step',
        { 'aria-hidden': 'true' },
        h('span.text', {}, 'Row 10 needs 10 bricks in 10 cells: fill the whole row. Place them yourself, or tap Fill.'),
        button('skip fill', 'Fill', () => {}),
        button('skip', 'Got it', () => {}),
      );
      probe.style.visibility = 'hidden';
      this.app.screenEl.append(probe);
      const r = probe.getBoundingClientRect();
      this.captionSlotRect = { top: r.top, height: Math.max(r.height, CAPTION_2_LINES) };
      probe.remove();
    }
    return this.captionSlotRect;
  }

  /** Keep the phone clue callout in step with the selected cell and the board. */
  private refreshCallout() {
    const c = this.callout;
    if (!c) return;
    const on = !this.app.landscape && !this.solved && !this.paused && !this.tutorial && !this.app.modalOpen;
    if (!on || !this.hoverCell) return c.hide();
    let ceil = 0;
    for (const el of [this.hud.top, this.coach?.captionEl, this.tutorial?.captionEl]) {
      const r = el?.getBoundingClientRect();
      if (r && r.height > 0) ceil = Math.max(ceil, r.bottom);
    }
    c.update(true, this.hoverCell, this.board, this.puzzle, this.view.cellPx().w, ceil, this.view.playTopPx());
  }

  layout(resized = false) {
    const els: (Element | null)[] = [this.hud.top];
    if (this.solvedPanel) els.push(this.solvedPanel);
    else els.push(this.hud.tools);
    if (this.tutorial) els.push(this.tutorial.captionEl);
    if (this.coach) els.push(this.coach.captionEl);
    const ins = this.app.insetsAround(els, 12);
    // A caption (tutorial or step hint) reserves its space until the next
    // resize, so closing it never makes the board jump (playtest note).
    if (resized) {
      this.captionTop = 0;
      this.captionSlotRect = null;
    }
    if (!this.solvedPanel) {
      // Portrait boards are limited by width, so the spare height can hold
      // a caption (playtest round 5: the board moved ~15 px when a taller
      // caption replaced a shorter one, and taps landed in the next row).
      // Landscape keeps the tight fit: boards stay bigger.
      const cs = this.app.landscape ? null : this.captionSlot();
      const slot = cs ? cs.top + cs.height + 12 : 0;
      if (this.tutorial || this.coach) {
        let reserve = ins.top;
        const cap = (this.coach?.captionEl ?? this.tutorial?.captionEl)?.getBoundingClientRect();
        if (cs && cap && cap.height > 0) reserve = Math.max(reserve, cs.top + Math.max(cap.height, cs.height) + 12);
        this.captionTop = Math.max(this.captionTop, reserve);
      }
      // Hold that band from the start whenever the board keeps its size
      // anyway, so the first caption doesn't move the board under the
      // player's finger either (playtest round 6: the phone Daily moved
      // ~35 px when a clue tap opened its step).
      if (slot && slot <= this.view.maxTopForSize(ins)) this.captionTop = Math.max(this.captionTop, slot);
      ins.top = Math.max(ins.top, this.captionTop);
      if (this.app.landscape) ins.bottom = Math.max(ins.bottom, 26);
    }
    this.view.setInsets(ins, !!this.solvedPanel);
    this.refreshCallout();
  }

  private tick() {
    const now = performance.now();
    const running = !this.paused && !this.solved && !document.hidden && !this.app.modalOpen;
    if (running) this.elapsed += now - this.lastTick;
    this.lastTick = now;
    this.hud.timer.textContent = formatTime(this.elapsed);
    this.refreshCallout();
  }

  // ---------- HUD ----------

  private buildHud() {
    const p = this.puzzle;
    const shelf = shelfOf(p);
    const solvedBefore = this.app.progress.d.solved[p.id] != null;
    const labelText = this.daily ? 'Daily mosaic' : `${shelf?.name ?? ''} ${p.index + 1}${solvedBefore ? ` · ${p.name}` : ''}`;
    const label = h('span.label', {}, labelText);
    const timer = h('span.timer', {}, '0:00');
    const top = h(
      'div.hud-top',
      {},
      button('round', icon('home'), () => this.app.showTitle(), { 'aria-label': 'Home' }),
      h('div.hud-title', {}, label, timer),
      button('round pause', icon('pause'), () => this.pause(), { 'aria-label': 'Pause' }),
    );
    const fill = button('tool on', [icon('brick'), h('span.t', {}, 'Brick')], () => this.setMode('fill'), {
      'aria-label': 'Brick tool',
      'aria-pressed': 'true',
    });
    const x = button('tool', [icon('x'), h('span.t', {}, 'Mark')], () => this.setMode('x'), {
      'aria-label': 'X tool: mark empty cells',
      'aria-pressed': 'false',
    });
    const undo = button('tool', [icon('undo'), h('span.t', {}, 'Undo')], () => this.undo(), { 'aria-label': 'Undo' });
    const hintCount = h('span.count', {}, String(this.app.progress.d.hints));
    const hint = button('tool hint', [icon('hint'), h('span.t', {}, 'Hint'), hintCount], () => this.openHints(), {
      'aria-label': 'Hint',
    });
    const tools = h('div.tools', {}, h('div.seg', {}, fill, x), undo, hint);
    this.app.screenEl.append(top, tools);
    undo.disabled = !this.board?.canUndo?.();
    return { top, tools, timer, label, fill, x, undo, hint, hintCount };
  }

  setMode(m: 'fill' | 'x') {
    this.mode = m;
    this.hud.fill.classList.toggle('on', m === 'fill');
    this.hud.x.classList.toggle('on', m === 'x');
    this.hud.fill.setAttribute('aria-pressed', String(m === 'fill'));
    this.hud.x.setAttribute('aria-pressed', String(m === 'x'));
    this.tutorial?.check();
  }

  private refreshHud() {
    this.hud.undo.disabled = !this.board.canUndo();
    this.hud.hintCount.textContent = String(this.app.progress.d.hints);
    this.hud.hint.classList.toggle('empty', this.app.progress.d.hints === 0);
  }

  // ---------- input ----------

  private canPlay() {
    return !this.solved && !this.paused && !this.app.modalOpen;
  }

  private onDown = (e: PointerEvent) => {
    if (!this.canPlay() || this.stroke) return;
    if (e.button !== 0 && e.button !== 2) return;
    const cell = this.view.pick(e.clientX, e.clientY);
    if (!cell) {
      const clue = e.button === 0 ? this.view.pickClue(e.clientX, e.clientY) : null;
      if (clue) {
        e.preventDefault();
        this.fillFromClue(clue.line, clue.index);
      }
      return;
    }
    e.preventDefault();
    const target = e.button === 2 || this.mode === 'x' ? EMPTY : FILLED;
    this.cursor = { ...cell };
    this.beginStroke(cell, target, e.pointerId);
    this.setHover(cell);
  };

  private onMove = (e: PointerEvent) => {
    if (this.solved) return;
    const s = this.stroke;
    if (s && s.pointerId === e.pointerId) {
      const cell = this.view.pick(e.clientX, e.clientY, true);
      if (cell) {
        this.extendStroke(cell);
        this.setHover(cell);
      }
      return;
    }
    if (e.pointerType === 'mouse' && this.canPlay()) this.setHover(this.view.pick(e.clientX, e.clientY));
  };

  private onUp = (e: PointerEvent) => {
    if (this.stroke && this.stroke.pointerId === e.pointerId) {
      // On touch the last cell stays highlighted, so its row and column
      // clues are easy to find again.
      this.endStroke();
    }
  };

  private onKey = (e: KeyboardEvent) => {
    // P toggles pause, like the pause button. Not Escape: browsers use it to
    // leave fullscreen.
    if (e.code === 'KeyP' && !e.repeat && !e.ctrlKey && !e.metaKey && !this.solved) {
      if (this.paused) this.resume();
      else if (!this.app.modalOpen) this.pause();
      return;
    }
    if (!this.canPlay()) return;
    const t = e.target as HTMLElement | null;
    if (t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    const k = e.key;
    if (k.startsWith('Arrow')) {
      e.preventDefault();
      const dr = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
      const dc = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0;
      this.cursor = {
        r: Math.max(0, Math.min(this.board.h - 1, this.cursor.r + dr)),
        c: Math.max(0, Math.min(this.board.w - 1, this.cursor.c + dc)),
      };
      this.setHover(this.cursor);
      if (this.stroke?.pointerId === -1) this.extendStroke(this.cursor);
      return;
    }
    if (e.repeat) return;
    const low = k.toLowerCase();
    if (low === ' ' || low === 'enter' || low === 'x') {
      if (this.stroke) return;
      e.preventDefault();
      const target = low === 'x' || this.mode === 'x' ? EMPTY : FILLED;
      this.keyHeld = low;
      this.setHover(this.cursor);
      this.beginStroke(this.cursor, target, -1);
      return;
    }
    if (low === 'z' || low === 'backspace') {
      e.preventDefault();
      this.undo();
    } else if (low === 'h') this.openHints();
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (this.stroke?.pointerId === -1 && e.key.toLowerCase() === this.keyHeld) this.endStroke();
  };

  setHover(cell: Cell | null) {
    const same = cell && this.hoverCell && cell.r === this.hoverCell.r && cell.c === this.hoverCell.c;
    if (same || (!cell && !this.hoverCell)) return;
    this.hoverCell = cell ? { ...cell } : null;
    this.view.setHover(cell);
    this.refreshCallout();
  }

  private beginStroke(cell: Cell, target: number, pointerId: number) {
    const first = this.board.get(cell.r, cell.c);
    this.stroke = {
      pointerId,
      start: { ...cell },
      axis: null,
      action: first === target ? UNKNOWN : target,
      from: first,
      applied: new Map(),
      count: 0,
    };
    this.board.beginStroke();
    this.extendStroke(cell);
  }

  private extendStroke(cell: Cell) {
    const s = this.stroke;
    if (!s) return;
    let { r, c } = cell;
    if (!s.axis && (r !== s.start.r || c !== s.start.c)) {
      s.axis = Math.abs(r - s.start.r) > Math.abs(c - s.start.c) ? 'col' : 'row';
    }
    if (s.axis === 'row') r = s.start.r;
    else if (s.axis === 'col') c = s.start.c;
    const w = this.board.w;
    const want: number[] = [];
    if (s.axis !== 'col') {
      const dir = c >= s.start.c ? 1 : -1;
      for (let k = s.start.c; k !== c + dir; k += dir) want.push(s.start.r * w + k);
    } else {
      const dir = r >= s.start.r ? 1 : -1;
      for (let k = s.start.r; k !== r + dir; k += dir) want.push(k * w + s.start.c);
    }
    const wantSet = new Set(want);
    const sets: { r: number; c: number; v: number }[] = [];
    for (const [i, prev] of [...s.applied]) {
      if (wantSet.has(i)) continue;
      sets.push({ r: Math.floor(i / w), c: i % w, v: prev });
      s.applied.delete(i);
    }
    let added = 0;
    for (const i of want) {
      if (s.applied.has(i) || this.board.cells[i] !== s.from) continue;
      s.applied.set(i, s.from);
      sets.push({ r: Math.floor(i / w), c: i % w, v: s.action });
      added++;
    }
    if (!sets.length) return;
    const res = this.board.extendLast(sets);
    s.count += added;
    this.show(res, s.count);
  }

  private endStroke() {
    if (!this.stroke) return;
    this.board.endStroke();
    this.stroke = null;
    this.keyHeld = null;
    this.save();
    this.refreshHud();
    this.tutorial?.check();
    this.coach?.refresh();
    if (this.board.isSolved()) void this.onSolved();
  }

  /**
   * Tapping a clue shows what its line forces right now: the cells glow and a
   * caption says why, and the player places them (playtest: clue taps that
   * filled lines outright solved small boards with no placing at all). A
   * second tap on the same clue fills them. A line whose bricks are all in
   * just gets its X's. In the tutorial a tap fills straight away.
   */
  fillFromClue(line: 'row' | 'col', index: number) {
    // The tutorial teaches by hand; a clue tap there skipped its X step
    // (playtest round 4).
    if (!this.canPlay() || this.stroke || this.tutorial) return;
    const b = this.board;
    const n = line === 'row' ? b.w : b.h;
    const idx = Array.from({ length: n }, (_, k) => (line === 'row' ? index * b.w + k : k * b.w + index));
    const cur = Uint8Array.from(idx, (i) => b.cells[i]);
    const clue = line === 'row' ? this.puzzle.clues.rows[index] : this.puzzle.clues.cols[index];
    const res = solveLine(cur, clue);
    const name = `${line === 'row' ? 'Row' : 'Column'} ${index + 1}`;
    if (!res) {
      this.app.audio.play('error', { gain: 0.6 });
      this.app.toast(`${name} doesn't fit its clue. Check for a stray brick or X.`);
      return;
    }
    const sets: { r: number; c: number; v: number }[] = [];
    idx.forEach((i, k) => {
      if (res[k] !== UNKNOWN && b.cells[i] !== res[k]) sets.push({ r: Math.floor(i / b.w), c: i % b.w, v: res[k] });
    });
    // Armed: this line's step is already showing (from this clue or a hint).
    const armed = !!this.coach && this.coach.step.line === line && this.coach.step.index === index;
    const determined = !res.some((v) => v === UNKNOWN);
    // Clue taps only finish lines that are fully settled. Partial overlaps
    // stay a thing to work out (or ask Hint for): probing clues for them was
    // easier than deducing (playtest round 4).
    if (!sets.length || (!determined && !armed)) {
      if (!determined) {
        this.app.audio.play('cell_mark', { rate: 0.7, gain: 0.5 });
        this.app.toast(`${name} can still fit more than one way.`);
      }
      return;
    }
    const bricks = sets.some((s) => s.v === FILLED);
    if (!armed && bricks) {
      const step = lineStep(b.w, b.h, b.cells, this.puzzle.solution, this.puzzle.clues, line, index);
      if (step) {
        this.coach?.destroy();
        this.coach = new StepCoach(this, step, '', true);
        this.app.audio.play('hint', { gain: 0.75 });
        this.layout();
        return;
      }
    }
    this.setHover(line === 'row' ? { r: index, c: this.hoverCell?.c ?? 0 } : { r: this.hoverCell?.r ?? 0, c: index });
    const out = b.apply(sets, true);
    this.show(out, sets.filter((s) => s.v === FILLED).length);
    this.save();
    this.refreshHud();
    this.coach?.refresh();
    if (b.isSolved()) void this.onSolved();
  }

  /** Animate and sound a set of board changes. */
  private show(res: StrokeResult, streak = 1) {
    let fills = 0;
    let marks = 0;
    let clears = 0;
    for (const ch of res.changes) {
      this.view.setCell(ch.i, ch.next, true);
      if (ch.next === FILLED) fills++;
      else if (ch.next === EMPTY) marks++;
      else clears++;
    }
    const a = this.app.audio;
    const rate = 1 + 0.035 * Math.min(12, Math.max(0, streak - 1));
    if (fills) a.play('cell_fill', { rate, minGapMs: 30 });
    else if (marks) a.play('cell_mark', { rate, minGapMs: 30 });
    else if (clears) a.play('cell_mark', { rate: 0.72, gain: 0.6, minGapMs: 30 });
    const lines = res.rowsDone.length + res.colsDone.length;
    for (const r of res.rowsDone) this.view.ripple('row', r);
    for (const c of res.colsDone) this.view.ripple('col', c);
    // The solving move leaves line_pop to the solve jingle, which opens on the
    // same two notes: played together they sat ~1.3 semitones apart (judge).
    if (lines && !this.board.isSolved()) a.play('line_pop', { rate: 1 + 0.08 * Math.min(4, lines - 1), minGapMs: 60 });
    this.refreshCallout();
  }

  undo() {
    if (!this.canPlay()) return;
    if (this.stroke) this.endStroke();
    const res = this.board.undo();
    if (!res) return;
    this.show(res);
    this.save();
    this.refreshHud();
    this.coach?.refresh();
  }

  // ---------- saving ----------

  private save(immediate = false) {
    if (this.solved) return;
    const id = this.puzzle.id;
    const blank = this.board.isBlank();
    const enc = this.board.encode();
    const t = Math.round(this.elapsed);
    this.app.progress.store.update((d) => {
      if (blank) {
        delete d.partial[id];
        delete d.partialTime[id];
      } else {
        d.partial[id] = enc;
        d.partialTime[id] = t;
      }
    }, immediate);
  }

  // ---------- pause & hints ----------

  private enterPause() {
    if (this.stroke) this.endStroke();
    this.paused = true;
    this.setHover(null);
  }

  resume() {
    this.app.closeModal();
    if (this.solved) return;
    this.paused = false;
    this.lastTick = performance.now();
    this.refreshHud();
  }

  pause() {
    if (this.solved || this.paused) return;
    this.enterPause();
    const restart = button('secondary', [icon('restart'), 'Restart'], () => this.restart());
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
        button('secondary', [icon('grid'), 'Shelves'], () => this.app.showShelves(this.daily ? undefined : this.puzzle.shelfId)),
        button('secondary', [icon('home'), 'Home'], () => this.app.showTitle()),
      ),
      this.app.touch ? null : h('p.keys', {}, 'Keys: arrows move · Space brick · X mark · Z undo · H hint · P pause'),
    );
    restart.disabled = this.board.isBlank();
    this.app.openModal(panel);
  }

  private restart() {
    const sets: { r: number; c: number; v: number }[] = [];
    for (let i = 0; i < this.board.cells.length; i++)
      if (this.board.cells[i] !== UNKNOWN) sets.push({ r: Math.floor(i / this.board.w), c: i % this.board.w, v: UNKNOWN });
    const res = this.board.apply(sets, true);
    this.show(res);
    this.elapsed = 0;
    this.coach?.close();
    this.save();
    this.resume();
  }

  openHints() {
    if (this.solved) return;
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
    const stepBtn = button('primary', [icon('hint'), 'Show a step', h('span.free', {}, 'Free')], () => this.showStepFromPanel());
    body.push(h('div.stack', {}, stepBtn));
    if (d.hints > 0) {
      body.push(
        h(
          'div.stack',
          {},
          button('primary alt', [icon('row'), 'Reveal a line'], () => this.useHint('line')),
          button('secondary', [icon('eye'), 'Check mistakes'], () => this.useHint('check')),
          button('secondary', 'Back to puzzle', () => this.resume()),
        ),
        h('p.note', {}, 'A step shows one thing you can work out, and why. Reveal and Check use a bulb; solving a new puzzle earns one back.'),
      );
    } else if (!this.freeHintTaken) {
      // Out of bulbs: one free top-up per puzzle, so nobody is ever stuck.
      body.push(
        h('p', {}, 'You’re out of hints. Take one on the house?'),
        h(
          'div.stack',
          {},
          button('primary alt', [icon('hint'), 'Take a hint', h('span.plus', {}, '+1')], () => this.takeFreeHint()),
          button('secondary', 'Back to puzzle', () => this.resume()),
        ),
        h('p.note', {}, 'One free top-up per puzzle. Solving a new puzzle also earns a hint (up to 5).'),
      );
    } else {
      body.push(
        h('p', {}, 'You’re out of hints.'),
        h('p.note', {}, 'Solve a new puzzle to earn one (up to 5). Show a step is always free.'),
        h('div.stack', {}, button('primary', 'Back to puzzle', () => this.resume())),
      );
    }
    const panel = h('div.panel', { role: 'dialog', 'aria-label': 'Hints' }, h('h2', {}, 'Hints'), bulbs, ...body);
    this.app.openModal(panel);
  }

  private showStepFromPanel() {
    this.resume();
    this.showStep();
  }

  /** The free teaching hint: highlight one forced deduction and explain it. */
  showStep(intro = '') {
    if (this.solved) return;
    this.coach?.destroy();
    this.coach = null;
    const step = this.board.nextStep();
    if (!step) {
      this.app.toast('No single step left. Try Check mistakes.');
      return;
    }
    if (this.tutorial) {
      this.tutorial.destroy();
      this.tutorial = null;
      this.app.progress.store.update((d) => {
        d.tutorialDone = true;
      });
    }
    this.coach = new StepCoach(this, step, intro);
    this.app.audio.play('hint', { gain: 0.6 });
    this.layout();
  }

  private takeFreeHint() {
    if (this.freeHintTaken) return;
    this.freeHintTaken = true;
    this.app.progress.store.update((d) => {
      d.hints = Math.min(MAX_HINTS, d.hints + 1);
    }, true);
    this.app.audio.play('hint');
    this.app.toast('+1 hint');
    if (!this.solved) this.renderHintPanel();
    this.refreshHud();
  }

  private useHint(kind: 'line' | 'check') {
    const app = this.app;
    if (kind === 'check') {
      const wrong = this.board.mistakes();
      if (!wrong.length) {
        app.toast('No mistakes so far. Nice!');
        this.resume();
        return;
      }
      app.progress.store.update((d) => {
        d.hints--;
      }, true);
      this.resume();
      this.paused = true; // hold input while the mistakes blink
      app.audio.play('error');
      void this.view.flashMistakes(wrong).then(() => {
        const w = this.board.w;
        const res = this.board.apply(
          wrong.map((i) => ({ r: Math.floor(i / w), c: i % w, v: UNKNOWN })),
          true,
        );
        this.show(res);
        this.paused = false;
        this.save();
        this.refreshHud();
        this.coach?.refresh();
        app.toast(wrong.length === 1 ? 'Cleared 1 wrong cell' : `Cleared ${wrong.length} wrong cells`);
      });
      return;
    }
    this.coach?.close();
    const line = this.board.hintLine();
    if (!line) {
      this.resume();
      return;
    }
    app.progress.store.update((d) => {
      d.hints--;
    }, true);
    this.resume();
    const res = this.board.apply(line.sets, true);
    this.show(res);
    this.view.glow(res.changes.filter((ch) => ch.next === FILLED).map((ch) => ch.i));
    app.audio.play('hint');
    this.save();
    this.refreshHud();
    this.tutorial?.check();
    if (this.board.isSolved()) void this.onSolved();
  }

  // ---------- solved ----------

  private async onSolved() {
    if (this.solved) return;
    this.solved = true;
    this.stroke = null;
    this.setHover(null);
    this.tutorial?.destroy();
    this.tutorial = null;
    this.coach?.destroy();
    this.coach = null;
    const app = this.app;
    const p = this.puzzle;

    const d = app.progress.d;
    const time = Math.max(1000, Math.round(this.elapsed));
    const prevBest = d.solved[p.id];
    const dailyWasShut = app.progress.dailyLeft() > 0;
    const firstSolve = prevBest == null;
    const si = shelves.findIndex((s) => s.id === p.shelfId);
    const nextShelf = si >= 0 && si + 1 < shelves.length ? shelves[si + 1] : null;
    const wasOpen = nextShelf ? app.progress.shelfUnlocked(si + 1) : true;
    let hintGained = false;
    let streak = 0;
    app.progress.store.update((dd) => {
      dd.solved[p.id] = firstSolve ? time : Math.min(prevBest, time);
      delete dd.partial[p.id];
      delete dd.partialTime[p.id];
      dd.totalSolved++;
      if (firstSolve && dd.hints < MAX_HINTS) {
        dd.hints++;
        hintGained = true;
      }
      if (si === 0 && p.index === 0) dd.tutorialDone = true;
      if (this.daily) {
        const today = todayKey();
        if (dd.dailyLast !== today) {
          const yesterday = todayKey(new Date(Date.parse(today + 'T00:00:00Z') - 86400000));
          dd.dailyStreak = dd.dailyLast === yesterday ? dd.dailyStreak + 1 : 1;
          dd.dailyLast = today;
        }
        dd.dailyBest[today] = Math.min(dd.dailyBest[today] ?? Infinity, time);
        const keys = Object.keys(dd.dailyBest).sort();
        for (const k of keys.slice(0, Math.max(0, keys.length - 10))) delete dd.dailyBest[k];
        streak = dd.dailyStreak;
      }
    }, true);
    const unlocked = nextShelf && !wasOpen && app.progress.shelfUnlocked(si + 1) ? nextShelf : null;
    const shelf = shelfOf(p);
    let shelfDone = false;
    if (shelf && app.progress.solvedIn(shelf) === shelf.puzzles.length && !d.shelvesCelebrated.includes(shelf.id)) {
      shelfDone = true;
      app.progress.store.update((dd) => {
        dd.shelvesCelebrated.push(shelf.id);
      }, true);
    }
    this.refreshHud();

    // Reveal: picture colours, relief rises, camera swings round.
    this.hud.top.classList.add('solved');
    this.hud.tools.classList.add('gone');
    this.hud.label.textContent = p.name;
    app.audio.play('puzzle_solved');
    const span = Math.max(1, p.w + p.h - 2);
    window.setTimeout(() => app.audio.play('brick_rise'), 250 + Math.min(900, 40 * span) + 200);
    const dailyOpened = dailyWasShut && app.progress.dailyLeft() === 0;
    const panel = this.buildSolvedPanel(time, prevBest, hintGained, unlocked?.name ?? null, shelfDone ? shelf!.name : null, streak, dailyOpened);
    panel.classList.add('wait');
    app.openModal(panel, 'side');
    this.solvedPanel = panel;
    requestAnimationFrame(() => this.layout());
    await this.view.reveal();
    if (shelfDone) {
      app.audio.play('shelf_complete');
    }
    panel.classList.remove('wait');
    panel.querySelector<HTMLButtonElement>('button.primary')?.focus({ preventScroll: true });
  }

  /** The shelf's pictures in a row, the new one popping into place. */
  private shelfStrip(shelf: NonNullable<ReturnType<typeof shelfOf>>): HTMLElement {
    const d = this.app.progress.d;
    const strip = h('div.strip', { 'aria-label': `${shelf.name} shelf: ${this.app.progress.solvedIn(shelf)} of ${shelf.puzzles.length} solved` });
    for (const p of shelf.puzzles) {
      const done = d.solved[p.id] != null;
      const isNew = p.id === this.puzzle.id;
      const slot = h('span.slot');
      slot.classList.toggle('done', done);
      slot.classList.toggle('new', isNew);
      if (done) slot.append(drawMini(document.createElement('canvas'), p, 'solved', undefined, 26));
      strip.append(slot);
    }
    return strip;
  }

  private buildSolvedPanel(
    time: number,
    prevBest: number | undefined,
    hintGained: boolean,
    unlockedName: string | null,
    shelfDoneName: string | null,
    streak: number,
    dailyOpened = false,
  ): HTMLElement {
    const p = this.puzzle;
    const app = this.app;
    const shelf = shelfOf(p);
    const newBest = prevBest != null && time < prevBest;
    const chips: HTMLElement[] = [];
    if (hintGained) chips.push(h('span.chip.hint', {}, icon('hint', 'ic sm'), '+1 hint'));
    if (newBest) chips.push(h('span.chip.best', {}, icon('star', 'ic sm'), 'New best'));
    if (this.daily && streak > 0) chips.push(h('span.chip.flame', {}, icon('flame', 'ic sm'), `${streak}-day streak`));
    if (unlockedName) chips.push(h('span.chip.unlock', {}, icon('grid', 'ic sm'), `${unlockedName} shelf open!`));
    if (shelfDoneName) chips.push(h('span.chip.done', {}, icon('check', 'ic sm'), `${shelfDoneName} complete!`));
    if (dailyOpened) chips.push(h('span.chip.unlock', {}, icon('calendar', 'ic sm'), 'Daily open!'));
    const sub = this.daily ? `Daily mosaic · ${todayKey()}` : `${shelf?.name ?? ''} · ${p.index + 1} of ${shelf?.puzzles.length ?? 0}`;
    const buttons = this.daily
      ? [
          button('primary', [icon('next'), 'Keep playing'], () => void app.goNext(p)),
          button('secondary', [icon('home'), 'Home'], () => app.showTitle()),
        ]
      : [
          button('primary', [icon('next'), 'Next'], () => void app.goNext(p)),
          button('secondary', [icon('grid'), 'Shelves'], () => app.showShelves(p.shelfId)),
        ];
    return h(
      'div.panel.solved',
      { role: 'dialog', 'aria-label': 'Puzzle solved' },
      h('p.kicker', {}, 'Solved!'),
      h('h2', {}, p.name),
      h('p.sub', {}, sub),
      h(
        'div.times',
        {},
        h('div', {}, h('span', {}, 'Time'), h('b', {}, formatTime(time))),
        h('div', {}, h('span', {}, 'Best'), h('b', {}, formatTime(prevBest == null ? time : Math.min(prevBest, time)))),
      ),
      chips.length ? h('div.chips', {}, ...chips) : null,
      this.daily || !shelf ? null : this.shelfStrip(shelf),
      h('div.stack', {}, ...buttons),
      h('p.note.orbit', {}, 'Drag to spin your mosaic'),
    );
  }
}
