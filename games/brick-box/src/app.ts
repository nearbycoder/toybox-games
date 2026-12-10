import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AudioEngine } from '@core/audio';
import { BOXES, boxById } from './boxes';
import type { BoxDef } from './logic/types';
import { Box, freshState } from './logic/state';
import { PartLib } from './render/assets';
import { BoxView } from './render/boxView';
import { IconMaker } from './render/iconMaker';
import { Stage } from './render/stage';
import { Tweens } from './render/tween';
import { PlaySession, type SessionHost } from './play/session';
import { Rig } from './play/rig';
import { boxSave, store } from './progress';
import { SFX_FIRST, SFX_LATER, SOUNDS } from './sounds';
import { clear, h, ui } from './ui/dom';
import { renderTitle, unlocked } from './ui/title';

/** Owns the renderer, the parts, audio and save data, and switches screens. */
export class App {
  readonly audio = new AudioEngine();
  readonly root: HTMLElement;
  readonly stageEl: HTMLElement;
  readonly layer: HTMLElement;
  stage!: Stage;
  lib!: PartLib;
  icons!: IconMaker;
  wood: THREE.Texture | null = null;
  private session: PlaySession | null = null;
  private show: { view: BoxView; rig: Rig; tw: Tweens; anim: (dt: number) => boolean; el: HTMLElement } | null = null;
  private selected = BOXES[0].id;

  constructor(root: HTMLElement) {
    this.root = root;
    clear(root);
    this.stageEl = h('div#stage');
    this.layer = h('div#screen');
    root.append(this.stageEl, this.layer, h('div#loading', {}, h('div.spin'), 'Loading…'));
  }

