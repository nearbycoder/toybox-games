import type { CourseGeom } from '../sim/geom';
import type { Course } from '../sim/types';

const NS = 'http://www.w3.org/2000/svg';

/** The whole course in one strip: deck, gaps, tunnels, rocks, finish, and a cart marker. */
export function profileSvg(g: CourseGeom, course: Course): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-label', `Course map: ${describe(course)}`);
  svg.setAttribute('role', 'img');
  const x0 = g.padX0;
  const x1 = g.endX;
  const yTop = g.maxY + 3.2;
  const yBot = g.pondY;
  const X = (x: number) => ((x - x0) / (x1 - x0)) * 1000;
  const Y = (y: number) => 8 + ((yTop - y) / (yTop - yBot)) * 84;
  const add = (tag: string, attrs: Record<string, string | number>) => {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
    return el;
  };
  add('rect', { x: 0, y: Y(yBot + 0.3), width: 1000, height: 100, class: 'pf-pond' });
  for (const piece of g.pieces) {
    const pts = piece.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`);
    const fill = [...pts, `${X(piece[piece.length - 1].x).toFixed(1)},100`, `${X(piece[0].x).toFixed(1)},100`].join(' ');
    add('polygon', { points: fill, class: 'pf-ground' });
    add('polyline', { points: pts.join(' '), class: 'pf-deck' });
  }
  for (const c of g.ceilings) add('rect', { x: X(c.x0), y: Y(c.y + 0.8), width: X(c.x1) - X(c.x0), height: Y(c.y) - Y(c.y + 0.8), class: 'pf-roof', rx: 3 });
  for (const r of g.rocks) add('rect', { x: X(r.x0), y: 92, width: X(r.x1) - X(r.x0), height: 6, class: 'pf-rocks', rx: 3 });
  const fx = X(g.finishX);
  add('line', { x1: fx, y1: 4, x2: fx, y2: 96, class: 'pf-finish' });
  const m = document.createElementNS(NS, 'g');
  m.setAttribute('class', 'marker');
  m.setAttribute('transform', `translate(${X(g.gridX + course.grid.cols / 2)},0)`);
  const dot = document.createElementNS(NS, 'rect');
  dot.setAttribute('x', '-7');
  dot.setAttribute('y', '2');
  dot.setAttribute('width', '14');
  dot.setAttribute('height', '96');
  dot.setAttribute('rx', '7');
  m.append(dot);
  svg.append(m);
  return svg;
}

function describe(c: Course): string {
  const kinds = new Set(c.track.map((s) => s.t));
  const words: string[] = [];
  if (kinds.has('slope') || kinds.has('ease')) words.push('slopes');
  if (kinds.has('bumps') || kinds.has('bump')) words.push('bumps');
  if (kinds.has('rocks')) words.push('rocks');
  if (kinds.has('gap')) words.push('a gap');
  if (kinds.has('step')) words.push('a drop');
  if (kinds.has('tunnel')) words.push('a low tunnel');
  if (kinds.has('dip')) words.push('a hill');
  return words.join(', ') || 'flat';
}
