// The Stud Logic logo as one SVG: brick-coloured letters with a short
// extrusion and an even ink outline around each letter and its extrusion.
// Used by the title screen.

type Tone = 'o' | 'b' | 'y';
const FACE: Record<Tone, string> = { o: '#f28a1d', b: '#2f78d1', y: '#f7c81e' };
const SIDE: Record<Tone, string> = { o: '#c4650a', b: '#1d559c', y: '#c79a04' };
const INK = '#23303e';

const FONT = '700 100px Fredoka';
const DEPTH = 8; // extrusion, in font units (font size 100)
const OUTLINE = 4.5; // ink outline width
const TRACK = 9; // extra space between letters so outlines never merge
const WORD_GAP = 26; // space between STUD and LOGIC on one line
const SHADOW = 10; // room under the logo for the soft shadow
const LINE_GAP = 8; // stacked: space between STUD's outline and LOGIC's

const WORDS: [string, Tone[]][] = [
  ['STUD', ['o', 'o', 'o', 'o']],
  ['LOGIC', ['b', 'y', 'b', 'y', 'b']],
];

let uid = 0;
let measureCtx: CanvasRenderingContext2D | null = null;

interface Glyph {
  ch: string;
  tone: Tone;
  x: number;
}

interface Line {
  glyphs: Glyph[];
  y: number;
}

function measure(ch: string): TextMetrics {
  measureCtx ||= document.createElement('canvas').getContext('2d');
  const ctx = measureCtx!;
  ctx.font = FONT;
  return ctx.measureText(ch);
}

/** Places each letter by hand (advance + TRACK) and returns the ink box. */
function placeRow(words: [string, Tone[]][]) {
  const glyphs: Glyph[] = [];
  let x = 0;
  let left = Infinity;
  let right = -Infinity;
  let ascent = 0;
  let descent = 0;
  words.forEach(([text, tones], w) => {
    if (w > 0) x += WORD_GAP;
    text.split('').forEach((ch, i) => {
      const m = measure(ch);
      left = Math.min(left, x - m.actualBoundingBoxLeft);
      right = Math.max(right, x + m.actualBoundingBoxRight);
      ascent = Math.max(ascent, m.actualBoundingBoxAscent);
      descent = Math.max(descent, m.actualBoundingBoxDescent);
      glyphs.push({ ch, tone: tones[i], x });
      x += m.width + TRACK;
    });
  });
  return { glyphs, left, right, ascent, descent };
}

function layout(stacked: boolean): { lines: Line[]; box: number[] } {
  const rows = stacked ? WORDS.map((w) => placeRow([w])) : [placeRow(WORDS)];
  const widths = rows.map((r) => r.right - r.left);
  const maxW = Math.max(...widths);
  const lines: Line[] = [];
  let y = 0;
  rows.forEach((r, i) => {
    if (i === 0) y = r.ascent;
    else y += rows[i - 1].descent + DEPTH + OUTLINE * 2 + LINE_GAP + r.ascent;
    const shift = (maxW - widths[i]) / 2 - r.left;
    lines.push({ glyphs: r.glyphs.map((g) => ({ ...g, x: g.x + shift })), y });
  });
  const last = rows[rows.length - 1];
  const p = OUTLINE + 1;
  const bottom = y + last.descent + DEPTH + p + SHADOW;
  return { lines, box: [-p, -p, maxW + p * 2, bottom + p] };
}

function markup(stacked: boolean, id: string): { svg: string; box: number[] } {
  const { lines, box } = layout(stacked);
  const text = (l: Line, dy: number, palette: Record<Tone, string> | null) =>
    `<text y="${(l.y + dy).toFixed(2)}">` +
    l.glyphs
      .map((g) => `<tspan x="${g.x.toFixed(2)}"${palette ? ` fill="${palette[g.tone]}"` : ''}>${g.ch}</tspan>`)
      .join('') +
    `</text>`;
  const outline: string[] = [];
  const side: string[] = [];
  const face: string[] = [];
  for (const l of lines) {
    for (let d = 0; d <= DEPTH; d += 2) outline.push(text(l, d, null));
    for (let d = DEPTH; d >= 1; d -= 1) side.push(text(l, d, SIDE));
    face.push(text(l, 0, FACE));
  }
  const svg =
    `<defs><filter id="${id}" x="-10%" y="-25%" width="120%" height="170%">` +
    `<feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="${INK}" flood-opacity="0.28"/></filter></defs>` +
    `<g font-family="Fredoka, sans-serif" font-weight="700" font-size="100">` +
    `<g filter="url(#${id})" fill="${INK}" stroke="${INK}" stroke-width="${OUTLINE * 2}" stroke-linejoin="round">${outline.join('')}</g>` +
    `<g>${side.join('')}</g>` +
    `<g>${face.join('')}</g>` +
    `</g>`;
  return { svg, box };
}

function paint(el: SVGSVGElement, stacked: boolean) {
  const id = `logo-sh-${++uid}`;
  const { svg, box } = markup(stacked, id);
  el.innerHTML = svg;
  el.setAttribute('viewBox', box.map((n) => n.toFixed(2)).join(' '));
  el.style.aspectRatio = `${box[2].toFixed(2)} / ${box[3].toFixed(2)}`;
}

const fontReady = (): Promise<unknown> =>
  document.fonts ? document.fonts.load(FONT).catch(() => undefined) : Promise.resolve();

/** The logo as an SVG element. It lays out again once the font has loaded. */
export function logo(stacked = false): SVGSVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('class', 'logo');
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('focusable', 'false');
  el.setAttribute('overflow', 'visible');
  paint(el, stacked);
  fontReady().then(() => paint(el, stacked));
  return el;
}
