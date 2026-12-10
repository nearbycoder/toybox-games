// One level: the bench, the program, the tray and the run controls.
import type { App } from '../app';
import { ALL, WORKSHOPS, buildLevel, parOf, type LevelDef, type Tool } from '../levels/levels';
import { run, initialState, parseProgram, formatProgram, countBricks, type Level, type Program, type RunResult, type TraceStep, type Op } from '../sim/sim';
import { Stage } from '../render/stage';
import { Editor, TOOL_INFO, type Refusal } from './editor';
import { toProgram, isRep, fromProgram, type PNode } from './program';
import { h, button, clear } from '../ui/dom';
import { icon } from '../ui/icons';

const SPEEDS = [1, 2, 4];
const HINT_COOLDOWN = 12;

type Phase = 'edit' | 'running' | 'done';

export class PlayScreen {
  readonly el: HTMLElement;
  readonly def: LevelDef;
  readonly level: Level;
  readonly stage: Stage;
  readonly editor: Editor;
  private phase: Phase = 'edit';
  private token = 0;
  private paused = false;
  private stepBudget = 0;
  private resume: (() => void) | null = null;
  private result: RunResult | null = null;
  private stepsShown = 0;
  private benchDirty = false;

  private stageBox: HTMLElement;
  private tipEl: HTMLElement;
  private hintEl: HTMLElement;
  private bubbleEl: HTMLElement;
  private stepChip: HTMLElement;
  private runBtn: HTMLButtonElement;
  private stepBtn: HTMLButtonElement;
  private speedBtn: HTMLButtonElement;
  private resetBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private clearBtn: HTMLButtonElement;
  private hintBtn: HTMLButtonElement;
  private handEl: HTMLElement;
  private bubbleTimer = 0;
  private hintShown = 0;
  private hintMatched = 0;
  private usedStep = false;
  private hintReadyAt = 0;
  private hintTimer = 0;
  private handTimer = 0;
  private sideEl: HTMLElement;

  constructor(
    private app: App,
    readonly index: number,
  ) {
    this.def = ALL[index];
    this.level = buildLevel(this.def);
    const ws = WORKSHOPS.findIndex((w) => w.levels.includes(this.def));
    const num = `${ws + 1}-${WORKSHOPS[ws].levels.indexOf(this.def) + 1}`;
    const best = app.progress.d.levels[this.def.id]?.stars ?? 0;

    // ----- top bar
    const levelsBtn = button('iconbtn', icon('grid'), () => this.app.showLevels(), { 'aria-label': 'All levels', title: 'Levels' });
    this.hintBtn = button('iconbtn hintbtn', [icon('hint'), h('span.ring')], () => this.hint(), { 'aria-label': 'Hint', title: 'Hint (?)' });
    const stars = h('span.beststars', { 'aria-label': `${best} of 3 stars` }, ...[0, 1, 2].map((i) => h('span', { class: i < best ? 'on' : '' }, icon('star'))));
    const bar = h(
      'header.bar',
      {},
      levelsBtn,
      h('div.ttl', {}, h('span.num', {}, num), h('span.name', {}, this.def.name)),
      stars,
      h('div.sp'),
      this.hintBtn,
      app.soundButton(),
    );

    // ----- stage
    this.stageBox = h('div.stagebox');
    this.stage = new Stage(this.stageBox);
    this.stage.sfx = (n, o) => this.app.audio.play(n, o);
    this.stage.bubble = (t, x, y, tone) => this.showBubble(t, x, y, tone);
    this.stage.speed = SPEEDS.includes(app.progress.d.speed) ? app.progress.d.speed : 1;
    this.stage.setLevel(this.level);
    this.tipEl = h('div.tip', {}, icon('hint'), h('span', {}, this.def.tip));
    this.hintEl = h('div.hintbar');
    this.bubbleEl = h('div.bubble', { role: 'status', 'aria-live': 'polite' });
    this.stepChip = h('div.stepchip');
    this.stageBox.append(this.tipEl, this.bubbleEl, this.stepChip);
    // keep the rail clear of the tip card (and the step chip, which sits at the same height)
    this.stage.insetTop = () => (this.tipEl.offsetHeight ? this.tipEl.offsetTop + this.tipEl.offsetHeight + 4 : 10);

    // ----- editor
    this.editor = new Editor(this.def.tools, this.def.fresh ?? [], {
      beforeEdit: () => this.beforeEdit(),
      changed: () => this.changed(),
      refused: (why) => this.refused(why),
      sfx: (n, o) => this.app.audio.play(n, o),
    });
    this.editor.touchMode = app.touch;
    const saved = app.progress.d.levels[this.def.id]?.prog ?? this.def.given ?? '';
    this.editor.model.load(saved);
    this.undoBtn = button('mini', [icon('undo'), h('span', {}, 'Undo')], () => this.editor.undo(), { title: 'Undo (Z)' });
    this.clearBtn = button('mini', [icon('trash'), h('span', {}, 'Clear')], () => this.editor.clearAll(), { title: 'Clear the program' });
    const par = parOf(this.def);
    const goal = h(
      'span.goal',
      { title: 'Stars: solve it, use at most this many commands, and finish in at most this many steps' },
      icon('star'),
      h('span', {}, `${par.bricks} commands · ${par.steps} steps`),
    );
    const head = h('div.proghead', {}, h('span.plabel', {}, 'Program'), this.editor.countEl, goal, h('div.sp'), this.undoBtn, this.clearBtn);

    // ----- controls
    this.runBtn = button('run', [icon('play'), h('span', {}, 'Run')], () => this.toggleRun(), { title: 'Run (Enter)' });
    this.stepBtn = button('ctl', [icon('step'), h('span', {}, 'Step')], () => this.step(), { title: 'One step at a time (N)' });
    this.speedBtn = button('ctl speed', [icon('speed'), h('span', {}, `${this.stage.speed}×`)], () => this.cycleSpeed(), { title: 'Speed (F)' });
    this.resetBtn = button('ctl', [icon('reset'), h('span', {}, 'Reset')], () => this.stop(), { title: 'Put the bricks back (Esc)' });
    const controls = h('div.controls', {}, this.runBtn, this.stepBtn, this.speedBtn, this.resetBtn);

    this.sideEl = h('div.side', {}, head, this.hintEl, this.editor.el, controls);
    this.handEl = h('div.hand', { 'aria-hidden': 'true' }, icon('hand'));
    this.el = h('div.screen.play', {}, bar, h('div.main', {}, this.stageBox, this.sideEl), this.handEl);

    app.progress.d.last = this.def.id;
    app.progress.save();
    this.editor.render();
    this.refreshButtons();
    this.handTimer = window.setInterval(() => this.placeHand(), 250);
  }

