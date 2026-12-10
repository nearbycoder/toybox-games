import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { ALL, WORKSHOPS } from '../levels/levels';

export function renderLevels(app: App): HTMLElement {
  const p = app.progress;
  const sections = WORKSHOPS.map((w, wi) => {
    const tiles = w.levels.map((d, li) => {
      const i = ALL.indexOf(d);
      const open = p.unlocked(i);
      const stars = p.d.levels[d.id]?.stars ?? 0;
      const t = button(
        `tile${open ? '' : ' locked'}${stars ? ' done' : ''}`,
        [
          h('span.tn', {}, open ? `${wi + 1}-${li + 1}` : icon('lock')),
          h('span.tname', {}, open ? d.name : 'Locked'),
          h('span.tstars', {}, ...[0, 1, 2].map((k) => h('span', { class: k < stars ? 'on' : '' }, icon('star')))),
        ],
        () => app.play(i),
        { 'aria-label': open ? `Level ${wi + 1}-${li + 1}, ${d.name}, ${stars} stars` : 'Locked level' },
      );
      t.disabled = !open;
      return t;
    });
    return h('section.ws', {}, h('h2', {}, h('span.wsn', {}, String(wi + 1)), w.name, h('small', {}, w.blurb)), h('div.tiles', {}, ...tiles));
  });
  const back = button('iconbtn', icon('back'), () => app.showTitle(), { 'aria-label': 'Back to the title', title: 'Back' });
  const head = h('header.bar', {}, back, h('div.ttl', {}, h('span.name', {}, 'Levels')), h('div.sp'), h('span.total', {}, icon('star'), `${p.starCount}/${ALL.length * 3}`), app.soundButton());
  return h('div.screen.levels', {}, head, h('div.list.scroll', {}, ...sections));
}
