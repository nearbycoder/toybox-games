import * as THREE from 'three';
import type { FaceId } from '../logic/types';

export const COLORS: Record<string, number> = {
  red: 0xe0412f,
  yellow: 0xf6c02a,
  blue: 0x2e6fd8,
  green: 0x37a552,
  white: 0xf2efe6,
  orange: 0xf08a24,
  steel: 0xd2d7de,
  grey: 0x8b939d,
  dark: 0x2c323a,
  bronze: 0xcd8a4c,
  silver: 0xd9dee6,
  gold: 0xf5c434,
  felt: 0x2a2f45,
};

export const color = (name: string) => COLORS[name] ?? 0xff00ff;

/** Face frames: local x = across (u), y = up (v), z = out of the face. */
export const FACE_BASIS: Record<FaceId, { o: THREE.Vector3; ex: THREE.Vector3; ey: THREE.Vector3; ez: THREE.Vector3 }> = {
  F: { o: new THREE.Vector3(0, 0, 5), ex: new THREE.Vector3(1, 0, 0), ey: new THREE.Vector3(0, 1, 0), ez: new THREE.Vector3(0, 0, 1) },
  R: { o: new THREE.Vector3(5, 0, 0), ex: new THREE.Vector3(0, 0, -1), ey: new THREE.Vector3(0, 1, 0), ez: new THREE.Vector3(1, 0, 0) },
  B: { o: new THREE.Vector3(0, 0, -5), ex: new THREE.Vector3(-1, 0, 0), ey: new THREE.Vector3(0, 1, 0), ez: new THREE.Vector3(0, 0, -1) },
  L: { o: new THREE.Vector3(-5, 0, 0), ex: new THREE.Vector3(0, 0, 1), ey: new THREE.Vector3(0, 1, 0), ez: new THREE.Vector3(-1, 0, 0) },
  T: { o: new THREE.Vector3(0, 5, 0), ex: new THREE.Vector3(1, 0, 0), ey: new THREE.Vector3(0, 0, -1), ez: new THREE.Vector3(0, 1, 0) },
};

export function faceMatrix(f: FaceId): THREE.Matrix4 {
  const b = FACE_BASIS[f];
  return new THREE.Matrix4().makeBasis(b.ex, b.ey, b.ez).setPosition(b.o);
}

/** Box yaw (degrees) that turns a face toward the camera. */
export const FACE_YAW: Record<FaceId, number> = { F: 0, R: -90, B: 180, L: 90, T: 0 };
