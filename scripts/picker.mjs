// Renders the game picker (site/index.html with one card per game) into dist/.
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { ROOT, loadGames } from './games.mjs';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const PLAY = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor" /></svg>';

function card({ slug, card: c }) {
  const chips = (c.chips ?? []).map((x) => `<li>${esc(x)}</li>`).join('');
  return `        <a class="card" href="${slug}/" style="--accent: ${esc(c.accent ?? '#2f7fe0')}">
          <img class="cover" src="covers/${slug}.jpg" width="960" height="540" alt="${esc(c.coverAlt ?? c.title)}" loading="lazy" />
          <div class="body">
            <div class="title-row"><h2>${esc(c.title)}</h2></div>
            <p class="tagline">${esc(c.tagline ?? '')}</p>
            <p class="desc">${esc(c.description ?? '')}</p>
            <ul class="chips" aria-label="Details">${chips}</ul>
            <div class="foot"><span class="play">${PLAY}Play</span><span class="meta">${esc(c.controls ?? 'Mouse, keyboard or touch')}</span></div>
          </div>
        </a>`;
}

export function buildPicker() {
  const games = loadGames();
  const out = `${ROOT}dist/`;
  mkdirSync(`${out}covers`, { recursive: true });
  cpSync(`${ROOT}site`, out, { recursive: true });
  for (const g of games) {
    const cover = `${ROOT}games/${g.slug}/cover.jpg`;
    if (existsSync(cover)) copyFileSync(cover, `${out}covers/${g.slug}.jpg`);
  }
  const html = readFileSync(`${ROOT}site/index.html`, 'utf8').replace('<!--GAMES-->', games.map(card).join('\n\n'));
  writeFileSync(`${out}index.html`, html);
  return games.length;
}
