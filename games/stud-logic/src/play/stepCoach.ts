import type { Session } from './session';
import { FILLED, EMPTY } from '../board';
import { explainStep, type Step } from '../logic/step';
import { h, button } from '../ui/dom';

/**
 * The teaching hint: one line glows, the cells it forces pulse, and a caption
 * says why. The player places them; the coach steps aside once they have.
 */
export class StepCoach {
  readonly captionEl: HTMLElement;
  private textEl: HTMLElement;
  private doneTimer = 0;
  private finished = false;

  constructor(
    private s: Session,
    readonly step: Step,
    intro = '',
    /** Opened by tapping the line's clue: a second tap fills it. */
    readonly fromClue = false,
  ) {
    this.textEl = h('span.text', {}, (intro ? intro + ' ' : '') + explainStep(step, fromClue));
    this.captionEl = h(
      'div.coach.step',
      { role: 'status' },
      this.textEl,
      // From a clue tap: an explicit Fill, so committing the line is a choice
      // the player can see (playtest note).
      fromClue ? button('skip fill', 'Fill', () => s.fillFromClue(step.line, step.index)) : null,
      button('skip', 'Got it', () => this.close()),
    );
    s.app.screenEl.append(this.captionEl);
    this.captionEl.classList.add('pop');
    this.refresh();
  }

  /** Cells of the step the player still has to place. */
  private remaining(): { i: number; v: number }[] {
    const cells = this.s.board.cells;
    const out: { i: number; v: number }[] = [];
    // With bricks to place, X's are optional; an X-only step needs the X's.
    const needX = this.step.fill.length === 0;
    for (const i of this.step.fill) if (cells[i] !== FILLED) out.push({ i, v: FILLED });
    for (const i of this.step.empty) {
      if (cells[i] === FILLED || (needX && cells[i] !== EMPTY)) out.push({ i, v: EMPTY });
    }
    return out;
  }

  /** Call after every board change. */
  refresh() {
    if (this.finished) return;
    const left = this.remaining();
    if (!left.length) {
      this.finished = true;
      this.captionEl.querySelector('button.fill')?.remove();
      this.s.view.setFocus(null);
      this.textEl.textContent = 'That’s the idea! Tap Hint whenever you want another step.';
      this.captionEl.classList.remove('pop');
      void this.captionEl.offsetWidth;
      this.captionEl.classList.add('pop', 'ok');
      this.s.app.audio.play('hint', { gain: 0.8, rate: 1.25 });
      this.doneTimer = window.setTimeout(() => this.close(), 2600);
      return;
    }
    this.s.view.setFocus({ line: this.step.line, index: this.step.index, cells: left });
  }

  close() {
    this.destroy();
    if (this.s.coach === this) {
      this.s.coach = null;
      this.s.layout();
    }
  }

  destroy() {
    clearTimeout(this.doneTimer);
    this.finished = true;
    this.s.view.setFocus(null);
    this.captionEl.remove();
  }
}

