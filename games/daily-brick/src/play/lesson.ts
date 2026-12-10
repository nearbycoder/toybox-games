// The 3×3 lesson: five short steps with a pointing hand. Input stays free;
// a step is done when its condition holds, so any order still works.
import type { Session } from './session';
import type { Side } from '../logic/towers';
import { h, button } from '../ui/dom';
import { icon } from '../ui/icons';
import { today } from '../catalog';

interface LessonStep {
  text: (touch: boolean) => string;
  /** Cells to place, in order, with their heights. */
  cells?: [number, number][];
  clue?: { side: Side; index: number };
  /** What the sight line shows, once the player has looked. */
  explain?: string;
  done: (s: Session, l: Lesson) => boolean;
}

const STEPS: LessonStep[] = [
  {
    text: (t) => `Each row and column has heights 1, 2 and 3 once. The top row needs a 1: ${t ? 'tap' : 'click'} the empty square, then 1.`,
    cells: [[2, 1]],
    done: (s) => s.vals[2] === 1,
  },
  {
    text: (t) => `Clues count the towers you can see from that side. Tall towers hide shorter ones. ${t ? 'Tap' : 'Click'} the 2 on the right.`,
    clue: { side: 'right', index: 0 },
    explain: 'From the right you see the 1, then the 3. The 2 hides behind the 3, so you see 2 towers: just what the clue says.',
    done: (_s, l) => l.lookedAt === 'right0',
  },
  {
    // Paired clues: the move round 1 playtesters needed on their first 5×5.
    text: (t) => `Clues work in pairs. ${t ? 'Tap' : 'Click'} the 2 on the left of the same row.`,
    clue: { side: 'left', index: 0 },
    explain: 'Both ends see 2, so the tallest tower stands in the middle. At either end it would hide the other two, and that side would see just 1.',
    done: (_s, l) => l.lookedAt === 'left0',
  },
  {
    text: () => 'A 3 here means you see all three towers, so they must rise 1, 2, 3. Fill the bottom row.',
    cells: [
      [6, 1],
      [7, 2],
      [8, 3],
    ],
    done: (s) => s.vals[6] === 1 && s.vals[7] === 2 && s.vals[8] === 3,
  },
  {
    text: () => 'Last two! Each column needs 1, 2 and 3 once. Finish the middle row.',
    cells: [
      [3, 3],
      [5, 2],
    ],
    done: (s) => s.vals[3] === 3 && s.vals[5] === 2,
  },
];

export class Lesson {
  index = 0;
  lookedAt = '';
  private hand: HTMLElement;
  private skip: HTMLButtonElement;
  private count: HTMLElement;
  private pauseUntil = 0;
  private timer = 0;

  constructor(private s: Session) {
    this.hand = h('div.hand', { 'aria-hidden': 'true' }, icon('hand'));
    this.count = h('span.step-count');
    this.skip = button('link', 'Skip lesson', () => this.skipLesson());
    s.captionEl.classList.add('lesson');
    s.captionEl.prepend(this.count);
    s.captionEl.append(this.skip);
    s.el.append(this.hand);
  }

  start() {
    this.show();
  }

  private get step(): LessonStep | null {
    return STEPS[this.index] ?? null;
  }

  recaption() {
    const st = this.step;
    if (st) this.s.caption(st.text(this.s.app.touch));
  }

  private show() {
    const st = this.step;
    if (!st) return;
    this.count.textContent = `${this.index + 1}/${STEPS.length}`;
    this.s.caption(st.text(this.s.app.touch));
    const B = this.s.app.board;
    B.pulseClue = st.clue ?? null;
    const target = this.target();
    B.focus = target && target.cell >= 0 ? { cell: target.cell, value: 0, cells: (st.cells ?? []).map(([i]) => i).filter((i) => i !== target.cell && !this.s.vals[i]), clues: [], t0: performance.now() } : null;
    this.s.app.stage.invalidate();
    this.place();
  }

  /** The next thing to press: a cell, its pad height, or a clue. */
  private target(): { cell: number; value: number } | null {
    const st = this.step;
    if (!st?.cells) return null;
    for (const [i, v] of st.cells) if (this.s.vals[i] !== v) return { cell: i, value: v };
    return null;
  }

  place() {
    const st = this.step;
    const S = this.s;
    if (!st || S.solved || performance.now() < this.pauseUntil) {
      this.hand.classList.remove('on');
      return;
    }
    const B = S.app.board;
    const cr = S.app.stage.canvas.getBoundingClientRect();
    let x = -1;
    let y = -1;
    if (st.clue) {
      const p = B.clueCenter(st.clue.side, st.clue.index);
      x = cr.left + p.x;
      y = cr.top + p.y;
    } else {
      const t = this.target();
      if (t) {
        if (S.selected === t.cell) {
          const btn = S.padEl.querySelector<HTMLElement>(`[data-v="${t.value}"]`);
          const r = btn?.getBoundingClientRect();
          if (r) {
            x = r.left + r.width / 2;
            y = r.top + r.height / 2;
          }
        } else {
          const p = B.cellCenter(Math.floor(t.cell / S.n), t.cell % S.n);
          x = cr.left + p.x;
          y = cr.top + p.y;
        }
      }
    }
    if (x < 0) {
      this.hand.classList.remove('on');
      return;
    }
    this.hand.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.hand.classList.add('on');
  }

  /** Called after every board change or selection. */
  changed() {
    let moved = false;
    while (this.step && this.step.done(this.s, this)) {
      this.index++;
      moved = true;
    }
    if (moved && this.step) {
      this.s.app.audio.play('line_ok');
      this.show();
    } else if (this.step) {
      // Keep the focus ring on the next empty target.
      const t = this.target();
      const B = this.s.app.board;
      if (B.focus && t && B.focus.cell !== t.cell) this.show();
      else this.place();
    }
  }

  looked(side: Side, index: number) {
    this.lookedAt = `${side}${index}`;
    if (this.step?.clue && this.lookedAt === `${this.step.clue.side}${this.step.clue.index}`) {
      // Let the sight line play and explain it, then move on.
      this.s.app.board.pulseClue = null;
      const say = this.step.explain ?? '';
      // Long enough to read: about 3.4 s, a little more for the longer pair note.
      const hold = Math.min(5000, Math.max(3400, 1600 + say.length * 16));
      this.s.caption(say);
      this.pauseUntil = performance.now() + hold;
      this.hand.classList.remove('on');
      clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.pauseUntil = 0;
        this.s.app.board.clearSight();
        this.changed();
      }, hold);
    }
  }

  finish() {
    clearTimeout(this.timer);
    this.index = STEPS.length;
    this.hand.classList.remove('on');
    this.s.app.board.pulseClue = null;
    this.s.app.board.focus = null;
    this.s.caption('');
  }

  private skipLesson() {
    const app = this.s.app;
    app.progress.store.update((d) => void (d.tutorialDone = true), true);
    app.openPuzzle(app.afterLesson ?? app.nextDaily(today()) ?? app.endlessNext(4));
  }

  dispose() {
    clearTimeout(this.timer);
    this.hand.remove();
    this.s.app.board.pulseClue = null;
  }
}
