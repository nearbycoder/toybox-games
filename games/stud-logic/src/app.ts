import { AudioEngine } from '@core/audio';
import { guessDevice } from '@core/device';
import { Progress } from './progress';
import { shelves, byId, todayKey, dailyFor, type Puzzle } from './catalog';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { renderTitle } from './ui/title';
import { renderShelves } from './ui/shelves';
import type { Engine } from './play/engine';
import type { Insets } from './render/boardView';
import type { Change } from './board';

export type ScreenName = 'boot' | 'title' | 'shelves' | 'play';

/**
 * Owns the audio, save data and the screen layers. The 3D engine
 * lives in a separate chunk that loads while the title is already showing.
 */
export class App {
  readonly audio = new AudioEngine();
  readonly progress = new Progress();
  readonly stageEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  readonly toastEl: HTMLElement;
  engine: Engine | null = null;
  private enginePromise: Promise<Engine> | null = null;
  screen: ScreenName = 'boot';
  ready = false;
  landscape = true;
  shelfTab = 'garden';
  /** Undo history per unfinished puzzle, kept for this page visit only. */
  readonly undoCache = new Map<string, { enc: string; history: Change[][] }>();
  private musicStarted = false;
  /** A touch screen is the main input: show touch wording, not keys. */
  get touch(): boolean {
    return guessDevice() !== 'desktop' || window.matchMedia?.('(pointer: coarse)').matches === true;
  }
  private resizeCbs: (() => void)[] = [];
  private toastTimer = 0;

  constructor(readonly root: HTMLElement) {
    clear(root);
    this.stageEl = h('div#stage');
    this.screenEl = h('div#screen');
    this.modalEl = h('div#modal');
    this.toastEl = h('div#toast', { role: 'status', 'aria-live': 'polite' });
    root.append(this.stageEl, this.screenEl, this.modalEl, this.toastEl);
  }

  async boot() {
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    // Keep scroll keys and the context menu inside the game, so the page never scrolls.
    window.addEventListener(
      'keydown',
      (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
          const t = e.target as HTMLElement | null;
          if (!(t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'))) e.preventDefault();
        }
      },
      { capture: true },
    );
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    // Wheel scrolls only the shelf grid and panels; never the page around the game.
    window.addEventListener(
      'wheel',
      (e) => {
        const t = e.target as Element | null;
        if (e.ctrlKey || !t?.closest?.('.tiles, .tabs, .panel')) e.preventDefault();
      },
      { passive: false },
    );
    ui.tap = () => this.audio.play('ui_tap', { minGapMs: 40 });

    this.showTitle();

    this.progress.load();
    const d = this.progress.d;
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);

    this.enginePromise = import('./play/engine').then((m) => m.Engine.create(this));
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await Promise.all([
      this.enginePromise,
      this.audio.load(SFX_FIRST),
      fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null,
    ]);
    this.engine = await this.enginePromise;
    this.ready = true;
    void this.audio.load(SFX_LATER);
    if (this.screen === 'title') this.showTitle();
    document.body.classList.add('ready');
  }

  // ---------- layout ----------

  layout() {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    this.landscape = w >= hgt * 1.05;
    this.root.classList.toggle('landscape', this.landscape);
    this.root.classList.toggle('portrait', !this.landscape);
    this.root.classList.toggle('short', hgt < 520);
    this.root.classList.toggle('narrow', w < 520);
    this.engine?.resize(w, hgt);
    for (const cb of this.resizeCbs) cb();
  }

  onResize(cb: () => void): () => void {
    this.resizeCbs.push(cb);
    return () => {
      this.resizeCbs = this.resizeCbs.filter((c) => c !== cb);
    };
  }

