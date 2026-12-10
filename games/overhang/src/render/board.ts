// The board: baseplate and water, the outline to fill, placed bricks with
// their snap and wobble, the ghost of the brick in hand and its grip marks.
import type { Board, Fit, PieceType, Placed } from '../logic/model';
import { drawPiece, rrect } from './brick';
import type { Layer, Stage } from './stage';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Ghost {
  type: PieceType;
  x: number;
  y: number;
  fit: Fit;
}

interface Anim {
  t0: number;
  kind: 'drop' | 'pop';
}

const DROP_MS = 90;
const SETTLE_MS = 420;

export class BoardView implements Layer {
  board: Board | null = null;
  visible = false;
  rect: Rect = { x: 0, y: 0, w: 100, h: 100 };
  /** Cell size and the grid's left edge and baseline (top of the baseplate), in CSS px. */
  c = 40;
  ox = 0;
  baseY = 0;
  ghost: Ghost | null = null;
  /** The brick in hand, drawn loose at the pointer when it can't snap anywhere. */
  loose: { type: PieceType; px: number; py: number } | null = null;
  hint: { type: PieceType; x: number; y: number } | null = null;
  /** A placed piece to point at (hint says "take this one back"). */
  flagId: number | null = null;
  cursor: { x: number; y: number } | null = null;
  hoverId: number | null = null;
  /** Pieces hidden while an effect stands in for them. */
  hidden = new Set<number>();
  private anims = new Map<number, Anim>();
  private press = new Map<number, number>();
  private winT0 = 0;
  private shakeT0 = 0;
  /** Where spare height goes: 0.5 centres the build, 1 sits it on the bottom. */
  sink = 0.5;
  /** A faint, slow pulse on the outline until the first brick goes in. */
  invite = false;

  constructor(private stage: Stage) {}

  fit() {
    const b = this.board;
    if (!b) return;
    const { W, H } = b;
    const r = this.rect;
    // Room for the baseplate under the grid and a stud's height above it.
    const c = Math.min(r.w / (W + 0.6), r.h / (H + 0.75), 84);
    this.c = Math.max(12, Math.floor(c));
    this.ox = Math.round(r.x + (r.w - W * this.c) / 2);
    const used = (H + 0.55) * this.c;
    // Spare height goes mostly above the build, so it sits near the tray and the thumb.
    const spare = Math.max(0, r.h - used);
    this.baseY = Math.round(r.y + spare * this.sink + H * this.c + 0.2 * this.c);
    this.stage.invalidate();
  }

  /** Fractional cell coordinates of a screen point (y counts rows up from the baseplate). */
  toCell(px: number, py: number): { fx: number; fy: number } {
    return { fx: (px - this.ox) / this.c, fy: (this.baseY - py) / this.c };
  }

  cellRect(x: number, y: number, w = 1, h = 1): Rect {
    return { x: this.ox + x * this.c, y: this.baseY - (y + h) * this.c, w: w * this.c, h: h * this.c };
  }

  /** Is the point over the grid (with a little slack)? */
  overGrid(px: number, py: number, slack = 0.6): boolean {
    const b = this.board;
    if (!b) return false;
    const { fx, fy } = this.toCell(px, py);
    return fx > -slack && fx < b.W + slack && fy > -slack && fy < b.H + slack;
  }

  pieceAt(px: number, py: number): Placed | null {
    const b = this.board;
    if (!b) return null;
    const { fx, fy } = this.toCell(px, py);
    return b.at(Math.floor(fx), Math.floor(fy));
  }

  dropIn(id: number) {
    this.anims.set(id, { t0: performance.now(), kind: 'drop' });
    const p = this.board?.pieces.get(id);
    if (p && this.board) {
      // The bricks underneath give a little under the snap.
      for (let dx = 0; dx < p.type.w; dx++) {
        const q = this.board.at(p.x + dx, p.y - 1);
        if (q) this.press.set(q.id, performance.now() + DROP_MS);
      }
    }
    this.stage.invalidate();
  }

  popIn(id: number) {
    this.anims.set(id, { t0: performance.now(), kind: 'pop' });
    this.stage.invalidate();
  }

  shake() {
    this.shakeT0 = performance.now();
    this.stage.invalidate();
  }

  celebrate() {
    this.winT0 = performance.now();
    this.stage.invalidate();
  }

  reset() {
    this.anims.clear();
    this.press.clear();
    this.hidden.clear();
    this.winT0 = 0;
    this.ghost = this.loose = this.hint = null;
    this.flagId = null;
    this.cursor = null;
    this.hoverId = null;
  }

