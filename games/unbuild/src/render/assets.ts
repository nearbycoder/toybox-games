import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Models made in Sculta and cleaned in Hullyeah (flat files in public/). */
export const MODEL_NAMES = ['golden_egg', 'lantern', 'pearl', 'astronaut', 'crown', 'dragon_egg', 'hatchling', 'robot', 'magnet'] as const;
export type ModelName = (typeof MODEL_NAMES)[number];

/** The hidden core in each sculpture, by sculpture index. */
export const CORE_MODELS: ModelName[] = ['golden_egg', 'lantern', 'pearl', 'astronaut', 'crown', 'dragon_egg'];

/** Loads the GLBs once and hands out clones. A model that fails falls back to a box. */
export class Assets {
  private tpl = new Map<string, THREE.Object3D>();

  static async load(): Promise<Assets> {
    const a = new Assets();
    const loader = new GLTFLoader();
    await Promise.all(
      MODEL_NAMES.map(async (name) => {
        try {
          const g = await loader.loadAsync(`./${name}.glb`);
          const root = g.scene;
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            m.castShadow = true;
            m.receiveShadow = false;
            const mat = m.material as THREE.MeshStandardMaterial;
            if (mat?.isMeshStandardMaterial && mat.emissiveIntensity < 1 && mat.emissive.getHex() !== 0) mat.emissiveIntensity = 1;
          });
          a.tpl.set(name, root);
        } catch {
          console.warn('[assets] failed', name);
          const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffcc33 }));
          const g = new THREE.Group();
          g.add(box);
          a.tpl.set(name, g);
        }
      }),
    );
    return a;
  }

  /**
   * A fresh copy of a model, Sculta Z-up turned to three's Y-up already by
   * the GLB. Its centre sits at the origin (so it spins in place), base at
   * its bottom. Returns the wrapper and the model's size.
   */
  clone(name: ModelName): { obj: THREE.Group; size: THREE.Vector3 } {
    const src = this.tpl.get(name)!;
    const copy = src.clone(true);
    const box = new THREE.Box3().setFromObject(copy);
    const centre = box.getCenter(new THREE.Vector3());
    copy.position.sub(centre);
    const obj = new THREE.Group();
    obj.add(copy);
    return { obj, size: box.getSize(new THREE.Vector3()) };
  }
}
