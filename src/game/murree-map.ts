import { BOUNCE } from './arena';
import { planBuilding, type BuildingPlan } from './building-kit';
import { rng } from './test-road';
import { C_START_S, FINISH_RUNOUT, murreeLayout, resample, splineSamples, type PathDef } from './murree-layout';
import type { VehicleState } from './vehicle';

/**
 * MURREE: pure data and maths for the hill-station map. Roads, elevation, terrain height, collision and the placement of
 * trees, buildings, rocks and signs live here (no Three.js), so rendering, collision and tests all read the same numbers.
 *
 * World: +z forward at heading 0, +y up, left of the heading is +x. Heading psi grows to the left; forward = (sin psi, cos psi),
 * left = (cos psi, -sin psi).
 *
 * The vehicle model is planar: it never reads ground height. Elevation is therefore carried by the road surface (the renderer lifts
 * the car and camera to `groundAt().height`) and the drivable corridor is defined in the x/z plane. The visual road and the collision
 * corridor are generated from the same centreline samples, so they cannot disagree.
 */

export type AreaId = 'approach' | 'town' | 'forest' | 'viewpoint';
export const AREAS: readonly AreaId[] = ['approach', 'town', 'forest', 'viewpoint'];
export const AREA_NAMES: Record<AreaId, string> = {
  approach: 'Mountain Approach',
  town: 'Murree Town',
  forest: 'Forest Mountain Roads',
  viewpoint: 'Mountain Viewpoint',
};

/** Distance between centreline samples, metres (the actual step per command is a little smaller so commands end exactly). */
export const STEP = 3;
/** Cell size of the spatial index. Must exceed the widest terrain blend so a 3x3 lookup always covers it. */
export const CELL = 80;
/** Steepest allowed road grade (rise over run). */
export const MAX_GRADE = 0.09;
/** Flat strip beyond the asphalt: gravel or kerb apron outside the town, paved footway in town. */
export const SHOULDER = 1.5;
export const TOWN_SHOULDER = 3;
/** Bridge parapets and tunnel walls stand closer to the asphalt than a roadside barrier. */
export const BRIDGE_SHOULDER = 0.7;
export const TUNNEL_SHOULDER = 0.9;
/** Clear height of a tunnel above the road at the crown, and how far the hill stands above the road over it. */
export const TUNNEL_HEIGHT = 8.6;
export const TUNNEL_HILL = 12.5;
export const BRIDGE_DEPTH = 14;
/** Flat building terrace behind the footway in town. */
export const TOWN_PLATEAU = 16;
/** Rivers: half the water width, and how steeply the valley walls rise from the water. */
/** Station platform height above the ground and minimum cable clearance. */
const LIFT_STATION = 9;
const LIFT_CLEAR = 12;
export const RIVER_HALF = 7;
export const RIVER_SLOPE = 0.5;
/** How far below the bridge deck the river bed lies. */
export const RIVER_BELOW_DECK = 28;
/** Spawn: on the approach road facing along it. */
/** Collision radius against the road corridor (barriers, walls, kerbs): about the car's half width plus a little for its corners. */
export const CORRIDOR_CAR_RADIUS = 1.4;
/** Roads whose surfaces differ in height by more than this are on different levels (flyover over a road) and never share a projection. */
export const LAYER_SEPARATION = 3.5;
export const MURREE_SPAWN = { x: 0, z: 0, psi: -Math.PI / 2 } as const;

type Cmd = { t: 'S'; len: number; g?: number; area?: AreaId } | { t: 'T'; deg: number; r: number; g?: number; area?: AreaId };
type Kind = 'main' | 'street' | 'lane' | 'view' | 'pad';

interface RoadSpec {
  id: string;
  kind: Kind;
  /** [s, width] keys, linear between keys. */
  widths: Array<[number, number]>;
  start: { x: number; z: number; y: number; psi: number } | { parent: string; s: number; side: 1 | -1 | 0 };
  g0?: number;
  area: AreaId;
  cmds: Cmd[];
  /** True if the far end joins another road or area (no end barrier is drawn). */
  endOpen?: boolean;
  /** Bridge decks and tunnels, as distance ranges along the road. */
  zones?: Zone[];
  /** Roads laid out from a control path (see murree-layout) instead of turtle commands. */
  path?: PathDef;
}

export type ZoneKind = 'bridge' | 'tunnel' | 'flyover';
export interface Zone {
  kind: ZoneKind;
  s0: number;
  s1: number;
}

const S = (len: number, g?: number, area?: AreaId): Cmd => ({ t: 'S', len, g, area });

/**
 * The road network, from the owner's sketch (see murree-layout.ts): a lead-in from the start, a fork into Route A (hill road with two
 * tunnels) and Route B (valley road with two bridges), both rejoining at the finish, then a short run-out. Every road is generated from a
 * smooth control path, so all of them are tangent-continuous with gradually changing curvature.
 */
const LAYOUT = murreeLayout();
const SPECS: RoadSpec[] = [
  { id: 'start', kind: 'main', widths: LAYOUT.lead.widths, start: { x: 0, z: 0, y: 0, psi: 0 }, area: 'approach', cmds: [], path: LAYOUT.lead },
  { id: 'route-a', kind: 'main', widths: LAYOUT.a.widths, start: { parent: 'start', s: -1, side: 0 }, area: 'forest', cmds: [], endOpen: true, path: LAYOUT.a },
  { id: 'route-b', kind: 'main', widths: LAYOUT.b.widths, start: { parent: 'start', s: -1, side: 0 }, area: 'town', cmds: [], endOpen: true, path: LAYOUT.b },
  { id: 'finish-road', kind: 'main', widths: LAYOUT.tail.widths, start: { parent: 'route-b', s: -1, side: 0 }, area: 'approach', cmds: [], path: LAYOUT.tail },
  { id: 'route-c', kind: 'main', widths: LAYOUT.c.widths, start: { parent: 'start', s: C_START_S, side: -1 }, area: 'forest', cmds: [], endOpen: true, path: LAYOUT.c },
  {
    id: 'finish-run',
    kind: 'pad',
    widths: [[0, 23], [30, 44]],
    start: { parent: 'finish-road', s: -1, side: 0 },
    area: 'viewpoint',
    cmds: [S(FINISH_RUNOUT, 0)],
  },
];

export interface RoadPoint {
  x: number;
  z: number;
  y: number;
  psi: number;
  /** Distance along the road from its first sample. */
  s: number;
  /** Half width of the asphalt. */
  hw: number;
  /** Width of the flat strip outside the asphalt. */
  sh: number;
  /** Extra flat terrace outside the shoulder (town). */
  plat: number;
  area: AreaId;
  /** Signed curvature, 1/m (left positive). */
  k: number;
  /** Grade (dy/ds). */
  g: number;
  /** 0 open road, 1 bridge deck, 2 tunnel, 3 flyover deck. */
  zone: 0 | 1 | 2 | 3;
}

export interface Road {
  readonly id: string;
  readonly index: number;
  readonly kind: Kind;
  readonly pts: RoadPoint[];
  readonly length: number;
  readonly parent: { road: string; s: number; side: number } | null;
  readonly startOpen: boolean;
  readonly endOpen: boolean;
  readonly zones: readonly Zone[];
}

