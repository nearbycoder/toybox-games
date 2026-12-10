// Finds the games: every folder in games/ that has a vite.config.ts and a
// card.json. Sorted by the card's "order", then by folder name.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

export function loadGames() {
  return readdirSync(`${ROOT}games`, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .filter((slug) => existsSync(`${ROOT}games/${slug}/vite.config.ts`) && existsSync(`${ROOT}games/${slug}/card.json`))
    .map((slug) => ({ slug, card: JSON.parse(readFileSync(`${ROOT}games/${slug}/card.json`, 'utf8')) }))
    .sort((a, b) => (a.card.order ?? 999) - (b.card.order ?? 999) || a.slug.localeCompare(b.slug));
}

export const GAMES = loadGames().map((g) => g.slug);
