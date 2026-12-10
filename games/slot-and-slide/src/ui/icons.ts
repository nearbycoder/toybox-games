// Inline SVG icons, 24x24, drawn in currentColor. Original simple shapes.

const P: Record<string, string> = {
  home: '<path d="M4 11.2 12 4l8 7.2V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" fill="currentColor"/>',
  back: '<path d="M14.5 5 7.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  pause: '<rect x="6" y="5" width="4.2" height="14" rx="1.4" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4" fill="currentColor"/>',
  play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z" fill="currentColor"/>',
  undo: '<path d="M9 14 4 9l5-5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 9H14a5.5 5.5 0 0 1 0 11h-3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  hint: '<path d="M12 2.8a6.6 6.6 0 0 0-3.9 11.9c.6.5.9 1.1.9 1.8V17h6v-.5c0-.7.3-1.3.9-1.8A6.6 6.6 0 0 0 12 2.8z" fill="currentColor"/><rect x="9" y="18.4" width="6" height="2.6" rx="1.3" fill="currentColor"/>',
  brick: '<rect x="3" y="9" width="18" height="11" rx="2" fill="currentColor"/><rect x="5.5" y="5" width="5" height="5" rx="1.6" fill="currentColor"/><rect x="13.5" y="5" width="5" height="5" rx="1.6" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4M18 6.3a8 8 0 0 1 0 11.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  music: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor"/><ellipse cx="16.6" cy="15.4" rx="2.9" ry="2.4" fill="currentColor"/>',
  musicOff: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" opacity=".45"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor" opacity=".45"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
  grid: '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.8" fill="currentColor"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.8" fill="currentColor"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.8" fill="currentColor"/><rect x="13" y="13" width="7.5" height="7.5" rx="1.8" fill="currentColor"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.6" fill="currentColor"/><rect x="5.5" y="10" width="13" height="8.5" rx="1.2" fill="#fff" opacity=".9"/><rect x="7" y="2.8" width="2.4" height="4.4" rx="1.2" fill="currentColor"/><rect x="14.6" y="2.8" width="2.4" height="4.4" rx="1.2" fill="currentColor"/>',
  flame: '<path d="M12.5 2.5c.6 3.2 4.8 5.3 4.8 10.2a5.3 5.3 0 0 1-10.6 0c0-2.4 1.3-4 2.6-5.2.2 1.6.9 2.7 2 3.1-.6-2.9.2-5.7 1.2-8.1z" fill="currentColor"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.4-5.7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M19.5 3.5v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  next: '<path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="currentColor"/><circle cx="12" cy="12" r="3.3" fill="#fff"/>',
  row: '<rect x="3" y="9" width="18" height="6" rx="2" fill="currentColor"/><rect x="3" y="3" width="18" height="3.5" rx="1.4" fill="currentColor" opacity=".3"/><rect x="3" y="17.5" width="18" height="3.5" rx="1.4" fill="currentColor" opacity=".3"/>',
  close: '<path d="M6.5 6.5l11 11m0-11-11 11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="currentColor"/>',
  hand: '<path d="M9.2 3.6a1.7 1.7 0 0 1 3.4 0v6.2l.1-.9a1.6 1.6 0 0 1 3.2.3v1.1a1.6 1.6 0 0 1 3.1.4v1.2a1.5 1.5 0 0 1 2.9.6v4.1c0 3.3-2.7 5.9-6 5.9h-1.6c-2 0-3.8-1-4.9-2.6L5 13.9a1.7 1.7 0 0 1 2.6-2.1l1.6 1.6z" fill="#fff" stroke="#23303e" stroke-width="1.5" stroke-linejoin="round"/>',
  key: '<circle cx="7.5" cy="12" r="4.6" fill="none" stroke="currentColor" stroke-width="2.6"/><path d="M12 12h9M17.5 12v3.6M20.5 12v2.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  turnL: '<path d="M12 2.6 17.6 5.8v6.3L12 15.3l-5.6-3.2V5.8z" fill="currentColor"/><path d="M6.4 5.8 12 9l5.6-3.2M12 9v6.3" fill="none" stroke="#fff" stroke-width="1.2" opacity=".75" stroke-linejoin="round"/><path d="M21.2 13c.5 3.4-3.9 6.6-9.2 6.6-2.9 0-5.4-.8-7.1-2.1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M2.2 15.2l3.9 3.4-4.4 1.4z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  turnR: '<path d="M12 2.6 17.6 5.8v6.3L12 15.3l-5.6-3.2V5.8z" fill="currentColor"/><path d="M6.4 5.8 12 9l5.6-3.2M12 9v6.3" fill="none" stroke="#fff" stroke-width="1.2" opacity=".75" stroke-linejoin="round"/><path d="M2.8 13c-.5 3.4 3.9 6.6 9.2 6.6 2.9 0 5.4-.8 7.1-2.1" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M21.8 15.2l-3.9 3.4 4.4 1.4z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>',
  top: '<path d="M12 3.2 20.5 8 12 12.8 3.5 8z" fill="currentColor"/><path d="M3.5 12.2 12 17l8.5-4.8M3.5 16.2 12 21l8.5-4.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" opacity=".55"/>',
  side: '<path d="M12 3.5 20 8v8.5L12 21l-8-4.5V8z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M4 8l8 4.5L20 8M12 12.5V21" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>',
  cube: '<path d="M12 2.8 20.5 7.5v9L12 21.2 3.5 16.5v-9z" fill="currentColor" opacity=".35"/><path d="M12 2.8 20.5 7.5 12 12.2 3.5 7.5z" fill="currentColor"/><path d="M12 12.2v9" stroke="currentColor" stroke-width="1.6"/>',
};

export function icon(name: keyof typeof P | string, cls = 'ic'): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? ''}</svg>`;
  return wrap.firstChild as SVGSVGElement;
}
