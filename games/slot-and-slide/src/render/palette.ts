// Toy-brick colours. Gold is kept for the key; nothing else uses yellow.
export const PIECE_COLORS = [
  '#e8473d', // red
  '#2f7fe0', // blue
  '#34b65a', // green
  '#f2862a', // orange
  '#8a5cf0', // purple
  '#16b2ac', // teal
  '#ee5c9f', // pink
  '#93cc31', // lime
  '#57c4f2', // sky
  '#b4682f', // brown
  '#f1e9da', // cream
  '#3b4db6', // indigo
];
export const KEY_COLOR = '#ffc531';
export const FRAME_COLOR = '#7c879c';
export const PLATE_COLOR = '#ebe3d4';

export function pieceColor(i: number, key: boolean): string {
  return key ? KEY_COLOR : PIECE_COLORS[i % PIECE_COLORS.length];
}
