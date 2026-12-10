// Side-view toy bricks: a rounded body with one stud per column on top.
// Tiles are smooth (no studs) and pastel; tall bricks span two rows; fixed
// bricks are grey stone with rivets. Colour follows width, so the tray and
// the board read the same at a glance.
import type { PieceType } from '../logic/model';

export const WIDTH_COLOR = ['#9aa3ad', '#f6c624', '#e8473c', '#2f86de', '#4cb653', '#f28a1d', '#8a5bd6', '#18a7a0', '#e5609b', '#6b7a8f'];
export const ANCHOR_COLOR = '#8d97a5';

export function pieceColor(t: PieceType): string {
  if (t.key.startsWith('a')) return ANCHOR_COLOR;
  const base = WIDTH_COLOR[Math.min(t.w, WIDTH_COLOR.length - 1)];
  return t.tile ? mix(base, '#ffffff', 0.18) : base;
}

export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (f >= 0) {
    r += (255 - r) * f;
    g += (255 - g) * f;
    b += (255 - b) * f;
  } else {
    r *= 1 + f;
    g *= 1 + f;
    b *= 1 + f;
  }
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

export function mix(a: string, b: string, f: number): string {
  const p = (h: string) => {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const A = p(a);
  const B = p(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * f));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

export interface BrickStyle {
  /** Override colour (hint glow, error tint). */
  color?: string;
  alpha?: number;
  /** Draw only the outline, for ghosts on dark spots. */
  ghost?: boolean;
}

/**
 * Draw a piece with its body's top-left at (x, y); `c` is the cell size.
 * Studs stick up above y by about 0.17c.
 */
export function drawPiece(ctx: CanvasRenderingContext2D, t: PieceType, x: number, y: number, c: number, st: BrickStyle = {}) {
  const color = st.color ?? pieceColor(t);
  const anchor = t.key.startsWith('a');
  const W = t.w * c;
  const H = t.h * c;
  const gap = Math.max(0.75, c * 0.025);
  const bx = x + gap;
  const bw = W - gap * 2;
  const by = y + gap * 0.5;
  const bh = H - gap;
  const r = c * 0.09;
  const line = Math.max(1, c * 0.035);
  ctx.save();
  if (st.alpha != null) ctx.globalAlpha *= st.alpha;

  // Studs first, so the body's top edge overlaps their feet.
  if (!t.tile) {
    const sw = c * 0.48;
    const sh = c * 0.17;
    for (let k = 0; k < t.w; k++) {
      const sx = x + k * c + (c - sw) / 2;
      const sy = y - sh + gap;
      const g = ctx.createLinearGradient(sx, 0, sx + sw, 0);
      g.addColorStop(0, shade(color, 0.22));
      g.addColorStop(0.45, shade(color, 0.05));
      g.addColorStop(1, shade(color, -0.22));
      ctx.fillStyle = g;
      rrect(ctx, sx, sy, sw, sh + r, c * 0.07);
      ctx.fill();
      ctx.strokeStyle = shade(color, -0.42);
      ctx.lineWidth = line;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      rrect(ctx, sx + sw * 0.16, sy + sh * 0.18, sw * 0.22, sh * 0.42, sh * 0.2);
      ctx.fill();
    }
  }

  // Body.
  const g = ctx.createLinearGradient(0, by, 0, by + bh);
  g.addColorStop(0, shade(color, t.tile ? 0.3 : 0.16));
  g.addColorStop(Math.min(0.5, (c * 0.5) / bh), color);
  g.addColorStop(1, shade(color, -0.12));
  ctx.fillStyle = g;
  rrect(ctx, bx, by, bw, bh, r);
  ctx.fill();
  // Bottom lip shadow and left/right edge light.
  ctx.save();
  rrect(ctx, bx, by, bw, bh, r);
  ctx.clip();
  ctx.fillStyle = shade(color, -0.24);
  ctx.fillRect(bx, by + bh - c * 0.12, bw, c * 0.12);
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(bx, by, c * 0.08, bh);
  ctx.fillStyle = 'rgba(0,0,0,0.1)';
  ctx.fillRect(bx + bw - c * 0.08, by, c * 0.08, bh);
  if (t.tile) {
    // A glossy streak and the groove near the bottom edge.
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    rrect(ctx, bx + c * 0.16, by + c * 0.1, bw - c * 0.32, c * 0.08, c * 0.04);
    ctx.fill();
    ctx.fillStyle = shade(color, -0.3);
    ctx.fillRect(bx, by + bh - c * 0.26, bw, Math.max(1, c * 0.035));
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(bx + c * 0.1, by + c * 0.07, bw - c * 0.2, Math.max(1, c * 0.04));
  }
  ctx.restore();
  ctx.strokeStyle = shade(color, -0.42);
  ctx.lineWidth = line;
  rrect(ctx, bx, by, bw, bh, r);
  ctx.stroke();

  if (anchor) {
    // Rivets say "fixed".
    ctx.fillStyle = shade(color, -0.35);
    for (const fx of [0.28, W / c - 0.28]) {
      ctx.beginPath();
      ctx.arc(x + fx * c, by + bh * 0.55, c * 0.07, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** The same brick as an inline SVG, for tray buttons. `u` is px per stud. */
export function brickSVG(t: PieceType, u: number): SVGSVGElement {
  const color = pieceColor(t);
  const pad = 2;
  const sh = t.tile ? 0 : u * 0.2;
  const W = t.w * u + pad * 2;
  const H = t.h * u + sh + pad * 2;
  const r = u * 0.12;
  const dark = shade(color, -0.42);
  let studs = '';
  if (!t.tile) {
    const sw = u * 0.5;
    for (let k = 0; k < t.w; k++) {
      const sx = pad + k * u + (u - sw) / 2;
      studs += `<rect x="${sx.toFixed(1)}" y="${pad}" width="${sw.toFixed(1)}" height="${(sh + r).toFixed(1)}" rx="${(u * 0.08).toFixed(1)}" fill="${shade(color, 0.08)}" stroke="${dark}" stroke-width="1.2"/>`;
    }
  }
  const by = pad + sh;
  const bw = t.w * u;
  const bh = t.h * u;
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  const extra = t.tile
    ? `<rect x="${pad + u * 0.18}" y="${by + u * 0.12}" width="${bw - u * 0.36}" height="${u * 0.1}" rx="${u * 0.05}" fill="rgba(255,255,255,.75)"/>` +
      `<rect x="${pad}" y="${by + bh - u * 0.28}" width="${bw}" height="1.2" fill="${shade(color, -0.3)}"/>`
    : `<rect x="${pad + u * 0.12}" y="${by + u * 0.08}" width="${bw - u * 0.24}" height="${Math.max(1, u * 0.05)}" fill="rgba(255,255,255,.4)"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W.toFixed(1)}" height="${H.toFixed(1)}" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" aria-hidden="true">
<defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${shade(color, t.tile ? 0.3 : 0.16)}"/><stop offset=".5" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.16)}"/></linearGradient></defs>
${studs}<rect x="${pad}" y="${by}" width="${bw}" height="${bh}" rx="${r}" fill="url(#${id})" stroke="${dark}" stroke-width="1.4"/>${extra}</svg>`;
  const wrap = document.createElement('span');
  wrap.innerHTML = svg;
  return wrap.firstChild as SVGSVGElement;
}
