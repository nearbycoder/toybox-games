/** Rough device class from the pointer type and screen size. Layout never depends on it. */
export function guessDevice(): 'desktop' | 'tablet' | 'mobile' {
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (!coarse) return 'desktop';
  return Math.min(screen.width, screen.height) >= 700 ? 'tablet' : 'mobile';
}
