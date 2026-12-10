import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { logo } from './logo';
import { gardens, todayKey, totalLevels, dailyFor } from '../levels/catalog';

export function renderTitle(app: App): HTMLElement {
  const ready = app.ready;
  const d = ready ? app.progress.d : null;
  const solved = ready ? app.progress.gardenSolvedCount() : 0;
  const started = ready && (solved > 0 || Object.keys(d!.partial).length > 0);

  const play = button('primary big', ready ? [icon('play'), started ? 'Continue' : 'Play'] : [h('span.spinner'), 'Loading'], () => app.play());
  play.disabled = !ready;

  const dailyLeft = ready ? app.progress.dailyLeft() : 0;
  const today = todayKey();
  const dailyDone = d?.dailyLast === today;
  const daily = button(
    dailyLeft ? 'secondary locked' : 'secondary',
    dailyLeft
      ? [icon('lock'), h('span.label', {}, 'Daily'), h('span.badge', {}, `${dailyLeft} to go`)]
      : [
          icon('calendar'),
          h('span.label', {}, 'Daily'),
          d && d.dailyStreak > 0 ? h('span.badge.flame', { title: 'Streak' }, icon('flame'), String(d.dailyStreak)) : null,
          dailyDone ? h('span.badge.ok', {}, icon('check')) : null,
        ],
    () => app.playDaily(),
  );
  daily.disabled = !ready || !dailyFor(today);

  const map = button('secondary', [icon('map'), h('span.label', {}, 'Gardens'), ready ? h('span.badge', {}, `${solved}/${totalLevels}`) : null], () => app.showMap());
  map.disabled = !ready;

  const menu = h('div.menu', {}, play, h('div.row', {}, map, daily));
  const head = h('div.head', {}, h('h1.wordmark', { 'aria-label': 'Gear Garden' }, logo(true)), h('p.tag', {}, 'Build tiny machines. Bring the garden back.'));
  const corner = h('div.corner', {}, ready ? app.audioToggles() : null);
  const allGames = h('a.allgames', { href: '../' }, '← All games');
  const foot = h('p.foot', {}, `${gardens.length} gardens · ${totalLevels} machines · a new machine every day`);
  return h('div.screen.title', {}, h('div.col', {}, head, menu, foot), allGames, corner);
}
