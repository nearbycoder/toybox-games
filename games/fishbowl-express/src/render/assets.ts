import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

/** Every model the game uses (Sculta → Hullyeah → BoneDry; flat files in public/). */
export const MODEL_NAMES = [
  'brick', 'wheel', 'bigwheel', 'axle', 'holder', 'bowl', 'spring', 'balloon_anchor', 'balloon', 'fan',
  'post', 'start_gate', 'finish_arch', 'tank', 'tree', 'bush', 'fence', 'book', 'toy_block', 'buoy',
  'lamp_post', 'pond_rim', 'goldfish',
] as const;
export type ModelName = (typeof MODEL_NAMES)[number];

export interface CloneOpts {
  /** Material name -> colour. */
  tint?: Record<string, number>;
  /** Decor: which LOD to keep (0 = full). */
  lod?: 0 | 1 | 2;
  shadow?: boolean;
}

/**
 * Loads the GLBs once and hands out clones. Materials are shared per
 * (model material, tint) so a cart of twenty bricks costs a handful of
 * materials. A model that fails to load falls back to a box so a course
 * never breaks.
 */
export class Assets {
  private tpl = new Map<string, THREE.Object3D>();
  private mats = new Map<string, THREE.Material>();
  clips = new Map<string, THREE.AnimationClip[]>();

  static async load(onProgress?: (done: number, total: number) => void): Promise<Assets> {
    const a = new Assets();
    const loader = new GLTFLoader();
    let done = 0;
    await Promise.all(
      MODEL_NAMES.map(async (name) => {
        try {
          const g = await loader.loadAsync(`./${name}.glb`);
          const root = g.scene;
          root.updateMatrixWorld(true);
          root.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) {
              const sm = mat as THREE.MeshStandardMaterial;
              if (sm.isMeshStandardMaterial && sm.name === 'glass') {
                sm.transparent = true;
                sm.opacity = 0.28;
                sm.roughness = 0.05;
                sm.metalness = 0;
                sm.depthWrite = false;
                sm.side = THREE.DoubleSide;
              }
              // The tank's water must show the delivered fish swimming in it.
              if (sm.isMeshStandardMaterial && sm.name === 'water') {
                sm.transparent = true;
                sm.opacity = 0.62;
                sm.depthWrite = false;
              }
            }
          });
          a.tpl.set(name, root);
          a.clips.set(name, g.animations);
        } catch (e) {
          console.warn('[assets] fallback for', name, e);
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: 0xcccccc, name: 'body' }));
          const root = new THREE.Group();
          root.name = name;
          root.add(box);
          a.tpl.set(name, root);
          a.clips.set(name, []);
        }
        done++;
        onProgress?.(done, MODEL_NAMES.length);
      }),
    );
    return a;
  }

  clone(name: ModelName, opts: CloneOpts = {}): THREE.Object3D {
    const src = this.tpl.get(name);
    if (!src) return new THREE.Group();
    const obj = name === 'goldfish' ? SkeletonUtils.clone(src) : src.clone(true);
    const lod = opts.lod ?? 0;
    obj.traverse((o) => {
      const m = /_lod([012])$/.exec(o.name);
      if (m && o.parent && !/_lod[012]$/.test(o.parent.name)) o.visible = Number(m[1]) === lod;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = opts.shadow ?? true;
      mesh.receiveShadow = opts.shadow ?? true;
      if (opts.tint) {
        if (Array.isArray(mesh.material)) mesh.material = mesh.material.map((mm) => this.tinted(mm, opts.tint!));
        else mesh.material = this.tinted(mesh.material, opts.tint);
      }
    });
    return obj;
  }

  private tinted(mat: THREE.Material, tint: Record<string, number>): THREE.Material {
    const c = tint[mat.name];
    if (c == null) return mat;
    const key = `${mat.uuid}:${c}`;
    let m = this.mats.get(key);
    if (!m) {
      const sm = mat.clone() as THREE.MeshStandardMaterial;
      sm.color = new THREE.Color(c);
      m = sm;
      this.mats.set(key, m);
    }
    return m;
  }
}
