import type { GardenId, GearSize } from '../levels/types';

export interface GardenLook {
  grass: string;
  grassDry: string;
  soil: string;
  soilDark: string;
  water: string;
  waterDeep: string;
  accent: string;
  petals: string[];
  panel: [string, string];
}

export const LOOKS: Record<GardenId, GardenLook> = {
  meadow: {
    grass: '#6cbf45',
    grassDry: '#b3a46a',
    soil: '#8a5a33',
    soilDark: '#5e3a1f',
    water: '#58b7e8',
    waterDeep: '#2d86c4',
    accent: '#ffc83d',
    petals: ['#ff6f91', '#ffb43d', '#ff8a5c', '#c77dff', '#ff5d73'],
    panel: ['#f3d39c', '#dfae6a'],
  },
  pond: {
    grass: '#4fb38a',
    grassDry: '#a9a575',
    soil: '#7b5236',
    soilDark: '#4f331f',
    water: '#45b3cf',
    waterDeep: '#22809d',
    accent: '#ff8fb1',
    petals: ['#ff8fb1', '#ffd1e0', '#f86aa0', '#fff1a8', '#c3a0ff'],
    panel: ['#f0d3a4', '#d6a874'],
  },
  orchard: {
    grass: '#a3b84a',
    grassDry: '#b89a5c',
    soil: '#86532c',
    soilDark: '#56331a',
    water: '#5fb2d6',
    waterDeep: '#2f7fae',
    accent: '#e0473c',
    petals: ['#ff7a3d', '#ffc23d', '#e0473c', '#ff9fb2', '#fff0a0'],
    panel: ['#f2cf95', '#d9a35f'],
  },
  daily: {
    grass: '#62bd6a',
    grassDry: '#b0a470',
    soil: '#835634',
    soilDark: '#54361e',
    water: '#55b4e4',
    waterDeep: '#2a80bd',
    accent: '#7b6cf6',
    petals: ['#9b8cff', '#ff7ab8', '#ffd36b', '#6ad0ff', '#ff8f6b'],
    panel: ['#f1d29e', '#dcab69'],
  },
};

/** Toy plastic per size: fill, dark edge, light rim. */
export const GEAR_COLORS: Record<GearSize, { fill: string; dark: string; light: string; name: string }> = {
  1: { fill: '#ff5a4e', dark: '#b52f27', light: '#ff9a86', name: 'Small gear' },
  2: { fill: '#ffc22e', dark: '#c48a07', light: '#ffe48a', name: 'Medium gear' },
  3: { fill: '#3d8ee0', dark: '#1f5ea6', light: '#8cc4ff', name: 'Large gear' },
};
export const FIXED_GEAR = { fill: '#8a96a6', dark: '#4d5866', light: '#c7d0db' };
export const BELT_COLOR = '#2e5e3c';
export const BELT_LIGHT = '#4f8a5e';
export const WOOD = { light: '#e9b878', mid: '#c98a4b', dark: '#8d5a2b' };
export const BRASS = { light: '#ffe6a0', mid: '#d9a63a', dark: '#8a6417' };
export const INK = '#2b2419';
