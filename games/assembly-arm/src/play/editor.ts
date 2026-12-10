// The program strip and the brick tray. Tap a tray brick to snap it in at the
// caret; tap a program brick to select it (move it, remove it, set a repeat's
// count); or drag bricks around. Keyboard: letters add bricks, arrows move the
// caret, Shift+arrows move the selected brick, Backspace removes.
import { ProgramModel, isRep, type PNode, type Slot } from './program';
import { h, clear } from '../ui/dom';
import { icon } from '../ui/icons';
import { MAX_BRICKS, type Op, type TraceStep } from '../sim/sim';
import type { Tool } from '../levels/levels';

export const TOOL_INFO: Record<Tool, { label: string; icon: string; key: string; cls: string; title: string }> = {
  G: { label: 'Grab', icon: 'cmdG', key: 'G', cls: 'c-grab', title: 'Grab: pick up the top brick below the claw' },
  D: { label: 'Drop', icon: 'cmdD', key: 'D', cls: 'c-drop', title: 'Drop: put the brick down here' },
  L: { label: 'Left', icon: 'cmdL', key: 'L', cls: 'c-move', title: 'Left: move one step left' },
  R: { label: 'Right', icon: 'cmdR', key: 'R', cls: 'c-move', title: 'Right: move one step right' },
  T: { label: 'Turn', icon: 'cmdT', key: 'T', cls: 'c-turn', title: 'Turn: stand a long brick up, or lay it down' },
  H: { label: 'Home', icon: 'cmdH', key: 'H', cls: 'c-glide', title: 'Home: glide all the way left' },
  E: { label: 'End', icon: 'cmdE', key: 'E', cls: 'c-glide', title: 'End: glide all the way right' },
  S: { label: 'Seek', icon: 'cmdS', key: 'S', cls: 'c-seek', title: 'Seek: glide right to the next brick, or to the same colour as the one held' },
  rep: { label: 'Repeat', icon: 'rep', key: 'P', cls: 'c-rep', title: 'Repeat: do the bricks inside several times' },
};

export type Refusal = 'full' | 'deep';

export interface EditorHooks {
  /** Called before any edit; may stop a run. */
  beforeEdit(): void;
  /** Called after the program changed. */
  changed(): void;
  refused(why: Refusal): void;
  sfx(name: string, opts?: { rate?: number; gain?: number }): void;
}

const DRAG_PX = 8;

export class Editor {
  readonly el: HTMLElement;
  readonly progEl: HTMLElement;
  readonly palEl: HTMLElement;
  readonly countEl: HTMLElement;
  private toolsEl: HTMLElement;
  private wrap: HTMLElement;
  readonly model = new ProgramModel();
  private freshId: number | null = null;
  private flyFrom: DOMRect | null = null;
  private nowId: number | null = null;
  private badId: number | null = null;
  private passes = new Map<number, string>();
  private drag: {
    pointer: number;
    x0: number;
    y0: number;
    src: { tool: Tool } | { id: number };
    started: boolean;
    ghost?: HTMLElement;
    slot?: Slot | null;
    srcEl: HTMLElement;
    trash?: boolean;
  } | null = null;
  private suppressClick = false;
  touchMode = false;

  constructor(
    private tools: Tool[],
    private fresh: Tool[],
    private hooks: EditorHooks,
  ) {
    this.countEl = h('span.count');
    this.progEl = h('div.prog', { role: 'list', 'aria-label': 'Program' });
    this.toolsEl = h('div.seltools');
    this.wrap = h('div.progwrap', {}, this.progEl, this.toolsEl);
    this.palEl = h('div.tray', { role: 'toolbar', 'aria-label': 'Command bricks' });
    this.el = h('div.editor', {}, this.wrap, this.palEl);
    this.progEl.addEventListener('click', (e) => this.onBackgroundClick(e));
    // Mouse and touch presses drop focus, so Enter and Space go back to Run.
    this.el.addEventListener('click', (e) => e.detail > 0 && (document.activeElement as HTMLElement | null)?.blur?.(), true);
    this.buildTray();
  }

  // ---------- tray ----------

