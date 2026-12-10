import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { logo } from './logo';
import { shelves, todayKey, totalShelfPuzzles, dailyFor } from '../catalog';

export function wordmark(): HTMLElement {
  return h('h1.wordmark', { 'aria-label': 'Stud Logic' }, logo());
}

export function renderTitle(app: App): HTMLElement {
  const ready = app.ready;
  const d = app.progress.d;
  const solvedCount = app.progress.shelfSolvedCount();
  const dailyLeft = app.progress.dailyLeft();
  const started = ready && (solvedCount > 0 || Object.keys(d.partial).length > 0);

  const play = button(
    'primary big',
    ready ? [icon('play'), started ? 'Continue' : 'Play'] : [h('span.spinner'), 'Loading'],
    () => app.play(),
  );
  play.disabled = !ready;

  const today = todayKey();
  const dailyDone = d.dailyLast === today;
  const daily = button(
    dailyLeft ? 'secondary locked' : 'secondary',
    dailyLeft
      ? [
          icon('lock'),
          h('span.label', {}, 'Daily'),
          // One line, like the Shelves badge: a two-line badge threw the row's
          // alignment off. The unlock toast names the board size instead.
          h('span.badge', {}, `${dailyLeft} to go`),
        ]
      : [
          icon('calendar'),
          h('span.label', {}, 'Daily'),
          d.dailyStreak > 0 ? h('span.badge.flame', { title: 'Streak' }, icon('flame'), String(d.dailyStreak)) : null,
          dailyDone ? h('span.badge.ok', {}, icon('check')) : null,
          // Show the grid size before entry, so a newcomer knows what they're in for.
          !dailyDone && !(d.dailyStreak > 0) && dailyFor(today) ? h('span.badge', {}, `${dailyFor(today)!.w}×${dailyFor(today)!.h}`) : null,
        ],
    () => app.playDaily(),
  );
  daily.disabled = !ready;

  const shelvesBtn = button(
    'secondary',
    [icon('grid'), h('span.label', {}, 'Shelves'), ready ? h('span.badge', {}, `${solvedCount}/${totalShelfPuzzles}`) : null],
    () => app.showShelves(),
  );
  shelvesBtn.disabled = !ready;

  const menu = h('div.menu', { 'data-inset': '' }, play, h('div.row', {}, shelvesBtn, daily));
  const head = h('div.head', { 'data-inset': '' }, wordmark(), h('p.tag', {}, 'Picture logic, brick by brick'));
  const away = h('a.away', { href: '../' }, icon('back'), 'All games');
  const corner = h('div.corner', { 'data-inset': '' }, away, ready ? app.audioToggles() : null);
  const shelfCount = h('p.foot', {}, `${shelves.length} shelves · ${totalShelfPuzzles} puzzles · a new mosaic every day`);
  return h('div.screen.title', {}, h('div.col', {}, head, menu, shelfCount), corner);
}
