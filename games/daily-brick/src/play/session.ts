// One open puzzle: input, rules feedback, hints, pause, the lesson and the
// solve sequence. The board itself is drawn by render/board.ts.
import type { App } from '../app';
import { linesFor, visibleCount, type Puzzle, type Side } from '../logic/towers';
import { nextStep, whyWrong, type Step } from '../logic/explain';
import { parseKey, titleFor, fmtTime, today, type KeyInfo, LEVEL_NAME, shortDate } from '../catalog';
import { decodeBoard, encodeBoard, MAX_HINTS } from '../progress';
import { h, clear, button } from '../ui/dom';
import { icon } from '../ui/icons';
import { BRICK } from '../render/bricks';
import type { BoardView, Rect } from '../render/board';
import { Lesson } from './lesson';

interface Change {
  i: number;
  v0: number;
  n0: number;
  v1: number;
  n1: number;
}

export class Session {
  readonly n: number;
  readonly info: KeyInfo;
  vals: number[];
  notes: number[];
  readonly givens: Set<number>;
  private history: Change[][] = [];
  selected = -1;
  notesMode = false;
  elapsed = 0;
  paused = false;
  solved = false;
  lesson: Lesson | null = null;
  step: Step | null = null;
  readonly el: HTMLElement;
  private hud!: HTMLElement;
  private timerEl!: HTMLElement;
  readonly captionEl: HTMLElement;
  /** Invisible buttons over the canvas board: squares and clues for assistive tech and keyboard. */
  private a11y!: HTMLElement;
  private a11yCells: HTMLButtonElement[] = [];
  private a11yClues: { b: HTMLButtonElement; side: Side; index: number }[] = [];
  private captionText: HTMLElement;
  readonly padEl: HTMLElement;
  private nums: HTMLButtonElement[] = [];
  private notesBtn!: HTMLButtonElement;
  private hintBadge!: HTMLElement;
  private tick = 0;
  private lastT = performance.now();
  private unsub: (() => void)[] = [];
  private dirtySave = false;
  private saveClock = 0;
  /** Time since the last tower or step, for the one-time "stuck?" nudge. */
  private idle = 0;
  private nudged = false;
  private captionTimer = 0;
  private checkTimer = 0;
  private turnTimer = 0;
  private disposed = false;

  constructor(
    readonly app: App,
    readonly key: string,
    readonly puzzle: Puzzle,
  ) {
    this.n = puzzle.n;
    this.info = parseKey(key)!;
    const N = this.n * this.n;
    this.givens = new Set(puzzle.givens);
    this.vals = new Array(N).fill(0);
    this.notes = new Array(N).fill(0);
    for (const i of puzzle.givens) this.vals[i] = puzzle.solution[i];
    const d = app.progress.d;
    const saved = d.partial[key] ? decodeBoard(d.partial[key], this.n) : null;
    if (saved) {
      saved.vals.forEach((v, i) => {
        if (!this.givens.has(i) && v <= this.n) this.vals[i] = v;
      });
      this.notes = saved.notes.map((m, i) => (this.vals[i] ? 0 : m & (((1 << (this.n + 1)) - 1) & ~1)));
      this.elapsed = d.partialTime[key] ?? 0;
    }

    // ---------- DOM ----------
    const t = titleFor(key);
    this.el = h('div.play');
    this.timerEl = h('span.timer', {}, fmtTime(this.elapsed));
    this.hud = h(
      'div.hud-top',
      {},
      button('round', icon('home'), () => this.goHome(), { 'aria-label': 'Home' }),
      h('div.hud-title', {}, h('span.mode', {}, t.mode), h('span.size', {}, t.detail), this.timerEl),
      button('round', icon('pause'), () => this.pause(), { 'aria-label': 'Pause' }),
    );
    this.captionText = h('span.text');
    this.captionEl = h('div.caption', { 'aria-live': 'polite' }, this.captionText);
    this.padEl = h('div.pad');
    const nums = h('div.nums', { 'data-n': String(this.n) });
    for (let v = 1; v <= this.n; v++) {
      const stack = h('span.stack');
      for (let k = 0; k < v; k++) stack.append(h('i'));
      const b = button(`num h${v}`, [stack, h('b', {}, String(v))], () => this.input(v), { 'aria-label': `Height ${v}`, 'data-v': String(v) });
      b.style.setProperty('--c', BRICK[v]);
      this.nums.push(b);
      nums.append(b);
    }
    this.notesBtn = button('tool', [icon('pencil'), h('span', {}, 'Notes')], () => this.toggleNotes(), { 'aria-pressed': 'false' });
    this.hintBadge = h('span.badge', {}, String(d.hints));
    const tools = h(
      'div.tools',
      {},
      this.notesBtn,
      button('tool', [icon('erase'), h('span', {}, 'Erase')], () => this.erase()),
      button('tool', [icon('undo'), h('span', {}, 'Undo')], () => this.undo()),
      button('tool', [icon('hint'), h('span', {}, 'Hint'), this.hintBadge], () => this.openHints()),
    );
    this.padEl.append(nums, tools);
    this.buildA11y(puzzle);
    this.el.append(this.a11y, this.hud, this.captionEl, this.padEl);
    app.screenEl.append(this.el);

    // ---------- board ----------
    const B = app.board;
    B.setPuzzle(puzzle, this.worldName());
    B.vals = this.vals;
    B.notes = this.notes;
    B.visible = true;
    B.alpha = 1;
    B.showSelection = true;
    this.refresh(false);

    const onDown = (e: PointerEvent) => this.pointer(e);
    app.stage.canvas.addEventListener('pointerdown', onDown);
    this.unsub.push(() => app.stage.canvas.removeEventListener('pointerdown', onDown));
    const onKey = (e: KeyboardEvent) => this.key_(e);
    window.addEventListener('keydown', onKey);
    this.unsub.push(() => window.removeEventListener('keydown', onKey));
    const onVis = () => this.flushSave();
    document.addEventListener('visibilitychange', onVis);
    this.unsub.push(() => document.removeEventListener('visibilitychange', onVis));
    this.tick = window.setInterval(() => this.clock(), 250);

    if (this.info.mode === 'lesson') this.lesson = new Lesson(this);
    else if (!d.stepTip && d.totalSolved === 0) this.caption(app.touch ? 'Tap a square, then a height. Tap a clue to look along its row.' : 'Click a square, then a height (or press 1–' + this.n + '). Click a clue to look along its row.', 6000);
    requestAnimationFrame(() => {
      this.layout();
      if (this.disposed) return;
      this.lesson?.start();
      this.coach();
    });
  }

