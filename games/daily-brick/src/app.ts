import { AudioEngine } from '@core/audio';
import { guessDevice } from '@core/device';
import { Progress } from './progress';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { addDays, dailyKey, EPOCH, endlessKey, parseKey, puzzleFor, SIZES, today, WORLD, type World } from './catalog';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { Stage } from './render/stage';
import { BoardView, type Rect } from './render/board';
import { TownView } from './render/town';
import { Confetti } from './render/confetti';
import { WORLDS } from './render/bricks';
import { renderTitle, TITLE_TOWN } from './ui/title';
import { renderArchive } from './ui/archive';
import { renderEndless } from './ui/endless';
import { Session } from './play/session';

export type ScreenName = 'boot' | 'title' | 'archive' | 'endless' | 'play';

/**
 * Owns the audio, save data, the canvas stage and the screen
 * layers. Sessions (one per open puzzle) live in play/session.ts.
 */
export class App {
  readonly audio = new AudioEngine();
  readonly progress = new Progress();
  readonly stageEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  readonly toastEl: HTMLElement;
  readonly stage: Stage;
  readonly board: BoardView;
  readonly town: TownView;
  readonly confetti: Confetti;
  session: Session | null = null;
  screen: ScreenName = 'boot';
  landscape = true;
  archiveMonth: string | null = null;
  private musicStarted = false;
  private resizeCbs: (() => void)[] = [];
  private toastTimer = 0;

