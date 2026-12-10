// Title: the wordmark ("OVER" hangs out past "HANG"), the self-building demo,
// and the ways in.
import { ENDLESS_AFTER, type App } from '../app';
import { ALL } from '../logic/levels';
import { WIDTH_COLOR } from '../render/brick';
import { h, button } from './dom';
import { icon } from './icons';

export function logo(): HTMLElement {
  const row = (word: string, colors: number[], cls: string) => {
    const r = h('span.lrow', { class: cls });
    [...word].forEach((ch, i) => {
      const b = h('span.lb', {}, ch);
      b.style.setProperty('--c', WIDTH_COLOR[colors[i]]);
      r.append(b);
    });
    return r;
  };
  return h('h1.logo', { 'aria-label': 'Overhang' }, row('OVER', [3, 2, 1, 4], 'over'), row('HANG', [5, 6, 3, 2], 'hang'));
}

export function renderTitle(app: App): HTMLElement {
  const d = app.progress.d;
  const solved = app.solvedCount();
  const stars = Object.keys(d.stars).filter((k) => !k.startsWith('e')).length;
  const top = h('div.top-bar', {}, h('a.all-games', { href: '../' }, '← All games'), app.audioToggles());
  const started = solved > 0 || !!d.last;
  const play = button('primary big', [icon('play'), h('span', {}, started ? 'Continue' : 'Play')], () => app.play());
  const levels = button('secondary', [icon('grid'), h('span', {}, 'Levels')], () => app.showMap());
  const endlessOpen = solved >= ENDLESS_AFTER;
  const endless = button(
    endlessOpen ? 'secondary' : 'secondary locked',
    [icon(endlessOpen ? 'infinity' : 'lock'), h('span', {}, 'Endless'), endlessOpen ? null : h('small.need', {}, `${solved}/${ENDLESS_AFTER}`)],
    () => {
      if (endlessOpen) app.openEndless();
      else app.toast(`Build ${ENDLESS_AFTER} levels to open Endless.`);
    },
    { 'aria-disabled': String(!endlessOpen) },
  );
  const meta = solved ? h('p.meta', {}, `${solved}/${ALL.length} built`, h('span.dot', {}, '·'), icon('star'), `${stars}`) : h('p.meta', {}, `${ALL.length} levels · 5 sets · endless`);
  const head = h('div.title-head', {}, logo(), h('p.tagline', {}, 'Fill the outline. Every brick must grip a stud below.'));
  const card = h('div.title-card', {}, play, h('div.row', {}, levels, endless), meta);
  return h('div.title-screen', {}, top, h('div.title-body', {}, head, h('div.demo-slot', { 'data-demo': '' }), card));
}
