// A small picture of a level for the map: the outline, or the player's
// finished build in colour.
import type { Level } from '../logic/model';
import { pieceType } from '../logic/model';
import { drawPiece } from '../render/brick';

export function thumb(level: Level, build: string | undefined, w: number, hgt: number): HTMLCanvasElement {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cv = document.createElement('canvas');
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(hgt * dpr);
  cv.style.width = `${w}px`;
  cv.style.height = `${hgt}px`;
  const ctx = cv.getContext('2d');
  if (!ctx) return cv;
  ctx.scale(dpr, dpr);
  const { W, H, inside, ground } = level;
  const c = Math.min((w - 8) / W, (hgt - 10) / (H + 0.4));
  const ox = (w - W * c) / 2;
  const base = hgt - (hgt - (H + 0.4) * c) / 2 - 0.3 * c;
  // Ground strip.
  for (let x = 0; x < W; x++) {
    ctx.fillStyle = ground[x] ? '#4cb653' : '#5cc8f2';
    ctx.fillRect(ox + x * c, base, c + 0.5, c * 0.3);
  }
  const placed = (build ?? '').split(';').filter(Boolean);
  if (placed.length) {
    for (const a of level.anchors) drawPiece(ctx, { key: `a${a.w}`, w: a.w, h: 1, tile: false }, ox + a.x * c, base - (a.y + 1) * c, c);
    const items = placed
      .map((s) => {
        const [k, pos] = s.split('@');
        const [x, y] = pos.split(',').map(Number);
        return { t: pieceType(k), x, y };
      })
      .sort((a, b) => a.y - b.y);
    for (const it of items) drawPiece(ctx, it.t, ox + it.x * c, base - (it.y + it.t.h) * c, c);
  } else {
    ctx.fillStyle = 'rgba(47,127,224,0.2)';
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) if (inside[y * W + x]) ctx.fillRect(ox + x * c, base - (y + 1) * c, c, c);
    // Outline: every cell edge that borders the outside.
    ctx.strokeStyle = 'rgba(47,100,170,0.75)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    const at = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && inside[y * W + x] === 1;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        if (!at(x, y)) continue;
        const L = ox + x * c;
        const T = base - (y + 1) * c;
        if (!at(x - 1, y)) (ctx.moveTo(L, T), ctx.lineTo(L, T + c));
        if (!at(x + 1, y)) (ctx.moveTo(L + c, T), ctx.lineTo(L + c, T + c));
        if (!at(x, y + 1)) (ctx.moveTo(L, T), ctx.lineTo(L + c, T));
        if (!at(x, y - 1)) (ctx.moveTo(L, T + c), ctx.lineTo(L + c, T + c));
      }
    ctx.stroke();
    for (const a of level.anchors) drawPiece(ctx, { key: `a${a.w}`, w: a.w, h: 1, tile: false }, ox + a.x * c, base - (a.y + 1) * c, c);
  }
  return cv;
}