  private worldName() {
    return this.n === 4 ? 'sunrise' : this.n === 6 ? 'dusk' : 'midday';
  }

  // ---------- layout ----------

  boardRect(): Rect {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const hud = this.hud.getBoundingClientRect();
    const cap = this.captionEl.getBoundingClientRect();
    const pad = this.padEl.getBoundingClientRect();
    if (this.app.landscape) {
      const top = Math.max(hud.bottom, cap.bottom) + 4;
      const right = (this.solved ? W : pad.left) - 10;
      return { x: 10, y: top, w: Math.max(50, right - 10), h: Math.max(50, H - top - 8) };
    }
    const top = Math.max(hud.bottom, cap.bottom) + 2;
    const bottom = (this.solved ? H : pad.top) - 4;
    return { x: 6, y: top, w: W - 12, h: Math.max(50, bottom - top) };
  }

  layout() {
    if (this.disposed) return;
    this.padEl.style.transform = '';
    this.captionEl.style.setProperty('--cap-dy', '0px');
    const r = this.boardRect();
    const B = this.app.board;
    B.setRect(r);
    // On a big window the board stops growing (cell size cap) and used to sit
    // far from the pad at the screen edge (playtest round 1: "a long trip
    // between a square and its height button"). Slide the pad in so board and
    // pad sit together as one centred group.
    this.placeA11y();
    if (!this.solved) {
      const b = B.bounds();
      const slack = this.app.landscape ? r.w - b.w : r.h - b.h;
      const shift = Math.round(slack / 2 - 14);
      if (shift > 8) this.padEl.style.transform = this.app.landscape ? `translateX(${-shift}px)` : `translateY(${-shift}px)`;
    }
    if (this.solved) this.app.town.setRect(this.townRect(), false);
    else this.placeCaption();
    this.lesson?.place();
  }

  /**
   * On a tall window the board sits well below the caption's slot; bring the
   * caption down so its bottom rests just above the board (round 2 playtest:
   * "I kept looking up away from the towers to read it").
   */
  private placeCaption() {
    this.captionEl.style.setProperty('--cap-dy', '0px');
    if (this.solved) return;
    const cap = this.captionEl.getBoundingClientRect();
    const dy = Math.round(this.app.board.bounds().y - 6 - cap.bottom);
    if (dy > 8) this.captionEl.style.setProperty('--cap-dy', `${dy}px`);
  }

  private townRect(): Rect {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const panel = this.app.modalEl.querySelector('.panel.solved')?.getBoundingClientRect();
    const hud = this.hud.getBoundingClientRect();
    if (!panel || panel.width === 0) {
      const r = this.boardRect();
      return r;
    }
    if (this.app.landscape) return { x: 16, y: hud.bottom + 6, w: Math.max(80, panel.left - 32), h: H - hud.bottom - 24 };
    return { x: 10, y: hud.bottom + 4, w: W - 20, h: Math.max(80, panel.top - hud.bottom - 12) };
  }

  // ---------- accessible board ----------

