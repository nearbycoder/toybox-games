import type { GardenId, LevelDef } from './types';
import { meadow } from './meadow';
import { pond } from './pond';
import { orchard } from './orchard';
import { dailyPool } from './daily';

export interface Garden {
  id: GardenId;
  name: string;
  bg: string;
  levels: LevelDef[];
}

export const gardens: Garden[] = [
  { id: 'meadow', name: 'Sunny Meadow', bg: './bg-meadow.jpg', levels: meadow },
  { id: 'pond', name: 'Lily Pond', bg: './bg-pond.jpg', levels: pond },
  { id: 'orchard', name: 'Autumn Orchard', bg: './bg-orchard.jpg', levels: orchard },
].filter((g) => g.levels.length > 0) as Garden[];

export const byId = new Map<string, LevelDef>();
for (const g of gardens) for (const l of g.levels) byId.set(l.id, l);
for (const l of dailyPool) byId.set(l.id, l);

export function allLevels(): LevelDef[] {
  return gardens.flatMap((g) => g.levels);
}
export const totalLevels = allLevels().length;

export function gardenOf(lv: LevelDef): Garden | null {
  return gardens.find((g) => g.id === lv.garden) ?? null;
}

/** Local date key, e.g. 2026-12-09. */
export function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Day number since 2026-01-01 (local), for picking the daily machine. */
function dayIndex(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 0, 1)) / 86400000);
}

/**
 * Today's machine: walks the pool in a fixed shuffled order, so the same
 * machine never comes back within the pool's length.
 */
export function dailyFor(key: string): LevelDef | null {
  if (!dailyPool.length) return null;
  const n = dailyPool.length;
  const i = ((dayIndex(key) * 37) % n + n) % n;
  return dailyPool[i];
}

