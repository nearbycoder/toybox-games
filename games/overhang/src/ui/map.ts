// The level map: one shelf per set, each level a tile with its outline (or
// your finished build), its stars, and a lock while it's still closed.
import { ENDLESS_AFTER, type App } from '../app';
import { SETS, getLevel } from '../logic/levels';
import { h, button } from './dom';
import { icon } from './icons';
import { thumb } from './thumb';

export function renderMap(app: App): HTMLElement {
  const d = app.progress.d;
  const top = h(
    'div.top-bar',
    {},
    button('round', icon('home'), () => app.showTitle(), { 'aria-label': 'Title screen' }),
    h('h2.map-title', {}, 'Levels'),
    app.audioToggles(),
  );
  const scroll = h('div.scroll.map');
  let focus: HTMLElement | null = null;
  SETS.forEach((s, si) => {
    const ids = s.levels.map((_, li) => `${si + 1}-${li + 1}`);
    const built = ids.filter((id) => d.solved[id]).length;
    const starred = ids.filter((id) => d.stars[id]).length;
    const tiles = h('div.tiles');
    ids.forEach((id, li) => {
      const open = app.isOpen(id);
      const level = getLevel(id)!;
      const kids: (Node | null)[] = [
        open ? thumb(level, d.builds[id], 92, 66) : h('span.locked-ic', {}, icon('lock')),
        h('span.tl', {}, h('b', {}, id), ` ${s.levels[li].name}`),
        d.stars[id] ? h('span.tstar', { 'aria-label': 'star' }, icon('star')) : null,
        d.solved[id] && !d.stars[id] ? h('span.tdone', {}, icon('check')) : null,
      ];
      const b = button(`tile${open ? '' : ' locked'}${d.solved[id] ? ' done' : ''}`, kids as Node[], () => {
        if (open) app.openLevel(id);
        else app.toast('Build the levels before this one to open it.');
      }, { 'aria-label': `Level ${id}, ${s.levels[li].name}${d.solved[id] ? ', built' : ''}${d.stars[id] ? ', star' : ''}${open ? '' : ', locked'}` });
      if (!focus && open && !d.solved[id]) focus = b;
      tiles.append(b);
    });
    const sec = h(
      'section.set',
      { 'data-set': String(si) },
      h(
        'header',
        {},
        h('div', {}, h('h3', {}, `${si + 1}. ${s.name}`), h('p', {}, s.idea)),
        h('span.prog', {}, `${built}/${ids.length}`, h('span.sp', {}, icon('star'), String(starred))),
      ),
      tiles,
    );
    scroll.append(sec);
  });
  const solved = app.solvedCount();
  const endlessOpen = solved >= ENDLESS_AFTER;
  scroll.append(
    h(
      'section.set.endless',
      {},
      h('header', {}, h('div', {}, h('h3', {}, 'Endless'), h('p', {}, endlessOpen ? `Fresh builds, forever. Next: #${d.endless}` : `Build ${ENDLESS_AFTER} levels to open.`))),
      button(endlessOpen ? 'primary' : 'secondary locked', [icon(endlessOpen ? 'infinity' : 'lock'), h('span', {}, endlessOpen ? `Play #${d.endless}` : 'Locked')], () => {
        if (endlessOpen) app.openEndless();
      }),
    ),
  );
  const el = h('div.map-screen', {}, top, scroll);
  requestAnimationFrame(() => {
    const sec = scroll.querySelector(`[data-set="${app.mapSet}"]`) as HTMLElement | null;
    if (sec && app.mapSet > 0) scroll.scrollTop = sec.offsetTop - 8;
    (focus as HTMLElement | null)?.focus({ preventScroll: true });
  });
  return el;
}
