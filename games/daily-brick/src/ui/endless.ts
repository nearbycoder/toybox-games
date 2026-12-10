// Endless: a fresh generated puzzle at each level, with counts and bests.
import type { App } from '../app';
import { fmtTime, LEVEL_NAME, SIZES } from '../catalog';
import { h, button } from './dom';
import { icon } from './icons';
import { BRICK } from '../render/bricks';

const BLURB: Record<number, string> = {
  4: 'Quick and friendly. Clues and singles are enough.',
  5: 'Look along whole lines to see what fits.',
  6: 'Six heights, fewer clues. Line reasoning needed.',
};

export function renderEndless(app: App): HTMLElement {
  const el = h('div.list-screen.endless');
  const cards = h('div.cards');
  for (const n of SIZES) {
    const e = app.progress.d.endless[n];
    const key = app.endlessNext(n);
    const partial = app.progress.d.partial[key];
    const bars = h('span.mini', { 'aria-hidden': 'true' });
    for (let v = 1; v <= n; v++) {
      const b = h('i');
      b.style.height = `${(v / 6) * 100}%`;
      b.style.background = BRICK[v];
      bars.append(b);
    }
    cards.append(
      button(
        'card',
        [
          bars,
          h('span.l', {}, h('b', {}, `${LEVEL_NAME[n]} · ${n}×${n}`), h('small', {}, BLURB[n])),
          h('span.r', {}, h('span.count', {}, `${e.solved} solved`), h('span.best', {}, e.best != null ? `Best ${fmtTime(e.best)}` : '—'), h('span.go', {}, partial ? 'Continue' : `Play #${e.at + 1}`, icon('next'))),
        ],
        () => app.choose(key),
      ),
    );
  }
  el.append(
    h('div.list-head', {}, button('round', icon('back'), () => app.showTitle(), { 'aria-label': 'Back' }), h('h2', {}, 'Endless'), app.audioToggles()),
    h('div.list-body.scroll', {}, cards, h('p.fine', {}, 'Every endless puzzle has one answer you can reach by logic, no guessing.')),
  );
  return el;
}
