import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Models: Sculta → Hullyeah (weld, LOD1, quantized). Each GLB holds named parts
// (frame, glass, hull, ...) plus a `<part>_LOD1` copy. We bake every part into a
// plain float geometry in model space so it can be instanced or merged freely.

export const MODELS = [
  'b1', 'b2', 'b3', 'b4', 'b22', 'p1', 'p2', 'p4', 'wg', 'wc', 'r1', 'win', 'door', 'lan', 'dome',
  'dinghy', 'trawler', 'barge', 'ferry', 'festival', 'gull', 'helper', 'crate', 'rubble', 'tree', 'pine',
  'rock', 'lamp', 'flagpole', 'buoy',
] as const;
export type ModelName = (typeof MODELS)[number];

export interface Part {
  geo: THREE.BufferGeometry;
  lod1: THREE.BufferGeometry;
  /** Material colour from the model (linear). */
  color: THREE.Color;
}
export type Model = Map<string, Part>;

/** Copy every attribute to Float32 (undoing quantization) and bake the node transform in. */
function bake(src: THREE.BufferGeometry, m: THREE.Matrix4): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'] as const) {
    const a = src.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!a) continue;
    const out = new Float32Array(a.count * 3);
    for (let i = 0; i < a.count; i++) {
      out[i * 3] = a.getX(i);
      out[i * 3 + 1] = a.getY(i);
      out[i * 3 + 2] = a.getZ(i);
    }
    g.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  g.applyMatrix4(m);
  const n = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  if (n) {
    for (let i = 0; i < n.count; i++) {
      const v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
  } else g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

function fallback(): Model {
  const geo = new THREE.BoxGeometry(0.96, 1.2, 0.96).translate(0, 0.6, 0);
  return new Map([['body', { geo, lod1: geo, color: new THREE.Color(1, 1, 1) }]]);
}

export class Assets {
  models = new Map<ModelName, Model>();

  static async load(onProgress?: (f: number) => void): Promise<Assets> {
    const a = new Assets();
    const loader = new GLTFLoader();
    let done = 0;
    await Promise.all(
      MODELS.map(async (name) => {
        try {
          const g = await loader.loadAsync(`./models/${name}.glb`);
          g.scene.updateMatrixWorld(true);
          const model: Model = new Map();
          const lods = new Map<string, THREE.BufferGeometry>();
          g.scene.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            const isLod = /LOD1/i.test(mesh.name);
            let part = mesh.name.replace(/_?LOD1.*$/i, '');
            // Single-part bricks are named after the model; call that part "body".
            if (part.replace(/_\d+$/, '') === name) part = 'body';
            const geo = bake(mesh.geometry, mesh.matrixWorld);
            if (isLod) lods.set(part, geo);
            else {
              const mat = mesh.material as THREE.MeshStandardMaterial;
              model.set(part, { geo, lod1: geo, color: mat.color ? mat.color.clone() : new THREE.Color(1, 1, 1) });
            }
          });
          for (const [part, geo] of lods) {
            const p = model.get(part);
            if (p) p.lod1 = geo;
          }
          a.models.set(name, model.size ? model : fallback());
        } catch (e) {
          console.warn('[assets] fallback for', name, e);
          a.models.set(name, fallback());
        }
        onProgress?.(++done / MODELS.length);
      }),
    );
    return a;
  }

  get(name: ModelName): Model {
    return this.models.get(name) ?? fallback();
  }

  /**
   * One geometry with per-vertex colours for a whole model (or some of its parts),
   * so a prop is a single draw. `tint` parts get white vertices (the instance or
   * material colour shows through); `skip` parts are left out.
   */
  merged(name: ModelName, opts: { only?: string[]; skip?: string[]; white?: string[]; lod?: boolean; colors?: Record<string, number> } = {}): THREE.BufferGeometry {
    const geos: THREE.BufferGeometry[] = [];
    for (const [part, p] of this.get(name)) {
      if (opts.only && !opts.only.includes(part)) continue;
      if (opts.skip?.includes(part)) continue;
      const g = (opts.lod ? p.lod1 : p.geo).clone();
      const c = opts.white?.includes(part) ? new THREE.Color(1, 1, 1) : opts.colors?.[part] != null ? new THREE.Color(opts.colors[part]) : p.color;
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geos.push(g.index ? g.toNonIndexed() : g);
    }
    if (!geos.length) return new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const m = mergeGeometries(geos, false);
    m.computeBoundingSphere();
    return m ?? geos[0];
  }
}
