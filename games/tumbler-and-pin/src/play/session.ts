// Plays one job: its stages in order, with the HUD, input, hints, undo, the
// coach and the opening sequence.

import * as THREE from 'three';
import type { App } from '../app';
import type { LockSpec } from '../locks/catalog';
import { applyMech, initMech, mechOpen, moveWord, parMech, solveMech, type MechAction, type MechDef, type MechState } from '../locks/mech';
import type { Ev } from '../locks/types';
import type { PinsState } from '../locks/pins';
import { profile, type WaferDef, type WaferState } from '../locks/wafer';
import { openCell, type LeverDef, type LeverState } from '../locks/lever';
import type { DiscDef, DiscState } from '../locks/disc';
import { gateAligned, mod, type DialDef, type DialState } from '../locks/dial';
import { View, pickInfo } from '../render/view';
import { PinsView } from '../render/pinsView';
import { WaferView, P as WAFER_P } from '../render/waferView';
import { LeverView, LEVER_COLORS, C as LEVER_C } from '../render/leverView';
import { DiscView, DISC_COLORS } from '../render/discView';
import { DialView, WHEEL_COLORS } from '../render/dialView';
import { ChestView } from '../render/chestView';
import { Sparkles } from '../render/fx';
import { h, button, clear } from '../ui/dom';
import { icon } from '../ui/icons';
import { eventTip, famName, startTip } from './coach';

const RAKE_NAMES = ['Snake rake', 'City rake', 'Wave rake'];

function makeView(def: MechDef): View {
  switch (def.family) {
    case 'pins':
      return new PinsView(def);
    case 'wafer':
      return new WaferView(def);
    case 'lever':
      return new LeverView(def);
    case 'disc':
      return new DiscView(def);
    case 'dial':
      return new DialView(def);
  }
}

export function starsFor(moves: number, par: number): number {
  if (moves <= par) return 3;
  if (moves <= par + Math.max(2, Math.ceil(par * 0.5))) return 2;
  return 1;
}

export class Session {
  stage = 0;
  def!: MechDef;
  state!: MechState;
  view!: View;
  moves = 0;
  totalMoves = 0;
  par = 0;
  totalPar: number;
  hintsUsed = 0;
  private undoStack: { s: MechState; moves: number }[] = [];
  private busy = false;
  private done = false;
  readonly el: HTMLElement;
  private topEl!: HTMLElement;
  private meterEl!: HTMLElement;
  private hintBtn!: HTMLButtonElement;
  private undoBtn!: HTMLButtonElement;
  private coachEl!: HTMLElement;
  private controlsEl!: HTMLElement;
  private dialWidget: { el: HTMLElement; ring: SVGGElement; num: HTMLElement } | null = null;
  private coachTimer = 0;
  private coachAt = 0;
  private hintAction: MechAction | null = null;
  private hintTimer = 0;
  private sparkles = new Sparkles(110);
  private cleanup: (() => void)[] = [];
  private repeatTimer = 0;

  constructor(
    readonly app: App,
    readonly lock: LockSpec,
  ) {
    this.totalPar = lock.stages.reduce((a, d) => a + parMech(d), 0);
    this.el = h('div.play');
    this.buildHud();
    this.bindInput();
    this.app.stage.scene.add(this.sparkles.obj);
    const tick = (dt: number) => this.sparkles.update(dt);
    this.app.stage.tickers.add(tick);
    this.cleanup.push(() => {
      this.app.stage.tickers.delete(tick);
      this.app.stage.scene.remove(this.sparkles.obj);
    });
    const hintTick = window.setInterval(() => this.refreshHintBtn(), 1000);
    this.cleanup.push(() => clearInterval(hintTick));
    this.loadStage(0, true);
  }

  // ---------- stages ----------

  private loadStage(i: number, first = false) {
    this.stage = i;
    this.def = this.lock.stages[i];
    this.state = initMech(this.def);
    this.moves = 0;
    this.par = parMech(this.def);
    this.undoStack = [];
    this.busy = false;
    this.view = makeView(this.def);
    this.app.stage.setView(this.view, first);
    this.view.sync(this.state, true);
    this.buildControls();
    this.refresh();
    requestAnimationFrame(() => this.layoutInsets());
    const tip = startTip(this.lock.id, this.def, i, this.app.touch);
    if (tip) this.coach(tip.text, tip.id, 7000);
  }

  layoutInsets() {
    const ins = this.app.insetsAround([this.topEl, this.controlsEl], 10);
    // Room under the top bar for a one-line coach tip.
    ins.top += 30;
    this.app.stage.setInsets(ins);
  }

  // ---------- acting ----------

