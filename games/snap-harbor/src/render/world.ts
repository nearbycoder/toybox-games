import * as THREE from 'three';
import { BUILDINGS, DISTRICTS } from '../sim/content';
import { dims } from '../sim/pieces';

// The static harbor: sky, sea, studded land, foam, the light, and the camera rig.
// Moods (storm → morning → day → golden → dusk → night) are blended by progress.

export const WATER_Y = -1.7;
const GX0 = -64, GX1 = 64, GZ0 = -66, GZ1 = 46;
const BOTTOM = -3.2;

export interface Mood {
  top: number;
  bot: number;
  sun: number;
  sunI: number;
  hemiS: number;
  hemiG: number;
  hemiI: number;
  water: number;
  elev: number;
  az: number;
  rain: number;
  night: number;
  exposure: number;
}

const MOODS: Mood[] = [
  // 0 storm
  { top: 0x4f5d6e, bot: 0x8e99a5, sun: 0xc9d3e0, sunI: 0.9, hemiS: 0xa9b6c6, hemiG: 0x4a4f45, hemiI: 1.25, water: 0x3e6278, elev: 0.9, az: 0.6, rain: 1, night: 0, exposure: 0.95 },
  // 1 clearing morning
  { top: 0x6fb0e6, bot: 0xd9ecf3, sun: 0xfff0d8, sunI: 2.3, hemiS: 0xcfe6ff, hemiG: 0x6d7a55, hemiI: 1.15, water: 0x2f8fc4, elev: 0.75, az: 0.9, rain: 0, night: 0, exposure: 1.0 },
  // 2 day
  { top: 0x3f9be6, bot: 0xcdeaf7, sun: 0xfff6e6, sunI: 2.7, hemiS: 0xd6ecff, hemiG: 0x7a8a5a, hemiI: 1.1, water: 0x2496d2, elev: 1.0, az: 0.5, rain: 0, night: 0, exposure: 1.0 },
  // 3 golden
  { top: 0x5a8fd0, bot: 0xffd9a8, sun: 0xffc98a, sunI: 2.3, hemiS: 0xffe2c4, hemiG: 0x7a6a4a, hemiI: 1.05, water: 0x2f86b8, elev: 0.55, az: -0.4, rain: 0, night: 0, exposure: 1.02 },
  // 4 dusk
  { top: 0x2e3f78, bot: 0xf29b7a, sun: 0xff9a6a, sunI: 1.3, hemiS: 0xb7a6d8, hemiG: 0x4a3f55, hemiI: 0.85, water: 0x2d5f92, elev: 0.16, az: -0.8, rain: 0, night: 0.55, exposure: 1.05 },
  // 5 night (lighthouse lit)
  { top: 0x112250, bot: 0x3a5a92, sun: 0xb4c8ff, sunI: 0.6, hemiS: 0x9cb2ea, hemiG: 0x463e5c, hemiI: 1.45, water: 0x1f4878, elev: 0.75, az: 2.4, rain: 0, night: 1, exposure: 1.25 },
];

function lerpMood(t: number): Mood {
  const i = Math.max(0, Math.min(MOODS.length - 1, Math.floor(t)));
  const j = Math.min(MOODS.length - 1, i + 1);
  const f = Math.max(0, Math.min(1, t - i));
  const a = MOODS[i], b = MOODS[j];
  const c = (x: number, y: number) => new THREE.Color(x).lerp(new THREE.Color(y), f).getHex();
  const n = (x: number, y: number) => x + (y - x) * f;
  return {
    top: c(a.top, b.top), bot: c(a.bot, b.bot), sun: c(a.sun, b.sun), sunI: n(a.sunI, b.sunI),
    hemiS: c(a.hemiS, b.hemiS), hemiG: c(a.hemiG, b.hemiG), hemiI: n(a.hemiI, b.hemiI), water: c(a.water, b.water),
    elev: n(a.elev, b.elev), az: n(a.az, b.az), rain: n(a.rain, b.rain), night: n(a.night, b.night), exposure: n(a.exposure, b.exposure),
  };
}