export interface RiverPoint {
  x: number;
  z: number;
  /** Height of the river bed (the water surface sits a little above it). */
  bed: number;
}

export interface Proj {
  road: number;
  /** Global sample index of the segment start. */
  k: number;
  t: number;
  px: number;
  pz: number;
  py: number;
  dist: number;
  /** Signed lateral offset, left positive. */
  lat: number;
  limit: number;
  /** dist - limit. Negative = inside the drivable corridor. */
  excess: number;
  psi: number;
  grade: number;
  s: number;
  hw: number;
}

export const newProj = (): Proj => ({ road: -1, k: -1, t: 0, px: 0, pz: 0, py: 0, dist: Infinity, lat: 0, limit: 0, excess: Infinity, psi: 0, grade: 0, s: 0, hw: 0 });

const smooth = (a: number): number => {
  const t = a < 0 ? 0 : a > 1 ? 1 : a;
  return t * t * (3 - 2 * t);
};

function interpKeys(keys: Array<[number, number]>, s: number): number {
  if (s <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    if (s <= keys[i][0]) {
      const [s0, v0] = keys[i - 1];
      const [s1, v1] = keys[i];
      return v0 + ((v1 - v0) * (s - s0)) / (s1 - s0);
    }
  }
  return keys[keys.length - 1][1];
}

/** Integrate one road from its commands: heading from a curvature profile with clothoid ramps, height from a continuous grade profile. */
function generate(spec: RoadSpec, index: number, roads: Road[]): Road {
  if (spec.path) return generatePath(spec, spec.path, index, roads);
  let parent: Road['parent'] = null;
  let x: number;
  let z: number;
  let y: number;
  let psi: number;
  if ('parent' in spec.start) {
    const p = roads.find((r) => r.id === (spec.start as { parent: string }).parent);
    if (!p) throw new Error(`road ${spec.id}: unknown parent`);
    const st = spec.start;
    const s = st.s < 0 ? p.length : st.s;
    const a = pointAt(p, s);
    x = a.x;
    z = a.z;
    y = a.y;
    psi = a.psi;
    if (st.side !== 0) {
      const off = a.hw + 0.05;
      x += st.side * Math.cos(a.psi) * off;
      z -= st.side * Math.sin(a.psi) * off;
      psi = a.psi + (st.side * Math.PI) / 2;
    }
    parent = { road: p.id, s, side: st.side };
  } else {
    ({ x, z, y, psi } = spec.start);
  }
  const pts: RoadPoint[] = [];
  let s = 0;
  let g = spec.g0 ?? 0;
  let area = spec.area;
  const zones = spec.zones ?? [];
  const push = (k: number, gr: number): void => {
    const zk = zones.find((q) => s >= q.s0 - 1e-6 && s <= q.s1 + 1e-6);
    const zone = zk ? (zk.kind === 'bridge' ? 1 : 2) : 0;
    const sh = zone === 1 ? BRIDGE_SHOULDER : zone === 2 ? TUNNEL_SHOULDER : area === 'town' ? TOWN_SHOULDER : SHOULDER;
    pts.push({ x, z, y, psi, s, hw: interpKeys(spec.widths, s) / 2, sh, plat: zone === 0 && area === 'town' ? TOWN_PLATEAU : 0, area, k, g: gr, zone: zone as 0 | 1 | 2 | 3 });
  };
  push(0, g);
  for (const c of spec.cmds) {
    if (c.area) area = c.area;
    const g1 = c.g ?? g;
    let len: number;
    let curv: (u: number) => number;
    if (c.t === 'S') {
      len = c.len;
      curv = () => 0;
    } else {
      const ang = (Math.abs(c.deg) * Math.PI) / 180;
      const sign = c.deg < 0 ? -1 : 1;
      const ramp = Math.min(24, (c.r * ang) / 2);
      const arc = c.r * ang - ramp;
      len = arc + ramp;
      const kmax = sign / c.r;
      curv = (u) => (u < ramp ? (kmax * u) / ramp : u > len - ramp ? (kmax * (len - u)) / ramp : kmax);
      // total heading change = kmax * (arc + ramp) = sign * ang
    }
    // A clothoid ramp pair adds `ramp` of length; the arc part carries the rest. Heading change = integral of curvature.
    const n = Math.max(1, Math.ceil(len / STEP));
    const ds = len / n;
    const gStart = g;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) * ds;
      const k = c.t === 'S' ? 0 : curv(u);
      const gm = gStart + ((g1 - gStart) * (i + 0.5)) / n;
      const mid = psi + (k * ds) / 2;
      x += Math.sin(mid) * ds;
      z += Math.cos(mid) * ds;
      y += gm * ds;
      psi += k * ds;
      s += ds;
      push(k, gStart + ((g1 - gStart) * (i + 1)) / n);
    }
    g = g1;
  }
  // first point's grade and curvature mirror its neighbour so consumers can read them directly
  if (pts.length > 1) {
    pts[0].k = pts[1].k * 0.5;
    pts[0].g = spec.g0 ?? 0;
  }
  return { id: spec.id, index, kind: spec.kind, pts, length: s, parent, startOpen: parent !== null, endOpen: spec.endOpen === true, zones };
}

/** Monotone cubic (zero slope at both ends) through [u, y] keys. */
function elevation(keys: Array<[number, number]>, u: number): number {
  const n = keys.length;
  if (u <= keys[0][0]) return keys[0][1];
  if (u >= keys[n - 1][0]) return keys[n - 1][1];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) d.push((keys[i + 1][1] - keys[i][1]) / (keys[i + 1][0] - keys[i][0]));
  const m: number[] = new Array(n).fill(0);
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]);
  let i = 0;
  while (u > keys[i + 1][0]) i++;
  const h = keys[i + 1][0] - keys[i][0];
  const t = (u - keys[i][0]) / h;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * keys[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * keys[i + 1][1] + (t3 - t2) * h * m[i + 1];
}

/** Deck clearance over the road below (m, road surface to underside of the deck is this minus the slab). */
export const FLYOVER_CLEARANCE = 8;
/** Extra deck kept level beyond the crossing on each side (m). */
export const FLYOVER_MARGIN = 28;
/** Length (m) over which the embankment at each end of a flyover eases down to the ground under the deck. */
export const FLYOVER_TAPER = 120;

/**
 * Raise a road over every crossing of the roads in `def.over`: the deck is held level (flat above the crossed road) for the crossing
 * plus a margin and then eased back to the road's own profile over a long ramp, so no grade is steep. Edits `y` in place and returns
 * the flyover zones (distance ranges along the new road).
 */
