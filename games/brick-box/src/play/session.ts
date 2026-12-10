import * as THREE from 'three';
import type { Action, BoxDef, BoxState, Ev, ItemKind } from '../logic/types';
import { apply, Box, cloneState, freshState } from '../logic/state';
import { Hinter, type Hint } from '../logic/hint';
import { BoxView, type Picked } from '../render/boxView';
import type { PartLib } from '../render/assets';
import type { IconMaker } from '../render/iconMaker';
import type { Stage } from '../render/stage';
import { ease, Tweens } from '../render/tween';
import { Rig, PITCH_SIDE, PITCH_TOP } from './rig';
import { boxSave, HINT_REFILL, MAX_HINTS, store } from '../progress';
import { button, clear, formatTime, h } from '../ui/dom';
import { icon } from '../ui/icons';

export interface SessionHost {
  stage: Stage;
  lib: PartLib;
  icons: IconMaker;
  wood: THREE.Texture | null;
  layer: HTMLElement;
  sfx(name: string, opts?: { rate?: number; gain?: number }): void;
  setSfx(on: boolean): void;
  setMusic(on: boolean): void;
  /** Leave to the title screen. */
  exit(): void;
  /** Start another box. */
  play(id: string): void;
  nextBox(id: string): BoxDef | null;
  /** Index of this box in the run (0 = first). */
  indexOf(id: string): number;
}

const KIND_NAME: Record<ItemKind, string> = {
  b1x1: '1×1 brick',
  b1x2: '1×2 brick',
  b1x3: '1×3 brick',
  b1x4: '1×4 brick',
  b2x2: '2×2 brick',
  gS: 'small gear',
  gM: 'medium gear',
  gL: 'large gear',
  ramp: 'ramp',
  marble: 'marble',
  rod: 'rod',
  trophy: 'trophy',
};

const TROPHY_NAME = { cup: 'cup', star: 'star', crown: 'crown' } as const;

