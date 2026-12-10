// Inline SVG icons, 24x24. Original simple shapes.

const P: Record<string, string> = {
  home: '<path d="M4 11.2 12 4l8 7.2V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" fill="currentColor"/>',
  menu: '<rect x="4" y="5.5" width="16" height="2.8" rx="1.4" fill="currentColor"/><rect x="4" y="10.6" width="16" height="2.8" rx="1.4" fill="currentColor"/><rect x="4" y="15.7" width="16" height="2.8" rx="1.4" fill="currentColor"/>',
  play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2z" fill="currentColor"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 8.8a4.5 4.5 0 0 1 0 6.4M18 6.3a8 8 0 0 1 0 11.4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="m15.5 9.5 5 5m0-5-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  music: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor"/><ellipse cx="16.6" cy="15.4" rx="2.9" ry="2.4" fill="currentColor"/>',
  musicOff: '<path d="M9 17.5V6.2l10-2.2v11.3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" opacity=".45"/><ellipse cx="6.6" cy="17.6" rx="2.9" ry="2.4" fill="currentColor" opacity=".45"/><path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.4" fill="currentColor"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5" fill="none" stroke="currentColor" stroke-width="2.4"/>',
  next: '<path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>',
  close: '<path d="M6.5 6.5l11 11m0-11-11 11" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
  restart: '<path d="M20 12a8 8 0 1 1-2.4-5.7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M19.5 3.5v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  coin: '<circle cx="12" cy="12" r="9.5" fill="#f7b91f"/><circle cx="12" cy="12" r="7.2" fill="#ffd451"/><path d="M12 7.2v9.6M9.4 9.2h4a1.8 1.8 0 0 1 0 3.6h-2.8a1.8 1.8 0 0 0 0 3.6h4" fill="none" stroke="#d48a0a" stroke-width="1.9" stroke-linecap="round"/>',
  // Upgrades.
  scoop: '<path d="M4.5 10.5h15l-1.6 7.2a3 3 0 0 1-2.9 2.3H9a3 3 0 0 1-2.9-2.3z" fill="currentColor"/><rect x="10.8" y="2.5" width="2.4" height="8.5" rx="1.2" fill="currentColor"/><rect x="7" y="13" width="3" height="3" rx=".7" fill="#fff" opacity=".85"/><rect x="11.2" y="13" width="3" height="3" rx=".7" fill="#fff" opacity=".85"/>',
  helpers: '<circle cx="12" cy="13.5" r="7" fill="currentColor"/><rect x="7.2" y="11" width="9.6" height="4.6" rx="2.3" fill="#1d2a44"/><circle cx="10" cy="13.3" r="1.1" fill="#7ff5ee"/><circle cx="14" cy="13.3" r="1.1" fill="#7ff5ee"/><rect x="11.2" y="3.4" width="1.6" height="4" fill="currentColor"/><rect x="7" y="2.4" width="10" height="2" rx="1" fill="currentColor"/>',
  chain: '<rect x="2.5" y="9" width="6" height="6" rx="1.4" fill="currentColor"/><rect x="9" y="9" width="6" height="6" rx="1.4" fill="currentColor" opacity=".75"/><rect x="15.5" y="9" width="6" height="6" rx="1.4" fill="currentColor" opacity=".5"/><path d="M4 6.5c3-3 13-3 16 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-dasharray="2 2.5"/>',
  magnet: '<path d="M5 4h4.4v8a2.6 2.6 0 0 0 5.2 0V4H19v8a7 7 0 0 1-14 0z" fill="currentColor"/><rect x="5" y="4" width="4.4" height="3.4" fill="#e9edf5"/><rect x="14.6" y="4" width="4.4" height="3.4" fill="#e9edf5"/>',
  turbo: '<path d="M13.5 2.5 5 13.5h6l-1.5 8 8.5-11h-6z" fill="currentColor"/>',
  treasure: '<path d="M3.5 10.5h17V19a1.6 1.6 0 0 1-1.6 1.6H5.1A1.6 1.6 0 0 1 3.5 19z" fill="currentColor"/><path d="M3.5 9.6V8.4A4.4 4.4 0 0 1 7.9 4h8.2a4.4 4.4 0 0 1 4.4 4.4v1.2z" fill="currentColor" opacity=".72"/><rect x="10.1" y="8.4" width="3.8" height="5" rx="1.1" fill="#fff"/>',
  balloon: '<ellipse cx="12" cy="9.5" rx="6.5" ry="7.5" fill="#ffd34d" stroke="#d99a0a" stroke-width="1.4"/><path d="M12 17v1.2M10.6 18.4h2.8l-1.4-1.4z" fill="#d99a0a" stroke="#d99a0a" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 18.4c-1 1.6 1 2.4 0 4" fill="none" stroke="#9b7b4a" stroke-width="1.2" stroke-linecap="round"/><ellipse cx="9.6" cy="6.8" rx="1.6" ry="2.4" fill="#fff" opacity=".7"/>',
  hand: '<path d="M9.2 3.6a1.7 1.7 0 0 1 3.4 0v6.2l.1-.9a1.6 1.6 0 0 1 3.2.3v1.1a1.6 1.6 0 0 1 3.1.4v1.2a1.5 1.5 0 0 1 2.9.6v4.1c0 3.3-2.7 5.9-6 5.9h-1.6c-2 0-3.8-1-4.9-2.6L5 13.9a1.7 1.7 0 0 1 2.6-2.1l1.6 1.6z" fill="#fff" stroke="#23303e" stroke-width="1.5" stroke-linejoin="round"/>',
  rotate: '<path d="M4 12a8 8 0 0 1 14.2-5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M18.8 3v4.6h-4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 12a8 8 0 0 1-14.2 5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M5.2 21v-4.6h4.6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
};

export function icon(name: keyof typeof P | string, cls = 'ic'): SVGSVGElement {
  const wrap = document.createElement('span');
  wrap.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] ?? ''}</svg>`;
  return wrap.firstChild as SVGSVGElement;
}
