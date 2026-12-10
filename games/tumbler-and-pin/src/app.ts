import { AudioEngine } from './audio';
import { guessDevice } from '@core/device';
import { Progress } from './progress';
import { allLocks, lockById, type LockSpec } from './locks/catalog';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { renderSynth } from './synth';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { renderTitle, renderJobs, renderCabinet, introCard, rewardCard, finaleCard } from './ui/screens';
import type { Stage, Insets } from './render/stage';
import type { Session } from './play/session';

type Runtime = typeof import('./play/runtime');
export type ScreenName = 'boot' | 'title' | 'jobs' | 'cabinet' | 'play';

/**
 * Owns the audio, save data and the screen layers. Three.js and the lock
 * models load in a separate chunk while the title is already showing.
 */
export class App {
  readonly audio = new AudioEngine();
  readonly progress = new Progress();
  readonly stageEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  readonly toastEl: HTMLElement;
  stage!: Stage;
  session: Session | null = null;
  private rt: Runtime | null = null;
  private rtPromise: Promise<Runtime> | null = null;
  screen: ScreenName = 'boot';
  ready = false;
  landscape = true;
  private musicStarted = false;
  private toastTimer = 0;
  private modalEsc: (() => void) | null = null;
  private resizeCbs: (() => void)[] = [];

