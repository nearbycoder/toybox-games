// Builds every game into dist/<game>/ and copies the game picker (site/) to dist/.
//   npm run build            all games
//   npm run build -- gear-garden   one game (the picker is always copied)
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GAMES } from './games.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const only = process.argv.slice(2);
const games = only.length ? GAMES.filter((g) => only.includes(g)) : GAMES;
if (!only.length) rmSync(`${root}dist`, { recursive: true, force: true });
mkdirSync(`${root}dist`, { recursive: true });

const vite = `${root}node_modules/vite/bin/vite.js`;
for (const game of games) {
  console.log(`\n▶ building ${game}`);
  execFileSync(process.execPath, [vite, 'build', '--config', `games/${game}/vite.config.ts`], { cwd: root, stdio: 'inherit' });
}
cpSync(`${root}site`, `${root}dist`, { recursive: true });
console.log(`\n✔ built ${games.length} game(s) and the picker into dist/`);
