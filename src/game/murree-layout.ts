import { rng } from './test-road';

/**
 * The Murree road layout, taken from the owner's hand sketch (docs/murree-reference-map.png):
 *   Start -> a short lead-in -> a fork ->
 *     Route A (the hill road): winding climb over the ridge, Tunnel 1, Tunnel 2 ->
 *     Route B (the valley road): Bridge 1 over River 1, Bridge 2 over River 2 ->
 *   both routes rejoin and finish at the Finish. A moving chairlift crosses above Route B between the two rivers.
 *   About 20 km of road in total and no other points of interest.
 *
 * Pure data and maths (no Three.js). The sketch coordinates are converted to world metres here; the road generator in murree-map.ts
 * turns each control polyline into a smooth centreline.
 */
export type XZ = [number, number];

/** Metres per sketch unit. Chosen so the roads add up to about 20 km. */
export const SKETCH_K = 8;
/** World metres of a sketch point. The sketch is drawn looking down with north up; world +z is north and world +x is west. */
export const sk = (px: number, py: number): XZ => [-(px - 320) * SKETCH_K, -(py - 445) * SKETCH_K];

/* Control points read off the sketch (pixels of the rotated photo, y down). */
const LEAD: Array<[number, number]> = [[312, 445], [340, 445], [362, 445], [400, 440]];
const ROUTE_A: Array<[number, number]> = [
  [400, 440], [428, 436], [440, 400], [480, 345], [540, 335], [600, 370], [660, 330], [720, 300], [790, 310], [830, 345], [880, 318], [930, 290], [1010, 285],
  [1060, 320], [1065, 380], [1050, 440], [1058, 515], [1070, 590], [1030, 625], [975, 660], [975, 700], [1020, 745], [1080, 765], [1120, 770], [1150, 770],
];
const ROUTE_B: Array<[number, number]> = [
  [400, 440], [428, 436], [500, 470], [575, 490], [640, 530], [700, 595], [790, 590], [850, 585], [930, 650], [985, 715], [1060, 760], [1120, 770], [1150, 770],
];
const RIVER_1: Array<[number, number]> = [[722, 335], [690, 380], [640, 435], [575, 490], [520, 590], [440, 720], [350, 850]];
const RIVER_2: Array<[number, number]> = [[722, 335], [760, 430], [800, 585], [830, 700], [855, 860]];
/** Chairlift: upper and lower station (sketch units). */
const LIFT: [[number, number], [number, number]] = [[715, 530], [640, 690]];
/** Extra road beyond the finish line, widening into a stopping area. */
export const FINISH_RUNOUT = 120;

export interface ZoneDef {
  kind: 'bridge' | 'tunnel';
  /** World position the zone is centred on. */
  at: XZ;
  length: number;
}

export interface PathDef {
  id: string;
  kind: 'main' | 'pad';
  /** Final control points in world metres. */
  ctrl: XZ[];
  /** Height keys: [fraction of the road length, metres]. Zero slope at both ends. */
  elev: Array<[number, number]>;
  zones: ZoneDef[];
  /** Area changes by distance. */
  areas: Array<[number, 'approach' | 'town' | 'forest' | 'viewpoint']>;
  widths: Array<[number, number]>;
}

/** Centripetal Catmull-Rom through the control points, sampled about every `step` metres. */
export function splineSamples(ctrl: readonly XZ[], step: number): XZ[] {
  const n = ctrl.length;
  const pts = (i: number): XZ => {
    if (i < 0) return [2 * ctrl[0][0] - ctrl[1][0], 2 * ctrl[0][1] - ctrl[1][1]];
    if (i >= n) return [2 * ctrl[n - 1][0] - ctrl[n - 2][0], 2 * ctrl[n - 1][1] - ctrl[n - 2][1]];
    return ctrl[i];
  };
  const out: XZ[] = [];
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts(i - 1);
    const p1 = pts(i);
    const p2 = pts(i + 1);
    const p3 = pts(i + 2);
    const d1 = Math.sqrt(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])) || 1;
    const d2 = Math.sqrt(Math.hypot(p2[0] - p1[0], p2[1] - p1[1])) || 1;
    const d3 = Math.sqrt(Math.hypot(p3[0] - p2[0], p3[1] - p2[1])) || 1;
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const m = Math.max(2, Math.ceil(len / step));
    // Barry-Goldman evaluation with chord-length knots t0=0, t1=d1, t2=d1+d2, t3=d1+d2+d3
    const t0 = 0;
    const t1 = d1;
    const t2 = d1 + d2;
    const t3 = d1 + d2 + d3;
    for (let k = 0; k < m; k++) {
      const t = t1 + ((t2 - t1) * k) / m;
      const lerp = (a: XZ, b: XZ, ta: number, tb: number): XZ => {
        const w = (t - ta) / (tb - ta);
        return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
      };
      const a1 = lerp(p0, p1, t0, t1);
      const a2 = lerp(p1, p2, t1, t2);
      const a3 = lerp(p2, p3, t2, t3);
      const b1 = lerp(a1, a2, t0, t2);
      const b2 = lerp(a2, a3, t1, t3);
      out.push(lerp(b1, b2, t1, t2));
    }
  }
  out.push(ctrl[n - 1]);
  return out;
}

