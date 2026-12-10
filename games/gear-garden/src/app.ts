import { guessDevice } from '@core/device';
import { GardenAudio } from './audio';
import { Progress, MAX_HINTS } from './progress';
import { gardens, byId, todayKey, dailyFor } from './levels/catalog';
import type { LevelDef } from './levels/types';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { renderTitle } from './ui/title';
import { renderMap } from './ui/map';
import type { Insets } from './render/scene';
import type { Game } from './play/game';

export type ScreenName = 'boot' | 'title' | 'map' | 'play';
type PlayModule = typeof import('./play/game');

/**
 * The paintings are 1344x756, with 2688x1512 copies (`-hd.jpg`). The backdrop
 * covers the screen, so a screen needs the larger copy once the painting it
 * shows is more than 1600 device pixels wide: phones at 2-3x, large monitors.
 */
export function hiResBackdrop(url: string): string {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const need = Math.max(window.innerWidth, (window.innerHeight * 16) / 9) * dpr;
  return need > 1600 ? url.replace(/\.jpg$/, '-hd.jpg') : url;
}

/**
 * Owns the audio, save data and the screen layers. The play code (with the
 * physics library) loads in its own chunk while the title shows.
 */
export class App {
  readonly audio = new GardenAudio();
  readonly progress = new Progress();
  readonly stageEl: HTMLElement;
  readonly backdropEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  readonly toastEl: HTMLElement;
  game: Game | null = null;
  private playMod: PlayModule | null = null;
  private playPromise: Promise<PlayModule> | null = null;
  screen: ScreenName = 'boot';
  ready = false;
  landscape = true;
  mapTab = 'meadow';
  private musicStarted = false;
  private resizeCbs: (() => void)[] = [];
  private toastTimer = 0;
  private navBusy = false;

  /** A touch screen is the main input: show touch wording, not keys. */
  get touch(): boolean {
    return guessDevice() !== 'desktop' || window.matchMedia?.('(pointer: coarse)').matches === true;
  }

  constructor(readonly root: HTMLElement) {
    clear(root);
    this.stageEl = h('div#stage');
    this.backdropEl = h('div.backdrop');
    this.stageEl.append(this.backdropEl);
    this.screenEl = h('div#screen');
    this.modalEl = h('div#modal');
    this.toastEl = h('div#toast', { role: 'status', 'aria-live': 'polite' });
    root.append(this.stageEl, this.screenEl, this.modalEl, this.toastEl);
    // The game never scrolls. Focus or scroll-into-view (screen readers,
    // automation, a focused button near an edge) could still shift a clipped
    // container and push the HUD off screen; snap it back.
    for (const el of [document.documentElement, document.body, root, this.stageEl, this.screenEl]) {
      el.addEventListener(
        'scroll',
        () => {
          if (el.scrollTop || el.scrollLeft) {
            el.scrollTop = 0;
            el.scrollLeft = 0;
          }
        },
        { passive: true },
      );
    }
    window.addEventListener('scroll', () => (window.scrollX || window.scrollY) && window.scrollTo(0, 0), { passive: true });
  }

  async boot() {
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    // Keep scroll keys and the context menu inside the game.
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
    // The wheel scrolls only the map grid and panels; never the page around the game.
    window.addEventListener(
      'wheel',
      (e) => {
        const t = e.target as Element | null;
        if (e.ctrlKey || !t?.closest?.('.tiles, .tabs, .panel')) e.preventDefault();
      },
      { passive: false },
    );
    ui.tap = () => this.audio.play('ui_tap', { minGapMs: 40 });

    this.setBackdrop('./bg-title.jpg', 1, true);
    this.showTitle();

    this.progress.load();
    const d = this.progress.d;
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);