  destroy() {
    this.token++;
    this.stage.destroy();
    clearInterval(this.hintTimer);
    clearInterval(this.handTimer);
    clearTimeout(this.bubbleTimer);
  }

  relayout() {
    this.stage.resize();
    this.editor.render();
  }

  // ---------- editing ----------

  private beforeEdit() {
    if (this.phase === 'running') this.stop(false);
    else if (this.benchDirty) this.stop(false);
    this.hideBubble();
  }

  private changed() {
    this.app.progress.setProgram(this.def.id, this.editor.model.text);
    this.refreshButtons();
  }

  private refused(why: Refusal) {
    this.app.audio.play('nope');
    const c = this.stage.clawPos();
    if (why === 'full') this.showBubble('That’s 12 commands, the most a program can hold. Try a Repeat!', c.x, c.y, 'info');
    else this.showBubble('Repeats can only go two deep.', c.x, c.y, 'info');
  }

  private refreshButtons() {
    const running = this.phase === 'running';
    clear(this.runBtn);
    this.runBtn.append(...(running && !this.paused ? [icon('stop'), h('span', {}, 'Stop')] : [icon('play'), h('span', {}, running ? 'Go' : 'Run')]));
    this.runBtn.classList.toggle('stopping', running && !this.paused);
    this.resetBtn.disabled = !running && !this.benchDirty;
    this.undoBtn.disabled = !this.editor.model.canUndo;
    this.clearBtn.disabled = !this.editor.model.root.length;
    this.sideEl.classList.toggle('running', running);
  }

  // ---------- running ----------

  toggleRun() {
    if (this.phase === 'running') {
      if (this.paused) {
        this.paused = false;
        this.release();
        this.refreshButtons();
        return;
      }
      this.stop();
      return;
    }
    void this.start(false);
  }

  step() {
    this.usedStep = true;
    if (this.phase === 'running') {
      this.paused = true;
      this.stepBudget++;
      this.release();
      this.refreshButtons();
      return;
    }
    void this.start(true);
  }

