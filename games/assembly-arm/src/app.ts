import { guessDevice } from '@core/device';
import { ArmAudio } from './audio';
import { Progress } from './progress';
import { SOUNDS, SFX_FIRST, SFX_LATER } from './sounds';
import { ALL, WORKSHOPS } from './levels/levels';
import { h, clear, ui, button } from './ui/dom';
import { icon } from './ui/icons';
import { renderTitle, type TitleScreen } from './ui/title';
import { renderLevels } from './ui/levelsel';
import { PlayScreen } from './play/play';

export type ScreenName = 'boot' | 'title' | 'levels' | 'play';

export class App {
  readonly audio = new ArmAudio();
  readonly progress = new Progress();
  readonly backdropEl: HTMLElement;
  readonly screenEl: HTMLElement;
  readonly modalEl: HTMLElement;
  screen: ScreenName = 'boot';
  playing: PlayScreen | null = null;
  private title: TitleScreen | null = null;
  modalOpen = false;
  ready = false;

  get touch(): boolean {
    return guessDevice() !== 'desktop' || window.matchMedia?.('(pointer: coarse)').matches === true;
  }

  constructor(readonly root: HTMLElement) {
    clear(root);
    this.backdropEl = h('div.backdrop');
    this.screenEl = h('div#screen');
    this.modalEl = h('div#modal');
    root.append(this.backdropEl, this.screenEl, this.modalEl);
    this.modalEl.addEventListener('click', (e) => {
      if (e.target === this.modalEl) this.closeModal();
    });
    for (const el of [document.documentElement, document.body, root, this.screenEl]) {
      el.addEventListener('scroll', () => {
        if (el.scrollTop || el.scrollLeft) {
          el.scrollTop = 0;
          el.scrollLeft = 0;
        }
      });
    }
  }

  async boot() {
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    window.addEventListener('keydown', (e) => this.onKey(e), { capture: true });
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
    this.audio.startMusic('music_loop');
    document.body.classList.toggle('touch', this.touch);
    this.setBackdrop(0);
    this.showTitle();

    const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
    await Promise.all([
      this.audio.load(SFX_FIRST),
      fonts ? Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 2000))]) : null,
    ]);
    this.ready = true;
    void this.audio.load(SFX_LATER);
    if (this.screen === 'title') this.showTitle();
    document.body.classList.add('ready');
  }

  layout() {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    const wide = w / hgt > 1.15 && w >= 620;
    document.body.classList.toggle('wide', wide);
    document.body.classList.toggle('short', hgt < 480);
    document.body.classList.toggle('narrow', w < 420);
    this.playing?.relayout();
  }

  setBackdrop(workshop: number) {
    const url = workshop >= 2 ? './bg-workshop-dusk.jpg' : './bg-workshop.jpg';
    this.backdropEl.style.backgroundImage = `url("${url}")`;
  }

  private swap(el: HTMLElement, name: ScreenName) {
    this.closeModal();
    this.playing?.destroy();
    this.playing = null;
    this.title?.destroy();
    this.title = null;
    clear(this.screenEl);
    this.screenEl.append(el);
    this.screen = name;
  }

  showTitle() {
    const t = renderTitle(this);
    this.swap(t.el, 'title');
    this.title = t;
    this.setBackdrop(0);
  }

  showLevels() {
    this.swap(renderLevels(this), 'levels');
    this.setBackdrop(0);
  }

  play(index: number) {
    const i = Math.max(0, Math.min(ALL.length - 1, index));
    if (!this.progress.unlocked(i)) return;
    const p = new PlayScreen(this, i);
    this.swap(p.el, 'play');
    this.playing = p;
    const ws = WORKSHOPS.findIndex((w) => w.levels.includes(ALL[i]));
    this.setBackdrop(ws);
    requestAnimationFrame(() => p.relayout());
  }

  continueGame() {
    this.play(this.progress.nextLevel());
  }

  // ---------- modal ----------

  modal(content: HTMLElement) {
    clear(this.modalEl);
    this.modalEl.append(content);
    this.modalEl.classList.add('on');
    this.modalOpen = true;
    const f = content.querySelector('[autofocus]') as HTMLElement | null;
    if (f && !this.touch) f.focus();
  }

  closeModal() {
    if (!this.modalOpen) return;
    this.modalEl.classList.remove('on');
    clear(this.modalEl);
    this.modalOpen = false;
  }

  // ---------- sound ----------

  soundButton(): HTMLElement {
    const d = this.progress.d;
    const on = d.sfx || d.music;
    const b = button('iconbtn', icon(on ? 'sound' : 'soundOff'), () => {
      const next = !(this.progress.d.sfx || this.progress.d.music);
      this.setSound(next, next);
      b.replaceWith(this.soundButton());
    }, { 'aria-label': on ? 'Sound on' : 'Sound off', title: 'Sound (M)' });
    return b;
  }

  setSound(sfx: boolean, music: boolean) {
    const d = this.progress.d;
    d.sfx = sfx;
    d.music = music;
    this.audio.setSfx(sfx);
    this.audio.setMusic(music);
    this.progress.save();
  }

  audioToggles(): HTMLElement {
    const d = this.progress.d;
    const wrap = h('div.toggles');
    const draw = () => {
      clear(wrap);
      wrap.append(
        button('iconbtn', icon(d.sfx ? 'sound' : 'soundOff'), () => {
          this.setSound(!d.sfx, d.music);
          draw();
        }, { 'aria-label': d.sfx ? 'Sound effects on' : 'Sound effects off', title: 'Sound effects' }),
        button('iconbtn', icon(d.music ? 'music' : 'musicOff'), () => {
          this.setSound(d.sfx, !d.music);
          draw();
        }, { 'aria-label': d.music ? 'Music on' : 'Music off', title: 'Music' }),
      );
    };
    draw();
    return wrap;
  }

  // ---------- keys ----------

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement | null;
    const k = e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown', 'Home', 'End', 'Backspace'].includes(k)) {
      if (!(t && t.tagName === 'BUTTON' && (k === ' ' || k === 'Enter'))) e.preventDefault();
    }
    if (this.modalOpen) {
      if (k === 'Escape') {
        this.closeModal();
        e.preventDefault();
      }
      return;
    }
    if (k.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey) {
      const next = !(this.progress.d.sfx || this.progress.d.music);
      this.setSound(next, next);
      return;
    }
    if (this.screen === 'play' && this.playing) {
      // let a focused button handle its own Enter/Space
      if (t && t.tagName === 'BUTTON' && (k === 'Enter' || k === ' ') && !t.closest('.prog')) return;
      if (this.playing.onKey(e)) e.preventDefault();
      return;
    }
    if (this.screen === 'title' && (k === 'Enter' || k === ' ') && this.ready && !(t && t.tagName === 'BUTTON')) {
      e.preventDefault();
      this.continueGame();
    }
    if (this.screen === 'levels' && k === 'Escape') this.showTitle();
  }
}