/** A soft grey stud, tinted by vertex colour: the toy baseplate look. */
function studTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d8d8d8';
  g.fillRect(0, 0, 64, 64);
  g.strokeStyle = 'rgba(0,0,0,0.10)';
  g.lineWidth = 2;
  g.strokeRect(1, 1, 62, 62);
  // Shadow, side, top, highlight.
  g.fillStyle = 'rgba(0,0,0,0.20)';
  g.beginPath();
  g.arc(35, 36, 20, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#c4c4c4';
  g.beginPath();
  g.arc(32, 33, 19, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#f2f2f2';
  g.beginPath();
  g.arc(31, 31, 16, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.beginPath();
  g.arc(25, 25, 5, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Stone quay blocks, two studs by one brick. */
function wallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#d9d9d9';
  g.fillRect(0, 0, 128, 64);
  g.fillStyle = 'rgba(0,0,0,0.16)';
  g.fillRect(0, 31, 128, 3);
  g.fillRect(0, 62, 128, 2);
  g.fillRect(62, 0, 3, 31);
  g.fillRect(126, 0, 2, 31);
  g.fillRect(30, 34, 3, 30);
  g.fillRect(94, 34, 3, 30);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(0, 0, 128, 3);
  g.fillRect(0, 34, 128, 2);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const WAVE_GLSL = `
uniform float uTime;
uniform float uStorm;
float waveH(vec2 p) {
  float a = 0.10 + 0.16 * uStorm;
  return a * sin(p.x * 0.31 + uTime * 1.05)
       + a * 0.8 * sin(p.y * 0.37 - uTime * 0.85 + p.x * 0.11)
       + a * 0.45 * sin((p.x + p.y) * 0.83 + uTime * 1.7);
}
`;

export class World {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.5, 900);
  readonly sun = new THREE.DirectionalLight(0xffffff, 2.5);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1.1);
  private sky: THREE.Mesh;
  private skyU = { uTop: { value: new THREE.Color() }, uBot: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3() }, uSun: { value: new THREE.Color() }, uNight: { value: 0 }, uTime: { value: 0 } };
  readonly waterU = { uTime: { value: 0 }, uStorm: { value: 1 }, uCalm: { value: 0 }, uNight: { value: 0 } };
  private water: THREE.Mesh;
  private waterMat: THREE.MeshStandardMaterial;
  private landU = { uLife: { value: [0, 0, 0] as number[] }, uTime: { value: 0 } };
  /** Land top height per cell (NaN = sea). */
  private height: Float32Array;
  private distOf: Int8Array;
  private rain: THREE.LineSegments;
  private rainPos: Float32Array;
  /** Every land cell: x, z (corner), top, district, 0 grass / 1 paving / 2 quay, next to the sea. */
  readonly cells: { x: number; z: number; h: number; d: number; kind: number; shore: boolean }[] = [];
  mood: Mood = MOODS[0];
  moodT = 0;
  readonly lowPower: boolean;

  // Camera rig.
  readonly target = new THREE.Vector3(-15, 0, -8);
  yaw = 0.9;
  pitch = 0.62;
  dist = 46;
  readonly goal = { target: new THREE.Vector3(-15, 0, -8), yaw: 0.9, pitch: 0.62, dist: 46 };
  /** Extra zoom the player chose (multiplies the framing distance). */
  zoom = 1;
  shake = 0;

  constructor(canvas: HTMLCanvasElement, lowPower: boolean) {
    this.lowPower = lowPower;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !lowPower, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 1.5 : 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const s = this.scene;
    s.fog = new THREE.Fog(0x9fb0c0, 140, 420);
    this.sun.castShadow = true;
    const sz = lowPower ? 1024 : 2048;
    this.sun.shadow.mapSize.set(sz, sz);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -42;
    sc.right = sc.top = 42;
    sc.near = 1;
    sc.far = 220;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    s.add(this.sun, this.sun.target, this.hemi);

    // Sky dome.
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyU,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 uTop; uniform vec3 uBot; uniform vec3 uSunDir; uniform vec3 uSun; uniform float uNight; uniform float uTime;
        varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          vec3 d = normalize(vDir);
          float h = clamp(d.y*2.4+0.08, 0.0, 1.0);
          vec3 col = mix(uBot, uTop, pow(h, 0.7));
          float s = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSun * (pow(s, 220.0)*1.4 + pow(s, 9.0)*0.22) * (1.0 - uNight*0.7);
          if (uNight > 0.01 && d.y > 0.02) {
            vec3 q = floor(d*180.0);
            float st = step(0.9965, hash(q));
            float tw = 0.6 + 0.4*sin(uTime*2.0 + hash(q+3.0)*30.0);
            col += vec3(st*tw*uNight*smoothstep(0.02, 0.25, d.y));
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    s.add(this.sky);

    // Sea.
    const wg = new THREE.PlaneGeometry(760, 760, lowPower ? 110 : 170, lowPower ? 110 : 170);
    wg.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x2496d2, roughness: 0.3, metalness: 0.05, transparent: true, opacity: 0.8, depthWrite: false });
    this.waterMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.waterU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + WAVE_GLSL + '\nvarying vec3 vWorld;')
        .replace(
          '#include <beginnormal_vertex>',
          `vec2 wp0 = (modelMatrix * vec4(position, 1.0)).xz;
  float e = 0.25;
  float hx = waveH(wp0 + vec2(e, 0.0)) - waveH(wp0 - vec2(e, 0.0));
  float hz = waveH(wp0 + vec2(0.0, e)) - waveH(wp0 - vec2(0.0, e));
  vec3 objectNormal = normalize(vec3(-hx / (2.0*e), 1.0, -hz / (2.0*e)));
  #ifdef USE_TANGENT
  vec3 objectTangent = vec3(1.0, 0.0, 0.0);
  #endif`,
        )
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); transformed.y += waveH(wp0);`)
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n vWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uCalm; uniform float uNight; varying vec3 vWorld;')
        .replace(
          '#include <opaque_fragment>',
          `float sp = sin(vWorld.x*3.1 + uTime*2.1) * sin(vWorld.z*3.7 - uTime*1.6) * sin((vWorld.x - vWorld.z)*1.3 + uTime*1.3);
  float distF = smoothstep(60.0, 260.0, length(vWorld.xz - cameraPosition.xz));
  float glint = smoothstep(0.62 - 0.3*uCalm, 0.98, sp) * (1.0 - smoothstep(30.0, 80.0, length(vWorld - cameraPosition)));
  outgoingLight += vec3(1.0, 0.98, 0.9) * glint * (0.05 + 0.45*uCalm) * (1.0 - 0.7*uNight);
  diffuseColor.a = mix(diffuseColor.a, 1.0, distF);
  #include <opaque_fragment>`,
        );
    };
    this.water = new THREE.Mesh(wg, this.waterMat);
    this.water.position.y = WATER_Y;
    this.water.receiveShadow = true;
    this.water.renderOrder = 1;
    s.add(this.water);

    // Sea floor so the water has depth to it.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(760, 760).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x1d5f86 }));
    floor.position.y = -6;
    s.add(floor);

    this.height = new Float32Array((GX1 - GX0) * (GZ1 - GZ0)).fill(NaN);
    this.distOf = new Int8Array((GX1 - GX0) * (GZ1 - GZ0)).fill(-1);
    this.buildLand();

    // Rain.
    const N = lowPower ? 700 : 1400;
    this.rainPos = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) this.resetDrop(i, true);
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    this.rain = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xcfe0f0, transparent: true, opacity: 0.45, depthWrite: false }));
    this.rain.frustumCulled = false;
    s.add(this.rain);

    this.setMood(0);
  }

  private idx(x: number, z: number) {
    const cx = Math.floor(x) - GX0, cz = Math.floor(z) - GZ0;
    if (cx < 0 || cz < 0 || cx >= GX1 - GX0 || cz >= GZ1 - GZ0) return -1;
    return cz * (GX1 - GX0) + cx;
  }

  /** Land top at (x, z), or null over the sea. */
  groundAt(x: number, z: number): number | null {
    const i = this.idx(x, z);
    if (i < 0) return null;
    const h = this.height[i];
    return Number.isNaN(h) ? null : h;
  }

  districtAt(x: number, z: number): number {
    const i = this.idx(x, z);
    return i < 0 ? -1 : this.distOf[i];
  }

  private buildLand() {
    const W = GX1 - GX0;
    DISTRICTS.forEach((d, di) => {
      for (const [x0, z0, x1, z1, y] of d.land) {
        for (let x = x0; x < x1; x++)
          for (let z = z0; z < z1; z++) {
            const i = this.idx(x, z);
            if (i < 0) continue;
            if (Number.isNaN(this.height[i]) || y > this.height[i]) this.height[i] = y;
            if (this.distOf[i] < 0) this.distOf[i] = di;
          }
      }
    });
    // Paving: near building footprints, and along the quay edge.
    const pave = new Uint8Array(this.height.length);
    for (const B of BUILDINGS) {
      for (const p of B.pieces) {
        const dm = dims(p);
        for (let x = -1; x <= dm.l; x++)
          for (let z = -1; z <= dm.d; z++) {
            const i = this.idx(B.wx + p.x + x, B.wz + p.z + z);
            if (i >= 0) pave[i] = 1;
          }
      }
    }
    const H = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= W || cz >= GZ1 - GZ0 ? NaN : this.height[cz * W + cx]);
    for (let cz = 0; cz < GZ1 - GZ0; cz++)
      for (let cx = 0; cx < W; cx++) {
        const h = H(cx, cz);
        if (Number.isNaN(h)) continue;
        let edge = false;
        for (let dz = -2; dz <= 2 && !edge; dz++) for (let dx = -2; dx <= 2; dx++) if (Number.isNaN(H(cx + dx, cz + dz))) edge = true;
        if (edge && this.distOf[cz * W + cx] !== 2) pave[cz * W + cx] = 2;
      }

    // Top faces.
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], dist: number[] = [];
    const grass = [new THREE.Color(0x7cc35a), new THREE.Color(0x86c860), new THREE.Color(0x74bd5c)];
    const paveC = new THREE.Color(0xe8dcc0);
    const quayC = new THREE.Color(0xc9c6bd);
    for (let cz = 0; cz < GZ1 - GZ0; cz++)
      for (let cx = 0; cx < W; cx++) {
        const h = H(cx, cz);
        if (Number.isNaN(h)) continue;
        const x = cx + GX0, z = cz + GZ0;
        const i = cz * W + cx;
        let shore = false;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (Number.isNaN(H(cx + dx, cz + dz))) shore = true;
        this.cells.push({ x, z, h, d: this.distOf[i], kind: pave[i], shore });
        const c = pave[i] === 1 ? paveC : pave[i] === 2 ? quayC : grass[(cx * 7 + cz * 13) % 3];
        const quad = [x, h, z, x, h, z + 1, x + 1, h, z + 1, x, h, z, x + 1, h, z + 1, x + 1, h, z];
        pos.push(...quad);
        for (let k = 0; k < 6; k++) {
          nor.push(0, 1, 0);
          col.push(c.r, c.g, c.b);
          dist.push(pave[i] ? -1 : this.distOf[i]);
        }
        uv.push(x, -z, x, -z - 1, x + 1, -z - 1, x, -z, x + 1, -z - 1, x + 1, -z);
      }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    tg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    tg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    tg.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
    const topMat = new THREE.MeshStandardMaterial({ map: studTexture(), vertexColors: true, roughness: 0.6 });
    topMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.landU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aDist;\nuniform float uLife[3];\nvarying float vLife;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
  vLife = aDist < -0.5 ? 1.0 : (aDist < 0.5 ? uLife[0] : (aDist < 1.5 ? uLife[1] : uLife[2]));`,
        );
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vLife;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
  vec3 dead = vec3(dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15))) * vec3(0.92, 0.88, 0.78);
  diffuseColor.rgb = mix(dead, diffuseColor.rgb, vLife);`,
        );
    };
    const top = new THREE.Mesh(tg, topMat);
    top.receiveShadow = true;
    this.scene.add(top);

    // Sides: wherever a cell drops to a lower cell or the sea.
    const sp: number[] = [], sn: number[] = [], su: number[] = [];
    const side = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, nx: number, nz: number) => {
      const along = (x: number, z: number) => (x + z) * 0.5;
      const u0 = along(x0, z0), u1 = along(x1, z1);
      sp.push(x0, y0, z0, x1, y0, z1, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z0);
      for (let k = 0; k < 6; k++) sn.push(nx, 0, nz);
      const v0 = y0 / 1.2, v1 = y1 / 1.2;
      su.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1);
    };
    const foam: number[] = [];
    const foamQuad = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => {
      const w = 0.9;
      const a = [x0, z0], b = [x1, z1], c = [x1 + nx * w, z1 + nz * w], d = [x0 + nx * w, z0 + nz * w];
      foam.push(a[0], 0, a[1], b[0], 0, b[1], c[0], 0, c[1], a[0], 0, a[1], c[0], 0, c[1], d[0], 0, d[1]);
    };
    for (let cz = 0; cz < GZ1 - GZ0; cz++)
      for (let cx = 0; cx < W; cx++) {
        const h = H(cx, cz);
        if (Number.isNaN(h)) continue;
        const x = cx + GX0, z = cz + GZ0;
        const nb: [number, number, number, number, number, number, number, number][] = [
          // dx, dz, x0, z0, x1, z1, nx, nz (counter-clockwise seen from outside)
          [1, 0, x + 1, z + 1, x + 1, z, 1, 0],
          [-1, 0, x, z, x, z + 1, -1, 0],
          [0, 1, x, z + 1, x + 1, z + 1, 0, 1],
          [0, -1, x + 1, z, x, z, 0, -1],
        ];
        for (const [dx, dz, x0, z0, x1, z1, nx, nz] of nb) {
          const o = H(cx + dx, cz + dz);
          const lo = Number.isNaN(o) ? BOTTOM : o;
          if (lo < h) {
            side(x0, z0, x1, z1, lo, h, nx, nz);
            if (Number.isNaN(o)) foamQuad(x0, z0, x1, z1, nx, nz);
          }
        }
      }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
    const sides = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ map: wallTexture(), color: 0xb7b2a6, roughness: 0.8 }));
    sides.receiveShadow = true;
    sides.castShadow = true;
    this.scene.add(sides);

    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(foam, 3));
    const foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false });
    foamMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.waterU);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + WAVE_GLSL + '\nvarying float vF;')
        .replace('#include <begin_vertex>', `vec3 transformed = vec3(position); transformed.y += waveH(position.xz) + 0.06; vF = sin(uTime*1.6 + position.x*0.7 + position.z*0.5);`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vF;')
        .replace('#include <opaque_fragment>', `diffuseColor.a *= 0.55 + 0.45 * vF;\n#include <opaque_fragment>`);
    };
    const fm = new THREE.Mesh(fg, foamMat);
    fm.position.y = WATER_Y;
    fm.renderOrder = 2;
    this.scene.add(fm);
  }

  private resetDrop(i: number, anywhere: boolean) {
    const p = this.rainPos;
    const x = this.target.x + (Math.random() - 0.5) * 90;
    const z = this.target.z + (Math.random() - 0.5) * 90;
    const y = anywhere ? Math.random() * 40 : 34 + Math.random() * 8;
    p.set([x, y, z, x - 0.25, y - 1.4, z + 0.1], i * 6);
  }

  setLife(l: number[]) {
    for (let i = 0; i < 3; i++) this.landU.uLife.value[i] = l[i];
  }

  /** t: 0 storm, 1 morning, 2 day, 3 golden, 4 dusk, 5 night. */
  setMood(t: number) {
    this.moodT = t;
    const m = (this.mood = lerpMood(t));
    this.skyU.uTop.value.set(m.top);
    this.skyU.uBot.value.set(m.bot);
    this.skyU.uSun.value.set(m.sun);
    this.skyU.uNight.value = m.night;
    const dir = new THREE.Vector3(Math.cos(m.az) * Math.cos(m.elev), Math.sin(m.elev), Math.sin(m.az) * Math.cos(m.elev));
    this.skyU.uSunDir.value.copy(dir);
    this.sunDir.copy(dir);
    this.sun.color.set(m.sun);
    this.sun.intensity = m.sunI;
    this.hemi.color.set(m.hemiS);
    this.hemi.groundColor.set(m.hemiG);
    this.hemi.intensity = m.hemiI;
    this.waterMat.color.set(m.water);
    (this.scene.fog as THREE.Fog).color.set(m.bot);
    this.renderer.toneMappingExposure = m.exposure;
    this.waterU.uStorm.value = m.rain;
    this.waterU.uNight.value = m.night;
  }
  private sunDir = new THREE.Vector3(0.5, 0.8, 0.3);

  /** Where the camera should look; yaw only changes when given. */
  focus(target: THREE.Vector3, dist: number, yaw?: number, pitch?: number) {
    this.goal.target.copy(target);
    this.goal.dist = dist;
    if (yaw != null) this.goal.yaw = yaw;
    if (pitch != null) this.goal.pitch = pitch;
  }

  orbit(dx: number, dy: number) {
    this.goal.yaw -= dx * 0.006;
    this.goal.pitch = Math.max(0.22, Math.min(1.25, this.goal.pitch + dy * 0.004));
  }

  zoomBy(f: number) {
    this.zoom = Math.max(0.55, Math.min(1.8, this.zoom * f));
  }

  /** Snap the rig to its goal (after loading or a long jump). */
  settle() {
    this.target.copy(this.goal.target);
    this.yaw = this.goal.yaw;
    this.pitch = this.goal.pitch;
    this.dist = this.goal.dist;
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Portrait screens see less sideways: widen the view a little.
    this.camera.fov = w < h ? 50 : 38;
    this.camera.updateProjectionMatrix();
  }

  /** How far back to stand to fit a sphere of radius r on screen. */
  fitDistance(r: number): number {
    const v = (this.camera.fov * Math.PI) / 180;
    const hf = 2 * Math.atan(Math.tan(v / 2) * this.camera.aspect);
    const f = Math.min(v, hf);
    return r / Math.sin(f / 2);
  }

  update(dt: number, time: number) {
    // Camera: ease toward the goal.
    const k = 1 - Math.exp(-dt * 3.2);
    this.target.lerp(this.goal.target, k);
    let dy = this.goal.yaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * k;
    this.pitch += (this.goal.pitch - this.pitch) * k;
    this.dist += (this.goal.dist * this.zoom - this.dist) * k;
    const cp = Math.cos(this.pitch);
    const cam = this.camera;
    cam.position.set(
      this.target.x + Math.sin(this.yaw) * cp * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * cp * this.dist,
    );
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      const s = this.shake * this.shake * 0.35;
      cam.position.x += (Math.random() - 0.5) * s;
      cam.position.y += (Math.random() - 0.5) * s;
    }
    cam.lookAt(this.target);
    this.sky.position.copy(cam.position);

    // Shadows follow the focus.
    this.sun.position.copy(this.target).addScaledVector(this.sunDir, 120);
    this.sun.target.position.copy(this.target);
    this.sun.shadow.camera.updateProjectionMatrix();

    this.skyU.uTime.value = time;
    this.waterU.uTime.value = time;
    this.landU.uTime.value = time;

    // Rain.
    const rain = this.mood.rain;
    this.rain.visible = rain > 0.02;
    if (this.rain.visible) {
      (this.rain.material as THREE.LineBasicMaterial).opacity = 0.5 * rain;
      const p = this.rainPos;
      const n = p.length / 6;
      for (let i = 0; i < n; i++) {
        const o = i * 6;
        const fall = dt * 38;
        p[o + 1] -= fall;
        p[o + 4] -= fall;
        p[o] -= dt * 6;
        p[o + 3] -= dt * 6;
        if (p[o + 4] < WATER_Y) this.resetDrop(i, false);
      }
      this.rain.geometry.attributes.position.needsUpdate = true;
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
