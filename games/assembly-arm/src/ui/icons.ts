// Inline SVG icons, 24x24, drawn in currentColor. Simple original shapes.
// UI icons shared in style with the other Toybox games; command icons are new.

const P: Record<string, string> = {
  back: '<path d="M14.5 5 7.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z" fill="currentColor"/>',
  undo: '<path d="M9 7H4V2" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.6 7.2A8 8 0 1 1 5 16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>',
  hint: '<path d="M12 2.8a6.6 6.6 0 0 0-3.9 11.9c.6.5.9 1.1.9 1.8V17h6v-.5c0-.7.3-1.3.9-1.8A6.6 6.6 0 0 0 12 2.8z" fill="currentColor"/><rect x="9" y="18.4" width="6" height="2.6" rx="1.3" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4M18 6.3a8 8 0 0 1 0 11.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  music: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor"/><ellipse cx="16.6" cy="15.4" rx="2.9" ry="2.4" fill="currentColor"/>',
  musicOff: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" opacity=".45"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor" opacity=".45"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
  grid: '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1.8" fill="currentColor"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1.8" fill="currentColor"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1.8" fill="currentColor"/><rect x="13" y="13" width="7.5" height="7.5" rx="1.8" fill="currentColor"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.4-5.7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M19.5 3.5v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  next: '<path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  trash: '<path d="M5 7h14l-1.2 13a1.5 1.5 0 0 1-1.5 1.4H7.7a1.5 1.5 0 0 1-1.5-1.4z" fill="currentColor"/><rect x="3.5" y="4" width="17" height="2.6" rx="1.3" fill="currentColor"/><rect x="9.5" y="2" width="5" height="3" rx="1" fill="currentColor"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="currentColor"/>',
  hand: '<path d="M9.2 3.6a1.7 1.7 0 0 1 3.4 0v6.2l.1-.9a1.6 1.6 0 0 1 3.2.3v1.1a1.6 1.6 0 0 1 3.1.4v1.2a1.5 1.5 0 0 1 2.9.6v4.1c0 3.3-2.7 5.9-6 5.9h-1.6c-2 0-3.8-1-4.9-2.6L5 13.9a1.7 1.7 0 0 1 2.6-2.1l1.6 1.6z" fill="#fff" stroke="#23303e" stroke-width="1.5" stroke-linejoin="round"/>',
  close: '<path d="M6.5 6.5l11 11m0-11-11 11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="currentColor"/><circle cx="12" cy="12" r="3.3" fill="#fff"/>',
  cmdG: '<rect x="5" y="2.5" width="14" height="4" rx="1.5" fill="currentColor"/><path d="M7 6.5v6.5l3 2.2M17 6.5v6.5l-3 2.2" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M12 13.2V8.4M9.8 10.6 12 8.4l2.2 2.2" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="9" y="15" width="6" height="6" rx="1.2" fill="currentColor"/>',
  cmdD: '<rect x="5" y="2.5" width="14" height="4" rx="1.5" fill="currentColor"/><path d="M7.5 6.5 5 11M16.5 6.5 19 11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M12 8.5v5.5M9.6 11.8 12 14.2l2.4-2.4" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="8" y="16" width="8" height="5.5" rx="1.2" fill="currentColor"/>',
  cmdL: '<path d="M19 12H6M11 6l-6 6 6 6" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  cmdR: '<path d="M5 12h13M13 6l6 6-6 6" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  cmdT: '<rect x="8.5" y="5.5" width="7" height="13" rx="1.6" fill="currentColor" opacity=".55"/><rect x="5.5" y="9.5" width="13" height="5" rx="1.4" fill="currentColor"/><path d="M4 7.5A9 9 0 0 1 16.5 3.6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="m13.6 2.2 3.3 1.3-1.2 3.3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  cmdH: '<path d="M4 5v14" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M20 12H8.5M13 7l-5 5 5 5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  cmdE: '<path d="M20 5v14" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M4 12h11.5M11 7l5 5-5 5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  cmdS: '<circle cx="9.5" cy="10" r="5.2" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="m13.4 13.9 3.2 3.2" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M17 6.5h4M19.4 4.3 21.5 6.5l-2.1 2.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  rep: '<path d="M5 13a7 7 0 0 1 12-5.4M19 11a7 7 0 0 1-12 5.4" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/><path d="M17.6 3.6v4.6H13M6.4 20.4v-4.6H11" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  step: '<path d="M5 5.6v12.8a1 1 0 0 0 1.5.86l9.2-6.4a1 1 0 0 0 0-1.72L6.5 4.74A1 1 0 0 0 5 5.6z" fill="currentColor"/><rect x="16.6" y="5" width="3" height="14" rx="1.2" fill="currentColor"/>',
  speed: '<path d="M3 6.4v11.2a.9.9 0 0 0 1.4.74L12 13v4.6a.9.9 0 0 0 1.4.74l8-5.6a.9.9 0 0 0 0-1.48l-8-5.6A.9.9 0 0 0 12 6.4V11L4.4 5.66A.9.9 0 0 0 3 6.4z" fill="currentColor"/>',
  reset: '<path d="M6 5.5v13" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" fill="none"/><path d="M18.5 6.2v11.6a.8.8 0 0 1-1.2.7L9.4 12.7a.8.8 0 0 1 0-1.4l7.9-5.8a.8.8 0 0 1 1.2.7z" fill="currentColor"/>',
  minus: '<path d="M6 12h12" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  plus: '<path d="M6 12h12M12 6v12" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  left: '<path d="M14.5 5 7.5 12l7 7" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
  right: '<path d="M9.5 5l7 7-7 7" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>',
};

export function icon(name: string, cls = 'ic'): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? ''}</svg>`;
  return wrap.firstChild as SVGSVGElement;
}