function flyovers(def: PathDef, roads: Road[], xz: ReadonlyArray<readonly [number, number]>, y: number[], ds: number, widths: Array<[number, number]>): Zone[] {
  const over = roads.filter((r) => def.over?.includes(r.id));
  const grid = new Map<number, RoadPoint[]>();
  const key = (cx: number, cz: number): number => cx * 4096 + cz;
  for (const r of over) for (const q of r.pts) {
    const k = key(Math.floor(q.x / CELL), Math.floor(q.z / CELL));
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(q);
  }
  const n = xz.length;
  const need: number[] = new Array(n).fill(-Infinity);
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(xz[i][0] / CELL);
    const cz = Math.floor(xz[i][1] / CELL);
    const hw = interpKeys(widths, i * ds) / 2 + BRIDGE_SHOULDER;
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) {
      const l = grid.get(key(a, b));
      if (!l) continue;
      for (const q of l) {
        if (Math.hypot(q.x - xz[i][0], q.z - xz[i][1]) < hw + q.hw + q.sh + 4) need[i] = Math.max(need[i], q.y + FLYOVER_CLEARANCE + 1.2);
      }
    }
  }
  // crossings: runs of flagged samples, merged when close
  const runs: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) {
    if (need[i] === -Infinity) continue;
    const last = runs[runs.length - 1];
    if (last && i - last[1] < 40) last[1] = i;
    else runs.push([i, i]);
  }
  const pad = Math.ceil(FLYOVER_MARGIN / ds);
  const spans = runs.map(([a, b]) => {
    let bump = 0;
    for (let i = a; i <= b; i++) if (need[i] > -Infinity) bump = Math.max(bump, need[i] - y[i]);
    return { i0: Math.max(0, a - pad), i1: Math.min(n - 1, b + pad), bump };
  });
  const out: Zone[] = [];
  const base = y.slice();
  for (const sp of spans) {
    const ramp = Math.min(650, Math.max(300, 50 * sp.bump));
    for (let i = 0; i < n; i++) {
      const d = i < sp.i0 ? (sp.i0 - i) * ds : i > sp.i1 ? (i - sp.i1) * ds : 0;
      if (d >= ramp) continue;
      y[i] = Math.max(y[i], base[i] + sp.bump * (1 - smooth(d / ramp)));
    }
    out.push({ kind: 'flyover', s0: Math.round(sp.i0 * ds), s1: Math.round(sp.i1 * ds) });
  }
  return out;
}

function generatePath(spec: RoadSpec, def: PathDef, index: number, roads: Road[]): Road {
  let parent: Road['parent'] = null;
  if ('parent' in spec.start) {
    const p = roads.find((r) => r.id === (spec.start as { parent: string }).parent);
    if (!p) throw new Error(`road ${spec.id}: unknown parent`);
    const st = spec.start as { parent: string; s: number; side: number };
    parent = st.side !== 0 ? { road: p.id, s: st.s, side: st.side } : { road: p.id, s: p.length, side: 0 };
  }
  const { pts: xz, length } = resample(splineSamples(def.ctrl, STEP), STEP);
  const n = xz.length;
  const ds = length / (n - 1);
  // headings from the tangent, unwrapped; curvature from their change
  const psi: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = xz[Math.max(0, i - 1)];
    const b = xz[Math.min(n - 1, i + 1)];
    let h = Math.atan2(b[0] - a[0], b[1] - a[1]);
    if (i > 0) while (h - psi[i - 1] > Math.PI) h -= 2 * Math.PI;
    if (i > 0) while (h - psi[i - 1] < -Math.PI) h += 2 * Math.PI;
    psi.push(h);
  }
  const zones: Zone[] = def.zones.map((z) => {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(xz[i][0] - z.at[0], xz[i][1] - z.at[1]);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    const sc = best * ds;
    return { kind: z.kind, s0: Math.round(sc - z.length / 2), s1: Math.round(sc + z.length / 2) };
  });
  const y: number[] = [];
  for (let i = 0; i < n; i++) y.push(elevation(def.elev, (i * ds) / length));
  if (def.over) zones.push(...flyovers(def, roads, xz, y, ds, spec.widths));
  const pts: RoadPoint[] = [];
  for (let i = 0; i < n; i++) {
    const s = i * ds;
    const zk = zones.find((q) => s >= q.s0 - 1e-6 && s <= q.s1 + 1e-6);
    const zone = zk ? (zk.kind === 'bridge' ? 1 : zk.kind === 'tunnel' ? 2 : 3) : 0;
    let area: AreaId = def.areas[0][1];
    for (const [from, a] of def.areas) if (s >= from) area = a;
    const sh = zone === 1 || zone === 3 ? BRIDGE_SHOULDER : zone === 2 ? TUNNEL_SHOULDER : area === 'town' ? TOWN_SHOULDER : SHOULDER;
    const ip = Math.max(0, i - 2);
    const in2 = Math.min(n - 1, i + 2);
    const k = (psi[in2] - psi[ip]) / ((in2 - ip) * ds);
    const g = (y[in2] - y[ip]) / ((in2 - ip) * ds);
    pts.push({ x: xz[i][0], z: xz[i][1], y: y[i], psi: psi[i], s, hw: interpKeys(spec.widths, s) / 2, sh, plat: zone === 0 && area === 'town' ? TOWN_PLATEAU : 0, area, k, g, zone: zone as 0 | 1 | 2 | 3 });
  }
  return { id: spec.id, index, kind: spec.kind, pts, length, parent, startOpen: parent !== null, endOpen: spec.endOpen === true, zones };
}

/** Point on a road at distance s along it (linear between samples). */
export function pointAt(r: Road, s: number): RoadPoint {
  const p = r.pts;
  if (s <= 0) return { ...p[0] };
  if (s >= r.length) return { ...p[p.length - 1] };
  let lo = 0;
  let hi = p.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (p[m].s <= s) lo = m;
    else hi = m;
  }
  const a = p[lo];
  const b = p[hi];
  const t = (s - a.s) / (b.s - a.s);
  const l = (u: number, v: number): number => u + (v - u) * t;
  return { x: l(a.x, b.x), z: l(a.z, b.z), y: l(a.y, b.y), psi: l(a.psi, b.psi), s, hw: l(a.hw, b.hw), sh: a.sh, plat: a.plat, area: a.area, k: l(a.k, b.k), g: l(a.g, b.g), zone: a.zone };
}

/** Where the flare at a junction widens the first metres of a side road (a rounded corner in practice). */
export const FLARE_LEN = 9;
export const FLARE_EXTRA = 3.2;

