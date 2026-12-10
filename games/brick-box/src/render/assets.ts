import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * A float copy of a geometry. Quantized GLBs store positions as small
 * integers; baking the node transform into those would round every vertex.
 */
function floatGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const get = [
    (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => a.getX(i),
    (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => a.getY(i),
    (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => a.getZ(i),
    (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number) => a.getW(i),
  ];
  for (const [name, a] of Object.entries(src.attributes)) {
    const n = a.count;
    const k = a.itemSize;
    const arr = new Float32Array(n * k);
    for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) arr[i * k + j] = get[j](a, i);
    geo.setAttribute(name, new THREE.BufferAttribute(arr, k));
  }
  if (src.index) geo.setIndex(src.index.clone());
  for (const g of src.groups) geo.addGroup(g.start, g.count, g.materialIndex);
  return geo;
}

/** Named meshes from the Sculta → Hullyeah GLBs, baked to their part origin. */
export class PartLib {
  private parts = new Map<string, { geo: THREE.BufferGeometry; mat: THREE.MeshStandardMaterial }>();
  private tints = new Map<string, THREE.MeshStandardMaterial>();

  static async load(urls: string[]): Promise<PartLib> {
    const lib = new PartLib();
    const loader = new GLTFLoader();
    await Promise.all(urls.map((u) => lib.add(loader, u)));
    return lib;
  }

  async add(loader: GLTFLoader, url: string, prefix = '') {
    try {
      const g = await loader.loadAsync(url);
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = m.material as THREE.MeshStandardMaterial;
        if (mat.name === 'collision_hull') return;
        // Hullyeah puts the dequantisation on the node: bake it, so the
        // geometry sits at the part's own origin, as modelled.
        const geo = floatGeometry(m.geometry);
        geo.applyMatrix4(m.matrixWorld);
        geo.computeBoundingBox();
        geo.computeBoundingSphere();
        if (!geo.getAttribute('normal')) geo.computeVertexNormals();
        const name = prefix + (m.name || m.parent?.name || 'part');
        this.parts.set(name, { geo, mat });
      });
    } catch (e) {
      console.warn('[parts] failed to load', url, e);
    }
  }

  has(name: string) {
    return this.parts.has(name);
  }

  geometry(name: string): THREE.BufferGeometry {
    return this.parts.get(name)?.geo ?? new THREE.BoxGeometry(0.5, 0.5, 0.5);
  }

  /** A new mesh of a part; `tint` recolours its "body" / "metal" / "door" material. */
  mesh(name: string, tint?: number, opts: { rough?: number; metal?: number } = {}): THREE.Mesh {
    const p = this.parts.get(name);
    if (!p) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshStandardMaterial({ color: tint ?? 0xff00ff }));
      m.name = name;
      return m;
    }
    let mat: THREE.Material = p.mat;
    if (tint != null) {
      const key = `${p.mat.name}:${tint}:${opts.rough ?? ''}:${opts.metal ?? ''}`;
      let t = this.tints.get(key);
      if (!t) {
        t = p.mat.clone();
        t.color = new THREE.Color(tint);
        if (opts.rough != null) t.roughness = opts.rough;
        if (opts.metal != null) t.metalness = opts.metal;
        this.tints.set(key, t);
      }
      mat = t;
    }
    const m = new THREE.Mesh(p.geo, mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
}