  /** A touch screen is the main input: show touch wording, not keys. */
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
    // Keep scroll keys and the context menu inside the game, so the page never scrolls.
    window.addEventListener(
      'keydown',
      (e) => {
        if (this.modalOpen()) {
          if (e.key === 'Escape' && this.modalEsc) {
            e.preventDefault();
            this.modalEsc();
          }
          return;
        }
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown', 'Home', 'End', 'Tab'].includes(e.key)) {
          const t = e.target as HTMLElement | null;
          const onButton = t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter');
          const tabOnMenu = e.key === 'Tab' && this.screen !== 'play';
          if (!onButton && !tabOnMenu) e.preventDefault();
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

    this.rtPromise = this.loadRuntime();
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await Promise.all([
      this.rtPromise,
      this.audio.load(SFX_FIRST),
      renderSynth().then((m) => {
        for (const [name, { buf, gain }] of m) this.audio.addBuffer(name, buf, gain);
      }),
      fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null,
    ]);
    this.ready = true;
    void this.audio.load(SFX_LATER);
    if (this.screen === 'title') this.showTitle();
    document.body.classList.add('ready');
  }

  private async loadRuntime(): Promise<Runtime> {
    const rt = await import('./play/runtime');
    this.stage = new rt.Stage(this.stageEl);
    this.stage.resize(window.innerWidth, window.innerHeight);
    await rt.loadParts();
    this.rt = rt;
    return rt;
  }

  // ---------- layout ----------

  layout() {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    this.landscape = w >= hgt * 1.05;
    this.root.classList.toggle('landscape', this.landscape);
    this.root.classList.toggle('portrait', !this.landscape);
    this.root.classList.toggle('short', hgt < 560);
    this.root.classList.toggle('narrow', w < 560);
    // Inline, so the relative URL resolves against the page.
    this.root.style.backgroundImage = `url(./${this.landscape ? 'bg-wide' : 'bg-tall'}.jpg)`;
    this.stage?.resize(w, hgt);
    this.session?.layoutInsets();
    for (const cb of this.resizeCbs) cb();
  }

  onResize(cb: () => void): () => void {
    this.resizeCbs.push(cb);
    return () => {
      this.resizeCbs = this.resizeCbs.filter((c) => c !== cb);
    };
  }

  /** Space the HUD covers, as camera insets (CSS px). */
  insetsAround(els: (Element | null)[], margin = 14): Insets {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const ins: Insets = { top: margin, right: margin, bottom: margin, left: margin };
    for (const el of els) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Which edge does this element hug? Pick the side that leaves the most room.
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
    if (this.session) {
      this.session.dispose();
      this.session = null;
    }
  }

  private setScreen(name: ScreenName, el: HTMLElement) {
    this.closeModal();
    this.leavePlay();
    this.screen = name;
    this.root.dataset.screen = name;
    clear(this.screenEl);
    this.screenEl.append(el);
  }

  showTitle() {
    this.setScreen('title', renderTitle(this));
  }

  showJobs(focusId?: string) {
    this.setScreen('jobs', renderJobs(this));
    const id = focusId ?? this.progress.nextLock();
    requestAnimationFrame(() => {
      const card = this.screenEl.querySelector<HTMLElement>(`[data-lock="${id}"]`);
      card?.scrollIntoView({ block: 'center' });
      if (!this.touch) card?.focus({ preventScroll: true });
    });
  }

  showCabinet() {
    this.setScreen('cabinet', renderCabinet(this));
  }

  /** Play: the next unsolved lock. */
  play() {
    void this.openLock(this.progress.nextLock());
  }

  async openLock(id: string) {
    const lock = lockById.get(id);
    if (!lock) return;
    this.startMusicOnce();
    if (!this.rt) {
      this.root.classList.add('loading');
      await this.rtPromise;
      this.root.classList.remove('loading');
    }
    const rt = this.rt;
    if (!rt) return;
    this.closeModal();
    this.leavePlay();
    this.screen = 'play';
    this.root.dataset.screen = 'play';
    clear(this.screenEl);
    this.progress.store.update((d) => {
      d.last = id;
    });
    const s = new rt.Session(this, lock);
    this.session = s;
    this.screenEl.append(s.el);
    requestAnimationFrame(() => s.layoutInsets());
    this.audio.play('bell');
    this.openModal(
      introCard(this, lock, () => {
        this.closeModal();
      }),
      () => this.showJobs(id),
    );
  }

  /** Called by the session when the last mechanism opens. */
  finishLock(lock: LockSpec, stars: number, moves: number, par: number) {
    const { first } = this.progress.record(lock.id, stars, moves);
    this.audio.play('solved');
    const next = this.nextAfter(lock);
    const allDone = this.progress.solvedCount() === allLocks.length && !this.progress.d.finale;
    this.openModal(
      rewardCard(this, lock, { stars, moves, par, first }, {
        next: () => {
          if (allDone) this.showFinale();
          else if (next) void this.openLock(next);
          else this.showJobs();
        },
        again: () => void this.openLock(lock.id),
        jobs: () => this.showJobs(lock.id),
      }),
      () => this.showJobs(lock.id),
    );
  }

  showFinale() {
    this.progress.store.update((d) => {
      d.finale = true;
    }, true);
    this.leavePlay();
    this.audio.play('unlock');
    this.openModal(finaleCard(this), () => this.showTitle());
  }

  /** The next unsolved lock after this one, or any unsolved open lock. */
  nextAfter(lock: LockSpec): string | null {
    const i = allLocks.findIndex((l) => l.id === lock.id);
    for (let k = i + 1; k < allLocks.length; k++) {
      if (!this.progress.d.solved[allLocks[k].id] && this.progress.unlocked(k)) return allLocks[k].id;
    }
    for (let k = 0; k < allLocks.length; k++) {
      if (!this.progress.d.solved[allLocks[k].id] && this.progress.unlocked(k)) return allLocks[k].id;
    }
    return null;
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
    }, { 'aria-label': 'Sound effects', 'aria-pressed': String(d.sfx), title: 'Sound effects' });
    const mus = button('round', icon(d.music ? 'music' : 'musicOff'), () => {
      this.setMusic(!this.progress.d.music);
      mus.replaceChildren(icon(this.progress.d.music ? 'music' : 'musicOff'));
      mus.setAttribute('aria-pressed', String(this.progress.d.music));
    }, { 'aria-label': 'Music', 'aria-pressed': String(d.music), title: 'Music' });
    wrap.append(sfx, mus);
    return wrap;
  }

  // ---------- modal + toast ----------

  openModal(panel: HTMLElement, onEsc: (() => void) | null = null) {
    clear(this.modalEl);
    this.modalEl.className = 'on';
    this.modalEl.append(panel);
    this.modalEsc = onEsc;
    requestAnimationFrame(() => panel.classList.add('in'));
    const first = panel.querySelector<HTMLButtonElement>('button.primary') ?? panel.querySelector<HTMLButtonElement>('button');
    first?.focus({ preventScroll: true });
  }

  closeModal() {
    this.modalEl.className = '';
    this.modalEsc = null;
    clear(this.modalEl);
  }

  modalOpen(): boolean {
    return this.modalEl.classList.contains('on');
  }

  toast(text: string, ms = 2200) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }
}
