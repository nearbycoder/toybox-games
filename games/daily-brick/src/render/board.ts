// The play board: a baseplate of square cells, each holding a small
// isometric brick tower, with clue chips round the edge.
import type { Puzzle, Side } from '../logic/towers';
import { linesFor, visibleCount, visibleMask } from '../logic/towers';
import { BRICK, WORLDS, shade, rrect, TowerSprites, drawTower, type TowerGeom, type WorldStyle } from './bricks';
import type { Layer, Stage } from './stage';
import type { World } from '../catalog';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type ClueState = 'idle' | 'ok' | 'bad';

interface Sight {
  side: Side;
  index: number;
  t0: number;
  cells: number[];
  seen: boolean[];
  count: number;
}

const easeOutBack = (t: number) => {
  const c1 = 1.5;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

export class BoardView implements Layer {
  puzzle: Puzzle | null = null;
  world: WorldStyle = WORLDS.midday;
  n = 0;
  vals: number[] = [];
  notes: number[] = [];
  selected = -1;
  showSelection = true;
  conflicts = new Set<number>();
  wrong = new Map<number, number>();
  clueStates = new Map<string, ClueState>();
  /** Step hint: target cell and related cells/clues, and a ghost value. */
  focus: { cell: number; value: number; cells: number[]; clues: { side: Side; index: number }[]; t0: number } | null = null;
  /** Tutorial pointer target for a clue (outlined). */
  pulseClue: { side: Side; index: number } | null = null;
  sight: Sight | null = null;
  /** Fade (0..1) while the town takes over. */
  alpha = 1;
  visible = false;
  private placed = new Map<number, number>();
  private removed = new Map<number, { h: number; t0: number }>();
  private wave: number | null = null;
  private rect: Rect = { x: 0, y: 0, w: 0, h: 0 };
  // Geometry.
  S = 0;
  gx = 0;
  gy = 0;
  pad = 0;
  gut = 0;
  private sprites = new TowerSprites();

  constructor(private stage: Stage) {}

  setPuzzle(p: Puzzle, world: World) {
    this.puzzle = p;
    this.n = p.n;
    this.world = WORLDS[world];
    this.vals = new Array(p.n * p.n).fill(0);
    this.notes = new Array(p.n * p.n).fill(0);
    this.selected = -1;
    this.conflicts.clear();
    this.wrong.clear();
    this.clueStates.clear();
    this.focus = null;
    this.sight = null;
    this.placed.clear();
    this.removed.clear();
    this.wave = null;
    this.alpha = 1;
    this.relayout();
  }

  setRect(r: Rect) {
    this.rect = r;
    this.relayout();
  }

  private relayout() {
    if (!this.n) return;
    const { x, y, w, h } = this.rect;
    const units = this.n + 2 * 0.16 + 2 * 0.74;
    const S = Math.max(12, Math.min(128, Math.floor(Math.min(w, h) / units)));
    this.S = S;
    this.pad = Math.round(S * 0.16);
    this.gut = Math.round(S * 0.74);
    const total = this.n * S + 2 * this.pad + 2 * this.gut;
    this.gx = Math.round(x + (w - total) / 2 + this.gut + this.pad);
    this.gy = Math.round(y + (h - total) / 2 + this.gut + this.pad);
    this.sprites.clear();
    this.stage.invalidate();
  }

  get geom(): TowerGeom {
    const S = this.S;
    return { w: S * 0.62, bh: (S * 0.56) / this.n };
  }
  get labelPx(): number {
    return Math.max(11, Math.round(this.S * 0.3));
  }
  private get clueFont(): number {
    return Math.round(this.S * 0.34);
  }

  /** Outer box of the whole board including clues (CSS px). */
  bounds(): Rect {
    const o = this.pad + this.gut;
    return { x: this.gx - o, y: this.gy - o, w: this.n * this.S + 2 * o, h: this.n * this.S + 2 * o };
  }
  cellCenter(r: number, c: number) {
    return { x: this.gx + (c + 0.5) * this.S, y: this.gy + (r + 0.5) * this.S };
  }
  clueCenter(side: Side, i: number) {
    const { S, gx, gy, pad, gut, n } = this;
    const off = pad + gut / 2;
    if (side === 'top') return { x: gx + (i + 0.5) * S, y: gy - off };
    if (side === 'bottom') return { x: gx + (i + 0.5) * S, y: gy + n * S + off };
    if (side === 'left') return { x: gx - off, y: gy + (i + 0.5) * S };
    return { x: gx + n * S + off, y: gy + (i + 0.5) * S };
  }

  cellAt(x: number, y: number): number {
    const { S, gx, gy, n } = this;
    const c = Math.floor((x - gx) / S);
    const r = Math.floor((y - gy) / S);
    // A tall tower's top pokes into the cell above: a press on it means that tower.
    if (r >= -1 && r < n - 1 && c >= 0 && c < n) {
      const below = (r + 1) * n + c;
      const h = this.vals[below];
      if (h) {
        const top = this.towerTop(r + 1, h);
        const cx = gx + (c + 0.5) * S;
        if (y >= top && y < gy + (r + 1) * S && Math.abs(x - cx) < this.geom.w / 2) return below;
      }
    }
    if (r < 0 || c < 0 || r >= n || c >= n) return -1;
    return r * n + c;
  }
  private towerTop(r: number, h: number) {
    const g = this.geom;
    return this.gy + (r + 1) * this.S - this.S * 0.07 - g.w / 2 - h * g.bh - this.labelPx * 0.7;
  }
  clueAt(x: number, y: number): { side: Side; index: number } | null {
    if (!this.puzzle) return null;
    const rad = this.S * 0.42;
    for (const side of ['top', 'bottom', 'left', 'right'] as Side[]) {
      for (let i = 0; i < this.n; i++) {
        if (!this.puzzle.clues[side][i]) continue;
        const p = this.clueCenter(side, i);
        if (Math.hypot(x - p.x, y - p.y) <= rad) return { side, index: i };
      }
    }
    return null;
  }

  // ---------- animation hooks ----------
  animatePlace(i: number) {
    this.placed.set(i, performance.now());
    this.removed.delete(i);
    this.stage.invalidate();
  }
  animateRemove(i: number, h: number) {
    this.removed.set(i, { h, t0: performance.now() });
    this.placed.delete(i);
    this.stage.invalidate();
  }
  solvedWave() {
    this.wave = performance.now();
    this.sight = null;
    this.focus = null;
    this.stage.invalidate();
  }
  flashWrong(cells: number[]) {
    const t = performance.now();
    for (const i of cells) this.wrong.set(i, t);
    this.stage.invalidate();
  }

  /** Look along a line from a clue: which placed towers can be seen. */
  look(side: Side, index: number) {
    const p = this.puzzle;
    if (!p) return null;
    const ln = linesFor(this.n).find((l) => (side === 'left' || side === 'right' ? l.kind === 'row' : l.kind === 'col') && l.index === index)!;
    const cells = side === 'left' || side === 'top' ? ln.cells : [...ln.cells].reverse();
    const hs = cells.map((i) => this.vals[i]);
    this.sight = { side, index, t0: performance.now(), cells, seen: visibleMask(hs), count: visibleCount(hs) };
    this.stage.invalidate();
    return { count: this.sight.count, full: hs.every((h) => h > 0), clue: p.clues[side][index] };
  }
  clearSight() {
    if (this.sight) {
      this.sight = null;
      this.stage.invalidate();
    }
  }

  // ---------- drawing ----------
  draw(ctx: CanvasRenderingContext2D, now: number): boolean {
    if (!this.visible || !this.puzzle || this.alpha <= 0) return false;
    let anim = false;
    const { S, gx, gy, n, pad, world: W } = this;
    ctx.globalAlpha = this.alpha;
    const size = n * S;
    // Baseplate with a thick front edge.
    const px = gx - pad;
    const py = gy - pad;
    const ps = size + 2 * pad;
    const edge = Math.max(4, S * 0.12);
    ctx.fillStyle = 'rgba(20, 20, 50, 0.22)';
    rrect(ctx, px + S * 0.06, py + edge + S * 0.12, ps, ps, S * 0.22);
    ctx.fill();
    ctx.fillStyle = W.plateEdge;
    rrect(ctx, px, py + edge, ps, ps, S * 0.22);
    ctx.fill();
    ctx.fillStyle = W.plate;
    rrect(ctx, px, py, ps, ps, S * 0.22);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    rrect(ctx, px + 1, py + 1, ps - 2, ps - 2, S * 0.21);
    ctx.stroke();

    const sel = this.selected;
    const selR = sel >= 0 ? Math.floor(sel / n) : -1;
    const selC = sel >= 0 ? sel % n : -1;
    const selVal = sel >= 0 ? this.vals[sel] : 0;
    // Cells.
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        const x = gx + c * S;
        const y = gy + r * S;
        const ins = S * 0.05;
        const inLine = this.showSelection && sel >= 0 && (r === selR || c === selC);
        ctx.fillStyle = W.cellEdge;
        rrect(ctx, x + ins, y + ins, S - 2 * ins, S - 2 * ins, S * 0.14);
        ctx.fill();
        ctx.fillStyle = inLine ? shade(W.cell, 0.16) : W.cell;
        rrect(ctx, x + ins, y + ins + S * 0.035, S - 2 * ins, S - 2 * ins - S * 0.035, S * 0.13);
        ctx.fill();
        if (this.conflicts.has(i)) {
          ctx.fillStyle = 'rgba(226, 72, 61, 0.32)';
          rrect(ctx, x + ins, y + ins, S - 2 * ins, S - 2 * ins, S * 0.14);
          ctx.fill();
        }
        if (!this.vals[i]) {
          // A flat stud: the empty baseplate.
          ctx.fillStyle = 'rgba(255,255,255,0.14)';
          ctx.beginPath();
          ctx.ellipse(x + S / 2, y + S * 0.56, S * 0.17, S * 0.085, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    // Selection ring.
    if (this.showSelection && sel >= 0) {
      const x = gx + selC * S;
      const y = gy + selR * S;
      ctx.lineWidth = Math.max(2.5, S * 0.06);
      ctx.strokeStyle = '#ffffff';
      rrect(ctx, x + S * 0.04, y + S * 0.04, S * 0.92, S * 0.92, S * 0.15);
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, S * 0.03);
      ctx.strokeStyle = '#f28a1d';
      rrect(ctx, x + S * 0.01, y + S * 0.01, S * 0.98, S * 0.98, S * 0.17);
      ctx.stroke();
    }
    // Step-hint focus.
    const f = this.focus;
    if (f) {
      const pulse = 0.5 + 0.5 * Math.sin((now - f.t0) / 180);
      for (const i of f.cells) {
        const x = gx + (i % n) * S;
        const y = gy + Math.floor(i / n) * S;
        ctx.strokeStyle = 'rgba(47, 134, 222, 0.7)';
        ctx.lineWidth = Math.max(2, S * 0.04);
        rrect(ctx, x + S * 0.08, y + S * 0.08, S * 0.84, S * 0.84, S * 0.12);
        ctx.stroke();
      }
      // cell -1: outline a line without giving away the square.
      if (f.cell >= 0) {
        const x = gx + (f.cell % n) * S;
        const y = gy + Math.floor(f.cell / n) * S;
        ctx.strokeStyle = `rgba(63, 174, 90, ${0.55 + 0.45 * pulse})`;
        ctx.lineWidth = Math.max(3, S * 0.07);
        rrect(ctx, x + S * 0.03, y + S * 0.03, S * 0.94, S * 0.94, S * 0.16);
        ctx.stroke();
      }
      anim = true;
    }
    // Sight beam.
    const sg = this.sight;
    if (sg) {
      const t = (now - sg.t0) / 320;
      if (t < 1) anim = true;
      const a = this.clueCenter(sg.side, sg.index);
      const far = sg.cells[sg.cells.length - 1];
      const b = this.cellCenter(Math.floor(far / n), far % n);
      const k = clamp01(t);
      const ex = a.x + (b.x - a.x) * k;
      const ey = a.y + (b.y - a.y) * k;
      const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      grad.addColorStop(0, 'rgba(255, 226, 90, 0.55)');
      grad.addColorStop(1, 'rgba(255, 226, 90, 0.08)');
      ctx.fillStyle = grad;
      const half = S * 0.3;
      const horiz = sg.side === 'left' || sg.side === 'right';
      ctx.beginPath();
      if (horiz) rrect(ctx, Math.min(a.x, ex), a.y - half, Math.abs(ex - a.x), half * 2, half);
      else rrect(ctx, a.x - half, Math.min(a.y, ey), half * 2, Math.abs(ey - a.y), half);
      ctx.fill();
    }
    // Notes and towers, back row first so a tall front tower overlaps the row behind.
    const g = this.geom;
    const lp = this.labelPx;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        const cx = gx + (c + 0.5) * S;
        const baseY = gy + (r + 1) * S - S * 0.07;
        const h = this.vals[i];
        if (!h) {
          const rm = this.removed.get(i);
          if (rm) {
            const t = (now - rm.t0) / 160;
            if (t < 1) {
              anim = true;
              ctx.save();
              ctx.globalAlpha = this.alpha * (1 - t);
              ctx.translate(cx, baseY);
              ctx.scale(1 - 0.3 * t, 1 - 0.6 * t);
              ctx.translate(-cx, -baseY);
              this.blitTower(ctx, rm.h, cx, baseY, g, lp);
              ctx.restore();
            } else this.removed.delete(i);
          }
          if (this.notes[i]) this.drawNotes(ctx, i, gx + c * S, gy + r * S);
          if (f && f.cell === i && f.value) {
            ctx.save();
            ctx.globalAlpha = this.alpha * (0.32 + 0.12 * Math.sin((now - f.t0) / 180));
            this.blitTower(ctx, f.value, cx, baseY, g, lp);
            ctx.restore();
          }
          continue;
        }
        let sy = 1;
        let lift = 0;
        const pt = this.placed.get(i);
        if (pt != null) {
          const t = (now - pt) / 230;
          if (t < 1) {
            anim = true;
            sy = Math.max(0.05, easeOutBack(clamp01(t)));
          } else this.placed.delete(i);
        }
        if (this.wave != null) {
          const t = (now - this.wave - (r + c) * 55) / 340;
          if (t < 1) anim = true;
          if (t > 0 && t < 1) lift = Math.sin(Math.PI * t) * S * 0.16;
        }
        let a = 1;
        let glow = false;
        if (sg) {
          const k = sg.cells.indexOf(i);
          if (k >= 0) {
            const reached = now - sg.t0 > 120 + k * 90;
            if (k * 90 + 120 > now - sg.t0) anim = true;
            if (reached) {
              if (sg.seen[k]) glow = true;
              else a = 0.32;
            }
          }
        }
        const wrongT = this.wrong.get(i);
        ctx.save();
        ctx.globalAlpha = this.alpha * a;
        if (glow) {
          ctx.fillStyle = 'rgba(255, 220, 70, 0.55)';
          ctx.beginPath();
          ctx.ellipse(cx, baseY - g.w / 4, g.w * 0.68, g.w * 0.36, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        if (sy !== 1 || lift) {
          ctx.translate(cx, baseY - lift);
          ctx.scale(1, sy);
          ctx.translate(-cx, -baseY);
        }
        this.blitTower(ctx, h, cx, baseY, g, lp);
        ctx.restore();
        if (glow) {
          // A little eye mark over each tower that can be seen.
          const top = baseY - g.w / 2 - h * g.bh - lp * 0.95;
          ctx.fillStyle = '#ffe14d';
          ctx.strokeStyle = 'rgba(60, 40, 0, 0.6)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(cx, top, S * 0.13, S * 0.075, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#3a2a00';
          ctx.beginPath();
          ctx.arc(cx, top, S * 0.04, 0, Math.PI * 2);
          ctx.fill();
        }
        if (this.conflicts.has(i) || (wrongT != null && now - wrongT < 2200)) {
          if (wrongT != null && now - wrongT < 2200) anim = true;
          ctx.strokeStyle = '#e2483d';
          ctx.lineWidth = Math.max(2.5, S * 0.05);
          rrect(ctx, gx + c * S + S * 0.06, gy + r * S + S * 0.06, S * 0.88, S * 0.88, S * 0.14);
          ctx.stroke();
        }
      }
    }
    // Clues.
    const P = this.puzzle;
    for (const side of ['top', 'bottom', 'left', 'right'] as Side[]) {
      for (let i = 0; i < n; i++) {
        const v = P.clues[side][i];
        if (!v) continue;
        const st = this.clueStates.get(`${side}${i}`) ?? 'idle';
        const focused = sg && sg.side === side && sg.index === i;
        this.drawClue(ctx, side, i, v, st, focused ? sg : null, now);
      }
    }
    if (f) for (const cl of f.clues) this.ringClue(ctx, cl.side, cl.index, now, f.t0);
    if (this.pulseClue) {
      this.ringClue(ctx, this.pulseClue.side, this.pulseClue.index, now, 0);
      anim = true;
    }
    for (const [i, t] of this.wrong) if (now - t > 2200) this.wrong.delete(i);
    ctx.globalAlpha = 1;
    return anim;
  }

  private blitTower(ctx: CanvasRenderingContext2D, h: number, cx: number, baseY: number, g: TowerGeom, lp: number) {
    const s = this.sprites.get(h, g, lp, this.stage.dpr);
    const W = s.c.width / this.stage.dpr;
    const H = s.c.height / this.stage.dpr;
    ctx.drawImage(s.c, cx - s.ox, baseY - s.oy, W, H);
  }

  private drawNotes(ctx: CanvasRenderingContext2D, i: number, x: number, y: number) {
    const { S, n } = this;
    const cols = n <= 4 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const fs = Math.max(9, Math.round(S * (n <= 4 ? 0.26 : 0.22)));
    ctx.font = `700 ${fs}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const dark = this.world === WORLDS.dusk;
    for (let v = 1; v <= n; v++) {
      if (!(this.notes[i] & (1 << v))) continue;
      const k = v - 1;
      const cx = x + S * (0.5 + ((k % cols) - (cols - 1) / 2) * (0.7 / cols));
      const cy = y + S * (0.5 + (Math.floor(k / cols) - (rows - 1) / 2) * (0.62 / rows) + 0.02);
      ctx.fillStyle = dark ? shade(BRICK[v], 0.35) : shade(BRICK[v], -0.32);
      ctx.fillText(String(v), cx, cy);
    }
  }

  private drawClue(ctx: CanvasRenderingContext2D, side: Side, i: number, v: number, st: ClueState, sg: Sight | null, now: number) {
    const { x, y } = this.clueCenter(side, i);
    const S = this.S;
    const r = S * 0.27;
    const fill = sg ? '#f28a1d' : st === 'ok' ? '#3fae5a' : st === 'bad' ? '#e2483d' : this.world.clue;
    const ink = sg || st !== 'idle' ? '#ffffff' : this.world.clueInk;
    // A small pointer toward the board: the direction you look.
    const dir = { top: [0, 1], bottom: [0, -1], left: [1, 0], right: [-1, 0] }[side];
    ctx.fillStyle = fill;
    ctx.beginPath();
    const tip = r * 1.45;
    ctx.moveTo(x + dir[0] * tip, y + dir[1] * tip);
    ctx.lineTo(x + dir[1] * r * 0.62 + dir[0] * r * 0.5, y + dir[0] * r * 0.62 + dir[1] * r * 0.5);
    ctx.lineTo(x - dir[1] * r * 0.62 + dir[0] * r * 0.5, y - dir[0] * r * 0.62 + dir[1] * r * 0.5);
    ctx.closePath();
    ctx.fill();
    const label = sg ? `${sg.count}/${v}` : String(v);
    const wide = sg ? r * 0.55 : 0;
    ctx.fillStyle = 'rgba(20, 20, 50, 0.22)';
    rrect(ctx, x - r - wide, y - r + S * 0.05, (r + wide) * 2, r * 2, r);
    ctx.fill();
    ctx.fillStyle = fill;
    rrect(ctx, x - r - wide, y - r, (r + wide) * 2, r * 2, r);
    ctx.fill();
    ctx.fillStyle = ink;
    const fs = sg ? Math.round(this.clueFont * 0.82) : this.clueFont;
    ctx.font = `700 ${fs}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + fs * 0.04);
    void now;
  }

  private ringClue(ctx: CanvasRenderingContext2D, side: Side, i: number, now: number, t0: number) {
    const { x, y } = this.clueCenter(side, i);
    const pulse = 0.5 + 0.5 * Math.sin((now - t0) / 170);
    ctx.strokeStyle = `rgba(63, 174, 90, ${0.5 + 0.5 * pulse})`;
    ctx.lineWidth = Math.max(3, this.S * 0.06);
    ctx.beginPath();
    ctx.arc(x, y, this.S * (0.36 + 0.04 * pulse), 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** A tower drawn without the sprite cache (title art, store art). */
export { drawTower };
