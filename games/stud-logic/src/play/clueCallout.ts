import { h } from '../ui/dom';
import { settledRuns } from '../logic/nonogram';
import type { BoardState } from '../board';
import type { Puzzle } from '../catalog';

type Cell = { r: number; c: number };

/** Below this cell size (CSS px) the board's own clue numbers get hard to track. */
const SMALL_CELL = 36;

/**
 * Portrait phones with small cells: the selected cell's row and column clues
 * in large type, in the empty band just above the board (playtest round 4:
 * the 10x10 Daily's clues were hard to follow on a phone). Finished runs grey
 * out the same way as on the board.
 */
export class ClueCallout {
  readonly el = h('div.clue-callout.off', { 'aria-hidden': 'true' });
  private key = '';

  constructor(parent: HTMLElement) {
    parent.append(this.el);
  }

  /**
   * @param ceil lowest screen y (px) of the HUD and captions above the board
   * @param boardTop screen y (px) of the top of the board's frame
   */
  update(on: boolean, cell: Cell | null, board: BoardState, puzzle: Puzzle, cellPx: number, ceil: number, boardTop: number) {
    if (!on || !cell || cellPx >= SMALL_CELL) return this.hide();
    const { w } = board;
    const rowCells = board.cells.subarray(cell.r * w, cell.r * w + w);
    const colCells = Uint8Array.from({ length: board.h }, (_, r) => board.cells[r * w + cell.c]);
    const rowClue = puzzle.clues.rows[cell.r];
    const colClue = puzzle.clues.cols[cell.c];
    const rowSet = board.rowDone[cell.r] ? rowClue.map(() => true) : settledRuns(rowCells, rowClue);
    const colSet = board.colDone[cell.c] ? colClue.map(() => true) : settledRuns(colCells, colClue);
    const key = `${cell.r},${cell.c}|${rowSet.join('')}|${colSet.join('')}`;
    if (key !== this.key) {
      this.key = key;
      this.el.replaceChildren(
        this.part(`Row ${cell.r + 1}`, rowClue, rowSet),
        this.part(`Col ${cell.c + 1}`, colClue, colSet),
      );
    }
    const hgt = this.el.offsetHeight;
    const top = boardTop - 10 - hgt;
    if (top < ceil + 6) return this.hide();
    this.el.style.top = `${Math.round(top)}px`;
    this.el.classList.remove('off');
  }

  hide() {
    this.el.classList.add('off');
  }

  destroy() {
    this.el.remove();
  }

  private part(label: string, clue: number[], done: boolean[]) {
    return h(
      'div.cc',
      {},
      h('span.k', {}, label),
      ...clue.map((n, i) => h(`span.n${done[i] ? '.done' : ''}`, {}, String(n))),
    );
  }
}
