import type { App } from '../app';
import { h, button } from './dom';
import { icon } from './icons';
import { COURSES } from '../courses';
import { todayKey } from '../progress';

/** Wordmark: two words, the second riding on a little wavy water line. */
export function wordmark(): HTMLElement {
  return h(
    'h1.wordmark',
    { 'aria-label': 'Fishbowl Express' },
    h('span.w1', {}, 'Fishbowl'),
    h('span.w2', {}, 'Express'),
    h('span.fishmark', { 'aria-hidden': 'true' }, icon('fish')),
  );
}

export function renderTitle(app: App): HTMLElement {
  const ready = app.ready;
  const d = app.progress.d;
  const delivered = app.progress.deliveredCount();
  const dailyLeft = app.progress.dailyLeft();
  const started = ready && (delivered > 0 || !!d.lastCourse);

  const play = button('primary big', ready ? [icon('play'), started ? 'Continue' : 'Play'] : [h('span.spinner'), 'Loading'], () => app.play(), {
    'data-id': 'play',
  });
  play.disabled = !ready;

  const today = todayKey();
  const dailyDone = d.dailyLast === today;
  const daily = button(
    dailyLeft ? 'secondary locked' : 'secondary',
    dailyLeft
      ? [icon('lock'), h('span.label', {}, 'Daily'), h('span.badge', {}, `${dailyLeft} to go`)]
      : [
          icon('calendar'),
          h('span.label', {}, 'Daily'),
          d.dailyStreak > 0 ? h('span.badge.flame', { title: 'Streak' }, icon('flame'), String(d.dailyStreak)) : null,
          dailyDone ? h('span.badge.ok', {}, icon('check')) : null,
        ],
    () => app.playDaily(),
    { 'data-id': 'daily' },
  );
  daily.disabled = !ready;

  const courses = button('secondary', [icon('grid'), h('span.label', {}, 'Courses'), ready ? h('span.badge', {}, `${delivered}/${COURSES.length}`) : null], () => app.showMap(), {
    'data-id': 'courses',
  });
  courses.disabled = !ready;

  const menu = h('div.menu', {}, play, h('div.row', {}, courses, daily));
  const head = h('div.head', {}, wordmark(), h('p.tag', {}, 'Build a cart. Carry the fish. Spill as little as you can.'));
  const corner = h('div.corner', {}, ready ? app.audioToggles() : null);
  const foot = h('p.foot', {}, `3 worlds · ${COURSES.length} courses · a new daily course every day`);
  const allGames = h('a.allgames', { href: '../' }, '← All games');
  return h('div.screen.title', {}, h('div.col', {}, head, menu, h('div.footrow', {}, foot, allGames)), corner);
}