  act(a: MechAction) {
    if (this.busy || this.done) return;
    const prev = this.state;
    const r = applyMech(this.def, prev, a);
    if (r.counted && this.def.family !== 'pins') this.undoStack.push({ s: prev, moves: this.moves });
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.state = r.s;
    if (r.counted) this.moves++;
    this.view.step(r.ev, r.s, prev);
    this.sounds(r.ev, a);
    this.clearHint();
    const tip = eventTip(this.def, r.ev);
    if (tip) this.coach(tip.text, tip.id, 6000);
    // Old tips step aside once you're busy with the lock.
    if (!tip && r.counted && performance.now() - this.coachAt > 3000) this.hideCoach();
    this.refresh();
    if (mechOpen(this.def, this.state)) void this.opened();
  }

  private sounds(ev: Ev[], a: MechAction) {
    const au = this.app.audio;
    const st = this.app.stage;
    for (const e of ev) {
      switch (e.type) {
        case 'pick':
          if (a.t === 'sel') au.play('select', { gain: 0.6 });
          break;
        case 'hold':
          au.play('lift', { rate: 0.95 + Math.random() * 0.1 });
          break;
        case 'spring':
          au.play('spring', { rate: 0.9 + Math.random() * 0.2 });
          break;
        case 'set':
          au.play('set');
          st.shake(0.025);
          break;
        case 'falseSet':
          au.play('falseset');
          st.shake(0.04);
          break;
        case 'spoolDrop':
          au.play('knock', { gain: 0.6 });
          break;
        case 'overset':
          au.play('overset');
          st.shake(0.05);
          break;
        case 'jammed':
          au.play('blocked');
          st.shake(0.03);
          break;
        case 'reset':
          au.play('reset');
          break;
        case 'tool':
        case 'sel':
          au.play('select');
          break;
        case 'shift':
          au.play('tick', { rate: 0.8 });
          break;
        case 'bump':
          au.play('blocked', { gain: 0.5 });
          break;
        case 'rake':
          au.play('rake');
          break;
        case 'caught':
          window.setTimeout(() => au.play('catch'), 230);
          break;
        case 'knock':
          window.setTimeout(() => au.play('knock'), 260);
          break;
        case 'bolt':
          au.play('bolt');
          st.shake(0.012);
          break;
        case 'boltBlocked':
        case 'leverBlocked':
          au.play('blocked');
          break;
        case 'lever':
          au.play('slide', { rate: (e.d ?? 1) > 0 ? 1.08 : 0.92 });
          break;
        case 'gate':
          if (this.def.family === 'lever') au.play('catch', { gain: 0.5 });
          else au.play('gate');
          break;
        case 'turn':
          if (this.def.family === 'disc') au.play('disc', { rate: 0.92 + Math.random() * 0.16 });
          else au.play('tick', { rate: 0.9 + Math.random() * 0.2, minGapMs: 15 });
          break;
        case 'pickup':
          au.play('pickup');
          break;
      }
    }
  }

  undo() {
    if (this.busy || this.done) return;
    if (this.def.family === 'pins') return this.act({ t: 'reset' });
    const u = this.undoStack.pop();
    if (!u) return;
    this.state = u.s;
    this.moves = u.moves;
    this.view.sync(this.state);
    this.app.audio.play('select', { rate: 0.8 });
    this.clearHint();
    this.refresh();
  }

  restart() {
    if (this.busy || this.done) return;
    this.state = initMech(this.def);
    this.moves = 0;
    this.undoStack = [];
    this.view.sync(this.state);
    this.app.audio.play('reset', { gain: 0.6 });
    this.clearHint();
    this.refresh();
  }

  // ---------- hints ----------

