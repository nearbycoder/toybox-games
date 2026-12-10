import * as THREE from 'three';
import type { ItemKind } from '../logic/types';
import type { PartLib } from './assets';
import { itemMesh, type TrophyKind } from './items';

/**
 * Renders items to small PNG pictures for the tray and the trophy shelf.
 * Draws in a corner of the game canvas and copies the pixels straight away
 * (same task, so the drawing buffer is still there), then the next frame
 * paints over it.
 */
export class IconMaker {
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  private cache = new Map<string, string>();
  private out = document.createElement('canvas');
  private renderer: THREE.WebGLRenderer;
  private lib: PartLib;

  constructor(renderer: THREE.WebGLRenderer, lib: PartLib, env: THREE.Texture | null) {
    this.renderer = renderer;
    this.lib = lib;
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.6;
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb59a7a, 1.3));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-3, 6, 5);
    this.scene.add(key);
    this.out.width = this.out.height = 128;
  }

  icon(kind: ItemKind, col: string, trophy: TrophyKind = 'cup'): string {
    const k = `${kind}:${col}:${kind === 'trophy' ? trophy : ''}`;
    const hit = this.cache.get(k);
    if (hit) return hit;
    const url = this.draw(kind, col, trophy);
    this.cache.set(k, url);
    return url;
  }

  private draw(kind: ItemKind, col: string, trophy: TrophyKind): string {
    const obj = itemMesh(this.lib, kind, col, trophy);
    const g = new THREE.Group();
    g.add(obj);
    // A good angle for each kind of thing.
    if (kind === 'gS' || kind === 'gM' || kind === 'gL') obj.rotation.x = 1.05;
    else if (kind === 'rod') obj.rotation.set(0, 0.6, 0.35);
    else if (kind === 'ramp') obj.rotation.set(0.35, -0.5, 0);
    else if (kind !== 'trophy' && kind !== 'marble') obj.rotation.y = -0.55;
    this.scene.add(g);
    const box = new THREE.Box3().setFromObject(g);
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const pitch = kind === 'trophy' ? 0.2 : 0.62;
    const dist = r / Math.sin(THREE.MathUtils.degToRad(13.2));
    this.cam.position.set(c.x, c.y + Math.sin(pitch) * dist, c.z + Math.cos(pitch) * dist);
    this.cam.lookAt(c);

    const r0 = this.renderer;
    const px = 128;
    const dpr = r0.getPixelRatio();
    const size = new THREE.Vector2();
    r0.getSize(size);
    const prevVp = new THREE.Vector4();
    r0.getViewport(prevVp);
    const s = px / dpr;
    r0.setScissorTest(true);
    r0.setViewport(0, 0, s, s);
    r0.setScissor(0, 0, s, s);
    const prevClear = r0.getClearAlpha();
    r0.setClearColor(0x000000, 0);
    r0.clear();
    r0.render(this.scene, this.cam);
    const ctx = this.out.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    const canvas = r0.domElement;
    const sy = canvas.height - Math.round(s * dpr);
    ctx.drawImage(canvas, 0, sy, Math.round(s * dpr), Math.round(s * dpr), 0, 0, 128, 128);
    r0.setScissorTest(false);
    r0.setViewport(prevVp);
    r0.setClearColor(0x000000, prevClear);
    this.scene.remove(g);
    return this.out.toDataURL('image/png');
  }
}
