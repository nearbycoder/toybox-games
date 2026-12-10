// The title's little show: a mushroom builds itself, one brick slips off
// (nothing to grip), the right one snaps in, and it celebrates. On a loop.
import type { App } from '../app';
import { Board, buildLevel, pieceType } from '../logic/model';

const LEVEL = buildLevel('demo', { name: 'Demo', rows: ['#####', '.###.', '..#..', '..#..'], tray: '1 1 1 2 2 3' });

// [key, x, y]; the 1 at (1, 2) has nothing under it and tumbles.
const SCRIPT: [string, number, number][] = [
  ['1', 2, 0],
  ['1', 2, 1],
  ['1', 1, 2],
  ['3', 1, 2],
  ['2', 0, 3],
  ['1', 2, 3],
  ['2', 3, 3],
];

export class Demo {
  private board = new Board(LEVEL);
  private timer = 0;
  private step = 0;
  private alive = true;

  constructor(private app: App) {
    const v = app.view;
    v.reset();
    v.board = this.board;
    v.visible = true;
    this.timer = window.setTimeout(() => this.tick(), 900);
  }

  layout() {
    const slot = this.app.screenEl.querySelector('[data-demo]');
    if (!slot) return;
    const r = slot.getBoundingClientRect();
    this.app.view.rect = { x: r.left, y: r.top, w: r.width, h: r.height };
    this.app.view.sink = 0.5;
    this.app.view.fit();
  }

  private tick() {
    if (!this.alive) return;
    const app = this.app;
    const v = app.view;
    if (this.step >= SCRIPT.length) {
      v.celebrate();
      this.timer = window.setTimeout(() => {
        // Clear with a tumble and go again.
        for (const p of this.board.placed()) {
          const r = v.cellRect(p.x, p.y, p.type.w, p.type.h);
          app.fx.tumble(p.type, v.c, r.x + r.w / 2, r.y + r.h, { rockMs: 40 + p.y * 60 });
        }
        this.board.clear();
        app.stage.invalidate();
        this.step = 0;
        this.timer = window.setTimeout(() => this.tick(), 1400);
      }, 2200);
      return;
    }
    const [k, x, y] = SCRIPT[this.step++];
    const t = pieceType(k);
    const fit = this.board.check(t, x, y);
    if (fit === 'ok') {
      const p = this.board.place(t, x, y);
      v.dropIn(p.id);
      const r = v.cellRect(x, y, t.w, t.h);
      setTimeout(() => {
        app.fx.puff(r.x + 3, r.y + r.h, v.c);
        app.fx.puff(r.x + r.w - 3, r.y + r.h, v.c);
      }, 80);
    } else if (fit === 'unsupported') {
      // Show it hovering red first, then let it go.
      v.ghost = { type: t, x, y, fit };
      app.stage.invalidate();
      this.timer = window.setTimeout(() => {
        v.ghost = null;
        const r = v.cellRect(x, y, t.w, t.h);
        app.fx.tumble(t, v.c, r.x + r.w / 2, r.y + r.h, { rockMs: 300 });
        this.timer = window.setTimeout(() => this.tick(), 1100);
      }, 650);
      return;
    }
    this.timer = window.setTimeout(() => this.tick(), 520);
  }

  dispose() {
    this.alive = false;
    clearTimeout(this.timer);
  }
}
