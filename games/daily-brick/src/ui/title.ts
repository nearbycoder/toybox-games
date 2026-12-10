// Title: today's three puzzles, the streak, and the way into the archive and
// endless play. A small brick town turns in the [data-town] slot.
import type { App } from '../app';
import { dailyKey, fmtTime, LEVEL_NAME, longDate, shortDate, SIZES, today } from '../catalog';
import { h, button } from './dom';
import { icon } from './icons';
import { logo } from './logo';
import { BRICK } from '../render/bricks';

/** A 5×5 Latin square: the decorative town on the title. */
export const TITLE_TOWN = {
  n: 5,
  heights: [3, 5, 2, 4, 1, 1, 3, 5, 2, 4, 4, 1, 3, 5, 2, 2, 4, 1, 3, 5, 5, 2, 4, 1, 3],
};

export function renderTitle(app: App): HTMLElement {
  const d = app.progress.d;
  const t = today();
  const el = h('div.title-screen');
  // Back to the game picker, beside the sound toggles: the logo rises into the
  // bar's left side in landscape.
  const allGames = h('a.all-games', { href: '../' }, '← All games');
  const top = h('div.top-bar', {}, h('span'), h('div.top-right', {}, allGames, app.audioToggles()));

  const streak = app.progress.currentStreak();
  const solvedToday = app.progress.solvedCount(t);
  const meta = h(
    'div.meta',
    {},
    h('span.date', {}, h('span.long', {}, longDate(t)), h('span.shortd', {}, shortDate(t))),
    h('span.streak', { class: streak ? 'on' : '' }, icon('flame'), streak ? `${streak}-day streak` : 'No streak yet'),
  );

  const tiles = h('div.today');
  for (const n of SIZES) {
    const ms = app.progress.dailyTime(t, n);
    const key = dailyKey(t, n);
    const partial = d.partial[key];
    const tile = button(
      `tile${ms != null ? ' done' : ''}`,
      [
        h('span.mini', { 'aria-hidden': 'true' }, ...miniTowers(n)),
        h('span.size', {}, `${n}×${n}`),
        h('span.lvl', {}, LEVEL_NAME[n]),
        h('span.state', {}, ms != null ? fmtTime(ms) : partial ? 'In progress' : 'Play'),
        ms != null ? h('span.tick', {}, icon('check')) : null,
      ],
      () => app.choose(key),
      { 'aria-label': `Today's ${n} by ${n}${ms != null ? ', solved' : ''}` },
    );
    tiles.append(tile);
  }

  const prim = app.primaryKey();
  const allDone = solvedToday === 3;
  const play = button('primary big', [icon('play'), h('span', {}, prim.label)], () => app.play());
  const note = allDone ? h('p.all-done', {}, icon('star'), 'Full set today! New puzzles tomorrow.') : null;
  const more = h(
    'div.row',
    {},
    button('secondary', [icon('calendar'), h('span', {}, 'Archive')], () => app.showArchive()),
    button('secondary', [icon('infinity'), h('span', {}, 'Endless')], () => app.showEndless()),
    button('secondary', [icon('book'), h('span', {}, 'How to play')], () => app.openPuzzle('lesson')),
  );

  const head = h('div.title-head', {}, logo(), meta);
  const card = h('div.title-card', {}, h('h3.today-label', {}, "Today's puzzles"), tiles, note, play, more);
  el.append(top, h('div.title-body', {}, head, h('div.town-slot', { 'data-town': '' }), card));
  return el;
}

/** A tiny height ladder for a tile: n bars rising in brick colours. */
function miniTowers(n: number): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let v = 1; v <= n; v++) {
    const b = h('i');
    b.style.height = `${(v / 6) * 100}%`;
    b.style.background = BRICK[v];
    out.push(b);
  }
  return out;
}
