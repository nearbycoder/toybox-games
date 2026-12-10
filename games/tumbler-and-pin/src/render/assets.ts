// Loads the GLB parts (made in Sculta, welded and quantized by Hullyeah) and
// bakes each node's transform into plain float geometry with creased normals,
// so every part sits in the lock's own coordinates.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const FILES = [
  'pin_parts',
  'pin_body_3',
  'pin_body_4',
  'pin_body_5',
  'pin_body_6',
  'wafer_parts',
  'wafer_body_4',
  'wafer_body_5',
  'wafer_body_6',
  'disc_parts',
  'disc_body_3',
  'disc_body_4',
  'disc_body_5',
  'dial_parts',
  'chest',
];

const geoms = new Map<string, THREE.BufferGeometry>();

function toFloat(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    const a = g.getAttribute(name);
    if (!a) continue;
    const arr = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      arr[i * 3] = a.getX(i);
      arr[i * 3 + 1] = a.getY(i);
      arr[i * 3 + 2] = a.getZ(i);
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, 3));
  }
  if (g.index) out.setIndex(Array.from(g.index.array as ArrayLike<number>));
  return out;
}

export async function loadParts(onProgress?: (f: number) => void): Promise<void> {
  const loader = new GLTFLoader();
  let done = 0;
  await Promise.all(
    FILES.map(async (f) => {
      const gltf = await loader.loadAsync(`./models/${f}.glb`);
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        let g = toFloat(m.geometry);
        g.applyMatrix4(m.matrixWorld);
        g = toCreasedNormals(g, THREE.MathUtils.degToRad(32));
        g.computeBoundingBox();
        g.computeBoundingSphere();
        // Body files carry the pin/wafer/disc count in their name: key them per file.
        // (three may also add a _1 suffix to a node named like its scene).
        const key = /_\d$/.test(f) ? `${f}:${m.name.replace(/(_\d+)+$/, '')}` : m.name;
        geoms.set(key, g);
      });
      onProgress?.(++done / FILES.length);
    }),
  );
}

export function geom(name: string): THREE.BufferGeometry {
  const g = geoms.get(name);
  if (!g) throw new Error('missing part ' + name);
  return g;
}

// ---------- materials ----------

export const MAT = {
  brass: () => new THREE.MeshStandardMaterial({ color: 0xe8b24a, metalness: 0.85, roughness: 0.3 }),
  housing: () => new THREE.MeshStandardMaterial({ color: 0xd8a24a, metalness: 0.45, roughness: 0.42 }),
  plug: () => new THREE.MeshStandardMaterial({ color: 0xc0703a, metalness: 0.45, roughness: 0.4 }),
  steel: () => new THREE.MeshStandardMaterial({ color: 0xc8ced8, metalness: 0.9, roughness: 0.24 }),
  dark: () => new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.4, roughness: 0.4 }),
  spool: () => new THREE.MeshStandardMaterial({ color: 0x6f95dd, metalness: 0.8, roughness: 0.3 }),
  wood: () => new THREE.MeshStandardMaterial({ color: 0x86502a, metalness: 0.0, roughness: 0.72 }),
  paint: (c: THREE.ColorRepresentation) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.35, roughness: 0.4 }),
  glow: (c: THREE.ColorRepresentation, o = 0.9) =>
    new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false, toneMapped: false }),
};

export function mesh(name: string, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(geom(name), mat);
  return m;
}

/** A soft round shadow to sit under a lock. */
export function blobShadow(w: number, d: number): THREE.Mesh {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(60,40,20,0.45)');
  gr.addColorStop(1, 'rgba(60,40,20,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** A canvas-text sprite (labels, link icons). */
export function textSprite(text: string, color = '#23303e', bg = 'rgba(255,253,248,0.92)', size = 0.5): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = bg;
  x.beginPath();
  x.arc(64, 64, 58, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = color;
  x.font = '600 70px Fredoka, sans-serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false }));
  s.scale.set(size, size, 1);
  s.renderOrder = 10;
  return s;
}
