// Inline SVG icons, 24x24, drawn in currentColor. Original simple shapes.

const P: Record<string, string> = {
  turnL: '<path d="M4 13.5A8 4.5 0 0 1 20 13.5" fill="none" stroke="currentColor" stroke-width="2" opacity=".35"/><rect x="8.4" y="3.6" width="7.2" height="7.2" rx="1.5" fill="currentColor"/><path d="M20 13.5A8 4.5 0 0 1 5.07 15.75" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M5 19.3 4.6 15.3 8.6 15.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  turnR: '<g transform="matrix(-1 0 0 1 24 0)"><path d="M4 13.5A8 4.5 0 0 1 20 13.5" fill="none" stroke="currentColor" stroke-width="2" opacity=".35"/><rect x="8.4" y="3.6" width="7.2" height="7.2" rx="1.5" fill="currentColor"/><path d="M20 13.5A8 4.5 0 0 1 5.07 15.75" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M5 19.3 4.6 15.3 8.6 15.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></g>',
  top: '<path d="M12 3.2 20.2 7.4 12 11.6 3.8 7.4z" fill="currentColor"/><path d="M3.8 7.4v8.8l8.2 4.3 8.2-4.3V7.4M12 11.6v8.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" opacity=".55"/>',
  trophy: '<path d="M7 3.5h10v5.2a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 5.2H4.2v1.6A3.2 3.2 0 0 0 7.4 10M17 5.2h2.8v1.6A3.2 3.2 0 0 1 16.6 10" fill="none" stroke="currentColor" stroke-width="1.9"/><rect x="10.8" y="13" width="2.4" height="4" fill="currentColor"/><rect x="7.5" y="17" width="9" height="3.4" rx="1.2" fill="currentColor"/>',
  flip: '<path d="M4 9h13l-3.5-3.5M20 15H7l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  out: '<path d="M12 19V6M6.5 11 12 5.5l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>',
  home: '<path d="M4 11.2 12 4l8 7.2V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" fill="currentColor"/>',
  back: '<path d="M14.5 5 7.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  pause: '<rect x="6" y="5" width="4.2" height="14" rx="1.4" fill="currentColor"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.4" fill="currentColor"/>',
  play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z" fill="currentColor"/>',
  undo: '<path d="M9 7H4V2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.6 7.2A8 8 0 1 1 5 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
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
};

export function icon(name: keyof typeof P | string, cls = 'ic'): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? ''}</svg>`;
  return wrap.firstChild as SVGSVGElement;
}
