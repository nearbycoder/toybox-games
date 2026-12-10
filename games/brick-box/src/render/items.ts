import * as THREE from 'three';
import type { ItemKind } from '../logic/types';
import type { PartLib } from './assets';
import { color } from './palette';
import { radius } from '../logic/gears';

export const PART_OF: Record<Exclude<ItemKind, 'trophy'>, string> = {
  b1x1: 'brick_1x1',
  b1x2: 'brick_1x2',
  b1x3: 'brick_1x3',
  b1x4: 'brick_1x4',
  b2x2: 'brick_2x2',
  gS: 'gear_s',
  gM: 'gear_m',
  gL: 'gear_l',
  ramp: 'ramp',
  marble: 'marble',
  rod: 'rod',
};

export type TrophyKind = 'cup' | 'star' | 'crown';

/** An item the natural way up: bricks studs-up, gears lying flat (axis y). */
export function itemMesh(lib: PartLib, kind: ItemKind, col: string, trophy: TrophyKind = 'cup'): THREE.Object3D {
  if (kind === 'trophy') {
    const g = new THREE.Group();
    const metal = color(col);
    g.add(lib.mesh(`trophy_${trophy}`, metal, { metal: 0.9, rough: 0.2 }));
    if (trophy === 'crown') g.add(lib.mesh('trophy_gems'));
    return g;
  }
  if (kind === 'marble') return lib.mesh('marble');
  return lib.mesh(PART_OF[kind], color(col));
}

/** Half the height of an item resting the natural way up (to sit it on a floor). */
export function restHeight(kind: ItemKind): number {
  if (kind.startsWith('b')) return 0.6;
  if (kind === 'gS' || kind === 'gM' || kind === 'gL') return 0.22;
  if (kind === 'marble') return 0.3;
  if (kind === 'ramp') return 0.1;
  if (kind === 'rod') return 0.26;
  return 0;
}

export function gearOuter(kind: ItemKind): number {
  return kind === 'gS' || kind === 'gM' || kind === 'gL' ? radius(kind) + 0.125 : 0;
}

/** Shared ghost materials: faint while idle, bright green when the held piece fits. */
export const ghostMats = {
  idle: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false }),
  ready: new THREE.MeshBasicMaterial({ color: 0x7dffa0, transparent: true, opacity: 0.5, depthWrite: false }),
  bad: new THREE.MeshBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.45, depthWrite: false }),
};

/** Invisible but raycastable: pads small parts so fingers can hit them. */
export const hitMat = new THREE.MeshBasicMaterial({ visible: false });

export function ghostMesh(lib: PartLib, kind: Exclude<ItemKind, 'trophy'>): THREE.Mesh {
  const m = new THREE.Mesh(lib.geometry(PART_OF[kind]), ghostMats.idle);
  m.renderOrder = 5;
  return m;
}

export function hitBox(w: number, h: number, d: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hitMat);
}

export function hitBall(r: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), hitMat);
}
