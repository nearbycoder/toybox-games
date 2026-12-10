import { SaveStore } from '@core/save';
import { guessDevice } from '@core/device';
import { GameAudio } from './gameAudio';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { Assets } from './render/assets';
import type { Game, Tut, Stats } from './game';
import type { Sim } from './sim/economy';
import { allBuilt } from './sim/economy';
import { BUILDINGS, TOTAL_PIECES } from './sim/content';

interface SaveData {
  v: 1;
  sim: Sim | null;
  sfx: boolean;
  music: boolean;
  lastSeen: number;
  tut: Tut;
  play: number;
}

const freshSave = (): SaveData => ({ v: 1, sim: null, sfx: true, music: true, lastSeen: 0, tut: {}, play: 0 });

/**
 * Owns the save, the audio and the screens. The harbor itself renders behind
 * the title (a slow look around) and becomes the game when Play is pressed.
 */
export class App {
  readonly audio = new GameAudio();
  readonly store = new SaveStore<SaveData>('snapharbor.v1', freshSave);
  readonly canvas: HTMLCanvasElement;
  readonly hudEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  game: Game | null = null;
  ready = false;
  private musicStarted = false;
  private progress = 0;

  constructor(readonly root: HTMLElement) {
    clear(root);
    this.canvas = h('canvas#view', { tabindex: '0', 'aria-label': 'The harbor. Tap glowing bricks to snap them in.' });
    this.hudEl = h('div#overlay');
    this.screenEl = h('div#screen');
    this.modalEl = h('div#modal');
    root.append(this.canvas, this.hudEl, this.screenEl, this.modalEl);
  }

