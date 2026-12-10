// Jigs for tools/design.ts, drawn by hand. Layers bottom to top, rows back
// to front: '+' solid to cut into pieces, '#' frame, '.' air.
// pSmart: chance that a player who never strands a piece outright still
// finishes (lower = deeper traps). pRandom: same for a player picking any
// piece that fits (lower = more traps overall).
export interface Spec {
  id: string;
  name: string;
  jig: string[];
  size: [number, number];
  pieces: [number, number];
  pSmart: [number, number];
  pRandom?: [number, number];
  maxBars?: number;
  dead?: number;
  seed?: number;
  tries?: number;
  show?: number;
}

export const SPECS: Spec[] = [
  // ----- 1 Workbench: one-step thinking, few pieces -----
  { id: 'b4', name: 'Bent Bricks', jig: ['#####/#+++#/#+++#', '#####/#+++#/#+++#'], size: [3, 4], pieces: [3, 4], pSmart: [0.9, 1], pRandom: [0.3, 0.7], maxBars: 0 },
  { id: 'b5', name: 'Pocket', jig: ['#####/#+++#/#+++#/#+++#', '#####/#+++#/#+++#/#+.+#'], size: [3, 4], pieces: [4, 5], pSmart: [0.9, 1], pRandom: [0.2, 0.5], maxBars: 0 },
  { id: 'b6', name: 'Gatehouse', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#####/#+++#/#####'], size: [3, 5], pieces: [5, 5], pSmart: [0.6, 1], pRandom: [0.1, 0.4], maxBars: 1 },
  { id: 'b7', name: 'Dovetail', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#'], size: [3, 5], pieces: [5, 6], pSmart: [0.5, 0.8], pRandom: [0.1, 0.3] },

  // ----- 2 Joinery: walls, lids and windows -----
  { id: 'j1', name: 'Tunnel', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '##+##/##+##/##+##'], size: [3, 5], pieces: [5, 6], pSmart: [0.5, 0.8], pRandom: [0.05, 0.3] },
  { id: 'j2', name: 'Stairs', jig: ['#++++#/#++++#/#++++#', '#+++.#/#+++.#/#+++.#', '#++..#/#++..#/#++..#'], size: [3, 5], pieces: [6, 7], pSmart: [0.5, 0.8], pRandom: [0.05, 0.3] },
  { id: 'j3', name: 'Lid Box', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+#+#/#+++#/#+#+#'], size: [3, 5], pieces: [6, 7], pSmart: [0.3, 0.6] },
  { id: 'j4', name: 'Capped Cube', jig: ['+++/+++/+++', '+++/+++/+++', '+#+/###/+#+'], size: [3, 5], pieces: [6, 7], pSmart: [0.5, 0.8], pRandom: [0.05, 0.35] },
  { id: 'j5', name: 'Back Door', jig: ['##.##/#+++#/#+++#/#+++#', '#####/#+++#/#+++#/#+++#', '#####/#+++#/#+++#/#+#+#'], size: [3, 5], pieces: [6, 8], pSmart: [0.3, 0.6] },
  { id: 'j6', name: 'Crossbeam', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '##+##/#+++#/#+++#'], size: [3, 5], pieces: [6, 8], pSmart: [0.25, 0.5] },
  { id: 'j7', name: 'Two Posts', jig: ['#+++++#/#+#+#+#/#+++++#', '#+++++#/#+#+#+#/#+++++#', '#+#+#+#/#+++++#/#+++++#'], size: [3, 5], pieces: [7, 8], pSmart: [0.3, 0.6], pRandom: [0, 0.3] },

  // ----- 3 Towers: taller, deeper traps -----
  { id: 't1', name: 'Chimney', jig: ['#+++#/#+++#', '#+++#/#+++#', '#+++#/#+++#', '#+#+#/#+++#'], size: [3, 5], pieces: [6, 7], pSmart: [0.3, 0.6] },
  { id: 't2', name: 'Belfry', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+#+#', '#+++#/#+++#/#+++#', '#+++#/#+#+#/#+++#'], size: [3, 5], pieces: [7, 8], pSmart: [0.25, 0.5] },
  { id: 't3', name: 'Lantern', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+++#/#+++#/#####'], size: [3, 5], pieces: [7, 8], pSmart: [0.2, 0.45] },
  { id: 't4', name: 'Keep', jig: ['#####/#+++#/#+++#/#+++#', '#####/#+#+#/#+++#/#+++#', '#####/#+++#/#+++#/#+++#', '#####/#+++#/#+++#/##+##'], size: [3, 5], pieces: [7, 9], pSmart: [0.2, 0.45] },
  { id: 't5', name: 'Spire', jig: ['#++++#/#++++#/#++++#', '#++++#/#++++#/#++++#', '#.++.#/#.++.#/#.++.#', '#.++.#/#.++.#/#....#'], size: [3, 5], pieces: [7, 9], pSmart: [0.2, 0.45] },
  { id: 't6', name: 'Arches', jig: ['#+.+#/#+.+#/#+.+#', '#+++#/#+++#/#+++#', '#+++#/#+++#/#+++#', '#+#+#/#+++#/#+#+#'], size: [3, 5], pieces: [7, 8], pSmart: [0.2, 0.4] },
  { id: 't7', name: 'Watchtower', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+#+#', '#+++#/#+++#/#+++#', '#+++#/#+#+#/#+++#', '#####/#+++#/#####'], size: [3, 5], pieces: [8, 10], pSmart: [0.15, 0.35] },

  // ----- 4 Master Locks: big blocks, deep traps -----
  { id: 'm1', name: 'Vault', jig: ['######/#++++#/#++++#/#++++#', '###.##/#++++#/#++++#/#++++#', '######/#++++#/#++++#/##++##'], size: [3, 5], pieces: [8, 9], pSmart: [0.15, 0.35] },
  { id: 'm2', name: 'Strongbox', jig: ['#++++#/#++++#/#++++#', '#++++#/#++++#/#++++#', '#++++#/#+##+#/#++++#'], size: [3, 5], pieces: [8, 10], pSmart: [0.1, 0.3] },
  { id: 'm3', name: 'Safe', jig: ['######/#++++#/#++++#/#++++#', '######/#++++#/#++++#/##++##', '######/#++++#/#++++#/#++++#'], size: [3, 5], pieces: [8, 10], pSmart: [0.1, 0.3] },
  { id: 'm4', name: 'Bell Tower', jig: ['#+++#/#+++#/#+++#', '#+++#/#+++#/#+#+#', '#+++#/#+++#/#+++#', '#+++#/#+#+#/#+++#', '#+++#/#+++#/#+++#'], size: [3, 5], pieces: [9, 11], pSmart: [0.08, 0.25] },
  { id: 'm5', name: 'Treasury', jig: ['#++++#/#++++#/#++++#/#++++#', '#++++#/#+##+#/#++++#/#++++#', '#++++#/#++++#/#++++#/#++++#'], size: [3, 5], pieces: [9, 11], pSmart: [0.08, 0.25] },
  { id: 'm6', name: 'Citadel', jig: ['#++++#/#++++#/#++++#', '#++++#/#++++#/#++++#', '#++++#/#++++#/#++++#', '#+##+#/#++++#/#+##+#'], size: [3, 5], pieces: [9, 11], pSmart: [0.05, 0.2] },
  { id: 'm7', name: 'Grand Lock', jig: ['#++++#/#++++#/#++++#', '#++++#/#+##+#/#++++#', '#++++#/#++++#/#++++#', '#++++#/#++++#/#+##+#', '#+##+#/#++++#/#++++#'], size: [3, 6], pieces: [10, 12], pSmart: [0.03, 0.2] },
];
