import type { BoardView } from './boardView';
import { settledRuns } from '../logic/nonogram';

/** What the clue layer needs from the board in play. */
export interface ClueBoard {
  w: number;
  h: number;
  cells: Uint8Array;
  rowDone: boolean[];
  colDone: boolean[];
}

const INK = '#23303e';
const DONE = '#a3adb8';
const HOVER = '#c4520b';
const HOVER_DONE = '#e3a57c';
const FOCUS = '#1b6fc2';
const POP = '#2c9a4b';
const FONT = 'Fredoka, "Trebuchet MS", system-ui, sans-serif';

/**
 * Clue numbers on a 2D canvas laid over the WebGL canvas. Positions come
 * from projecting the board's clue slots, so they track the 3D camera and
 * stay crisp at any DPR.
 */
export class ClueLayer {
  readonly canvas = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private dpr = 1;
  private w = 1;
  private h = 1;

  constructor(parent: HTMLElement) {
    this.canvas.className = 'clue-layer';
    parent.appendChild(this.canvas);
    this.g = this.canvas.getContext('2d')!;
  }

  resize(w: number, h: number) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  clear() {
    this.g.setTransform(1, 0, 0, 1, 0, 0);
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  draw(view: BoardView, board: ClueBoard, hover: { r: number; c: number } | null) {
    const { rowDone, colDone, cells, w, h } = board;
    const focus = view.focusLine;
    const g = this.g;
    this.clear();
    const alpha = view.clueAlpha;
    if (alpha <= 0.01) return;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.globalAlpha = alpha;
    const pitch = view.cluePitch();
    const size = Math.max(10, Math.min(30, pitch * 0.82));
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const clues = view.puzzle.clues;
    const font = (bold: boolean) => `${bold ? 700 : 600} ${size}px ${FONT}`;
    // A finished line's clue swells and flashes green for a moment.
    const popFont = (k: number) => `700 ${size * (1 + 0.34 * k)}px ${FONT}`;

    // Finished runs grey out one by one, so a half-done line reads at a glance.
    const col = new Uint8Array(h);
    for (let r = 0; r < clues.rows.length; r++) {
      const list = clues.rows[r];
      const focused = focus?.line === 'row' && focus.index === r;
      const hot = focused || hover?.r === r;
      const settled = rowDone[r] ? null : settledRuns(cells.subarray(r * w, r * w + w), list);
      const pop = view.linePop('row', r);
      g.font = pop ? popFont(pop) : font(hot);
      for (let j = 0; j < list.length; j++) {
        const at = list.length - 1 - j;
        const done = rowDone[r] || !!settled?.[at];
        g.fillStyle = pop > 0.15 ? POP : focused ? FOCUS : hot ? (done ? HOVER_DONE : HOVER) : done ? DONE : INK;
        const p = view.rowClueAt(r, j);
        g.fillText(String(list[at]), p.x, p.y + size * 0.04);
      }
    }
    for (let c = 0; c < clues.cols.length; c++) {
      const list = clues.cols[c];
      const focused = focus?.line === 'col' && focus.index === c;
      const hot = focused || hover?.c === c;
      let settled: boolean[] | null = null;
      if (!colDone[c]) {
        for (let r = 0; r < h; r++) col[r] = cells[r * w + c];
        settled = settledRuns(col, list);
      }
      const pop = view.linePop('col', c);
      g.font = pop ? popFont(pop) : font(hot);
      for (let j = 0; j < list.length; j++) {
        const at = list.length - 1 - j;
        const done = colDone[c] || !!settled?.[at];
        g.fillStyle = pop > 0.15 ? POP : focused ? FOCUS : hot ? (done ? HOVER_DONE : HOVER) : done ? DONE : INK;
        const p = view.colClueAt(c, j);
        g.fillText(String(list[at]), p.x, p.y + size * 0.04);
      }
    }
    g.globalAlpha = 1;
  }

  get size() {
    return { w: this.w, h: this.h };
  }
}
