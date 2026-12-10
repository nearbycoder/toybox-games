// Inline SVG icons, 24x24, drawn in currentColor. Simple original shapes.

const P: Record<string, string> = {
  home: '<path d="M4 11.2 12 4l8 7.2V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" fill="currentColor"/>',
  back: '<path d="M14.5 5 7.5 12l7 7" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  brick: '<rect x="3" y="9" width="18" height="11" rx="2" fill="currentColor"/><rect x="5.5" y="5" width="5" height="5" rx="1.6" fill="currentColor"/><rect x="13.5" y="5" width="5" height="5" rx="1.6" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4M18 6.3a8 8 0 0 1 0 11.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  music: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor"/><ellipse cx="16.6" cy="15.4" rx="2.9" ry="2.4" fill="currentColor"/>',
  musicOff: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" opacity=".45"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor" opacity=".45"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="currentColor"/>',
  wrench: '<path d="M20.2 6.6a5 5 0 0 1-6.6 6.2l-7 7a2 2 0 0 1-2.8-2.8l7-7a5 5 0 0 1 6.2-6.6l-3 3 .4 2.6 2.6.4z" fill="currentColor"/>',
  flag: '<path d="M6 3v18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M7 4h11.5l-2.6 4 2.6 4H7z" fill="currentColor"/>',
  fast: '<path d="M3.5 6.2v11.6a.8.8 0 0 0 1.3.6l7.2-5.8a.8.8 0 0 0 0-1.2L4.8 5.6a.8.8 0 0 0-1.3.6zM12 6.2v11.6a.8.8 0 0 0 1.3.6l7.2-5.8a.8.8 0 0 0 0-1.2l-7.2-5.8a.8.8 0 0 0-1.3.6z" fill="currentColor"/>',
  hand: '<path d="M9.2 3.6a1.7 1.7 0 0 1 3.4 0v6.2l.1-.9a1.6 1.6 0 0 1 3.2.3v1.1a1.6 1.6 0 0 1 3.1.4v1.2a1.5 1.5 0 0 1 2.9.6v4.1c0 3.3-2.7 5.9-6 5.9h-1.6c-2 0-3.8-1-4.9-2.6L5 13.9a1.7 1.7 0 0 1 2.6-2.1l1.6 1.6z" fill="#fff" stroke="#23303e" stroke-width="1.5" stroke-linejoin="round"/>',
  close: '<path d="M6.5 6.5l11 11m0-11-11 11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.4-5.7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M19.5 3.5v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  next: '<path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z" fill="currentColor"/>',
  boat: '<path d="M3 13.5h18l-2.6 5.2a2 2 0 0 1-1.8 1.1H7.4a2 2 0 0 1-1.8-1.1z" fill="currentColor"/><rect x="8" y="8" width="7" height="4.5" rx="1" fill="currentColor"/><rect x="10.5" y="3.5" width="2" height="5" rx=".8" fill="currentColor"/>',
  helper: '<circle cx="12" cy="7" r="3.6" fill="currentColor"/><path d="M5 21v-2.6A5.4 5.4 0 0 1 10.4 13h3.2A5.4 5.4 0 0 1 19 18.4V21z" fill="currentColor"/><rect x="8" y="2" width="8" height="2.6" rx="1.3" fill="currentColor"/>',
  snap: '<path d="M13.5 2 5 13.5h6L9.5 22 19 9.5h-6.2z" fill="currentColor"/>',
  cargo: '<rect x="3" y="9" width="18" height="11" rx="2" fill="currentColor"/><path d="M3 13h18" stroke="#fff" stroke-width="1.6" opacity=".7"/><path d="M12 2v5M9 4.5 12 7l3-2.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
  lighthouse: '<path d="M9 21l1.2-12h3.6L15 21z" fill="currentColor"/><rect x="9" y="5" width="6" height="4" rx="1" fill="currentColor"/><path d="M8.5 5 12 2l3.5 3z" fill="currentColor"/><path d="M16.5 6.5 22 4.5M16.5 7.5 22 9.5M7.5 6.5 2 4.5M7.5 7.5 2 9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".7"/>',
  sparkle: '<path d="M12 2.5c.7 4.7 2.8 6.8 7.5 7.5-4.7.7-6.8 2.8-7.5 7.5-.7-4.7-2.8-6.8-7.5-7.5 4.7-.7 6.8-2.8 7.5-7.5z" fill="currentColor"/><circle cx="19" cy="19" r="2" fill="currentColor"/>',
  anchor: '<circle cx="12" cy="5" r="2.4" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 7.5V21M8 11h8M4.5 13.5a7.5 7.5 0 0 0 15 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" fill="currentColor"/><circle cx="12" cy="12" r="3.3" fill="#fff"/>',
};

export type IconName = keyof typeof P;

export function icon(name: string, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = 'ico' + (cls ? ' ' + cls : '');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24">${P[name] ?? ''}</svg>`;
  return s;
}