  private buildTray() {
    clear(this.palEl);
    for (const t of this.tools) {
      const info = TOOL_INFO[t];
      const b = h(
        'button.pal',
        { type: 'button', class: info.cls, title: info.title, 'aria-label': info.label, 'data-tool': t },
        h('span.studs'),
        icon(info.icon),
        h('span.lbl', {}, info.label),
        h('kbd.key', {}, info.key),
        this.fresh.includes(t) ? h('span.new', {}, 'New!') : null,
      );
      b.addEventListener('click', (e) => {
        if (this.suppressClick) return;
        e.stopPropagation();
        this.flyFrom = b.getBoundingClientRect();
        this.add(t);
      });
      this.dragSource(b, { tool: t });
      this.palEl.append(b);
    }
  }

  /** Press a tray brick: add it at the caret. */
  add(t: Tool) {
    this.hooks.beforeEdit();
    const r = this.model.insert(t as Op | 'rep');
    if (r === 'full' || r === 'deep') {
      this.flyFrom = null;
      this.hooks.refused(r);
      this.shakeTray(t);
      return;
    }
    this.freshId = r.id;
    this.hooks.sfx('snap', { rate: 0.95 + Math.random() * 0.1 });
    this.after();
  }

  private shakeTray(t: Tool) {
    const b = this.palEl.querySelector(`[data-tool="${t}"]`);
    b?.classList.remove('shake');
    void (b as HTMLElement | null)?.offsetWidth;
    b?.classList.add('shake');
  }

  // ---------- rendering ----------

  private after() {
    this.render();
    this.hooks.changed();
  }

  render() {
    clear(this.progEl);
    const m = this.model;
    const rows: HTMLElement[] = [];
    const slotEl = (s: Slot, depth: number) => {
      const on = m.caret.parent === s.parent && m.caret.index === s.index;
      const el = h('span.slot', { 'data-p': s.parent, 'data-i': s.index });
      if (on) el.classList.add('caret');
      plates(el, depth);
      rows.push(el);
    };
    const plates = (el: HTMLElement, depth: number, mark?: 'start' | 'end') => {
      for (let k = 1; k <= depth; k++) {
        const p = h('i.plate', { class: `p${k}` });
        if (mark && k === depth) p.classList.add(mark);
        el.prepend(p);
      }
      el.style.setProperty('--d', String(depth));
    };
    const walk = (list: PNode[], parent: number, depth: number) => {
      for (let i = 0; i <= list.length; i++) {
        slotEl({ parent, index: i }, depth);
        if (i === list.length) break;
        const n = list[i];
        if (isRep(n)) {
          const head = this.tok(n, depth + 1);
          plates(head, depth + 1, 'start');
          rows.push(head);
          if (!n.body.length) {
            slotEl({ parent: n.id, index: 0 }, depth + 1);
            const hole = h('div.cell.hole', {}, h('button.tok.holetok', { type: 'button', 'aria-label': 'Empty repeat: add bricks here' }, icon('plus')));
            plates(hole, depth + 1);
            hole.addEventListener('click', (e) => {
              e.stopPropagation();
              m.caret = { parent: n.id, index: 0 };
              m.selected = null;
              this.hooks.sfx('select');
              this.render();
            });
            rows.push(hole);
          } else walk(n.body, n.id, depth + 1);
          const cap = h('div.cell.cap', { 'data-for': n.id }, h('button.capbtn', { type: 'button', 'aria-label': 'End of repeat' }));
          plates(cap, depth + 1, 'end');
          cap.addEventListener('click', (e) => {
            e.stopPropagation();
            const f = m.find(n.id);
            if (f) m.caret = { parent: f.parent, index: f.index + 1 };
            m.selected = null;
            this.hooks.sfx('select');
            this.render();
          });
          // keep the end cap on the same row as the last brick inside the repeat
          const tail: HTMLElement[] = [];
          while (rows.length && rows[rows.length - 1].classList.contains('slot')) tail.unshift(rows.pop()!);
          const keep = h('span.keep');
          const last = rows.pop();
          if (last) keep.append(last);
          keep.append(...tail, cap);
          rows.push(keep);
        } else {
          const c = this.tok(n, depth);
          plates(c, depth);
          rows.push(c);
        }
      }
    };
    walk(m.root, 0, 0);
    if (!m.root.length) {
      rows.push(h('span.empty', {}, this.touchMode ? 'Tap the bricks below to build a program.' : 'Click the bricks below (or type their letters) to build a program.'));
    }
    this.progEl.append(...rows);
    const n = m.count;
    this.countEl.textContent = `${n}/${MAX_BRICKS}`;
    this.countEl.classList.toggle('warn', n >= MAX_BRICKS - 1);
    this.countEl.classList.toggle('full', n >= MAX_BRICKS);
    this.placeTools();
    this.animateFresh();
  }

