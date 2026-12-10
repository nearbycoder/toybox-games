// Brick colours (display sRGB). Names match the Sculta part names (s_<colour>_*).
export const BRICK_COLOURS: Record<string, string> = {
  white: '#f3f1ea',
  grey: '#a2a8b3',
  darkgrey: '#555b69',
  red: '#d93a2f',
  orange: '#f58b1f',
  yellow: '#f8c52c',
  lime: '#a9d43c',
  green: '#3c9e4b',
  azure: '#43b8e2',
  blue: '#2f6fd6',
  darkblue: '#21407f',
  purple: '#8b52cc',
  tan: '#d8b477',
  brown: '#8a5a33',
  pink: '#f08fb0',
};

export function brickColour(name: string): string {
  return BRICK_COLOURS[name] ?? '#cccccc';
}
