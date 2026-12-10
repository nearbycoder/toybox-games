// Keys for the cabinet and the reward card, drawn as SVG. Each lock family has
// its own key shape; pin locks get a blade cut to the pin heights you found.

import type { LockSpec } from '../locks/catalog';
import type { PinsDef } from '../locks/pins';

function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(c * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/** An SVG key, 120 x 300 view box, hanging from the top of its bow. */
export function keySvg(lock: LockSpec, opts: { size?: number; tag?: boolean } = {}): string {
  const fam = lock.stages[lock.stages.length - 1].family;
  const c = lock.color;
  const dark = shade(c, 0.62);
  const light = shade(c, 1.25);
  const pins = lock.stages.find((s) => s.family === 'pins') as PinsDef | undefined;
  let blade = '';
  let bow = '';
  if (fam === 'lever' || fam === 'dial') {
    // Skeleton key: ring bow, long shaft, stepped bit.
    bow = `<circle cx="60" cy="52" r="34" fill="${c}" stroke="${dark}" stroke-width="5"/><circle cx="60" cy="52" r="17" fill="#fff8" stroke="${dark}" stroke-width="4"/>`;
    blade = `<rect x="53" y="84" width="14" height="176" rx="5" fill="${c}" stroke="${dark}" stroke-width="4"/>
      <path d="M67 214 h26 v12 h-10 v12 h12 v14 h-28z" fill="${c}" stroke="${dark}" stroke-width="4" stroke-linejoin="round"/>`;
  } else if (fam === 'disc') {
    bow = `<rect x="22" y="16" width="76" height="70" rx="24" fill="${c}" stroke="${dark}" stroke-width="5"/><circle cx="60" cy="42" r="10" fill="#fff8" stroke="${dark}" stroke-width="4"/>`;
    blade = `<path d="M44 84 h32 v150 l-8 10 l8 10 l-8 10 h-24 z" fill="${c}" stroke="${dark}" stroke-width="4" stroke-linejoin="round"/>
      <path d="M60 96 v148" stroke="${dark}" stroke-width="3" opacity=".5"/>`;
  } else {
    // Flat cut key: bitting from the pin heights (or a fixed pattern for wafers).
    const cuts = pins ? pins.cuts : [2, 3, 1, 3, 2];
    let d = 'M50 92 h20 ';
    let y = 104;
    const step = 150 / cuts.length;
    for (const cut of cuts) {
      const depth = 8 + cut * 7;
      d += `L${70 + 30 - depth} ${y + step * 0.25} L${70 + 30 - depth} ${y + step * 0.6} L${100} ${y + step} `;
      y += step;
    }
    d += `L84 ${y + 18} L50 ${y + 18} Z`;
    bow = `<path d="M60 10 C96 10 104 34 104 50 C104 70 88 88 60 88 C32 88 16 70 16 50 C16 34 24 10 60 10Z" fill="${c}" stroke="${dark}" stroke-width="5"/><circle cx="60" cy="34" r="9" fill="#fff8" stroke="${dark}" stroke-width="4"/>`;
    blade = `<path d="${d}" fill="${c}" stroke="${dark}" stroke-width="4" stroke-linejoin="round"/><path d="M58 104 v${y - 90}" stroke="${light}" stroke-width="4" opacity=".6"/>`;
  }
  const tag = opts.tag
    ? `<path d="M60 52 L96 20" stroke="#8a6d4a" stroke-width="2"/><rect x="88" y="4" width="30" height="20" rx="4" fill="#fffaf0" stroke="#8a6d4a" stroke-width="2" transform="rotate(-20 103 14)"/>`
    : '';
  const s = opts.size ?? 80;
  return `<svg class="key" width="${(s * 120) / 300}" height="${s}" viewBox="0 0 120 300" aria-hidden="true">${blade}${bow}<circle cx="44" cy="40" r="6" fill="#fff" opacity=".45"/>${tag}</svg>`;
}
