// Brick colours and the small isometric tower drawn inside a board cell.
import type { World } from '../catalog';

/** Height ladder: 1 red, 2 orange, 3 yellow, 4 green, 5 blue, 6 violet. */
export const BRICK = ['#9aa3ad', '#e8473c', '#f28a1d', '#f6c624', '#4cb653', '#2f86de', '#8a5bd6'];

export interface WorldStyle {
  plate: string;
  plateEdge: string;
  cell: string;
  cellEdge: string;
  ink: string;
  clue: string;
  clueInk: string;
  glow: string;
  bg: string;
  tint: string;
}

export const WORLDS: Record<World, WorldStyle> = {
  sunrise: { plate: '#fbe3c6', plateEdge: '#d9a77c', cell: '#f3d0aa', cellEdge: '#e2b48a', ink: '#5a3424', clue: '#fffaf2', clueInk: '#3a2a2a', glow: '#ffd84a', bg: 'bg_sunrise.jpg', tint: 'rgba(255, 196, 150, .18)' },
  midday: { plate: '#7fd07a', plateEdge: '#3f9a4a', cell: '#69c068', cellEdge: '#4fa553', ink: '#173a22', clue: '#ffffff', clueInk: '#1d3557', glow: '#ffe14d', bg: 'bg_midday.jpg', tint: 'rgba(140, 220, 255, .12)' },
  dusk: { plate: '#3a4a86', plateEdge: '#1f2a58', cell: '#2f3d74', cellEdge: '#24305f', ink: '#f2eaff', clue: '#fff6e6', clueInk: '#2a2350', glow: '#ffcf5a', bg: 'bg_dusk.jpg', tint: 'rgba(60, 30, 110, .18)' },
};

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

export function rrect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const k = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

/**
 * Geometry of a cell tower: footprint diamond width `w`, `bh` px per brick.
 * The tower's lowest point (front corner) sits at `baseY`.
 */
export interface TowerGeom {
  w: number;
  bh: number;
}

/** Draw a tower of `h` bricks (fractional while rising) at (cx, baseY). */
export function drawTower(ctx: CanvasRenderingContext2D, cx: number, baseY: number, g: TowerGeom, h: number, color: string, label: number | null, labelPx: number) {
  const { w, bh } = g;
  const q = w / 4; // half the diamond's height
  const hw = w / 2;
  const bottomC = baseY - q;
  const topC = bottomC - h * bh;
  const left = shade(color, -0.08);
  const right = shade(color, -0.3);
  const top = shade(color, 0.16);
  // Soft contact shadow.
  ctx.fillStyle = 'rgba(20, 20, 40, 0.18)';
  ctx.beginPath();
  ctx.ellipse(cx + w * 0.06, bottomC + q * 0.35, hw * 1.02, q * 1.15, 0, 0, Math.PI * 2);
  ctx.fill();
  // Left face.
  ctx.fillStyle = left;
  ctx.beginPath();
  ctx.moveTo(cx - hw, topC);
  ctx.lineTo(cx, topC + q);
  ctx.lineTo(cx, bottomC + q);
  ctx.lineTo(cx - hw, bottomC);
  ctx.closePath();
  ctx.fill();
  // Right face.
  ctx.fillStyle = right;
  ctx.beginPath();
  ctx.moveTo(cx, topC + q);
  ctx.lineTo(cx + hw, topC);
  ctx.lineTo(cx + hw, bottomC);
  ctx.lineTo(cx, bottomC + q);
  ctx.closePath();
  ctx.fill();
  // Brick seams: a dark line with a light lip under it.
  const whole = Math.floor(h + 1e-6);
  for (let k = 1; k <= whole && k < h + 1e-6; k++) {
    if (k >= h - 1e-6) break;
    const y = bottomC - k * bh;
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = Math.max(1, w * 0.018);
    ctx.beginPath();
    ctx.moveTo(cx - hw, y);
    ctx.lineTo(cx, y + q);
    ctx.lineTo(cx + hw, y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.moveTo(cx - hw, y + 1.2);
    ctx.lineTo(cx, y + q + 1.2);
    ctx.lineTo(cx + hw, y + 1.2);
    ctx.stroke();
  }
  // Top face.
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.moveTo(cx, topC - q);
  ctx.lineTo(cx + hw, topC);
  ctx.lineTo(cx, topC + q);
  ctx.lineTo(cx - hw, topC);
  ctx.closePath();
  ctx.fill();
  // Edge highlights.
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1, w * 0.02);
  ctx.beginPath();
  ctx.moveTo(cx - hw, topC);
  ctx.lineTo(cx, topC + q);
  ctx.lineTo(cx + hw, topC);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.moveTo(cx, topC + q);
  ctx.lineTo(cx, bottomC + q);
  ctx.stroke();
  // One round stud.
  const rx = w * 0.27;
  const ry = rx / 2;
  const sh = Math.max(2, w * 0.085);
  ctx.fillStyle = shade(color, -0.14);
  ctx.beginPath();
  ctx.ellipse(cx, topC, rx, ry, 0, 0, Math.PI);
  ctx.lineTo(cx - rx, topC - sh);
  ctx.ellipse(cx, topC - sh, rx, ry, 0, Math.PI, 0, true);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = shade(color, 0.3);
  ctx.beginPath();
  ctx.ellipse(cx, topC - sh, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = Math.max(1, w * 0.016);
  ctx.beginPath();
  ctx.ellipse(cx, topC - sh, rx * 0.8, ry * 0.8, 0, Math.PI * 1.05, Math.PI * 1.7);
  ctx.stroke();
  if (label != null) {
    ctx.font = `700 ${labelPx}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ly = topC - sh - labelPx * 0.08;
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2.5, labelPx * 0.2);
    ctx.strokeStyle = 'rgba(25, 20, 40, 0.78)';
    ctx.strokeText(String(label), cx, ly);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(String(label), cx, ly);
  }
}

/** Sprite cache for whole towers (keyed by height, size and scale). */
export class TowerSprites {
  private map = new Map<string, { c: HTMLCanvasElement; ox: number; oy: number }>();
  get(h: number, g: TowerGeom, labelPx: number, dpr: number) {
    const key = `${h}|${g.w.toFixed(1)}|${g.bh.toFixed(2)}|${labelPx.toFixed(1)}|${dpr}`;
    let s = this.map.get(key);
    if (s) return s;
    const pad = Math.ceil(labelPx * 0.6) + 4;
    const W = g.w * 1.15 + pad * 2;
    const H = g.w / 2 + h * g.bh + g.w * 0.12 + labelPx + pad * 2;
    const c = document.createElement('canvas');
    c.width = Math.ceil(W * dpr);
    c.height = Math.ceil(H * dpr);
    const x = c.getContext('2d')!;
    x.scale(dpr, dpr);
    const ox = W / 2;
    const oy = H - pad;
    drawTower(x, ox, oy, g, h, BRICK[h], h, labelPx);
    s = { c, ox, oy };
    if (this.map.size > 80) this.map.clear();
    this.map.set(key, s);
    return s;
  }
  clear() {
    this.map.clear();
  }
}
