// Piece kinds, the colour palette, and the piece record every blueprint is made of.
// Pure data: no DOM, no Three.js, so the Node check script can run it too.

/** Grid: 1 unit = 1 stud across; heights count in plates (1 brick = 3 plates = 1.2 units). */
export const PLATE = 0.4;

export type Kind =
  | 'b1' | 'b2' | 'b3' | 'b4' | 'b22'
  | 'p1' | 'p2' | 'p4'
  | 'wg' | 'wc'
  | 'r1'
  | 'win' | 'door'
  | 'lan' | 'dome';

/** Footprint length along local x (l), depth along local z (d), height in plates (h). */
export const KIND: Record<Kind, { l: number; d: number; h: number }> = {
  b1: { l: 1, d: 1, h: 3 },
  b2: { l: 2, d: 1, h: 3 },
  b3: { l: 3, d: 1, h: 3 },
  b4: { l: 4, d: 1, h: 3 },
  b22: { l: 2, d: 2, h: 3 },
  p1: { l: 1, d: 1, h: 1 },
  p2: { l: 2, d: 1, h: 1 },
  p4: { l: 4, d: 1, h: 1 },
  wg: { l: 1, d: 1, h: 3 }, // wedge: low edge faces +z at r=0
  wc: { l: 1, d: 1, h: 3 }, // outer-corner wedge: faces +z and +x at r=0
  r1: { l: 1, d: 1, h: 3 },
  win: { l: 2, d: 1, h: 6 },
  door: { l: 2, d: 1, h: 9 },
  lan: { l: 4, d: 4, h: 6 },
  dome: { l: 4, d: 4, h: 5 },
};

export const KINDS = Object.keys(KIND) as Kind[];

/**
 * A placed (or blueprint) piece. x, z: min-corner cell; y: bottom, in plates;
 * r: quarter turns about +y (Three.js sense: +z turns toward +x); c: palette index.
 */
export interface Piece {
  k: Kind;
  x: number;
  y: number;
  z: number;
  r: number;
  c: number;
}

/** Footprint after rotation. */
export function dims(p: Piece): { l: number; d: number; h: number } {
  const k = KIND[p.k];
  return p.r % 2 ? { l: k.d, d: k.l, h: k.h } : k;
}

// Palette: sRGB hex. Index constants below keep the generators readable.
export const PALETTE = [
  0xf4efe4, // 0 white
  0xe8d9b5, // 1 cream
  0xd94a3a, // 2 red
  0xb53a2e, // 3 brick red
  0x2f7fd0, // 4 blue
  0x1f5d9e, // 5 navy
  0xf2c230, // 6 yellow
  0xf08a2c, // 7 orange
  0x4fae4a, // 8 green
  0x2e7d4a, // 9 dark green
  0x9a6a3e, // 10 wood
  0x6e4a2c, // 11 dark wood
  0x9aa3ab, // 12 stone
  0x6c757e, // 13 dark stone
  0x3fb6b0, // 14 teal
  0xef8fa8, // 15 pink
  0x7c5bc4, // 16 purple
  0x8fd3f0, // 17 sky
  0x34404c, // 18 charcoal
  0xd8b07a, // 19 tan
  0xc76f4a, // 20 terracotta
  0x5aa9e6, // 21 light blue
  0xa7d65a, // 22 lime
  0xffffff, // 23 bright white (lighthouse)
];

export const C: Record<string, number> = {
  white: 0, cream: 1, red: 2, brick: 3, blue: 4, navy: 5, yellow: 6, orange: 7, green: 8, dgreen: 9,
  wood: 10, dwood: 11, stone: 12, dstone: 13, teal: 14, pink: 15, purple: 16, sky: 17, charcoal: 18,
  tan: 19, terracotta: 20, lblue: 21, lime: 22, bwhite: 23,
};