  /** A touch screen is the main input: say "tap", not "click". */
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
    this.stage = new Stage(this.stageEl);
    this.board = new BoardView(this.stage);
    this.town = new TownView(this.stage);
    this.confetti = new Confetti(this.stage);
    this.stage.layers = [this.town, this.board, this.confetti];
  }

  async boot() {
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    // Keep scroll keys and the context menu inside the game, so the page never scrolls under the player.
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
    window.addEventListener(
      'wheel',
      (e) => {
        const t = e.target as Element | null;
        if (e.ctrlKey || !t?.closest?.('.scroll, .panel')) e.preventDefault();
      },
      { passive: false },
    );
    ui.tap = () => this.audio.play('ui_tap', { minGapMs: 40 });
    this.stage.start();
    this.showTitle();

    this.progress.load();
    const d = this.progress.d;
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await Promise.all([this.audio.load(SFX_FIRST), fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null, this.preloadBackdrops()]);
    void this.audio.load(SFX_LATER);
    if (this.screen === 'title') this.showTitle();
  }

  private preloadBackdrops(): Promise<unknown> {
    // The title's backdrop first; the others load while the player reads it.
    const load = (src: string) =>
      new Promise((r) => {
        const img = new Image();
        img.onload = img.onerror = () => r(null);
        img.src = `./${src}`;
      });
    const first = load(WORLDS.midday.bg);
    void first.then(() => Promise.all([load(WORLDS.sunrise.bg), load(WORLDS.dusk.bg)]));
    return Promise.race([first, new Promise((r) => setTimeout(r, 1500))]);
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
    this.stage.resize(w, hgt);
    for (const cb of this.resizeCbs) cb();
    requestAnimationFrame(() => {
      if (this.screen === 'title') this.placeTitleTown();
      this.session?.layout();
    });
  }

  onResize(cb: () => void): () => void {
    this.resizeCbs.push(cb);
    return () => {
      this.resizeCbs = this.resizeCbs.filter((c) => c !== cb);
    };
  }

  setWorld(world: World) {
    this.root.dataset.world = world;
    this.root.style.backgroundImage = `linear-gradient(${WORLDS[world].tint}, ${WORLDS[world].tint}), url(./${WORLDS[world].bg})`;
  }

  // ---------- screens ----------

  private leaveSession() {
    if (this.session) {
      this.session.dispose();
      this.session = null;
    }
    this.board.visible = false;
    this.confetti.clear();
    this.stage.invalidate();
  }

  showTitle() {
    this.closeModal();
    this.leaveSession();
    this.screen = 'title';
    this.setWorld('midday');
    clear(this.screenEl);
    this.screenEl.append(renderTitle(this));
    this.town.set(TITLE_TOWN.heights, TITLE_TOWN.n, 'midday');
    this.town.spin = 0.16;
    this.town.alpha = 1;
    this.town.visible = true;
    requestAnimationFrame(() => this.placeTitleTown());
  }

  private placeTitleTown() {
    const slot = this.screenEl.querySelector('[data-town]');
    if (!slot) return;
    const r = slot.getBoundingClientRect();
    this.town.setRect({ x: r.left, y: r.top, w: r.width, h: r.height });
  }

  showArchive(month?: string) {
    this.closeModal();
    this.leaveSession();
    this.screen = 'archive';
    if (month) this.archiveMonth = month;
    this.setWorld('sunrise');
    this.town.visible = false;
    clear(this.screenEl);
    this.screenEl.append(renderArchive(this));
  }

  showEndless() {
    this.closeModal();
    this.leaveSession();
    this.screen = 'endless';
    this.setWorld('dusk');
    this.town.visible = false;
    clear(this.screenEl);
    this.screenEl.append(renderEndless(this));
  }

  /**
   * A puzzle the player picked (title tile, archive day, endless card). A
   * first-timer gets the lesson first and lands on their pick after it (round 2
   * playtester went straight to a daily tile and never saw the lesson).
   */
  choose(key: string) {
    if (!this.progress.d.tutorialDone && key !== 'lesson') {
      this.afterLesson = key;
      return this.openPuzzle('lesson');
    }
    this.openPuzzle(key);
  }
  /** Where the lesson leads, when the player picked a puzzle before it. */
  afterLesson: string | null = null;

  openPuzzle(key: string) {
    const p = puzzleFor(key);
    if (!p) return;
    if (key !== 'lesson') this.afterLesson = null;
    this.startMusicOnce();
    this.closeModal();
    this.leaveSession();
    this.screen = 'play';
    this.town.visible = false;
    this.town.spin = 0.12;
    clear(this.screenEl);
    const info = parseKey(key)!;
    this.setWorld(WORLD[info.n]);
    if (info.mode !== 'lesson') {
      this.progress.store.update((d) => {
        d.lastKey = key;
      });
    }
    this.session = new Session(this, key, p);
  }

  /** The first daily of a date still to solve, or null. */
  nextDaily(date: string, after = 0): string | null {
    for (const n of SIZES) if (n > after && this.progress.dailyTime(date, n) == null) return dailyKey(date, n);
    return null;
  }

  /** The most recent archive puzzle still to solve (yesterday first). */
  nextArchive(from = addDays(today(), -1)): string | null {
    for (let d = from; d >= EPOCH; d = addDays(d, -1)) {
      const k = this.nextDaily(d);
      if (k) return k;
    }
    return null;
  }

  endlessNext(n: number): string {
    return endlessKey(n, this.progress.d.endless[n].at);
  }

  /** What the title's main button opens. */
  primaryKey(): { key: string; label: string } {
    const d = this.progress.d;
    if (!d.tutorialDone) return { key: 'lesson', label: 'Play' };
    const last = d.lastKey;
    if (last && d.partial[last]) {
      const info = parseKey(last);
      if (info && (info.mode !== 'daily' || info.date === today() || this.progress.dailyTime(info.date!, info.n) == null)) return { key: last, label: 'Continue' };
    }
    const t = this.nextDaily(today());
    if (t) return { key: t, label: d.daily[today()] ? 'Next daily' : "Play today's puzzle" };
    return { key: this.nextArchive() ?? this.endlessNext(5), label: 'Keep playing' };
  }

  play() {
    void this.openPuzzle(this.primaryKey().key);
  }

  /** Next button on the result card: the next puzzle, or home when there is none. */
  goNext(key: string) {
    const next = this.nextAfter(key);
    if (next) this.openPuzzle(next);
    else this.showTitle();
  }

  nextAfter(key: string): string | null {
    const info = parseKey(key);
    if (!info) return null;
    if (info.mode === 'lesson') return this.afterLesson ?? this.nextDaily(today());
    if (info.mode === 'endless') return this.endlessNext(info.n);
    const same = this.nextDaily(info.date!, info.n) ?? this.nextDaily(info.date!);
    if (same) return same;
    // Today's set done: carry on into the archive, newest day first.
    if (info.date === today()) return this.nextArchive();
    return this.nextArchive(addDays(info.date!, -1));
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

  openModal(panel: HTMLElement, dock: 'center' | 'side' | 'bottom' = 'center') {
    clear(this.modalEl);
    this.modalEl.className = `on dock-${dock}`;
    this.modalEl.append(panel);
    // A centred, dimmed panel (pause, hints) is the only thing in reach: take
    // the screen behind it out of the accessibility tree too (round 4 playtest).
    // (aria-hidden as well: DOM-based snapshot tools don't read inert.)
    this.screenEl.inert = dock === 'center';
    if (dock === 'center') this.screenEl.setAttribute('aria-hidden', 'true');
    else this.screenEl.removeAttribute('aria-hidden');
    requestAnimationFrame(() => panel.classList.add('in'));
    const first = panel.querySelector<HTMLButtonElement>('button.primary, button');
    first?.focus({ preventScroll: true });
  }

  closeModal() {
    this.screenEl.inert = false;
    this.screenEl.removeAttribute('aria-hidden');
    this.modalEl.className = '';
    clear(this.modalEl);
  }

  get modalOpen() {
    return this.modalEl.classList.contains('on');
  }

  toast(text: string, ms = 2200) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('on');
      // Empty the live region once it fades, so an old message doesn't linger
      // for screen readers on later screens (playtest round 1).
      this.toastTimer = window.setTimeout(() => (this.toastEl.textContent = ''), 300);
    }, ms);
  }

  /** The play area left for the board or town, from the session's layout. */
  boardRect(): Rect {
    return this.session?.boardRect() ?? { x: 0, y: 0, w: this.stage.w, h: this.stage.h };
  }
}