  private tok(n: PNode, depth: number): HTMLElement {
    const m = this.model;
    const info = TOOL_INFO[isRep(n) ? 'rep' : n.op];
    const btn = h('button.tok', { type: 'button', class: info.cls, 'aria-label': isRep(n) ? `Repeat ${n.rep} times` : info.label, 'data-id': n.id }, h('span.studs'), icon(info.icon));
    if (isRep(n)) {
      btn.append(h('b.times', {}, `×${n.rep}`));
      const pass = this.passes.get(n.id);
      if (pass) btn.append(h('span.pass', {}, pass));
    }
    const cell = h('div.cell', { 'data-id': n.id, role: 'listitem' }, btn);
    if (isRep(n)) cell.classList.add('head');
    if (m.selected === n.id) cell.classList.add('sel');
    if (this.nowId === n.id) cell.classList.add('now');
    if (this.badId === n.id) cell.classList.add('bad');
    if (this.freshId === n.id) cell.classList.add('fresh');
    void depth;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.suppressClick) return;
      this.hooks.beforeEdit();
      if (m.selected === n.id) m.select(null);
      else m.select(n.id);
      this.hooks.sfx('select');
      this.render();
    });
    this.dragSource(btn, { id: n.id });
    return cell;
  }

  private animateFresh() {
    const id = this.freshId;
    this.freshId = null;
    const from = this.flyFrom;
    this.flyFrom = null;
    if (id == null) return;
    const cell = this.progEl.querySelector(`.cell[data-id="${id}"]`) as HTMLElement | null;
    const tok = cell?.querySelector('.tok') as HTMLElement | null;
    if (!cell || !tok) return;
    if (from && tok.animate) {
      const to = tok.getBoundingClientRect();
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      tok.animate(
        [
          { transform: `translate(${dx}px, ${dy}px) scale(1.08)`, offset: 0 },
          { transform: 'translate(0, -6px) scale(1.06)', offset: 0.75 },
          { transform: 'translate(0, 1px) scale(0.98)', offset: 0.9 },
          { transform: 'none', offset: 1 },
        ],
        { duration: 240, easing: 'cubic-bezier(.3,.7,.4,1)' },
      );
    }
  }

  /** Floating move/remove/count toolbar above the selected brick. */
  private placeTools() {
    const m = this.model;
    const t = this.toolsEl;
    clear(t);
    t.classList.remove('on');
    if (m.selected == null) return;
    const f = m.find(m.selected);
    if (!f) return;
    const n = f.node;
    const id = n.id;
    const btn = (ic: string, label: string, fn: () => void, cls = '') =>
      h('button.st', { type: 'button', 'aria-label': label, title: label, class: cls, onclick: (e: Event) => (e.stopPropagation(), fn()) }, icon(ic));
    t.append(btn('left', 'Move earlier (Shift+←)', () => this.shiftSel(-1)));
    if (isRep(n)) {
      t.append(
        btn('minus', 'Fewer times (−)', () => this.bumpRepeat(-1)),
        h('span.stcount', {}, `×${n.rep}`),
        btn('plus', 'More times (+)', () => this.bumpRepeat(1)),
      );
    }
    t.append(btn('trash', 'Remove (Backspace)', () => this.removeSel(), 'del'), btn('right', 'Move later (Shift+→)', () => this.shiftSel(1)));
    const cell = this.progEl.querySelector(`.cell[data-id="${id}"] .tok`) as HTMLElement | null;
    if (!cell) return;
    t.classList.add('on');
    const wr = this.wrap.getBoundingClientRect();
    const cr = cell.getBoundingClientRect();
    const tw = t.offsetWidth;
    const th = t.offsetHeight;
    let left = cr.left - wr.left + cr.width / 2 - tw / 2;
    left = Math.max(2, Math.min(wr.width - tw - 2, left));
    let top = cr.top - wr.top - th - 6;
    if (top < -4) top = cr.bottom - wr.top + 6;
    t.style.left = `${left}px`;
    t.style.top = `${top}px`;
  }

  shiftSel(dir: -1 | 1) {
    const m = this.model;
    if (m.selected == null) return;
    this.hooks.beforeEdit();
    if (m.shift(m.selected, dir)) {
      this.hooks.sfx('snap', { rate: 1.15, gain: 0.7 });
      this.after();
    } else this.hooks.sfx('nope');
  }

  removeSel() {
    const m = this.model;
    if (m.selected == null) return;
    this.hooks.beforeEdit();
    this.poof(m.selected);
    m.remove(m.selected);
    this.hooks.sfx('pop');
    this.after();
  }

  bumpRepeat(d: number) {
    const r = this.model.activeRepeat();
    if (!r) return false;
    this.hooks.beforeEdit();
    if (this.model.setRepeat(r.id, r.rep + d)) {
      this.hooks.sfx('select', { rate: 1 + (r.rep - 2) * 0.06 });
      this.after();
    } else this.hooks.sfx('nope');
    return true;
  }

  setRepeatCount(n: number) {
    const r = this.model.activeRepeat();
    if (!r) return false;
    this.hooks.beforeEdit();
    if (this.model.setRepeat(r.id, n)) {
      this.hooks.sfx('select');
      this.after();
    }
    return true;
  }

  backspace() {
    this.hooks.beforeEdit();
    const m = this.model;
    if (m.selected != null) return this.removeSel();
    const before = m.beforeCaret();
    if (before) this.poof(before.id);
    if (m.backspace() != null) {
      this.hooks.sfx('pop');
      this.after();
    }
  }

  moveCaret(dir: -1 | 1) {
    this.model.moveCaret(dir);
    this.render();
  }

  /** Keyboard: select the brick before the caret, or clear the selection. */
  toggleSelectBeforeCaret() {
    const m = this.model;
    if (m.selected != null) m.select(null);
    else {
      const b = m.beforeCaret();
      if (b) m.select(b.id);
    }
    this.render();
  }

  undo() {
    this.hooks.beforeEdit();
    if (this.model.undo()) {
      this.hooks.sfx('pop', { rate: 1.2 });
      this.after();
    } else this.hooks.sfx('nope');
  }

  clearAll() {
    this.hooks.beforeEdit();
    if (!this.model.root.length) return;
    this.model.clear();
    this.hooks.sfx('pop', { rate: 0.8 });
    this.after();
  }

  private poof(id: number) {
    const tok = this.progEl.querySelector(`.cell[data-id="${id}"] .tok`) as HTMLElement | null;
    if (!tok) return;
    const r = tok.getBoundingClientRect();
    const g = tok.cloneNode(true) as HTMLElement;
    g.classList.add('poof');
    Object.assign(g.style, { position: 'fixed', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: '0', zIndex: '60', pointerEvents: 'none' });
    document.body.append(g);
    const a = g.animate?.(
      [
        { transform: 'none', opacity: 1 },
        { transform: 'translateY(-14px) rotate(-12deg) scale(.7)', opacity: 0 },
      ],
      { duration: 220, easing: 'ease-in' },
    );
    if (a) a.onfinish = () => g.remove();
    else g.remove();
  }

  // ---------- run highlighting ----------

  private nodeAt(path: number[]): PNode | null {
    let list = this.model.root;
    let n: PNode | null = null;
    for (const i of path) {
      n = list[i] ?? null;
      if (!n) return null;
      list = isRep(n) ? n.body : [];
    }
    return n;
  }

  /** Light up the running brick and show each repeat's pass number. */
  highlight(st: TraceStep | null, bad = false) {
    const prevNow = this.nowId;
    this.nowId = null;
    this.badId = null;
    this.passes.clear();
    if (st) {
      const n = this.nodeAt(st.path);
      if (n) {
        if (bad) this.badId = n.id;
        else this.nowId = n.id;
      }
      for (const l of st.loops) {
        const r = this.nodeAt(l.path);
        if (r) this.passes.set(r.id, `${l.i + 1}/${l.n}`);
      }
    }
    // cheap update without rebuilding
    this.progEl.querySelectorAll('.cell.now, .cell.bad').forEach((c) => c.classList.remove('now', 'bad'));
    this.progEl.querySelectorAll('.pass').forEach((p) => p.remove());
    if (this.nowId != null) this.progEl.querySelector(`.cell[data-id="${this.nowId}"]`)?.classList.add('now');
    if (this.badId != null) this.progEl.querySelector(`.cell[data-id="${this.badId}"]`)?.classList.add('bad');
    for (const [id, txt] of this.passes) {
      const tok = this.progEl.querySelector(`.cell[data-id="${id}"] .tok`);
      tok?.append(h('span.pass', {}, txt));
    }
    if (this.nowId != null && this.nowId !== prevNow) {
      const el = this.progEl.querySelector(`.cell[data-id="${this.nowId}"]`) as HTMLElement | null;
      el?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }
  }

  // ---------- caret by tapping the background ----------

  private nearestSlot(x: number, y: number): Slot | null {
    let best: Slot | null = null;
    let bd = Infinity;
    this.progEl.querySelectorAll('.slot').forEach((el) => {
      const r = (el as HTMLElement).getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const d = Math.abs(cx - x) + Math.abs(cy - y) * 2.5;
      if (d < bd) {
        bd = d;
        best = { parent: Number((el as HTMLElement).dataset.p), index: Number((el as HTMLElement).dataset.i) };
      }
    });
    return best;
  }

  private onBackgroundClick(e: MouseEvent) {
    if (this.suppressClick) return;
    const s = this.nearestSlot(e.clientX, e.clientY);
    if (!s) return;
    this.hooks.beforeEdit();
    this.model.caret = s;
    this.model.selected = null;
    this.render();
  }

  // ---------- drag and drop ----------

  private dragSource(el: HTMLElement, src: { tool: Tool } | { id: number }) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.drag) return;
      this.drag = { pointer: e.pointerId, x0: e.clientX, y0: e.clientY, src, started: false, srcEl: el };
    });
    el.addEventListener('pointermove', (e) => this.dragMove(e));
    el.addEventListener('pointerup', (e) => this.dragEnd(e, false));
    el.addEventListener('pointercancel', (e) => this.dragEnd(e, true));
  }

  private dragMove(e: PointerEvent) {
    const d = this.drag;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.started) {
      if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < DRAG_PX) return;
      d.started = true;
      try {
        d.srcEl.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.hooks.beforeEdit();
      const r = d.srcEl.getBoundingClientRect();
      const g = d.srcEl.cloneNode(true) as HTMLElement;
      g.classList.add('dragghost');
      g.querySelector('.lbl')?.remove();
      g.querySelector('.key')?.remove();
      g.querySelector('.new')?.remove();
      Object.assign(g.style, { position: 'fixed', left: '0', top: '0', width: `${Math.min(r.width, 60)}px`, height: `${Math.min(r.height, 60)}px`, zIndex: '70', pointerEvents: 'none' });
      document.body.append(g);
      d.ghost = g;
      if ('id' in d.src) d.srcEl.closest('.cell')?.classList.add('lifted');
      this.hooks.sfx('select');
    }
    const g = d.ghost!;
    g.style.transform = `translate(${e.clientX - 26}px, ${e.clientY - 30}px) rotate(-4deg)`;
    const pr = this.wrap.getBoundingClientRect();
    const inside = e.clientX > pr.left - 30 && e.clientX < pr.right + 30 && e.clientY > pr.top - 40 && e.clientY < pr.bottom + 30;
    this.progEl.querySelectorAll('.slot.drop').forEach((s) => s.classList.remove('drop'));
    d.slot = inside ? this.nearestSlot(e.clientX, e.clientY) : null;
    d.trash = !inside && 'id' in d.src;
    g.classList.toggle('trash', !!d.trash);
    if (d.slot) {
      this.progEl.querySelector(`.slot[data-p="${d.slot.parent}"][data-i="${d.slot.index}"]`)?.classList.add('drop');
    }
  }

  private dragEnd(e: PointerEvent, cancel: boolean) {
    const d = this.drag;
    if (!d || d.pointer !== e.pointerId) return;
    this.drag = null;
    if (!d.started) return; // a plain tap: the click handler does it
    this.suppressClick = true;
    setTimeout(() => (this.suppressClick = false), 0);
    d.ghost?.remove();
    this.progEl.querySelectorAll('.lifted').forEach((c) => c.classList.remove('lifted'));
    if (cancel) {
      this.render();
      return;
    }
    const m = this.model;
    if ('tool' in d.src) {
      if (!d.slot) return this.render();
      const r = m.insertAt(d.src.tool as Op | 'rep', d.slot);
      if (r === 'full' || r === 'deep') {
        this.hooks.refused(r);
        return this.render();
      }
      this.freshId = r.id;
      this.hooks.sfx('snap');
      this.after();
      return;
    }
    const id = d.src.id;
    if (d.trash) {
      m.remove(id);
      this.hooks.sfx('pop');
      this.after();
      return;
    }
    if (d.slot && m.moveTo(id, d.slot)) {
      this.freshId = id;
      this.hooks.sfx('snap', { rate: 1.1 });
      this.after();
    } else this.render();
  }
}
