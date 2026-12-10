import * as THREE from 'three';
import type { Assets, ModelName } from './assets';
import type { CourseGeom, Pt } from '../sim/geom';
import type { Course, WorldId } from '../sim/types';
import { surfaceAt } from '../sim/geom';

/** Half width of the track deck (z). */
export const DECK_W = 1.25;
const DECK_T = 0.28;

export interface WorldStyle {
  plankA: string;
  plankB: string;
  gap: string;
  rail: number;
  post: number;
  ground: number;
  pond: number;
  roof: number;
  sky: number;
  hemiGround: number;
  sun: number;
  sunI: number;
  bg: string;
  /** CSS colour behind the painting while it loads. */
  bgColor: string;
}

export const STYLES: Record<WorldId, WorldStyle> = {
  backyard: {
    plankA: '#e8b77c', plankB: '#dca66a', gap: '#9a6235', rail: 0xb8733d, post: 0x8a5a35,
    ground: 0x79c25f, pond: 0x3fa9e6, roof: 0x3e9a3c, sky: 0xffffff, hemiGround: 0xa8d08c, sun: 0xfff1d6, sunI: 2.1,
    bg: './bg-backyard.jpg', bgColor: '#9fd3f2',
  },
  playroom: {
    plankA: '#ff9a3c', plankB: '#ff8a1f', gap: '#d4600c', rail: 0x2f7de0, post: 0xffc93c,
    ground: 0xd6a36a, pond: 0x4a90e2, roof: 0x7a5bd1, sky: 0xfff6e8, hemiGround: 0xe8c9a0, sun: 0xffe9c9, sunI: 1.8,
    bg: './bg-playroom.jpg', bgColor: '#f3dcc0',
  },
  boardwalk: {
    plankA: '#c99e72', plankB: '#b88d62', gap: '#6e4c2f', rail: 0x6b4a2e, post: 0x5c4330,
    ground: 0x2f9be0, pond: 0x2f9be0, roof: 0xe8573f, sky: 0xfff3e2, hemiGround: 0x8fc3df, sun: 0xffe0b8, sunI: 2.2,
    bg: './bg-boardwalk.jpg', bgColor: '#ffd9a8',
  },
};

const DECOR: Record<WorldId, { back: ModelName[]; front: ModelName[]; edge?: ModelName }> = {
  backyard: { back: ['tree', 'bush', 'bush'], front: ['bush'], edge: 'fence' },
  playroom: { back: ['book', 'toy_block', 'toy_block'], front: ['toy_block', 'book'] },
  boardwalk: { back: ['buoy', 'lamp_post'], front: ['buoy'] },
};

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function hash(str: string) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

const texCache = new Map<string, THREE.Texture>();
function plankTexture(st: WorldStyle): THREE.Texture {
  const key = st.plankA + st.plankB;
  let t = texCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  const n = 4;
  const w = c.width / n;
  for (let i = 0; i < n; i++) {
    g.fillStyle = i % 2 ? st.plankA : st.plankB;
    g.fillRect(i * w, 0, w, c.height);
    // Grain.
    g.globalAlpha = 0.12;
    g.fillStyle = st.gap;
    for (let k = 0; k < 5; k++) g.fillRect(i * w + 6 + k * 11, 4 + ((i * 7 + k * 13) % 20), 2, 30);
    g.globalAlpha = 1;
    g.fillStyle = st.gap;
    g.fillRect(i * w, 0, 3, c.height);
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

let checkerTex: THREE.Texture | null = null;
/** Black-and-white checks for the finish stripe: 2 across the line, 8 along the deck. */
function checkerTexture(): THREE.Texture {
  if (checkerTex) return checkerTex;
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 2; i++) {
    for (let j = 0; j < 8; j++) {
      g.fillStyle = (i + j) % 2 ? '#1d2230' : '#f7f4ec';
      g.fillRect(i * 16, j * 16, 16, 16);
    }
  }
  checkerTex = new THREE.CanvasTexture(c);
  checkerTex.colorSpace = THREE.SRGBColorSpace;
  checkerTex.magFilter = THREE.NearestFilter;
  return checkerTex;
}

let fadeTex: THREE.Texture | null = null;
/** Alpha ramp so the ground strip melts into the painted backdrop. */
function groundFade(): THREE.Texture {
  if (fadeTex) return fadeTex;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createLinearGradient(0, 0, 0, 64);
  gr.addColorStop(0, '#000');
  gr.addColorStop(0.45, '#fff');
  gr.addColorStop(1, '#fff');
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 64);
  fadeTex = new THREE.CanvasTexture(c);
  return fadeTex;
}