    this.playPromise = import('./play/game');
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await Promise.all([
      this.playPromise,
      this.audio.load(SFX_FIRST),
      fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null,
      new Promise<void>((r) => {
        const img = new Image();
        img.onload = img.onerror = () => r();
        img.src = hiResBackdrop('./bg-title.jpg');
      }),
    ]);
    this.playMod = await this.playPromise;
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
    for (const cb of this.resizeCbs) cb();
  }

  onResize(cb: () => void): () => void {
    this.resizeCbs.push(cb);
    return () => {
      this.resizeCbs = this.resizeCbs.filter((c) => c !== cb);
    };
  }

  /** Space the HUD covers, as board insets (CSS px). */
  insetsAround(top: (Element | null)[], bottom: (Element | null)[], margin = 10): Insets {
    const H = window.innerHeight;
    const ins: Insets = { top: margin, right: margin, bottom: margin, left: margin };
    for (const el of top) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height) ins.top = Math.max(ins.top, r.bottom + margin);
    }
    for (const el of bottom) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.height) ins.bottom = Math.max(ins.bottom, H - r.top + margin);
    }
    return ins;
  }

  /**
   * The painted backdrop behind everything. `life` 0..1 is how much colour
   * the garden has got back; it drains to grey when the garden is dry.
   */
  setBackdrop(url: string, life: number, instant = false) {
    const el = this.backdropEl;
    const real = hiResBackdrop(url);
    if (el.dataset.url !== url || el.dataset.real !== real) {
      el.dataset.url = url;
      el.dataset.real = real;
      el.style.backgroundImage = `url("${real}")`;
      instant = true;
    }
    if (instant) el.style.transition = 'none';
    const sat = 0.22 + 0.88 * life;
    const bright = 0.9 + 0.12 * life;
    el.style.filter = `saturate(${sat.toFixed(3)}) brightness(${bright.toFixed(3)})`;
    if (instant) {
      void el.offsetWidth;
      el.style.transition = '';
    }
  }

  // ---------- screens ----------

  private leavePlay() {
    if (this.game) {
      this.game.destroy();
      this.game = null;
    }
  }

  showTitle() {
    this.closeModal();
    this.leavePlay();
    this.screen = 'title';
    this.setBackdrop('./bg-title.jpg', 1);
    clear(this.screenEl);
    this.screenEl.append(renderTitle(this));
  }

  showMap(gardenId = this.mapTab) {
    this.closeModal();
    this.leavePlay();
    this.screen = 'map';
    this.mapTab = gardenId;
    const g = gardens.find((x) => x.id === gardenId) ?? gardens[0];
    this.setBackdrop(g.bg, this.progress.gardenLife(g));
    clear(this.screenEl);
    this.screenEl.append(renderMap(this, g.id));
  }

  async openLevel(id: string, daily = false) {
    const lv = byId.get(id);
    if (!lv) return;
    if (lv.garden === 'daily') daily = true;
    const track = lv.garden === 'meadow' ? 'music_loop' : 'music_loop2';
    this.startMusicOnce(track);
    this.audio.switchMusic(track);
    const mod = this.playMod ?? (this.playPromise ? await this.playPromise : null);
    if (!mod) return;
    this.closeModal();
    this.leavePlay();
    this.screen = 'play';
    clear(this.screenEl);
    if (!daily) {
      this.mapTab = lv.garden;
      this.progress.store.update((d) => {
        d.lastLevel = id;
      });
    }
    this.game = new mod.Game(this, lv, daily);
    this.game.start();
  }

  play() {
    const d = this.progress.d;
    const id = d.tutorialDone ? this.progress.nextLevelId() : gardens[0]?.levels[0]?.id;
    if (id) void this.openLevel(id);
  }

  playDaily() {
    const left = this.progress.dailyLeft();
    if (left) {
      this.toast(`Fix ${left} more garden machine${left === 1 ? '' : 's'} to open the Daily.`);
      return;
    }
    const lv = dailyFor(todayKey());
    if (lv) void this.openLevel(lv.id, true);
  }

  /** The level after lv: next unsolved in its garden, then the next open one. */
  nextAfter(lv: LevelDef): string | null {
    const gi = gardens.findIndex((g) => g.id === lv.garden);
    if (gi >= 0) {
      const list = gardens[gi].levels;
      const i = list.indexOf(lv);
      for (let k = 1; k <= list.length; k++) {
        const q = list[(i + k) % list.length];
        if (!this.progress.solved(q.id) && this.progress.levelOpen(q)) return q.id;
      }
    }
    return this.progress.nextLevelId();
  }

  /** Next button on the result card: the next level, or home after the Daily. */
  async goNext(lv: LevelDef, daily: boolean) {
    if (this.navBusy) return;
    this.navBusy = true;
    try {
      if (daily) {
        this.showTitle();
        return;
      }
      const next = this.nextAfter(lv);
      if (next && next !== lv.id) await this.openLevel(next);
      else this.showMap(lv.garden);
    } finally {
      this.navBusy = false;
    }
  }

  // ---------- audio & settings ----------

  startMusicOnce(track = 'music_loop') {
    if (this.musicStarted) return;
    this.musicStarted = true;
    this.audio.unlock();
    this.audio.startMusic(track);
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

  hintsLabel(): string {
    return `${this.progress.d.hints}/${MAX_HINTS}`;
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
    // In play the toast takes the caption's place (one tip at a time, never
    // stacked); elsewhere it sits above the bottom HUD.
    const cap = this.screen === 'play' ? this.screenEl.querySelector('.caption') : null;
    const cr = cap?.getBoundingClientRect();
    const hud = this.screen === 'play' ? this.screenEl.querySelector('.hud-bottom') : this.screen === 'title' ? this.screenEl.querySelector('.menu') : null;
    const r = hud?.getBoundingClientRect();
    const st = this.toastEl.style;
    this.root.classList.toggle('toasting', !!(cr && cr.height));
    if (cr && cr.height) {
      st.bottom = `${Math.round(Math.max(8, window.innerHeight - cr.bottom))}px`;
    } else if (r && r.height) {
      const gap = 12;
      const bottom = this.screen === 'title' && this.landscape ? window.innerHeight - r.bottom - gap - this.toastEl.offsetHeight : window.innerHeight - r.top + gap;
      st.bottom = `${Math.round(Math.max(8, bottom))}px`;
    } else st.bottom = '';
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.hideToast(), ms);
  }

  hideToast() {
    clearTimeout(this.toastTimer);
    this.toastEl.classList.remove('on');
    this.root.classList.remove('toasting');
  }
}
