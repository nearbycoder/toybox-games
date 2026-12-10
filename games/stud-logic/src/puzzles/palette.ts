// Brick colours: flat ABS-plastic tones. One letter per colour; '.' is empty.
// Puzzle art may only use these letters.

export const PALETTE: Record<string, { hex: string; name: string }> = {
  w: { hex: '#f4f2ec', name: 'white' },
  a: { hex: '#c9ccd1', name: 'light grey' },
  s: { hex: '#8a9099', name: 'grey' },
  k: { hex: '#2d2f36', name: 'black' },
  r: { hex: '#d8352a', name: 'red' },
  m: { hex: '#ef7fb0', name: 'pink' },
  o: { hex: '#f28a1d', name: 'orange' },
  y: { hex: '#f7c81e', name: 'yellow' },
  t: { hex: '#e2c48f', name: 'tan' },
  u: { hex: '#8c5a33', name: 'brown' },
  l: { hex: '#9ccc3b', name: 'lime' },
  g: { hex: '#3aa655', name: 'green' },
  d: { hex: '#1f6b3f', name: 'dark green' },
  c: { hex: '#3cc3d6', name: 'cyan' },
  b: { hex: '#2f78d1', name: 'blue' },
  n: { hex: '#1d3b78', name: 'navy' },
  p: { hex: '#8a4fc4', name: 'purple' },
};

export const EMPTY_CHAR = '.';

export function isFilledChar(ch: string): boolean {
  return ch !== EMPTY_CHAR;
}
