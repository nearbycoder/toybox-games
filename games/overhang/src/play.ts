// One open level: the HUD, the tray, input (pointer, touch, keyboard),
// placing and taking back bricks, undo, hints, and the win.
import type { App } from './app';
import { Board, pieceName, type Level, type Placed } from './logic/model';
import { Solver, type Step } from './logic/solver';
import type { Ghost } from './render/board';
import { brickSVG } from './render/brick';
import { h, button } from './ui/dom';
import { icon } from './ui/icons';

type Hist = { kind: 'place'; id: number } | { kind: 'lift'; pieces: Placed[] };

interface Ptr {
  id: number;
  mode: 'aim' | 'press' | 'tray';
  sx: number;
  sy: number;
  moved: boolean;
  pieceId?: number;
  slot?: number;
  wasSel?: boolean;
  touch: boolean;
}

export interface SessionMeta {
  key: string;
  /** "1-3" or "#12". */
  label: string;
  name: string;
  tip?: string;
  /** Run the first-level walkthrough. */
  coach?: boolean;
}

const HINT_COOLDOWN = 15000;

export class Session {
  readonly board: Board;
  readonly el: HTMLElement;
  sel: number | null = null;
  clean = true;
  done = false;
  private history: Hist[] = [];
  private trayEl: HTMLElement;
  private slotEls: HTMLButtonElement[] = [];
  private coachEl: HTMLElement;
  private hintBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private ptr: Ptr | null = null;
  private cur = { x: 0, y: 0 };
  private kb = false;
  private hintAt = 0;
  private winPanel: HTMLElement | null = null;
  private hintTimer = 0;
  private coachStep: '' | 'pick' | 'place' | 'fill' = '';
  private tipTimer = 0;
  private off: (() => void)[] = [];
  private side = false;

  constructor(
    readonly app: App,
    readonly level: Level,
    readonly meta: SessionMeta,
  ) {
    this.board = new Board(level);
    const v = app.view;
    v.reset();
    v.board = this.board;
    v.visible = true;
    app.fx.clear();

    this.undoBtn = button('round hud-btn', icon('undo'), () => this.undo(), { 'aria-label': 'Undo (Z)', title: 'Undo (Z)' });
    this.hintBtn = button('round hud-btn hint-btn', [icon('hint'), h('i.cool')], () => this.hint(), { 'aria-label': 'Hint (H)', title: 'Hint (H)' });
    const restart = button('round hud-btn', icon('restart'), () => this.restart(), { 'aria-label': 'Start over (R)', title: 'Start over (R)' });
    const menu = button('round hud-btn', icon('pause'), () => app.pauseMenu(), { 'aria-label': 'Menu', title: 'Menu (Esc)' });
    const hud = h(
      'div.hud',
      {},
      menu,
      h('div.level-name', {}, h('span.lbl', {}, meta.label), h('span.nm', {}, meta.name)),
      h('div.hud-right', {}, this.undoBtn, this.hintBtn, restart),
    );
    this.trayEl = h('div.tray', { role: 'toolbar', 'aria-label': 'Brick tray' });
    this.coachEl = h('div.coach', { 'aria-live': 'polite' });
    this.el = h('div.play', {}, hud, this.coachEl, this.trayEl);
    app.screenEl.append(this.el);
    this.buildTray();

    // Board input.
    const st = app.stageEl;
    const on = <K extends keyof HTMLElementEventMap>(t: EventTarget, ev: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      t.addEventListener(ev, fn as EventListener, opts);
      this.off.push(() => t.removeEventListener(ev, fn as EventListener, opts));
    };
    on(st, 'pointerdown', (e) => this.down(e));
    on(st, 'pointermove', (e) => this.move(e));
    on(st, 'pointerup', (e) => this.up(e));
    on(st, 'pointercancel', () => this.cancel());
    on(st, 'pointerleave', (e) => {
      if (!this.ptr && e.pointerType === 'mouse') {
        v.ghost = null;
        v.hoverId = null;
        app.stage.invalidate();
      }
    });
    on(window, 'keydown', (e) => this.key(e));

    this.firstCursor();
    this.updateHud();
    if (meta.coach) this.setCoach('pick');
    else if (meta.tip) this.showTip(meta.tip.replace('{Tap}', app.touch ? 'Tap' : 'Click'));
    v.invite = true;
  }