  private release() {
    const r = this.resume;
    this.resume = null;
    r?.();
  }

  cycleSpeed() {
    const i = SPEEDS.indexOf(this.stage.speed);
    const s = SPEEDS[(i + 1) % SPEEDS.length];
    this.stage.speed = s;
    this.app.progress.d.speed = s;
    this.app.progress.save();
    clear(this.speedBtn);
    this.speedBtn.append(icon('speed'), h('span', {}, `${s}×`));
  }

  /** Stop the run and put the bench back to the start. */
  stop(sound = true) {
    const wasRunning = this.phase === 'running';
    this.token++;
    this.resume = null;
    this.paused = false;
    this.stepBudget = 0;
    this.phase = 'edit';
    if (sound && (wasRunning || this.benchDirty)) this.app.audio.play(wasRunning ? 'halt' : 'rewind');
    this.benchDirty = false;
    this.stage.resetTo(initialState(this.level), true);
    this.editor.highlight(null);
    this.stepChip.classList.remove('on');
    this.hideBubble();
    this.refreshButtons();
  }

  private async start(stepMode: boolean) {
    const prog = toProgram(this.editor.model.root);
    if (!prog.length) {
      const c = this.stage.clawPos();
      this.showBubble('Add some commands to the program first.', c.x, c.y, 'info');
      this.app.audio.play('nope');
      return;
    }
    this.hideBubble();
    this.editor.model.select(null);
    this.editor.render();
    const res = run(this.level, prog);
    this.result = res;
    const token = ++this.token;
    this.phase = 'running';
    this.paused = stepMode;
    this.stepBudget = stepMode ? 1 : 0;
    this.benchDirty = true;
    this.tipEl.classList.add('gone');
    this.app.audio.play('run');
    this.stage.resetTo(initialState(this.level), true);
    this.stepsShown = 0;
    this.stepChip.textContent = 'Step 0';
    this.stepChip.classList.add('on');
    this.refreshButtons();
    for (let i = 0; i < res.steps.length; i++) {
      if (token !== this.token) return;
      if (this.paused) {
        if (this.stepBudget > 0) this.stepBudget--;
        else {
          await new Promise<void>((r) => (this.resume = r));
          if (token !== this.token) return;
          if (this.paused && this.stepBudget > 0) this.stepBudget--;
        }
      }
      const st = res.steps[i];
      const before = i === 0 ? initialState(this.level) : res.steps[i - 1].after;
      this.editor.highlight(st, st.ev.k === 'err');
      this.stepsShown = i + 1;
      this.stepChip.textContent = `Step ${this.stepsShown}`;
      await this.stage.play(st, before);
      if (token !== this.token) return;
    }
    if (token !== this.token) return;
    this.finish(res, token);
  }

  private finish(res: RunResult, token: number) {
    this.phase = 'done';
    this.paused = false;
    this.refreshButtons();
    const last: TraceStep | undefined = res.steps[res.steps.length - 1];
    if (res.outcome === 'solved') {
      this.editor.highlight(null);
      this.stage.confetti();
      this.app.audio.play('solved');
      const bricks = countBricks(toProgram(this.editor.model.root));
      const steps = res.steps.length;
      const rec = this.app.progress.record(this.def, bricks, steps);
      this.stepChip.textContent = `Done in ${steps} steps`;
      window.setTimeout(() => {
        if (token === this.token) this.showWin(bricks, steps, rec.stars, rec.par);
      }, 900);
      return;
    }
    if (res.outcome === 'error') {
      if (last) this.editor.highlight(last, true);
      return;
    }
    this.editor.highlight(null);
    this.stage.showWrong();
    this.app.audio.play('invalid');
    const m = this.stage.matTop();
    const msg =
      res.outcome === 'limit'
        ? 'That program ran for far too long.'
        : 'Not quite! The red outlines show what’s different.';
    this.showBubble(msg, m.x, m.y, 'err');
  }

  // ---------- bubbles, tips, hints ----------

  private showBubble(text: string | null, x: number, y: number, tone: 'err' | 'info' | 'ok') {
    clearTimeout(this.bubbleTimer);
    if (!text) return this.hideBubble();
    const b = this.bubbleEl;
    b.textContent = text;
    b.className = `bubble on ${tone}`;
    const box = this.stageBox.getBoundingClientRect();
    const bw = Math.min(260, box.width - 16);
    b.style.maxWidth = `${bw}px`;
    const left = Math.max(8 + bw / 2, Math.min(box.width - 8 - bw / 2, x));
    b.style.left = `${left}px`;
    b.style.top = `${Math.max(64, y - 8)}px`;
    b.style.setProperty('--tail', `${x - left}px`);
    this.bubbleTimer = window.setTimeout(() => this.hideBubble(), tone === 'err' ? 6000 : 3800);
  }

