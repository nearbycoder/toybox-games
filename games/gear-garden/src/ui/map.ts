import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { gardens } from '../levels/catalog';
import { UNLOCK_AT } from '../progress';

function starRow(n: number, of = 3): HTMLElement {
  return h('span.stars', { 'aria-label': `${n} of ${of} stars` }, ...Array.from({ length: of }, (_, i) => icon('star', 'ic st' + (i < n ? ' on' : ''))));
}

export function renderMap(app: App, gardenId: string): HTMLElement {
  const p = app.progress;
  const gi = Math.max(0, gardens.findIndex((g) => g.id === gardenId));
  const g = gardens[gi];

  const tabs = h(
    'div.tabs',
    { role: 'tablist' },
    ...gardens.map((x, i) => {
      const open = p.gardenUnlocked(i);
      const b = button(
        'tab' + (x.id === g.id ? ' on' : '') + (open ? '' : ' locked'),
        [open ? null : icon('lock', 'ic sm'), h('span.label', {}, x.name), open ? h('span.badge', {}, `${p.solvedIn(x)}/${x.levels.length}`) : null],
        () => {
          if (!open) {
            app.toast(`Fix ${UNLOCK_AT} machines in ${gardens[i - 1].name} to open ${x.name}.`);
            return;
          }
          app.showMap(x.id);
        },
        { role: 'tab', 'aria-selected': String(x.id === g.id) },
      );
      return b;
    }),
  );

  const unlocked = p.gardenUnlocked(gi);
  const tiles = h(
    'div.tiles',
    {},
    ...g.levels.map((lv, i) => {
      const stars = p.d.stars[lv.id] ?? 0;
      const open = unlocked && p.levelOpen(lv);
      const inProgress = !stars && !!p.d.partial[lv.id];
      const b = button(
        'tile' + (stars ? ' done' : '') + (open ? '' : ' locked') + (inProgress ? ' wip' : ''),
        [
          h('span.num', {}, String(i + 1)),
          h('span.name', {}, lv.name),
          open ? starRow(stars) : icon('lock', 'ic lk'),
        ],
        () => {
          if (!open) {
            app.toast(unlocked ? 'Fix one of the two machines before this one to open it.' : `Fix ${UNLOCK_AT} machines in ${gardens[gi - 1]?.name} first.`);
            return;
          }
          void app.openLevel(lv.id);
        },
        { 'aria-label': `${i + 1}. ${lv.name}${open ? `, ${stars} stars` : ', locked'}` },
      );
      return b;
    }),
  );

  const top = h(
    'div.maptop',
    {},
    button('round', icon('home'), () => app.showTitle(), { 'aria-label': 'Home' }),
    tabs,
  );
  const head = h(
    'div.maphead',
    {},
    h('h2', {}, g.name),
    h('span.badge.big', {}, icon('star', 'ic sm'), `${p.starsIn(g)}/${g.levels.length * 3}`),
  );
  return h('div.screen.map', {}, top, h('div.mapcard', {}, head, tiles));
}

export { starRow };