/** Re-sample a polyline at equal arc-length spacing. Returns the points and the total length. */
export function resample(poly: readonly XZ[], step: number): { pts: XZ[]; length: number } {
  const cum = [0];
  for (let i = 1; i < poly.length; i++) cum.push(cum[i - 1] + Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]));
  const total = cum[cum.length - 1];
  const n = Math.max(2, Math.round(total / step));
  const pts: XZ[] = [];
  let j = 0;
  for (let i = 0; i <= n; i++) {
    const d = (total * i) / n;
    while (j < cum.length - 2 && cum[j + 1] < d) j++;
    const t = (d - cum[j]) / (cum[j + 1] - cum[j] || 1);
    pts.push([poly[j][0] + (poly[j + 1][0] - poly[j][0]) * t, poly[j][1] + (poly[j + 1][1] - poly[j][1]) * t]);
  }
  return { pts, length: total };
}

/**
 * Make a straight-ish sketch route wind like a mountain road: seeded sideways offsets of up to `amp` metres every ~110 m, none near
 * the ends or near a bridge or tunnel (those stay straight so the structures sit on clean runs).
 */
function wind(base: readonly XZ[], seed: number, amp: number, keepStraight: readonly XZ[], keep: readonly number[]): XZ[] {
  const smoothPts = resample(splineSamples(base, 30), 110).pts;
  const r = rng(seed);
  const ph1 = r() * 6.28;
  const ph2 = r() * 6.28;
  const out: XZ[] = [];
  const total = resample(smoothPts, 20).length;
  let acc = 0;
  for (let i = 0; i < smoothPts.length; i++) {
    if (i > 0) acc += Math.hypot(smoothPts[i][0] - smoothPts[i - 1][0], smoothPts[i][1] - smoothPts[i - 1][1]);
    const a = smoothPts[Math.max(0, i - 1)];
    const b = smoothPts[Math.min(smoothPts.length - 1, i + 1)];
    const tx = b[0] - a[0];
    const tz = b[1] - a[1];
    const tl = Math.hypot(tx, tz) || 1;
    // left of travel is (tz, -tx)/tl in x/z terms for heading atan2(tx, tz): left = (cos psi, -sin psi) = (tz, -tx)/tl
    const lx = tz / tl;
    const lz = -tx / tl;
    let w = Math.min(1, Math.max(0, (acc - 260) / 220)) * Math.min(1, Math.max(0, (total - acc - 330) / 220));
    keepStraight.forEach((c, k) => {
      const d = Math.hypot(smoothPts[i][0] - c[0], smoothPts[i][1] - c[1]);
      w = Math.min(w, Math.min(1, Math.max(0, (d - keep[k]) / 160)));
    });
    const off = amp * w * (0.65 * Math.sin(acc / 190 + ph1) + 0.45 * Math.sin(acc / 83 + ph2));
    out.push([smoothPts[i][0] + lx * off, smoothPts[i][1] + lz * off]);
  }
  return out;
}

const world = (l: ReadonlyArray<[number, number]>): XZ[] => l.map(([x, y]) => sk(x, y));

const T1_AT = sk(880, 318);
const T2_AT = sk(1058, 515);
const B1_AT = sk(575, 490);
const B2_AT = sk(800, 585);

/** The three drivable paths: lead-in, Route A, Route B (the finish run-out is added by the generator). */
export function murreeLayout(): { lead: PathDef; a: PathDef; b: PathDef; rivers: XZ[][]; lift: [XZ, XZ] } {
  const lead = world(LEAD);
  const a = wind(world(ROUTE_A), 0xa11, 46, [T1_AT, T2_AT], [380, 480]);
  const b = wind(world(ROUTE_B), 0xb22, 40, [B1_AT, B2_AT], [150, 150]);
  // both routes finish on the same final stretch so they merge exactly
  const tail = world(ROUTE_A.slice(-2));
  for (const route of [a, b]) {
    const end = route[route.length - 1];
    while (route.length > 2 && Math.hypot(route[route.length - 1][0] - end[0], route[route.length - 1][1] - end[1]) < 300) route.pop();
    route.push(...tail);
  }
  const aDef: PathDef = {
    id: 'route-a',
    kind: 'main',
    ctrl: a,
    elev: [[0, 6], [0.0143, 7], [0.0286, 8], [0.07, 26], [0.2, 96], [0.34, 172], [0.46, 228], [0.58, 214], [0.65, 170], [0.72, 124], [0.792, 76], [0.844, 64], [0.896, 56], [0.948, 48], [1.0, 40]],
    zones: [
      { kind: 'tunnel', at: T1_AT, length: 460 },
      { kind: 'tunnel', at: T2_AT, length: 620 },
    ],
    areas: [[0, 'forest']],
    widths: [[0, 21]],
  };
  const bDef: PathDef = {
    id: 'route-b',
    kind: 'main',
    ctrl: b,
    elev: [[0, 6], [0.0233, 7], [0.0467, 8], [0.12, 16], [0.3, 40], [0.45, 52], [0.6, 56], [0.6602, 76], [0.7451, 64], [0.8301, 56], [0.915, 48], [1.0, 40]],
    zones: [
      { kind: 'bridge', at: B1_AT, length: 130 },
      { kind: 'bridge', at: B2_AT, length: 130 },
    ],
    areas: [[0, 'town'], [900, 'approach']],
    widths: [[0, 23], [900, 21]],
  };
  const leadDef: PathDef = {
    id: 'start',
    kind: 'main',
    ctrl: lead,
    elev: [[0, 0], [1, 6]],
    zones: [],
    areas: [[0, 'approach'], [140, 'town']],
    widths: [[0, 23]],
  };
  return { lead: leadDef, a: aDef, b: bDef, rivers: [world(RIVER_1), world(RIVER_2)], lift: [sk(LIFT[0][0], LIFT[0][1]), sk(LIFT[1][0], LIFT[1][1])] };
}