  private hideBubble() {
    this.bubbleEl.classList.remove('on');
  }

  hint() {
    const sol = fromProgram(parseProgram(this.def.sol));
    const total = countBricks(parseProgram(this.def.sol));
    this.tipEl.classList.remove('gone');
    const now = performance.now() / 1000;
    if (now < this.hintReadyAt) {
      this.app.audio.play('nope');
      return;
    }
    this.hintMatched = matchedBricks(toProgram(this.editor.model.root), parseProgram(this.def.sol));
    if (this.hintShown >= total && this.hintMatched >= total) return;
    this.hintShown = Math.min(total, Math.max(this.hintShown + 1, this.hintMatched + 1));
    this.app.audio.play('hint');
    this.renderHint(sol, total);
    this.hintReadyAt = now + HINT_COOLDOWN;
    this.hintBtn.classList.add('cooling');
    this.hintBtn.style.setProperty('--p', '0');
    clearInterval(this.hintTimer);
    this.hintTimer = window.setInterval(() => {
      const t = performance.now() / 1000;
      const p = Math.min(1, 1 - (this.hintReadyAt - t) / HINT_COOLDOWN);
      this.hintBtn.style.setProperty('--p', String(p));
      if (p >= 1) {
        clearInterval(this.hintTimer);
        this.hintBtn.classList.remove('cooling');
      }
    }, 100);
  }

  private renderHint(sol: PNode[], total: number) {
    clear(this.hintEl);
    let left = this.hintShown;
    let k = 0;
    const out: HTMLElement[] = [];
    // bricks the player already has right are shown faded; the new one pops
    const tone = () => (k < this.hintMatched ? ' have' : k === this.hintShown - 1 ? ' fresh' : '');
    const walk = (list: PNode[]) => {
      for (const n of list) {
        if (left <= 0) return;
        left--;
        const t = tone();
        k++;
        if (isRep(n)) {
          out.push(h('span.hb.c-rep', { class: t }, icon('rep'), h('b', {}, `×${n.rep}`)), h('span.hbr', {}, '('));
          walk(n.body);
          if (left > 0 || n.body.length === 0) out.push(h('span.hbr', {}, ')'));
        } else {
          const info = TOOL_INFO[n.op as Op];
          out.push(h('span.hb', { class: info.cls + t, title: info.label }, icon(info.icon)));
        }
      }
    };
    walk(sol);
    const more = total - this.hintShown;
    this.hintEl.append(h('span.hlabel', {}, 'Hint:'), ...out);
    if (more > 0) this.hintEl.append(h('span.hmore', {}, `+${more} more`));
    this.hintEl.classList.add('on');
  }

  // ---------- the guiding hand on the first levels ----------

  private placeHand() {
    const hand = this.handEl;
    let target: HTMLElement | null = null;
    if (!this.app.progress.solved(this.def.id) && !this.app.modalOpen && this.phase !== 'running') {
      const txt = this.editor.model.text;
      if (this.def.id === 'first-brick') {
        const order: Tool[] = ['G', 'R', 'D'];
        const seq = txt ? txt.split(' ') : [];
        if (txt === 'G R D') target = this.phase === 'edit' ? this.runBtn : null;
        else if (seq.length < 3 && seq.every((s, i) => s === order[i])) target = this.editor.palEl.querySelector(`[data-tool="${order[seq.length]}"]`);
      } else if (this.def.id === 'loop-it' && !txt) {
        target = this.editor.palEl.querySelector('[data-tool="rep"]');
      } else if (this.def.given && !this.usedStep && this.phase === 'edit' && txt === formatProgram(parseProgram(this.def.given))) {
        target = this.stepBtn;
      }
    }
    if (!target) {
      hand.classList.remove('on');
      return;
    }
    const r = target.getBoundingClientRect();
    const root = this.el.getBoundingClientRect();
    hand.style.left = `${r.left - root.left + r.width * 0.55}px`;
    hand.style.top = `${r.top - root.top + r.height * 0.55}px`;
    hand.classList.add('on');
  }

  // ---------- win ----------

