import { AudioEngine } from '@core/audio';
import { guessDevice } from '@core/device';
import { Progress } from './progress.ts';
import { SETS, ALL, byId, SET_UNLOCK, DAILY_AFTER, type Entry } from './catalog.ts';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds.ts';
import { h, clear, ui, button } from './ui/dom.ts';
import { icon } from './ui/icons.ts';
import { renderTitle } from './ui/title.ts';
import { renderLevels } from './ui/levels.ts';
import type { Engine } from './engine.ts';
import { dailyEntry, todayKey } from './daily.ts';
import type { Insets } from './render/stage.ts';

export type ScreenName = 'boot' | 'title' | 'levels' | 'play';

/** A puzzle to play: one from the sets, or the daily. */
export interface PlayTarget {
  entry: Entry;
  daily?: string;
}

/**
 * Owns audio, save data and the screen layers. The 3D engine loads in its own
 * chunk while the title is already up.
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
  levelsScroll = 0;
  private musicStarted = false;
  private resizeCbs: (() => void)[] = [];
  private toastTimer = 0;

  get touch(): boolean {
    return guessDevice() !== 'desktop' || window.matchMedia?.('(pointer: coarse)').matches === true;
  }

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
    window.addEventListener(
      'keydown',
      (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown', 'Home', 'End', 'Tab'].includes(e.key)) {
          const t = e.target as HTMLElement | null;
          const onButton = t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter');
          // Tab moves focus on menus; in play it picks pieces.
          if (e.key === 'Tab' && this.screen !== 'play') return;
          if (!onButton) e.preventDefault();
        }
      },
      { capture: true },
    );
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener(
      'wheel',
      (e) => {
        const t = e.target as Element | null;
        if (e.ctrlKey || !t?.closest?.('.scroll')) e.preventDefault();
      },
      { passive: false },
    );
    ui.tap = () => this.audio.play('ui_tap', { minGapMs: 40 });

    this.progress.load();
    const d = this.progress.d;
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);

    this.showTitle();

    this.enginePromise = import('./engine.ts').then((m) => m.Engine.create(this));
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

  /** Room taken by HUD elements along each edge (CSS px). */
  insetsAround(els: (Element | null)[], margin = 10): Insets {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ins: Insets = { top: margin, right: margin, bottom: margin, left: margin };
    for (const el of els) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      const room = { top: H - r.bottom, bottom: r.top, left: W - r.right, right: r.left };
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

  private leavePlay() {
    this.engine?.endSession();
  }

  showTitle() {
    this.closeModal();
    this.leavePlay();
    this.screen = 'title';
    clear(this.screenEl);
    const el = renderTitle(this);
    this.screenEl.append(el);
    if (this.engine) {
      const ins = () => this.insetsAround([...el.querySelectorAll('[data-inset]')], 8);
      requestAnimationFrame(() => this.engine?.attract(ins()));
    }
  }

  showLevels() {
    this.closeModal();
    this.leavePlay();
    this.screen = 'levels';
    this.engine?.stopAttract();
    clear(this.screenEl);
    this.screenEl.append(renderLevels(this));
  }

  /** Continue: the first unsolved open puzzle. */
  nextUnsolved(): Entry {
    const d = this.progress.d;
    if (d.last) {
      const e = byId.get(d.last);
      if (e && !this.progress.solved(e.puzzle.id)) return e;
    }
    for (const e of ALL) if (!this.progress.solved(e.puzzle.id) && this.isOpen(e)) return e;
    return ALL[ALL.length - 1];
  }

  setOpen(si: number): boolean {
    if (si === 0) return true;
    const prev = SETS[si - 1];
    return prev.entries.filter((e) => this.progress.solved(e.puzzle.id)).length >= SET_UNLOCK;
  }

  /** Inside an open set, you may run one puzzle ahead of what you've solved. */
  isOpen(e: Entry): boolean {
    if (!this.setOpen(e.set)) return false;
    const s = SETS[e.set];
    if (e.n === 0 || this.progress.solved(e.puzzle.id)) return true;
    return this.progress.solved(s.entries[e.n - 1].puzzle.id) || (e.n >= 2 && this.progress.solved(s.entries[e.n - 2].puzzle.id));
  }

  solvedCount(): number {
    return ALL.filter((e) => this.progress.solved(e.puzzle.id)).length;
  }

  starCount(): number {
    return ALL.reduce((a, e) => a + (this.progress.d.stars[e.puzzle.id] ?? 0), 0);
  }

  dailyOpen(): boolean {
    return this.solvedCount() >= DAILY_AFTER;
  }

  async play(entry: Entry) {
    this.startMusicOnce();
    const engine = this.engine ?? (this.enginePromise ? await this.enginePromise : null);
    if (!engine) return;
    this.closeModal();
    this.screen = 'play';
    this.progress.store.update((d) => (d.last = entry.puzzle.id));
    clear(this.screenEl);
    engine.startSession({ entry });
  }

  async playDaily() {
    this.startMusicOnce();
    const engine = this.engine ?? (this.enginePromise ? await this.enginePromise : null);
    if (!engine) return;
    this.closeModal();
    this.screen = 'play';
    clear(this.screenEl);
    const key = todayKey();
    engine.startSession({ entry: dailyEntry(key), daily: key });
  }

  startMusicOnce() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    this.audio.startMusic('music_loop');
  }

  // ---------- shared bits ----------

  audioToggles(): HTMLElement {
    const d = this.progress.d;
    const sfx = button('round ghost', icon(d.sfx ? 'sound' : 'soundOff'), () => {
      this.progress.store.update((s) => (s.sfx = !s.sfx));
      this.audio.setSfx(this.progress.d.sfx);
      sfx.replaceChildren(icon(this.progress.d.sfx ? 'sound' : 'soundOff'));
      sfx.setAttribute('aria-label', this.progress.d.sfx ? 'Sound on' : 'Sound off');
    }, { 'aria-label': d.sfx ? 'Sound on' : 'Sound off', title: 'Sound' });
    const mus = button('round ghost', icon(d.music ? 'music' : 'musicOff'), () => {
      this.progress.store.update((s) => (s.music = !s.music));
      this.audio.setMusic(this.progress.d.music);
      if (this.progress.d.music) this.startMusicOnce();
      mus.replaceChildren(icon(this.progress.d.music ? 'music' : 'musicOff'));
      mus.setAttribute('aria-label', this.progress.d.music ? 'Music on' : 'Music off');
    }, { 'aria-label': d.music ? 'Music on' : 'Music off', title: 'Music' });
    return h('div.toggles', {}, sfx, mus);
  }

  toast(msg: string, ms = 2200) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('show'), ms);
  }

  openModal(el: HTMLElement) {
    clear(this.modalEl);
    this.modalEl.append(el);
    this.modalEl.classList.add('open');
  }

  closeModal() {
    clear(this.modalEl);
    this.modalEl.classList.remove('open');
  }
}
