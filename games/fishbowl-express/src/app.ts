import { GameAudio } from './gameAudio';
import { Progress, MAX_HINTS, WORLDS, dailyFor, todayKey } from './progress';
import { COURSES, courseById } from './courses';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { renderTitle } from './ui/title';
import { renderMap } from './ui/map';
import type { Engine } from './play/engine';
import type { Course, WorldId } from './sim/types';

export type ScreenName = 'boot' | 'title' | 'map' | 'play';

/**
 * Owns the audio, save data and the screen layers. The 3D engine
 * (Three.js + models) loads behind the title; the physics (Rapier) loads
 * only when a course opens.
 */
export class App {
  readonly audio = new GameAudio();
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
  mapWorld: WorldId = 'backyard';
  private musicStarted = false;
  /** Music loop for the current screen: Backyard and the menus, or Playroom and Boardwalk. */
  private sceneMusic = 'music_loop';
  private resizeCbs: (() => void)[] = [];
  private toastTimer = 0;
  private navBusy = false;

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
    // Keep scroll keys, the wheel and the context menu inside the game, so the page never scrolls.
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

  // ---------- screens ----------

  showTitle() {
    this.closeModal();
    this.engine?.endSession();
    this.screen = 'title';
    this.root.dataset.state = 'title';
    this.setScene(null);
    clear(this.screenEl);
    this.screenEl.append(renderTitle(this));
    if (this.engine) {
      const last = this.progress.d.lastCourse ? courseById(this.progress.d.lastCourse) : null;
      this.engine.showcase(last && !last.daily ? last : COURSES[0]);
    }
  }

  showMap(world?: WorldId) {
    this.closeModal();
    this.engine?.endSession();
    this.screen = 'map';
    this.root.dataset.state = 'map';
    this.setScene(null);
    if (world) this.mapWorld = world;
    else {
      const last = this.progress.d.lastCourse ? courseById(this.progress.d.lastCourse) : null;
      if (last && !last.daily) this.mapWorld = last.world;
    }
    clear(this.screenEl);
    this.screenEl.append(renderMap(this, this.mapWorld));
    if (this.engine) {
      const first = COURSES.find((c) => c.world === this.mapWorld) ?? COURSES[0];
      this.engine.showcase(first);
    }
  }

  async openCourse(id: string) {
    const c = courseById(id);
    if (!c) return;
    if (!c.daily && !this.progress.unlocked(id)) return;
    this.setScene(c.world);
    this.startMusicOnce();
    const engine = this.engine ?? (this.enginePromise ? await this.enginePromise : null);
    if (!engine) return;
    this.closeModal();
    this.toastEl.classList.remove('on');
    this.toastEl.textContent = '';
    this.screen = 'play';
    clear(this.screenEl);
    this.progress.store.update((d) => {
      if (!c.daily) d.lastCourse = id;
    });
    engine.play(c, !!c.daily);
    this.maybeNewPart(c);
  }

  /** Remember which parts the player has met (the tray marks new ones). */
  private maybeNewPart(c: Course) {
    const seen = this.progress.d.seenParts;
    const kinds = (Object.keys(c.kit) as (keyof Course['kit'])[]).filter((k) => (c.kit[k] ?? 0) > 0 && !seen.includes(k));
    if (!kinds.length) return;
    this.progress.store.update((d) => void d.seenParts.push(...kinds));
  }

  play() {
    void this.openCourse(this.progress.nextCourseId());
  }

  playDaily() {
    const left = this.progress.dailyLeft();
    if (left) {
      this.audio.play('ui_tap');
      this.toast(`Deliver ${left} more course${left === 1 ? '' : 's'} to unlock the Daily.`);
      return;
    }
    void this.openCourse(dailyFor(todayKey()).id);
  }

  worldCourses(w: WorldId): Course[] {
    return COURSES.filter((c) => c.world === w);
  }

  worldName(w: WorldId): string {
    return WORLDS.find((x) => x.id === w)?.name ?? w;
  }

  /** Next button: the next open, undelivered course, or the map when none is left. */
  async goNext(id: string) {
    if (this.navBusy) return;
    this.navBusy = true;
    try {
      const next = this.progress.nextAfter(id);
      if (next) await this.openCourse(next);
      else this.showMap();
    } finally {
      this.navBusy = false;
    }
  }

  // ---------- audio & settings ----------

  startMusicOnce() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    this.audio.unlock();
    this.audio.startMusic(this.sceneMusic);
  }

  /** Music and ambience for a screen: a course's world, or the menus (null). */
  setScene(world: WorldId | null) {
    this.sceneMusic = world === 'playroom' || world === 'boardwalk' ? 'music_loop2' : 'music_loop';
    if (this.musicStarted) this.audio.startMusic(this.sceneMusic);
    this.audio.setAmbience(world === 'backyard' ? 'amb_backyard' : world === 'boardwalk' ? 'amb_boardwalk' : null);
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
    }, { 'aria-label': 'Sound effects', 'aria-pressed': String(d.sfx), 'data-id': 'sfx' });
    const mus = button('round', icon(d.music ? 'music' : 'musicOff'), () => {
      this.setMusic(!this.progress.d.music);
      mus.replaceChildren(icon(this.progress.d.music ? 'music' : 'musicOff'));
      mus.setAttribute('aria-pressed', String(this.progress.d.music));
    }, { 'aria-label': 'Music', 'aria-pressed': String(d.music), 'data-id': 'music' });
    wrap.append(sfx, mus);
    return wrap;
  }

  hintsLabel(): string {
    return `${this.progress.d.hints}/${MAX_HINTS}`;
  }

  // ---------- modal + toast ----------

  openModal(panel: HTMLElement, dock: 'center' | 'side' | 'bottom' = 'center') {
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
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('on');
      // Empty the live region too, so screen readers don't keep stale text.
      this.toastTimer = window.setTimeout(() => (this.toastEl.textContent = ''), 400);
    }, ms);
  }
}
