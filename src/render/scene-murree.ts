import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  LinearMipmapLinearFilter,
  Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import {
  BRIDGE_DEPTH,
  TUNNEL_HEIGHT,
  murreeNetwork,
  pointAt,
  type Lot,
  type MurreeNetwork,
  type Road,
  type RoadPoint,
  type Sign,
  type TreeSpec,
} from '../game/murree-map';
import type { BuildContext } from '../maps/runtime';
import { addOwned } from './map-build';

/* ------------------------------------------------------------------------------------------------------------------ mesher */
type V3 = [number, number, number];
const colCache = new Map<number, V3>();
function rgb(hex: number): V3 {
  let c = colCache.get(hex);
  if (!c) {
    const k = new Color(hex);
    c = [k.r, k.g, k.b];
    colCache.set(hex, c);
  }
  return c;
}
const mul = (c: V3, k: number): V3 => [c[0] * k, c[1] * k, c[2] * k];

/** Accumulates triangles with per-vertex normals and colours, then becomes one BufferGeometry. */
class Mesher {
  p: number[] = [];
  n: number[] = [];
  c: number[] = [];
  u: number[] = [];
  i: number[] = [];
  constructor(private readonly uv = false) {}
  get empty(): boolean {
    return this.i.length === 0;
  }
  private vert(p: V3, n: V3, c: V3, u = 0, v = 0): number {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.c.push(c[0], c[1], c[2]);
    if (this.uv) this.u.push(u, v);
    return this.p.length / 3 - 1;
  }
  /** Quad whose normal is made to face towards (`away` false) or away from (`away` true) a reference point. */
  quad(a: V3, b: V3, c: V3, d: V3, col: V3, ref: V3 | null, away = true, uvs?: [number, number, number, number, number, number, number, number], cols?: [V3, V3, V3, V3]): void {
    let nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
    let ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    let nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    let flip = false;
    if (ref) {
      const cx = (a[0] + b[0] + c[0] + d[0]) / 4 - ref[0];
      const cy = (a[1] + b[1] + c[1] + d[1]) / 4 - ref[1];
      const cz = (a[2] + b[2] + c[2] + d[2]) / 4 - ref[2];
      const dot = nx * cx + ny * cy + nz * cz;
      flip = away ? dot < 0 : dot > 0;
    } else flip = ny < 0; // no reference: face up
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const n: V3 = [nx, ny, nz];
    const u = uvs ?? [0, 0, 1, 0, 1, 1, 0, 1];
    const i0 = this.vert(a, n, cols ? cols[0] : col, u[0], u[1]);
    const i1 = this.vert(b, n, cols ? cols[1] : col, u[2], u[3]);
    const i2 = this.vert(c, n, cols ? cols[2] : col, u[4], u[5]);
    const i3 = this.vert(d, n, cols ? cols[3] : col, u[6], u[7]);
    if (flip) this.i.push(i0, i3, i2, i0, i2, i1);
    else this.i.push(i0, i1, i2, i0, i2, i3);
  }
  tri(a: V3, b: V3, c: V3, col: V3, facing: V3): void {
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
    if (flip) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const n: V3 = [nx, ny, nz];
    const i0 = this.vert(a, n, col);
    const i1 = this.vert(b, n, col);
    const i2 = this.vert(c, n, col);
    if (flip) this.i.push(i0, i2, i1);
    else this.i.push(i0, i1, i2);
  }
  /** Oriented box. yaw turns it about y (local +z forward), pitch tips the nose up. Local +x is left. */
  box(cx: number, cy: number, cz: number, yaw: number, pitch: number, w: number, h: number, l: number, col: V3): void {
    const sp = Math.sin(pitch);
    const cp = Math.cos(pitch);
    const sy = Math.sin(yaw);
    const cy2 = Math.cos(yaw);
    const corner = (sx: number, sh: number, sl: number): V3 => {
      const x = (sx * w) / 2;
      const y = (sh * h) / 2;
      const z = (sl * l) / 2;
      const y1 = y * cp + z * sp;
      const z1 = -y * sp + z * cp;
      return [cx + x * cy2 + z1 * sy, cy + y1, cz - x * sy + z1 * cy2];
    };
    const c: V3 = [cx, cy, cz];
    const q = (a: V3, b: V3, cc: V3, d: V3, k: number): void => this.quad(a, b, cc, d, mul(col, k), c, true);
    const A = corner(-1, -1, -1), B = corner(1, -1, -1), C = corner(1, 1, -1), D = corner(-1, 1, -1);
    const E = corner(-1, -1, 1), F = corner(1, -1, 1), G = corner(1, 1, 1), H = corner(-1, 1, 1);
    q(D, C, G, H, 1); // top
    q(A, B, F, E, 0.6); // bottom
    q(A, B, C, D, 0.85);
    q(E, F, G, H, 0.85);
    q(A, E, H, D, 0.92);
    q(B, F, G, C, 0.92);
  }
  /**
   * Sweep a closed 2D profile (lateral, up) along road points. Every segment gets its own rings, so colours can change per segment and there
   * are no gaps: neighbouring rings sit at the same sample.
   */
  extrude(pts: RoadPoint[], profile: Array<[number, number]>, colour: (p: RoadPoint, i: number) => V3, inward = false, lift = 0): void {
    const ring = (p: RoadPoint, out: V3[]): void => {
      const cs = Math.cos(p.psi);
      const sn = Math.sin(p.psi);
      for (let j = 0; j < profile.length; j++) out[j] = [p.x + cs * profile[j][0], p.y + lift + profile[j][1], p.z - sn * profile[j][0]];
    };
    const r0: V3[] = [];
    const r1: V3[] = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      ring(pts[i], r0);
      ring(pts[i + 1], r1);
      const ref: V3 = [0, 0, 0];
      for (let j = 0; j < profile.length; j++) {
        ref[0] += (r0[j][0] + r1[j][0]) / (2 * profile.length);
        ref[1] += (r0[j][1] + r1[j][1]) / (2 * profile.length);
        ref[2] += (r0[j][2] + r1[j][2]) / (2 * profile.length);
      }
      const k0 = colour(pts[i], i);
      const k1 = colour(pts[i + 1], i + 1);
      for (let j = 0; j < profile.length; j++) {
        const jn = (j + 1) % profile.length;
        this.quad(r0[j], r0[jn], r1[jn], r1[j], k0, ref, !inward, undefined, [k0, k0, k1, k1]);
      }
    }
  }
  geometry(): BufferGeometry | null {
    if (this.empty) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    if (this.uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(this.u), 2));
    g.setIndex(new BufferAttribute(this.p.length / 3 > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/* ------------------------------------------------------------------------------------------------------------- settings */
interface TierPlan {
  /** Terrain cells per chunk side (high detail). */
  grid: number;
  treeSpacing: number;
  facadePx: number;
  balconies: boolean;
}
function planFor(textureMaxSize: number): TierPlan {
  if (textureMaxSize >= 1024) return { grid: 32, treeSpacing: 5.5, facadePx: 256, balconies: true };
  if (textureMaxSize >= 512) return { grid: 24, treeSpacing: 7, facadePx: 128, balconies: true };
  return { grid: 16, treeSpacing: 9, facadePx: 64, balconies: false };
}
export const CHUNK = 96;

/* ------------------------------------------------------------------------------------------------------------- materials */
function facadeTexture(px: number): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#f2eee6';
    g.fillRect(0, 0, px, px);
    g.fillStyle = 'rgba(0,0,0,0.07)';
    g.fillRect(0, 0, px, Math.max(1, px * 0.04));
    const wx = px * 0.24;
    const wy = px * 0.2;
    const ww = px * 0.52;
    const wh = px * 0.56;
    g.fillStyle = '#d9d9d6';
    g.fillRect(wx - px * 0.03, wy - px * 0.03, ww + px * 0.06, wh + px * 0.06);
    g.fillStyle = '#34424f';
    g.fillRect(wx, wy, ww, wh);
    g.fillStyle = 'rgba(160,190,215,0.35)';
    g.fillRect(wx, wy, ww, wh * 0.4);
    g.fillStyle = '#e6e6e2';
    g.fillRect(wx + ww / 2 - px * 0.012, wy, px * 0.024, wh);
    g.fillRect(wx - px * 0.04, wy + wh, ww + px * 0.08, px * 0.04);
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 2;
  return t;
}

function wetSheen(mat: MeshLambertMaterial, colour: number, strength: number): void {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uSheen = { value: new Color(colour).multiplyScalar(strength) };
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform vec3 uSheen;\nvoid main() {')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n  gl_FragColor.rgb += uSheen * pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 3.0);');
  };
  mat.customProgramCacheKey = () => 'murree-wet-sheen';
}

