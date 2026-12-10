import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export interface BrickAssets {
  plate: THREE.BufferGeometry;
  plateLow: THREE.BufferGeometry;
}

/**
 * Loads the Sculta 1x1 plate (conditioned by Hullyeah: LOD1/LOD2, quantized).
 * Normalizes it to Y-up, base at y=0, centred on x/z, 1 unit = 1 cell.
 * Falls back to a procedural plate so the game never breaks.
 */
export async function loadBricks(url: string): Promise<BrickAssets> {
  try {
    const gltf = await new GLTFLoader().loadAsync(url);
    gltf.scene.updateMatrixWorld(true);
    const find = (name: string) => {
      let found: THREE.BufferGeometry | null = null;
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!found && m.isMesh && m.name === name) found = bake(m);
      });
      return found as THREE.BufferGeometry | null;
    };
    const plate = find('plate');
    if (!plate) throw new Error('plate mesh missing');
    const plateLow = find('plate_LOD1') ?? plate;
    return { plate, plateLow };
  } catch (e) {
    console.warn('[assets] using procedural plate', e);
    const p = proceduralPlate();
    return { plate: p, plateLow: p };
  }
}

function bake(m: THREE.Mesh): THREE.BufferGeometry {
  let g = m.geometry.clone();
  // Dequantize to plain floats first (KHR_mesh_quantization stores int16 and
  // puts the scale in the node matrix; transforming int arrays would truncate).
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name) as THREE.BufferAttribute;
    if (!(a.array instanceof Float32Array) || a.normalized) {
      const f = new Float32Array(a.count * a.itemSize);
      const get = [a.getX, a.getY, a.getZ, a.getW];
      for (let i = 0; i < a.count; i++)
        for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = get[k].call(a, i);
      g.setAttribute(name, new THREE.BufferAttribute(f, a.itemSize));
    }
  }
  g.applyMatrix4(m.matrixWorld);
  g.computeBoundingBox();
  let bb = g.boundingBox!;
  const size = bb.getSize(new THREE.Vector3());
  // If the stud points along Z (Z-up export), rotate to Y-up.
  if (size.z < size.y - 0.05 && Math.abs(size.x - size.y) > 0.2) {
    g.rotateX(-Math.PI / 2);
    g.computeBoundingBox();
    bb = g.boundingBox!;
  }
  const c = bb.getCenter(new THREE.Vector3());
  g.translate(-c.x, -bb.min.y, -c.z);
  // Flat tops, soft bevels: re-derive normals with a crease angle so the big
  // faces don't pick up smoothing gradients from the bevel ring.
  g.deleteAttribute('uv');
  g = toCreasedNormals(g, THREE.MathUtils.degToRad(32));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

function proceduralPlate(): THREE.BufferGeometry {
  const body = new THREE.BoxGeometry(0.96, 0.4, 0.96);
  body.translate(0, 0.2, 0);
  const stud = new THREE.CylinderGeometry(0.3, 0.3, 0.2, 20);
  stud.translate(0, 0.5, 0);
  const strip = (g: THREE.BufferGeometry) => {
    const out = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(out.attributes)) if (n !== 'position' && n !== 'normal') out.deleteAttribute(n);
    return out;
  };
  return mergeGeometries([strip(body), strip(stud)])!;
}

/** A flat X made of two crossed bars, lying on the board. */
export function xMarkGeometry(): THREE.BufferGeometry {
  const a = new THREE.BoxGeometry(0.56, 0.04, 0.09);
  a.rotateY(Math.PI / 4);
  const b = new THREE.BoxGeometry(0.56, 0.04, 0.09);
  b.rotateY(-Math.PI / 4);
  const g = mergeGeometries([a, b])!;
  g.translate(0, 0.03, 0);
  return g;
}
