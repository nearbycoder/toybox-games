import { GameAudio, SOUNDS, FIRST, LATER } from './audio.ts';
import { Progress } from './progress.ts';
import { h, clear, ui, button } from './ui/dom.ts';
import { icon } from './ui/icons.ts';
import { Hud, fmt } from './ui/hud.ts';
import { DEFS, TRACKS, SCULPTURES, type Track } from './sim/econ.ts';
import type { GameEvent } from './sim/game.ts';
import type { Session, Rect } from './play/session.ts';

type Screen = 'boot' | 'title' | 'play' | 'ending';

/**
 * Screens, layout, saves and the glue between the HUD and the 3D session.
 * The title shows at once; Three.js and the models load behind it.
 */
export class App {
  readonly audio = new GameAudio();
  readonly progress = new Progress();
  readonly stageEl: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly backA: HTMLElement;
  readonly backB: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  readonly fxEl: HTMLElement;
  readonly hud = new Hud();
  session: Session | null = null;
  screen: Screen = 'boot';
  landscape = false;
  private rectCache: { safe: Rect; bins: Rect | null } = { safe: { x: 0, y: 0, w: 1, h: 1 }, bins: null };
  private coinsInFlight = 0;
  private musicOn = false;
  private backdrop = '';
  private backFlip = false;
  private saveTimer = 0;
  private hiddenAt = 0;
  private lastFrame = 0;
  private cardTimer = 0;
  private seenUnlock = new Set<Track>();
  private spun = false;
  private modalOpen = false;
  private foundShown = false;
  /** Pictures of the treasures, once the models load. */
  private thumbs: string[] = [];
  /** The last input was a key (show focus rings and move focus for keyboard players only). */
  private keyboard = false;

  constructor(readonly root: HTMLElement) {
    clear(root);
    this.canvas = h('canvas#c');
    this.backA = h('div.backdrop');
    this.backB = h('div.backdrop');
    this.stageEl = h('div#stage', {}, this.backA, this.backB, this.canvas);
    this.screenEl = h('div#screen');
    this.modalEl = h('div#modal');
    this.fxEl = h('div#fxl', { 'aria-hidden': 'true' });
    root.append(this.stageEl, this.screenEl, this.fxEl, this.modalEl);
  }

