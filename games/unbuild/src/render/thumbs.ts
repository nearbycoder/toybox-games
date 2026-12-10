import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { Assets, ModelName } from './assets.ts';

/**
 * Small pictures of models (PNG data URLs) for the HTML screens: the title's
 * treasure shelf and the encore list. Rendered once with a throwaway WebGL
 * context, so they match the 3D look exactly.
 */
export function renderThumbs(assets: Assets, names: ModelName[], size = 128): string[] {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  let r: THREE.WebGLRenderer;
  try {
    r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  try {
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.NeutralToneMapping;
    r.setClearColor(0x000000, 0);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(r);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.55;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xc9b79a, 1.2));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
    key.position.set(-2, 3, 3);
    scene.add(key);
    const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    cam.position.set(0, 0.45, 2.55);
    cam.lookAt(0, 0, 0);
    for (const n of names) {
      const { obj, size: s } = assets.clone(n);
      obj.scale.setScalar(1 / Math.max(s.x, s.y, s.z, 0.001));
      obj.rotation.y = -0.45;
      scene.add(obj);
      r.render(scene, cam);
      out.push(canvas.toDataURL('image/png'));
      scene.remove(obj);
    }
    pmrem.dispose();
  } catch {
    // Pictures are a nicety: the shelf falls back to icons.
  }
  r.dispose();
  r.forceContextLoss();
  return out;
}
