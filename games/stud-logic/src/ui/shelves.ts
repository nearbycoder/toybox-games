import type { App } from '../app';
import { h, button, formatTime } from './dom';
import { icon } from './icons';
import { shelves, totalShelfPuzzles } from '../catalog';
import { UNLOCK_AT } from '../progress';
import { drawMini } from '../render/mini';

export function renderShelves(app: App, shelfId: string): HTMLElement {
  const d = app.progress.d;
  const idx = Math.max(0, shelves.findIndex((s) => s.id === shelfId));
  const shelf = shelves[idx];
  const unlocked = app.progress.shelfUnlocked(idx);
  const totalSolved = shelves.reduce((n, s) => n + app.progress.solvedIn(s), 0);

  const tabs = h('div.tabs', { role: 'tablist' });
  shelves.forEach((s, i) => {
    const open = app.progress.shelfUnlocked(i);
    const n = app.progress.solvedIn(s);
    const t = button(
      'tab' + (i === idx ? ' on' : '') + (open ? '' : ' locked'),
      [h('span.dot', { style: `background:${s.accent}` }), h('span.label', {}, s.name), open ? h('span.count', {}, `${n}/${s.puzzles.length}`) : icon('lock', 'ic sm')],
      () => app.showShelves(s.id),
      { role: 'tab', 'aria-selected': String(i === idx) },
    );
    tabs.append(t);
  });

  const grid = h('div.tiles');
  shelf.puzzles.forEach((p, i) => {
    const solved = d.solved[p.id] != null;
    const partial = d.partial[p.id];
    const cv = drawMini(document.createElement('canvas'), p, solved ? 'solved' : partial ? 'partial' : 'blank', partial, 84);
    const label = solved ? p.name : `${i + 1}`;
    const tile = button(
      'tile' + (solved ? ' solved' : '') + (unlocked ? '' : ' locked'),
      [
        h('span.art', {}, cv),
        h('span.name', {}, label),
        h('span.meta', {}, solved ? h('span.time', {}, icon('check', 'ic sm'), formatTime(d.solved[p.id])) : `${p.w}×${p.h}`),
      ],
      () => void app.openPuzzle(p.id),
      { 'aria-label': solved ? `${p.name}, solved` : `Puzzle ${i + 1}, ${p.w} by ${p.h}` },
    );
    tile.disabled = !unlocked;
    grid.append(tile);
  });

  const lockNote = unlocked
    ? null
    : h(
        'div.locknote',
        {},
        icon('lock'),
        `Solve ${UNLOCK_AT} puzzles in ${shelves[idx - 1].name} to open this shelf (${app.progress.solvedIn(shelves[idx - 1])}/${UNLOCK_AT}).`,
      );

  const header = h(
    'div.bar',
    {},
    button('round', icon('back'), () => app.showTitle(), { 'aria-label': 'Back' }),
    h('h2', {}, 'Shelves'),
    h('span.pill', {}, icon('star', 'ic sm'), `${totalSolved}/${totalShelfPuzzles}`),
  );

  const view = h('div.screen.shelves', {}, header, tabs, h('div.shelfhead', { style: `--accent:${shelf.accent}` }, h('h3', {}, shelf.name), lockNote), grid);
  requestAnimationFrame(() => {
    const on = tabs.querySelector<HTMLElement>('.on');
    if (on) tabs.scrollLeft = on.offsetLeft - tabs.clientWidth / 2 + on.offsetWidth / 2;
  });
  return view;
}