  async boot() {
    store.load();
    const d = store.get();
    this.audio.register(SOUNDS);
    this.audio.setSfx(d.sfx);
    this.audio.setMusic(d.music);
    ui.tap = () => this.audio.play('tap', { minGapMs: 40 });
    void this.audio.load(SFX_FIRST).then(() => this.audio.load(SFX_LATER));
    this.audio.startMusic('music');

    const canvas = h('canvas.gl');
    this.stageEl.append(canvas);
    this.stage = new Stage(canvas);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    window.visualViewport?.addEventListener('resize', () => this.resize());
    window.addEventListener(
      'keydown',
      (e) => {
        if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'PageUp', 'PageDown'].includes(e.key)) {
          const t = e.target as HTMLElement | null;
          if (!(t && t.tagName === 'BUTTON' && (e.key === ' ' || e.key === 'Enter'))) e.preventDefault();
        }
      },
      { capture: true },
    );
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) store.flush();
    });
    window.addEventListener('pagehide', () => store.flush());

    const loader = new GLTFLoader();
    this.lib = new PartLib();
    const wood = new THREE.TextureLoader()
      .loadAsync('./art/wood.jpg')
      .then((t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 4;
        this.wood = t;
      })
      .catch(() => {});
    await Promise.all([this.lib.add(loader, './models/parts.glb'), ...BOXES.map((b) => this.lib.add(loader, `./models/${b.id}.glb`, `${b.id}:`)), wood]);
    this.icons = new IconMaker(this.stage.renderer, this.lib, this.stage.scene.environment);
    // Draw every tray and trophy picture now, before the canvas shows.
    for (const b of BOXES) for (const p of b.pickups) this.icons.icon(p.kind, p.color, b.trophy);
    this.stage.renderer.clear();

    const cur = d.current && boxById(d.current) ? d.current : null;
    const firstOpen = BOXES.findIndex((b, i) => unlocked(i) && !boxSave(b.id).done);
    this.selected = cur ?? BOXES[Math.max(0, firstOpen)].id;
    document.getElementById('loading')?.remove();
    document.body.classList.add('ready');
    const q = new URLSearchParams(location.search);
    const direct = q.get('box');
    if (direct && boxById(direct)) this.play(direct);
    else this.showTitle();
  }

  private resize() {
    const vv = window.visualViewport;
    const w = Math.round(vv?.width ?? window.innerWidth);
    const hgt = Math.round(vv?.height ?? window.innerHeight);
    this.root.style.height = `${hgt}px`;
    this.stage?.resize(w, hgt);
    this.layoutShow();
  }

  // ------------------------------------------------------------ title

  showTitle() {
    this.session?.dispose();
    this.session = null;
    this.renderTitle();
  }

  private trophyIcon = (b: BoxDef) => {
    const t = b.pickups.find((p) => p.kind === 'trophy')!;
    return this.icons.icon('trophy', t.color, b.trophy);
  };

  private renderTitle() {
    clear(this.layer);
    const el = renderTitle(
      {
        trophyIcon: this.trophyIcon,
        select: (id) => {
          if (id === this.selected) return;
          this.selected = id;
          this.renderTitle();
        },
        play: (id) => this.play(id),
        toggleSfx: () => {
          store.update((x) => (x.sfx = !x.sfx), true);
          this.audio.setSfx(store.get().sfx);
          this.renderTitle();
        },
        toggleMusic: () => {
          store.update((x) => (x.music = !x.music), true);
          this.audio.setMusic(store.get().music);
          this.renderTitle();
        },
      },
      this.selected,
    );
    this.layer.append(el);
    this.showcase(this.selected, el);
  }

  /** The selected box turning slowly on its turntable behind the title. */
  private showcase(id: string, el: HTMLElement) {
    const def = boxById(id)!;
    document.body.style.setProperty('--bg', `url("${new URL(`art/${def.background}`, document.baseURI).href}")`);
    document.body.dataset.box = def.id;
    if (this.show && this.show.view.box.def.id === id) {
      this.show.el = el;
      this.layoutShow();
      return;
    }
    this.hideShowcase();
    const tw = new Tweens();
    const box = new Box(def);
    const view = new BoxView({ lib: this.lib, box, tw, sfx: () => {}, wood: this.wood });
    const save = boxSave(id);
    view.sync(save.state ?? freshState());
    this.stage.scene.add(view.root);
    const rig = new Rig(this.stage);
    rig.radius = 8.4;
    rig.jump(def.startYaw - 20, 22);
    const anim = (dt: number) => {
      rig.tYaw += dt * 9;
      rig.update(dt, view.root);
      view.update(dt);
      return true;
    };
    this.show = { view, rig, tw, anim, el };
    this.layoutShow();
    this.stage.add(anim);
  }

  private layoutShow() {
    const sh = this.show;
    if (!sh) return;
    const head = sh.el.querySelector('.logo')?.getBoundingClientRect();
    const foot = sh.el.querySelector('.foot')?.getBoundingClientRect();
    const H = this.stage.height;
    const W = this.stage.width;
    const side = foot && foot.top < H * 0.3;
    if (side && foot) {
      // Landscape phone: panels at the sides.
      sh.rig.insetTop = 8;
      sh.rig.insetBottom = 8;
      sh.rig.insetLeft = head ? head.right + 8 : 0;
      sh.rig.insetRight = Math.max(0, W - foot.left + 8);
    } else {
      sh.rig.insetLeft = sh.rig.insetRight = 0;
      sh.rig.insetTop = head ? head.bottom : 0;
      sh.rig.insetBottom = foot ? Math.max(0, H - foot.top) : 0;
    }
    sh.rig.place();
    this.stage.request();
  }

  private hideShowcase() {
    if (!this.show) return;
    this.stage.remove(this.show.anim);
    this.show.view.root.removeFromParent();
    this.show = null;
  }

  // ------------------------------------------------------------ play

  play(id: string) {
    const def = boxById(id);
    if (!def) return;
    this.hideShowcase();
    this.session?.dispose();
    clear(this.layer);
    this.selected = id;
    const host: SessionHost = {
      stage: this.stage,
      lib: this.lib,
      icons: this.icons,
      wood: this.wood,
      layer: this.layer,
      sfx: (name, opts) => this.audio.play(name, opts),
      setSfx: (on) => this.audio.setSfx(on),
      setMusic: (on) => this.audio.setMusic(on),
      exit: () => this.showTitle(),
      play: (next) => this.play(next),
      nextBox: (cur) => {
        const i = BOXES.findIndex((b) => b.id === cur);
        return BOXES[i + 1] ?? null;
      },
      indexOf: (cur) => BOXES.findIndex((b) => b.id === cur),
    };
    this.session = new PlaySession(host, def);
  }
}