/** The course diorama: deck, supports, ground, ponds, tunnel roofs, rocks, gate, finish, tank, decor. */
export class CourseView {
  readonly group = new THREE.Group();
  readonly style: WorldStyle;
  /** The plunger node inside the start gate (animated on Go). */
  plunger: THREE.Object3D | null = null;
  plungerHome = 0;
  readonly tankPos = new THREE.Vector3();
  readonly groundY: number;
  private disposables: { dispose(): void }[] = [];

  constructor(
    readonly course: Course,
    readonly geom: CourseGeom,
    private assets: Assets,
    lowDetail: boolean,
  ) {
    this.style = STYLES[course.world];
    const st = this.style;
    const g = geom;
    this.groundY = g.pondY;
    const lod = lowDetail ? 1 : 0;

    // Deck: top strip (planks) + front face, one mesh per piece.
    const deckMat = new THREE.MeshStandardMaterial({ map: plankTexture(st), roughness: 0.75, metalness: 0 });
    const faceMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(st.gap).lerp(new THREE.Color(st.plankB), 0.45), roughness: 0.85 });
    const railMat = new THREE.MeshStandardMaterial({ color: st.rail, roughness: 0.6 });
    this.disposables.push(deckMat, faceMat, railMat);
    for (const piece of g.pieces) {
      this.addDeck(piece, deckMat, faceMat, railMat);
    }

    // Supports under the deck.
    const postMat = new THREE.MeshStandardMaterial({ color: st.post, roughness: 0.8 });
    const postGeo = new THREE.BoxGeometry(0.22, 1, 0.22);
    postGeo.translate(0, -0.5, 0);
    this.disposables.push(postMat, postGeo);
    const posts: THREE.Matrix4[] = [];
    for (const piece of g.pieces) {
      const x0 = piece[0].x;
      const x1 = piece[piece.length - 1].x;
      for (let x = x0 + 0.35; x <= x1 - 0.2; x += 2.2) {
        const y = surfaceAt(g, x);
        if (y == null) continue;
        const top = y - DECK_T;
        const len = top - this.groundY + 0.2;
        if (len <= 0.05) continue;
        for (const z of [-DECK_W + 0.25, DECK_W - 0.25]) {
          posts.push(new THREE.Matrix4().compose(new THREE.Vector3(x, top, z), new THREE.Quaternion(), new THREE.Vector3(1, len, 1)));
        }
      }
    }
    if (posts.length) {
      const im = new THREE.InstancedMesh(postGeo, postMat, posts.length);
      posts.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = true;
      im.receiveShadow = true;
      this.group.add(im);
    }

    // Ground strip that fades into the painting at the back.
    const gx0 = g.padX0 - 30;
    const gx1 = g.endX + 30;
    const groundGeo = new THREE.PlaneGeometry(gx1 - gx0, 26, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    groundGeo.translate((gx0 + gx1) / 2, this.groundY, -6);
    const groundMat = new THREE.MeshStandardMaterial({
      color: st.ground,
      roughness: course.world === 'boardwalk' ? 0.25 : 0.95,
      metalness: course.world === 'boardwalk' ? 0.1 : 0,
      transparent: true,
      alphaMap: groundFade(),
      depthWrite: false,
    });
    // Alpha ramp runs along the strip's depth (v), opaque at the front.
    const uv = groundGeo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i));
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.receiveShadow = true;
    ground.renderOrder = -1;
    this.group.add(ground);
    this.disposables.push(groundGeo, groundMat);
    // The strip's opaque front edge sits at z = 7. A tall portrait screen sees
    // ground much nearer the camera than that, and the backdrop showed under a
    // hard seam. An opaque apron in the same material carries
    // the ground on toward the camera.
    const apronGeo = new THREE.PlaneGeometry(gx1 - gx0, 120, 1, 1);
    apronGeo.rotateX(-Math.PI / 2);
    apronGeo.translate((gx0 + gx1) / 2, this.groundY, 7 + 60 - 0.01);
    const apronMat = new THREE.MeshStandardMaterial({
      color: st.ground,
      roughness: groundMat.roughness,
      metalness: groundMat.metalness,
      depthWrite: false,
    });
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.receiveShadow = true;
    apron.renderOrder = -1;
    this.group.add(apron);
    this.disposables.push(apronGeo, apronMat);

    // Ponds under gaps (the sea is everywhere on the boardwalk).
    const pondMat = new THREE.MeshStandardMaterial({ color: st.pond, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.92 });
    this.disposables.push(pondMat);
    for (const gap of g.gaps) {
      if (course.world === 'boardwalk') break;
      const w = gap.x1 - gap.x0 + 3.2;
      const pg = new THREE.CircleGeometry(1, 28);
      pg.rotateX(-Math.PI / 2);
      pg.scale(w / 2, 1, 2.6);
      pg.translate((gap.x0 + gap.x1) / 2, this.groundY + 0.03, 0);
      this.disposables.push(pg);
      const pond = new THREE.Mesh(pg, pondMat);
      pond.receiveShadow = true;
      this.group.add(pond);
      for (let k = 0; k < 4; k++) {
        const rim = assets.clone('pond_rim', { lod });
        const a = (k / 4) * Math.PI * 2 + 0.4;
        rim.position.set((gap.x0 + gap.x1) / 2 + Math.cos(a) * (w / 2 + 0.1), this.groundY, Math.sin(a) * 2.7);
        rim.rotation.y = -a + Math.PI / 2;
        this.group.add(rim);
      }
    }

    // Tunnel roofs.
    const roofMat = new THREE.MeshStandardMaterial({ color: st.roof, roughness: 0.8 });
    this.disposables.push(roofMat);
    for (const c of g.ceilings) {
      const w = c.x1 - c.x0;
      const box = new THREE.BoxGeometry(w, 0.9, DECK_W * 2 + 0.6);
      box.translate((c.x0 + c.x1) / 2, c.y + 0.45, 0);
      this.disposables.push(box);
      const roof = new THREE.Mesh(box, roofMat);
      roof.castShadow = true;
      roof.receiveShadow = true;
      this.group.add(roof);
      // Pillars at both ends.
      for (const x of [c.x0 + 0.15, c.x1 - 0.15]) {
        for (const z of [-DECK_W - 0.15, DECK_W + 0.15]) {
          const y = surfaceAt(g, x) ?? c.y - 3;
          const pg = new THREE.BoxGeometry(0.26, c.y - y + 0.1, 0.26);
          pg.translate(x, (c.y + y) / 2, z);
          this.disposables.push(pg);
          const pil = new THREE.Mesh(pg, roofMat);
          pil.castShadow = true;
          this.group.add(pil);
        }
      }
      if (course.world === 'backyard') {
        for (let x = c.x0 + 0.6; x < c.x1; x += 1.3) {
          const b = assets.clone('bush', { lod });
          b.position.set(x, c.y + 0.75, -0.2);
          b.scale.setScalar(0.9);
          this.group.add(b);
        }
      }
    }

    // Stones on rocky stretches. Grey faceted rocks read as clipping
    // debris, so the Playroom gets glossy toy marbles, the outdoor
    // worlds smooth pebbles in warm tints.
    const toy = course.world === 'playroom';
    const stoneGeo = new THREE.IcosahedronGeometry(toy ? 0.2 : 0.24, toy ? 3 : 1);
    if (!toy) stoneGeo.scale(1.15, 0.72, 1);
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: toy ? 0.18 : 0.8, metalness: 0 });
    this.disposables.push(stoneGeo, stoneMat);
    const tints = toy ? [0x4fb3ff, 0xff6b6b, 0x7bd66b, 0xffc94a, 0xb98cff] : [0xb7aea2, 0xa69c90, 0xc4b8a6, 0x9d9a94];
    const stones: THREE.Matrix4[] = [];
    const colors: number[] = [];
    const r = rng(hash(course.id));
    for (const rk of g.rocks) {
      const seg = course.track.find((s) => s.t === 'rocks');
      const n = seg && seg.t === 'rocks' ? seg.n : 5;
      const l = (rk.x1 - rk.x0) / n;
      for (let k = 0; k < n; k++) {
        const x = rk.x0 + l * (k + 0.5);
        const y = surfaceAt(g, x) ?? 0;
        for (const z of [-0.85, -0.2, 0.45, 1.0]) {
          const s = 0.8 + r() * 0.5;
          stones.push(
            new THREE.Matrix4().compose(
              new THREE.Vector3(x + (r() - 0.5) * 0.3, y - (toy ? 0.1 : 0.12), z + (r() - 0.5) * 0.2),
              new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 3, r() * 3, r() * 3)),
              new THREE.Vector3(s, s, s),
            ),
          );
          colors.push(tints[Math.floor(r() * tints.length)]);
        }
      }
    }
    if (stones.length) {
      const im = new THREE.InstancedMesh(stoneGeo, stoneMat, stones.length);
      const col = new THREE.Color();
      stones.forEach((m, i) => {
        im.setMatrixAt(i, m);
        im.setColorAt(i, col.setHex(colors[i]));
      });
      im.castShadow = true;
      im.receiveShadow = true;
      this.group.add(im);
    }

    // Start gate with the plunger, behind the cart.
    const gate = assets.clone('start_gate', { tint: { frame: 0xff8a1f, trim: 0xfff8ec } });
    gate.position.set(g.gridX - 0.75, 0, 0);
    this.group.add(gate);
    gate.traverse((o) => {
      if (o.name === 'plunger') this.plunger = o;
    });
    if (this.plunger) this.plungerHome = this.plunger.position.x;

    // Finish arch and the tank the fish jumps into.
    const fy = surfaceAt(g, g.finishX) ?? 0;
    // The arch used to span the deck, so its near post crossed every cart that
    // stopped under it. It now stands behind the deck, turned
    // to face the camera (the checks read face-on), on legs down to the
    // ground, and a checked stripe on the planks marks the line itself.
    const arch = assets.clone('finish_arch');
    const az = -DECK_W - 0.35;
    arch.position.set(g.finishX, fy, az);
    arch.rotation.y = Math.PI / 2;
    this.group.add(arch);
    const frame = arch.getObjectByName('finish_arch_frame') as THREE.Mesh | undefined;
    const frameMat = frame?.isMesh ? (frame.material as THREE.Material) : null;
    const legLen = fy - this.groundY;
    if (frameMat && legLen > 0.1) {
      const legGeo = new THREE.BoxGeometry(0.3, legLen, 0.3);
      this.disposables.push(legGeo);
      for (const dx of [-1.75, 1.75]) {
        const leg = new THREE.Mesh(legGeo, frameMat);
        leg.position.set(g.finishX + dx, this.groundY + legLen / 2, az);
        leg.castShadow = true;
        this.group.add(leg);
      }
    }
    const stripeGeo = new THREE.PlaneGeometry(0.6, DECK_W * 2);
    stripeGeo.rotateX(-Math.PI / 2);
    const stripeMat = new THREE.MeshStandardMaterial({ map: checkerTexture(), roughness: 0.7 });
    const stripe = new THREE.Mesh(stripeGeo, stripeMat);
    stripe.position.set(g.finishX, fy + 0.012, 0);
    stripe.receiveShadow = true;
    this.group.add(stripe);
    this.disposables.push(stripeGeo, stripeMat);
    // Past the end of the deck and only a little behind it, so a stopped cart
    // never hides it from the side-on camera.
    const tank = assets.clone('tank');
    const tx = g.endX + 1.6;
    const tz = -0.7;
    const ty = (surfaceAt(g, g.endX - 0.1) ?? fy) - 0.9;
    tank.position.set(tx, ty, tz);
    this.group.add(tank);
    this.tankPos.set(tx, ty + 1.6, tz);
    // A stand under the tank.
    const standGeo = new THREE.BoxGeometry(3.1, Math.max(0.2, ty - this.groundY), 3.1);
    standGeo.translate(tx, (ty + this.groundY) / 2, tz);
    const stand = new THREE.Mesh(standGeo, faceMat);
    stand.receiveShadow = true;
    this.group.add(stand);
    this.disposables.push(standGeo);

    this.addDecor(lod, r);
  }

  private addDeck(piece: Pt[], deckMat: THREE.Material, faceMat: THREE.Material, railMat: THREE.Material) {
    if (piece.length < 2) return;
    const top: number[] = [];
    const topUv: number[] = [];
    const face: number[] = [];
    const rail: number[] = [];
    let s = 0;
    for (let i = 0; i < piece.length; i++) {
      const p = piece[i];
      if (i > 0) s += Math.hypot(p.x - piece[i - 1].x, p.y - piece[i - 1].y);
      top.push(p.x, p.y, -DECK_W, p.x, p.y, DECK_W);
      topUv.push(s / 2, 0, s / 2, 1);
      face.push(p.x, p.y, DECK_W, p.x, p.y - DECK_T, DECK_W);
      rail.push(p.x, p.y + 0.16, DECK_W + 0.02, p.x, p.y - 0.02, DECK_W + 0.02);
    }
    const strip = (pos: number[], uv?: number[], flip = false) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      if (uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const idx: number[] = [];
      for (let i = 0; i < pos.length / 6 - 1; i++) {
        const a = i * 2;
        if (flip) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
        else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      geo.setIndex(idx);
      geo.computeVertexNormals();
      this.disposables.push(geo);
      return geo;
    };
    const topMesh = new THREE.Mesh(strip(top, topUv), deckMat);
    topMesh.receiveShadow = true;
    const faceMesh = new THREE.Mesh(strip(face, undefined, true), faceMat);
    faceMesh.receiveShadow = true;
    const railMesh = new THREE.Mesh(strip(rail, undefined, true), railMat);
    railMesh.castShadow = true;
    const back = rail.map((v, i) => (i % 3 === 2 ? -v : v));
    const railBack = new THREE.Mesh(strip(back, undefined, false), railMat);
    this.group.add(topMesh, faceMesh, railMesh, railBack);
  }

  private addDecor(lod: 0 | 1 | 2, r: () => number) {
    const g = this.geom;
    const d = DECOR[this.course.world];
    const x0 = g.padX0 - 6;
    const x1 = g.endX + 6;
    // Back row.
    for (let x = x0; x < x1; x += 3.2 + r() * 2.6) {
      const name = d.back[Math.floor(r() * d.back.length)];
      const o = this.assets.clone(name, { lod, shadow: false });
      const z = -4.2 - r() * 3.2;
      o.position.set(x, this.groundY, z);
      o.rotation.y = (r() - 0.5) * 1.2;
      const sc = name === 'tree' ? 1.5 + r() * 0.6 : name === 'lamp_post' ? 1.1 : 1.1 + r() * 0.5;
      o.scale.setScalar(sc);
      if (name === 'buoy') o.position.y += -0.25;
      this.group.add(o);
    }
    // Front row: sparse and low so it never hides the cart.
    for (let x = x0 + 2; x < x1; x += 6 + r() * 5) {
      const name = d.front[Math.floor(r() * d.front.length)];
      const o = this.assets.clone(name, { lod, shadow: false });
      o.position.set(x, this.groundY, 3.4 + r() * 1.2);
      o.rotation.y = r() * Math.PI;
      o.scale.setScalar(0.9 + r() * 0.3);
      if (name === 'buoy') o.position.y += -0.25;
      this.group.add(o);
    }
    if (d.edge) {
      for (let x = x0; x < x1; x += 2) {
        const f = this.assets.clone(d.edge, { lod, shadow: false });
        f.position.set(x + 1, this.groundY, -8.2);
        f.scale.set(1, 1.3, 1);
        this.group.add(f);
      }
    }
  }

  dispose() {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}
