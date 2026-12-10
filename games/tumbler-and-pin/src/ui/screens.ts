// The DOM screens: title, job board, key cabinet, and the cards that open
// and close each job.

import type { App } from '../app';
import { allLocks, days, type LockSpec } from '../locks/catalog';
import { moveWord } from '../locks/mech';
import type { Family } from '../locks/types';
import { h, button } from './dom';
import { icon } from './icons';
import { keySvg } from './keys';

export const FAM_LABEL: Record<Family, string> = {
  pins: 'Pin tumbler',
  wafer: 'Wafer',
  lever: 'Lever',
  disc: 'Disc detainer',
  dial: 'Combination',
};

function famChips(lock: LockSpec): HTMLElement {
  return h('div.fams', {}, ...lock.stages.map((s) => h(`span.fam.f-${s.family}`, {}, FAM_LABEL[s.family])));
}

function starRow(n: number, max = 3): HTMLElement {
  const row = h('div.stars', { 'aria-label': `${n} of ${max} stars` });
  for (let i = 0; i < max; i++) row.append(icon('star', i < n ? 'ic on' : 'ic'));
  return row;
}

function initials(who: string): string {
  const name = who.split(',')[0].replace(/^(Mrs?\.|Ms\.|Dr\.|Old|Captain|Madame)\s+/i, '');
  return name.trim().charAt(0).toUpperCase();
}

// ---------- title ----------

export function renderTitle(app: App): HTMLElement {
  const p = app.progress;
  const solved = p.solvedCount();
  const next = allLocks.find((l) => l.id === p.nextLock());
  const playLabel = solved === 0 ? 'Play' : solved >= allLocks.length ? 'Play again' : 'Continue';
  const play = button('primary big', [icon('play'), h('span', {}, playLabel)], () => app.play(), { 'aria-label': playLabel });
  const sub = next && solved < allLocks.length ? h('p.next', {}, `Next job: ${next.what}`) : h('p.next', {}, 'Every lock in town is open!');
  const newKeys = p.d.newKeys.length;
  const cab = button('soft', [icon('cabinet'), h('span', {}, 'Key cabinet'), newKeys ? h('b.badge', {}, String(newKeys)) : null], () => app.showCabinet());
  const jobs = button('soft', [icon('list'), h('span', {}, 'Job board')], () => app.showJobs());
  const stats = h('p.stats', {}, `${solved}/${allLocks.length} locks · `, icon('star', 'ic tiny'), ` ${p.stars()}/${allLocks.length * 3}`);
  const card = h(
    'div.titlecard',
    { 'data-inset': '' },
    h('h1.logo', {}, h('span', {}, 'Tumbler'), h('i', {}, '&'), h('span', {}, 'Pin')),
    h('p.tag', {}, 'Be the town locksmith'),
    h('div.menu', {}, play, sub, h('div.row', {}, jobs, cab)),
    h('div.foot', {}, stats, app.audioToggles()),
  );
  return h(
    'div.title',
    {},
    h('div.titlebg', { style: 'background-image:url(./title.jpg)' }),
    card,
    h('a.allgames', { href: '../' }, '← All games'),
  );
}

// ---------- job board ----------