  /**
   * The board is drawn on a canvas, so screen readers (and agents that read
   * the accessibility tree) saw no squares or clues (playtest round 1). Each
   * square and clue gets a transparent button at its place: a press goes to
   * the same handler as the canvas, and keyboard or assistive activation
   * selects the square or looks along the clue's line.
   */
  private buildA11y(p: Puzzle) {
    const n = this.n;
    this.a11y = h('div.a11y-board', { role: 'group', 'aria-label': 'Board' });
    for (let i = 0; i < n * n; i++) {
      const b = h('button', { type: 'button', tabindex: '-1', 'data-cell': String(i) });
      this.a11yCells.push(b);
      this.a11y.append(b);
    }
    const sides: Side[] = ['top', 'left', 'right', 'bottom'];
    const where: Record<Side, string> = { top: 'at the top of column', bottom: 'at the bottom of column', left: 'on the left of row', right: 'on the right of row' };
    for (const side of sides)
      for (let index = 0; index < n; index++) {
        const c = p.clues[side][index];
        if (!c) continue;
        const b = h('button', { type: 'button', tabindex: '-1', 'aria-label': `Clue ${c} ${where[side]} ${index + 1}: look along it` });
        this.a11yClues.push({ b, side, index });
        this.a11y.append(b);
      }
    this.a11y.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).tagName === 'BUTTON') this.pointer(e);
    });
    // A mouse press must not move focus onto the invisible button (it would
    // draw a focus ring once the player types a height).
    this.a11y.addEventListener('mousedown', (e) => e.preventDefault());
    this.a11y.addEventListener('click', (e) => {
      // Mouse and touch presses were handled on pointerdown; detail 0 is a
      // keyboard, assistive-tech or scripted activation.
      if (e.detail !== 0 || this.blocked) return;
      const t = e.target as HTMLElement;
      const cell = t.getAttribute('data-cell');
      if (cell != null) return this.select(Number(cell));
      const clue = this.a11yClues.find((c) => c.b === t);
      if (clue) this.lookFrom(clue.side, clue.index);
    });
    this.syncA11y();
  }

  private placeA11y() {
    const B = this.app.board;
    const cr = this.app.stage.canvas.getBoundingClientRect();
    const pr = this.el.getBoundingClientRect();
    const ox = cr.left - pr.left;
    const oy = cr.top - pr.top;
    const S = B.S;
    const put = (b: HTMLElement, x: number, y: number, size: number) => {
      b.style.left = `${Math.round(ox + x - size / 2)}px`;
      b.style.top = `${Math.round(oy + y - size / 2)}px`;
      b.style.width = b.style.height = `${Math.round(size)}px`;
    };
    this.a11yCells.forEach((b, i) => {
      const c = B.cellCenter(Math.floor(i / this.n), i % this.n);
      put(b, c.x, c.y, S - 2);
    });
    for (const { b, side, index } of this.a11yClues) {
      const c = B.clueCenter(side, index);
      put(b, c.x, c.y, S * 0.72);
    }
  }

  private syncA11y() {
    const n = this.n;
    this.a11yCells.forEach((b, i) => {
      const v = this.vals[i];
      const marks: number[] = [];
      for (let k = 1; k <= n; k++) if (this.notes[i] & (1 << k)) marks.push(k);
      const what = v ? `tower ${v}${this.givens.has(i) ? ', fixed' : ''}` : marks.length ? `empty, notes ${marks.join(' ')}` : 'empty';
      b.setAttribute('aria-label', `Row ${Math.floor(i / n) + 1}, column ${(i % n) + 1}: ${what}`);
      b.setAttribute('aria-pressed', String(i === this.selected));
    });
  }

  // ---------- clock + saving ----------

  private clock() {
    const now = performance.now();
    const dt = now - this.lastT;
    this.lastT = now;
    if (this.solved || this.paused || document.hidden || this.disposed) return;
    this.elapsed += dt;
    this.timerEl.textContent = fmtTime(this.elapsed);
    this.saveClock += dt;
    // Stuck on a bigger board: point at the free, explained step once.
    this.idle += dt;
    if (!this.nudged && !this.lesson && this.n >= 5 && this.idle > 45000 && !this.step && !this.app.modalOpen) {
      this.nudged = true;
      this.caption(this.app.touch ? 'Stuck? Tap Hint, then “Show me a step”: it’s free and shows why.' : 'Stuck? Click Hint (or press H), then “Show me a step”: it’s free and shows why.', 7000);
    }
    if (this.saveClock > 5000) {
      this.saveClock = 0;
      if (this.dirtySave || this.vals.some((v, i) => v && !this.givens.has(i))) this.flushSave();
    }
  }

  private flushSave() {
    if (this.solved || this.info.mode === 'lesson' || this.disposed) return;
    this.app.progress.savePartial(this.key, encodeBoard(this.vals.map((v, i) => (this.givens.has(i) ? 0 : v)), this.notes), this.elapsed);
    this.dirtySave = false;
  }

  // ---------- input ----------

  get blocked(): boolean {
    return this.solved || this.paused || this.app.modalOpen || this.disposed;
  }

  private pointer(e: PointerEvent) {
    if (this.blocked) return;
    const r = this.app.stage.canvas.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const B = this.app.board;
    const clue = B.clueAt(x, y);
    if (clue) {
      this.lookFrom(clue.side, clue.index);
      return;
    }
    const cell = B.cellAt(x, y);
    if (cell >= 0) this.select(cell);
  }

  private key_(e: KeyboardEvent) {
    if (this.blocked || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const n = this.n;
    if (/^[1-9]$/.test(k) && Number(k) <= n) {
      this.input(Number(k));
      e.preventDefault();
      return;
    }
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
    if (move) {
      const s = this.selected < 0 ? 0 : this.selected;
      const r = Math.max(0, Math.min(n - 1, Math.floor(s / n) + (this.selected < 0 ? 0 : move[0])));
      const c = Math.max(0, Math.min(n - 1, (s % n) + (this.selected < 0 ? 0 : move[1])));
      this.select(r * n + c);
      e.preventDefault();
      return;
    }
    if (k === 'Backspace' || k === 'Delete' || k === '0') this.erase();
    else if (k === 'n' || k === 'N') this.toggleNotes();
    else if (k === 'z' || k === 'Z') this.undo();
    else if (k === 'h' || k === 'H') this.openHints();
    else if (k === 'p' || k === 'P') this.pause();
  }

  select(i: number) {
    if (i === this.selected) return;
    this.selected = i;
    this.app.board.selected = i;
    this.syncA11y();
    // Keep the sight line while working along it (round 3: "let me hold a
    // sight line open while I pencil in candidates").
    if (!this.app.board.sight?.cells.includes(i)) this.app.board.clearSight();
    this.app.audio.play('select', { minGapMs: 30 });
    this.app.stage.invalidate();
    this.lesson?.changed();
  }

  lookFrom(side: Side, index: number) {
    const B = this.app.board;
    if (B.sight && B.sight.side === side && B.sight.index === index) {
      B.clearSight();
      return;
    }
    const r = B.look(side, index);
    this.app.audio.play('look');
    if (r && !this.lesson) {
      const what = r.count === 1 ? '1 tower' : `${r.count} towers`;
      this.caption(r.full ? (r.count === r.clue ? `You see ${what}: just right.` : `You see ${what}, but the clue says ${r.clue}.`) : `So far you can see ${what} of ${r.clue}.`, 2600);
    }
    this.lesson?.looked(side, index);
  }

  toggleNotes() {
    this.notesMode = !this.notesMode;
    this.notesBtn.classList.toggle('on', this.notesMode);
    this.notesBtn.setAttribute('aria-pressed', String(this.notesMode));
    this.padEl.classList.toggle('noting', this.notesMode);
  }

  /** A height from the pad or the keyboard. */
  input(v: number) {
    if (this.blocked) return;
    const i = this.selected;
    if (i < 0) {
      this.caption(this.app.touch ? 'Tap a square first, then a height.' : 'Click a square first, then a height.', 2200);
      this.app.audio.play('error', { gain: 0.6 });
      return;
    }
    if (this.givens.has(i)) {
      this.caption('That tower was there from the start.', 1800);
      return;
    }
    if (this.notesMode && !this.vals[i]) {
      this.apply([{ i, v0: 0, n0: this.notes[i], v1: 0, n1: this.notes[i] ^ (1 << v) }]);
      this.app.audio.play('note', { rate: 0.94 + v * 0.03 });
      return;
    }
    if (this.vals[i] === v) {
      this.erase();
      return;
    }
    const ch: Change[] = [{ i, v0: this.vals[i], n0: this.notes[i], v1: v, n1: 0 }];
    // A placed height clears that note from its row and column.
    const r = Math.floor(i / this.n);
    const c = i % this.n;
    for (let k = 0; k < this.n; k++) {
      for (const j of [r * this.n + k, k * this.n + c]) {
        if (j !== i && this.notes[j] & (1 << v) && !ch.some((x) => x.i === j)) ch.push({ i: j, v0: this.vals[j], n0: this.notes[j], v1: this.vals[j], n1: this.notes[j] & ~(1 << v) });
      }
    }
    this.apply(ch);
    this.app.board.animatePlace(i);
    this.app.audio.play('place', { rate: 0.84 + v * 0.07 });
    this.afterPlace(i);
  }

  erase() {
    if (this.blocked) return;
    const i = this.selected;
    if (i < 0 || this.givens.has(i)) return;
    if (this.vals[i]) {
      const v = this.vals[i];
      this.apply([{ i, v0: v, n0: this.notes[i], v1: 0, n1: 0 }]);
      this.app.board.animateRemove(i, v);
      this.app.audio.play('erase');
    } else if (this.notes[i]) {
      this.apply([{ i, v0: 0, n0: this.notes[i], v1: 0, n1: 0 }]);
      this.app.audio.play('erase', { gain: 0.6 });
    }
  }

  undo() {
    if (this.blocked) return;
    const g = this.history.pop();
    if (!g) return;
    for (const c of [...g].reverse()) {
      if (this.vals[c.i] && !c.v0) this.app.board.animateRemove(c.i, this.vals[c.i]);
      this.vals[c.i] = c.v0;
      this.notes[c.i] = c.n0;
      if (c.v0) this.app.board.animatePlace(c.i);
    }
    this.selected = g[0].i;
    this.app.board.selected = this.selected;
    this.app.audio.play('erase', { rate: 1.1 });
    this.refresh(false);
  }

  private apply(changes: Change[], record = true) {
    this.idle = 0;
    for (const c of changes) {
      this.vals[c.i] = c.v1;
      this.notes[c.i] = c.n1;
    }
    if (record) this.history.push(changes);
    if (this.history.length > 300) this.history.shift();
    this.dirtySave = true;
    // Notes don't change what a clue sees; towers do.
    if (changes.some((c) => c.v1 !== c.v0)) this.app.board.clearSight();
    if (this.turnFocus && this.app.board.focus === this.turnFocus && changes.some((c) => c.v1)) this.app.board.focus = null;
    this.clearStep();
    this.refresh(true);
    this.flushSave();
    this.lesson?.changed();
  }

  /** Recompute conflicts and clue states; play line feedback. */
  private refresh(feedback: boolean) {
    const B = this.app.board;
    const n = this.n;
    const before = new Map(B.clueStates);
    const hadConflicts = new Set(B.conflicts);
    B.conflicts.clear();
    B.clueStates.clear();
    let newLineOk = false;
    let newBad = false;
    for (const ln of linesFor(n)) {
      const hs = ln.cells.map((i) => this.vals[i]);
      const seen = new Map<number, number[]>();
      ln.cells.forEach((i) => {
        const v = this.vals[i];
        if (!v) return;
        const list = seen.get(v) ?? [];
        list.push(i);
        seen.set(v, list);
      });
      for (const list of seen.values()) if (list.length > 1) for (const i of list) B.conflicts.add(i);
      const full = hs.every((x) => x > 0);
      for (const [side, arr] of [[ln.startSide, hs], [ln.endSide, [...hs].reverse()]] as [Side, number[]][]) {
        const clue = this.puzzle.clues[side][ln.index];
        if (!clue) continue;
        const key = `${side}${ln.index}`;
        if (!full) continue;
        const ok = visibleCount(arr) === clue && new Set(hs).size === n;
        B.clueStates.set(key, ok ? 'ok' : 'bad');
        if (before.get(key) !== B.clueStates.get(key)) {
          if (ok) newLineOk = true;
          else newBad = true;
        }
      }
      if (full && new Set(hs).size === n && !this.puzzle.clues[ln.startSide][ln.index] && !this.puzzle.clues[ln.endSide][ln.index]) {
        // A finished line without clues still gets a little chime once.
        if (!this.lineDone.has(`${ln.kind}${ln.index}`)) newLineOk = true;
      }
      if (full && new Set(hs).size === n) this.lineDone.add(`${ln.kind}${ln.index}`);
      else this.lineDone.delete(`${ln.kind}${ln.index}`);
    }
    const newConflict = [...B.conflicts].some((i) => !hadConflicts.has(i));
    if (feedback) {
      if (newBad || newConflict) this.app.audio.play('error');
      else if (newLineOk) this.app.audio.play('line_ok');
    }
    this.syncA11y();
    this.app.stage.invalidate();
  }
  private lineDone = new Set<string>();

  private afterPlace(i: number) {
    if (i === this.coachAt && this.vals[i] === this.puzzle.solution[i]) {
      this.coachAt = -1;
      this.turnTimer = window.setTimeout(() => this.yourTurn(), 700);
    }
    if (this.vals.every((v) => v > 0)) {
      if (this.vals.every((v, k) => v === this.puzzle.solution[k])) this.onSolved();
      else {
        this.caption('Not quite: look for red clues and red squares.', 2600);
      }
    }
  }

  // ---------- captions ----------

  caption(text: string, ms = 0) {
    this.captionText.textContent = text;
    this.captionEl.classList.toggle('long', text.length > 90);
    this.captionEl.classList.toggle('on', !!text);
    clearTimeout(this.captionTimer);
    if (ms) this.captionTimer = window.setTimeout(() => (this.lesson && !this.solved ? this.lesson.recaption() : this.captionEl.classList.remove('on')), ms);
    // A long step explanation can grow past the slot the board leaves for the
    // caption: make room rather than cover the top clues.
    if (text && !this.solved && !this.disposed) {
      this.captionEl.style.setProperty('--cap-dy', '0px');
      const cap = this.captionEl.getBoundingClientRect();
      if (cap.bottom + 2 > this.app.board.bounds().y) this.layout();
      else this.placeCaption();
    }
  }

  private clearStep() {
    if (!this.step) return;
    this.step = null;
    this.app.board.focus = null;
    this.captionEl.classList.remove('on');
  }

  // ---------- hints ----------

  /**
   * A player's first fresh 5×5 or 6×6: show one move on this board and why.
   * Every round 1 and round 2 playtester stalled on that first bigger board
   * ("asked for a kind of deduction the lesson hadn't taught").
   */
  private coach() {
    const d = this.app.progress.d;
    if (this.lesson || this.n < 5 || d.bigTip || this.vals.some((v, i) => v && !this.givens.has(i))) return;
    this.app.progress.store.update((x) => void (x.bigTip = true));
    this.checkTimer = window.setTimeout(() => {
      if (this.disposed || this.solved || this.step || this.app.modalOpen || this.vals.some((v, i) => v && !this.givens.has(i))) return;
      this.showStep('Bigger boards need new tricks. Here’s one:');
      this.coachAt = (this.step as Step | null)?.cell ?? -1;
    }, 900);
  }
  /** The square the first-big-board step pointed at, until it is placed. */
  private coachAt = -1;
  private turnFocus: BoardView['focus'] = null;

  /**
   * After the coached tower: point at a line that has another placeable tower
   * (and its clues) without naming the square, so the player makes the next
   * deduction (round 3: "then invite the player to find the next placement").
   */
  private yourTurn(tries = 0) {
    if (this.disposed || this.solved || this.step) return;
    // A menu opened right after the coached tower (round 4): wait for it to close.
    if (this.app.modalOpen || this.paused) {
      if (tries < 60) this.turnTimer = window.setTimeout(() => this.yourTurn(tries + 1), 1000);
      return;
    }
    const nx = nextStep(this.puzzle, this.vals);
    if (!nx || nx.kind === 'wrong' || nx.kind === 'reveal') return;
    const n = this.n;
    const row = Array.from({ length: n }, (_, k) => Math.floor(nx.cell / n) * n + k);
    const col = Array.from({ length: n }, (_, k) => k * n + (nx.cell % n));
    const hits = (ln: number[]) => nx.cells.filter((j) => ln.includes(j)).length;
    const useCol = hits(col) > hits(row);
    const line = useCol ? col : row;
    this.turnFocus = { cell: -1, value: 0, cells: line, clues: nx.clues, t0: performance.now() };
    this.app.board.focus = this.turnFocus;
    this.caption(`Your turn: this ${useCol ? 'column' : 'row'} has another tower you can place now. Stuck? Hint → Show me a step.`, 9000);
    this.app.stage.invalidate();
  }

  showStep(lead = '') {
    const s = nextStep(this.puzzle, this.vals);
    if (!s) return;
    this.idle = 0;
    this.nudged = true;
    this.step = s;
    this.app.board.focus = { cell: s.cell, value: s.kind === 'wrong' ? 0 : s.value, cells: s.cells, clues: s.clues, t0: performance.now() };
    this.selected = s.cell;
    this.app.board.selected = s.cell;
    this.syncA11y();
    this.caption(lead ? `${lead} ${s.text}` : s.text);
    this.app.audio.play('hint');
    this.app.stage.invalidate();
    if (!this.app.progress.d.stepTip) this.app.progress.store.update((d) => void (d.stepTip = true));
  }

  revealOne(): boolean {
    if (this.app.progress.d.hints <= 0) return false;
    let i = this.selected;
    if (i < 0 || this.givens.has(i) || this.vals[i] === this.puzzle.solution[i]) {
      const s = nextStep(this.puzzle, this.vals);
      i = s ? s.cell : this.vals.findIndex((v, k) => v !== this.puzzle.solution[k]);
    }
    if (i < 0) return false;
    this.app.progress.store.update((d) => void (d.hints = Math.max(0, d.hints - 1)), true);
    this.hintBadge.textContent = String(this.app.progress.d.hints);
    this.selected = i;
    this.app.board.selected = i;
    const v = this.puzzle.solution[i];
    this.apply([{ i, v0: this.vals[i], n0: this.notes[i], v1: v, n1: 0 }]);
    this.app.board.animatePlace(i);
    this.app.audio.play('hint');
    this.app.audio.play('place', { rate: 0.84 + v * 0.07 });
    this.afterPlace(i);
    return true;
  }

  checkMistakes(): number {
    const wrong = this.vals.map((v, i) => (v && v !== this.puzzle.solution[i] ? i : -1)).filter((i) => i >= 0);
    if (!wrong.length) {
      this.app.audio.play('hint');
      this.app.toast('No mistakes so far!');
      return 0;
    }
    this.app.board.flashWrong(wrong);
    this.app.audio.play('error');
    // Say why and leave them up in red for a moment before they come off, so
    // the player can compare with the clue (round 2 playtest).
    let at = wrong[0];
    let why: ReturnType<typeof whyWrong> = null;
    for (const i of wrong) {
      why = whyWrong(this.puzzle, this.vals, i);
      if (why) {
        at = i;
        break;
      }
    }
    const v = this.vals[at];
    const reason = why ? why.text[0].toLowerCase() + why.text.slice(1) : 'it doesn’t match the answer, even if nothing rules it out yet.';
    this.caption(wrong.length === 1 ? `This ${v} can’t stay: ${reason}` : `${wrong.length} towers don’t fit (in red). The ${v}: ${reason}`, 5000);
    const focus = { cell: at, value: 0, cells: why?.cells ?? [], clues: why?.clues ?? [], t0: performance.now() };
    this.app.board.focus = focus;
    this.app.stage.invalidate();
    const was = wrong.map((i) => this.vals[i]);
    clearTimeout(this.checkTimer);
    this.checkTimer = window.setTimeout(() => {
      if (this.disposed) return;
      const still = wrong.filter((i, k) => this.vals[i] === was[k]);
      if (still.length) {
        for (const i of still) this.app.board.animateRemove(i, this.vals[i]);
        this.apply(still.map((i) => ({ i, v0: this.vals[i], n0: this.notes[i], v1: 0, n1: 0 })));
        this.app.toast(still.length === 1 ? 'Took off 1 wrong tower.' : `Took off ${still.length} wrong towers.`);
      }
      if (this.app.board.focus === focus) this.app.board.focus = null;
      this.app.stage.invalidate();
    }, 2300);
    return wrong.length;
  }

  openHints() {
    if (this.blocked) return;
    this.setPaused(true);
    this.renderHints();
  }

  private renderHints() {
    const app = this.app;
    const d = app.progress.d;
    const close = () => {
      app.closeModal();
      this.setPaused(false);
    };
    const panel = h('div.panel.hints', { role: 'dialog', 'aria-label': 'Hints' });
    panel.append(
      h('div.panel-head', {}, h('h2', {}, 'Need a hand?'), button('round small', icon('close'), close, { 'aria-label': 'Close' })),
      button('opt', [icon('steps'), h('span.l', {}, h('b', {}, 'Show me a step'), h('small', {}, 'Free: one tower you can place, and why'))], () => {
        app.closeModal();
        this.setPaused(false);
        this.showStep();
      }),
      button('opt', [icon('hint'), h('span.l', {}, h('b', {}, 'Reveal a tower'), h('small', {}, `Uses 1 hint · you have ${d.hints}/${MAX_HINTS}`))], () => {
        app.closeModal();
        this.setPaused(false);
        if (this.revealOne()) app.toast('Revealed! (1 hint used)');
      }, { disabled: d.hints <= 0 }),
      button('opt', [icon('check'), h('span.l', {}, h('b', {}, 'Check mistakes'), h('small', {}, 'Free: takes off any wrong towers'))], () => {
        app.closeModal();
        this.setPaused(false);
        this.checkMistakes();
      }),
    );
    const refill = `Every new puzzle you solve gives +1 hint, up to ${MAX_HINTS}.`;
    panel.append(h('p.fine', {}, d.hints <= 0 ? `Out of hints. Steps and checks stay free. ${refill}` : refill));
    app.openModal(panel);
  }

  // ---------- pause ----------

  setPaused(p: boolean) {
    this.paused = p;
  }

  pause() {
    if (this.blocked) return;
    this.setPaused(true);
    const app = this.app;
    const resume = () => {
      app.closeModal();
      this.setPaused(false);
    };
    const panel = h(
      'div.panel.pause',
      { role: 'dialog', 'aria-label': 'Paused' },
      h('h2', {}, 'Paused'),
      button('primary wide', [icon('play'), h('span', {}, 'Resume')], resume),
      app.audioToggles(),
      button('secondary wide', [icon('book'), h('span', {}, 'How to play')], () => app.openPuzzle('lesson')),
      button('secondary wide', [icon('home'), h('span', {}, 'Home')], () => this.goHome()),
    );
    app.openModal(panel);
  }

  goHome() {
    this.app.showTitle();
  }

  // ---------- solved ----------

  private onSolved() {
    if (this.solved) return;
    this.solved = true;
    this.a11y.hidden = true;
    const app = this.app;
    const B = app.board;
    this.lesson?.finish();
    this.selected = -1;
    B.selected = -1;
    B.showSelection = false;
    B.solvedWave();
    app.audio.play('solved');
    const res = this.info.mode === 'lesson' ? null : app.progress.recordSolve(this.key, this.elapsed);
    if (this.info.mode === 'lesson') app.progress.store.update((d) => void (d.tutorialDone = true), true);
    const n = this.n;
    window.setTimeout(() => {
      if (this.disposed) return;
      // The board lifts into a little town.
      const T = app.town;
      T.set(this.puzzle.solution, n, this.worldName());
      T.yaw = -0.62;
      T.spin = 0.18;
      T.alpha = 1;
      T.setRect(this.boardRect());
      T.visible = true;
      T.onRise = (_i, hgt) => app.audio.play('rise', { rate: 0.8 + hgt * 0.07, minGapMs: 20 });
      const gap = n >= 6 ? 45 : n === 5 ? 60 : 80;
      T.riseAll(performance.now(), gap);
      const fade = performance.now();
      const step = () => {
        const t = (performance.now() - fade) / 350;
        B.alpha = Math.max(0, 1 - t);
        app.stage.invalidate();
        if (t < 1 && !this.disposed) requestAnimationFrame(step);
        else B.visible = false;
      };
      requestAnimationFrame(step);
      const riseMs = n * n * gap + 450;
      window.setTimeout(() => {
        if (this.disposed) return;
        const bb = this.boardRect();
        app.confetti.burst(bb.x, bb.x + bb.w, bb.y - 20, 80);
        if (res?.fullSet || res?.streakUp) app.audio.play('set_done');
        this.showResult(res);
      }, Math.min(riseMs, 2600));
    }, 650);
  }

  private showResult(res: ReturnType<App['progress']['recordSolve']> | null) {
    const app = this.app;
    const info = this.info;
    const next = app.nextAfter(this.key);
    const nextInfo = next ? parseKey(next) : null;
    const panel = h('div.panel.solved.wait', { role: 'dialog', 'aria-label': 'Solved' });
    const head = info.mode === 'lesson' ? 'Lesson done!' : 'Solved!';
    panel.append(h('h2', {}, head));
    if (info.mode !== 'lesson') {
      panel.append(h('div.time', {}, h('span.big', {}, fmtTime(this.elapsed)), res?.newBest ? h('span.best.new', {}, 'New best!') : res?.best != null && res.best < this.elapsed - 999 ? h('span.best', {}, `Best ${fmtTime(res.best)}`) : null));
    } else {
      panel.append(h('p.sub', {}, 'You know the rules. Now try today’s first puzzle.'));
    }
    const chips = h('div.chips');
    if (info.mode === 'daily' && info.date === today()) {
      const st = app.progress.currentStreak();
      chips.append(h('span.chip.flame', {}, icon('flame'), `${st}-day streak`));
    }
    if (res?.hintGained) chips.append(h('span.chip', {}, icon('hint'), '+1 hint'));
    if (res?.fullSet) chips.append(h('span.chip.gold', {}, icon('star'), info.date === today() ? 'Full set today!' : 'Full set!'));
    if (info.mode === 'endless') chips.append(h('span.chip', {}, icon('infinity'), `${app.progress.d.endless[info.n].solved} solved`));
    if (chips.childNodes.length) panel.append(chips);
    // Today's three, so the set is visible at a glance.
    if (info.mode === 'daily') {
      const row = h('div.set');
      for (const n of [4, 5, 6]) {
        const t = app.progress.dailyTime(info.date!, n);
        row.append(h('span.dot', { class: `${t != null ? 'done' : ''} ${n === info.n ? 'cur' : ''}` }, `${n}×${n}`, t != null ? icon('check') : null));
      }
      panel.append(row);
    }
    const nextLabel = !next
      ? info.mode === 'daily' && info.date === today()
        ? 'All done for today'
        : 'Home'
      : nextInfo?.mode === 'endless'
        ? `Next ${LEVEL_NAME[nextInfo.n]} puzzle`
        : nextInfo?.mode === 'daily'
          ? nextInfo.date === today()
            ? `Next: today's ${nextInfo.n}×${nextInfo.n}`
            : `Next: ${shortDate(nextInfo.date!)} ${nextInfo.n}×${nextInfo.n}`
          : 'Next';
    const btns = h('div.btns');
    const go = button('primary wide', [h('span', {}, nextLabel), icon('next')], () => app.goNext(this.key));
    btns.append(go);
    const sec = h('div.row');
    sec.append(button('secondary', [icon('home'), h('span', {}, 'Home')], () => app.showTitle()));
    if (info.mode !== 'lesson') sec.append(button('secondary', [icon('calendar'), h('span', {}, 'Archive')], () => app.showArchive()));
    if (info.mode !== 'endless' && info.mode !== 'lesson') sec.append(button('secondary', [icon('infinity'), h('span', {}, 'Endless')], () => app.showEndless()));
    btns.append(sec);
    panel.append(btns);
    app.openModal(panel, app.landscape ? 'side' : 'bottom');
    this.app.root.classList.add('result');
    requestAnimationFrame(() => {
      this.app.town.setRect(this.townRect(), true);
      window.setTimeout(() => panel.classList.remove('wait'), 350);
    });
  }

  dispose() {
    if (this.disposed) return;
    this.flushSave();
    this.disposed = true;
    clearInterval(this.tick);
    clearTimeout(this.captionTimer);
    clearTimeout(this.checkTimer);
    clearTimeout(this.turnTimer);
    for (const u of this.unsub) u();
    this.lesson?.dispose();
    this.app.board.visible = false;
    this.app.board.focus = null;
    this.app.board.pulseClue = null;
    this.app.town.onRise = null;
    this.app.root.classList.remove('result');
    clear(this.el);
    this.el.remove();
  }
}
