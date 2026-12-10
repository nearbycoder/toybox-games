import type { BoxDef } from '../logic/types';
import { BOXES } from '../boxes';
import { boxSave, store } from '../progress';
import { button, formatTime, h } from './dom';
import { icon } from './icons';

export interface TitleHost {
  trophyIcon(def: BoxDef): string;
  select(id: string): void;
  play(id: string): void;
  toggleSfx(): void;
  toggleMusic(): void;
}

/** Can this box be played yet? Each opens after the one before it. */
export function unlocked(i: number): boolean {
  if (i === 0) return true;
  return boxSave(BOXES[i - 1].id).done;
}

export function renderTitle(host: TitleHost, selected: string): HTMLElement {
  const d = store.get();
  const sel = BOXES.find((b) => b.id === selected) ?? BOXES[0];
  const ss = boxSave(sel.id);
  const going = !!ss.state && (ss.state.taken.length > 0 || ss.state.open.length > 0);

  const cards = h('div.cards', { role: 'list' });
  BOXES.forEach((b, i) => {
    const save = boxSave(b.id);
    const open = unlocked(i);
    const status = !open
      ? `Open ${BOXES[i - 1].name.replace(/^The /, 'the ')} first`
      : save.done
        ? `Opened · best ${formatTime((save.best ?? 0) * 1000)}`
        : save.state && save.state.taken.length
          ? 'In progress'
          : b.blurb;
    const img = h('img.trophy', { src: host.trophyIcon(b), alt: '' });
    const card = button(
      `card${b.id === sel.id ? ' on' : ''}${open ? '' : ' locked'}${save.done ? ' done' : ''}`,
      [h('span.tro', {}, img, open ? null : icon('lock', 'ic lockic')), h('span.txt', {}, h('b', {}, b.name), h('span', {}, status))],
      () => (open ? host.select(b.id) : undefined),
      { role: 'listitem', 'aria-label': `${b.name}: ${status}`, 'data-box': b.id },
    );
    card.style.setProperty('--c', `var(--${b.shell.main})`);
    if (!open) card.setAttribute('aria-disabled', 'true');
    cards.append(card);
  });

  const play = button('primary big', [icon('play'), going ? 'Continue' : ss.done ? 'Play again' : 'Play'], () => host.play(sel.id), { 'data-play': sel.id });
  const trophies = BOXES.filter((b) => boxSave(b.id).done).length;

  return h(
    'div.title',
    {},
    h(
      'div.head',
      {},
      h('a.back', { href: '../' }, '← All games'),
      h(
        'div.toggles',
        {},
        button('icon', icon(d.sfx ? 'sound' : 'soundOff'), () => host.toggleSfx(), { 'aria-label': d.sfx ? 'Sound off' : 'Sound on' }),
        button('icon', icon(d.music ? 'music' : 'musicOff'), () => host.toggleMusic(), { 'aria-label': d.music ? 'Music off' : 'Music on' }),
      ),
    ),
    h(
      'div.logo',
      {},
      h('h1', {}, h('span.b1', {}, 'Brick'), ' ', h('span.b2', {}, 'Box')),
      h('p', {}, 'Turn the box. Find the latch. Build what’s missing.'),
    ),
    h('div.foot', {}, h('p.shelf', {}, icon('trophy'), `${trophies} of ${BOXES.length} trophies on your shelf`), cards, play),
  );
}