  hint() {
    if (this.busy || this.done) return;
    if (this.hintAction) return;
    const sol = solveMech(this.def, this.state);
    if (!sol || !sol.length) return;
    if (!this.app.progress.useHint()) {
      const s = Math.ceil(this.app.progress.nextHintIn() / 1000);
      this.coach(`Your next hint is ready in ${s}s.`, '', 2500);
      this.app.audio.play('invalid');
      return;
    }
    this.hintsUsed++;
    this.app.audio.play('hint');
    let a = sol[0];
    const def = this.def;
    let text = '';
    if (def.family === 'pins') {
      if (a.t === 'reset') text = 'A pin is overset. Release tension first.';
      else if (a.t === 'lift') text = (this.state as PinsState).fs === a.i ? `Lift pin ${a.i + 1} once more.` : `Stethoscope: pin ${a.i + 1} is binding.`;
    } else if (def.family === 'wafer' && a.t === 'pass') {
      // Line the rake up for the player (free), then point at the Rake button.
      const s = this.state as WaferState;
      if (s.rake !== a.r) this.act({ t: 'tool', r: a.r });
      const s2 = this.state as WaferState;
      const d = a.off - s2.off;
      for (let k = 0; k < Math.abs(d); k++) this.act({ t: 'shift', d: Math.sign(d) });
      text = `Use the ${RAKE_NAMES[a.r] ?? 'rake'} here, then Rake.`;
    } else if (def.family === 'lever') {
      if (a.t === 'lever') {
        if ((this.state as LeverState).sel !== a.k) this.act({ t: 'sel', k: a.k });
        text = `${a.d > 0 ? 'Lift' : 'Lower'} the ${colorName(LEVER_COLORS[a.k])} lever.`;
      } else if (a.t === 'bolt') text = `Slide the bolt ${a.d > 0 ? 'right' : 'left'}.`;
    } else if (def.family === 'disc' && a.t === 'turn' && 'k' in a) {
      if ((this.state as DiscState).sel !== a.k) this.act({ t: 'sel', k: a.k });
      text = `Turn the ${colorName(DISC_COLORS[a.k])} disc ${a.d > 0 ? 'clockwise ⟳' : 'anticlockwise ⟲'}.`;
    } else if (def.family === 'dial' && a.t === 'turn') {
      let n = 0;
      while (n < sol.length && sol[n].t === 'turn' && (sol[n] as { d: number }).d === a.d) n++;
      const s = this.state as DialState;
      const stop = mod(-(s.dial + a.d * n), 12) * 5;
      text = `Turn ${a.d > 0 ? 'right ⟳' : 'left ⟲'} to ${stop}.`;
    }
    a = (solveMech(this.def, this.state) ?? [a])[0] ?? a;
    this.hintAction = a;
    this.view.hint(a, this.state);
    this.highlightControl(a);
    this.coach(text, '', 5000);
    this.refresh();
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.clearHint(), 9000);
  }

  private clearHint() {
    if (!this.hintAction) return;
    this.hintAction = null;
    this.view.hint(null, this.state);
    this.el.querySelectorAll('.pulse').forEach((e) => e.classList.remove('pulse'));
  }

  private highlightControl(a: MechAction) {
    const sel = (q: string) => this.controlsEl.querySelector(q)?.classList.add('pulse');
    if (a.t === 'reset') sel('[data-act=release]');
    if (a.t === 'pass') sel('[data-act=rake]');
    if (a.t === 'lever') sel(a.d > 0 ? '[data-act=up]' : '[data-act=down]');
    if (a.t === 'bolt') sel(a.d > 0 ? '[data-act=right]' : '[data-act=left]');
    if (a.t === 'turn') sel(a.d > 0 ? '[data-act=cw]' : '[data-act=ccw]');
  }

  // ---------- opening ----------

  private async opened() {
    this.busy = true;
    this.clearHint();
    this.hideCoach();
    this.totalMoves += this.moves;
    this.app.audio.play('unlock');
    this.app.stage.shake(0.05);
    const center = this.view.bounds().getCenter(new THREE.Vector3());
    await new Promise((r) => setTimeout(r, 180));
    await this.view.open();
    this.sparkles.burst(center.add(new THREE.Vector3(0, 0.5, 0.8)), 3);
    if (this.stage < this.lock.stages.length - 1) {
      this.coach(`Open! One more: ${famName(this.lock.stages[this.stage + 1])}.`, '', 2500);
      await new Promise((r) => setTimeout(r, 900));
      this.loadStage(this.stage + 1);
      return;
    }
    this.done = true;
    if (this.lock.chest) {
      // The chest itself: the lid pops and something glows inside.
      await new Promise((r) => setTimeout(r, 700));
      const chest = new ChestView();
      this.view = chest;
      this.app.stage.setView(chest);
      await new Promise((r) => setTimeout(r, 650));
      this.app.audio.play('slide', { rate: 0.7 });
      await chest.open();
      this.app.audio.play('coin');
      this.app.stage.shake(0.03);
      this.sparkles.burst(new THREE.Vector3(0, 2.2, 0), 3.5);
      await new Promise((r) => setTimeout(r, 900));
    }
    await new Promise((r) => setTimeout(r, 500));
    const stars = starsFor(this.totalMoves, this.totalPar);
    this.app.finishLock(this.lock, stars, this.totalMoves, this.totalPar);
  }

  // ---------- HUD ----------

  private buildHud() {
    const back = button('icon ghost', icon('list'), () => this.app.showJobs(), { 'aria-label': 'Jobs', title: 'Jobs (Esc)' });
    this.meterEl = h('div.meter');
    this.hintBtn = button('icon hintbtn', [icon('hint'), h('span.count', {}, '3')], () => this.hint(), { 'aria-label': 'Hint', title: 'Hint (H)' });
    this.undoBtn = button('icon', icon('undo'), () => this.undo(), { 'aria-label': 'Undo', title: 'Undo (Z)' });
    const restart = button('icon', icon('restart'), () => this.restart(), { 'aria-label': 'Restart', title: 'Restart' });
    const title = h(
      'div.job',
      {},
      h('strong', {}, this.lock.what),
      h('span', {}, this.lock.who),
    );
    // The coach bubble hangs under the top bar (absolutely placed, so it
    // doesn't count toward the camera insets).
    this.coachEl = h('div.coach', { role: 'status', 'aria-live': 'polite' });
    this.topEl = h('div.topbar', {}, back, title, this.meterEl, h('div.tools', {}, this.hintBtn, this.undoBtn, restart), this.coachEl);
    this.controlsEl = h('div.controls');
    this.el.append(this.topEl, this.controlsEl);
  }

  private refresh() {
    const word = moveWord(this.def);
    const stages = this.lock.stages.length;
    this.meterEl.replaceChildren(
      stages > 1 ? h('span.stage', {}, `${this.stage + 1}/${stages}`) : '',
      h('b', {}, String(this.moves)),
      h('span', {}, `\u00a0${word} · par ${this.par}`),
    );
    this.meterEl.classList.toggle('over', this.moves > this.par);
    this.undoBtn.disabled = this.def.family === 'pins' ? true : this.undoStack.length === 0;
    this.undoBtn.style.display = this.def.family === 'pins' ? 'none' : '';
    this.refreshHintBtn();
    this.refreshControls();
  }

  private refreshHintBtn() {
    this.app.progress.recharge();
    const n = this.app.progress.d.hints;
    const c = this.hintBtn.querySelector('.count');
    if (c) c.textContent = n > 0 ? String(n) : `${Math.ceil(this.app.progress.nextHintIn() / 1000)}s`;
    this.hintBtn.classList.toggle('empty', n <= 0);
  }

  coach(text: string, id: string, ms: number) {
    if (id) {
      const seen = this.app.progress.d.tips;
      if (seen.includes(id)) return;
      this.app.progress.store.update((d) => d.tips.push(id));
    }
    this.coachEl.textContent = text;
    this.coachEl.classList.add('on');
    this.coachAt = performance.now();
    clearTimeout(this.coachTimer);
    this.coachTimer = window.setTimeout(() => this.coachEl.classList.remove('on'), ms);
  }

  private hideCoach() {
    clearTimeout(this.coachTimer);
    this.coachEl.classList.remove('on');
  }

  private hold(btn: HTMLButtonElement, fn: () => void) {
    // Hold to repeat (for turning); a click still does one step.
    let held = false;
    const stop = () => {
      clearTimeout(this.repeatTimer);
      clearInterval(this.repeatTimer);
    };
    btn.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      held = false;
      stop();
      this.repeatTimer = window.setTimeout(() => {
        held = true;
        fn();
        this.repeatTimer = window.setInterval(fn, 85);
      }, 320);
    });
    for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) btn.addEventListener(ev, stop);
    btn.addEventListener('click', (e) => {
      if (held) {
        e.stopImmediatePropagation();
        held = false;
      }
    }, { capture: true });
  }

  private buildControls() {
    const c = this.controlsEl;
    clear(c);
    this.dialWidget = null;
    const fam = this.def.family;
    c.className = `controls fam-${fam}`;
    const b = (cls: string, act: string, content: (Node | string)[], fn: () => void, label: string, key?: string) =>
      button(cls, content, fn, { 'data-act': act, 'aria-label': label, title: key ? `${label} (${key})` : label });
    if (fam === 'pins') {
      c.append(
        b('ctl', 'left', [icon('left')], () => this.moveSel(-1), 'Pick left', '←'),
        b('ctl primary wide', 'lift', [icon('lift'), 'Lift'], () => this.act({ t: 'lift', i: (this.state as PinsState).pick }), 'Lift pin', '↑'),
        b('ctl', 'right', [icon('right')], () => this.moveSel(1), 'Pick right', '→'),
        b('ctl soft', 'release', [icon('release'), 'Release'], () => this.act({ t: 'reset' }), 'Release tension', 'R'),
      );
    } else if (fam === 'wafer') {
      const d = this.def as WaferDef;
      const tools = h('div.toolrow');
      d.rakes.forEach((_, r) => {
        const t = b('tool', `tool${r}`, [rakeIcon(profile(d, r, false)), h('span', {}, RAKE_NAMES[r] ?? 'Rake')], () => this.act({ t: 'tool', r }), RAKE_NAMES[r] ?? 'Rake', String(r + 1));
        tools.append(t);
      });
      if (d.rakes.length > 1) c.append(tools);
      const left = b('ctl', 'left', [icon('left')], () => this.act({ t: 'shift', d: -1 }), 'Rake shallower', '←');
      const right = b('ctl', 'right', [icon('right')], () => this.act({ t: 'shift', d: 1 }), 'Rake deeper', '→');
      c.append(h('div.row', {}, left, b('ctl primary wide', 'rake', [icon('rake'), 'Rake'], () => this.act({ t: 'rake' }), 'Rake', 'Space'), right));
    } else if (fam === 'lever') {
      const chips = h('div.toolrow');
      (this.def as { windows: string[][] }).windows.forEach((_, k) => {
        const chip = b('chip lv', `lever${k}`, [h('i', { style: `background:${LEVER_COLORS[k]}` })], () => this.act({ t: 'sel', k }), `${colorName(LEVER_COLORS[k])} lever`, String(k + 1));
        chips.append(chip);
      });
      const up = b('ctl', 'up', [icon('up')], () => this.act({ t: 'lever', k: (this.state as LeverState).sel, d: 1 }), 'Lift lever', '↑');
      const down = b('ctl', 'down', [icon('down')], () => this.act({ t: 'lever', k: (this.state as LeverState).sel, d: -1 }), 'Lower lever', '↓');
      const left = b('ctl', 'left', [icon('left')], () => this.act({ t: 'bolt', d: -1 }), 'Bolt left', '←');
      const right = b('ctl', 'right', [icon('right')], () => this.act({ t: 'bolt', d: 1 }), 'Bolt right', '→');
      c.append(
        h('div.group', {}, h('label', {}, 'Lever'), chips, h('div.row', {}, down, up)),
        h('div.group', {}, h('label', {}, 'Bolt'), h('div.row', {}, left, right)),
      );
    } else if (fam === 'disc') {
      const chips = h('div.toolrow');
      (this.def as DiscDef).start.forEach((_, k) => {
        // Each chip is a little disc face: the white tick shows where its gate is.
        chips.append(b('chip gauge', `disc${k}`, [h('i', { style: `background:${DISC_COLORS[k]}` }, h('b'))], () => this.act({ t: 'sel', k }), `${colorName(DISC_COLORS[k])} disc`, String(k + 1)));
      });
      const ccw = b('ctl', 'ccw', [icon('ccw')], () => this.act({ t: 'turn', k: (this.state as DiscState).sel, d: -1 }), 'Turn anticlockwise', '↓');
      const cw = b('ctl', 'cw', [icon('cw')], () => this.act({ t: 'turn', k: (this.state as DiscState).sel, d: 1 }), 'Turn clockwise', '↑');
      c.append(chips, h('div.row', {}, ccw, cw));
    } else if (fam === 'dial') {
      const ccw = b('ctl big', 'ccw', [icon('ccw'), 'Left'], () => this.act({ t: 'turn', d: -1 }), 'Turn left', '←');
      const cw = b('ctl big', 'cw', ['Right', icon('cw')], () => this.act({ t: 'turn', d: 1 }), 'Turn right', '→');
      this.hold(ccw, () => this.act({ t: 'turn', d: -1 }));
      this.hold(cw, () => this.act({ t: 'turn', d: 1 }));
      this.dialWidget = this.makeDialWidget();
      // One gauge per wheel: its gate tick against the fence mark at the top.
      const wheels = h('div.toolrow.wheels', { 'aria-hidden': 'true' });
      (this.def as DialDef).gates.forEach((_, j) => wheels.append(h('span.chip.gauge.wchip', {}, h('i', { style: `background:${WHEEL_COLORS[j % WHEEL_COLORS.length]}` }, h('b')))));
      c.append(wheels, h('div.row', {}, ccw, this.dialWidget.el, cw));
    }
    if (!this.app.touch) c.append(h('p.keys', {}, keyLegend(this.def)));
  }

  private refreshControls() {
    const fam = this.def.family;
    if (fam === 'wafer') {
      const s = this.state as WaferState;
      this.controlsEl.querySelectorAll('[data-act^=tool]').forEach((el, r) => el.classList.toggle('on', r === s.rake));
    } else if (fam === 'lever') {
      const s = this.state as LeverState;
      const d = this.def as LeverDef;
      const done = s.x >= d.windows[0][0].length - 1;
      this.controlsEl.querySelectorAll('[data-act^=lever]').forEach((el, k) => {
        el.classList.toggle('on', k === s.sel);
        const blocks = !done && !openCell(d, k, s.x + 1, s.h[k]);
        el.classList.toggle('block', blocks);
        el.classList.toggle('clear', !done && !blocks);
      });
    } else if (fam === 'disc') {
      const s = this.state as DiscState;
      this.controlsEl.querySelectorAll<HTMLElement>('[data-act^=disc]').forEach((el, k) => {
        el.classList.toggle('on', k === s.sel);
        el.classList.toggle('ok', s.p[k] === 0);
        // Turn the shortest way round from the last drawn angle.
        const i = el.querySelector<HTMLElement>('i');
        if (!i) return;
        const last = Number(i.dataset.a ?? s.p[k] * 45);
        let a = s.p[k] * 45;
        a += Math.round((last - a) / 360) * 360;
        i.dataset.a = String(a);
        i.style.transform = `rotate(${a}deg)`;
      });
    } else if (fam === 'dial' && this.dialWidget) {
      const s = this.state as DialState;
      this.dialWidget.ring.style.transform = `rotate(${s.dial * 30}deg)`;
      this.dialWidget.num.textContent = String(mod(-s.dial, 12) * 5);
      const d = this.def as DialDef;
      this.controlsEl.querySelectorAll<HTMLElement>('.wchip').forEach((el, j) => {
        el.classList.toggle('ok', gateAligned(d, s, j));
        const i = el.querySelector<HTMLElement>('i');
        if (i) i.style.transform = `rotate(${(s.a[j] + d.gates[j]) * 30}deg)`;
      });
    }
  }

  private makeDialWidget() {
    const NS = 'http://www.w3.org/2000/svg';
    // The face turns as a whole (an HTML-level transform); the index stays put.
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '-60 -60 120 120');
    svg.classList.add('dialsvg');
    let inner = '<circle r="57" fill="#f4f1ea" stroke="#8b95a5" stroke-width="3"/>';
    for (let i = 0; i < 12; i++) {
      // Numbers rise clockwise, like the dial in the scene: turning right lowers the reading.
      const a = (i * 30 * Math.PI) / 180;
      const x = Math.sin(a) * 41;
      const y = -Math.cos(a) * 41;
      inner += `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="11.5" font-weight="600" fill="#23303e" transform="rotate(${i * 30} ${x.toFixed(1)} ${y.toFixed(1)})">${i * 5}</text>`;
      inner += `<line x1="${(Math.sin(a) * 54).toFixed(1)}" y1="${(-Math.cos(a) * 54).toFixed(1)}" x2="${(Math.sin(a) * 50).toFixed(1)}" y2="${(-Math.cos(a) * 50).toFixed(1)}" stroke="#23303e" stroke-width="2"/>`;
    }
    inner += '<circle r="25" fill="#2a2f38"/>';
    svg.innerHTML = inner;
    const ring = svg as unknown as SVGGElement;
    const num = h('span.num', {}, '0');
    const el = h('div.dialw', { 'aria-label': 'Dial: drag to turn' }, svg, h('i.index'), num);
    // Drag around the dial to turn it, one notch per 30 degrees.
    let last: number | null = null;
    let acc = 0;
    const ang = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2)));
    };
    el.addEventListener('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      last = ang(e);
      acc = 0;
    });
    el.addEventListener('pointermove', (e) => {
      if (last == null) return;
      const a = ang(e);
      let d = a - last;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      last = a;
      acc += d;
      const step = Math.PI / 6;
      while (acc > step) {
        acc -= step;
        this.act({ t: 'turn', d: 1 });
      }
      while (acc < -step) {
        acc += step;
        this.act({ t: 'turn', d: -1 });
      }
    });
    const end = () => (last = null);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    return { el, ring, num };
  }

  private moveSel(d: number) {
    const s = this.state;
    const fam = this.def.family;
    if (fam === 'pins') {
      const n = (s as PinsState).h.length;
      this.act({ t: 'sel', i: (((s as PinsState).pick + d) % n + n) % n });
    } else if (fam === 'disc') {
      const n = (s as DiscState).p.length;
      this.act({ t: 'sel', k: (((s as DiscState).sel + d) % n + n) % n });
    } else if (fam === 'lever') {
      const n = (s as LeverState).h.length;
      this.act({ t: 'sel', k: (((s as LeverState).sel + d) % n + n) % n });
    } else if (fam === 'wafer') {
      const n = (this.def as WaferDef).rakes.length;
      this.act({ t: 'tool', r: (((s as WaferState).rake + d) % n + n) % n });
    }
  }

  // ---------- input ----------

  private bindInput() {
    const onKey = (e: KeyboardEvent) => {
      if (this.app.modalOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      const fam = this.def.family;
      const s = this.state;
      const lower = k.toLowerCase();
      if (k === 'Escape') return this.app.showJobs();
      if (lower === 'h') return this.hint();
      if (lower === 'z' || lower === 'u' || k === 'Backspace') return this.undo();
      const num = /^[1-9]$/.test(k) ? Number(k) - 1 : -1;
      const L = k === 'ArrowLeft' || lower === 'a';
      const R = k === 'ArrowRight' || lower === 'd';
      const Up = k === 'ArrowUp' || lower === 'w';
      const Dn = k === 'ArrowDown' || lower === 's';
      const Go = k === ' ' || k === 'Enter';
      if (fam === 'pins') {
        const n = (s as PinsState).h.length;
        if (L) this.moveSel(-1);
        else if (R) this.moveSel(1);
        else if (Up || Go) this.act({ t: 'lift', i: (s as PinsState).pick });
        else if (lower === 'r' || Dn) this.act({ t: 'reset' });
        else if (num >= 0 && num < n) this.act({ t: 'lift', i: num });
        else return;
      } else if (fam === 'wafer') {
        const nr = (this.def as WaferDef).rakes.length;
        if (L) this.act({ t: 'shift', d: -1 });
        else if (R) this.act({ t: 'shift', d: 1 });
        else if (Up || Go) this.act({ t: 'rake' });
        else if (k === 'Tab' || lower === 'q' || lower === 'e') this.moveSel(e.shiftKey || lower === 'q' ? -1 : 1);
        else if (num >= 0 && num < nr) this.act({ t: 'tool', r: num });
        else if (lower === 'r') this.restart();
        else return;
      } else if (fam === 'lever') {
        const ls = s as LeverState;
        if (L) this.act({ t: 'bolt', d: -1 });
        else if (R) this.act({ t: 'bolt', d: 1 });
        else if (Up) this.act({ t: 'lever', k: ls.sel, d: 1 });
        else if (Dn) this.act({ t: 'lever', k: ls.sel, d: -1 });
        else if (k === 'Tab' || lower === 'q' || lower === 'e') this.moveSel(e.shiftKey || lower === 'q' ? -1 : 1);
        else if (num >= 0 && num < ls.h.length) this.act({ t: 'sel', k: num });
        else if (lower === 'r') this.restart();
        else return;
      } else if (fam === 'disc') {
        const ds = s as DiscState;
        if (L) this.moveSel(-1);
        else if (R) this.moveSel(1);
        else if (Up || Go) this.act({ t: 'turn', k: ds.sel, d: 1 });
        else if (Dn) this.act({ t: 'turn', k: ds.sel, d: -1 });
        else if (num >= 0 && num < ds.p.length) this.act({ t: 'sel', k: num });
        else if (lower === 'r') this.restart();
        else return;
      } else if (fam === 'dial') {
        if (L || Dn) this.act({ t: 'turn', d: -1 });
        else if (R || Up) this.act({ t: 'turn', d: 1 });
        else if (lower === 'r') this.restart();
        else return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    this.cleanup.push(() => window.removeEventListener('keydown', onKey));

    // Pointer: tap parts, drag to slide or turn.
    const cv = this.app.stage.canvas;
    let down: { x: number; y: number; id: number; kind: string; i: number; steps: number; px: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (this.busy || this.done) return;
      const hit = this.app.stage.pick(e.clientX, e.clientY);
      const info = pickInfo(hit?.object ?? null);
      down = { x: e.clientX, y: e.clientY, id: e.pointerId, kind: info?.kind ?? '', i: info?.i ?? -1, steps: 0, px: this.stepPx(info?.kind ?? '') };
      cv.setPointerCapture(e.pointerId);
      // Picking a lever or disc happens on press, so a drag works straight away.
      if (info?.kind === 'lever' && (this.state as LeverState).sel !== info.i) this.act({ t: 'sel', k: info.i });
      if (info?.kind === 'disc' && (this.state as DiscState).sel !== info.i) this.act({ t: 'sel', k: info.i });
    };
    const onMove = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      const fam = this.def.family;
      let want = 0;
      let mk: ((d: number) => MechAction) | null = null;
      if (fam === 'wafer' && (down.kind === 'tray' || down.kind === 'wafer')) {
        want = Math.round(dx / down.px);
        mk = (d) => ({ t: 'shift', d });
      } else if (fam === 'lever') {
        if (down.kind === 'lever') {
          want = Math.round(-dy / down.px);
          mk = (d) => ({ t: 'lever', k: (this.state as LeverState).sel, d });
        } else {
          want = Math.round(dx / down.px);
          mk = (d) => ({ t: 'bolt', d });
        }
      } else if (fam === 'disc' && down.kind === 'disc') {
        want = Math.round(-dy / 34);
        mk = (d) => ({ t: 'turn', k: down!.i, d });
      } else if (fam === 'dial') {
        want = Math.round((dx - dy) / 26);
        mk = (d) => ({ t: 'turn', d });
      }
      if (!mk) return;
      while (down.steps < want) {
        down.steps++;
        this.act(mk(1));
      }
      while (down.steps > want) {
        down.steps--;
        this.act(mk(-1));
      }
    };
    const onUp = (e: PointerEvent) => {
      if (!down || e.pointerId !== down.id) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8 || down.steps !== 0;
      if (!moved && this.def.family === 'pins' && down.kind === 'pin') this.act({ t: 'lift', i: down.i });
      down = null;
    };
    const onWheel = (e: WheelEvent) => {
      if (this.def.family === 'disc') this.act({ t: 'turn', k: (this.state as DiscState).sel, d: e.deltaY < 0 ? 1 : -1 });
      else if (this.def.family === 'dial') this.act({ t: 'turn', d: e.deltaY < 0 ? 1 : -1 });
    };
    cv.addEventListener('pointerdown', onDown);
    cv.addEventListener('pointermove', onMove);
    cv.addEventListener('pointerup', onUp);
    cv.addEventListener('pointercancel', onUp);
    cv.addEventListener('wheel', onWheel, { passive: true });
    this.cleanup.push(() => {
      cv.removeEventListener('pointerdown', onDown);
      cv.removeEventListener('pointermove', onMove);
      cv.removeEventListener('pointerup', onUp);
      cv.removeEventListener('pointercancel', onUp);
      cv.removeEventListener('wheel', onWheel);
    });
  }

  /** Screen pixels per step for drags, measured from the camera. */
  private stepPx(kind: string): number {
    const st = this.app.stage;
    const fam = this.def.family;
    let a: THREE.Vector3;
    let b: THREE.Vector3;
    if (fam === 'wafer') {
      a = new THREE.Vector3(0, -2.5, 0);
      b = new THREE.Vector3(WAFER_P, -2.5, 0);
    } else if (fam === 'lever') {
      a = new THREE.Vector3(0, 0, 0);
      b = kind === 'lever' ? new THREE.Vector3(0, LEVER_C, 0) : new THREE.Vector3(LEVER_C, 0, 0);
    } else return 30;
    const pa = st.toScreen(a);
    const pb = st.toScreen(b);
    return Math.max(18, Math.hypot(pb.x - pa.x, pb.y - pa.y));
  }

  dispose() {
    clearTimeout(this.coachTimer);
    clearTimeout(this.hintTimer);
    clearTimeout(this.repeatTimer);
    clearInterval(this.repeatTimer);
    for (const c of this.cleanup) c();
    this.app.stage.setView(null);
  }
}

function colorName(hex: string): string {
  return (
    {
      '#e8a33a': 'gold',
      '#3f9be0': 'blue',
      '#e0574a': 'red',
      '#4fb866': 'green',
      '#e8584a': 'red',
      '#f2a33a': 'orange',
      '#e6cf3a': 'yellow',
      '#55b868': 'green',
      '#4a90e0': 'blue',
    } as Record<string, string>
  )[hex] ?? '';
}

function rakeIcon(prof: number[]): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  const w = prof.length * 14 + 10;
  svg.setAttribute('viewBox', `0 0 ${w} 40`);
  svg.setAttribute('width', String(w));
  svg.setAttribute('height', '30');
  let inner = `<rect x="0" y="32" width="${w}" height="6" rx="2" fill="currentColor"/>`;
  prof.forEach((t, j) => {
    for (let k = 0; k < t; k++) inner += `<rect x="${5 + j * 14}" y="${24 - k * 9}" width="10" height="7" rx="1.5" fill="currentColor"/>`;
  });
  svg.innerHTML = inner;
  return svg;
}

function keyLegend(def: MechDef): string {
  switch (def.family) {
    case 'pins':
      return `← → pick · ↑ lift · 1–${def.cuts.length} lift a pin · R release · H hint`;
    case 'wafer':
      return `${def.rakes.length > 1 ? `1–${def.rakes.length} rake · ` : ''}← → depth · Space rake · Z undo · H hint`;
    case 'lever':
      return `1–${def.windows.length} lever · ↑ ↓ lift · ← → bolt · Z undo · H hint`;
    case 'disc':
      return `← → or 1–${def.start.length} disc · ↑ ↓ turn · Z undo · H hint`;
    default:
      return '← → turn (hold to spin) · Z undo · H hint';
  }
}