  draw(ctx: CanvasRenderingContext2D, now: number): boolean {
    const b = this.board;
    if (!this.visible || !b) return false;
    let busy = false;
    const { c } = this;
    let sx = 0;
    if (this.shakeT0) {
      const t = now - this.shakeT0;
      if (t < 260) {
        sx = Math.sin(t / 22) * 5 * (1 - t / 260);
        busy = true;
      } else this.shakeT0 = 0;
    }
    ctx.save();
    ctx.translate(sx, 0);
    this.drawGround(ctx, b);
    // Water ripples keep moving.
    if (b.level.ground.includes(0)) busy = true;
    this.drawOutline(ctx, b, now);
    if (this.invite) busy = true;

    // Bricks, lowest first: a brick's body covers the studs of the one below.
    const list = [...b.pieces.values()].sort((p, q) => p.y - q.y || p.x - q.x);
    for (const p of list) {
      if (this.hidden.has(p.id)) continue;
      if (this.drawPlaced(ctx, p, now)) busy = true;
    }

    if (this.hint) {
      const h = this.hint;
      const r = this.cellRect(h.x, h.y, h.type.w, h.type.h);
      const pulse = 0.5 + 0.5 * Math.sin(now / 180);
      ctx.save();
      ctx.shadowColor = 'rgba(255, 214, 64, 0.95)';
      ctx.shadowBlur = 10 + pulse * 14;
      drawPiece(ctx, h.type, r.x, r.y, c, { alpha: 0.45 + 0.25 * pulse });
      ctx.restore();
      ctx.strokeStyle = `rgba(255, 214, 64, ${0.7 + 0.3 * pulse})`;
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.lineDashOffset = -now / 40;
      rrect(ctx, r.x - 3, r.y - c * 0.2, r.w + 6, r.h + c * 0.2 + 3, c * 0.14);
      ctx.stroke();
      ctx.setLineDash([]);
      busy = true;
    }

    if (this.flagId != null) {
      const p = b.pieces.get(this.flagId);
      if (p) {
        const r = this.cellRect(p.x, p.y, p.type.w, p.type.h);
        const pulse = 0.5 + 0.5 * Math.sin(now / 160);
        ctx.strokeStyle = `rgba(255, 90, 70, ${0.6 + 0.4 * pulse})`;
        ctx.lineWidth = 4;
        rrect(ctx, r.x - 4, r.y - c * 0.22, r.w + 8, r.h + c * 0.22 + 4, c * 0.16);
        ctx.stroke();
        busy = true;
      }
    }

    if (this.ghost) {
      this.drawGhost(ctx, b, this.ghost, now);
      busy = true;
    } else if (this.loose) {
      const l = this.loose;
      const w = l.type.w * c;
      const hgt = l.type.h * c;
      drawPiece(ctx, l.type, l.px - w / 2, l.py - hgt / 2, c, { alpha: 0.55 });
    }

    if (this.cursor && !this.ghost) {
      const r = this.cellRect(this.cursor.x, this.cursor.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      rrect(ctx, r.x + 2, r.y + 2, r.w - 4, r.h - 4, c * 0.12);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
    return busy || this.anims.size > 0 || this.press.size > 0 || (this.winT0 > 0 && now - this.winT0 < 2600);
  }

  private drawGround(ctx: CanvasRenderingContext2D, b: Board) {
    const { c, ox, baseY } = this;
    const W = b.W;
    const g = b.level.ground;
    const plateH = c * 0.42;
    const left = ox - c * 0.55;
    const right = ox + W * c + c * 0.55;
    // Water first, in the gaps.
    for (let x = 0; x < W; x++) {
      if (g[x]) continue;
      let e = x;
      while (e + 1 < W && !g[e + 1]) e++;
      const wx = ox + x * c;
      const ww = (e - x + 1) * c;
      const top = baseY + c * 0.12;
      const grad = ctx.createLinearGradient(0, top, 0, top + c * 1.4);
      grad.addColorStop(0, '#5cc8f2');
      grad.addColorStop(1, 'rgba(40, 140, 210, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(wx, top, ww, c * 1.4);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = Math.max(1.5, c * 0.05);
      ctx.beginPath();
      const t = performance.now() / 600;
      for (let px = wx; px <= wx + ww; px += 2) {
        const yy = top + Math.sin(px / (c * 0.18) + t) * c * 0.04;
        if (px === wx) ctx.moveTo(px, yy);
        else ctx.lineTo(px, yy);
      }
      ctx.stroke();
      x = e;
    }
    // Baseplate segments with studs.
    let x = 0;
    while (x < W) {
      if (!g[x]) {
        x++;
        continue;
      }
      let e = x;
      while (e + 1 < W && g[e + 1]) e++;
      const sx = x === 0 ? left : ox + x * c;
      const ex = e === W - 1 ? right : ox + (e + 1) * c;
      // Plate body.
      const grad = ctx.createLinearGradient(0, baseY, 0, baseY + plateH);
      grad.addColorStop(0, '#c9d3de');
      grad.addColorStop(1, '#9aa8b8');
      ctx.fillStyle = grad;
      rrect(ctx, sx, baseY, ex - sx, plateH, c * 0.1);
      ctx.fill();
      ctx.strokeStyle = '#6c7a8c';
      ctx.lineWidth = Math.max(1, c * 0.035);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.fillRect(sx + c * 0.1, baseY + c * 0.06, ex - sx - c * 0.2, Math.max(1, c * 0.04));
      // Studs: one per grid column, plus the overhang ends.
      const first = Math.ceil((sx - ox) / c - 0.5);
      const last = Math.floor((ex - ox) / c - 0.5);
      for (let k = first; k <= last; k++) {
        const cx = ox + (k + 0.5) * c;
        if (cx - c * 0.25 < sx || cx + c * 0.25 > ex) continue;
        const sw = c * 0.48;
        const sh = c * 0.15;
        ctx.fillStyle = '#c3cdd9';
        rrect(ctx, cx - sw / 2, baseY - sh, sw, sh + c * 0.06, c * 0.06);
        ctx.fill();
        ctx.strokeStyle = '#6c7a8c';
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.45)';
        ctx.fillRect(cx - sw * 0.34, baseY - sh * 0.78, sw * 0.2, sh * 0.4);
      }
      x = e + 1;
    }
  }

  private drawOutline(ctx: CanvasRenderingContext2D, b: Board, now: number) {
    const { c } = this;
    const { W, H, inside } = b.level;
    const pulse = this.invite ? 0.5 + 0.5 * Math.sin(now / 320) : 0;
    // Soft fill.
    ctx.fillStyle = `rgba(255,255,255,${0.5 + pulse * 0.12})`;
    ctx.beginPath();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!inside[y * W + x]) continue;
        const r = this.cellRect(x, y);
        ctx.rect(r.x, r.y, r.w, r.h);
      }
    ctx.fill();
    // Cell grid, faint.
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!inside[y * W + x]) continue;
        const r = this.cellRect(x, y);
        ctx.moveTo(r.x + r.w - 0.5, r.y + 3);
        ctx.lineTo(r.x + r.w - 0.5, r.y + r.h - 3);
        ctx.moveTo(r.x + 3, r.y + r.h - 0.5);
        ctx.lineTo(r.x + r.w - 3, r.y + r.h - 0.5);
      }
    ctx.stroke();
    // Undersides that hang over air (or water) get a soft shadow below them.
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!inside[y * W + x]) continue;
        const hangs = y === 0 ? !b.level.ground[x] : !inside[(y - 1) * W + x] && !b.at(x, y - 1);
        if (!hangs) continue;
        const r = this.cellRect(x, y);
        const g = ctx.createLinearGradient(0, r.y + r.h, 0, r.y + r.h + c * 0.35);
        g.addColorStop(0, 'rgba(20, 30, 60, 0.22)');
        g.addColorStop(1, 'rgba(20, 30, 60, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(r.x, r.y + r.h, r.w, c * 0.35);
      }
    // Boundary: dark halo, then white dashes.
    const edges: [number, number, number, number][] = [];
    const isIn = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && inside[y * W + x] === 1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!isIn(x, y)) continue;
        const r = this.cellRect(x, y);
        if (!isIn(x, y + 1)) edges.push([r.x, r.y, r.x + r.w, r.y]);
        if (!isIn(x, y - 1)) edges.push([r.x, r.y + r.h, r.x + r.w, r.y + r.h]);
        if (!isIn(x - 1, y)) edges.push([r.x, r.y, r.x, r.y + r.h]);
        if (!isIn(x + 1, y)) edges.push([r.x + r.w, r.y, r.x + r.w, r.y + r.h]);
      }
    const path = () => {
      ctx.beginPath();
      for (const [a, b2, c2, d] of edges) {
        ctx.moveTo(a, b2);
        ctx.lineTo(c2, d);
      }
    };
    ctx.lineCap = 'round';
    path();
    ctx.strokeStyle = 'rgba(25, 40, 70, 0.28)';
    ctx.lineWidth = Math.max(4, c * 0.11);
    ctx.stroke();
    path();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(2, c * 0.055);
    ctx.setLineDash([c * 0.22, c * 0.14]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'butt';
  }

  private drawPlaced(ctx: CanvasRenderingContext2D, p: Placed, now: number): boolean {
    const { c } = this;
    const r = this.cellRect(p.x, p.y, p.type.w, p.type.h);
    let dy = 0;
    let sxk = 1;
    let syk = 1;
    let rot = 0;
    let busy = false;
    const a = this.anims.get(p.id);
    if (a) {
      const t = now - a.t0;
      if (a.kind === 'drop') {
        if (t < DROP_MS) {
          const k = t / DROP_MS;
          dy = -c * 0.45 * (1 - k * k);
        } else if (t < DROP_MS + SETTLE_MS) {
          const s = t - DROP_MS;
          const e = Math.exp(-s / 70);
          syk = 1 - 0.13 * e;
          sxk = 1 + 0.06 * e;
          rot = 0.05 * Math.exp(-s / 120) * Math.sin(s / 26) * (p.x % 2 ? 1 : -1);
        } else this.anims.delete(p.id);
      } else {
        const k = Math.min(1, t / 220);
        const s = 1 + 0.25 * Math.sin(k * Math.PI) * (1 - k);
        sxk = syk = k < 1 ? 0.7 + 0.3 * k + (s - 1) : 1;
        if (k >= 1) this.anims.delete(p.id);
      }
      busy = true;
    }
    const pt = this.press.get(p.id);
    if (pt != null) {
      const t = now - pt;
      if (t >= 0) {
        if (t < 180) dy += c * 0.05 * Math.sin((t / 180) * Math.PI);
        else this.press.delete(p.id);
      }
      busy = true;
    }
    if (this.winT0) {
      const t = now - this.winT0 - (p.y * 90 + p.x * 22);
      if (t > 0 && t < 360) {
        dy -= c * 0.28 * Math.sin((t / 360) * Math.PI);
        busy = true;
      }
    }
    const cx = r.x + r.w / 2;
    const by = r.y + r.h;
    ctx.save();
    ctx.translate(cx, by + dy);
    if (rot) ctx.rotate(rot);
    if (sxk !== 1 || syk !== 1) ctx.scale(sxk, syk);
    const hovered = this.hoverId === p.id;
    if (hovered) {
      ctx.shadowColor = 'rgba(255,255,255,0.9)';
      ctx.shadowBlur = 12;
    }
    drawPiece(ctx, p.type, -r.w / 2, -r.h, c);
    ctx.restore();
    return busy;
  }

  private drawGhost(ctx: CanvasRenderingContext2D, b: Board, g: Ghost, now: number) {
    const { c } = this;
    const r = this.cellRect(g.x, g.y, g.type.w, g.type.h);
    if (g.fit === 'ok') {
      drawPiece(ctx, g.type, r.x, r.y, c, { alpha: 0.62 });
      // The studs it will grip light up.
      const grips = b.grips(g.type, g.x, g.y);
      for (const gx of grips) {
        const cx = this.ox + (gx + 0.5) * c;
        const cy = r.y + r.h;
        ctx.fillStyle = 'rgba(120, 255, 140, 0.35)';
        ctx.beginPath();
        ctx.arc(cx, cy, c * 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#2fd15a';
        ctx.lineWidth = Math.max(2, c * 0.06);
        ctx.beginPath();
        ctx.arc(cx, cy, c * 0.24, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      // Unsupported: it rocks in place, tinted, with crosses where studs are missing.
      const rock = Math.sin(now / 70) * 0.05;
      ctx.save();
      ctx.translate(r.x + r.w / 2, r.y + r.h);
      ctx.rotate(rock);
      drawPiece(ctx, g.type, -r.w / 2, -r.h, c, { alpha: 0.5 });
      ctx.fillStyle = 'rgba(230, 60, 50, 0.22)';
      rrect(ctx, -r.w / 2, -r.h, r.w, r.h, c * 0.09);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = '#e8473c';
      ctx.lineWidth = Math.max(2, c * 0.06);
      ctx.lineCap = 'round';
      for (let dx = 0; dx < g.type.w; dx++) {
        const cx = this.ox + (g.x + dx + 0.5) * c;
        const cy = r.y + r.h + c * 0.16;
        const k = c * 0.1;
        ctx.beginPath();
        ctx.moveTo(cx - k, cy - k);
        ctx.lineTo(cx + k, cy + k);
        ctx.moveTo(cx + k, cy - k);
        ctx.lineTo(cx - k, cy + k);
        ctx.stroke();
      }
      ctx.lineCap = 'butt';
    }
  }
}
