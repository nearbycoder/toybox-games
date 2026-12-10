import type { App } from '../app.ts';
import { h, button } from './dom.ts';
import { icon } from './icons.ts';
import { SETS, TOTAL, SET_UNLOCK } from '../catalog.ts';

export function renderLevels(app: App): HTMLElement {
  const d = app.progress.d;
  const back = button('round', icon('back'), () => app.showTitle(), { 'aria-label': 'Back to title', title: 'Back' });
  const head = h(
    'div.lhead',
    {},
    back,
    h('h2', {}, 'Levels'),
    h('span.badge.big', {}, icon('star', 'ic sm'), `${app.starCount()} / ${TOTAL * 3}`),
  );
  const sets = SETS.map((s, si) => {
    const open = app.setOpen(si);
    const solved = s.entries.filter((e) => app.progress.solved(e.puzzle.id)).length;
    const tiles = s.entries.map((e) => {
      const st = d.stars[e.puzzle.id] ?? 0;
      const can = app.isOpen(e);
      const partial = (d.partial[e.puzzle.id]?.length ?? 0) > 0;
      const t = button(
        `tile${st ? ' done' : ''}${can ? '' : ' shut'}${partial && !st ? ' partial' : ''}`,
        [
          h('span.n', {}, can ? String(e.n + 1) : ''),
          can ? null : icon('lock', 'ic lock'),
          h('span.tstars', {}, ...[0, 1, 2].map((i) => h(`span${i < st ? '.on' : ''}`, {}, icon('star', 'ic')))),
        ],
        () => {
          if (!can) {
            app.toast(open ? 'Solve the puzzle before this one first' : `Solve ${SET_UNLOCK} in ${SETS[si - 1].name} to open this set`);
            return;
          }
          const sc = document.querySelector('.levels .scroll');
          app.levelsScroll = sc ? sc.scrollTop : 0;
          void app.play(e);
        },
        { 'aria-label': `${e.label} ${e.puzzle.name}${st ? `, ${st} stars` : ''}${can ? '' : ', locked'}`, title: can ? e.puzzle.name : 'Locked', style: `--acc:${s.accent}` },
      );
      return t;
    });
    return h(
      `section.set${open ? '' : '.closed'}`,
      { style: `--acc:${s.accent}` },
      h(
        'div.sethead',
        {},
        h('span.setnum', {}, String(si + 1)),
        h('div', {}, h('h3', {}, s.name), h('p', {}, open ? s.tagline : `Solve ${SET_UNLOCK} in ${SETS[si - 1].name} to open`)),
        h('span.count', {}, `${solved}/${s.entries.length}`),
      ),
      h('div.tiles', {}, ...tiles),
    );
  });
  const scroll = h('div.scroll', {}, h('div.inner', {}, ...sets));
  const el = h('div.screen.levels', {}, head, scroll);
  requestAnimationFrame(() => (scroll.scrollTop = app.levelsScroll));
  return el;
}