interface Mats {
  terrain: MeshLambertMaterial;
  road: MeshLambertMaterial;
  paint: MeshBasicMaterial;
  solid: MeshLambertMaterial;
  facade: MeshLambertMaterial;
  trees: MeshLambertMaterial;
}

/* --------------------------------------------------------------------------------------------------------------- trees */
function mergeGeos(parts: BufferGeometry[]): BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  for (const g of parts) {
    const ng = g.index ? g.toNonIndexed() : g;
    pos.push(...(ng.getAttribute('position').array as Float32Array));
    nor.push(...(ng.getAttribute('normal').array as Float32Array));
    col.push(...(ng.getAttribute('color').array as Float32Array));
    if (ng !== g) ng.dispose();
    g.dispose();
  }
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  out.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  out.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return out;
}
function tint(g: BufferGeometry, hex: number, top?: number): BufferGeometry {
  const n = g.getAttribute('position').count;
  const a = rgb(hex);
  const b = top === undefined ? a : rgb(top);
  const arr = new Float32Array(n * 3);
  g.computeBoundingBox();
  const y0 = g.boundingBox?.min.y ?? 0;
  const y1 = g.boundingBox?.max.y ?? 1;
  for (let i = 0; i < n; i++) {
    const k = (g.getAttribute('position').getY(i) - y0) / Math.max(1e-6, y1 - y0);
    arr[i * 3] = a[0] + (b[0] - a[0]) * k;
    arr[i * 3 + 1] = a[1] + (b[1] - a[1]) * k;
    arr[i * 3 + 2] = a[2] + (b[2] - a[2]) * k;
  }
  g.setAttribute('color', new BufferAttribute(arr, 3));
  return g;
}
function pineHi(): BufferGeometry {
  const trunk = tint(new CylinderGeometry(0.2, 0.32, 2.4, 5).translate(0, 1.2, 0), 0x4a3526);
  const c1 = tint(new ConeGeometry(2.5, 3.4, 7).translate(0, 3.5, 0), 0x1f3d25, 0x2b5030);
  const c2 = tint(new ConeGeometry(2.0, 3.1, 7).translate(0, 5.3, 0), 0x21432a, 0x305a36);
  const c3 = tint(new ConeGeometry(1.4, 2.9, 7).translate(0, 7.0, 0), 0x24482d, 0x38663d);
  return mergeGeos([trunk, c1, c2, c3]);
}
function broadHi(): BufferGeometry {
  const trunk = tint(new CylinderGeometry(0.22, 0.34, 3, 5).translate(0, 1.5, 0), 0x5a4531);
  const b1 = tint(new IcosahedronGeometry(2.3, 0).scale(1, 0.85, 1).translate(0, 4.3, 0), 0x3f6a2e, 0x5f8a3a);
  const b2 = tint(new IcosahedronGeometry(1.6, 0).translate(1.1, 5.6, 0.4), 0x477432, 0x6b9442);
  return mergeGeos([trunk, b1, b2]);
}
function treeLo(): BufferGeometry {
  return tint(new ConeGeometry(2.2, 8.4, 5).translate(0, 4.2, 0), 0x233f28, 0x2f5434);
}

/* -------------------------------------------------------------------------------------------------------------- chunks */
interface SegRef {
  r: number;
  i: number;
}
interface Chunk {
  cx: number;
  cz: number;
  x0: number;
  z0: number;
  built: boolean;
  group: Group | null;
  terrainHi: Mesh | null;
  terrainLo: Mesh | null;
  treesHi: InstancedMesh[];
  treesLo: InstancedMesh | null;
  segs: SegRef[];
  lots: Lot[];
  houses: Lot[];
  signs: Sign[];
  boulders: number[];
  extras: Array<() => void>;
}

const key = (cx: number, cz: number): string => `${cx},${cz}`;

export interface MurreeStats {
  chunksTotal: number;
  chunksBuilt: number;
  chunksVisible: number;
  trees: number;
  buildings: number;
  roadTriangles: number;
}

export interface MurreeScene {
  update(camX: number, camZ: number): void;
  stats(): MurreeStats;
  /** Build everything within view range of a point right away (used at load so the first frame is complete). */
  prime(x: number, z: number): void;
}

