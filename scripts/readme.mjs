// Rewrites the games table in README.md (between the games:start and
// games:end markers) from each game's card.json.
//   npm run readme                 games already committed to git
//   npm run readme -- my-game      ...plus the named game(s) you're adding
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { ROOT, loadGames } from './games.mjs';

// Only list committed games (plus any named), so work-in-progress folders
// never end up in the README. Outside a git checkout, list everything.
let keep = () => true;
try {
  const files = execFileSync('git', ['ls-files', 'games/*/card.json'], { cwd: ROOT, encoding: 'utf8' });
  const tracked = new Set(files.split('\n').filter(Boolean).map((f) => f.split('/')[1]));
  const extra = process.argv.slice(2);
  keep = (slug) => tracked.has(slug) || extra.includes(slug);
} catch {}

const SITE = 'https://nearbycoder.github.io/toybox-games/';
const cell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const rows = loadGames().filter((g) => keep(g.slug)).map(
  ({ slug, card: c }) => `| <img src="games/${slug}/cover.jpg" width="220" alt="${cell(c.title)}"> | **[${cell(c.title)}](${SITE}${slug}/)** | ${cell(c.summary ?? c.description ?? '')} |`,
);
const table = ['| | Game | What it is |', '|---|---|---|', ...rows].join('\n');
const path = `${ROOT}README.md`;
const md = readFileSync(path, 'utf8');
const next = md.replace(/<!-- games:start -->[\s\S]*<!-- games:end -->/, `<!-- games:start -->\n${table}\n<!-- games:end -->`);
if (next === md && !md.includes('<!-- games:start -->')) throw new Error('README.md has no games:start/games:end markers');
writeFileSync(path, next);
console.log(`README lists ${rows.length} games`);
