import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  HemisphereLight,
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
  FLYOVER_CLEARANCE,
  TUNNEL_HEIGHT,
  TUNNEL_HILL,
  murreeNetwork,
  pointAt,
  type Lot,
  type MurreeNetwork,
  type Road,
  type RoadPoint,
  type Sign,
  type ZoneKind,
  type TreeSpec,
} from '../game/murree-map';
import { applyWetRoad } from './wet-road';
import { applyGlow, GLOW_OFF, hash01 } from './night-lights';
import { bounceTint } from '../game/bounce-light';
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
  /** Optional glow attribute (aGlow): what each following vertex shines and the night level at which it comes on. */
  glowNow: [number, number, number, number] = GLOW_OFF;
  g: number[] = [];
  constructor(private readonly uv = false, private readonly glow = false) {}
  get empty(): boolean {
    return this.i.length === 0;
  }
  private vert(p: V3, n: V3, c: V3, u = 0, v = 0): number {
    this.p.push(p[0], p[1], p[2]);
    this.n.push(n[0], n[1], n[2]);
    this.c.push(c[0], c[1], c[2]);
    if (this.uv) this.u.push(u, v);
    if (this.glow) this.g.push(this.glowNow[0], this.glowNow[1], this.glowNow[2], this.glowNow[3]);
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
  /**
   * Tint the colours of vertices from `start` on by the baked bounce light: `fn` gets the vertex position and normal and returns the extra
   * light as a fraction of the vertex colour.
   */
  bake(start: number, fn: (p: V3, n: V3) => V3): void {
    for (let i = start; i < this.p.length / 3; i++) {
      const t = fn([this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]], [this.n[i * 3], this.n[i * 3 + 1], this.n[i * 3 + 2]]);
      this.c[i * 3] *= 1 + t[0];
      this.c[i * 3 + 1] *= 1 + t[1];
      this.c[i * 3 + 2] *= 1 + t[2];
    }
  }
  get vertexCount(): number {
    return this.p.length / 3;
  }
  geometry(): BufferGeometry | null {
    if (this.empty) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.c), 3));
    if (this.uv) g.setAttribute('uv', new BufferAttribute(new Float32Array(this.u), 2));
    if (this.glow) g.setAttribute('aGlow', new BufferAttribute(new Float32Array(this.g), 4));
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
  /** Kit detail: 0 flat parts, 1 frames and rails, 2 adds mullions and slatted balconies. */
  detail: 0 | 1 | 2;
}
function planFor(textureMaxSize: number): TierPlan {
  if (textureMaxSize >= 1024) return { grid: 32, treeSpacing: 3.6, facadePx: 256, detail: 2 };
  if (textureMaxSize >= 512) return { grid: 24, treeSpacing: 4.6, facadePx: 128, detail: 1 };
  return { grid: 16, treeSpacing: 6.2, facadePx: 64, detail: 0 };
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

interface Mats {
  terrain: MeshLambertMaterial;
  road: MeshLambertMaterial;
  paint: MeshBasicMaterial;
  solid: MeshLambertMaterial;
  glass: MeshLambertMaterial;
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
/** A layered fir: a bark trunk and stacked, slightly twisted skirts of needles, darker under each skirt and lighter at its tip. */
function pineHi(tiers: number): BufferGeometry {
  const parts: BufferGeometry[] = [tint(new CylinderGeometry(0.18, 0.34, 2.6, 6).translate(0, 1.3, 0), 0x4a3526, 0x5a4330)];
  for (let i = 0; i < tiers; i++) {
    const k = i / Math.max(1, tiers - 1);
    const r = 2.9 - 1.95 * k;
    const h = 3.0 - 0.6 * k;
    const y = 2.6 + (i * 4.6) / Math.max(1, tiers - 1) + h * 0.35;
    const g = new ConeGeometry(r, h, 8).rotateY(i * 0.7).translate(0, y, 0);
    parts.push(tint(g, 0x16301d + (i % 2) * 0x030803, 0x2f5a33 + Math.round(k * 0x0a1208)));
  }
  return mergeGeos(parts);
}
/** A broadleaf tree: forked trunk and a crown of several rounded leaf masses, darker inside and lighter on top. */
function broadHi(): BufferGeometry {
  const trunk = tint(new CylinderGeometry(0.22, 0.38, 3.2, 6).translate(0, 1.6, 0), 0x5a4531, 0x6a5540);
  const limb = tint(new CylinderGeometry(0.1, 0.2, 2, 5).rotateZ(-0.6).translate(0.7, 3.8, 0), 0x5a4531);
  const b1 = tint(new IcosahedronGeometry(2.4, 1).scale(1, 0.85, 1).translate(0, 4.6, 0), 0x355d29, 0x5f8a3a);
  const b2 = tint(new IcosahedronGeometry(1.7, 1).translate(1.5, 5.6, 0.5), 0x3d6b2d, 0x6b9442);
  const b3 = tint(new IcosahedronGeometry(1.5, 1).translate(-1.3, 5.2, -0.7), 0x386229, 0x5c8a3a);
  const b4 = tint(new IcosahedronGeometry(1.3, 1).translate(0.2, 6.4, -0.3), 0x44742f, 0x74a046);
  return mergeGeos([trunk, limb, b1, b2, b3, b4]);
}
function treeLo(): BufferGeometry {
  return mergeGeos([tint(new ConeGeometry(2.6, 5.2, 6).translate(0, 3.2, 0), 0x1c3822, 0x2b5030), tint(new ConeGeometry(1.7, 4.6, 6).translate(0, 6.4, 0), 0x21432a, 0x356038)]);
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
      if (glossy) applyWetRoad(m, ctx.quality.environmentEffects !== 'minimal');
      return m;
    }),
    paint: res.shared('murree.paint', () => new MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })),
    glass: res.shared('murree.glass', () => {
      const m = new MeshLambertMaterial({ vertexColors: true });
      applyGlow(m);
      return m;
    }),
    solid: res.shared('murree.solid', () => new MeshLambertMaterial({ vertexColors: true })),
    facade: res.shared('murree.facade', () => new MeshLambertMaterial({ vertexColors: true, map: res.shared('murree.facade.tex', () => facadeTexture(plan.facadePx)) })),
    trees: res.shared('murree.trees', () => new MeshLambertMaterial({ vertexColors: true })),
  };
  const geoPine = res.own(pineHi(plan.detail >= 2 ? 6 : plan.detail === 1 ? 5 : 4));
  const geoBroad = res.own(broadHi());
  const geoLo = res.own(treeLo());

  const root = addOwned(ctx, new Group());
  root.name = 'murree';
  // one hemisphere light: cool sky from above, warm wet-street bounce from below (a soft stand-in for light bouncing off the road)
  root.add(new HemisphereLight(0xb4c4d4, 0x6f6457, 0.5));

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
  // Where the hill meets a tunnel the terrain would rise as a steep ramp straight across the opening and close it. The ramp cells
  // inside the opening are left out of the terrain mesh instead, and endStructure puts a flat roof cap over the gap.
  const mouths: Array<{ x: number; z: number; sn: number; cs: number; w: number }> = [];
  for (const r of net.roads) for (const zn of r.zones) if (zn.kind === 'tunnel') for (const e of [zn.s0, zn.s1]) {
    const p = pointAt(r, e);
    mouths.push({ x: p.x, z: p.z, sn: Math.sin(p.psi), cs: Math.cos(p.psi), w: p.hw + p.sh });
  }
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
          if (mouths.length) {
            const hMin = Math.min(pos[a * 3 + 1], pos[b * 3 + 1], pos[cc * 3 + 1], pos[d * 3 + 1]);
            const hMax = Math.max(pos[a * 3 + 1], pos[b * 3 + 1], pos[cc * 3 + 1], pos[d * 3 + 1]);
            if (hMax - hMin > 5) {
              const mx = (pos[a * 3] + pos[d * 3]) / 2;
              const mz = (pos[a * 3 + 2] + pos[d * 3 + 2]) / 2;
              if (mouths.some((m) => Math.abs((mx - m.x) * m.cs - (mz - m.z) * m.sn) < m.w + 1 && Math.abs((mx - m.x) * m.sn + (mz - m.z) * m.cs) < cell * step * 1.6)) continue;
            }
          }
          if ((i + j) % 2 === 0) idx.push(a, cc, b, b, cc, d);
          else idx.push(a, cc, d, a, d, b);
        }
      // skirts hide the hairline cracks between chunks of different detail
      const edge: number[] = [];
      for (let i = 0; i <= n - 1; i++) edge.push(i); // z0 edge
      for (let j = 0; j <= n - 1; j++) edge.push(j * (n + 1) + n);
      for (let i = n; i >= 1; i--) edge.push(n * (n + 1) + i);
      for (let j = n; j >= 1; j--) edge.push(j * (n + 1));
      edge.forEach((vi) => {
        const s = o++;
        pos[s * 3] = pos[vi * 3];
        pos[s * 3 + 1] = pos[vi * 3 + 1] - 5;
        pos[s * 3 + 2] = pos[vi * 3 + 2];
        nor.set([nor[vi * 3], nor[vi * 3 + 1], nor[vi * 3 + 2]], s * 3);
        col.set([col[vi * 3] * 0.7, col[vi * 3 + 1] * 0.7, col[vi * 3 + 2] * 0.7], s * 3);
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
    const glass = new Mesher(false, true);
    for (const l of c.lots) building(net, l, fac, trim, glass, plan.detail);
    for (const l of c.houses) building(net, l, fac, trim, glass, plan.detail === 2 ? 1 : 0);
    for (const m of [fac, trim, glass]) {
      const g = m.geometry();
      if (!g) continue;
      res.own(g);
      const mesh = new Mesh(g, m === fac ? mats.facade : m === glass ? mats.glass : mats.solid);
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
        const sy = s * (0.9 + 0.4 * ((t.tone * 7.13) % 1)); // taller and shorter trees
        m.set(ca, 0, sa, t.x, 0, sy, 0, t.y - 0.25, -sa, 0, ca, t.z, 0, 0, 0, 1);
        im.setMatrixAt(i, m);
        const k = 0.8 + t.tone * 0.4;
        const hue = (t.tone * 13.7) % 1;
        col.setRGB(k * (0.9 + hue * 0.2), k * (0.95 + t.tone * 0.1), k * (0.86 + (1 - hue) * 0.08));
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
  const bridge = a.zone === 1 || a.zone === 3;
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
  const innerShoulder = r.id === 'route-a' ? -1 : r.id === 'route-b' ? 1 : 0;
  const sharedMouth = innerShoulder !== 0 && (a.s < 145 || a.s > r.length - 145);
  for (const side of [-1, 1]) {
    // the inner shoulder would lie on the other route's asphalt while the two are still halves of the shared road
    if (sharedMouth && side === innerShoulder) continue;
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
  // where a route is still half of the shared road (the split and the merge) its inner edge runs through the other route: no edge line there
  const innerSide = r.id === 'route-a' ? -1 : r.id === 'route-b' ? 1 : 0;
  const tapered = innerSide !== 0 && (a.s < 125 || a.s > r.length - 125);
  if (!inMouth && !startMouth) {
    if (!(tapered && innerSide === -1)) strip(-ew, 0.16, white);
    if (!(tapered && innerSide === 1)) strip(ew, 0.16, white);
  }
  if (r.kind !== 'pad') {
    const curved = Math.abs(a.k) > 1 / 130;
    if (!inMouth && !startMouth) {
      if (curved) {
        strip(-0.14, 0.12, yellow);
        strip(0.14, 0.12, yellow);
      } else if (i % 3 === 0) strip(0, 0.14, white);
      // wide roads carry four lanes: a dashed white divider in the middle of each carriageway
      if (a.hw >= 8 && !curved && i % 4 < 2) {
        strip(-a.hw / 2, 0.12, white);
        strip(a.hw / 2, 0.12, white);
      }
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
    // no barrier across another road's surface: junction mouths, and the inner edges where a route is still half of the shared road
    if (net.excessAt(ox, oz, a.y) < -0.2 && !tunnel) continue;
    if (bridge || tunnel || a.zone === 3) continue; // handled by structureSegment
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
      // stone wall in blocks of slightly different tone, each segment a little longer than the last so bends leave no gap, and a lighter capping course
      const tone = 0.88 + 0.2 * hash01(Math.floor(a.s / 6) * 7 + (side > 0 ? 1 : 2), r.id === 'route-a' ? 101 : 3);
      const mx = (a.x + b.x) / 2 + Math.cos(a.psi) * (edge + side * 0.45);
      const mz = (a.z + b.z) / 2 - Math.sin(a.psi) * (edge + side * 0.45);
      const len = Math.hypot(b.x - a.x, b.z - a.z) + 0.35;
      solid.box(mx, a.y - hgt / 2 + 0.05, mz, a.psi, Math.atan(a.g), 0.9, hgt, len, mul(rgb(0x6e6c66), tone));
      if (hgt > 3.5) solid.box(mx, a.y - hgt * 0.45, mz, a.psi, Math.atan(a.g), 1.0, 0.22, len, mul(rgb(0x5d5b56), tone)); // mid-height stone course
      solid.box(mx, a.y + 0.22, mz, a.psi, Math.atan(a.g), 1.1, 0.28, len, mul(rgb(0x9a978e), tone)); // capping stones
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
  if (a.zone === 1 || a.zone === 3) {
    const concrete = rgb(0x8f9190);
    solid.extrude(seg, [[-(w + 0.35), -0.1], [w + 0.35, -0.1], [w + 0.35, -1.5], [-(w + 0.35), -1.5]], () => concrete);
    // parapets: concrete kerb wall with an orange steel rail on top
    for (const side of [-1, 1]) {
      const o = side * (w - 0.05);
      solid.extrude(seg, [[o - 0.25, 0], [o + 0.25, 0], [o + 0.25, 0.9], [o - 0.25, 0.9]], () => rgb(0xb4b4ae));
      solid.extrude(seg, [[o - 0.08, 0.9], [o + 0.08, 0.9], [o + 0.08, 1.15], [o - 0.08, 1.15]], () => rgb(0xd9602a));
    }
    // flyover: wide wall piers every ~18 m, left out wherever the road below passes (its corridor, checked at the lower level)
    if (a.zone === 3 && Math.round(a.s) % 18 < 3 && i % 6 === 0) {
      const g = net.terrainHeight(a.x, a.z);
      const hgt = Math.max(1, a.y - 1.8 - g + 0.6);
      if (net.excessAt(a.x, a.z, a.y - FLYOVER_CLEARANCE) > 3) {
        solid.box(a.x, a.y - 1.8 - hgt / 2, a.z, a.psi, 0, w * 0.55, hgt, 1.6, rgb(0x7c7e7d));
        for (const side of [-1, 1]) solid.box(a.x + Math.cos(a.psi) * side * w * 0.62, a.y - 1.8 - hgt / 2, a.z - Math.sin(a.psi) * side * w * 0.62, a.psi, 0, 1.3, hgt, 1.3, rgb(0x82837f));
        solid.box(a.x, a.y - 1.95, a.z, a.psi, 0, w * 2 + 0.6, 0.6, 2.4, rgb(0x8f9190)); // pier cap
      }
    }
    // piers every ~21 m
    if (a.zone === 1 && Math.round(a.s) % 21 < 3 && i % 7 === 0) {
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
function endStructure(net: MurreeNetwork, r: Road, kind: ZoneKind, s: number, start: boolean, solid: Mesher): void {
  const p = pointAt(r, s);
  const w = p.hw + p.sh;
  if (kind === 'flyover') {
    // abutment wall down to the ground under the deck, a few metres inside the zone
    const f = start ? 6 : -6;
    const g = net.terrainHeight(p.x + Math.sin(p.psi) * f, p.z + Math.cos(p.psi) * f);
    const hgt = Math.max(2, p.y - 0.4 - g + 0.5);
    solid.box(p.x, p.y - 0.4 - hgt / 2, p.z, p.psi, 0, (w + 1.4) * 2, hgt, 1.4, rgb(0x82837f));
    return;
  }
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
    solid.quad(out(x0, y0), out(x1, y1), out(x1, top), out(x0, top), face, ref, false);
    // pale rim around the opening
    const k0 = 1.0;
    solid.quad(out(x0, y0, 0.06), out(x1, y1, 0.06), out(x1 + (x1 / w) * 0.0, y1 + 0.0, 0.5), out(x0, y0, 0.5), rim, ref, false);
    void k0;
  }
  // side panels from the arch springing to the wing edge
  for (const side of [-1, 1]) {
    solid.quad(out(side * w, 0), out(side * outer, 0), out(side * outer, top), out(side * w, top), face, ref, false);
    // wing wall running back along the cutting
    solid.quad(out(side * outer, 0), out(side * (outer + 2.5), 0, -6), out(side * (outer + 2.5), top, -6), out(side * outer, top), face, ref, false);
    solid.box(out(side * w, 0)[0], p.y + 0.6, out(side * w, 0)[2], p.psi, 0, 0.9, 1.2, 1.0, rim);
  }
  // flat roof of the hill over the first metres of the tunnel, where the terrain mesh is cut away (see buildTerrain)
  const capY = TUNNEL_HILL;
  const green = rgb(0x425c3a);
  solid.quad(out(-outer, capY, 0), out(outer, capY, 0), out(outer, capY, -11), out(-outer, capY, -11), green, [p.x, p.y + 60, p.z], false);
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
  const tone = 0.85 + 0.3 * hash01(Math.floor(b.x * 3.1), Math.floor(b.z * 1.7));
  const col = mul(rgb(0x6b6a66), tone);
  const a = b.rot;
  m.box(b.x, b.y + b.r * b.sy * 0.45, b.z, a, 0.15, b.r * 1.9, b.r * b.sy * 1.6, b.r * 1.5, col);
  m.box(b.x + Math.cos(a) * b.r * 0.4, b.y + b.r * b.sy * 0.9, b.z - Math.sin(a) * b.r * 0.4, a + 0.7, -0.1, b.r * 1.2, b.r * b.sy, b.r, mul(col, 1.12));
  // a smaller rock leaning on it and a flat slab at its foot, so outcrops read as clusters and not single stones
  m.box(b.x - Math.cos(a + 1.2) * b.r * 0.95, b.y + b.r * b.sy * 0.3, b.z + Math.sin(a + 1.2) * b.r * 0.95, a + 2.1, 0.2, b.r * 0.9, b.r * b.sy * 0.75, b.r * 0.8, mul(col, 0.92));
  if (b.r > 1.2) m.box(b.x + Math.cos(a + 2.6) * b.r * 1.1, b.y + 0.12, b.z - Math.sin(a + 2.6) * b.r * 1.1, a, 0, b.r * 1.5, 0.28, b.r * 1.1, mul(col, 1.05));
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
/** Renders a lot's plan: textured side and back walls, and a front assembled from kit parts (shop fronts, doors, windows, balconies). */
function building(net: MurreeNetwork, l: Lot, fac: Mesher, trim: Mesher, glass: Mesher, detail: 0 | 1 | 2): void {
  const starts = [fac.vertexCount, trim.vertexCount, glass.vertexCount];
  buildingParts(net, l, fac, trim, glass, detail);
  // baked bounce light: street light into the lower walls, and colour from the building across the street
  const fn = (p: V3, n: V3): V3 => {
    let opp: number | null = null;
    let dist = 0;
    const hz = Math.hypot(n[0], n[2]);
    if (detail > 0 && hz > 0.5) {
      const dx = n[0] / hz;
      const dz = n[2] / hz;
      for (const d of [5, 9, 14]) {
        const o = net.lotAt(p[0] + dx * d, p[2] + dz * d, l);
        if (o) {
          opp = o.plan.wall;
          dist = d;
          break;
        }
      }
    }
    return bounceTint(n, p[1] - l.y, opp, dist);
  };
  fac.bake(starts[0], fn);
  trim.bake(starts[1], fn);
  glass.bake(starts[2], fn);
}

function buildingParts(net: MurreeNetwork, l: Lot, fac: Mesher, trim: Mesher, glass: Mesher, detail: 0 | 1 | 2): void {
  const plan = l.plan;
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
  let low = l.y;
  for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
    const q = P(u, v, 0);
    low = Math.min(low, net.terrainHeight(q[0], q[2]));
  }
  const base = Math.max(low - 0.6, l.y - 16);
  const centre: V3 = [l.x, (top + base) / 2, l.z];
  const wall = rgb(plan.wall);
  const trimCol = rgb(plan.trim);
  const dark = rgb(0x5d5f60);
  const bays = Math.max(1, Math.round(l.w / 3.2));
  const baysD = Math.max(1, Math.round(l.d / 3.2));
  const rows = l.floors - 1;
  // side and back walls keep the tiled window texture; the front is built from parts below
  const faces: Array<[number, number, number, number, number]> = [
    [-hw, -hd, hw, -hd, bays],
    [hw, -hd, hw, hd, baysD],
    [-hw, hd, -hw, -hd, baysD],
  ];
  for (const [u0, v0, u1, v1, nb] of faces) {
    if (base < l.y - 0.2) fac.quad(P(u0, v0, base), P(u1, v1, base), P(u1, v1, l.y), P(u0, v0, l.y), dark, centre, true, [0, 0, 0, 0, 0, 0, 0, 0]);
    fac.quad(P(u0, v0, l.y), P(u1, v1, l.y), P(u1, v1, l.y + ground), P(u0, v0, l.y + ground), mul(wall, 0.9), centre, true, [0, 0, nb, 0, nb, 1, 0, 1]);
    if (rows > 0) fac.quad(P(u0, v0, l.y + ground), P(u1, v1, l.y + ground), P(u1, v1, top), P(u0, v0, top), wall, centre, true, [0, 0, nb, 0, nb, rows, 0, rows]);
  }
  // the front wall: plain plaster; parts go on top
  if (base < l.y - 0.2) fac.quad(P(hw, hd, base), P(-hw, hd, base), P(-hw, hd, l.y), P(hw, hd, l.y), dark, centre, true, [0, 0, 0, 0, 0, 0, 0, 0]);
  fac.quad(P(hw, hd, l.y), P(-hw, hd, l.y), P(-hw, hd, top), P(hw, hd, top), wall, centre, true, [0, 0, 0, 0, 0, 0, 0, 0]);

  // ---- roof
  const roof = rgb(plan.roofColour);
  const up: V3 = [l.x, top + 10, l.z];
  const rt = top;
  const wallRgb = wall;
  // sloped roofs are laid in strips with a slight tone change, like corrugated sheet; fascia boards close the eaves
  const slope = (a0: V3, a1: V3, b1: V3, b0: V3, col: V3): void => {
    const n = 4;
    const lerp = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
    for (let i = 0; i < n; i++) {
      const c = mul(col, i % 2 === 0 ? 1 : 0.93);
      trim.quad(lerp(a0, a1, i / n), lerp(a0, a1, (i + 1) / n), lerp(b0, b1, (i + 1) / n), lerp(b0, b1, i / n), c, up, true);
    }
  };
  const fascia = (v: number, y: number): void => {
    const c = P(0, v, y);
    trim.box(c[0], c[1], c[2], l.psi, 0, l.w + 0.7, 0.16, 0.14, mul(trimCol, 0.85));
  };
  let ridge = 0;
  if (plan.roof === 1) {
    const rise = Math.min(2.6, l.w * 0.22);
    ridge = rise;
    const rid0 = P(-hw - 0.3, 0, rt + rise);
    const rid1 = P(hw + 0.3, 0, rt + rise);
    slope(P(-hw - 0.3, -hd - 0.4, rt), P(hw + 0.3, -hd - 0.4, rt), rid1, rid0, roof);
    slope(P(-hw - 0.3, hd + 0.4, rt), P(hw + 0.3, hd + 0.4, rt), rid1, rid0, mul(roof, 0.9));
    trim.tri(P(-hw, -hd, rt), P(-hw, hd, rt), P(-hw, 0, rt + rise), wallRgb, [-ax, 0, -az]);
    trim.tri(P(hw, -hd, rt), P(hw, hd, rt), P(hw, 0, rt + rise), wallRgb, [ax, 0, az]);
    fascia(hd + 0.4, rt);
    fascia(-hd - 0.4, rt);
  } else if (plan.roof === 3) {
    // hip roof: four slopes meeting at a short ridge
    const rise = Math.min(2.4, Math.min(l.w, l.d) * 0.3);
    ridge = rise;
    const ru = Math.max(0.3, hw - hd * 0.55);
    const e = (u: number, v: number): V3 => P(u, v, rt);
    const r0 = P(-ru, 0, rt + rise);
    const r1 = P(ru, 0, rt + rise);
    slope(e(-hw - 0.3, hd + 0.4), e(hw + 0.3, hd + 0.4), r1, r0, roof);
    slope(e(-hw - 0.3, -hd - 0.4), e(hw + 0.3, -hd - 0.4), r1, r0, mul(roof, 0.88));
    trim.tri(e(-hw - 0.3, -hd - 0.4), e(-hw - 0.3, hd + 0.4), r0, mul(roof, 0.8), [-ax, 0.6, -az]);
    trim.tri(e(hw + 0.3, hd + 0.4), e(hw + 0.3, -hd - 0.4), r1, mul(roof, 0.95), [ax, 0.6, az]);
    fascia(hd + 0.4, rt);
    fascia(-hd - 0.4, rt);
  } else if (plan.roof === 2) {
    ridge = 1.4;
    slope(P(-hw - 0.2, -hd - 0.3, rt + 1.4), P(hw + 0.2, -hd - 0.3, rt + 1.4), P(hw + 0.2, hd + 0.4, rt), P(-hw - 0.2, hd + 0.4, rt), roof);
    fac.quad(P(-hw, -hd, rt), P(hw, -hd, rt), P(hw, -hd, rt + 1.4), P(-hw, -hd, rt + 1.4), wallRgb, centre, true, [0, 0, 1, 0, 1, 0.4, 0, 0.4]);
    fascia(hd + 0.4, rt);
  } else {
    trim.box(l.x, rt + 0.15, l.z, l.psi, 0, l.w + 0.6, 0.3, l.d + 0.6, mul(roof, 0.85));
    trim.box(l.x + ax * hw * 0.3, rt + 0.9, l.z + az * hw * 0.3, l.psi, 0, 2.2, 1.2, 2.0, mul(wallRgb, 0.9));
    // water tanks, as on nearly every flat roof in the hills: a dark drum on a low stand
    for (let t = 0; t < plan.tanks; t++) {
      const tu = -hw * (0.35 + 0.3 * t);
      const tv = -hd * 0.3 + t * 0.8;
      const c = P(tu, tv, rt + 0.3);
      trim.box(c[0], c[1] + 0.35, c[2], l.psi, 0, 0.9, 0.4, 0.9, rgb(0x55575a));
      trim.box(c[0], c[1] + 1.0, c[2], l.psi + 0.4, 0, 1.15, 1.0, 1.15, rgb(0x1f2a33));
      trim.box(c[0], c[1] + 1.55, c[2], l.psi + 0.4, 0, 0.9, 0.12, 0.9, rgb(0x2b3844));
    }
  }
  if (plan.chimney) {
    const c = P(hw * 0.45, -hd * 0.1, rt);
    const ch = ridge + 0.9;
    trim.box(c[0], rt + ch / 2, c[2], l.psi, 0, 0.6, ch, 0.6, rgb(0x8a4a3a));
    trim.box(c[0], rt + ch + 0.08, c[2], l.psi, 0, 0.8, 0.16, 0.8, rgb(0x4d4a46));
  }
  if (plan.plinth) {
    // stone course along the foot of the front wall
    const c = P(0, hd + 0.05, l.y + 0.3);
    trim.box(c[0], c[1], c[2], l.psi, 0, l.w + 0.1, 0.6, 0.14, rgb(0x86837b));
  }

  // ---- front kit
  const bw = l.w / plan.bays;
  const ub = (b: number): number => -hw + (b + 0.5) * bw;
  const FV = hd; // front plane
  const box = (u: number, y: number, v: number, w: number, h: number, dep: number, col: V3): void => {
    const c = P(u, y, v);
    void c;
    const q = P(u, 0, v);
    trim.box(q[0], y, q[2], l.psi, 0, w, h, dep, col);
  };
  const frontQuad = (u0: number, u1: number, y0: number, y1: number, off: number, col: V3, into: Mesher = glass): void => {
    into.quad(P(u1, FV + off, y0), P(u0, FV + off, y0), P(u0, FV + off, y1), P(u1, FV + off, y1), col, centre, true);
  };
  const glassCol = (seed: number): V3 => mul(rgb(0x2b3a4a), 0.85 + 0.3 * ((seed * 7919) % 10) / 10);
  const archTop = (u: number, hwid: number, y: number, hgt: number, col: V3): void => {
    glass.tri(P(u - hwid, FV + 0.03, y), P(u + hwid, FV + 0.03, y), P(u, FV + 0.03, y + hgt), col, [fx, 0, fz]);
  };
  // Lights: about six windows in ten are ever lit, each at its own moment of the evening, in a few warm or TV-blue tones; the rest stay dark.
  const WARM: V3[] = [[1.5, 1.05, 0.5], [1.4, 1.15, 0.7], [1.6, 0.95, 0.4], [0.7, 0.95, 1.5]];
  const windowLight = (u: number, y0: number, seed: number): [number, number, number, number] => {
    const r = hash01(l.x * 0.37 + u * 1.7 + seed * 3.1, l.z * 0.41 + y0 * 2.3);
    if (r > 0.6) return GLOW_OFF;
    const c = WARM[hash01(seed, u + y0) < 0.15 ? 3 : Math.floor(hash01(r * 977, seed + u) * 2.99)];
    return [c[0], c[1], c[2], 0.06 + 0.86 * (r / 0.6)];
  };
  const windowAt = (u: number, y0: number, seed: number, style: number): void => {
    const gc = glassCol(seed);
    const ww = style === 3 ? 1.5 : style === 1 ? 0.8 : 0.95;
    const wh = style === 1 ? 1.7 : style === 2 ? 1.2 : 1.3;
    const y = y0 + 0.85;
    glass.glowNow = windowLight(u, y0, seed);
    frontQuad(u - ww / 2, u + ww / 2, y, y + wh, 0.03, gc);
    if (style === 2) archTop(u, ww / 2, y + wh, 0.45, gc);
    glass.glowNow = GLOW_OFF;
    if (detail >= 1) {
      box(u, y + wh + (style === 2 ? 0.5 : 0.07), FV + 0.08, ww + 0.35, 0.14, 0.22, trimCol); // lintel
      box(u, y - 0.06, FV + 0.14, ww + 0.35, 0.12, 0.32, trimCol); // sill
      if (style === 3 || detail >= 2) box(u, y + wh / 2, FV + 0.06, 0.07, wh, 0.1, trimCol); // mullion
    }
    if (style === 1) {
      const sc = rgb(plan.shutter);
      frontQuad(u - ww / 2 - 0.42, u - ww / 2 - 0.02, y, y + wh, 0.05, sc, trim);
      frontQuad(u + ww / 2 + 0.02, u + ww / 2 + 0.42, y, y + wh, 0.05, sc, trim);
    }
  };
  const doorAt = (u: number, y0: number): void => {
    frontQuad(u - 0.55, u + 0.55, y0, y0 + 2.3, 0.04, rgb(plan.door), trim);
    box(u, y0 + 2.38, FV + 0.1, 1.4, 0.16, 0.24, trimCol);
    if (detail >= 1) {
      box(u - 0.62, y0 + 1.15, FV + 0.06, 0.12, 2.3, 0.12, trimCol);
      box(u + 0.62, y0 + 1.15, FV + 0.06, 0.12, 2.3, 0.12, trimCol);
    }
    box(u, y0 + 0.05, FV + 0.35, 1.5, 0.12, 0.7, mul(trimCol, 0.8));
  };
  const shopAt = (u: number, y0: number, b: number): void => {
    const wd = bw - 0.45;
    const gc = mul(rgb(0x39495a), 0.9 + 0.2 * ((b * 31 + 7) % 5) / 5);
    if (plan.groundStyle === 2) {
      // roller shutter: grey slats
      frontQuad(u - wd / 2, u + wd / 2, y0 + 0.1, y0 + 2.5, 0.04, mul(rgb(0x8b9096), 1), trim);
      if (detail >= 1) for (let k = 0; k < 4; k++) box(u, y0 + 0.5 + k * 0.5, FV + 0.07, wd, 0.05, 0.05, rgb(0x5f6469));
    } else {
      const sr = hash01(l.x * 0.53 + u, l.z * 0.29 + b * 3);
      glass.glowNow = sr < 0.85 ? [1.2, 1.05, 0.78, 0.05 + 0.3 * sr] : GLOW_OFF; // shops light up early
      frontQuad(u - wd / 2, u + wd / 2, y0 + 0.3, y0 + 2.5, 0.04, gc);
      if (plan.groundStyle === 1) archTop(u, wd / 2, y0 + 2.5, 0.6, gc);
      glass.glowNow = GLOW_OFF;
      box(u, y0 + 0.15, FV + 0.12, wd + 0.2, 0.3, 0.25, mul(trimCol, 0.85)); // stall riser
    }
    if (plan.awning) {
      const ac = (b + (plan.groundStyle | 0)) % 2 === 0 ? rgb(plan.accent) : rgb(0xf1f1ee);
      trim.quad(P(u - wd / 2 - 0.05, FV + 0.05, y0 + 2.75), P(u + wd / 2 + 0.05, FV + 0.05, y0 + 2.75), P(u + wd / 2 + 0.05, FV + 1.2, y0 + 2.3), P(u - wd / 2 - 0.05, FV + 1.2, y0 + 2.3), ac, [l.x + fx * 9, l.y + 8, l.z + fz * 9], true);
    }
  };
  const balconyAt = (u: number, y0: number, b: number): void => {
    windowAt(u, y0, b + 3, 1);
    const bwid = bw - 0.35;
    const acc = rgb(plan.accent);
    box(u, y0 + 0.08, FV + 0.7, bwid, 0.16, 1.4, mul(trimCol, 0.9));
    if (detail === 0) {
      box(u, y0 + 0.6, FV + 1.35, bwid, 0.9, 0.08, acc);
      return;
    }
    const style = plan.balconyStyle;
    if (style === 0) {
      box(u, y0 + 0.65, FV + 1.36, bwid, 0.95, 0.1, acc);
      for (const s of [-1, 1]) box(u + (s * (bwid - 0.1)) / 2, y0 + 0.65, FV + 0.72, 0.1, 0.95, 1.3, acc);
    } else if (style === 1) {
      box(u, y0 + 1.1, FV + 1.36, bwid, 0.08, 0.08, acc);
      const n = Math.max(3, Math.round(bwid / 0.28));
      for (let k = 0; k <= n; k++) box(u - bwid / 2 + (bwid * k) / n, y0 + 0.62, FV + 1.36, 0.05, 0.9, 0.05, acc);
      for (const s of [-1, 1]) box(u + (s * bwid) / 2, y0 + 0.62, FV + 0.72, 0.05, 0.9, 1.3, acc);
    } else {
      box(u, y0 + 1.12, FV + 1.36, bwid, 0.08, 0.08, mul(acc, 0.8));
      box(u, y0 + 0.62, FV + 1.36, bwid - 0.05, 0.85, 0.03, rgb(0x5d8fb5));
    }
  };

  // ground floor
  plan.ground.forEach((part, b) => {
    const u = ub(b);
    if (part === 'door') doorAt(u, l.y);
    else if (part === 'shop') shopAt(u, l.y, b);
    else windowAt(u, l.y, b + 11, plan.windowStyle);
  });
  // shop sign across the whole frontage
  if (!plan.house && plan.ground.includes('shop')) {
    // the sign is lit from inside: it comes on with the first shop lights
    const sg = rgb(plan.sign);
    const sq = P(0, 0, FV + 0.14);
    glass.glowNow = [sg[0] * 1.6 + 0.2, sg[1] * 1.6 + 0.2, sg[2] * 1.6 + 0.2, 0.12 + 0.1 * hash01(l.x, l.z)];
    glass.box(sq[0], l.y + 3.25, sq[2], l.psi, 0, l.w - 0.7, 0.72, 0.26, sg);
    glass.glowNow = GLOW_OFF;
  }
  // upper floors
  plan.upper.forEach((row, fi) => {
    const y0 = l.y + ground + fi * floorH;
    row.forEach((part, b) => {
      const u = ub(b);
      if (part === 'window') windowAt(u, y0, fi * 13 + b, plan.windowStyle);
      else if (part === 'balcony') balconyAt(u, y0, b + fi);
    });
    if (plan.cornice === 1) box(0, y0 - 0.06, FV + 0.1, l.w + 0.1, 0.16, 0.24, trimCol);
  });
  // corner pilasters and the top cornice
  if (detail >= 1) for (const s of [-1, 1]) box(s * (hw - 0.17), (l.y + top) / 2, FV + 0.07, 0.34, top - l.y, 0.14, trimCol);
  box(0, top - 0.06, FV + 0.14, l.w + 0.5, plan.cornice === 0 ? 0.14 : 0.3, 0.45, trimCol);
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
