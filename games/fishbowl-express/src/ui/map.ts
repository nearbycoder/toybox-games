import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { COURSES } from '../courses';
import { WORLDS } from '../progress';
import type { WorldId } from '../sim/types';

const ACCENT: Record<WorldId, string> = { backyard: '#36b24a', playroom: '#ff8a1f', boardwalk: '#2f9be0' };

export function renderMap(app: App, world: WorldId): HTMLElement {
  const pr = app.progress;
  const tabs = h('div.tabs', { role: 'tablist' });
  for (const w of WORLDS) {
    const open = pr.worldOpen(w.id);
    const list = COURSES.filter((c) => c.world === w.id);
    const n = list.filter((c) => pr.delivered(c.id)).length;
    tabs.append(
      button(
        'tab' + (w.id === world ? ' on' : '') + (open ? '' : ' locked'),
        [h('span.dot', { style: `background:${ACCENT[w.id]}` }), h('span.label', {}, w.name), open ? h('span.count', {}, `${n}/${list.length}`) : icon('lock', 'ic sm')],
        () => app.showMap(w.id),
        { role: 'tab', 'aria-selected': String(w.id === world), 'data-id': `tab-${w.id}` },
      ),
    );
  }
  const grid = h('div.tiles');
  const list = COURSES.filter((c) => c.world === world);
  for (const c of list) {
    const open = pr.unlocked(c.id);
    const s = pr.course(c.id);
    const stars = h('span.stars');
    for (const bit of [1, 2, 4]) stars.append(h('span', { class: s.stars & bit ? 'got' : 'miss' }, icon('star', 'ic sm')));
    const tile = button(
      'tile' + (s.stars & 1 ? ' done' : '') + (open ? '' : ' locked'),
      [h('span.num', {}, c.label), h('span.name', {}, c.name), open ? stars : icon('lock', 'ic sm'), c.newPart && open ? h('span.new', {}, 'New part') : null],
      () => void app.openCourse(c.id),
      { 'data-id': `tile-${c.id}`, 'aria-label': `${c.label} ${c.name}${open ? `, ${pr.starCount(c.id)} stars` : ', locked'}` },
    );
    tile.disabled = !open;
    grid.append(tile);
  }
  const wi = WORLDS.findIndex((w) => w.id === world);
  const lockNote = pr.worldOpen(world)
    ? h('p.worldparts', {}, `Parts: ${WORLDS[wi].parts}`)
    : h('div.locknote', {}, icon('lock'), `Deliver ${list[0] ? COURSES[COURSES.indexOf(list[0]) - 1]?.label : ''} to open ${WORLDS[wi].name}.`);
  const header = h(
    'div.bar',
    {},
    button('round', icon('back'), () => app.showTitle(), { 'aria-label': 'Back', 'data-id': 'back' }),
    h('h2', {}, 'Courses'),
    h('span.pill', {}, icon('star', 'ic sm'), `${pr.totalStars()}/${COURSES.length * 3}`),
  );
  const view = h('div.screen.map', { style: `--accent:${ACCENT[world]}` }, header, tabs, lockNote, grid);
  requestAnimationFrame(() => {
    const on = tabs.querySelector<HTMLElement>('.on');
    if (on) tabs.scrollLeft = on.offsetLeft - tabs.clientWidth / 2 + on.offsetWidth / 2;
  });
  return view;
}