  dispose() {
    for (const f of this.off) f();
    this.off = [];
    clearInterval(this.hintTimer);
    clearTimeout(this.tipTimer);
    this.el.remove();
    this.app.fx.hand = null;
  }

  // ---------- layout ----------

  layout() {
    const app = this.app;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (this.winPanel) return this.layoutWin();
    this.side = W >= H * 1.15 && W >= 600;
    this.el.classList.toggle('side', this.side);
    this.sizeTray();
    const hud = this.el.querySelector('.hud')!.getBoundingClientRect();
    const tray = this.trayEl.getBoundingClientRect();
    const pad = Math.max(10, Math.min(W, H) * 0.025);
    let r;
    if (this.side) r = { x: pad, y: hud.bottom + pad * 0.6, w: tray.left - pad * 2, h: H - hud.bottom - pad * 1.8 };
    else r = { x: pad, y: hud.bottom + pad * 0.6, w: W - pad * 2, h: tray.top - hud.bottom - pad * 1.4 };
    app.view.rect = r;
    app.view.sink = this.side ? 0.55 : 0.72;
    app.view.fit();
  }

  /** After a win: move the finished build into the space the result card leaves. */
  fitAround(panel: HTMLElement) {
    this.winPanel = panel;
    this.el.classList.add('won');
    this.layoutWin();
  }