/** Builds the Murree scene: a few shared materials and a lazily built set of 96 m chunks around the roads. */
export function buildMurreeScene(ctx: BuildContext): MurreeScene {
  const net = murreeNetwork();
  const plan = planFor(ctx.quality.textureMaxSize);
  const far = ctx.def.sky.fogFar * ctx.quality.visibilityScale;
  const viewR = far + 20;
  const glossy = ctx.quality.environmentEffects !== 'minimal';
  const res = ctx.resources;

  const mats: Mats = {
    terrain: res.shared('murree.terrain', () => new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 3 })),
    road: res.shared('murree.road', () => {
      const m = new MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
      if (glossy) wetSheen(m, 0xb8c4cf, 0.5);
      return m;
    }),
    paint: res.shared('murree.paint', () => new MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
    solid: res.shared('murree.solid', () => new MeshLambertMaterial({ vertexColors: true })),
    facade: res.shared('murree.facade', () => new MeshLambertMaterial({ vertexColors: true, map: res.shared('murree.facade.tex', () => facadeTexture(plan.facadePx)) })),
    trees: res.shared('murree.trees', () => new MeshLambertMaterial({ vertexColors: true })),
  };
  const geoPine = res.own(pineHi());
  const geoBroad = res.own(broadHi());
  const geoLo = res.own(treeLo());

  const root = addOwned(ctx, new Group());
  root.name = 'murree';

  // ---- bucket every placed thing by chunk
  const chunks = new Map<string, Chunk>();
  const get = (cx: number, cz: number, create: boolean): Chunk | null => {
    const k = key(cx, cz);
    let c = chunks.get(k) ?? null;
    if (!c && create)
      chunks.set(k, (c = { cx, cz, x0: cx * CHUNK, z0: cz * CHUNK, built: false, group: null, terrainHi: null, terrainLo: null, treesHi: [], treesLo: null, segs: [], lots: [], houses: [], signs: [], boulders: [], extras: [] }));
    return c;
  };
  const at = (x: number, z: number): Chunk => get(Math.floor(x / CHUNK), Math.floor(z / CHUNK), true) as Chunk;
  // chunks near any road are candidates
  const reach = viewR + CHUNK * 0.75;
  const rc = Math.ceil(reach / CHUNK);
  for (const r of net.roads) {
    for (let i = 0; i < r.pts.length; i += 4) {
      const p = r.pts[i];
      const ccx = Math.floor(p.x / CHUNK);
      const ccz = Math.floor(p.z / CHUNK);
      for (let a = ccx - rc; a <= ccx + rc; a++)
        for (let b = ccz - rc; b <= ccz + rc; b++) {
          const mx = (a + 0.5) * CHUNK;
          const mz = (b + 0.5) * CHUNK;
          if (Math.hypot(mx - p.x, mz - p.z) < reach) get(a, b, true);
        }
    }
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i];
      const b = r.pts[i + 1];
      at((a.x + b.x) / 2, (a.z + b.z) / 2).segs.push({ r: r.index, i });
    }
  }
  for (const l of net.lots) at(l.x, l.z).lots.push(l);
  for (const l of net.houses) at(l.x, l.z).houses.push(l);
  for (const s of net.signs) at(s.x, s.z).signs.push(s);
  net.boulders.forEach((b, i) => at(b.x, b.z).boulders.push(i));
  const candidates = [...chunks.values()];

  /* ------------------------------------------------------------------------------------------------ chunk content */
  const buildTerrain = (c: Chunk): void => {
    const N = plan.grid;
    const cell = CHUNK / N;
    const W = N + 3; // one extra ring on every side for normals
    const hs = new Float32Array(W * W);
    const px = new Float32Array(W * W);
    const pz = new Float32Array(W * W);
    for (let j = 0; j < W; j++)
      for (let i = 0; i < W; i++) {
        const gx = c.x0 + (i - 1) * cell;
        const gz = c.z0 + (j - 1) * cell;
        const border = i === 1 || j === 1 || i === N + 1 || j === N + 1 || i === 0 || j === 0 || i === W - 1 || j === W - 1;
        const [sx, sz] = border ? [gx, gz] : net.snap(gx, gz, cell);
        px[j * W + i] = sx;
        pz[j * W + i] = sz;
        hs[j * W + i] = net.terrainHeight(sx, sz) - net.ditch(sx, sz);
      }
    const build = (step: number): Mesh => {
      const n = N / step;
      const verts = (n + 1) * (n + 1);
      const skirt = 4 * n;
      const pos = new Float32Array((verts + skirt) * 3);
      const nor = new Float32Array((verts + skirt) * 3);
      const col = new Float32Array((verts + skirt) * 3);
      const idx: number[] = [];
      const colour = new Color();
      const proj = { excess: 0 };
      void proj;
      let o = 0;
      for (let j = 0; j <= n; j++)
        for (let i = 0; i <= n; i++) {
          const gi = i * step + 1;
          const gj = j * step + 1;
          const q = gj * W + gi;
          const h = hs[q];
          const dx = (hs[q + 1] - hs[q - 1]) / (2 * cell);
          const dz = (hs[q + W] - hs[q - W]) / (2 * cell);
          const inv = 1 / Math.hypot(dx, 1, dz);
          pos[o * 3] = px[q];
          pos[o * 3 + 1] = h;
          pos[o * 3 + 2] = pz[q];
          nor[o * 3] = -dx * inv;
          nor[o * 3 + 1] = inv;
          nor[o * 3 + 2] = -dz * inv;
          terrainColour(net, px[q], pz[q], h, inv, colour);
          col[o * 3] = colour.r;
          col[o * 3 + 1] = colour.g;
          col[o * 3 + 2] = colour.b;
          o++;
        }
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const a = j * (n + 1) + i;
          const b = a + 1;
          const cc = a + n + 1;
          const d = cc + 1;
          if ((i + j) % 2 === 0) idx.push(a, cc, b, b, cc, d);
          else idx.push(a, cc, d, a, d, b);
        }
      // skirts hide the hairline cracks between chunks of different detail
      const edge: number[] = [];
      for (let i = 0; i <= n - 1; i++) edge.push(i); // z0 edge
      for (let j = 0; j <= n - 1; j++) edge.push(j * (n + 1) + n);
      for (let i = n; i >= 1; i--) edge.push(n * (n + 1) + i);
      for (let j = n; j >= 1; j--) edge.push(j * (n + 1));
      const nextOf = (e: number, k: number): number => edge[(k + 1) % edge.length];
      edge.forEach((vi, k) => {
        const s = o++;
        pos[s * 3] = pos[vi * 3];
        pos[s * 3 + 1] = pos[vi * 3 + 1] - 5;
        pos[s * 3 + 2] = pos[vi * 3 + 2];
        nor.set([nor[vi * 3], nor[vi * 3 + 1], nor[vi * 3 + 2]], s * 3);
        col.set([col[vi * 3] * 0.7, col[vi * 3 + 1] * 0.7, col[vi * 3 + 2] * 0.7], s * 3);
        void nextOf;
        void k;
      });
      edge.forEach((vi, k) => {
        const vn = edge[(k + 1) % edge.length];
        const s0 = verts + k;
        const s1 = verts + ((k + 1) % edge.length);
        idx.push(vi, vn, s1, vi, s1, s0, vi, s1, vn, vi, s0, s1);
      });
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(pos, 3));
      g.setAttribute('normal', new BufferAttribute(nor, 3));
      g.setAttribute('color', new BufferAttribute(col, 3));
      g.setIndex(new BufferAttribute(new Uint16Array(idx), 1));
      g.computeBoundingSphere();
      res.own(g);
      const m = new Mesh(g, mats.terrain);
      c.group?.add(m);
      return m;
    };
    c.terrainHi = build(1);
    c.terrainLo = build(2);
    c.terrainLo.visible = false;
  };

  const buildRoads = (c: Chunk): void => {
    const road = new Mesher();
    const paint = new Mesher();
    const solid = new Mesher();
    const junctions = junctionTable(net);
    for (const sg of c.segs) {
      const r = net.roads[sg.r];
      roadSegment(net, r, sg.i, road, paint, solid, junctions);
    }
    // bridges, tunnels and other structures that belong to segments of this chunk
    for (const sg of c.segs) structureSegment(net, net.roads[sg.r], sg.i, solid, paint, road);
    for (const sg of c.segs) {
      const r = net.roads[sg.r];
      // portals / abutments sit at zone ends
      for (const z of r.zones) for (const e of [z.s0, z.s1]) if (r.pts[sg.i].s <= e && r.pts[sg.i + 1].s > e) endStructure(net, r, z.kind, e, e === z.s0, solid);
    }
    for (const sgn of c.signs) signMesh(solid, sgn);
    for (const bi of c.boulders) boulderMesh(solid, net.boulders[bi]);
    if (net.tower && Math.floor(net.tower.x / CHUNK) === c.cx && Math.floor(net.tower.z / CHUNK) === c.cz) towerMesh(solid, net.tower);
    const add = (m: Mesher, mat: Material, shadow = false): Mesh | null => {
      const g = m.geometry();
      if (!g) return null;
      res.own(g);
      const mesh = new Mesh(g, mat);
      mesh.receiveShadow = shadow;
      c.group?.add(mesh);
      return mesh;
    };
    add(road, mats.road, true);
    add(paint, mats.paint);
    add(solid, mats.solid);
    roadTris += (road.i.length + paint.i.length + solid.i.length) / 3;
  };

  const buildBuildings = (c: Chunk): void => {
    if (!c.lots.length && !c.houses.length) return;
    const fac = new Mesher(true);
    const trim = new Mesher();
    for (const l of c.lots) building(net, l, fac, trim, plan.balconies);
    for (const l of c.houses) building(net, l, fac, trim, false);
    for (const m of [fac, trim]) {
      const g = m.geometry();
      if (!g) continue;
      res.own(g);
      const mesh = new Mesh(g, m === fac ? mats.facade : mats.solid);
      c.group?.add(mesh);
    }
    buildingCount += c.lots.length + c.houses.length;
  };

  const buildTrees = (c: Chunk): void => {
    const list = net.trees(c.x0, c.z0, CHUNK, plan.treeSpacing);
    if (!list.length) return;
    const pines = list.filter((t) => t.kind === 'pine');
    const broad = list.filter((t) => t.kind === 'broad');
    const make = (geo: BufferGeometry, items: TreeSpec[]): InstancedMesh | null => {
      if (!items.length) return null;
      const im = new InstancedMesh(geo, mats.trees, items.length);
      const m = new Matrix4();
      const col = new Color();
      items.forEach((t, i) => {
        const s = t.scale;
        const a = t.tone * 6.283;
        const ca = Math.cos(a) * s;
        const sa = Math.sin(a) * s;
        m.set(ca, 0, sa, t.x, 0, s, 0, t.y - 0.25, -sa, 0, ca, t.z, 0, 0, 0, 1);
        im.setMatrixAt(i, m);
        const k = 0.8 + t.tone * 0.4;
        col.setRGB(k, k * (0.96 + t.tone * 0.08), k);
        im.setColorAt(i, col);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      res.own(im);
      c.group?.add(im);
      return im;
    };
    const a = make(geoPine, pines);
    const b = make(geoBroad, broad);
    if (a) c.treesHi.push(a);
    if (b) c.treesHi.push(b);
    c.treesLo = make(geoLo, list);
    if (c.treesLo) c.treesLo.visible = false;
    treeCount += list.length;
  };

  let treeCount = 0;
  let buildingCount = 0;
  let roadTris = 0;
  let builtCount = 0;
  let visibleCount = 0;

  const ensure = (c: Chunk): void => {
    if (c.built || res.isDisposed) return;
    c.built = true;
    builtCount++;
    c.group = new Group();
    root.add(c.group);
    buildTerrain(c);
    buildRoads(c);
    buildBuildings(c);
    buildTrees(c);
  };

  const scene: MurreeScene = {
    prime(x, z) {
      for (const c of candidates) {
        const d = Math.hypot((c.cx + 0.5) * CHUNK - x, (c.cz + 0.5) * CHUNK - z);
        if (d < viewR * 0.7) ensure(c);
      }
    },
    update(camX, camZ) {
      if (res.isDisposed) return;
      let budget = 2;
      let vis = 0;
      for (const c of candidates) {
        const d = Math.hypot((c.cx + 0.5) * CHUNK - camX, (c.cz + 0.5) * CHUNK - camZ);
        const visible = d < viewR + CHUNK * 0.71;
        if (visible && !c.built && budget > 0 && d < viewR + CHUNK * 0.3) {
          ensure(c);
          budget--;
        }
        if (!c.group) continue;
        c.group.visible = visible;
        if (!visible) continue;
        vis++;
        const lo = d > 95;
        if (c.terrainHi && c.terrainLo) {
          c.terrainHi.visible = !lo;
          c.terrainLo.visible = lo;
        }
        const treesLo = d > 70;
        for (const t of c.treesHi) t.visible = !treesLo;
        if (c.treesLo) c.treesLo.visible = treesLo;
      }
      visibleCount = vis;
    },
    stats: () => ({ chunksTotal: candidates.length, chunksBuilt: builtCount, chunksVisible: visibleCount, trees: treeCount, buildings: buildingCount, roadTriangles: roadTris }),
  };
  return scene;
}

/* ---------------------------------------------------------------------------------------------------------- road parts */
const ASPHALT_TONE = (i: number, r: number): number => 0.94 + 0.12 * (((i * 2654435761 + r * 40503) >>> 8) % 100) / 100;

function roadCol(p: RoadPoint, tone: number): V3 {
  return mul(rgb(p.zone === 2 ? 0x2a2d31 : 0x33373c), tone);
}

/** Brightness inside a tunnel: pools of light under each lamp, dim between them and near the middle of the portal shadow. */
function tunnelLight(p: RoadPoint, net: MurreeNetwork): number {
  void net;
  const lamp = 0.5 + 0.5 * Math.cos((p.s * 2 * Math.PI) / 12);
  return 0.62 + 0.38 * lamp * lamp;
}

interface Junction {
  s: number;
  half: number;
}
const jCache = new WeakMap<MurreeNetwork, Map<string, Junction[]>>();
function junctionTable(net: MurreeNetwork): Map<string, Junction[]> {
  let t = jCache.get(net);
  if (t) return t;
  t = new Map();
  for (const r of net.roads) {
    if (!r.parent || r.parent.side === 0) continue;
    const list = t.get(r.parent.road) ?? [];
    list.push({ s: r.parent.s, half: r.pts[0].hw + 3.2 + 1.5 });
    t.set(r.parent.road, list);
  }
  jCache.set(net, t);
  return t;
}

function lat(p: RoadPoint, l: number, up = 0): V3 {
  return [p.x + Math.cos(p.psi) * l, p.y + up, p.z - Math.sin(p.psi) * l];
}

function roadSegment(net: MurreeNetwork, r: Road, i: number, road: Mesher, paint: Mesher, solid: Mesher, junctions: Map<string, Junction[]>): void {
  const a = r.pts[i];
  const b = r.pts[i + 1];
  const fa = net.flare(r, a.s);
  const fb = net.flare(r, b.s);
  const ha = a.hw + fa;
  const hb = b.hw + fb;
  const tone = ASPHALT_TONE(i, r.index);
  const bridge = a.zone === 1;
  const tunnel = a.zone === 2;
  const town = a.area === 'town' && a.zone === 0;
  const shoulderHex = bridge ? 0xb9b9b4 : tunnel ? 0x55585c : town ? 0xaaa398 : 0x6c6e6a;
  const cols: Array<[number, number]> = [[-1, 0], [-1, 1], [-0.5, 2], [0, 3], [0.5, 4], [1, 5], [1, 6]]; // unused marker for clarity
  void cols;
  const stops = [-1, -0.5, 0, 0.5, 1];
  const shade = [1.03, 0.82, 0.96, 0.82, 1.03];
  const ca = (k: number): V3 => (tunnel ? mul(roadCol(a, shade[k]), tunnelLight(a, net)) : mul(rgb(0x33373c), tone * shade[k]));
  const cb = (k: number): V3 => (tunnel ? mul(roadCol(b, shade[k]), tunnelLight(b, net)) : mul(rgb(0x33373c), tone * shade[k]));
  const asphA = (l: number): V3 => lat(a, l * ha);
  const asphB = (l: number): V3 => lat(b, l * hb);
  for (let k = 0; k < 4; k++) {
    road.quad(asphA(stops[k]), asphA(stops[k + 1]), asphB(stops[k + 1]), asphB(stops[k]), ca(k), null, true, undefined, [ca(k), ca(k + 1), cb(k + 1), cb(k)]);
  }
  // shoulders (flush with the road) and, in town, a lighter kerb line
  for (const side of [-1, 1]) {
    const sc = mul(rgb(shoulderHex), tunnel ? 0.6 * tunnelLight(a, net) : tone);
    road.quad(lat(a, side * ha), lat(a, side * (ha + a.sh)), lat(b, side * (hb + b.sh)), lat(b, side * hb), sc, null, true);
  }
  // ---- paint
  const white = rgb(0xe9ebec);
  const yellow = rgb(0xe3b52a);
  const y = 0.035;
  const strip = (lc: number, w: number, col: V3): void => {
    paint.quad(lat(a, lc - w / 2, y), lat(a, lc + w / 2, y), lat(b, lc + w / 2, y), lat(b, lc - w / 2, y), col, null, true);
  };
  const jl = junctions.get(r.id) ?? [];
  const inMouth = jl.some((j) => Math.abs(a.s - j.s) < j.half);
  const startMouth = r.parent !== null && r.parent.side !== 0 && a.s < 10;
  const ew = ha - 0.35;
  if (!inMouth && !startMouth) {
    strip(-ew, 0.16, white);
    strip(ew, 0.16, white);
  }
  if (r.kind !== 'pad') {
    const curved = Math.abs(a.k) > 1 / 130;
    if (!inMouth && !startMouth) {
      if (curved) {
        strip(-0.14, 0.12, yellow);
        strip(0.14, 0.12, yellow);
      } else if (i % 3 === 0) strip(0, 0.14, white);
    }
  }
  // stop line on side roads and a zebra crossing a little way in
  if (r.parent && r.parent.side !== 0 && r.kind !== 'lane') {
    if (i === 3) paint.quad(lat(a, -ha, y), lat(a, ha, y), lat(b, ha, y), lat(b, -ha, y), white, null, true);
    if (i >= 5 && i <= 6) for (let s = -ha + 0.6; s < ha - 0.6; s += 1.1) paint.quad(lat(a, s, y), lat(a, s + 0.55, y), lat(b, s + 0.55, y), lat(b, s, y), white, null, true);
  }
  // parking bays on the viewpoint's stopping area
  if (r.kind === 'pad' && a.s > 10) {
    if (i % 1 === 0 && Math.round(a.s) % 6 < 3) for (const side of [-1, 1]) paint.quad(lat(a, side * (ha - 6.5), y), lat(a, side * (ha - 0.5), y), lat(b, side * (ha - 0.5), y), lat(b, side * (ha - 6.5), y), white, null, true);
  }
  // ---- roadside protection
  const sideInfo = [-1, 1];
  for (const side of sideInfo) {
    const edge = side * (ha + a.sh);
    const edgeB = side * (hb + b.sh);
    const ox = a.x + Math.cos(a.psi) * (edge + side * 0.3);
    const oz = a.z - Math.sin(a.psi) * (edge + side * 0.3);
    // open at junction mouths: the corridor of another road is there
    if (r.parent && r.parent.side !== 0 && a.s < 9) continue;
    if (net.excessAt(ox, oz) < -0.2 && !tunnel && jl.some((j) => Math.abs(a.s - j.s) < j.half)) continue;
    if (bridge || tunnel) continue; // handled by structureSegment
    if (a.area === 'town') {
      // low kerb wall along the footway: the building line is behind it
      solid.box((a.x + b.x) / 2 + Math.cos(a.psi) * (edge + side * 0.15), (a.y + b.y) / 2 + 0.2, (a.z + b.z) / 2 - Math.sin(a.psi) * (edge + side * 0.15), a.psi, Math.atan(a.g), 0.3, 0.4, Math.hypot(b.x - a.x, b.z - a.z) + 0.02, rgb(0xb9b3a8));
      continue;
    }
    // W-beam guardrail: a continuous beam through every sample, so there are no gaps
    const beamA: V3 = lat(a, edge - side * 0.12, 0.62);
    const beamB: V3 = lat(b, edgeB - side * 0.12, 0.62);
    const steel = rgb(0xaeb4ba);
    const dark = rgb(0x6a7076);
    // lower and upper lobes of the beam
    for (const [dy, h2, col] of [[0, 0.3, steel], [0.3, 0.18, dark]] as Array<[number, number, V3]>) {
      const o0: V3 = [beamA[0], beamA[1] + dy - 0.15, beamA[2]];
      const o1: V3 = [beamB[0], beamB[1] + dy - 0.15, beamB[2]];
      const inner = -side * 0.04;
      const q = (p: V3, pp: RoadPoint, s2: number, up: number): V3 => [p[0] + Math.cos(pp.psi) * s2, p[1] + up, p[2] - Math.sin(pp.psi) * s2];
      solid.quad(q(o0, a, inner, 0), q(o0, a, inner, h2), q(o1, b, inner, h2), q(o1, b, inner, 0), col, [(o0[0] + o1[0]) / 2 - side * Math.cos(a.psi), o0[1], (o0[2] + o1[2]) / 2 + side * Math.sin(a.psi)], false);
      solid.quad(q(o0, a, -inner, 0), q(o0, a, -inner, h2), q(o1, b, -inner, h2), q(o1, b, -inner, 0), col, [(o0[0] + o1[0]) / 2 - side * Math.cos(a.psi), o0[1], (o0[2] + o1[2]) / 2 + side * Math.sin(a.psi)], true);
      solid.quad(q(o0, a, inner, h2), q(o0, a, -inner, h2), q(o1, b, -inner, h2), q(o1, b, inner, h2), col, null, true);
    }
    // posts every other sample
    if (i % 2 === 0) solid.box(a.x + Math.cos(a.psi) * (edge + side * 0.05), a.y + 0.38, a.z - Math.sin(a.psi) * (edge + side * 0.05), a.psi, 0, 0.12, 0.8, 0.12, rgb(0x8b9096));
    // black-and-orange kerb on the outside of bends, like the mountain roads it is modelled on
    if (Math.abs(a.k) > 1 / 80 && side * a.k < 0) {
      const col = Math.floor(a.s / 3) % 2 === 0 ? rgb(0xe8671b) : rgb(0x17181a);
      const w = 0.45;
      const e0 = edge - side * 0.45;
      const e1 = edgeB - side * 0.45;
      solid.quad(lat(a, e0 - w / 2, 0.02), lat(a, e0 + w / 2, 0.02), lat(b, e1 + w / 2, 0.02), lat(b, e1 - w / 2, 0.02), col, null, true);
      solid.quad(lat(a, e0 - w / 2, 0.16), lat(a, e0 + w / 2, 0.16), lat(b, e1 + w / 2, 0.16), lat(b, e1 - w / 2, 0.16), col, null, true);
    }
    // retaining wall where the ground drops away below the road
    const lx = a.x + Math.cos(a.psi) * (edge + side * 3);
    const lz = a.z - Math.sin(a.psi) * (edge + side * 3);
    const drop = a.y - net.terrainHeight(lx, lz);
    if (drop > 1.6) {
      const hgt = Math.min(drop + 0.6, 9);
      solid.box((a.x + b.x) / 2 + Math.cos(a.psi) * (edge + side * 0.45), a.y - hgt / 2 + 0.05, (a.z + b.z) / 2 - Math.sin(a.psi) * (edge + side * 0.45), a.psi, Math.atan(a.g), 0.9, hgt, Math.hypot(b.x - a.x, b.z - a.z) + 0.05, rgb(0x6e6c66));
    }
  }
}

/** Bridge deck, parapets, piers and arch; tunnel lining, lights. Built per segment. */
function structureSegment(net: MurreeNetwork, r: Road, i: number, solid: Mesher, paint: Mesher, road: Mesher): void {
  void road;
  const a = r.pts[i];
  const b = r.pts[i + 1];
  if (a.zone === 0) return;
  const w = a.hw + a.sh;
  const seg = [a, b];
  if (a.zone === 1) {
    const concrete = rgb(0x8f9190);
    solid.extrude(seg, [[-(w + 0.35), -0.1], [w + 0.35, -0.1], [w + 0.35, -1.5], [-(w + 0.35), -1.5]], () => concrete);
    // parapets: concrete kerb wall with an orange steel rail on top
    for (const side of [-1, 1]) {
      const o = side * (w - 0.05);
      solid.extrude(seg, [[o - 0.25, 0], [o + 0.25, 0], [o + 0.25, 0.9], [o - 0.25, 0.9]], () => rgb(0xb4b4ae));
      solid.extrude(seg, [[o - 0.08, 0.9], [o + 0.08, 0.9], [o + 0.08, 1.15], [o - 0.08, 1.15]], () => rgb(0xd9602a));
    }
    // piers every ~21 m
    if (Math.round(a.s) % 21 < 3 && i % 7 === 0) {
      const g = net.terrainHeight(a.x, a.z);
      const hgt = Math.max(1, a.y - 1.5 - g + 0.6);
      solid.box(a.x, a.y - 1.5 - hgt / 2, a.z, a.psi, 0, w * 1.2, hgt, 2.0, rgb(0x7c7e7d));
      solid.box(a.x, a.y - 1.9, a.z, a.psi, 0, w * 2 + 0.6, 0.8, 2.6, rgb(0x8f9190));
    }
    // a steel arch with hangers on the long bridge, like the truss bridge in the reference
    const z = r.zones.find((q) => q.kind === 'bridge' && a.s >= q.s0 && a.s <= q.s1);
    if (z && z.s1 - z.s0 > 90) {
      const arch = (s: number): number => {
        const t = (s - z.s0) / (z.s1 - z.s0);
        return 13 * 4 * t * (1 - t);
      };
      for (const side of [-1, 1]) {
        const o = side * (w + 0.1);
        const ya = arch(a.s);
        const yb = arch(b.s);
        const rib = rgb(0xc4521f);
        const pa: V3 = lat(a, o, ya);
        const pb: V3 = lat(b, o, yb);
        solid.box((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2, a.psi, Math.atan2(yb - ya + b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)), 0.55, 0.55, Math.hypot(b.x - a.x, b.z - a.z, yb - ya) + 0.05, rib);
        if (i % 2 === 0 && ya > 1.2) solid.box(pa[0], a.y + ya / 2 + 0.6, pa[2], a.psi, 0, 0.14, ya - 0.6, 0.14, rgb(0xb8b8b2));
      }
      // cross bracing at the top
      if (i % 6 === 0 && arch(a.s) > 6) {
        const ya = arch(a.s);
        const c0 = lat(a, 0, ya);
        solid.box(c0[0], c0[1], c0[2], a.psi, 0, (w + 0.1) * 2, 0.3, 0.3, rgb(0xc4521f));
      }
    }
  } else {
    // tunnel lining: a flat-sided arch, darker between the lamps, with a continuous light strip on each side
    const W = w;
    const prof: Array<[number, number]> = [];
    const wall = TUNNEL_HEIGHT - 3.0;
    prof.push([-W, 0], [-W, wall - 1.4]);
    const n = 10;
    for (let q = 0; q <= n; q++) {
      const t = (q / n) * Math.PI;
      prof.push([-Math.cos(t) * W, wall + Math.sin(t) * (TUNNEL_HEIGHT - wall)]);
    }
    prof.reverse();
    prof.push([W, 0]);
    prof.length = prof.length; // closed polygon: floor is the road itself
    const lining = (p: RoadPoint): V3 => {
      const k = tunnelLight(p, net);
      return mul(rgb(0x797d82), 0.55 + 0.6 * (k - 0.62));
    };
    solid.extrude(seg, prof, (p) => lining(p), true);
    for (const side of [-1, 1]) {
      const o = side * (W - 0.15);
      paint.extrude(seg, [[o - 0.1, 3.7], [o + 0.1, 3.7], [o + 0.1, 3.95], [o - 0.1, 3.95]], () => rgb(0xfff0c0));
    }
    // kerb at the foot of each wall
    for (const side of [-1, 1]) {
      const o = side * (W - 0.2);
      solid.extrude(seg, [[o - 0.2, 0], [o + 0.2, 0], [o + 0.2, 0.35], [o - 0.2, 0.35]], () => rgb(0xb8b6b0));
    }
  }
}

/** Portal walls at tunnel ends, abutments at bridge ends. */
function endStructure(net: MurreeNetwork, r: Road, kind: 'bridge' | 'tunnel', s: number, start: boolean, solid: Mesher): void {
  const p = pointAt(r, s);
  const w = p.hw + p.sh;
  if (kind === 'bridge') {
    solid.box(p.x, p.y - 0.4 - (BRIDGE_DEPTH + 4.6) / 2, p.z, p.psi, 0, (w + 1.4) * 2, BRIDGE_DEPTH + 4.6, 1.4, rgb(0x82837f));
    return;
  }
  // portal: a concrete face with an arch opening, wing walls and a pale band round the opening
  const face = rgb(0x9a9d9c);
  const rim = rgb(0xc8c8c2);
  const wall = TUNNEL_HEIGHT - 3.0;
  const sgn = start ? -1 : 1; // the face points out of the tunnel
  const out = (l: number, up: number, d = 0): V3 => [p.x + Math.cos(p.psi) * l + Math.sin(p.psi) * d * sgn, p.y + up, p.z - Math.sin(p.psi) * l + Math.cos(p.psi) * d * sgn];
  const outer = w + 3.5;
  const top = TUNNEL_HEIGHT + 3.2;
  const arch: Array<[number, number]> = [];
  const n = 12;
  for (let q = 0; q <= n; q++) {
    const t = (q / n) * Math.PI;
    arch.push([Math.cos(t) * w, wall + Math.sin(t) * (TUNNEL_HEIGHT - wall)]);
  }
  const ref: V3 = out(0, 3, 20);
  for (let q = 0; q < n; q++) {
    const [x0, y0] = arch[q];
    const [x1, y1] = arch[q + 1];
    // wall panel from the arch up to the top edge
    solid.quad(out(x0, y0), out(x1, y1), out(x1, top), out(x0, top), face, ref, true);
    // pale rim around the opening
    const k0 = 1.0;
    solid.quad(out(x0, y0, 0.06), out(x1, y1, 0.06), out(x1 + (x1 / w) * 0.0, y1 + 0.0, 0.5), out(x0, y0, 0.5), rim, ref, true);
    void k0;
  }
  // side panels from the arch springing to the wing edge
  for (const side of [-1, 1]) {
    solid.quad(out(side * w, 0), out(side * outer, 0), out(side * outer, top), out(side * w, top), face, ref, true);
    // wing wall running back along the cutting
    solid.quad(out(side * outer, 0), out(side * (outer + 2.5), 0, -6), out(side * (outer + 2.5), top, -6), out(side * outer, top), face, ref, true);
    solid.box(out(side * w, 0)[0], p.y + 0.6, out(side * w, 0)[2], p.psi, 0, 0.9, 1.2, 1.0, rim);
  }
  // header beam with a hazard stripe along its lower edge
  solid.box(out(0, top + 0.3)[0], p.y + top + 0.3, out(0, top + 0.3)[2], p.psi, 0, outer * 2, 0.6, 0.8, rim);
  void net;
}

/* ------------------------------------------------------------------------------------------------------- props */
function signMesh(m: Mesher, s: Sign): void {
  const f: V3 = [Math.sin(s.psi), 0, Math.cos(s.psi)];
  const sd: V3 = [Math.cos(s.psi), 0, -Math.sin(s.psi)];
  const post = rgb(0x9a9ea3);
  m.box(s.x, s.y + 1.2, s.z, s.psi, 0, 0.09, 2.4, 0.09, post);
  const at = (l: number, up: number, d = 0): V3 => [s.x + sd[0] * l + f[0] * d, s.y + up, s.z + sd[2] * l + f[2] * d];
  const face: V3 = f;
  if (s.kind === 'chevron-left' || s.kind === 'chevron-right') {
    const flip = s.kind === 'chevron-right' ? -1 : 1;
    m.quad(at(-0.5, 1.5, 0.06), at(0.5, 1.5, 0.06), at(0.5, 2.5, 0.06), at(-0.5, 2.5, 0.06), rgb(0xf0c419), [s.x - f[0] * 5, s.y + 2, s.z - f[2] * 5], false);
    // black chevron
    const c = rgb(0x17181a);
    m.tri(at(-0.3 * flip, 1.65, 0.09), at(0.3 * flip, 2.0, 0.09), at(-0.3 * flip, 2.35, 0.09), c, face);
    m.tri(at(-0.05 * flip, 1.65, 0.09), at(0.55 * flip, 2.0, 0.09), at(-0.05 * flip, 2.35, 0.09), rgb(0xf0c419), face);
    return;
  }
  if (s.kind === 'speed') {
    const red = rgb(0xc82828);
    const white = rgb(0xf4f4f2);
    for (let q = 0; q < 8; q++) {
      const a0 = (q / 8) * Math.PI * 2;
      const a1 = ((q + 1) / 8) * Math.PI * 2;
      m.tri(at(0, 2.2, 0.06), at(Math.cos(a0) * 0.5, 2.2 + Math.sin(a0) * 0.5, 0.06), at(Math.cos(a1) * 0.5, 2.2 + Math.sin(a1) * 0.5, 0.06), red, face);
      m.tri(at(0, 2.2, 0.09), at(Math.cos(a0) * 0.36, 2.2 + Math.sin(a0) * 0.36, 0.09), at(Math.cos(a1) * 0.36, 2.2 + Math.sin(a1) * 0.36, 0.09), white, face);
    }
    m.quad(at(-0.2, 2.12, 0.12), at(0.2, 2.12, 0.12), at(0.2, 2.28, 0.12), at(-0.2, 2.28, 0.12), rgb(0x17181a), [s.x - f[0] * 5, s.y + 2, s.z - f[2] * 5], false);
    return;
  }
  // warning triangle (hairpin, bend, steep)
  m.tri(at(-0.62, 1.7, 0.06), at(0.62, 1.7, 0.06), at(0, 2.8, 0.06), rgb(0xc82828), face);
  m.tri(at(-0.44, 1.82, 0.09), at(0.44, 1.82, 0.09), at(0, 2.5, 0.09), rgb(0xf4f4f2), face);
  const k = rgb(0x17181a);
  if (s.kind === 'steep') m.tri(at(-0.3, 1.9, 0.12), at(0.3, 1.9, 0.12), at(0.3, 2.3, 0.12), k, face);
  else m.quad(at(-0.05, 1.95, 0.12), at(0.05, 1.95, 0.12), at(0.05, 2.3, 0.12), at(-0.05, 2.3, 0.12), k, [s.x - f[0] * 5, s.y + 2, s.z - f[2] * 5], false);
}

function boulderMesh(m: Mesher, b: { x: number; y: number; z: number; r: number; sy: number; rot: number }): void {
  const col = rgb(0x6b6a66);
  const a = b.rot;
  m.box(b.x, b.y + b.r * b.sy * 0.45, b.z, a, 0.15, b.r * 1.9, b.r * b.sy * 1.6, b.r * 1.5, col);
  m.box(b.x + Math.cos(a) * b.r * 0.4, b.y + b.r * b.sy * 0.9, b.z - Math.sin(a) * b.r * 0.4, a + 0.7, -0.1, b.r * 1.2, b.r * b.sy, b.r, mul(col, 1.12));
}

function towerMesh(m: Mesher, t: { x: number; y: number; z: number }): void {
  const sections = 6;
  for (let q = 0; q < sections; q++) {
    const y0 = t.y + q * 7;
    const w = 5 - q * 0.65;
    const col = q % 2 === 0 ? rgb(0xc8302c) : rgb(0xefefec);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) m.box(t.x + (sx * w) / 2, y0 + 3.5, t.z + (sz * w) / 2, 0, 0, 0.3, 7.2, 0.3, col);
    m.box(t.x, y0 + 7, t.z, 0, 0, w + 0.3, 0.2, w + 0.3, rgb(0x8a8e92));
  }
  m.box(t.x, t.y + sections * 7 + 1.5, t.z, 0, 0, 0.2, 3, 0.2, rgb(0x8a8e92));
}

