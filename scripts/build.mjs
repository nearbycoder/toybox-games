// Builds every game into dist/<game>/ and renders the game picker into dist/.
//   npm run build                    all games
//   npm run build -- gear-garden     one game (the picker is always rebuilt)
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { ROOT, GAMES } from './games.mjs';
import { buildPicker } from './picker.mjs';

const only = process.argv.slice(2);
const unknown = only.filter((g) => !GAMES.includes(g));
if (unknown.length) {
  console.error(`Unknown game(s): ${unknown.join(', ')}. Known: ${GAMES.join(', ')}`);
  process.exit(1);
}
const games = only.length ? only : GAMES;
if (!only.length) rmSync(`${ROOT}dist`, { recursive: true, force: true });
mkdirSync(`${ROOT}dist`, { recursive: true });

const vite = `${ROOT}node_modules/vite/bin/vite.js`;
for (const game of games) {
  console.log(`\n▶ building ${game}`);
  execFileSync(process.execPath, [vite, 'build', '--config', `games/${game}/vite.config.ts`], { cwd: ROOT, stdio: 'inherit' });
}
const n = buildPicker();
console.log(`\n✔ built ${games.length} game(s); the picker lists ${n}`);