  async boot() {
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
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.modalEl.classList.contains('on')) {
        e.stopImmediatePropagation();
        this.closeModal();
      }
    }, { capture: true });
    window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    ui.tap = () => this.audio.play('tap', { minGapMs: 40 });

    const d = this.store.load();
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);
    this.showTitle();

    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    const [assets, mod] = await Promise.all([
      Assets.load((f) => this.setProgress(f)),
      import('./game'),
      this.audio.load(SFX_FIRST),
      fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null,
    ]);
    const low = guessDevice() !== 'desktop' || (navigator.hardwareConcurrency ?? 8) <= 4;
    const game = new mod.Game(this.canvas, this.hudEl, assets, this.audio, low);
    this.game = game;
    if (import.meta.env.DEV) (window as unknown as { __sh: unknown }).__sh = game;
    game.onSave = () => this.save();
    game.onEnd = (s) => this.showEnd(s);
    game.onMenu = () => this.showMenu();
    game.load(d.sim, d.tut, d.play);
    this.layout();
    game.run();
    this.ready = true;
    void this.audio.load(SFX_LATER);
    this.showTitle();
    document.body.classList.add('ready');
    window.addEventListener('pagehide', () => this.save());
  }

  private setProgress(f: number) {
    this.progress = f;
    const bar = this.screenEl.querySelector<HTMLElement>('.loadbar i');
    if (bar) bar.style.width = `${Math.round(f * 100)}%`;
  }

  layout() {
    const w = window.innerWidth, hgt = window.innerHeight;
    const landscape = w >= hgt * 1.05;
    this.root.classList.toggle('landscape', landscape);
    this.root.classList.toggle('portrait', !landscape);
    this.root.classList.toggle('short', hgt < 520);
    this.root.classList.toggle('narrow', w < 520);
    this.game?.resize(w, hgt);
  }

  save() {
    const g = this.game;
    if (!g) return;
    this.store.update((d) => {
      d.sim = g.sim;
      d.tut = g.tut;
      d.play = g.play;
      d.lastSeen = Date.now();
    }, true);
  }

  private startMusic() {
    if (this.musicStarted) return;
    this.musicStarted = true;
    this.audio.startMusic('music_loop');
    this.audio.setAmbience('amb_harbor');
  }

  // ---------- screens ----------

  audioToggles(): HTMLElement {
    const d = this.store.get();
    const sfx = button('round', icon(d.sfx ? 'sound' : 'soundOff'), () => {
      this.store.update((s) => (s.sfx = !s.sfx), true);
      this.audio.setSfx(this.store.get().sfx);
      sfx.replaceChildren(icon(this.store.get().sfx ? 'sound' : 'soundOff'));
      sfx.setAttribute('aria-pressed', String(this.store.get().sfx));
    }, { 'aria-label': 'Sound effects', 'aria-pressed': String(d.sfx) });
    const mus = button('round', icon(d.music ? 'music' : 'musicOff'), () => {
      this.store.update((s) => (s.music = !s.music), true);
      this.audio.setMusic(this.store.get().music);
      if (this.store.get().music) this.startMusic();
      mus.replaceChildren(icon(this.store.get().music ? 'music' : 'musicOff'));
      mus.setAttribute('aria-pressed', String(this.store.get().music));
    }, { 'aria-label': 'Music', 'aria-pressed': String(d.music) });
    return h('div.toggles', {}, sfx, mus);
  }

  showTitle() {
    this.closeModal();
    this.game?.stop();
    this.root.dataset.state = 'title';
    clear(this.screenEl);
    const d = this.store.get();
    const sim = this.game?.sim ?? d.sim;
    const started = !!sim && (sim.b > 0 || sim.placed.length > 0);
    const done = !!sim?.lit;
    const play = button('primary.big', this.ready ? [icon('play'), done ? 'Visit the harbor' : started ? 'Continue' : 'Play'] : [h('span.loadbar', {}, h('i', { style: `width:${Math.round(this.progress * 100)}%` })), 'Loading'], () => this.play(), { 'data-id': 'play' });
    play.disabled = !this.ready;
    const fresh = started ? button('secondary', [icon('restart'), 'New harbor'], () => this.confirmNew(), { 'data-id': 'new' }) : null;
    if (fresh) fresh.disabled = !this.ready;
    const pct = sim ? Math.round(((sim.b >= BUILDINGS.length ? TOTAL_PIECES : BUILDINGS.slice(0, sim.b).reduce((n, B) => n + B.pieces.length, 0) + sim.placed.length) / TOTAL_PIECES) * 100) : 0;
    const status = started ? h('p.status', {}, done ? 'The lighthouse is lit. The harbor is yours to enjoy.' : `${pct}% restored · ${sim!.b} of ${BUILDINGS.length} buildings`) : null;
    const head = h('div.head', {}, h('h1.wordmark', {}, h('span.w1', {}, 'Snap'), h('span.w2', {}, 'Harbor')), h('p.tag', {}, 'A storm wrecked the harbor. Snap it back to life, brick by brick.'));
    const allGames = h('a.allgames', { href: '../' }, '← All games');
    this.screenEl.append(h('div.title', {}, h('div.col', {}, head, h('div.menu', {}, play, fresh, status)), h('div.corner', {}, this.audioToggles()), h('div.foot', {}, allGames)));
  }

  play() {
    if (!this.game) return;
    this.startMusic();
    clear(this.screenEl);
    this.root.dataset.state = 'play';
    this.game.start();
    const d = this.store.get();
    if (d.lastSeen) {
      const away = (Date.now() - d.lastSeen) / 1000;
      this.game.welcomeBack(away);
    }
    this.save();
    this.canvas.focus({ preventScroll: true });
  }

  private confirmNew() {
    this.modal(
      h('h2', {}, 'Start a new harbor?'),
      h('p', {}, 'Your restored harbor will be swept away by a fresh storm.'),
      h('div.row', {}, button('secondary', 'Keep mine', () => this.closeModal()), button('primary.danger', [icon('restart'), 'New harbor'], () => this.newHarbor())),
    );
  }

  private newHarbor() {
    this.store.update((d) => {
      d.sim = null;
      d.tut = {};
      d.play = 0;
      d.lastSeen = 0;
    }, true);
    this.game?.load(null, {}, 0);
    this.save();
    this.closeModal();
    this.showTitle();
  }

  showMenu() {
    if (!this.game) return;
    const g = this.game;
    const sim = g.sim;
    this.modal(
      h('h2', {}, 'Harbor'),
      h('p.small', {}, `${sim.b} of ${BUILDINGS.length} buildings · ${sim.snapped} bricks snapped`),
      h('div.toggles.inline', {}, this.audioToggles()),
      h('div.col', {},
        button('primary', [icon('play'), 'Back to the harbor'], () => this.closeModal()),
        button('secondary', [icon('hand'), 'How to play'], () => this.showHelp()),
        button('secondary', [icon('home'), 'Title screen'], () => {
          this.save();
          this.showTitle();
        }),
      ),
    );
  }

  showHelp() {
    const li = (ic: string, t: string) => h('li', {}, icon(ic), h('span', {}, t));
    this.modal(
      h('h2', {}, 'How to play'),
      h('ul.help', {},
        li('brick', 'Tap the glowing blueprint to snap bricks in. Each snap uses one brick. Hold to keep snapping.'),
        li('boat', 'Boats bring bricks. Tap a boat on its way in to hurry it along.'),
        li('helper', 'Helpers salvage rubble and snap bricks for free while you play.'),
        li('snap', 'Upgrades: snap more bricks per tap, faster helpers, fuller boats.'),
        li('star', 'Catch drifting crates, and tap the festival boat for calm seas.'),
        li('lighthouse', 'Restore all three districts, then light the lighthouse.'),
      ),
      h('p.small', {}, 'Keys: Space snaps · 1 2 3 upgrade · B hurries a boat · C crate · F festival · arrows turn · + and − zoom'),
      button('primary', 'Got it', () => this.closeModal()),
    );
  }

  showEnd(s: Stats) {
    const m = Math.floor(s.seconds / 60);
    const stat = (n: string | number, label: string) => h('div.stat', {}, h('b', {}, String(n)), h('span', {}, label));
    this.modal(
      h('div.endicon', {}, icon('lighthouse')),
      h('h2', {}, 'The harbor is bright again!'),
      h('p', {}, 'Every building is back, the boats are home, and the lighthouse is shining.'),
      h('div.stats', {}, stat(`${m} min`, 'to restore'), stat(s.snapped, 'bricks snapped'), stat(s.boats, 'boats'), stat(s.helpers, 'helpers')),
      h('div.row', {}, button('secondary', [icon('restart'), 'New harbor'], () => this.confirmNew()), button('primary', [icon('lighthouse'), 'Keep watching'], () => this.closeModal())),
    );
  }

  private modal(...kids: (Node | null)[]) {
    clear(this.modalEl);
    const panel = h('div.panel', { role: 'dialog', 'aria-modal': 'true' }, ...kids);
    this.modalEl.append(h('div.scrim', { onclick: (e: Event) => e.target === e.currentTarget && this.closeModal() }, panel));
    this.modalEl.classList.add('on');
    if (this.game) this.game.playing = false;
    panel.querySelector<HTMLButtonElement>('button.primary')?.focus({ preventScroll: true });
  }

  closeModal() {
    if (!this.modalEl.classList.contains('on')) return;
    this.modalEl.classList.remove('on');
    clear(this.modalEl);
    if (this.game && this.root.dataset.state === 'play') this.game.playing = true;
  }
}

export { allBuilt };