/** One box on the turntable: input, camera, tray, hints and the event player. */
export class PlaySession {
  readonly box: Box;
  private s: BoxState;
  private view: BoxView;
  private hinter: Hinter;
  private tw = new Tweens();
  private rig: Rig;
  private el: HTMLElement;
  private trayEl: HTMLElement;
  private hintBtn: HTMLButtonElement;
  private timeEl: HTMLElement;
  private toastEl: HTMLElement;
  private handEl: HTMLElement;
  private popupEl: HTMLElement;
  private overlayEl: HTMLElement;
  private topEl: HTMLElement;
  private bottomEl: HTMLElement;
  private held: string | null = null;
  private busy = false;
  private paused = false;
  private finished = false;
  private time: number;
  private idle = 0;
  private actions = 0;
  private hint: { h: Hint; at: Picked | 'tray'; free: boolean; t: number } | null = null;
  private toastTimer = 0;
  private popupFor: string | null = null;
  private pointers = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number }>();
  private dragging = false;
  private pinch: { d: number; z: number } | null = null;
  private disposed = false;
  private trophySpin: THREE.Object3D | null = null;
  private hintTick = 0;
  private host: SessionHost;
  private def: BoxDef;

  constructor(host: SessionHost, def: BoxDef) {
    this.host = host;
    this.def = def;
    this.box = new Box(def);
    this.hinter = new Hinter(this.box);
    const save = boxSave(def.id);
    this.s = save.state && !save.state.done ? cloneState(save.state) : freshState();
    this.time = save.state && !save.state.done ? save.time : 0;
    if (!save.state || save.state.done) {
      save.state = this.s;
      save.time = 0;
      save.hints = 0;
    }
    store.update((d) => (d.current = def.id), true);

    this.view = new BoxView({ lib: host.lib, box: this.box, tw: this.tw, sfx: host.sfx, wood: host.wood });
    host.stage.scene.add(this.view.root);
    this.view.sync(this.s);
    this.rig = new Rig(host.stage);
    this.rig.radius = 7.7;
    this.rig.jump(def.startYaw, PITCH_SIDE);

    // ---- DOM
    this.el = h('div.play');
    this.hintBtn = button('hint', [icon('hint'), h('span.dots')], () => this.useHint(), { 'aria-label': 'Hint' });
    this.timeEl = h('span.time');
    this.topEl = h(
      'div.topbar',
      {},
      button('icon', icon('pause'), () => this.pause(), { 'aria-label': 'Pause' }),
      h('div.name', {}, h('b', {}, def.name), this.timeEl),
      this.hintBtn,
    );
    this.trayEl = h('div.tray', { role: 'list', 'aria-label': 'Tray' });
    this.bottomEl = h(
      'div.bottombar',
      {},
      button('turn', icon('turnL'), () => this.turn(-1), { 'aria-label': 'Turn left' }),
      h('div.traywrap', {}, this.trayEl),
      button('turn', icon('turnR'), () => this.turn(1), { 'aria-label': 'Turn right' }),
    );
    const tilt = button('tilt', icon('top'), () => this.toggleTilt(), { 'aria-label': 'Look at the top' });
    this.toastEl = h('div.toast', { role: 'status', 'aria-live': 'polite' });
    this.handEl = h('div.hand', {}, icon('hand'));
    this.popupEl = h('div.popup');
    this.overlayEl = h('div.overlay');
    this.el.append(this.topEl, this.bottomEl, tilt, this.toastEl, this.handEl, this.popupEl, this.overlayEl);
    host.layer.append(this.el);
    document.body.style.setProperty("--bg", `url("${new URL(`art/${def.background}`, document.baseURI).href}")`);
    document.body.dataset.box = def.id;

    this.renderTray();
    this.renderHints();
    this.layout();

    const cv = host.stage.renderer.domElement;
    cv.addEventListener('pointerdown', this.onDown);
    cv.addEventListener('pointermove', this.onMove);
    cv.addEventListener('pointerup', this.onUp);
    cv.addEventListener('pointercancel', this.onCancel);
    cv.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('resize', this.layout);
    host.stage.add(this.frame);
    host.stage.onBeforeRender = null;

    if (this.s.taken.length === 0 && host.indexOf(def.id) === 0) this.toast('Drag the box or use the arrows to turn it. Look for a loose piece.', 4200);
    (window as unknown as { __bb?: unknown }).__bb = this;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.flushSave();
    const cv = this.host.stage.renderer.domElement;
    cv.removeEventListener('pointerdown', this.onDown);
    cv.removeEventListener('pointermove', this.onMove);
    cv.removeEventListener('pointerup', this.onUp);
    cv.removeEventListener('pointercancel', this.onCancel);
    cv.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.layout);
    this.host.stage.remove(this.frame);
    this.view.root.removeFromParent();
    if (this.trophySpin) this.trophySpin.removeFromParent();
    this.el.remove();
    this.tw.finishAll();
  }

  // ------------------------------------------------------------ frame

  private layout = () => {
    const top = this.topEl.getBoundingClientRect();
    const bot = this.bottomEl.getBoundingClientRect();
    this.rig.insetTop = top.bottom + 4;
    this.rig.insetBottom = Math.max(0, this.host.stage.height - bot.top) + 4;
    this.rig.place();
    this.host.stage.request();
  };

  private frame = (dt: number) => {
    if (this.disposed) return false;
    this.tw.update(dt);
    this.rig.update(dt, this.view.root);
    this.view.update(dt);
    if (!this.paused && !this.finished && !document.hidden) {
      this.time += dt;
      this.idle += dt;
      this.hintTick += dt;
      if (this.hintTick > 1) {
        this.hintTick = 0;
        this.refill();
        this.timeEl.textContent = formatTime(this.time * 1000);
        boxSave(this.def.id).time = this.time;
        this.coach();
      }
    }
    if (this.trophySpin) this.trophySpin.rotation.y += dt * 1.2;
    this.placeHand();
    this.placePopup();
    return true;
  };

  private screenOf(v: THREE.Vector3): { x: number; y: number; ok: boolean } {
    const p = v.clone().project(this.host.stage.camera);
    return { x: ((p.x + 1) / 2) * this.host.stage.width, y: ((1 - p.y) / 2) * this.host.stage.height, ok: p.z < 1 };
  }

  // ------------------------------------------------------------ input

  private onDown = (e: PointerEvent) => {
    if (this.paused) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.rig.tZoom };
      this.dragging = true;
    }
  };

  private onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.rig.setZoom((this.pinch.z * d) / Math.max(20, this.pinch.d));
      return;
    }
    if (!this.dragging && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8) {
      this.dragging = true;
      this.closePopup();
    }
    if (this.dragging) {
      this.rig.tYaw += dx * 0.42;
      this.rig.yaw += dx * 0.42 * 0.6;
      this.rig.setPitch(this.rig.tPitch + dy * 0.3);
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (!p) return;
    if (this.pointers.size === 0) {
      if (!this.dragging && performance.now() - p.t0 < 700) this.tapAt(e.clientX, e.clientY);
      if (this.dragging) this.rig.snap();
      this.dragging = false;
      this.pinch = null;
    }
  };

  private onCancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size === 0) {
      this.dragging = false;
      this.pinch = null;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.rig.setZoom(this.rig.tZoom * Math.exp(-e.deltaY * 0.0012));
  };

  private onKey = (e: KeyboardEvent) => {
    if (this.disposed) return;
    if (e.key === 'Escape') {
      if (this.popupFor) return this.closePopup();
      if (this.overlayEl.classList.contains('on') && !this.finished) return this.resume();
      if (!this.finished) return this.pause();
      return;
    }
    if (this.paused || this.finished) return;
    const k = e.key.toLowerCase();
    if (k === 'arrowleft' || k === 'a') this.turn(-1);
    else if (k === 'arrowright' || k === 'd') this.turn(1);
    else if (k === 'arrowup' || k === 'w') this.rig.setPitch(this.rig.tPitch + 19);
    else if (k === 'arrowdown' || k === 's') this.rig.setPitch(this.rig.tPitch - 19);
    else if (k === 'h') this.useHint();
    else if (k === 't') this.toggleTilt();
    else if (k === '+' || k === '=') this.rig.setZoom(this.rig.tZoom * 1.15);
    else if (k === '-') this.rig.setZoom(this.rig.tZoom / 1.15);
    else if (/^[1-9]$/.test(k)) {
      const it = this.s.tray[Number(k) - 1];
      if (it) this.select(it === this.held ? null : it);
    }
  };

  private turn(q: number) {
    this.closePopup();
    this.rig.turn(q);
    this.host.sfx('whoosh', { gain: 0.6 });
  }

  private toggleTilt() {
    this.closePopup();
    this.rig.setPitch(this.rig.tPitch > 44 ? PITCH_SIDE : PITCH_TOP);
    this.host.sfx('whoosh', { gain: 0.6 });
  }

  private tapAt(x: number, y: number) {
    if (this.busy || this.paused || this.finished) return;
    const st = this.host.stage;
    const r = st.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    const p = this.view.pick(ndc, st.camera);
    if (this.popupFor) {
      this.closePopup();
      if (!p || p.kind !== 'placed') return;
    }
    if (!p) {
      if (this.held) this.select(null);
      return;
    }
    void this.handle(p);
  }

  /** What a tap on something means. */
  private async handle(p: Picked) {
    const box = this.box;
    const s = this.s;
    this.idle = 0;
    switch (p.kind) {
      case 'pickup':
        return this.act({ t: 'take', id: p.id });
      case 'door':
        if (s.open.includes(p.id)) return;
        return this.act({ t: 'open', door: p.id });
      case 'mech': {
        if (this.mechDone(p.id)) {
          this.host.sfx('tick');
          const spare = [...box.sockets.values()].some((k) => k.mech === p.id && s.sockets[k.id]);
          return this.toast(spare ? 'That one has done its job. Tap its pieces to take them back.' : 'That one has done its job.', spare ? 3200 : 2200);
        }
        return this.act({ t: 'use', id: p.id });
      }
      case 'placed': {
        const info = box.sockets.get(p.id)!;
        const anchor = this.view.anchors.get(p.id);
        if (info.accepts === 'ramp') return this.openPopup(p.id);
        if (anchor?.actuator && !this.mechDone(info.mech)) return this.act({ t: 'use', id: info.mech });
        if (this.held && info.group) {
          // Tapping a pan's brick while holding a brick: add to the pan.
          return this.place(info.group);
        }
        return this.act({ t: 'remove', socket: p.id });
      }
      case 'socket':
        return this.place(p.id);
    }
  }

  private place(target: string) {
    const box = this.box;
    const s = this.s;
    const sid = box.resolveSocket(s, target);
    if (!sid) {
      this.host.sfx('invalid');
      return this.toast('That spot is full.');
    }
    const info = box.sockets.get(sid)!;
    let item = this.held;
    if (!item || !box.fits(info.accepts, box.kind(item))) {
      const fits = s.tray.filter((x) => box.fits(info.accepts, box.kind(x)));
      if (item && fits.length === 0) {
        this.host.sfx('invalid');
        return this.toast(`The ${this.itemName(item)} doesn't fit there.`);
      }
      if (fits.length === 1) item = fits[0];
      else if (fits.length > 1) {
        this.host.sfx('tick');
        this.flashTray();
        return this.toast('Pick a piece from your tray first.');
      } else {
        this.host.sfx('invalid');
        return this.toast(s.tray.length ? 'Nothing in your tray fits there yet.' : 'Find a piece that fits here.');
      }
    }
    return this.act({ t: 'place', item, socket: target });
  }

  private mechDone(mech: string): boolean {
    let any = false;
    for (const [l, m] of this.box.latchMech) {
      if (m !== mech) continue;
      any = true;
      if (!this.s.fired.includes(l)) return false;
    }
    return any;
  }

  // ------------------------------------------------------------ actions

  async act(a: Action) {
    if (this.busy || this.finished) return;
    this.busy = true;
    this.closePopup();
    const before = cloneState(this.s);
    const r = apply(this.box, this.s, a);
    if (r.ok) this.actions++;
    if (a.t === 'place' || a.t === 'remove') {
      if (a.t === 'place' && r.ok) this.held = null;
      this.view.setHeld(this.held);
      this.renderTray();
    }
    try {
      for (const ev of r.events) await this.playEvent(ev, before);
    } finally {
      this.busy = false;
    }
    if (a.t === 'take' && r.ok) {
      const id = a.id;
      if (this.box.kind(id) !== 'trophy') this.select(id, true);
    }
    this.renderTray();
    this.view.setHeld(this.held);
    this.save();
    this.checkHint();
    if (this.s.done) this.win();
  }

  private async playEvent(ev: Ev, before: BoxState) {
    const view = this.view;
    // Doors and latches on a face out of sight: bring it round first.
    if (ev.e === 'door' || ev.e === 'latch') {
      const face = ev.e === 'door' ? this.box.door(ev.id).face : this.latchFace(ev.id);
      const prize = ev.e === 'door' && this.def.pickups.some((p) => p.in === ev.id && p.kind === 'trophy');
      if (face && (prize || view.facing(face, this.host.stage.camera) < 0.35)) {
        await this.tw.wait(0.25);
        this.rig.show(face);
        await this.settle();
      }
    }
    if (ev.e === 'take' && this.box.kind(ev.id) === 'trophy') return this.revealTrophy(ev.id);
    await view.play(ev, this.s);
    switch (ev.e) {
      case 'take':
        this.renderTray();
        break;
      case 'lever':
        if (!ev.ok) this.toast('The lever is missing its handle.');
        break;
      case 'winch':
        if (!ev.ok) this.toast('The winch needs a knob to turn it.');
        break;
      case 'gears':
        if (ev.mode === 'nohandle') this.toast('The crank needs a handle.');
        else if (ev.mode === 'jam') {
          const out = this.def.mechs.some((m) => m.type === 'gears' && m.outs.some((o) => o.id === ev.jamAt));
          this.toast(out ? 'Jammed! The yellow arrow shows the only way that gear can turn.' : 'Jammed! The gears are fighting each other.', 3200);
        } else {
          const gm = this.def.mechs.find((m) => m.id === ev.id);
          const fresh = gm && gm.type === 'gears' ? gm.outs.filter((o) => this.s.fired.includes(o.id) && !before.fired.includes(o.id)) : [];
          if (!fresh.length && gm && gm.type === 'gears' && gm.outs.some((o) => !this.s.fired.includes(o.id))) this.toast('The gears turn, but nothing reaches the grey gear yet.', 3000);
        }
        break;
      case 'slider':
        if (!ev.ok) this.toast('The block gets stuck at the gap in the rail.');
        break;
      case 'rod':
        if (!ev.ok) this.toast("The push rod has a gap: it can't push.");
        break;
      case 'marble':
        if (ev.result === 'empty') this.toast('Put a marble in the holder first.');
        else if (ev.result === 'lost') {
          this.toast('Missed the cup! The marble comes back to your tray.', 2800);
          this.renderTray();
        }
        break;
      case 'balance':
        if (!ev.ok) this.toast(ev.tilt < 0 ? 'The scale needs more weight on its pan.' : 'Even! The pan must be heavier. A finished machine can give a brick back.', 3600);
        break;
      case 'denied':
        if (ev.why === 'locked') {
          const all = this.box.latches.get(ev.target) ?? [];
          const left = all.filter((l) => !this.s.fired.includes(l)).length;
          if (all.length > 1) this.toast(`Locked: ${left} of ${all.length} bolts still hold it. Follow the glowing ${left > 1 ? 'strings' : 'string'}.`, 3200);
          else this.toast(this.actions < 12 ? 'Locked. The glowing string leads to what opens it.' : 'Locked.', 2800);
        }
        else if (ev.why === 'clash') this.toast('Too big here: it bumps into the gear next to it.');
        else if (ev.why === 'nofit') this.toast("That piece doesn't fit there.");
        else if (ev.why === 'full') this.toast('That spot is full.');
        break;
      case 'door':
        this.host.sfx('open');
        break;
    }
  }

  private latchFace(latch: string) {
    const lv = this.view.latchViews.find((l) => l.id === latch);
    return lv?.face ?? null;
  }

  private settle(): Promise<void> {
    return new Promise((res) => {
      const t0 = performance.now();
      const check = () => {
        if (this.disposed || this.rig.settled || performance.now() - t0 > 1400) res();
        else requestAnimationFrame(check);
      };
      check();
    });
  }

  // ------------------------------------------------------------ tray

  private itemName(item: string): string {
    const p = this.box.pickups.get(item)!;
    const base = KIND_NAME[p.kind];
    if (p.kind === 'marble' || p.kind === 'ramp' || p.kind === 'trophy') return base;
    if (p.kind.startsWith('g')) return base;
    return `${p.color} ${base}`;
  }

  select(item: string | null, quiet = false) {
    this.held = item;
    this.view.setHeld(item);
    if (!quiet) this.host.sfx(item ? 'select' : 'tick');
    this.renderTray();
    this.idle = 0;
    this.checkHint();
  }

  private renderTray() {
    clear(this.trayEl);
    const s = this.s;
    if (!s.tray.length) {
      this.trayEl.append(h('div.empty', {}, 'Pieces you find go here'));
      return;
    }
    s.tray.forEach((it, i) => {
      const p = this.box.pickups.get(it)!;
      const img = h('img', { src: this.host.icons.icon(p.kind, p.color), alt: '', draggable: 'false' });
      const b = button(`slot${it === this.held ? ' on' : ''}`, [img, h('span.key', {}, String(i + 1))], () => this.select(it === this.held ? null : it), {
        'aria-label': this.itemName(it),
        'aria-pressed': it === this.held ? 'true' : 'false',
        role: 'listitem',
      });
      b.dataset.item = it;
      b.dataset.kind = p.kind;
      this.trayEl.append(b);
      if (it === this.held) requestAnimationFrame(() => b.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
    });
  }

  private flashTray() {
    this.trayEl.classList.remove('flash');
    void this.trayEl.offsetWidth;
    this.trayEl.classList.add('flash');
  }

  // ------------------------------------------------------------ ramp popup

  private openPopup(sid: string) {
    this.popupFor = sid;
    clear(this.popupEl);
    this.popupEl.append(
      button('pop', [icon('flip'), 'Flip'], () => {
        this.closePopup();
        void this.act({ t: 'flip', socket: sid });
      }),
      button('pop', [icon('out'), 'Take out'], () => {
        this.closePopup();
        void this.act({ t: 'remove', socket: sid });
      }),
    );
    this.popupEl.classList.add('on');
    this.host.sfx('tick');
    this.placePopup();
    this.checkHint();
  }

  private closePopup() {
    if (!this.popupFor) return;
    this.popupFor = null;
    this.popupEl.classList.remove('on');
  }

  private placePopup() {
    if (!this.popupFor) return;
    const w = this.view.worldOf({ kind: 'placed', id: this.popupFor });
    const p = this.screenOf(w);
    const pw = this.popupEl.offsetWidth || 220;
    const x = Math.max(8 + pw / 2, Math.min(this.host.stage.width - 8 - pw / 2, p.x));
    this.popupEl.style.transform = `translate(${x - pw / 2}px, ${Math.max(70, p.y - 96)}px)`;
  }

  // ------------------------------------------------------------ hints

  private refill() {
    const d = store.get();
    if (d.hints >= MAX_HINTS) return;
    const now = Date.now();
    if (!d.hintAt) d.hintAt = now;
    if (now - d.hintAt >= HINT_REFILL * 1000) {
      d.hints++;
      d.hintAt = now;
      store.update(() => {});
      this.renderHints();
    } else this.renderHints();
  }

  private renderHints() {
    const d = store.get();
    const dots = this.hintBtn.querySelector('.dots')!;
    clear(dots);
    for (let i = 0; i < MAX_HINTS; i++) dots.append(h(`i${i < d.hints ? '.on' : ''}`));
    this.hintBtn.classList.toggle('empty', d.hints <= 0);
    if (d.hints < MAX_HINTS && d.hintAt) {
      const left = Math.max(0, HINT_REFILL - (Date.now() - d.hintAt) / 1000);
      this.hintBtn.style.setProperty('--fill', String(1 - left / HINT_REFILL));
    } else this.hintBtn.style.setProperty('--fill', '1');
  }

  useHint() {
    if (this.finished || this.paused) return;
    const d = store.get();
    if (this.hint && !this.hint.free) {
      // Already showing: just show it again.
      this.showHint(this.hint.h, false, true);
      return;
    }
    if (d.hints <= 0) {
      this.host.sfx('invalid');
      const left = Math.ceil(HINT_REFILL - (Date.now() - d.hintAt) / 1000);
      return this.toast(`Next hint in ${Math.max(1, left)} s.`);
    }
    const next = this.hinter.next(this.s);
    if (!next) return;
    store.update((x) => {
      if (x.hints >= MAX_HINTS) x.hintAt = Date.now();
      x.hints--;
    });
    boxSave(this.def.id).hints++;
    this.renderHints();
    this.showHint(next, false);
  }

  /** Free nudges on the very first box for a player who seems stuck. */
  private coach() {
    if (this.host.indexOf(this.def.id) !== 0 || this.hint || this.busy) return;
    const limit = this.actions < 2 ? 6 : 14;
    if (this.idle < limit) return;
    const next = this.hinter.next(this.s);
    if (next) this.showHint(next, true);
  }

  private hintTarget(hn: Hint): Picked | 'tray' {
    switch (hn.t) {
      case 'take':
        return { kind: 'pickup', id: hn.id };
      case 'place':
        return this.held === hn.item ? { kind: 'socket', id: hn.socket } : 'tray';
      case 'remove':
      case 'flip':
        return { kind: 'placed', id: hn.socket };
      case 'use': {
        const m = this.box.mechs.get(hn.id)!;
        const handle = `${hn.id}.handle`;
        if ((m.type === 'lever' || m.type === 'winch' || m.type === 'gears') && this.s.sockets[handle]) return { kind: 'placed', id: handle };
        if (m.type === 'marble' && this.s.sockets[`${hn.id}.holder`]) return { kind: 'placed', id: `${hn.id}.holder` };
        return { kind: 'mech', id: hn.id };
      }
      case 'open':
        return { kind: 'door', id: hn.door };
    }
  }

  private hintText(hn: Hint): string {
    const box = this.box;
    switch (hn.t) {
      case 'take':
        return `Take the ${this.itemName(hn.id)}.`;
      case 'place': {
        if (this.held !== hn.item) return `Pick the ${this.itemName(hn.item)} from your tray.`;
        const sid = box.resolveSocket(this.s, hn.socket) ?? hn.socket;
        const info = box.sockets.get(sid)!;
        const m = box.mechs.get(info.mech)!;
        const where =
          m.type === 'lever'
            ? 'on the end of the lever'
            : m.type === 'winch'
              ? 'on the winch as its knob'
              : m.type === 'gears'
                ? info.accepts === 'gear'
                  ? 'on this peg'
                  : 'on the crank as a handle'
                : m.type === 'slider'
                  ? 'in the gap in the rail'
                  : m.type === 'balance'
                    ? 'on the scale'
                    : m.type === 'marble'
                      ? info.accepts === 'marble'
                        ? 'in the holder'
                        : 'on this peg'
                      : 'in the gap in the push rod';
        return `Put it ${where}.`;
      }
      case 'remove':
        return `Take the ${this.itemName(this.s.sockets[hn.socket])} off.`;
      case 'flip':
        return 'Tap the ramp and flip it.';
      case 'use': {
        const m = box.mechs.get(hn.id)!;
        return {
          lever: 'Pull the lever.',
          winch: 'Wind the winch.',
          gears: 'Turn the crank.',
          slider: 'Push the slider along the rail.',
          balance: 'Check the scale.',
          marble: 'Drop the marble.',
          rod: 'Push the rod.',
        }[m.type];
      }
      case 'open':
        return 'Open it.';
    }
  }

  private showHint(hn: Hint, free: boolean, again = false) {
    const at = this.hintTarget(hn);
    this.hint = { h: hn, at, free, t: 0 };
    if (at !== 'tray') {
      const f = this.view.faceOf(at);
      if (this.view.facing(f, this.host.stage.camera) < 0.5) this.rig.show(f);
    }
    this.handEl.classList.add('on');
    if (!again) this.host.sfx('hint');
    this.toast(this.hintText(hn), 3600);
  }

  /** Clear the hint once its step is done (or it points somewhere new). */
  private checkHint() {
    if (!this.hint) return;
    const next = this.hinter.next(this.s);
    const same = next && JSON.stringify(next) === JSON.stringify(this.hint.h) && JSON.stringify(this.hintTarget(next)) === JSON.stringify(this.hint.at);
    if (same) return;
    if (next && JSON.stringify(next) === JSON.stringify(this.hint.h)) {
      // Same step, next part of it (picked the piece: now point at the spot).
      this.hint.at = this.hintTarget(next);
      this.toast(this.hintText(next), 3200);
      if (this.hint.at !== 'tray') {
        const f = this.view.faceOf(this.hint.at);
        if (this.view.facing(f, this.host.stage.camera) < 0.5) this.rig.show(f);
      }
      return;
    }
    this.hint = null;
    this.handEl.classList.remove('on');
  }

  private placeHand() {
    if (!this.hint) return;
    let x = 0;
    let y = 0;
    if (this.hint.at === 'tray') {
      const hn = this.hint.h;
      const it = hn.t === 'place' ? hn.item : null;
      const el = it ? (this.trayEl.querySelector(`[data-item="${it}"]`) as HTMLElement | null) : null;
      if (!el) return;
      const r = el.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top + r.height * 0.45;
    } else {
      const p = this.screenOf(this.view.worldOf(this.hint.at));
      x = p.x;
      y = p.y;
    }
    this.handEl.style.transform = `translate(${x}px, ${y}px)`;
  }

  // ------------------------------------------------------------ messages

  toast(msg: string, ms = 2400) {
    this.toastEl.textContent = msg;
    this.toastEl.classList.add('on');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('on'), ms);
  }

  // ------------------------------------------------------------ save

  private save() {
    const b = boxSave(this.def.id);
    b.state = cloneState(this.s);
    b.time = this.time;
    store.update(() => {});
  }

  private flushSave() {
    if (!this.finished) this.save();
    store.flush();
  }

  // ------------------------------------------------------------ pause

  private pause() {
    if (this.finished) return;
    this.paused = true;
    this.closePopup();
    const d = store.get();
    const sfxBtn = button('', [icon(d.sfx ? 'sound' : 'soundOff'), 'Sound'], () => {
      store.update((x) => (x.sfx = !x.sfx), true);
      this.host.setSfx(store.get().sfx);
      this.pause();
    });
    const musBtn = button('', [icon(d.music ? 'music' : 'musicOff'), 'Music'], () => {
      store.update((x) => (x.music = !x.music), true);
      this.host.setMusic(store.get().music);
      this.pause();
    });
    this.showOverlay(
      h(
        'div.panel',
        {},
        h('h2', {}, 'Paused'),
        h('p.sub', {}, `${this.def.name} · ${formatTime(this.time * 1000)}`),
        button('primary big', [icon('play'), 'Resume'], () => this.resume()),
        h('div.row', {}, sfxBtn, musBtn),
        h(
          'div.row',
          {},
          button('', [icon('restart'), 'Start over'], () => this.confirmRestart()),
          button('', [icon('home'), 'Boxes'], () => this.host.exit()),
        ),
        h('p.keys', {}, 'Drag to turn the box · Tap to take, place and use · Keys: arrows turn and tilt, 1–9 pick from the tray, H hint'),
      ),
    );
  }

  private confirmRestart() {
    this.showOverlay(
      h(
        'div.panel',
        {},
        h('h2', {}, 'Start this box over?'),
        h('p.sub', {}, 'Every door shuts and the pieces go back where you found them.'),
        h(
          'div.row',
          {},
          button('', 'Keep going', () => this.resume()),
          button('primary', [icon('restart'), 'Start over'], () => this.restart()),
        ),
      ),
    );
  }

  private restart() {
    const b = boxSave(this.def.id);
    b.state = null;
    b.time = 0;
    b.hints = 0;
    store.flush();
    this.host.play(this.def.id);
  }

  private resume() {
    this.paused = false;
    this.overlayEl.classList.remove('on');
    clear(this.overlayEl);
  }

  private showOverlay(content: HTMLElement) {
    clear(this.overlayEl);
    this.overlayEl.append(content);
    this.overlayEl.classList.add('on');
    (content.querySelector('button.primary') as HTMLButtonElement | null)?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ the end

  private async revealTrophy(id: string) {
    const mesh = this.view.pickupMesh(id);
    if (!mesh) return;
    this.handEl.classList.remove('on');
    this.hint = null;
    this.host.sfx('reveal');
    const st = this.host.stage;
    const world = new THREE.Vector3();
    mesh.getWorldPosition(world);
    const q = new THREE.Quaternion();
    // Lift it out into the scene, upright, above the box.
    st.scene.attach(mesh);
    mesh.getWorldQuaternion(q);
    const from = mesh.position.clone();
    // Out in front of the box, toward the camera, so it fills the middle of the screen.
    const pitch = THREE.MathUtils.degToRad(26);
    const to = this.rig.target.clone().add(new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch)).multiplyScalar(8.2));
    to.y -= 1.9;
    const s0 = mesh.scale.x;
    this.el.classList.add('reveal');
    this.rig.setPitch(26);
    this.rig.setZoom(0.86);
    await this.tw.run(
      1.1,
      (k) => {
        mesh.position.lerpVectors(from, to, k);
        mesh.quaternion.slerpQuaternions(q, new THREE.Quaternion(), Math.min(1, k * 1.5));
        mesh.scale.setScalar(s0 * (1 + 0.75 * k));
      },
      ease.inOut,
    );
    this.trophySpin = mesh;
  }

  private win() {
    if (this.finished) return;
    this.finished = true;
    this.closePopup();
    this.host.sfx('win');
    const b = boxSave(this.def.id);
    const t = this.time;
    this.timeEl.textContent = formatTime(t * 1000);
    const first = !b.done;
    b.done = true;
    b.best = b.best == null ? t : Math.min(b.best, t);
    const hintsUsed = b.hints;
    b.state = null;
    b.time = 0;
    b.hints = 0;
    const next = this.host.nextBox(this.def.id);
    store.update((d) => (d.current = next?.id ?? this.def.id), true);
    const trophy = this.host.icons.icon('trophy', this.box.pickups.get('trophy')?.color ?? 'gold', this.def.trophy);
    window.setTimeout(() => {
      if (this.disposed) return;
      this.showOverlay(
        h(
          'div.panel.win',
          {},
          h('img.trophy', { src: trophy, alt: '' }),
          h('h2', {}, `${this.def.name} is open!`),
          h('p.sub', {}, first ? `The ${this.box.pickups.get('trophy')?.color} ${TROPHY_NAME[this.def.trophy]} goes on your shelf.` : 'Opened again.'),
          h(
            'div.stats',
            {},
            h('div', {}, h('b', {}, formatTime(t * 1000)), h('span', {}, 'time')),
            h('div', {}, h('b', {}, String(hintsUsed)), h('span', {}, hintsUsed === 1 ? 'hint' : 'hints')),
            h('div', {}, h('b', {}, formatTime((b.best ?? t) * 1000)), h('span', {}, 'best')),
          ),
          next
            ? button('primary big', [`Next: ${next.name}`, icon('next')], () => this.host.play(next.id))
            : h('p.sub', {}, 'That was the last box. All three trophies are yours!'),
          button('', [icon('trophy'), 'Trophy shelf'], () => this.host.exit()),
        ),
      );
    }, 2000);
  }

  // ------------------------------------------------------------ test hooks

  /** For scripted playtests: where a target is on screen right now. */
  screenPoint(p: Picked | { kind: 'tray'; id: string }): { x: number; y: number } | null {
    if (p.kind === 'tray') {
      const el = this.trayEl.querySelector(`[data-item="${p.id}"]`) as HTMLElement | null;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    const sp = this.screenOf(this.view.worldOf(p));
    return sp.ok ? { x: sp.x, y: sp.y } : null;
  }

  /** For scripted playtests: turn so a target faces the camera. */
  face(p: Picked) {
    this.rig.show(this.view.faceOf(p));
  }

  get isBusy() {
    return this.busy || !this.rig.settled;
  }

  get state() {
    return this.s;
  }

  get selected() {
    return this.held;
  }

  get popup() {
    return this.popupFor;
  }
}