  async boot() {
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
    window.addEventListener('keydown', (e) => this.onKey(e, true));
    window.addEventListener('keydown', () => (this.keyboard = true), { capture: true });
    window.addEventListener('pointerdown', () => (this.keyboard = false), { capture: true });
    window.addEventListener('keyup', (e) => this.onKey(e, false));
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    document.addEventListener('visibilitychange', () => this.onVisibility());
    window.addEventListener('pagehide', () => this.save(true));
    ui.tap = () => this.audio.play('ui_tap', { minGapMs: 40 });

    this.progress.load();
    const d = this.progress.d;
    for (const t of d.tips) if (t.startsWith('unlock-')) this.seenUnlock.add(t.slice(7) as Track);
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    this.audio.register(SOUNDS);
    this.setBackdrop(SCULPTURES[d.game?.sculpture ?? 0].backdrop);
    this.layout();
    this.showTitle();

    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    const [mod, assetsMod] = await Promise.all([
      import('./play/session.ts'),
      import('./render/assets.ts'),
      this.audio.load(FIRST),
      fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2500))]) : null,
    ]);
    const assets = await assetsMod.Assets.load();
    const s = new mod.Session(this.canvas, assets, {
      audio: this.audio,
      rects: () => this.rectCache,
      onEvent: (e) => this.onGameEvent(e),
      onCoins: (x, y, n) => this.flyCoins(x, y, n),
      onFirstPops: () => this.hud.finger.classList.remove('on'),
    });
    this.session = s;
    this.stageEl.append(s.reticle);
    this.thumbs = s.treasureThumbs();
    if (d.game) {
      try {
        s.restore(d.game);
      } catch (err) {
        console.warn('[save] could not restore', err);
      }
    }
    this.wireInput(s);
    this.wireHud(s);
    this.layout();
    s.stage.start();
    void this.audio.load(LATER);
    this.lastFrame = performance.now();
    const tick = () => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.frame(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    if (new URLSearchParams(location.search).has('test')) (window as unknown as { unbuild: unknown }).unbuild = { app: this, session: s };
    document.body.classList.add('ready');
    if (this.screen === 'title') this.showTitle();
  }

  // ---------- layout ----------

  layout() {
    const w = window.innerWidth;
    const hh = window.innerHeight;
    this.landscape = w >= hh * 1.1;
    this.root.classList.toggle('landscape', this.landscape);
    this.root.classList.toggle('portrait', !this.landscape);
    this.root.classList.toggle('short', hh < 520);
    this.measure();
    this.session?.resize(w, hh);
  }

  /** Where the sculpture and the bins go, measured from the HUD as laid out. */
  private measure() {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const L = this.landscape;
    if (this.screen !== 'play') {
      // Title and ending: the sculpture shows beside or below the panel.
      const panel = this.screenEl.querySelector('.panel')?.getBoundingClientRect();
      if (L) {
        const x0 = panel ? panel.right + 8 : W * 0.45;
        this.rectCache = { safe: { x: x0, y: H * 0.1, w: Math.max(80, W - x0 - 16), h: H * 0.8 }, bins: null };
      } else {
        const top = this.screenEl.querySelector('.wordmark')?.getBoundingClientRect();
        const y0 = top ? top.bottom + 4 : H * 0.2;
        const y1 = panel ? panel.top - 4 : H * 0.7;
        this.rectCache = { safe: { x: 12, y: y0, w: W - 24, h: Math.max(80, y1 - y0) }, bins: null };
      }
      return;
    }
    const top = this.hud.el.querySelector('.top')?.getBoundingClientRect();
    const shop = this.hud.shop.getBoundingClientRect();
    const topB = top ? top.bottom : 70;
    if (L) {
      const right = shop.width ? shop.left - 8 : W - 190;
      const binsH = Math.min(84, Math.max(44, H * 0.13));
      const bins = { x: 10, y: H - binsH - 8, w: right - 20, h: binsH };
      this.rectCache = { safe: { x: 10, y: topB + 4, w: right - 20, h: bins.y - topB - 8 }, bins };
    } else {
      const shopT = shop.height ? shop.top : H - 120;
      const binsH = Math.min(92, Math.max(60, W * 0.17));
      const bins = { x: 8, y: shopT - binsH - 4, w: W - 16, h: binsH };
      this.rectCache = { safe: { x: 8, y: topB + 8, w: W - 16, h: Math.max(60, bins.y - topB - 12) }, bins };
    }
  }

  private setBackdrop(file: string) {
    if (file === this.backdrop) return;
    this.backdrop = file;
    this.backFlip = !this.backFlip;
    const on = this.backFlip ? this.backA : this.backB;
    const off = this.backFlip ? this.backB : this.backA;
    on.style.backgroundImage = `url(./${file})`;
    on.classList.add('on');
    off.classList.remove('on');
  }

  // ---------- screens ----------

  showTitle() {
    this.closeModal();
    this.screen = 'title';
    this.root.dataset.state = 'title';
    this.hud.el.remove();
    const s = this.session;
    if (s) s.playing = false;
    clear(this.screenEl);
    const d = this.progress.d;
    const g = s?.game;
    const started = !!d.game && (d.game.sculpture > 0 || d.game.stats.popped > 0);
    const ready = !!s;
    const play = button(
      'big.primary',
      [icon('play'), h('span', {}, !ready ? 'Loading…' : started ? 'Continue' : 'Play')],
      () => this.startPlay(),
      { 'aria-label': started ? 'Continue' : 'Play' },
    );
    play.disabled = !ready;
    const shelf = h('div.shelf', { 'aria-label': 'Treasures found' });
    const found = g ? g.found : (d.game?.found ?? 0);
    SCULPTURES.forEach((sc, i) => {
      const got = i < found;
      shelf.append(
        h(
          `div.slot${got ? '.got' : ''}`,
          { title: got ? sc.core : 'Not found yet' },
          got && this.thumbs[i] ? h('img.si', { src: this.thumbs[i], alt: '' }) : h('span.si', {}, icon(got ? 'treasure' : 'lock')),
          h('span.sn', {}, got ? sc.short : '?'),
        ),
      );
    });
    const sub = started && g ? h('p.where', {}, `Now unbuilding: ${SCULPTURES[g.sculpture].name}`) : h('p.where', {}, 'Pop it apart. Find what’s inside.');
    const panel = h(
      'div.panel',
      {},
      sub,
      play,
      d.finished ? button('big.ghost', [icon('treasure'), h('span', {}, 'Encore')], () => this.showEncore(), {}) : null,
      h('div.shelfwrap', {}, h('div.shelft', {}, `Treasures ${found}/${SCULPTURES.length}`), shelf),
    );
    const back = h('a.back', { href: '../' }, '← All games');
    const toggles = h('div.toggles', {}, this.soundButton(), this.musicButton());
    const wordmark = h(
      'h1.wordmark',
      { 'aria-label': 'Unbuild' },
      ...'UNBUILD'.split('').map((ch, i) => h(`span.l.l${i % 4}`, {}, ch)),
    );
    this.screenEl.append(h('div.title', {}, h('div.bar', {}, back, toggles), wordmark, panel));
    requestAnimationFrame(() => this.layout());
    if (s) {
      this.setBackdrop(SCULPTURES[s.game.sculpture].backdrop);
      s.frameNow();
    }
  }

  private soundButton(): HTMLButtonElement {
    const b = button('round', icon(this.progress.d.sfx ? 'sound' : 'soundOff'), () => {
      const on = !this.progress.d.sfx;
      this.progress.update((d) => (d.sfx = on));
      this.audio.setSfx(on);
      b.replaceChildren(icon(on ? 'sound' : 'soundOff'));
      b.setAttribute('aria-label', on ? 'Sound on' : 'Sound off');
    });
    b.setAttribute('aria-label', this.progress.d.sfx ? 'Sound on' : 'Sound off');
    return b;
  }

  private musicButton(): HTMLButtonElement {
    const b = button('round', icon(this.progress.d.music ? 'music' : 'musicOff'), () => {
      const on = !this.progress.d.music;
      this.progress.update((d) => (d.music = on));
      this.audio.setMusic(on);
      if (on) this.startMusic();
      b.replaceChildren(icon(on ? 'music' : 'musicOff'));
      b.setAttribute('aria-label', on ? 'Music on' : 'Music off');
    });
    b.setAttribute('aria-label', this.progress.d.music ? 'Music on' : 'Music off');
    return b;
  }

  private startMusic() {
    this.audio.unlock();
    void this.audio.synth();
    if (this.musicOn) return;
    this.musicOn = true;
    this.audio.startMusic('music_loop');
  }

  startPlay() {
    const s = this.session;
    if (!s) return;
    this.startMusic();
    const g = s.game;
    if (g.phase === 'done') {
      this.showEnding();
      return;
    }
    this.screen = 'play';
    this.root.dataset.state = 'play';
    clear(this.screenEl);
    this.screenEl.append(this.hud.el);
    s.playing = true;
    this.foundShown = false;
    this.layout();
    s.frameNow();
    this.hud.update(g, 1, g.coins - this.coinsInFlight, this.progress.d.finished);
    // Away earnings: the robots kept working while the game was closed.
    const away = this.progress.d.lastSeen ? (Date.now() - this.progress.d.lastSeen) / 1000 : 0;
    if (away > 60) this.awardAway(away);
    this.progress.update((d) => (d.lastSeen = Date.now()));
    if (g.stats.popped < 10) this.hud.finger.classList.add('on');
    else if (g.progress > 0.02 && g.phase === 'play') this.hud.tip(`Welcome back! ${Math.floor(g.progress * 100)}% of the ${g.info.name} is gone.`, 2600);
    if (g.phase === 'found') this.showFound(0);
  }

  private awardAway(seconds: number) {
    const s = this.session;
    if (!s) return;
    const coins = s.awayCoins(seconds);
    if (coins <= 0) return;
    s.game.coins += coins;
    s.game.stats.earned += coins;
    this.hud.tip(`Your robots earned ${fmt(coins)} coins while you were away.`, 3800);
    this.audio.play('coins');
    this.save();
  }

  // ---------- frame ----------

  private frame(dt: number) {
    const s = this.session;
    if (!s) return;
    const g = s.game;
    if (this.screen === 'play') {
      this.hud.update(g, dt, g.coins - this.coinsInFlight, this.progress.d.finished);
      this.tips();
      this.saveTimer += dt;
      if (this.saveTimer > 4 && s.playing) {
        this.saveTimer = 0;
        this.save();
      }
    }
  }

  /** One-time tips, shown as you meet each idea. */
  private tips() {
    const s = this.session!;
    const g = s.game;
    const p = this.progress;
    if (g.phase !== 'play') return;
    if (!p.tipSeen('buy') && g.canBuy('scoop') && g.stats.popped > 0) {
      p.markTip('buy');
      this.hud.tip('You can afford a bigger Scoop. Tap it below!', 3600);
      this.hud.flashCard('scoop');
      return;
    }
    if (!p.tipSeen('helper') && p.tipSeen('buy') && g.canBuy('helpers') && g.levels.helpers === 0) {
      p.markTip('helper');
      this.hud.tip('A helper robot pops bricks for you. Try one!', 3600);
      this.hud.flashCard('helpers');
      return;
    }
    for (const t of TRACKS) {
      if (DEFS[t].unlockAt > 0 && g.visible(t) && !this.seenUnlock.has(t)) {
        this.seenUnlock.add(t);
        p.markTip(`unlock-${t}`);
        this.hud.tip(`New upgrade: ${DEFS[t].name}. ${DEFS[t].blurb}.`, 3800);
        this.hud.flashCard(t);
        return;
      }
    }
    if (!p.tipSeen('hold') && g.stats.popped > 60) {
      p.markTip('hold');
      this.hud.tip('Hold your finger down to keep popping.', 3200);
      return;
    }
    if (!p.tipSeen('spin') && !this.spun && g.stats.playTime > 50) {
      p.markTip('spin');
      this.hud.tip('Drag the empty space to turn the sculpture.', 3400);
    }
  }

  private onGameEvent(e: GameEvent) {
    const p = this.progress;
    switch (e.t) {
      case 'binFull':
        if (!p.tipSeen('bin')) {
          p.markTip('bin');
          this.hud.tip('A full bin turns into coins!', 2800);
        }
        break;
      case 'fall':
        if (e.count >= 4 && !p.tipSeen('fall')) {
          p.markTip('fall');
          this.hud.tip('Timber! Loose chunks fall off on their own.', 3000);
        }
        break;
      case 'magnetReady':
        if (!p.tipSeen('magnet')) {
          p.markTip('magnet');
          this.hud.tip('Magnet charged! Your next tap rips out a big chunk.', 3600);
        }
        break;
      case 'goldenShow':
        if (!p.tipSeen('golden')) {
          p.markTip('golden');
          this.hud.tip('A golden balloon! Tap it for a golden scoop.', 3600);
        }
        break;
      case 'buy':
        this.hud.flashCard(e.track);
        if (e.track === 'helpers' && e.level === 1) this.hud.tip('Your robot pops bricks on its own, even while you rest.', 3600);
        break;
      case 'reveal':
        this.hud.el.classList.add('revealing');
        this.hud.tip(`Something is inside the ${this.session!.game.info.name}…`, 1600);
        break;
      case 'found':
        this.save(true);
        this.showFound(e.coins);
        break;
    }
  }

  // ---------- coins ----------

  private flyCoins(x: number, y: number, coins: number) {
    if (this.screen !== 'play') return;
    const target = this.hud.coinIcon.getBoundingClientRect();
    const tx = target.left + target.width / 2;
    const ty = target.top + target.height / 2;
    const plus = h('div.plus', {}, `+${fmt(coins)}`);
    plus.style.left = `${x}px`;
    plus.style.top = `${y - 26}px`;
    this.fxEl.append(plus);
    window.setTimeout(() => plus.remove(), 1000);
    const n = Math.min(6, 2 + Math.floor(Math.log10(coins + 1) * 1.5));
    this.coinsInFlight += coins;
    let left = coins;
    for (let i = 0; i < n; i++) {
      const share = i === n - 1 ? left : Math.floor(coins / n);
      left -= share;
      const c = h('div.coinfly', {}, icon('coin'));
      this.fxEl.append(c);
      const sx = x + (Math.random() - 0.5) * 30;
      const sy = y + (Math.random() - 0.5) * 16;
      const mx = (sx + tx) / 2 + (Math.random() - 0.5) * 80;
      const my = Math.min(sy, ty) - 40 - Math.random() * 40;
      const anim = c.animate(
        [
          { transform: `translate(${sx}px, ${sy}px) scale(0.4)`, offset: 0 },
          { transform: `translate(${mx}px, ${my}px) scale(1.1)`, offset: 0.45 },
          { transform: `translate(${tx}px, ${ty}px) scale(0.7)`, offset: 1 },
        ],
        { duration: 620 + i * 70, easing: 'cubic-bezier(.45,.05,.55,.95)', delay: i * 45 },
      );
      anim.onfinish = () => {
        c.remove();
        this.coinsInFlight = Math.max(0, this.coinsInFlight - share);
        this.hud.pulseCoins();
        if (i === n - 1) this.audio.play('tink', { gain: 0.5, minGapMs: 60 });
      };
    }
  }

  // ---------- treasure found, ending, encore ----------

  private showFound(bonus: number) {
    const s = this.session!;
    const g = s.game;
    if (this.foundShown) return;
    this.foundShown = true;
    window.clearTimeout(this.cardTimer);
    this.cardTimer = window.setTimeout(() => {
      if (this.screen !== 'play') return;
      const info = g.info;
      const last = g.sculpture === SCULPTURES.length - 1;
      const encore = this.progress.d.finished;
      const nextName = SCULPTURES[(g.sculpture + 1) % SCULPTURES.length].name;
      const label = last && !encore ? 'Hatch it!' : `Next: ${nextName}`;
      const go = button('big.primary', [h('span', {}, label), icon('next')], () => {
        card.remove();
        if (last && !encore) this.hatch();
        else this.nextSculpture();
      });
      const card = h(
        'div.found-card',
        { role: 'dialog', 'aria-label': `Treasure found: ${info.core}` },
        h('div.kicker', {}, `Treasure ${g.sculpture + 1} of ${SCULPTURES.length}`),
        h('h2', {}, info.core),
        h('p', {}, info.coreBlurb),
        bonus > 0 ? h('div.bonus', {}, icon('coin', 'ic coin'), `+${fmt(bonus)} finder’s bonus`) : null,
        go,
      );
      this.hud.el.append(card);
      this.hud.el.classList.add('found-on');
      if (this.keyboard) requestAnimationFrame(() => go.focus({ preventScroll: true }));
    }, 900);
  }

  private nextSculpture() {
    const s = this.session!;
    const g = s.game;
    this.hud.el.classList.remove('found-on', 'revealing');
    this.foundShown = false;
    if (this.progress.d.finished) s.encore((g.sculpture + 1) % SCULPTURES.length);
    else if (!s.next()) {
      this.showEnding();
      return;
    }
    this.setBackdrop(SCULPTURES[s.game.sculpture].backdrop);
    this.layout();
    this.hud.tip(`Here comes the ${s.game.info.name}!`, 2600);
    this.save(true);
  }

  private hatch() {
    const s = this.session!;
    s.playing = false;
    this.hud.el.classList.add('hatching');
    s.hatch(() => {
      this.progress.update((d) => (d.finished = true), true);
      window.setTimeout(() => this.showEnding(), 1500);
    });
  }

  showEnding() {
    const s = this.session!;
    const g = s.game;
    if (g.phase === 'found') g.next();
    this.progress.update((d) => {
      d.finished = true;
      d.game = g.save();
    }, true);
    this.screen = 'ending';
    this.root.dataset.state = 'ending';
    this.hud.el.remove();
    this.hud.el.classList.remove('found-on', 'revealing', 'hatching');
    s.playing = false;
    clear(this.screenEl);
    const st = g.stats;
    const mins = Math.max(1, Math.round(st.playTime / 60));
    const panel = h(
      'div.panel.ending',
      {},
      h('div.kicker', {}, 'The End'),
      h('h2', {}, 'Every treasure found!'),
      h('p', {}, 'You unbuilt six sculptures, brick by brick, and the dragon egg hatched. The little dragon says thanks.'),
      h(
        'div.stats',
        {},
        h('div', {}, h('b', {}, fmt(st.popped)), h('span', {}, 'bricks popped')),
        h('div', {}, h('b', {}, fmt(st.earned)), h('span', {}, 'coins earned')),
        h('div', {}, h('b', {}, `${mins} min`), h('span', {}, 'play time')),
      ),
      button('big.primary', [icon('treasure'), h('span', {}, 'Encore')], () => this.showEncore()),
      button('big.ghost', [icon('home'), h('span', {}, 'Title')], () => this.showTitle()),
    );
    this.screenEl.append(h('div.title.endscreen', {}, panel));
    requestAnimationFrame(() => this.layout());
  }

  /** Pick any sculpture to unbuild again, keeping every upgrade. */
  private showEncore() {
    const s = this.session;
    if (!s) return;
    const list = h('div.encore-list');
    SCULPTURES.forEach((sc, i) => {
      list.append(
        button('pick', [this.thumbs[i] ? h('img', { src: this.thumbs[i], alt: '' }) : null, h('b', {}, sc.name), h('span', {}, sc.core)], () => {
          this.closeModal();
          s.encore(i);
          this.setBackdrop(sc.backdrop);
          this.save(true);
          this.startPlay();
        }),
      );
    });
    this.openModal(h('div.sheet', {}, h('h2', {}, 'Encore'), h('p', {}, 'Unbuild any sculpture again with everything you own.'), list, button('big.ghost', [icon('close'), h('span', {}, 'Close')], () => this.closeModal())));
  }

  // ---------- menu ----------

  private openMenu() {
    const s = this.session;
    if (!s || this.modalOpen) return;
    s.playing = false;
    let confirmReset = false;
    const reset = button('big.ghost.danger', [icon('restart'), h('span', {}, 'Start over')], () => {
      if (!confirmReset) {
        confirmReset = true;
        reset.querySelector('span')!.textContent = 'Tap again: erase everything';
        return;
      }
      this.closeModal();
      this.restart();
    });
    this.openModal(
      h(
        'div.sheet',
        { role: 'dialog', 'aria-label': 'Menu' },
        h('h2', {}, 'Paused'),
        button('big.primary', [icon('play'), h('span', {}, 'Resume')], () => this.closeModal()),
        h('div.row', {}, this.soundButton(), this.musicButton()),
        h(
          'p.help',
          {},
          'Tap or hold on the sculpture to pop bricks. Drag empty space to turn it. Keys: arrows aim, Space pops, Q/E turn, 1–5 buy, G grabs the balloon.',
        ),
        button('big.ghost', [icon('home'), h('span', {}, 'Title')], () => {
          this.save(true);
          this.showTitle();
        }),
        reset,
      ),
    );
  }

  private restart() {
    const s = this.session!;
    s.reset();
    this.seenUnlock.clear();
    this.progress.update((d) => {
      d.game = s.game.save();
      d.finished = false;
      d.tips = [];
    }, true);
    this.setBackdrop(SCULPTURES[0].backdrop);
    this.hud.el.classList.remove('found-on', 'revealing', 'hatching');
    this.hud.el.querySelector('.found-card')?.remove();
    this.startPlay();
  }

  private openModal(content: HTMLElement) {
    clear(this.modalEl);
    this.modalEl.append(content);
    this.modalEl.classList.add('on');
    this.modalOpen = true;
    const first = content.querySelector('button');
    if (this.keyboard) requestAnimationFrame(() => first?.focus({ preventScroll: true }));
  }

  private closeModal() {
    if (!this.modalOpen) return;
    this.modalOpen = false;
    this.modalEl.classList.remove('on');
    clear(this.modalEl);
    if (this.screen === 'play' && this.session && this.session.hatchT < 0) this.session.playing = true;
  }

  // ---------- input ----------

  private wireInput(s: Session) {
    const el = this.stageEl;
    el.addEventListener('pointerdown', (e) => {
      if (this.screen !== 'play' || this.modalOpen) return;
      this.audio.unlock();
      s.pointerDown(e);
    });
    el.addEventListener('pointermove', (e) => {
      s.pointerMove(e);
    });
    const up = (e: PointerEvent) => {
      if (s.spinning) this.spun = true;
      s.pointerUp(e);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  private wireHud(s: Session) {
    this.hud.onBuy = (t) => {
      if (!s.playing) return;
      if (!s.buy(t)) this.audio.play('ui_tap', { rate: 0.7, gain: 0.5 });
    };
    this.hud.onMenu = () => this.openMenu();
    this.hud.onBalloon = () => {
      s.game.tapGolden();
    };
  }

  private onKey(e: KeyboardEvent, down: boolean) {
    if (e.key === 'Escape' && down) {
      if (this.modalOpen) this.closeModal();
      else if (this.screen === 'play') this.openMenu();
      return;
    }
    if (this.modalOpen || this.screen !== 'play' || !this.session) return;
    const t = e.target as HTMLElement | null;
    if (down && t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter')) return;
    this.session.key(e, down);
  }

  // ---------- saves ----------

  save(now = false) {
    const s = this.session;
    if (!s) return;
    const g = s.game;
    this.progress.update((d) => {
      d.game = g.save();
      d.lastSeen = Date.now();
    }, now);
  }

  private onVisibility() {
    if (document.hidden) {
      this.hiddenAt = Date.now();
      this.save(true);
      return;
    }
    const away = this.hiddenAt ? (Date.now() - this.hiddenAt) / 1000 : 0;
    this.hiddenAt = 0;
    this.lastFrame = performance.now();
    if (away > 30 && this.screen === 'play') this.awardAway(away);
  }
}