  /** Space an element covers, as board insets (CSS px). */
  insetsAround(els: (Element | null)[], margin = 14): Insets {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ins: Insets = { top: margin, right: margin, bottom: margin, left: margin };
    for (const el of els) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Which edge does this element hug? Pick the side that leaves the most room.
      const room = {
        top: H - r.bottom,
        bottom: r.top,
        left: W - r.right,
        right: r.left,
      };
      const best = (Object.keys(room) as (keyof Insets)[]).reduce((a, b) => {
        const area = (k: keyof Insets) => (k === 'top' || k === 'bottom' ? room[k] * W : room[k] * H);
        return area(b) > area(a) ? b : a;
      });
      if (best === 'top') ins.top = Math.max(ins.top, r.bottom + margin);
      if (best === 'bottom') ins.bottom = Math.max(ins.bottom, H - r.top + margin);
      if (best === 'left') ins.left = Math.max(ins.left, r.right + margin);
      if (best === 'right') ins.right = Math.max(ins.right, W - r.left + margin);
    }
    return ins;
  }

  // ---------- screens ----------

  showTitle() {
    this.closeModal();
    this.screen = 'title';
    clear(this.screenEl);
    const el = renderTitle(this);
    this.screenEl.append(el);
    if (this.engine) {
      const p = this.backdropPuzzle();
      if (p) {
        this.engine.backdrop(p);
        requestAnimationFrame(() => this.engine?.setBackdropInsets(this.insetsAround([...el.querySelectorAll('[data-inset]')], 18)));
      }
    }
  }

  showShelves(shelfId = this.shelfTab) {
    this.closeModal();
    this.screen = 'shelves';
    this.shelfTab = shelfId;
    this.engine?.clearView();
    clear(this.screenEl);
    this.screenEl.append(renderShelves(this, shelfId));
  }

  async openPuzzle(id: string, daily = false) {
    const p = byId.get(id);
    if (!p) return;
    this.startMusicOnce();
    const engine = this.engine ?? (this.enginePromise ? await this.enginePromise : null);
    if (!engine) return;
    this.closeModal();
    this.screen = 'play';
    clear(this.screenEl);
    if (p.shelfId !== 'daily') {
      this.shelfTab = p.shelfId;
      this.progress.store.update((d) => {
        d.lastPuzzle = id;
      });
    }
    engine.play(p, daily);
  }

  play() {
    const d = this.progress.d;
    const id = d.tutorialDone ? this.progress.nextPuzzleId() : shelves[0]?.puzzles[0]?.id;
    if (id) void this.openPuzzle(id);
  }

  playDaily() {
    const left = this.progress.dailyLeft();
    if (left) {
      this.audio.play('ui_tap');
      const p = dailyFor(todayKey());
      const size = p ? ` ${p.w}×${p.h}` : '';
      this.toast(`Solve ${left} more to unlock the${size} Daily.`);
      return;
    }
    const p = dailyFor(todayKey());
    if (p) void this.openPuzzle(p.id, true);
  }

  /** The puzzle after p: next unsolved on its shelf, then the next open shelf. */
  nextAfter(p: Puzzle): string | null {
    const d = this.progress.d;
    const si = shelves.findIndex((s) => s.id === p.shelfId);
    if (si >= 0) {
      const list = shelves[si].puzzles;
      for (let k = 1; k <= list.length; k++) {
        const q = list[(p.index + k) % list.length];
        if (d.solved[q.id] == null) return q.id;
      }
    }
    return this.progress.nextPuzzleId();
  }

  /** Next button: open the puzzle after p, or the shelves when none is left. */
  async goNext(p: Puzzle) {
    if (this.navBusy) return;
    this.navBusy = true;
    try {
      const next = this.nextAfter(p);
      if (next) await this.openPuzzle(next);
      else this.showShelves();
    } finally {
      this.navBusy = false;
    }
  }
  private navBusy = false;

  backdropPuzzle(): Puzzle | null {
    const d = this.progress.d;
    const last = d.lastPuzzle && d.solved[d.lastPuzzle] != null ? byId.get(d.lastPuzzle) : null;
    return last ?? byId.get('woodland-fox') ?? shelves[0]?.puzzles[0] ?? null;
  }

  // ---------- audio & settings ----------

  startMusicOnce() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    this.audio.unlock();
    this.audio.startMusic('music_loop');
  }

  setSfx(on: boolean) {
    this.audio.setSfx(on);
    this.progress.store.update((d) => {
      d.sfx = on;
    });
  }

  setMusic(on: boolean) {
    this.audio.setMusic(on);
    if (on) this.startMusicOnce();
    this.progress.store.update((d) => {
      d.music = on;
    });
  }

  /** Sound + music toggles, shared by the title and pause screens. */
  audioToggles(): HTMLElement {
    const d = this.progress.d;
    const wrap = h('div.toggles');
    const sfx = button('round', icon(d.sfx ? 'sound' : 'soundOff'), () => {
      this.setSfx(!this.progress.d.sfx);
      sfx.replaceChildren(icon(this.progress.d.sfx ? 'sound' : 'soundOff'));
      sfx.setAttribute('aria-pressed', String(this.progress.d.sfx));
    }, { 'aria-label': 'Sound effects', 'aria-pressed': String(d.sfx) });
    const mus = button('round', icon(d.music ? 'music' : 'musicOff'), () => {
      this.setMusic(!this.progress.d.music);
      mus.replaceChildren(icon(this.progress.d.music ? 'music' : 'musicOff'));
      mus.setAttribute('aria-pressed', String(this.progress.d.music));
    }, { 'aria-label': 'Music', 'aria-pressed': String(d.music) });
    wrap.append(sfx, mus);
    return wrap;
  }

  // ---------- modal + toast ----------

  openModal(panel: HTMLElement, dock: 'center' | 'side' = 'center') {
    clear(this.modalEl);
    this.modalEl.className = `on dock-${dock}`;
    this.modalEl.append(panel);
    requestAnimationFrame(() => panel.classList.add('in'));
    const first = panel.querySelector<HTMLButtonElement>('button.primary, button');
    first?.focus({ preventScroll: true });
  }

  closeModal() {
    this.modalEl.className = '';
    clear(this.modalEl);
  }

  get modalOpen() {
    return this.modalEl.classList.contains('on');
  }

  toast(text: string, ms = 2200) {
    this.toastEl.textContent = text;
    // Never on top of a control. On the title it belongs to the menu (at the
    // default spot it covered the Play button): centred on it, below it in
    // landscape (only the footer line is there), above it in portrait.
    const menu = this.screen === 'title' ? this.screenEl.querySelector('.menu') : null;
    const r = menu?.getBoundingClientRect();
    const st = this.toastEl.style;
    // Same width as the menu, so its edges line up with the buttons.
    st.minWidth = r && r.height ? `${Math.round(r.width)}px` : '';
    if (r && r.height) {
      const gap = 14;
      const bottom = this.landscape ? window.innerHeight - r.bottom - gap - this.toastEl.offsetHeight : window.innerHeight - r.top + gap;
      st.bottom = `${Math.round(Math.max(8, bottom))}px`;
      st.left = `${Math.round(r.left + r.width / 2)}px`;
    } else {
      st.bottom = '';
      st.left = '';
    }
    this.toastEl.classList.add('on');
    this.root.classList.add('toasting');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('on');
      this.root.classList.remove('toasting');
    }, ms);
  }
}