export function renderJobs(app: App): HTMLElement {
  const p = app.progress;
  const d = p.d;
  const nextId = p.nextLock();
  const bar = h(
    'header.bar',
    {},
    button('icon', icon('back'), () => app.showTitle(), { 'aria-label': 'Back to title', title: 'Back (Esc)' }),
    h('h2', {}, 'Job board'),
    h('span.sum', {}, `${p.solvedCount()}/${allLocks.length} · `, icon('star', 'ic tiny'), ` ${p.stars()}`),
    button('icon', [icon('cabinet'), d.newKeys.length ? h('b.badge', {}, String(d.newKeys.length)) : null], () => app.showCabinet(), {
      'aria-label': 'Key cabinet',
      title: 'Key cabinet',
    }),
  );
  const list = h('div.scroll.daylist');
  let idx = 0;
  for (const day of days) {
    const cards = h('div.cards');
    for (const lock of day.locks) {
      const i = idx++;
      const open = p.unlocked(i);
      const rec = d.solved[lock.id];
      const card = button(
        `card${open ? '' : ' locked'}${lock.id === nextId && !rec ? ' next' : ''}${rec ? ' done' : ''}`,
        [
          h('span.swatch', { style: `background:${lock.color}` }, initials(lock.who)),
          h('span.txt', {}, h('strong', {}, lock.what), h('span.who', {}, lock.who.split(',')[0])),
          h(
            'span.cmeta',
            {},
            famChips(lock),
            rec ? starRow(rec.stars) : open ? h('span.go', {}, lock.id === nextId ? 'Next' : 'Ready') : h('span.lockic', {}, icon('lock')),
          ),
        ],
        () => {
          if (!open) {
            app.audio.play('invalid');
            app.toast('Finish an earlier job to take this one.');
            return;
          }
          void app.openLock(lock.id);
        },
        { 'data-lock': lock.id, 'aria-label': `${lock.what} for ${lock.who}${open ? '' : ' (locked)'}` },
      );
      cards.append(card);
    }
    list.append(h('section.day', {}, h('h3', {}, day.title), h('p', {}, day.blurb), cards));
  }
  const el = h('div.jobs', {}, bar, list);
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') app.showTitle();
    // Arrow keys move between job cards.
    const cardsAll = [...el.querySelectorAll<HTMLButtonElement>('button.card')];
    const at = cardsAll.indexOf(document.activeElement as HTMLButtonElement);
    if (['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) {
      const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
      const n = at < 0 ? cardsAll.findIndex((c) => c.dataset.lock === nextId) : Math.max(0, Math.min(cardsAll.length - 1, at + dir));
      cardsAll[n]?.focus();
      cardsAll[n]?.scrollIntoView({ block: 'nearest' });
    }
  });
  return el;
}

// ---------- key cabinet ----------

export function renderCabinet(app: App): HTMLElement {
  const p = app.progress;
  const d = p.d;
  const fresh = new Set(d.newKeys);
  const got = allLocks.filter((l) => d.solved[l.id]).length;
  const bar = h(
    'header.bar',
    {},
    button('icon', icon('back'), () => app.showTitle(), { 'aria-label': 'Back to title', title: 'Back (Esc)' }),
    h('h2', {}, 'Key cabinet'),
    h('span.sum', {}, `${got}/${allLocks.length} keys`),
    button('icon', icon('list'), () => app.showJobs(), { 'aria-label': 'Job board', title: 'Job board' }),
  );
  const board = h('div.board');
  allLocks.forEach((lock) => {
    const rec = d.solved[lock.id];
    const hook = button(
      `hook${rec ? ' got' : ''}${fresh.has(lock.id) ? ' new' : ''}`,
      [
        h('span.peg'),
        h('span.k', { html: rec ? keySvg(lock, { size: 92, tag: true }) : keySvg({ ...lock, color: '#3d6f6f' }, { size: 92 }) }),
        h('span.lbl', {}, rec ? lock.who.split(',')[0] : '?'),
      ],
      () => {
        if (!rec) {
          app.toast(`Open the ${lock.what.toLowerCase()} to earn this key.`);
          return;
        }
        app.openModal(keyCard(app, lock), () => app.closeModal());
      },
      { 'aria-label': rec ? `${lock.who}: ${lock.what} key` : 'Empty hook' },
    );
    board.append(hook);
  });
  if (fresh.size) {
    p.store.update((s) => {
      s.newKeys = [];
    });
  }
  const el = h('div.cabinet', {}, bar, h('div.scroll.cabwrap', {}, h('div.case', {}, board)));
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') app.showTitle();
  });
  return el;
}

function keyCard(app: App, lock: LockSpec): HTMLElement {
  const rec = app.progress.d.solved[lock.id];
  const word = lock.stages.length > 1 ? 'moves' : moveWord(lock.stages[0]);
  return h(
    'div.panel.keycard',
    {},
    h('div.bigkey', { html: keySvg(lock, { size: 150 }) }),
    h('h2', {}, lock.what),
    h('p.who', {}, lock.who),
    famChips(lock),
    rec ? starRow(rec.stars) : null,
    rec ? h('p.meta', {}, `Best: ${rec.moves} ${word}`) : null,
    h(
      'div.row',
      {},
      button('soft', 'Close', () => app.closeModal()),
      button('primary', [icon('restart'), h('span', {}, 'Open it again')], () => void app.openLock(lock.id)),
    ),
  );
}

