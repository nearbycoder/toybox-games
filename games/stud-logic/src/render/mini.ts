import type { Puzzle } from '../catalog';

const SLATE = '#3c4c60';
const BG = '#e7e3d8';
const LINE = '#d2ccbd';

/**
 * A small flat mosaic of a puzzle for menus.
 * solved: the picture in colour. partial: the bricks placed so far in slate.
 * blank: an empty grid.
 */
export function drawMini(
  canvas: HTMLCanvasElement,
  p: Puzzle,
  mode: 'solved' | 'partial' | 'blank',
  partial?: string,
  cssSize = 72,
) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const px = Math.max(2, Math.floor((cssSize * dpr) / Math.max(p.w, p.h)));
  canvas.width = p.w * px;
  canvas.height = p.h * px;
  canvas.style.width = `${(p.w * px) / dpr}px`;
  canvas.style.height = `${(p.h * px) / dpr}px`;
  const g = canvas.getContext('2d')!;
  g.fillStyle = BG;
  g.fillRect(0, 0, canvas.width, canvas.height);
  const studs = px >= 7;
  for (let r = 0; r < p.h; r++)
    for (let c = 0; c < p.w; c++) {
      const i = r * p.w + c;
      let color: string | null = null;
      if (mode === 'solved' && p.solution[i]) color = p.colors[i];
      else if (mode === 'partial' && partial && partial.charCodeAt(i) === 49) color = SLATE;
      const x = c * px;
      const y = r * px;
      if (!color) {
        g.fillStyle = LINE;
        g.fillRect(x + px - 1, y, 1, px);
        g.fillRect(x, y + px - 1, px, 1);
        continue;
      }
      g.fillStyle = color;
      g.fillRect(x, y, px, px);
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.fillRect(x, y + px - Math.max(1, px * 0.12), px, Math.max(1, px * 0.12));
      if (studs) {
        g.beginPath();
        g.arc(x + px / 2, y + px / 2, px * 0.28, 0, Math.PI * 2);
        g.fillStyle = 'rgba(255,255,255,0.28)';
        g.fill();
      }
    }
  return canvas;
}
