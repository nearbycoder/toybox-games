// Toy-brick drawing for the stage canvas.
import type { Color } from '../sim/sim';

export const HEX: Record<Color, string> = {
  r: '#e8473c',
  y: '#f6c324',
  b: '#2f80e0',
  g: '#3aa84b',
  w: '#eef1f4',
  o: '#f5801f',
};

export const COLOR_NAME: Record<Color, string> = { r: 'red', y: 'yellow', b: 'blue', g: 'green', w: 'white', o: 'orange' };

function parse(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** amt > 0 lightens toward white, < 0 darkens toward black. */
export function shade(hex: string, amt: number, alpha = 1): string {
  const [r, g, b] = parse(hex);
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  const f = (c: number) => Math.round(c + (t - c) * p);
  return `rgba(${f(r)},${f(g)},${f(b)},${alpha})`;
}

export function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/**
 * A toy brick whose box is (x, y, w, h) in pixels, top-left origin. `studs`
 * is the number of studs along the top (0 for none).
 */
export function drawBrick(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, u: number, color: Color, studs: number, alpha = 1) {
  const base = HEX[color];
  const pad = Math.max(0.6, u * 0.02);
  x += pad;
  w -= pad * 2;
  h -= pad;
  y += pad;
  ctx.save();
  ctx.globalAlpha *= alpha;
  // studs first, so the body's top edge sits over their feet
  const sw = u * 0.46;
  const sh = u * 0.15;
  const cw = w / Math.max(1, studs);
  for (let i = 0; i < studs; i++) {
    const sx = x + cw * (i + 0.5) - sw / 2;
    roundRect(ctx, sx, y - sh, sw, sh + u * 0.06, u * 0.05);
    ctx.fillStyle = shade(base, 0.12);
    ctx.fill();
    ctx.fillStyle = shade(base, 0.45, 0.55);
    ctx.fillRect(sx + sw * 0.16, y - sh + u * 0.03, sw * 0.22, sh * 0.55);
    ctx.strokeStyle = shade(base, -0.38);
    ctx.lineWidth = Math.max(1, u * 0.025);
    ctx.stroke();
  }
  roundRect(ctx, x, y, w, h, u * 0.08);
  const gr = ctx.createLinearGradient(0, y, 0, y + h);
  gr.addColorStop(0, shade(base, 0.22));
  gr.addColorStop(Math.min(0.5, (u * 0.22) / h), base);
  gr.addColorStop(1, shade(base, -0.12));
  ctx.fillStyle = gr;
  ctx.fill();
  ctx.strokeStyle = shade(base, -0.4);
  ctx.lineWidth = Math.max(1, u * 0.03);
  ctx.stroke();
  // edge light and bottom shadow
  ctx.save();
  roundRect(ctx, x, y, w, h, u * 0.08);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.fillRect(x + u * 0.05, y + u * 0.05, Math.max(1, u * 0.05), h - u * 0.16);
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(x, y + h - u * 0.09, w, u * 0.09);
  ctx.restore();
  ctx.restore();
}

/** A blueprint outline of a brick: tinted fill, white dashed edge. */
export function drawGhost(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, u: number, color: Color, studs: number, mode: 'fill' | 'line' | 'both', pulse = 0) {
  const base = HEX[color];
  const pad = u * 0.06;
  ctx.save();
  if (mode !== 'line') {
    roundRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, u * 0.08);
    ctx.fillStyle = shade(base, 0.42, 0.86 + pulse * 0.1);
    ctx.fill();
  }
  if (mode !== 'fill') {
    ctx.setLineDash([u * 0.14, u * 0.09]);
    ctx.lineWidth = Math.max(1.5, u * 0.05);
    ctx.strokeStyle = `rgba(255,255,255,${0.85 + pulse * 0.15})`;
    roundRect(ctx, x + pad, y + pad, w - pad * 2, h - pad * 2, u * 0.08);
    ctx.stroke();
    const cw = (w - pad * 2) / Math.max(1, studs);
    for (let i = 0; i < studs; i++) {
      const sx = x + pad + cw * (i + 0.5) - u * 0.2;
      ctx.beginPath();
      ctx.moveTo(sx, y + pad);
      ctx.lineTo(sx, y + pad - u * 0.1);
      ctx.lineTo(sx + u * 0.4, y + pad - u * 0.1);
      ctx.lineTo(sx + u * 0.4, y + pad);
      ctx.stroke();
    }
    // a colour dot so the blueprint reads even under a wrong brick
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, u * 0.11, 0, Math.PI * 2);
    ctx.fillStyle = base;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = Math.max(1.2, u * 0.035);
    ctx.stroke();
  }
  ctx.restore();
}
