import type { Session } from './session';
import { EMPTY, FILLED } from '../board';
import { h, button } from '../ui/dom';
import { icon } from '../ui/icons';

interface Step {
  text: () => string;
  /** Hand drags along this segment of cells. */
  drag?: () => { from: [number, number]; to: [number, number] } | null;
  /** Hand taps this element or cell. */
  tap?: () => { el?: Element; cell?: [number, number] } | null;
  done: () => boolean;
  enter?: () => void;
}

/**
 * First puzzle only: a hand shows what to do, a one-line caption explains
 * it, and each step ends when the player has done it. Skippable at any time.
 */
export class Tutorial {
  readonly captionEl: HTMLElement;
  private textEl: HTMLElement;
  private hand: HTMLElement;
  private steps: Step[];
  private i = -1;
  private raf = 0;
  private t0 = performance.now();
  private hideTimer = 0;

  constructor(private s: Session) {
    const b = s.board;
    const touch = s.app.touch;
    const rowDone = (r: number) => b.rowDone[r] && b.cells.subarray(r * b.w, r * b.w + b.w).some((v) => v === 1);
    const colDone = (c: number) => b.colDone[c];
    const mid = Math.floor(b.w / 2);
    this.steps = [
      {
        text: () => `The 5 means five bricks in a row. ${touch ? 'Drag' : 'Click and drag'} across the top row.`,
        drag: () => ({ from: [0, 0], to: [0, b.w - 1] }),
        done: () => rowDone(0),
      },
      {
        text: () => 'Nice! The next row needs five too.',
        drag: () => ({ from: [1, 0], to: [1, b.w - 1] }),
        done: () => rowDone(1),
      },
      {
        text: () => 'Columns work the same way. Fill the rest of the middle one.',
        // Start below the bricks placed already: a drag that starts on a brick
        // removes bricks, so following the hand from the top would undo rows.
        drag: () => {
          let r = 0;
          while (r < b.h - 1 && b.get(r, mid) === FILLED) r++;
          return { from: [r, mid], to: [b.h - 1, mid] };
        },
        done: () => colDone(mid),
      },
      // X marks that lead somewhere: both ends of row 3 are ruled out by
      // finished columns, which leaves exactly three cells for its 3
      // (playtest round 4: teach X with a real deduction).
      {
        text: () =>
          s.mode === 'x'
            ? `Column 1 already has its 2 bricks, so the cell below them stays empty. ${touch ? 'Tap' : 'Click'} it.`
            : `Column 1 already has its 2 bricks, so the cell below them stays empty. Pick the X tool to mark it${touch ? '' : ' (or right-click it)'}.`,
        tap: () => (s.mode === 'x' ? { cell: [2, 0] } : { el: s.hud.x }),
        done: () => b.get(2, 0) === EMPTY,
      },
      {
        text: () =>
          s.mode === 'x'
            ? 'Column 5 is done too. Mark the other end of row 3.'
            : touch
              ? 'Column 5 is done too. Pick the X tool and mark the other end of row 3.'
              : 'Column 5 is done too. Right-click the other end of row 3 to mark it.',
        tap: () => (s.mode === 'x' || !touch ? { cell: [2, b.w - 1] } : { el: s.hud.x }),
        done: () => b.get(2, b.w - 1) === EMPTY,
      },
      {
        text: () => 'Row 3 needs 3, and only 3 cells are left. Bricks are back on: fill them!',
        enter: () => s.setMode('fill'),
        drag: () => ({ from: [2, 1], to: [2, b.w - 2] }),
        done: () => rowDone(2),
      },
      {
        text: () => 'Finish the picture! Numbers are runs of bricks, in order, with gaps between.',
        enter: () => {
          this.hideTimer = window.setTimeout(() => this.captionEl.classList.add('fade'), 9000);
        },
        done: () => false,
      },
    ];
    this.textEl = h('span.text', {}, '');
    this.captionEl = h(
      'div.coach',
      { role: 'status' },
      this.textEl,
      button('skip', 'Skip', () => this.skip()),
    );
    this.hand = h('div.hand', {}, icon('hand', 'hand-ic'));
    s.app.screenEl.append(this.captionEl, this.hand);
    this.check();
    this.loop();
  }

  check() {
    let changed = false;
    while (this.i < 0 || (this.i < this.steps.length - 1 && this.steps[this.i].done())) {
      this.i++;
      changed = true;
      this.steps[this.i].enter?.();
    }
    const step = this.steps[this.i];
    this.textEl.textContent = step.text();
    if (changed) {
      this.t0 = performance.now();
      this.captionEl.classList.remove('pop');
      void this.captionEl.offsetWidth;
      this.captionEl.classList.add('pop');
      if (this.i > 0) this.s.app.audio.play('hint', { gain: 0.8, rate: 1.2 });
    }
  }

  private skip() {
    this.s.app.progress.store.update((d) => {
      d.tutorialDone = true;
    });
    this.destroy();
    this.s.tutorial = null;
    this.s.layout();
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    const step = this.steps[this.i];
    const v = this.s.view;
    const busy = this.s.paused || this.s.app.modalOpen;
    let show = false;
    let x = 0;
    let y = 0;
    let press = 0;
    let alpha = 1;
    const k = ((performance.now() - this.t0) % 2000) / 2000;
    const drag = step?.drag?.();
    const tap = step?.tap?.();
    if (!busy && drag) {
      const a = v.cellCenter(drag.from[0], drag.from[1]);
      const b = v.cellCenter(drag.to[0], drag.to[1]);
      const m = Math.min(1, Math.max(0, (k - 0.15) / 0.55));
      const e = m < 0.5 ? 2 * m * m : 1 - Math.pow(-2 * m + 2, 2) / 2;
      x = a.x + (b.x - a.x) * e;
      y = a.y + (b.y - a.y) * e;
      press = k < 0.15 ? k / 0.15 : k < 0.75 ? 1 : Math.max(0, 1 - (k - 0.75) / 0.1);
      alpha = k > 0.85 ? Math.max(0, 1 - (k - 0.85) / 0.15) : 1;
      show = true;
    } else if (!busy && tap) {
      let p: { x: number; y: number } | null = null;
      if (tap.el) {
        const r = tap.el.getBoundingClientRect();
        if (r.width) p = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      } else if (tap.cell) p = v.cellCenter(tap.cell[0], tap.cell[1]);
      if (p) {
        x = p.x;
        y = p.y;
        press = Math.sin(Math.min(1, k * 2) * Math.PI);
        show = true;
      }
      // The text depends on the tool picked; keep it current.
      this.textEl.textContent = step.text();
    }
    this.hand.style.opacity = show ? String(alpha) : '0';
    if (show) {
      const sc = 1 - press * 0.14;
      this.hand.style.transform = `translate(${x}px, ${y}px) scale(${sc})`;
    }
  };

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.hideTimer);
    this.captionEl.remove();
    this.hand.remove();
  }
}