  private layoutWin() {
    const panel = this.winPanel!;
    const v = this.app.view;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const hud = this.el.querySelector('.hud')!.getBoundingClientRect();
    const pad = Math.max(10, Math.min(W, H) * 0.025);
    // offsetLeft/Top ignore the card's slide-in transform.
    const left = panel.offsetLeft;
    const top = panel.offsetTop;
    const y = hud.bottom + pad * 0.6;
    const r =
      left > W * 0.3
        ? { x: pad, y, w: left - pad * 2, h: H - y - pad * 1.2 }
        : { x: pad, y, w: W - pad * 2, h: top - y - pad };
    if (r.w < 120 || r.h < 100) return;
    const from = { ...v.rect };
    const s0 = v.sink;
    const s1 = left > W * 0.3 ? 0.55 : 0.85;
    const t0 = performance.now();
    const step = () => {
      if (this.app.session !== this || this.winPanel !== panel) return;
      const k = Math.min(1, (performance.now() - t0) / 450);
      const e = 1 - Math.pow(1 - k, 3);
      v.rect = { x: from.x + (r.x - from.x) * e, y: from.y + (r.y - from.y) * e, w: from.w + (r.w - from.w) * e, h: from.h + (r.h - from.h) * e };
      v.sink = s0 + (s1 - s0) * e;
      v.fit();
      this.app.stage.invalidate();
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /** Pick the brick scale so the tray fits its panel. */
  private sizeTray() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const types = this.level.tray.map((s) => s.type);
    const maxW = Math.max(...types.map((t) => t.w));
    let u: number;
    if (this.side) {
      const panel = Math.min(300, Math.max(170, W * 0.24));
      this.trayEl.style.width = `${panel}px`;
      this.el.style.setProperty('--tray-w', `${panel}px`);
      u = Math.min(30, (panel - 36) / maxW);
      // Short screens: shrink so every slot fits in the column.
      const rows = types.reduce((s, t) => s + t.h + 0.6, 0);
      u = Math.min(u, (H - 130) / (rows + types.length * 0.9));
    } else {
      this.trayEl.style.width = '';
      const total = types.reduce((s, t) => s + t.w + 1.6, 0);
      u = Math.min(26, Math.max(14, (W - 32) / Math.max(10, total / 1.6)));
      if (H < 700) u = Math.min(u, 20);
    }
    u = Math.max(12, Math.floor(u));
    if (u !== this.u) {
      this.u = u;
      this.slotEls.forEach((b, k) => {
        const old = b.querySelector('svg');
        const svg = brickSVG(this.level.tray[k].type, u);
        if (old) old.replaceWith(svg);
      });
    }
  }
  private u = 0;

  private buildTray() {
    this.trayEl.replaceChildren();
    this.slotEls = this.level.tray.map((s, k) => {
      const b = h(
        'button.slot',
        { type: 'button', 'aria-label': `${pieceName(s.type)}`, 'data-k': String(k) },
        brickSVG(s.type, 20),
        h('span.count', {}, ''),
        h('span.key', { 'aria-hidden': 'true' }, String(k + 1)),
      );
      b.addEventListener('pointerdown', (e) => this.slotDown(e, k));
      b.addEventListener('pointermove', (e) => this.slotMove(e));
      b.addEventListener('pointerup', (e) => this.slotUp(e));
      b.addEventListener('pointercancel', () => this.cancel());
      b.addEventListener('click', (e) => {
        // Pointer presses are handled on pointerdown/up; this is the keyboard.
        if (e.detail === 0) this.toggle(k);
      });
      this.trayEl.append(b);
      return b;
    });
    this.updateTray();
  }

  private updateTray() {
    const rem = this.board.remaining();
    this.slotEls.forEach((b, k) => {
      const n = rem[k];
      (b.querySelector('.count') as HTMLElement).textContent = n > 1 ? `×${n}` : n === 1 ? '' : '';
      b.classList.toggle('empty', n <= 0);
      b.classList.toggle('sel', this.sel === k);
      b.setAttribute('aria-pressed', String(this.sel === k));
      b.setAttribute('aria-label', `${pieceName(this.level.tray[k].type)}, ${n} left`);
    });
  }

  private updateHud() {
    this.undoBtn.disabled = this.history.length === 0 || this.done;
  }

  // ---------- selection ----------

  select(k: number | null, quiet = false) {
    if (k != null && this.board.remaining()[k] <= 0) return;
    this.sel = k;
    if (k != null && !quiet) this.app.audio.play('pick');
    this.updateTray();
    if (k != null && this.coachStep === 'pick') this.setCoach('place');
    if (this.kb) this.kbGhost();
    else if (k == null) this.app.view.ghost = null;
    this.app.stage.invalidate();
  }

  private toggle(k: number) {
    this.select(this.sel === k ? null : k);
  }

  // ---------- pointer on the board ----------

  private pt(e: PointerEvent) {
    return { x: e.clientX, y: e.clientY };
  }

  private down(e: PointerEvent) {
    if (this.done || this.app.modalOpen) return;
    if (e.button > 0) return;
    this.kb = false;
    this.app.view.cursor = null;
    const p = this.pt(e);
    const touch = e.pointerType !== 'mouse';
    try {
      this.app.stageEl.setPointerCapture(e.pointerId);
    } catch {
      /* not capturable */
    }
    if (this.sel != null) {
      this.ptr = { id: e.pointerId, mode: 'aim', sx: p.x, sy: p.y, moved: false, touch };
      this.aim(p.x, p.y);
      return;
    }
    const piece = this.app.view.pieceAt(p.x, p.y);
    if (piece && !piece.anchor) {
      this.ptr = { id: e.pointerId, mode: 'press', sx: p.x, sy: p.y, moved: false, pieceId: piece.id, touch };
      return;
    }
    if (this.app.view.overGrid(p.x, p.y, 0)) {
      // Nothing in hand: point at the tray.
      this.nudgeTray();
    }
  }

  private move(e: PointerEvent) {
    const p = this.pt(e);
    const v = this.app.view;
    if (!this.ptr) {
      if (e.pointerType !== 'mouse' || this.done) return;
      if (this.sel != null) this.aim(p.x, p.y);
      else {
        const q = v.pieceAt(p.x, p.y);
        const id = q && !q.anchor ? q.id : null;
        if (id !== v.hoverId) {
          v.hoverId = id;
          this.app.stageEl.style.cursor = id != null ? 'grab' : '';
          this.app.stage.invalidate();
        }
      }
      return;
    }
    if (this.ptr.id !== e.pointerId) return;
    const moved = Math.hypot(p.x - this.ptr.sx, p.y - this.ptr.sy) > 8;
    if (moved) this.ptr.moved = true;
    if (this.ptr.mode === 'aim') this.aim(p.x, p.y);
    else if (this.ptr.mode === 'press' && moved && this.ptr.pieceId != null) {
      // Drag a placed brick: it comes off (and anything resting only on it), into the hand.
      const id = this.ptr.pieceId;
      this.ptr.mode = 'aim';
      this.takeBack(id, true);
      this.aim(p.x, p.y);
    }
  }

  private up(e: PointerEvent) {
    const ptr = this.ptr;
    if (!ptr || ptr.id !== e.pointerId) return;
    this.ptr = null;
    const p = this.pt(e);
    if (ptr.mode === 'aim') {
      this.commit(p.x, p.y);
      if (ptr.touch) this.app.view.ghost = null;
    } else if (ptr.mode === 'press' && ptr.pieceId != null) {
      this.takeBack(ptr.pieceId, false);
    }
    this.app.stage.invalidate();
  }

  private cancel() {
    this.ptr = null;
    this.app.view.ghost = null;
    this.app.fx.hand = null;
    this.app.stage.invalidate();
  }

  // ---------- pointer on the tray ----------

  private slotDown(e: PointerEvent, k: number) {
    if (this.done || e.button > 0) return;
    e.preventDefault();
    this.kb = false;
    this.app.view.cursor = null;
    const b = this.slotEls[k];
    if (this.board.remaining()[k] <= 0) {
      this.app.audio.play('bonk');
      return;
    }
    try {
      b.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const wasSel = this.sel === k;
    this.ptr = { id: e.pointerId, mode: 'tray', sx: e.clientX, sy: e.clientY, moved: false, slot: k, wasSel, touch: e.pointerType !== 'mouse' };
    if (!wasSel) this.select(k);
  }

  private slotMove(e: PointerEvent) {
    const ptr = this.ptr;
    if (!ptr || ptr.mode !== 'tray' || ptr.id !== e.pointerId) return;
    if (!ptr.moved && Math.hypot(e.clientX - ptr.sx, e.clientY - ptr.sy) < 8) return;
    ptr.moved = true;
    this.dragAt(e.clientX, e.clientY);
  }

  private slotUp(e: PointerEvent) {
    const ptr = this.ptr;
    if (!ptr || ptr.mode !== 'tray' || ptr.id !== e.pointerId) return;
    this.ptr = null;
    this.app.fx.hand = null;
    if (ptr.moved) {
      if (this.app.view.overGrid(e.clientX, e.clientY)) this.commit(e.clientX, e.clientY);
      this.app.view.ghost = null;
    } else if (ptr.wasSel) this.select(null);
    this.app.stage.invalidate();
  }

  /** The brick in hand follows the pointer: snapped over the board, loose elsewhere. */
  private dragAt(x: number, y: number) {
    const v = this.app.view;
    if (this.sel == null) return;
    const g = v.overGrid(x, y) ? this.snap(this.sel, x, y) : null;
    v.ghost = g;
    this.app.fx.hand = g ? null : { type: this.level.tray[this.sel].type, c: v.c, px: x, py: y - v.c * 0.4 };
    this.app.stage.invalidate();
    this.app.fxStage.invalidate();
  }

  // ---------- aiming and placing ----------

  /** Best spot for the brick near a screen point: covers the pointed cell, fits, and is nearest the pointer. */
  snap(slot: number, px: number, py: number): Ghost | null {
    const t = this.level.tray[slot].type;
    const v = this.app.view;
    const { fx, fy } = v.toCell(px, py);
    const tx = fx - t.w / 2;
    const ty = fy - t.h / 2;
    const cx = Math.floor(fx);
    const cy = Math.floor(fy);
    let best: Ghost | null = null;
    let bestD = Infinity;
    for (let y = Math.round(ty) - 1; y <= Math.round(ty) + 1; y++)
      for (let x = Math.round(tx) - 1; x <= Math.round(tx) + 1; x++) {
        const fit = this.board.check(t, x, y);
        if (fit === 'blocked') continue;
        const covers = cx >= x && cx < x + t.w && cy >= y && cy < y + t.h;
        // Nearest wins; a spot where it can stay gets a small edge over one where it can't.
        const d = Math.abs(x - tx) + Math.abs(y - ty) * 1.2 + (fit === 'unsupported' ? 0.6 : 0) + (covers ? 0 : 0.9);
        if (d < bestD) {
          bestD = d;
          best = { type: t, x, y, fit };
        }
      }
    return bestD < 2.6 ? best : null;
  }

  private aim(x: number, y: number) {
    if (this.sel == null) return;
    const v = this.app.view;
    v.ghost = this.snap(this.sel, x, y);
    v.loose = null;
    v.hoverId = null;
    this.app.stage.invalidate();
  }

  private commit(x: number, y: number) {
    const v = this.app.view;
    if (this.sel == null) return;
    const g = this.snap(this.sel, x, y);
    if (g) this.place(this.sel, g.x, g.y);
    else if (v.overGrid(x, y, 0)) {
      this.app.audio.play('bonk');
      v.shake();
    } else if (this.ptr == null && !v.overGrid(x, y, 1.5)) {
      // A tap far from the outline puts the brick down.
      this.select(null);
    }
  }

  place(slot: number, x: number, y: number) {
    const app = this.app;
    const v = app.view;
    const t = this.level.tray[slot].type;
    if (this.board.remaining()[slot] <= 0) return;
    const fit = this.board.check(t, x, y);
    if (fit === 'blocked') {
      app.audio.play('bonk');
      v.shake();
      return;
    }
    const r = v.cellRect(x, y, t.w, t.h);
    if (fit === 'unsupported') {
      // It can't stay: rock, slip off a smooth tile or drop into the water.
      let slide = 0;
      let onTile = false;
      for (let dx = 0; dx < t.w; dx++) {
        const q = this.board.at(x + dx, y - 1);
        if (q?.type.tile) {
          onTile = true;
          slide = x + t.w / 2 < q.x + q.type.w / 2 ? -1 : 1;
        }
      }
      app.fx.tumble(t, v.c, r.x + r.w / 2, r.y + r.h, { slide, rockMs: 320 });
      app.audio.play('tumble');
      // Over water, it lands with a splash.
      let wet = false;
      for (let dx = 0; dx < t.w; dx++) if (!this.level.ground[x + dx]) wet = true;
      if (wet && !onTile) setTimeout(() => app.audio.play('splash'), 560);
      v.ghost = null;
      const water = y === 0;
      app.progress.store.update((d) => {
        d.falls++;
      });
      const n = app.progress.d.falls;
      if (onTile) this.toast('Tiles have no studs, so it slid off.');
      else if (water) this.toast('Water has no studs to grip.');
      else if (n <= 3 || n % 6 === 0) this.toast('Nothing to grip, so it fell. A brick needs a stud below.');
      this.flashSlot(slot);
      // It tumbled back into the tray: the hand is empty.
      this.select(null, true);
      return;
    }
    const p = this.board.place(t, x, y);
    this.history.push({ kind: 'place', id: p.id });
    v.dropIn(p.id);
    v.hint = null;
    v.flagId = null;
    v.invite = false;
    app.audio.play('snap', { rate: 1.12 - Math.min(5, t.w * t.h) * 0.05, minGapMs: 10 });
    setTimeout(() => app.fx.puff(r.x + 4, r.y + r.h, v.c), 80);
    setTimeout(() => app.fx.puff(r.x + r.w - 4, r.y + r.h, v.c), 80);
    // One brick per pick: the hand is empty again after every placement.
    this.select(null, true);
    if (this.coachStep === 'place') this.setCoach('fill');
    this.updateHud();
    this.checkWin();
    if (this.kb) this.kbGhost();
  }

  /** Take a placed brick off. Anything resting only on it loses its grip and tumbles. */
  takeBack(id: number, toHand: boolean) {
    const app = this.app;
    const v = app.view;
    const p = this.board.pieces.get(id);
    if (!p || p.anchor || this.done) return;
    const r = v.cellRect(p.x, p.y, p.type.w, p.type.h);
    const gone = this.board.remove(id);
    if (!gone.length) return;
    this.history.push({ kind: 'lift', pieces: gone });
    this.clean = false;
    v.hoverId = null;
    v.flagId = null;
    v.hint = null;
    app.stageEl.style.cursor = '';
    const slot = this.slotOf(p.type.key);
    if (!toHand) {
      const to = this.slotCenter(slot);
      app.fx.fly(p.type, v.c, r.x + r.w / 2, r.y + r.h / 2, to.x, to.y, 380);
      app.audio.play('lift');
    } else {
      app.audio.play('pick');
      this.sel = slot;
    }
    gone.slice(1).forEach((q, k) => {
      const qr = v.cellRect(q.x, q.y, q.type.w, q.type.h);
      app.fx.tumble(q.type, v.c, qr.x + qr.w / 2, qr.y + qr.h, { rockMs: 260 + k * 70 });
    });
    if (gone.length > 1) {
      app.audio.play('tumble');
      if (!app.progress.d.seen.cascade) {
        app.progress.store.update((d) => {
          d.seen.cascade = 1;
        });
        this.toast('The bricks on top lost their grip!');
      }
    }
    this.updateTray();
    this.updateHud();
  }

  undo() {
    if (this.done) return;
    const hst = this.history.pop();
    const app = this.app;
    const v = app.view;
    if (!hst) {
      app.audio.play('bonk');
      return;
    }
    this.clean = false;
    v.hint = null;
    v.flagId = null;
    if (hst.kind === 'place') {
      const p = this.board.pieces.get(hst.id);
      if (p) {
        const r = v.cellRect(p.x, p.y, p.type.w, p.type.h);
        this.board.remove(hst.id);
        const to = this.slotCenter(this.slotOf(p.type.key));
        app.fx.fly(p.type, v.c, r.x + r.w / 2, r.y + r.h / 2, to.x, to.y, 320);
      }
    } else {
      for (const p of [...hst.pieces].sort((a, b) => a.y - b.y)) {
        this.board.place(p.type, p.x, p.y, p.id);
        v.popIn(p.id);
      }
    }
    app.audio.play('undo');
    this.updateTray();
    this.updateHud();
    if (this.kb) this.kbGhost();
    app.stage.invalidate();
  }

  restart() {
    if (this.done) return;
    const app = this.app;
    const v = app.view;
    const placed = this.board.placed();
    if (!placed.length) return;
    placed
      .sort((a, b) => b.y - a.y)
      .forEach((p, k) => {
        const r = v.cellRect(p.x, p.y, p.type.w, p.type.h);
        app.fx.tumble(p.type, v.c, r.x + r.w / 2, r.y + r.h, { rockMs: 60 + k * 25 });
      });
    this.board.clear();
    this.history = [];
    this.clean = true;
    v.hint = null;
    v.flagId = null;
    app.audio.play('tumble');
    this.select(null, true);
    this.updateHud();
    app.stage.invalidate();
  }

  // ---------- hints ----------

  hint() {
    if (this.done) return;
    const app = this.app;
    const v = app.view;
    const now = performance.now();
    if (now < this.hintAt) {
      this.toast(`Next hint in ${Math.ceil((this.hintAt - now) / 1000)} s`);
      return;
    }
    const steps = new Solver(this.level, this.board).solve();
    if (steps && steps.length) {
      const s = this.pickHint(steps);
      v.hint = { type: s.type, x: s.x, y: s.y };
      v.flagId = null;
      const k = this.slotOf(s.type.key);
      this.select(k, true);
      this.toast(`Try the ${pieceName(s.type)} here.`);
    } else {
      const id = this.culprit();
      v.flagId = id;
      v.hint = null;
      this.toast(id != null ? `This brick blocks the build. ${app.touch ? 'Tap' : 'Click'} it to take it back.` : 'Something is stuck. Try starting over.');
    }
    this.clean = false;
    app.audio.play('hint');
    this.hintAt = now + HINT_COOLDOWN;
    this.hintBtn.classList.add('cooling');
    clearInterval(this.hintTimer);
    const tick = () => {
      const left = Math.max(0, this.hintAt - performance.now());
      this.hintBtn.style.setProperty('--cool', String(left / HINT_COOLDOWN));
      if (!left) {
        this.hintBtn.classList.remove('cooling');
        clearInterval(this.hintTimer);
      }
    };
    tick();
    this.hintTimer = window.setInterval(tick, 200);
    app.stage.invalidate();
  }

  /** A step the player can place right now; the overhanging ones teach the most. */
  private pickHint(steps: Step[]): Step {
    const ok = steps.filter((s) => this.board.check(s.type, s.x, s.y) === 'ok');
    const { inside, W, ground } = this.level;
    const hangs = (s: Step) => {
      for (let dx = 0; dx < s.type.w; dx++) {
        const x = s.x + dx;
        if (s.y === 0 ? !ground[x] : !inside[(s.y - 1) * W + x] && !this.board.at(x, s.y - 1)) return true;
      }
      return false;
    };
    return ok.find(hangs) ?? ok[0] ?? steps[0];
  }

  /** The most recent brick whose removal makes the level solvable again. */
  private culprit(): number | null {
    const placed = this.board.placed().reverse();
    for (const p of placed) {
      const b = new Board(this.level);
      for (const q of this.board.placed()) b.place(q.type, q.x, q.y, q.id);
      b.remove(p.id);
      if (new Solver(this.level, b).solve()) return p.id;
    }
    return placed[0]?.id ?? null;
  }

  // ---------- win ----------

  private checkWin() {
    if (!this.board.full()) return;
    this.done = true;
    this.sel = null;
    const app = this.app;
    const v = app.view;
    v.ghost = null;
    v.cursor = null;
    this.updateTray();
    this.updateHud();
    this.setCoach('');
    this.hideTip();
    setTimeout(() => {
      v.celebrate();
      app.audio.play('win');
      const top = v.cellRect(0, this.level.H - 1, this.level.W, 1);
      app.fx.confetti(top.x - 20, top.x + top.w + 20, top.y, 80);
    }, 260);
    setTimeout(() => app.solved(this), 1300);
  }

  buildString(): string {
    return this.board
      .placed()
      .map((p) => `${p.type.key}@${p.x},${p.y}`)
      .join(';');
  }

  // ---------- keyboard ----------

  private firstCursor() {
    const { W, H, inside } = this.level;
    for (let i = 0; i < W * H; i++)
      if (inside[i] && this.board.occ[i] < 0) {
        this.cur = { x: i % W, y: (i / W) | 0 };
        return;
      }
  }

  private kbGhost() {
    const v = this.app.view;
    if (this.sel == null || this.done) {
      v.ghost = null;
      v.cursor = this.done ? null : { ...this.cur };
      const q = this.board.at(this.cur.x, this.cur.y);
      v.hoverId = q && !q.anchor ? q.id : null;
    } else {
      const t = this.level.tray[this.sel].type;
      this.cur.x = Math.max(0, Math.min(this.level.W - t.w, this.cur.x));
      this.cur.y = Math.max(0, Math.min(this.level.H - t.h, this.cur.y));
      const fit = this.board.check(t, this.cur.x, this.cur.y);
      v.ghost = fit === 'blocked' ? null : { type: t, x: this.cur.x, y: this.cur.y, fit };
      v.cursor = { ...this.cur };
      v.hoverId = null;
    }
    this.app.stage.invalidate();
  }

  private key(e: KeyboardEvent) {
    if (this.app.modalOpen || this.done) return;
    // Keyboard players get keycaps on the tray slots.
    this.el.classList.add('kbd');
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.undo();
      }
      return;
    }
    const tgt = e.target as HTMLElement | null;
    const onButton = !!tgt && tgt.tagName === 'BUTTON';
    const k = e.key;
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], a: [-1, 0], d: [1, 0], w: [0, 1], s: [0, -1] };
    if (arrows[k]) {
      e.preventDefault();
      if (onButton) tgt!.blur();
      if (this.kb) {
        const [dx, dy] = arrows[k];
        this.cur.x = Math.max(0, Math.min(this.level.W - 1, this.cur.x + dx));
        this.cur.y = Math.max(0, Math.min(this.level.H - 1, this.cur.y + dy));
      }
      this.kb = true;
      this.kbGhost();
      return;
    }
    if ((k === 'Enter' || k === ' ') && !onButton) {
      e.preventDefault();
      this.kb = true;
      if (this.sel != null) this.place(this.sel, this.cur.x, this.cur.y);
      else {
        const q = this.board.at(this.cur.x, this.cur.y);
        if (q && !q.anchor) this.takeBack(q.id, false);
        else this.nudgeTray();
      }
      this.kbGhost();
      return;
    }
    if (/^[1-9]$/.test(k)) {
      const n = +k - 1;
      if (n < this.level.tray.length) {
        this.kb = true;
        this.select(n);
        if (this.sel == null) this.app.audio.play('bonk');
      }
      return;
    }
    if (k === 'Tab' && !onButton) {
      e.preventDefault();
      this.cycle(e.shiftKey ? -1 : 1);
      return;
    }
    if (k === 'q' || k === 'e') {
      this.cycle(k === 'q' ? -1 : 1);
      return;
    }
    if (k === 'z' || k === 'Backspace' || k === 'u') {
      e.preventDefault();
      this.undo();
    } else if (k === 'h') this.hint();
    else if (k === 'r') this.restart();
    else if (k === 'Escape') {
      if (this.sel != null) this.select(null);
      else this.app.pauseMenu();
    }
  }

  private cycle(dir: number) {
    const rem = this.board.remaining();
    const n = rem.length;
    let k = this.sel ?? (dir > 0 ? -1 : 0);
    for (let i = 0; i < n; i++) {
      k = (k + dir + n) % n;
      if (rem[k] > 0) {
        this.kb = true;
        this.select(k);
        return;
      }
    }
  }

  // ---------- helpers ----------

  slotOf(key: string): number {
    return this.level.tray.findIndex((s) => s.type.key === key);
  }

  private slotCenter(k: number): { x: number; y: number } {
    const b = this.slotEls[k]?.getBoundingClientRect();
    if (!b) return { x: window.innerWidth / 2, y: window.innerHeight };
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  }

  private flashSlot(k: number) {
    const b = this.slotEls[k];
    if (!b) return;
    b.classList.remove('flash');
    void b.offsetWidth;
    b.classList.add('flash');
  }

  private nudgeTray() {
    this.trayEl.classList.remove('nudge');
    void this.trayEl.offsetWidth;
    this.trayEl.classList.add('nudge');
    if (!this.board.placed().length) this.toast(`${this.app.touch ? 'Tap' : 'Click'} a brick in the tray first.`);
  }

  private toast(t: string) {
    this.hideTip();
    this.app.toast(t);
  }

  // ---------- coaching ----------

  private setCoach(step: '' | 'pick' | 'place' | 'fill') {
    this.coachStep = step;
    const tap = this.app.touch ? 'Tap' : 'Click';
    this.slotEls.forEach((b) => b.classList.remove('pulse'));
    const v = this.app.view;
    if (step === 'pick') {
      this.coach(`${tap} a brick in the tray`);
      this.slotEls[this.slotEls.length - 1]?.classList.add('pulse');
    } else if (step === 'place') {
      this.coach(`Now ${tap.toLowerCase()} inside the outline`);
      v.invite = true;
    } else if (step === 'fill') {
      this.coach('Fill the whole outline!');
      this.app.progress.store.update((d) => {
        d.seen.coach = 1;
      });
      clearTimeout(this.tipTimer);
      this.tipTimer = window.setTimeout(() => this.coachStep === 'fill' && this.setCoach(''), 2600);
    } else this.coach('');
  }

  private coach(text: string) {
    this.coachEl.textContent = text;
    this.coachEl.classList.toggle('on', !!text);
  }

  private showTip(text: string) {
    this.coach(text);
    clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => this.hideTip(), 6000);
  }

  private hideTip() {
    if (!this.coachStep) this.coach('');
  }
}
