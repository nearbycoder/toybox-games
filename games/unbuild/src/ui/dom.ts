type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | ((e: Event) => void) | undefined | null>;

/** Tiny element builder: h('button.primary', { onclick }, 'Play'). */
export function h<K extends keyof HTMLElementTagNameMap>(
  spec: K | `${K}.${string}` | `${K}#${string}`,
  attrs: Attrs = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const [tagAndId, ...classes] = spec.split('.');
  const [tag, id] = tagAndId.split('#');
  const el = document.createElement(tag as K);
  if (id) el.id = id;
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'class') el.className += ' ' + String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c != null && c !== false) el.append(c);
  return el;
}

export function clear(el: Element) {
  while (el.firstChild) el.removeChild(el.firstChild);
}

/** Every button press makes a soft click (wired once by the app). */
export const ui = { tap: () => {} };

export function button(
  cls: string,
  content: Child | Child[],
  onClick: () => void,
  attrs: Attrs = {},
): HTMLButtonElement {
  const kids = Array.isArray(content) ? content : [content];
  // `cls` may name several classes the way h() tags do: 'round.hintbtn'.
  const b = h('button', { type: 'button', class: cls.split('.').filter(Boolean).join(' '), ...attrs }, ...kids);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    if (b.disabled) return;
    // Mouse/touch clicks drop focus so Space and Enter go back to the board.
    if ((e as MouseEvent).detail > 0) b.blur();
    ui.tap();
    onClick();
  });
  return b;
}

export function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}
