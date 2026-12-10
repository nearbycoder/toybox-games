// Archive: a month calendar back to the first daily. Three marks per day
// (one per size), gold for a full set. A day opens a sheet with its three.
import type { App } from '../app';
import { addDays, dailyKey, EPOCH, fmtTime, LEVEL_NAME, longDate, monthName, parseDate, SIZES, today } from '../catalog';
import { h, button } from './dom';
import { icon } from './icons';
import { BRICK } from '../render/bricks';

const WEEK = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

const monthOf = (date: string) => date.slice(0, 7);
function shiftMonth(m: string, k: number): string {
  const [y, mm] = m.split('-').map(Number);
  const d = new Date(y, mm - 1 + k, 1, 12);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function renderArchive(app: App): HTMLElement {
  const t = today();
  const first = monthOf(EPOCH);
  const last = monthOf(t);
  let month = app.archiveMonth && app.archiveMonth >= first && app.archiveMonth <= last ? app.archiveMonth : last;
  const el = h('div.list-screen.archive');
  const grid = h('div.cal', { role: 'grid' });
  const label = h('h3.month');
  const prev = button('round small', icon('chevL'), () => go(-1), { 'aria-label': 'Previous month' });
  const next = button('round small', icon('chevR'), () => go(1), { 'aria-label': 'Next month' });

  let solvedDays = 0;
  let sets = 0;
  for (const [date, day] of Object.entries(app.progress.d.daily)) {
    const k = Object.keys(day).length;
    if (k) solvedDays++;
    if (k === 3 && date) sets++;
  }

  const go = (k: number) => {
    const m = shiftMonth(month, k);
    if (m < first || m > last) return;
    month = m;
    app.archiveMonth = m;
    draw();
  };

  const draw = () => {
    const [y, mm] = month.split('-').map(Number);
    label.textContent = `${monthName(mm - 1)} ${y}`;
    prev.disabled = month <= first;
    next.disabled = month >= last;
    grid.replaceChildren(...WEEK.map((w) => h('span.wd', {}, w)));
    const d1 = `${month}-01`;
    const lead = (parseDate(d1).getDay() + 6) % 7;
    for (let i = 0; i < lead; i++) grid.append(h('span.pad'));
    for (let date = d1; monthOf(date) === month; date = addDays(date, 1)) {
      const day = Number(date.slice(8));
      if (date < EPOCH || date > t) {
        grid.append(h('span.day.off', {}, String(day)));
        continue;
      }
      const done = SIZES.map((n) => app.progress.dailyTime(date, n) != null);
      const full = done.every(Boolean);
      const marks = h('span.marks', { 'aria-hidden': 'true' });
      SIZES.forEach((n, i) => {
        const m = h('i', { class: done[i] ? 'on' : '' });
        if (done[i]) m.style.background = BRICK[n];
        marks.append(m);
      });
      const cls = `day${full ? ' full' : ''}${date === t ? ' is-today' : ''}`;
      grid.append(
        button(cls, [h('span.dn', {}, String(day)), marks], () => openDay(app, date), {
          'aria-label': `${longDate(date)}: ${done.filter(Boolean).length} of 3 solved`,
        }),
      );
    }
  };
  draw();

  el.append(
    h('div.list-head', {}, button('round', icon('back'), () => app.showTitle(), { 'aria-label': 'Back' }), h('h2', {}, 'Archive'), app.audioToggles()),
    h(
      'div.list-body.scroll',
      {},
      h('div.cal-card', {}, h('div.cal-nav', {}, prev, label, next), grid),
      h(
        'div.stats',
        {},
        h('span', {}, h('b', {}, String(solvedDays)), solvedDays === 1 ? ' day played' : ' days played'),
        h('span', {}, h('b', {}, String(sets)), sets === 1 ? ' full set' : ' full sets'),
        h('span', {}, h('b', {}, String(app.progress.d.bestStreak)), ' best streak'),
      ),
      h('p.fine', {}, 'Every day since 1 January 2026 has three puzzles. Solve all three for a gold day.'),
    ),
  );
  return el;
}

function openDay(app: App, date: string) {
  const panel = h('div.panel.day-sheet', { role: 'dialog', 'aria-label': longDate(date) });
  panel.append(h('div.panel-head', {}, h('h2', {}, date === today() ? 'Today' : longDate(date)), button('round small', icon('close'), () => app.closeModal(), { 'aria-label': 'Close' })));
  for (const n of SIZES) {
    const ms = app.progress.dailyTime(date, n);
    const key = dailyKey(date, n);
    const partial = app.progress.d.partial[key];
    const sw = h('span.sw');
    sw.style.background = BRICK[n];
    panel.append(
      button(
        `opt${ms != null ? ' done' : ''}`,
        [sw, h('span.l', {}, h('b', {}, `${n}×${n} · ${LEVEL_NAME[n]}`), h('small', {}, ms != null ? `Solved in ${fmtTime(ms)} · play again` : partial ? 'In progress' : 'Not played yet')), icon(ms != null ? 'check' : 'play')],
        () => app.choose(key),
      ),
    );
  }
  app.openModal(panel);
}