  private showWin(bricks: number, steps: number, stars: number, par: { bricks: number; steps: number }) {
    const next = this.index + 1 < ALL.length ? this.index + 1 : -1;
    const row = (ok: boolean, label: string, val: string) => h('div.wrow', { class: ok ? 'ok' : '' }, h('span.wic', {}, icon(ok ? 'check' : 'star')), h('span.wl', {}, label), h('span.wv', {}, val));
    const beat = bricks < par.bricks || steps < par.steps;
    const starEls = [0, 1, 2].map(() => h('span.wstar', {}, icon('star')));
    const tips: string[] = [];
    if (bricks > par.bricks) tips.push(`Can you do it with ${par.bricks} commands?`);
    else if (steps > par.steps) tips.push(`Can the arm finish in ${par.steps} steps?`);
    const card = h(
      'div.card.win',
      { role: 'dialog', 'aria-label': 'Model complete' },
      h('h2', {}, 'Model complete!'),
      h('div.wstars', {}, ...starEls),
      row(true, 'Built the blueprint', ''),
      row(bricks <= par.bricks, 'Commands', `${bricks} / ${par.bricks}`),
      row(steps <= par.steps, 'Steps', `${steps} / ${par.steps}`),
      beat ? h('p.beat', {}, 'Better than the blueprint’s own program!') : tips.length ? h('p.wtip', {}, tips[0]) : null,
      h(
        'div.wbtns',
        {},
        button('secondary', [icon('undo'), 'Tweak it'], () => {
          this.app.closeModal();
        }),
        next >= 0
          ? button('primary', ['Next level', icon('next')], () => this.app.play(next), { autofocus: true })
          : button('primary', [icon('grid'), 'All levels'], () => this.app.showLevels()),
      ),
    );
    this.app.modal(card);
    starEls.forEach((s, i) => {
      if (i >= stars) return;
      window.setTimeout(() => {
        s.classList.add('on');
        this.app.audio.play('star', { rate: 1 + i * 0.12 });
      }, 250 + i * 280);
    });
  }

  // ---------- keys ----------

  onKey(e: KeyboardEvent): boolean {
    const k = e.key;
    const ed = this.editor;
    if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
      ed.undo();
      return true;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (k === 'Enter' || k === ' ') {
      this.toggleRun();
      return true;
    }
    if (k === 'Escape') {
      if (this.phase === 'running' || this.benchDirty) this.stop();
      else if (ed.model.selected != null) {
        ed.model.select(null);
        ed.render();
      }
      return true;
    }
    if (k === 'ArrowLeft' || k === 'ArrowRight') {
      const dir = k === 'ArrowLeft' ? -1 : 1;
      if (e.shiftKey) {
        if (ed.model.selected == null) ed.toggleSelectBeforeCaret();
        ed.shiftSel(dir);
      } else ed.moveCaret(dir);
      return true;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown') {
      ed.toggleSelectBeforeCaret();
      return true;
    }
    if (k === 'Backspace' || k === 'Delete') {
      ed.backspace();
      return true;
    }
    if (k === '+' || k === '=') return ed.bumpRepeat(1);
    if (k === '-' || k === '_') return ed.bumpRepeat(-1);
    if (/^[2-9]$/.test(k)) return ed.setRepeatCount(Number(k));
    if (k === '?' || k === '/') {
      this.hint();
      return true;
    }
    const up = k.toUpperCase();
    if (up === 'N' || k === '.') {
      this.step();
      return true;
    }
    if (up === 'F') {
      this.cycleSpeed();
      return true;
    }
    if (up === 'Z') {
      ed.undo();
      return true;
    }
    for (const t of this.def.tools) {
      if (TOOL_INFO[t].key === up) {
        ed.add(t);
        return true;
      }
    }
    return false;
  }
}

/** How many bricks at the start of the player's program match the stored solution. */
function matchedBricks(mine: Program, sol: Program): number {
  const flat = (p: Program, out: string[] = []) => {
    for (const nd of p) {
      if ('op' in nd) out.push(nd.op);
      else {
        out.push(`${nd.rep}(`);
        flat(nd.body, out);
        out.push(')');
      }
    }
    return out;
  };
  const a = flat(mine);
  const b = flat(sol);
  let n = 0;
  for (let i = 0; i < Math.min(a.length, b.length) && a[i] === b[i]; i++) if (b[i] !== ')') n++;
  return n;
}