// ---------- job cards ----------

export function introCard(app: App, lock: LockSpec, start: () => void): HTMLElement {
  const rec = app.progress.d.solved[lock.id];
  const n = lock.stages.length;
  return h(
    'div.panel.intro',
    {},
    h(
      'div.cust',
      {},
      h('span.avatar', { style: `background:${lock.color}` }, initials(lock.who)),
      h('div', {}, h('strong', {}, lock.who), h('span', {}, lock.what)),
    ),
    h('blockquote', {}, `“${lock.say}”`),
    famChips(lock),
    n > 1 ? h('p.meta', {}, `${n} mechanisms, one after another.`) : null,
    rec ? h('div.best', {}, 'Your best: ', starRow(rec.stars)) : null,
    h(
      'div.row',
      {},
      button('icon soft', icon('list'), () => app.showJobs(lock.id), { 'aria-label': 'Job board', title: 'Job board' }),
      button('primary', [icon('key'), h('span', {}, "I'm on it")], start),
    ),
  );
}

export function rewardCard(
  app: App,
  lock: LockSpec,
  r: { stars: number; moves: number; par: number; first: boolean },
  go: { next: () => void; again: () => void; jobs: () => void },
): HTMLElement {
  const word = lock.stages.length > 1 ? 'moves' : moveWord(lock.stages[0]);
  const stars = starRow(0);
  const icons = [...stars.querySelectorAll('svg')];
  for (let i = 0; i < r.stars; i++) {
    window.setTimeout(() => {
      icons[i]?.classList.add('on', 'pop');
      app.audio.play('star', { rate: 1 + i * 0.12 });
    }, 450 + i * 330);
  }
  const tip =
    r.stars < 3
      ? h('p.tip', {}, `Open it in ${r.par} ${word} or fewer for three stars.`)
      : h('p.tip.gold', {}, r.moves < r.par ? 'Better than par!' : 'Par! A clean job.');
  const panel = h(
    'div.panel.reward',
    {},
    h('div.keyswing', { html: keySvg(lock, { size: 132 }) }),
    h('h2', {}, `${lock.what}: open!`),
    h('blockquote', {}, `“${lock.thanks}”`, h('cite', {}, lock.who.split(',')[0])),
    stars,
    h('p.meta', {}, `${r.moves} ${word} · par ${r.par}`),
    tip,
    r.first ? h('p.newkey', {}, icon('cabinet', 'ic tiny'), ' New key for your cabinet') : null,
    h(
      'div.row',
      {},
      button('icon soft', icon('list'), go.jobs, { 'aria-label': 'Job board', title: 'Job board' }),
      r.stars < 3 ? button('icon soft', icon('restart'), go.again, { 'aria-label': 'Try again', title: 'Try again' }) : null,
      button('primary', [h('span', {}, 'Next customer'), icon('next')], go.next),
    ),
  );
  return panel;
}

export function finaleCard(app: App): HTMLElement {
  const p = app.progress;
  return h(
    'div.panel.finale',
    {},
    h('div.keyfan', { html: allLocks.slice(-5).map((l) => keySvg(l, { size: 110 })).join('') }),
    h('h2', {}, 'Master locksmith!'),
    h('p', {}, 'Every lock in town is open, and every key hangs in your cabinet. The whole town owes you a bun.'),
    h('p.meta', {}, icon('star', 'ic tiny'), ` ${p.stars()} of ${allLocks.length * 3} stars`),
    h(
      'div.row',
      {},
      button('soft', [icon('home'), h('span', {}, 'Title')], () => app.showTitle()),
      button('primary', [icon('cabinet'), h('span', {}, 'Key cabinet')], () => app.showCabinet()),
    ),
  );
}
