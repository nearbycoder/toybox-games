// Starts the Vite dev server for one game:  npm run dev -- <game>
import { spawn } from 'node:child_process';
import { ROOT, GAMES } from './games.mjs';

const game = process.argv[2];
if (!game || !GAMES.includes(game)) {
  console.error(`Usage: npm run dev -- <game>\nGames: ${GAMES.join(', ')}`);
  process.exit(1);
}
spawn(process.execPath, [`${ROOT}node_modules/vite/bin/vite.js`, '--config', `games/${game}/vite.config.ts`], { cwd: ROOT, stdio: 'inherit' }).on('exit', (c) => process.exit(c ?? 0));