/* -------------------------------------------------------------------------------------------------------- buildings */
function building(net: MurreeNetwork, l: Lot, fac: Mesher, trim: Mesher, balconies: boolean): void {
  const fx = Math.sin(l.psi);
  const fz = Math.cos(l.psi);
  const ax = Math.cos(l.psi);
  const az = -Math.sin(l.psi);
  const P = (u: number, v: number, y: number): V3 => [l.x + ax * u + fx * v, y, l.z + az * u + fz * v];
  const hw = l.w / 2;
  const hd = l.d / 2;
  const floorH = 3.2;
  const ground = 3.6;
  const top = l.y + ground + (l.floors - 1) * floorH;
  // the foundation reaches down to the ground at the lowest corner
  let low = l.y;
  for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
    const q = P(u, v, 0);
    low = Math.min(low, net.terrainHeight(q[0], q[2]));
  }
  const base = Math.max(low - 0.6, l.y - 16);
  const centre: V3 = [l.x, (top + base) / 2, l.z];
  const wall = rgb(l.wallColour);
  const dark = rgb(0x5d5f60);
  const shop = mul(rgb(0x9aa0a6), 1);
  const bays = Math.max(1, Math.round(l.w / 3.2));
  const baysD = Math.max(1, Math.round(l.d / 3.2));
  const rows = l.floors - 1;
  const faces: Array<[number, number, number, number, number]> = [
    [-hw, -hd, hw, -hd, bays], // back
    [hw, -hd, hw, hd, baysD], // right
    [hw, hd, -hw, hd, bays], // front
    [-hw, hd, -hw, -hd, baysD], // left
  ];
  faces.forEach(([u0, v0, u1, v1, nb], fi) => {
    const front = fi === 2;
    // foundation (plain)
    if (base < l.y - 0.2) fac.quad(P(u0, v0, base), P(u1, v1, base), P(u1, v1, l.y), P(u0, v0, l.y), dark, centre, true, [0, 0, 0, 0, 0, 0, 0, 0]);
    // ground floor
    fac.quad(P(u0, v0, l.y), P(u1, v1, l.y), P(u1, v1, l.y + ground), P(u0, v0, l.y + ground), front ? shop : mul(wall, 0.9), centre, true, [0, 0, nb, 0, nb, 1, 0, 1]);
    // upper floors
    if (rows > 0) fac.quad(P(u0, v0, l.y + ground), P(u1, v1, l.y + ground), P(u1, v1, top), P(u0, v0, top), wall, centre, true, [0, 0, nb, 0, nb, rows, 0, rows]);
  });
  // roofs
  const roof = rgb(l.roofColour);
  const up: V3 = [l.x, top + 10, l.z];
  const rt = top + 0.0;
  if (l.roof === 1) {
    const rise = Math.min(2.6, l.w * 0.22);
    const rid0 = P(-hw - 0.3, 0, rt + rise);
    const rid1 = P(hw + 0.3, 0, rt + rise);
    trim.quad(P(-hw - 0.3, -hd - 0.4, rt), P(hw + 0.3, -hd - 0.4, rt), rid1, rid0, roof, up, true);
    trim.quad(P(-hw - 0.3, hd + 0.4, rt), P(hw + 0.3, hd + 0.4, rt), rid1, rid0, mul(roof, 0.9), up, true);
    trim.tri(P(-hw, -hd, rt), P(-hw, hd, rt), P(-hw, 0, rt + rise), wall, [-ax, 0, -az]);
    trim.tri(P(hw, -hd, rt), P(hw, hd, rt), P(hw, 0, rt + rise), wall, [ax, 0, az]);
  } else if (l.roof === 2) {
    trim.quad(P(-hw - 0.2, -hd - 0.3, rt + 1.4), P(hw + 0.2, -hd - 0.3, rt + 1.4), P(hw + 0.2, hd + 0.4, rt), P(-hw - 0.2, hd + 0.4, rt), roof, up, true);
    fac.quad(P(-hw, -hd, rt), P(hw, -hd, rt), P(hw, -hd, rt + 1.4), P(-hw, -hd, rt + 1.4), wall, centre, true, [0, 0, 1, 0, 1, 0.4, 0, 0.4]);
  } else {
    trim.box(l.x, rt + 0.15, l.z, l.psi + Math.PI / 2, 0, l.d + 0.6, 0.3, l.w + 0.6, mul(roof, 0.85));
    trim.box(l.x + ax * hw * 0.3, rt + 0.9, l.z + az * hw * 0.3, l.psi, 0, 2.0, 1.2, 2.2, mul(wall, 0.9));
  }
  if (balconies && l.hasBalcony && l.floors > 2) {
    const bc = rgb(l.balconyColour);
    for (let f = 1; f < l.floors; f++) {
      const y = l.y + ground + (f - 1) * floorH;
      const c = P(0, hd + 0.65, y);
      trim.box(c[0], y + 0.08, c[2], l.psi + Math.PI, 0, l.w - 1.2, 0.16, 1.3, mul(rgb(0xcfcac0), 1));
      const fr = P(0, hd + 1.25, y);
      trim.box(fr[0], y + 0.6, fr[2], l.psi + Math.PI, 0, l.w - 1.2, 0.9, 0.08, bc);
      for (const sd of [-1, 1]) {
        const sdp = P(sd * (hw - 0.65), hd + 0.65, y);
        trim.box(sdp[0], y + 0.6, sdp[2], l.psi + Math.PI, 0, 0.08, 0.9, 1.2, bc);
      }
    }
  }
  if (l.roadId !== undefined && l.hasBalcony !== undefined && l.floors > 1 && l.y > -999 && l.signColour !== undefined && balconies !== undefined) {
    // shop sign above the ground floor
    const sg = P(0, hd + 0.14, l.y + ground + 0.4);
    trim.box(sg[0], sg[1], sg[2], l.psi + Math.PI, 0, l.w - 0.8, 0.9, 0.22, rgb(l.signColour));
  }
}

/* ---------------------------------------------------------------------------------------------------------- terrain */
function terrainColour(net: MurreeNetwork, x: number, z: number, h: number, ny: number, out: Color): void {
  // slope: ny = 1 flat, smaller is steeper
  const wet = 0.78;
  const n = 0.5 + 0.5 * Math.sin(x * 0.07) * Math.cos(z * 0.06);
  let r = 0.17 + 0.05 * n;
  let g = 0.3 + 0.07 * n;
  let b = 0.14 + 0.03 * n;
  const ex = net.excessAt(x, z);
  if (ny < 0.86) {
    const k = Math.min(1, (0.86 - ny) / 0.2);
    const soil = ex < 30; // exposed soil in road cuttings, grey rock on the high slopes
    const tr = soil ? 0.33 : 0.27;
    const tg = soil ? 0.24 : 0.26;
    const tb = soil ? 0.18 : 0.25;
    r += (tr - r) * k;
    g += (tg - g) * k;
    b += (tb - b) * k;
  }
  if (ex < 4) {
    r = 0.2;
    g = 0.2;
    b = 0.19;
  }
  void h;
  out.setRGB(r * wet, g * wet, b * wet);
}
