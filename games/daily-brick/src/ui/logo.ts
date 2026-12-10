// The wordmark: "DAILY" on a small plate over "BRICK" in five brick tiles.
import { h } from './dom';
import { BRICK } from '../render/bricks';

export function logo(size: 'big' | 'small' = 'big'): HTMLElement {
  const word = h('span.word');
  [...'BRICK'].forEach((ch, i) => {
    const t = h('span.lt', {}, ch);
    t.style.setProperty('--c', BRICK[i + 1]);
    t.style.setProperty('--r', `${[-4, 3, -2, 4, -3][i]}deg`);
    word.append(t);
  });
  return h('h1.logo', { class: size, 'aria-label': 'Daily Brick' }, h('span.daily', {}, 'DAILY'), word);
}
