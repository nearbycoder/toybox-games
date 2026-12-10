// Puzzle data. Each picture is written as rows of palette letters; '.' is an
// empty cell. See palette.ts for the letters.

export interface PuzzleDef {
  /** Unique, stable id: never change it once shipped, saves use it. */
  id: string;
  /** Shown only after the puzzle is solved. Short, 1-3 words. */
  name: string;
  /** Rows of palette letters, all the same length. '.' = empty. */
  art: string[];
}

export interface ShelfDef {
  id: string;
  name: string;
  /** Accent colour for the shelf's UI, a palette letter. */
  accent: string;
  puzzles: PuzzleDef[];
}
