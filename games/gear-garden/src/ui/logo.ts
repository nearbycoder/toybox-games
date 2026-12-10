// The Gear Garden wordmark: a sunflower-yellow gear with a sprout growing
// through its hub, beside the name in rounded type. Pure SVG, so the store
// art and the title share one drawing.

function gearPath(cx: number, cy: number, r: number, teeth: number): string {
  const root = r * 0.8;
  const pts: string[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const w = (Math.PI / teeth) * 0.55;
    const seq: [number, number][] = [
      [a - w * 1.25, root],
      [a - w * 0.7, r],
      [a + w * 0.7, r],
      [a + w * 1.25, root],
    ];
    for (const [an, rr] of seq) pts.push(`${(cx + Math.cos(an) * rr).toFixed(1)},${(cy + Math.sin(an) * rr).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}

const INK = '#2c4a1e';

export function logoSvg(stacked = true): string {
  const gear = gearPath(70, 92, 62, 12);
  const sprout = `
    <path d="M70 100 C70 70 70 50 70 34" stroke="#3f8f2f" stroke-width="9" stroke-linecap="round" fill="none"/>
    <path d="M70 52 C58 26 30 22 14 30 C24 52 48 60 70 52Z" fill="#6cc04a" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>
    <path d="M70 40 C82 16 108 10 124 18 C116 40 92 48 70 40Z" fill="#8ad35c" stroke="${INK}" stroke-width="5" stroke-linejoin="round"/>`;
  const gearEl = `
    <path d="${gear}" fill="#ffc22e" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>
    <circle cx="70" cy="92" r="22" fill="#fff3c4" stroke="${INK}" stroke-width="6"/>
    <circle cx="70" cy="92" r="8" fill="${INK}"/>`;
  const text = (x: number, y: number, s: string, size: number, fill: string) =>
    `<text x="${x}" y="${y}" font-family="Fredoka, 'Trebuchet MS', sans-serif" font-weight="700" font-size="${size}" fill="${fill}" stroke="${INK}" stroke-width="${size * 0.13}" stroke-linejoin="round" paint-order="stroke" letter-spacing="1">${s}</text>`;
  if (stacked) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 468 190" role="img" aria-label="Gear Garden">
      ${gearEl}${sprout}
      ${text(150, 88, 'Gear', 84, '#ffd64a')}
      ${text(150, 170, 'Garden', 84, '#8ad35c')}
    </svg>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 690 170" role="img" aria-label="Gear Garden">
    ${gearEl}${sprout}
    ${text(148, 128, 'Gear', 80, '#ffd64a')}
    ${text(345, 128, 'Garden', 80, '#8ad35c')}
  </svg>`;
}

export function logo(stacked = true): HTMLElement {
  const wrap = document.createElement('span');
  wrap.className = 'logo';
  wrap.innerHTML = logoSvg(stacked);
  return wrap;
}