/* ---------------------------------------------------------------------------------------------------------------- noise */
function h2(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = h2(ix, iz);
  const b = h2(ix + 1, iz);
  const c = h2(ix, iz + 1);
  const d = h2(ix + 1, iz + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x: number, z: number): number {
  return (vnoise(x, z) * 0.5 + vnoise(x * 2.03 + 11, z * 2.03 + 17) * 0.25 + vnoise(x * 4.1 + 5, z * 4.1 - 3) * 0.125 + vnoise(x * 8.3, z * 8.3 + 9) * 0.0625) / 0.9375;
}

/* -------------------------------------------------------------------------------------------------------------- network */
export interface Lot {
  x: number;
  z: number;
  /** Direction the front faces (towards the road), radians as a heading. */
  psi: number;
  w: number;
  d: number;
  floors: number;
  /** Road height at the frontage. */
  y: number;
  roof: 0 | 1 | 2 | 3;
  roofColour: number;
  wallColour: number;
  balconyColour: number;
  signColour: number;
  hasBalcony: boolean;
  roadId: string;
  side: number;
  /** The modular parts this building is made of (see building-kit). */
  plan: BuildingPlan;
}

export interface Sign {
  x: number;
  z: number;
  y: number;
  /** Heading the sign faces (towards oncoming traffic). */
  psi: number;
  kind: 'hairpin' | 'bend' | 'speed' | 'steep' | 'chevron-left' | 'chevron-right';
}

export interface Boulder {
  x: number;
  z: number;
  y: number;
  r: number;
  sy: number;
  rot: number;
}

export interface TreeSpec {
  x: number;
  y: number;
  z: number;
  scale: number;
  tone: number;
  kind: 'pine' | 'broad';
}

export interface Hazard {
  roadId: string;
  s: number;
}


class Network {
  readonly roads: Road[] = [];
  readonly samples: Array<{ x: number; z: number; road: number; i: number }> = [];
  /** Global index of the first sample of each road. */
  readonly base: number[] = [];
  private cells = new Map<number, number[]>();
  /** Coarse nodes (every ~45 m) used for the regional height trend. */
  private nodes: Array<{ x: number; z: number; y: number }> = [];
  private dips: Array<{ x: number; z: number; amp: number; r: number }> = [];
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly lots: Lot[];
  private lotCells = new Map<number, number[]>();
  readonly signs: Sign[];
  readonly boulders: Boulder[];
  readonly tower: { x: number; z: number; y: number } | null;
  readonly padCentre: { x: number; z: number; y: number; psi: number };
  readonly houses: Lot[];
  readonly rivers: RiverPoint[][] = [];
  readonly lift: { x0: number; z0: number; y0: number; x1: number; z1: number; y1: number; towers: Array<{ x: number; z: number; ground: number; top: number }> };

  constructor() {
    SPECS.forEach((sp, i) => this.roads.push(generate(sp, i, this.roads)));
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const r of this.roads) {
      this.base.push(this.samples.length);
      r.pts.forEach((p, i) => {
        this.samples.push({ x: p.x, z: p.z, road: r.index, i });
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
        const key = this.cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
        let c = this.cells.get(key);
        if (!c) this.cells.set(key, (c = []));
        c.push(this.samples.length - 1);
        if (i % 30 === 0 && p.zone !== 3) this.nodes.push({ x: p.x, z: p.z, y: p.y });
      });
    }
    this.buildTaper();
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
    // valleys and ridges placed relative to the roads: a few broad hollows and knolls beside the two routes, and a hill over each tunnel
    const finish = this.roads.find((r) => r.id === 'finish-run') as Road;
    const vp = finish.pts[finish.pts.length - 1];
    this.padCentre = { x: vp.x, z: vp.z, y: vp.y, psi: vp.psi };
    const dr = rng(0xd1d1);
    for (const road of this.roads) {
      if (road.kind === 'pad') continue;
      for (let s = 600; s < road.length - 400; s += 650 + dr() * 300) {
        const p = pointAt(road, s);
        if (p.zone !== 0) continue;
        const side = dr() < 0.5 ? 1 : -1;
        const off = 130 + dr() * 60;
        const valley = dr() < 0.65;
        this.dips.push({ x: p.x + Math.cos(p.psi) * off * side, z: p.z - Math.sin(p.psi) * off * side, amp: valley ? -(35 + dr() * 25) : 25 + dr() * 15, r: 80 + dr() * 40 });
      }
      for (const q of road.zones) {
        if (q.kind !== 'tunnel') continue;
        const m = pointAt(road, (q.s0 + q.s1) / 2);
        this.dips.push({ x: m.x, z: m.z, amp: 26, r: (q.s1 - q.s0) / 2 + 55 });
      }
    }
    // rivers: resampled sketch polylines. The bed follows the land (a set depth below it), is smoothed, and is pinned a set depth below
    // the deck under each bridge.
    for (const poly of LAYOUT.rivers) {
      const ptsR = resample(splineSamples(poly, 40), 20).pts;
      let cross = 0;
      let crossDeck = 0;
      let bestD = Infinity;
      for (const road of this.roads) for (const q of road.zones) {
        if (q.kind !== 'bridge') continue;
        const m = pointAt(road, (q.s0 + q.s1) / 2);
        ptsR.forEach((pp, i) => {
          const d = Math.hypot(pp[0] - m.x, pp[1] - m.z);
          if (d < bestD) {
            bestD = d;
            cross = i;
            crossDeck = m.y;
          }
        });
      }
      let bed = ptsR.map((pp) => this.terrainNoise(pp[0], pp[1]) - 14);
      for (let pass = 0; pass < 4; pass++) bed = bed.map((_, i) => {
        let sum = 0;
        let cnt = 0;
        for (let j = Math.max(0, i - 8); j <= Math.min(bed.length - 1, i + 8); j++) {
          sum += bed[j];
          cnt++;
        }
        return sum / cnt;
      });
      const crossBed = crossDeck - RIVER_BELOW_DECK;
      this.rivers.push(
        ptsR.map((pp, i) => {
          if (i > cross) return { x: pp[0], z: pp[1], bed: crossBed - (i - cross) * 20 * 0.012 };
          const pin = smooth(1 - ((cross - i) * 20) / 600);
          return { x: pp[0], z: pp[1], bed: Math.min(bed[i] * (1 - pin) + crossBed * pin, this.terrainNoise(pp[0], pp[1]) - 3) };
        }),
      );
    }
    // both rivers spring from one apex: give them the same bed there and blend into their own profile
    if (this.rivers.length > 1) {
      const src = Math.min(...this.rivers.map((r) => r[0].bed));
      for (const r of this.rivers) {
        for (let i = 0; i < Math.min(12, r.length); i++) r[i].bed = Math.min(r[i].bed, src + (r[i].bed - src) * (i / 12));
      }
    }
    this.tower = null;
    this.lift = this.buildLift();
    this.lots = [];
    this.houses = [];
    this.signs = [];
    this.boulders = [];
    this.generateLots();
    this.generateHouses();
    this.generateSigns();
    this.generateBoulders();
  }

  /** Height of the road the player is on. Lets the projection pick the right deck where a flyover crosses another road. NaN = none. */
  hintY = NaN;

  private cellKey(cx: number, cz: number): number {
    return cx * 4096 + cz;
  }

  /** Nearest road segment, written into `out`. Returns false when no road lies within a cell of the point. */
  project(x: number, z: number, out: Proj = newProj(), hintY = NaN): boolean {
    const layered = hintY === hintY;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = Infinity;
    let found = false;
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cz - 1; b <= cz + 1; b++) {
        const list = this.cells.get(this.cellKey(a, b));
        if (!list) continue;
        for (let n = 0; n < list.length; n++) {
          const k = list[n];
          const sm = this.samples[k];
          const road = this.roads[sm.road];
          const p0 = road.pts[sm.i];
          const p1 = sm.i + 1 < road.pts.length ? road.pts[sm.i + 1] : null;
          let t = 0;
          let px = p0.x;
          let pz = p0.z;
          if (p1) {
            const dx = p1.x - p0.x;
            const dz = p1.z - p0.z;
            t = ((x - p0.x) * dx + (z - p0.z) * dz) / (dx * dx + dz * dz);
            t = t < 0 ? 0 : t > 1 ? 1 : t;
            px = p0.x + dx * t;
            pz = p0.z + dz * t;
          }
          if (layered && Math.abs((p1 ? p0.y + (p1.y - p0.y) * t : p0.y) - hintY) > LAYER_SEPARATION) continue;
          const dist = Math.hypot(x - px, z - pz);
          const hw = p1 ? p0.hw + (p1.hw - p0.hw) * t : p0.hw;
          const hwe = hw + this.flare(road, p0.s + (p1 ? (p1.s - p0.s) * t : 0));
          const limit = hwe + p0.sh;
          const excess = dist - limit;
          if (excess < best) {
            best = excess;
            found = true;
            out.road = sm.road;
            out.k = k;
            out.t = t;
            out.px = px;
            out.pz = pz;
            out.dist = dist;
            out.limit = limit;
            out.excess = excess;
            out.hw = hwe;
            if (p1) {
              out.py = p0.y + (p1.y - p0.y) * t;
              out.psi = p0.psi + (p1.psi - p0.psi) * t;
              out.grade = p0.g + (p1.g - p0.g) * t;
              out.s = p0.s + (p1.s - p0.s) * t;
            } else {
              out.py = p0.y;
              out.psi = p0.psi;
              out.grade = p0.g;
              out.s = p0.s;
            }
          }
        }
      }
    }
    if (!found && layered) return this.project(x, z, out);
    if (found) out.lat = (x - out.px) * Math.cos(out.psi) - (z - out.pz) * Math.sin(out.psi);
    return found;
  }

  /** Extra half width at a junction mouth. */
  flare(road: Road, s: number): number {
    if (!road.parent || road.parent.side === 0 || s >= FLARE_LEN) return 0;
    const u = 1 - s / FLARE_LEN;
    return FLARE_EXTRA * u * u;
  }

  /** Smooth regional height trend plus hills, valleys and valley walls. Ignores the roads' exact heights. */
  private terrainNoise(x: number, z: number): number {
    let sw = 0;
    let sy = 0;
    let dn2 = Infinity;
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      const d2 = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d2 < dn2) dn2 = d2;
      const q = d2 + 1600;
      const w = 1 / (q * Math.sqrt(q));
      sw += w;
      sy += w * n.y;
    }
    const dn = Math.sqrt(dn2);
    let h = sy / sw + 0.3 * Math.min(dn, 260);
    h += (fbm(x * 0.006, z * 0.006) - 0.5) * 2 * 24 * smooth((dn - 20) / 100);
    h += (fbm(x * 0.031 + 40, z * 0.031 - 20) - 0.5) * 2 * 3.2 * smooth((dn - 10) / 50);
    for (const d of this.dips) {
      const q = ((x - d.x) * (x - d.x) + (z - d.z) * (z - d.z)) / (d.r * d.r);
      if (q < 9) h += d.amp * Math.exp(-q);
    }
    return h;
  }

  /** Chairlift between the two rivers: straight cable from the lower to the upper station, towers about every 90 m, always well clear of ground and road. */
  private buildLift(): MurreeNetwork['lift'] {
    const [a, b] = murreeLayout().lift;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const ux = (b[0] - a[0]) / len;
    const uz = (b[1] - a[1]) / len;
    const ground = (t: number): number => this.terrainHeight(a[0] + ux * len * t, a[1] + uz * len * t);
    const n = Math.max(2, Math.round(len / 90));
    // cable height at each support (0 and n are the stations): follows the ground at a safe height, never steeper than 0.5
    const top: number[] = [];
    for (let k = 0; k <= n; k++) top.push(ground(k / n) + (k === 0 || k === n ? LIFT_STATION : LIFT_CLEAR + 2));
    const at = (t: number): number => {
      const f = t * n;
      const k = Math.min(n - 1, Math.floor(f));
      return top[k] + (top[k + 1] - top[k]) * (f - k);
    };
    for (let it = 0; it < 60; it++) {
      let changed = false;
      for (let k = 0; k < n; k++) {
        let worst = Infinity;
        for (let q = 0; q <= 18; q++) {
          const t = (k + q / 18) / n;
          worst = Math.min(worst, at(t) - ground(t) - 3 * Math.sin((Math.PI * q) / 18));
        }
        if (worst < LIFT_CLEAR) {
          top[k] += LIFT_CLEAR - worst;
          top[k + 1] += LIFT_CLEAR - worst;
          changed = true;
        }
      }
      for (let k = 0; k < n; k++) {
        const maxStep = 0.5 * (len / n);
        if (top[k + 1] - top[k] > maxStep) { top[k] = top[k + 1] - maxStep; changed = true; }
        if (top[k] - top[k + 1] > maxStep) { top[k + 1] = top[k] - maxStep; changed = true; }
      }
      if (!changed) break;
    }
    const y0 = top[0];
    const y1 = top[n];
    const towers: Array<{ x: number; z: number; ground: number; top: number }> = [];
    for (let k = 1; k < n; k++) {
      const t = k / n;
      towers.push({ x: a[0] + ux * len * t, z: a[1] + uz * len * t, ground: ground(t), top: top[k] });
    }
    return { x0: a[0], z0: a[1], y0, x1: b[0], z1: b[1], y1, towers };
  }

  /** Cut the river valley into the ground height h. w is how strongly the valley applies (0 on a road terrace). */
  private riverCarve(h: number, x: number, z: number, w: number, underBridge: boolean, yRoad: number): number {
    if (!this.rivers.length || w <= 0) return h;
    const rv = this.nearRiver(x, z);
    if (!rv || rv.d >= 140) return h;
    let valley = rv.bed + Math.max(0, rv.d - RIVER_HALF) * RIVER_SLOPE;
    if (underBridge) valley = Math.min(valley, yRoad - 4);
    return h * (1 - w) + Math.min(h, valley) * w;
  }

  /** Nearest river centreline point: distance and bed height. */
  nearRiver(x: number, z: number): { d: number; bed: number } | null {
    let best = Infinity;
    let bed = 0;
    for (const rv of this.rivers) {
      for (let i = 0; i + 1 < rv.length; i++) {
        const a = rv[i];
        const b = rv[i + 1];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        let t = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t));
        if (d < best) {
          best = d;
          bed = a.bed + (b.bed - a.bed) * t;
        }
      }
    }
    return best === Infinity ? null : { d: best, bed };
  }

  /** Height of the ground at any point: road level on and beside the roads, blending into the hills. Also the height trees and buildings stand on. */
  terrainHeight(x: number, z: number): number {
    const noise = this.terrainNoise(x, z);
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let dmin = Infinity;
    let near: RoadPoint | null = null;
    let nearRoad = 0;
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cz - 1; b <= cz + 1; b++) {
        const list = this.cells.get(this.cellKey(a, b));
        if (!list) continue;
        for (let n = 0; n < list.length; n++) {
          const sm = this.samples[list[n]];
          if (this.roads[sm.road].pts[sm.i].zone === 3) continue;
          const d = Math.hypot(sm.x - x, sm.z - z);
          if (d < dmin) {
            dmin = d;
            nearRoad = sm.road;
            near = this.roads[sm.road].pts[sm.i];
          }
        }
      }
    }
    if (!near) return this.riverCarve(noise, x, z, 1, false, 0);
    // average the road height over the samples about as close as the nearest one: smooth where two road legs are equally near
    let sw = 0;
    let sy = 0;
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cz - 1; b <= cz + 1; b++) {
        const list = this.cells.get(this.cellKey(a, b));
        if (!list) continue;
        for (let n = 0; n < list.length; n++) {
          const sm = this.samples[list[n]];
          if (this.roads[sm.road].pts[sm.i].zone === 3) continue;
          const d = Math.hypot(sm.x - x, sm.z - z);
          const w = 1 - (d - dmin) / 6;
          if (w > 0) {
            const wt = w * w;
            sw += wt;
            sy += wt * this.roads[sm.road].pts[sm.i].y;
          }
        }
      }
    }
    const yRoad = sy / sw;
    const flat = near.hw + this.flare(this.roads[nearRoad], near.s) + near.sh + near.plat + 1.5;
    const width = Math.min(56, 10 + 2.2 * Math.abs(noise - yRoad));
    const t = smooth((dmin - flat) / width);
    let h = yRoad * (1 - t) + noise * t;
    const zr = this.roads[nearRoad];
    let underBridge = false;
    if (zr.zones.length) {
      // continuous distance along the road at this point
      const sc = near.s + (x - near.x) * Math.sin(near.psi) + (z - near.z) * Math.cos(near.psi);
      for (const q of zr.zones) {
        if (sc < q.s0 || sc > q.s1) continue;
        if (q.kind === 'tunnel') h = Math.max(h, yRoad + TUNNEL_HILL * (1 - smooth((dmin - 13) / 26)));
        else if (q.kind === 'bridge') underBridge = dmin < 60;
      }
    }
    // under the first and last stretch of a flyover the embankment runs on and eases down to the ground below, instead of dropping off a cliff
    h = this.flyoverTaper(h, x, z, smooth((dmin - flat) / width));
    // the road terrace stays put except under a bridge, where the valley opens up beneath the deck
    h = this.riverCarve(h, x, z, underBridge ? 1 : smooth((dmin - flat - 4) / 18), underBridge, yRoad);
    return h;
  }

  /** Flyover deck samples near each end of a deck, in cells, for the embankment taper. */
  private taper = new Map<number, Array<{ x: number; z: number; y: number; w: number; half: number }>>();

  private buildTaper(): void {
    for (const r of this.roads) {
      for (const z of r.zones) {
        if (z.kind !== 'flyover') continue;
        for (const p of r.pts) {
          if (p.s < z.s0 || p.s > z.s1) continue;
          const inside = Math.min(p.s - z.s0, z.s1 - p.s);
          if (inside >= FLYOVER_TAPER) continue;
          const k = this.cellKey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
          let l = this.taper.get(k);
          if (!l) this.taper.set(k, (l = []));
          l.push({ x: p.x, z: p.z, y: p.y, w: 1 - smooth(inside / FLYOVER_TAPER), half: p.hw + p.sh });
        }
      }
    }
  }

  private flyoverTaper(h: number, x: number, z: number, far: number): number {
    if (this.taper.size === 0) return h;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    let best = 0;
    let by = 0;
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cz - 1; b <= cz + 1; b++) {
      const l = this.taper.get(this.cellKey(a, b));
      if (!l) continue;
      for (const q of l) {
        const d = Math.hypot(q.x - x, q.z - z);
        const w = q.w * (1 - smooth((d - q.half - 2) / 28));
        if (w > best) {
          best = w;
          by = q.y;
        }
      }
    }
    const w = best * far;
    return w > 0 ? h * (1 - w) + by * w : h;
  }

  /**
   * Move a terrain mesh vertex sideways along the road so that columns of vertices lie just either side of each bridge and tunnel end.
   * The step in the ground there is then exactly under the abutment or portal wall instead of somewhere inside a grid cell.
   */
  snap(x: number, z: number, cell: number): [number, number] {
    const p = this.tmp;
    if (!this.project(x, z, p)) return [x, z];
    const road = this.roads[p.road];
    if (!road.zones.length || Math.abs(p.lat) > 45) return [x, z];
    for (const q of road.zones) {
      for (const e of [q.s0, q.s1]) {
        const ds = p.s - e;
        if (Math.abs(ds) < cell * 0.75) {
          const d = e + (ds < 0 ? -0.25 : 0.25) - p.s;
          return [x + Math.sin(p.psi) * d, z + Math.cos(p.psi) * d];
        }
      }
    }
    return [x, z];
  }

  /** How far the road edge sits below the terrain mesh: a shallow ditch beside the shoulder keeps the mesh under the road. */
  ditch(x: number, z: number): number {
    const p = this.tmp;
    if (!this.project(x, z, p)) return 0;
    const e = p.excess;
    return 0.4 * (1 - smooth((e - 2.5) / 4));
  }
  private tmp = newProj();

  /** Is a point inside the drivable corridor of any road (grown by `margin`)? */
  inside(x: number, z: number, margin = 0): boolean {
    return this.project(x, z, this.tmp) && this.tmp.excess <= margin;
  }

  /** Distance from a point to the nearest drivable corridor edge (negative inside). */
  excessAt(x: number, z: number, y = NaN): number {
    return this.project(x, z, this.tmp, y) ? this.tmp.excess : Infinity;
  }

  /* --------------------------------------------------------------------------------------------- buildings and props */
  private lotCorners(l: Lot): Array<[number, number]> {
    // l.psi: heading the FRONT faces. along-frontage axis is perpendicular to it.
    const fx = Math.sin(l.psi);
    const fz = Math.cos(l.psi);
    const ax = Math.cos(l.psi);
    const az = -Math.sin(l.psi);
    const out: Array<[number, number]> = [];
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 1], [0, -1], [0, 0]] as const) {
      out.push([l.x + ax * (u * l.w) / 2 + fx * (v * l.d) / 2, l.z + az * (u * l.w) / 2 + fz * (v * l.d) / 2]);
    }
    return out;
  }

  private generateLots(): void {
    for (const road of this.roads) {
      const r = rng(0x4d55 + road.index * 7919);
      for (const side of [1, -1] as const) {
        let s = 0;
        let prevPlan: BuildingPlan | null = null;
        while (s < road.length) {
          const p0 = pointAt(road, s);
          if (p0.area !== 'town' || s < 10) {
            s += 6;
            continue;
          }
          const w = 8 + r() * 7;
          const mid = pointAt(road, s + w / 2);
          if (mid.area !== 'town') {
            s += 6;
            continue;
          }
          const gap = r() < 0.12 ? 4 + r() * 4 : 0.5;
          const d = 9 + r() * 5;
          const faceFromRoad = mid.psi - (side * Math.PI) / 2; // the front faces back towards the centreline
          const off = mid.hw + mid.sh + 0.45 + d / 2;
          const plan = planBuilding(r, w - gap, prevPlan, road.kind === 'main' ? { floorsMin: 3, floorsMax: 6 } : { floorsMin: 2, floorsMax: 4 });
          const lot: Lot = {
            plan,
            x: mid.x + side * Math.cos(mid.psi) * off,
            z: mid.z - side * Math.sin(mid.psi) * off,
            psi: faceFromRoad,
            w: w - gap,
            d,
            floors: plan.floors,
            y: mid.y,
            roof: plan.roof,
            roofColour: plan.roofColour,
            wallColour: plan.wall,
            balconyColour: plan.accent,
            signColour: plan.sign,
            hasBalcony: plan.upper.some((row) => row.includes('balcony')),
            roadId: road.id,
            side,
          };
          s += w;
          // keep out of any road corridor (junction mouths, side streets) and off tight bends
          let ok = true;
          for (const [cx, cz] of this.lotCorners(lot)) {
            if (this.excessAt(cx, cz) < 0.2) {
              ok = false;
              break;
            }
          }
          if (!ok) continue;
          this.lots.push(lot);
          prevPlan = plan;
          const key = this.cellKey(Math.floor(lot.x / 32), Math.floor(lot.z / 32));
          let c = this.lotCells.get(key);
          if (!c) this.lotCells.set(key, (c = []));
          c.push(this.lots.length - 1);
        }
      }
    }
  }

  /** Small hillside houses on the slopes above the town, standing off the roads. */
  private generateHouses(): void {
    const r = rng(0x486f);
    const towns = this.roads.filter((rd) => rd.pts.some((p) => p.area === 'town') && rd.kind !== 'pad');
    for (let n = 0; n < 260 && this.houses.length < 40; n++) {
      const road = towns[Math.floor(r() * towns.length)];
      const s = 150 + r() * Math.min(road.length - 150, 1100);
      const p = pointAt(road, s);
      if (p.area !== 'town') continue;
      const side = r() < 0.55 ? 1 : -1;
      const off = p.hw + p.sh + p.plat + 16 + r() * 60;
      const x = p.x + side * Math.cos(p.psi) * off + (r() - 0.5) * 10;
      const z = p.z - side * Math.sin(p.psi) * off + (r() - 0.5) * 10;
      const y = this.terrainHeight(x, z);
      const hw = 7 + r() * 5;
      const plan = planBuilding(r, hw, null, { floorsMin: 1, floorsMax: 2, house: true });
      plan.roof = 1;
      const lot: Lot = {
        plan,
        x,
        z,
        psi: p.psi - (side * Math.PI) / 2 + (r() - 0.5) * 0.5,
        w: hw,
        d: 6 + r() * 4,
        floors: plan.floors,
        y,
        roof: 1,
        roofColour: plan.roofColour,
        wallColour: plan.wall,
        balconyColour: plan.accent,
        signColour: plan.sign,
        hasBalcony: false,
        roadId: road.id,
        side,
      };
      if (this.houses.some((h) => Math.hypot(h.x - x, h.z - z) < 14)) continue;
      if (this.lots.some((h) => Math.hypot(h.x - x, h.z - z) < 20)) continue;
      if (this.corridorDistance(x, z) < 14) continue;
      this.houses.push(lot);
    }
  }

  /** The building whose footprint contains a point (not `skip`), or null. */
  lotAt(x: number, z: number, skip?: Lot): Lot | null {
    const cx = Math.floor(x / 32);
    const cz = Math.floor(z / 32);
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cz - 1; b <= cz + 1; b++) {
        const list = this.lotCells.get(this.cellKey(a, b));
        if (!list) continue;
        for (const i of list) {
          const l = this.lots[i];
          if (l === skip) continue;
          const dx = x - l.x;
          const dz = z - l.z;
          const along = dx * Math.cos(l.psi) - dz * Math.sin(l.psi);
          const front = dx * Math.sin(l.psi) + dz * Math.cos(l.psi);
          if (Math.abs(along) < l.w / 2 && Math.abs(front) < l.d / 2) return l;
        }
      }
    }
    return null;
  }

  /** Distance to the nearest road edge (corridor limit), negative inside. */
  corridorDistance(x: number, z: number): number {
    return this.excessAt(x, z);
  }

  /** Is the point within `margin` of a building footprint? Used to keep trees out of buildings. */
  nearBuilding(x: number, z: number, margin: number): boolean {
    const cx = Math.floor(x / 32);
    const cz = Math.floor(z / 32);
    for (let a = cx - 1; a <= cx + 1; a++) {
      for (let b = cz - 1; b <= cz + 1; b++) {
        const list = this.lotCells.get(this.cellKey(a, b));
        if (!list) continue;
        for (const i of list) {
          const l = this.lots[i];
          const dx = x - l.x;
          const dz = z - l.z;
          const along = dx * Math.cos(l.psi) - dz * Math.sin(l.psi);
          const front = dx * Math.sin(l.psi) + dz * Math.cos(l.psi);
          if (Math.abs(along) < l.w / 2 + margin && Math.abs(front) < l.d / 2 + margin) return true;
        }
      }
    }
    for (const h of this.houses) {
      if (Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d) * 0.7 + margin) return true;
    }
    return false;
  }

  private generateSigns(): void {
    const add = (road: Road, s: number, side: 1 | -1, kind: Sign['kind']): void => {
      const p = pointAt(road, s);
      const off = p.hw + p.sh + 0.9;
      this.signs.push({ x: p.x + side * Math.cos(p.psi) * off, z: p.z - side * Math.sin(p.psi) * off, y: p.y, psi: p.psi + Math.PI, kind });
    };
    // find hairpins and tight bends by curvature, and warn before them (right-hand verge, facing oncoming traffic)
    for (const road of this.roads) {
      if (road.kind === 'pad') continue;
      let i = 0;
      while (i < road.pts.length) {
        if (Math.abs(road.pts[i].k) > 1 / 35) {
          let j = i;
          while (j < road.pts.length && Math.abs(road.pts[j].k) > 1 / 60) j++;
          const turnSide = road.pts[i].k > 0 ? 1 : -1;
          let kmax = 0;
          for (let q = i; q < j; q++) kmax = Math.max(kmax, Math.abs(road.pts[q].k));
          const hairpin = kmax > 1 / 30;
          add(road, Math.max(2, road.pts[i].s - 45), -1, hairpin ? 'hairpin' : 'bend');
          // chevrons on the outside of the bend
          for (let q = i; q < j; q += 5) {
            const p = road.pts[q];
            const off = p.hw + p.sh + 0.7;
            this.signs.push({ x: p.x - turnSide * Math.cos(p.psi) * off, z: p.z + turnSide * Math.sin(p.psi) * off, y: p.y, psi: p.psi + (turnSide > 0 ? Math.PI / 2 : -Math.PI / 2) + (turnSide > 0 ? 0 : 0), kind: turnSide > 0 ? 'chevron-left' : 'chevron-right' });
          }
          i = j + 10;
        } else i++;
      }
    }
    const ra = this.roadById('route-a');
    const rb = this.roadById('route-b');
    add(this.roadById('start'), 80, -1, 'speed');
    add(ra, 260, -1, 'speed');
    add(rb, 260, -1, 'speed');
    add(rb, rb.length - 2400, -1, 'speed');
    add(ra, ra.length - 2400, -1, 'speed');
    for (let i = this.signs.length - 1; i >= 0; i--) if (this.excessAt(this.signs[i].x, this.signs[i].z) < 0.3) this.signs.splice(i, 1);
  }

  private generateBoulders(): void {
    const r = rng(0x726f);
    for (const road of this.roads) {
      if (road.kind === 'pad') continue;
      for (let s = 20; s < road.length - 10; s += 22 + r() * 30) {
        const p = pointAt(road, s);
        if (p.area === 'town' || p.zone !== 0) continue;
        const side = r() < 0.5 ? 1 : -1;
        const off = p.hw + p.sh + 2 + r() * 6;
        const x = p.x + side * Math.cos(p.psi) * off;
        const z = p.z - side * Math.sin(p.psi) * off;
        if (this.excessAt(x, z) < 1.5) continue;
        this.boulders.push({ x, z, y: this.terrainHeight(x, z), r: 0.5 + r() * 1.5, sy: 0.55 + r() * 0.35, rot: r() * 6.28 });
        // where the road is cut into the hillside, rock shows through the slope above it: larger outcrops close to the cutting
        const cx = p.x + side * Math.cos(p.psi) * (p.hw + p.sh + 5);
        const cz = p.z - side * Math.sin(p.psi) * (p.hw + p.sh + 5);
        if (this.terrainHeight(cx, cz) - p.y > 3 && this.excessAt(cx, cz) > 1.5) {
          this.boulders.push({ x: cx, z: cz, y: this.terrainHeight(cx, cz), r: 1.6 + r() * 1.8, sy: 0.7 + r() * 0.4, rot: r() * 6.28 });
        }
      }
    }
  }

  /**
   * Trees inside one square of the map: deterministic jittered grid, thinned by a forest-density field. Nothing grows on the roads,
   * their verges, the building terraces or the viewpoint's stopping area.
   */
  trees(minX: number, minZ: number, size: number, spacing: number): TreeSpec[] {
    const out: TreeSpec[] = [];
    const r = rng(((Math.floor(minX) * 73856093) ^ (Math.floor(minZ) * 19349663)) >>> 0);
    const pr = newProj();
    const n = Math.ceil(size / spacing);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x = minX + (i + 0.5 + (r() - 0.5) * 0.9) * spacing;
        const z = minZ + (j + 0.5 + (r() - 0.5) * 0.9) * spacing;
        const kind = r() < 0.18 ? 'broad' : 'pine';
        const scale = 0.8 + r() * 0.7;
        const tone = r();
        if (!this.project(x, z, pr)) continue;
        const area = this.roads[pr.road].pts[pr.k - this.base[pr.road]].area;
        const dens = fbm(x * 0.011 + 3, z * 0.011 - 8);
        const thr = area === 'forest' ? 0.3 : area === 'approach' ? 0.38 : area === 'viewpoint' ? 0.46 : 0.58;
        if (dens < thr) continue;
        const clear = area === 'town' ? 4 : 3.2;
        if (pr.excess < clear + 1.5 * scale) continue;
        const flat = this.roads[pr.road].pts[pr.k - this.base[pr.road]].plat;
        if (flat > 0 && pr.excess < flat + 2) continue;
        if (Math.hypot(x - this.padCentre.x, z - this.padCentre.z) < 70) continue;
        if (this.nearBuilding(x, z, 3)) continue;
        out.push({ x, z, y: this.terrainHeight(x, z), scale, tone, kind });
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------------------------------------ queries for the game */
  /** Ground under a point: exact road height inside the corridor, terrain beyond. Fills `out` (see GroundSample). */
  groundAt(x: number, z: number, out: { height: number; nx: number; ny: number; nz: number; surface: { kind: string; grip: number } }): void {
    const p = this.tmp;
    if (this.project(x, z, p, this.hintY) && p.excess <= 0) {
      // road slope along the heading; no cross fall
      const sp = Math.sin(p.psi);
      const cp = Math.cos(p.psi);
      const g = p.grade;
      const inv = 1 / Math.hypot(1, g);
      out.height = p.py;
      out.nx = -g * sp * inv;
      out.ny = inv;
      out.nz = -g * cp * inv;
      if (p.dist <= p.hw) {
        out.surface.kind = 'wet';
        out.surface.grip = SURFACE_GRIP.wetAsphalt;
      } else {
        out.surface.kind = 'dirt';
        out.surface.grip = SURFACE_GRIP.shoulder;
      }
      return;
    }
    const h = this.terrainHeight(x, z);
    const hx = this.terrainHeight(x + 1, z) - this.terrainHeight(x - 1, z);
    const hz = this.terrainHeight(x, z + 1) - this.terrainHeight(x, z - 1);
    const inv = 1 / Math.hypot(hx / 2, 1, hz / 2);
    out.height = h;
    out.nx = (-hx / 2) * inv;
    out.ny = inv;
    out.nz = (-hz / 2) * inv;
    out.surface.kind = 'grass';
    out.surface.grip = SURFACE_GRIP.grass;
  }

  /** Keep the car inside the drivable corridor. Reflects the velocity component pointing out of it, like the arena walls. */
  collide(s: VehicleState): boolean {
    const p = this.tmp;
    if (!this.project(s.x, s.z, p, this.hintY)) return false;
    this.hintY = p.py;
    const lim = p.limit - CORRIDOR_CAR_RADIUS;
    if (p.dist <= lim) return false;
    let nx: number;
    let nz: number;
    if (p.dist < 1e-6) {
      nx = Math.cos(p.psi);
      nz = -Math.sin(p.psi);
    } else {
      nx = (s.x - p.px) / p.dist;
      nz = (s.z - p.pz) / p.dist;
    }
    s.x = p.px + nx * lim;
    s.z = p.pz + nz * lim;
    const sp = Math.sin(s.psi);
    const cp = Math.cos(s.psi);
    let vx = s.u * sp - s.w * cp;
    let vz = s.u * cp + s.w * sp;
    const vn = vx * nx + vz * nz;
    if (vn > 0) {
      vx -= (1 + BOUNCE) * vn * nx;
      vz -= (1 + BOUNCE) * vn * nz;
    }
    s.u = vx * sp + vz * cp;
    s.w = -vx * cp + vz * sp;
    s.r *= 0.5;
    return true;
  }

  roadById(id: string): Road {
    const r = this.roads.find((q) => q.id === id);
    if (!r) throw new Error(`no road ${id}`);
    return r;
  }

  /** Total centreline length of all roads. */
  totalLength(): number {
    return this.roads.reduce((a, r) => a + r.length, 0);
  }
}

/**
 * Surface grip numbers for the new Murree surfaces. They are data for the day the vehicle reads GroundSample.surface (it does not yet:
 * the prototype vehicle uses one fixed tyre model), so today they change nothing about handling.
 */
export const SURFACE_GRIP = { wetAsphalt: 0.92, shoulder: 0.7, grass: 0.55 } as const;

let cached: Network | null = null;
/** The one Murree network (built on first use, identical every time). */
export function murreeNetwork(): Network {
  if (!cached) cached = new Network();
  return cached;
}
export type MurreeNetwork = Network;

/** Area of the road under a point, or null away from every road. */
export function areaAt(net: Network, x: number, z: number): AreaId | null {
  const p = newProj();
  if (!net.project(x, z, p)) return null;
  const r = net.roads[p.road];
  return r.pts[Math.min(r.pts.length - 1, Math.round(p.s / (r.length / (r.pts.length - 1))))].area;
}
