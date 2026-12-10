import { AudioEngine } from '@core/audio';
import { guessDevice } from '@core/device';
import { Progress } from './progress';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { ALL, SETS, getLevel, refOf } from './logic/levels';
import { endlessLevel } from './logic/gen';
import { Stage } from './render/stage';
import { BoardView } from './render/board';
import { Effects } from './render/fx';
import { Session } from './play';
import { Demo } from './ui/demo';
import { renderTitle } from './ui/title';
import { renderMap } from './ui/map';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';

export type ScreenName = 'boot' | 'title' | 'map' | 'play';

export const ENDLESS_AFTER = 8;

export class App {
  readonly audio = new AudioEngine();
  readonly progress = new Progress();
  readonly stageEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  readonly toastEl: HTMLElement;
  readonly stage: Stage;
  readonly fxStage: Stage;
  readonly view: BoardView;
  readonly fx: Effects;
  session: Session | null = null;
  demo: Demo | null = null;
  screen: ScreenName = 'boot';
  mapSet = 0;
  private musicStarted = false;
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
    const fxEl = h('div#fx');
    root.append(this.stageEl, this.screenEl, this.modalEl, fxEl, this.toastEl);
    this.stage = new Stage(this.stageEl);
    this.fxStage = new Stage(fxEl, 'fx-canvas');
    this.view = new BoardView(this.stage);
    this.fx = new Effects(this.fxStage);
    this.stage.layers = [this.view];
    this.fxStage.layers = [this.fx];
  }

  async boot() {
    this.progress.load();
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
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
    const d = this.progress.d;
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);
    this.stage.start();
    this.fxStage.start();
    this.showTitle();
    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await Promise.all([this.audio.load(SFX_FIRST), fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2000))]) : null]);
    void this.audio.load(SFX_LATER);
    for (const s of SETS) {
      const img = new Image();
      img.src = `./${s.bg}`;
    }
    if (this.screen === 'title') this.layout();
  }

  // ---------- layout ----------

  layout() {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    this.root.classList.toggle('landscape', w >= hgt * 1.05);
    this.root.classList.toggle('portrait', w < hgt * 1.05);
    this.root.classList.toggle('short', hgt < 520);
    this.root.classList.toggle('narrow', w < 520);
    this.stage.resize(w, hgt);
    this.fxStage.resize(w, hgt);
    requestAnimationFrame(() => {
      this.session?.layout();
      this.demo?.layout();
    });
  }

  setBackdrop(bg: string) {
    this.root.style.backgroundImage = `url(./${bg})`;
    this.root.dataset.bg = bg.replace(/^bg_|\.jpg$/g, '');
  }

  // ---------- screens ----------

  private leave() {
    this.closeModal();
    this.demo?.dispose();
    this.demo = null;
    this.session?.dispose();
    this.session = null;
    this.view.visible = false;
    this.view.reset();
    this.fx.clear();
    this.stageEl.style.cursor = '';
    clear(this.screenEl);
    this.stage.invalidate();
  }

  showTitle() {
    this.leave();
    this.screen = 'title';
    this.setBackdrop(SETS[0].bg);
    this.screenEl.append(renderTitle(this));
    this.demo = new Demo(this);
    this.layout();
  }

  showMap(set?: number) {
    this.leave();
    this.screen = 'map';
    if (set != null) this.mapSet = set;
    this.setBackdrop(SETS[this.mapSet]?.bg ?? SETS[0].bg);
    this.screenEl.append(renderMap(this));
  }

  /** Levels open to play: every solved one plus the first three unsolved. */
  isOpen(id: string): boolean {
    const d = this.progress.d;
    if (d.solved[id]) return true;
    let open = 0;
    for (const r of ALL) {
      if (d.solved[r.id]) continue;
      if (r.id === id) return true;
      if (++open >= 3) return false;
    }
    return false;
  }

  solvedCount(): number {
    return ALL.filter((r) => this.progress.d.solved[r.id]).length;
  }

  /** Where Play goes: the first unsolved open level, else endless. */
  nextToPlay(): string | null {
    const d = this.progress.d;
    if (d.last && !d.solved[d.last] && this.isOpen(d.last)) return d.last;
    return ALL.find((r) => !d.solved[r.id])?.id ?? null;
  }

  play() {
    const id = this.nextToPlay();
    if (id) this.openLevel(id);
    else this.openEndless();
  }

  openLevel(id: string) {
    const ref = refOf(id);
    const level = getLevel(id);
    if (!ref || !level) return;
    this.startMusicOnce();
    this.leave();
    this.screen = 'play';
    this.mapSet = ref.set;
    this.setBackdrop(SETS[ref.set].bg);
    this.progress.store.update((d) => {
      d.last = id;
    });
    const d = this.progress.d;
    this.session = new Session(this, level, {
      key: id,
      label: id,
      name: ref.def.name,
      tip: d.solved[id] ? undefined : ref.def.tip,
      coach: id === '1-1' && !d.seen.coach,
    });
    this.layout();
  }

  openEndless() {
    const n = this.progress.d.endless;
    const level = endlessLevel(n);
    this.startMusicOnce();
    this.leave();
    this.screen = 'play';
    this.setBackdrop(SETS[n % SETS.length].bg);
    this.session = new Session(this, level, { key: `e${n}`, label: `#${n}`, name: 'Endless' });
    this.layout();
  }

  /** The level after this one, in order; null at the end. */
  nextLevel(id: string): string | null {
    const i = ALL.findIndex((r) => r.id === id);
    return i >= 0 && i + 1 < ALL.length ? ALL[i + 1].id : null;
  }

  // ---------- results ----------

  solved(s: Session) {
    const key = s.meta.key;
    const d = this.progress.d;
    const endless = key.startsWith('e');
    const wasSolved = !!d.solved[key];
    const hadStar = !!d.stars[key];
    let setDone: number | null = null;
    if (endless) {
      this.progress.store.update((p) => {
        p.endless = Math.max(p.endless, Number(key.slice(1)) + 1);
      }, true);
    } else {
      const ref = refOf(key)!;
      this.progress.store.update((p) => {
        p.solved[key] = 1;
        if (s.clean) p.stars[key] = 1;
        if (s.clean || !p.builds[key] || !hadStar) p.builds[key] = s.buildString();
      }, true);
      if (!wasSolved && SETS[ref.set].levels.every((_, li) => d.solved[`${ref.set + 1}-${li + 1}`])) setDone = ref.set;
    }
    const star = s.clean;
    if (star && !hadStar) setTimeout(() => this.audio.play('star'), 350);
    if (setDone != null) setTimeout(() => this.audio.play('set_done'), 700);

    const title = h('h2', {}, endless ? 'Built it!' : `${s.meta.name}`);
    const starEl = h('div.result-star', { class: star ? 'got' : '' }, icon('star'));
    const line = star ? 'Clean build: no undo, take-backs or hints.' : 'Build it again with no undo, take-backs or hints for a star.';
    const extra: HTMLElement[] = [];
    if (setDone != null) {
      const nextSet = SETS[setDone + 1];
      extra.push(h('p.set-done', {}, nextSet ? `${SETS[setDone].name} complete! Next up: ${nextSet.name}.` : 'Every set complete. You are a master builder!'));
      if (this.solvedCount() >= ENDLESS_AFTER && setDone === 0) extra.push(h('p.unlock', {}, 'Endless mode is open on the title screen.'));
    }
    const next = endless ? null : this.nextLevel(key);
    const nextBtn = endless
      ? button('primary big', [h('span', {}, 'Next'), icon('next')], () => this.openEndless())
      : next
        ? button('primary big', [h('span', {}, 'Next'), icon('next')], () => this.openLevel(next))
        : button('primary big', [h('span', {}, 'Levels'), icon('grid')], () => this.showMap());
    const replay = button('secondary', [icon('restart'), h('span', {}, 'Replay')], () => (endless ? this.replayEndless(key) : this.openLevel(key)));
    const levels = button('secondary', [icon('grid'), h('span', {}, endless ? 'Home' : 'Levels')], () => (endless ? this.showTitle() : this.showMap()));
    const panel = h(
      'div.panel.result',
      { role: 'dialog', 'aria-label': 'Level complete' },
      h('div.result-head', {}, starEl, h('div', {}, h('p.kicker', {}, endless ? `Endless #${key.slice(1)}` : `Level ${key}`), title)),
      h('p.result-line', {}, line),
      ...extra,
      h('div.result-actions', {}, nextBtn, h('div.row', {}, replay, levels)),
    );
    this.openModal(panel, 'bottom');
    requestAnimationFrame(() => s.fitAround(panel));
  }

  private replayEndless(key: string) {
    const n = Number(key.slice(1));
    const level = endlessLevel(n);
    this.leave();
    this.screen = 'play';
    this.setBackdrop(SETS[n % SETS.length].bg);
    this.session = new Session(this, level, { key, label: `#${n}`, name: 'Endless' });
    this.layout();
  }

  pauseMenu() {
    if (!this.session) return;
    const s = this.session;
    const panel = h(
      'div.panel.pause',
      { role: 'dialog', 'aria-label': 'Menu' },
      h('h2', {}, 'Paused'),
      button('primary big wide', [icon('play'), h('span', {}, 'Resume')], () => this.closeModal()),
      h(
        'div.col',
        {},
        button('secondary wide', [icon('restart'), h('span', {}, 'Start over')], () => {
          this.closeModal();
          s.restart();
        }),
        button('secondary wide', [icon('grid'), h('span', {}, 'Levels')], () => this.showMap()),
        button('secondary wide', [icon('home'), h('span', {}, 'Title')], () => this.showTitle()),
      ),
      h('div.pause-foot', {}, this.audioToggles(), h('p.keys', {}, this.touch ? '' : 'Keys: 1–9 pick · arrows move · Enter place · Z undo · H hint')),
    );
    this.openModal(panel, 'center');
  }

  // ---------- audio ----------

  startMusicOnce() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    this.audio.unlock();
    this.audio.startMusic('music_loop');
  }

  audioToggles(): HTMLElement {
    const d = this.progress.d;
    const wrap = h('div.toggles');
    const sfx = button(
      'round',
      icon(d.sfx ? 'sound' : 'soundOff'),
      () => {
        const on = !this.progress.d.sfx;
        this.audio.setSfx(on);
        this.progress.store.update((p) => {
          p.sfx = on;
        });
        sfx.replaceChildren(icon(on ? 'sound' : 'soundOff'));
        sfx.setAttribute('aria-pressed', String(on));
      },
      { 'aria-label': 'Sound effects', 'aria-pressed': String(d.sfx) },
    );
    const mus = button(
      'round',
      icon(d.music ? 'music' : 'musicOff'),
      () => {
        const on = !this.progress.d.music;
        this.audio.setMusic(on);
        if (on) this.startMusicOnce();
        this.progress.store.update((p) => {
          p.music = on;
        });
        mus.replaceChildren(icon(on ? 'music' : 'musicOff'));
        mus.setAttribute('aria-pressed', String(on));
      },
      { 'aria-label': 'Music', 'aria-pressed': String(d.music) },
    );
    wrap.append(sfx, mus);
    return wrap;
  }

  // ---------- modal + toast ----------

  openModal(panel: HTMLElement, dock: 'center' | 'bottom' = 'center') {
    clear(this.modalEl);
    this.modalEl.className = `on dock-${dock}`;
    this.modalEl.append(panel);
    this.screenEl.inert = dock === 'center';
    if (dock === 'center') this.screenEl.setAttribute('aria-hidden', 'true');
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

  toast(text: string, ms = 2600) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.classList.remove('on');
      this.toastTimer = window.setTimeout(() => (this.toastEl.textContent = ''), 300);
    }, ms);
  }

}
