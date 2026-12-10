import type { App } from '../app.ts';
import { h, button } from './dom.ts';
import { icon } from './icons.ts';
import { TOTAL, SETS, DAILY_AFTER } from '../catalog.ts';
import { todayKey } from '../daily.ts';

export function wordmark(): HTMLElement {
  const word = (s: string, cls: string) => h(`span.w.${cls}`, {}, ...[...s].map((c, i) => h('span.l', { style: `--i:${i}` }, c)));
  return h('h1.wordmark', { 'aria-label': 'Slot and Slide' }, word('Slot', 'a'), h('span.amp', {}, '&'), word('Slide', 'b'));
}

export function renderTitle(app: App): HTMLElement {
  const ready = app.ready;
  const d = app.progress.d;
  const solved = app.solvedCount();
  const started = solved > 0 || Object.keys(d.partial).length > 0;

  const play = button(
    'primary big',
    ready ? [icon('play'), started ? 'Continue' : 'Play'] : [h('span.spinner'), 'Loading'],
    () => void app.play(app.nextUnsolved()),
  );
  play.disabled = !ready;

  const levels = button('secondary', [icon('grid'), h('span.label', {}, 'Levels'), h('span.badge', {}, icon('star', 'ic sm'), `${app.starCount()}/${TOTAL * 3}`)], () =>
    app.showLevels(),
  );
  levels.disabled = !ready;

  const open = app.dailyOpen();
  const today = todayKey();
  const dailyDone = (d.daily[today] ?? 0) > 0;
  const daily = button(
    open ? 'secondary' : 'secondary locked',
    open
      ? [
          icon('calendar'),
          h('span.label', {}, 'Daily'),
          d.dailyStreak > 0 && (d.dailyLast === today || dailyDone) ? h('span.badge.flame', {}, icon('flame'), String(d.dailyStreak)) : null,
          dailyDone ? h('span.badge.ok', {}, icon('check')) : null,
        ]
      : [icon('lock'), h('span.label', {}, 'Daily'), h('span.badge', {}, `${Math.max(0, DAILY_AFTER - solved)} to go`)],
    () => {
      if (!open) {
        app.toast(`Solve ${DAILY_AFTER - solved} more to open the daily puzzle`);
        return;
      }
      void app.playDaily();
    },
  );
  daily.disabled = !ready;

  const menu = h('div.menu', { 'data-inset': '' }, play, h('div.row', {}, levels, daily));
  const head = h('div.head', { 'data-inset': '' }, wordmark(), h('p.tag', {}, 'Slide every brick in. Lock it with the key.'));
  const away = h('a.away', { href: '../' }, icon('back'), 'All games');
  const corner = h('div.corner', { 'data-inset': '' }, away, app.audioToggles());
  const foot = h('p.foot', {}, `${SETS.length} sets · ${TOTAL} puzzles · a new daily puzzle every day`);
  return h('div.screen.title', {}, h('div.col', {}, head, h('div.spacer'), menu, foot), corner);
}
