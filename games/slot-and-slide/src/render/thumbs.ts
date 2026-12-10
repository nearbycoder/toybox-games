import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { brickGeometry } from './geo.ts';
import { pieceColor } from './palette.ts';
import { coords, type Puzzle } from '../logic/puzzle.ts';

/**
 * Renders each piece on its own for the tray, seen from the same angle as the
 * main camera, so a piece in the tray looks like it will in the frame.
 */
export class Thumbs {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private meshes: THREE.Group[] = [];
  private radius = 1;
  readonly px: number;

  constructor(px = 160) {
    this.px = px;
    try {
      const canvas = document.createElement('canvas');
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(px, px, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.toneMapping = THREE.NeutralToneMapping;
      this.renderer.setClearColor(0x000000, 0);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.scene.environmentIntensity = 0.6;
      pmrem.dispose();
    } catch {
      this.renderer = null;
    }
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xd8cdbf, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 1.5);
    key.position.set(-5, 13, 7);
    this.scene.add(key);
  }

  load(p: Puzzle) {
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.traverse((o) => {
        (o as THREE.Mesh).geometry?.dispose();
        ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose();
      });
    }
    this.meshes = [];
    let r = 0;
    p.pieces.forEach((pc, k) => {
      const cells = pc.cells.map((c) => coords(p, c));
      const g = brickGeometry(cells);
      const color = new THREE.Color(pieceColor(k, pc.key));
      const body = new THREE.Mesh(
        g.body,
        new THREE.MeshStandardMaterial({ color, roughness: pc.key ? 0.28 : 0.38, metalness: pc.key ? 0.35 : 0 }),
      );
      const edges = new THREE.LineSegments(g.edges, new THREE.LineBasicMaterial({ color: color.clone().multiplyScalar(0.45) }));
      const group = new THREE.Group();
      group.add(body, edges);
      // Centre the piece on its bounding box.
      const box = new THREE.Box3().setFromObject(body);
      const c = box.getCenter(new THREE.Vector3());
      body.position.sub(c);
      edges.position.sub(c);
      r = Math.max(r, box.getSize(new THREE.Vector3()).length() / 2);
      group.visible = false;
      this.scene.add(group);
      this.meshes.push(group);
    });
    this.radius = Math.max(1.2, r);
  }

  /** Draw piece k into a 2D canvas, from the given yaw and pitch. */
  draw(k: number, yaw: number, pitch: number, out: HTMLCanvasElement) {
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, out.width, out.height);
    if (!this.renderer || !this.meshes[k]) return;
    const r = this.radius * 1.02;
    this.camera.left = -r;
    this.camera.right = r;
    this.camera.top = r;
    this.camera.bottom = -r;
    this.camera.updateProjectionMatrix();
    const d = 20;
    this.camera.position.set(d * Math.sin(yaw) * Math.cos(pitch), d * Math.sin(pitch), d * Math.cos(yaw) * Math.cos(pitch));
    this.camera.lookAt(0, 0, 0);
    this.meshes.forEach((m, i) => (m.visible = i === k));
    this.renderer.render(this.scene, this.camera);
    ctx.drawImage(this.renderer.domElement, 0, 0, out.width, out.height);
  }
}
