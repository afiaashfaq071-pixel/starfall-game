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
  /** Roads this one passes over on flyovers (the generator raises the deck wherever it crosses them). */
  over?: string[];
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

/** Approximate places Route C crosses Route A and Route B (kept free of bends). */
const C_CROSS: XZ[] = [[-3700, 1170], [-5400, -1670], [-5350, -2180]];
/** Height keys for Route C by fraction of its length (-1 = the finish road's height at the join). */
const C_ELEV: Array<[number, number]> = [[0, -2], [0.04, 4.4], [0.15, 14], [0.3, 50], [0.45, 100], [0.6, 140], [0.7, 165], [0.76, 178], [0.79, 178], [0.85, 120], [0.89, 80], [0.94, 62], [0.97, 48], [1, -1]];
const T1_AT: XZ = [-4733, 1176];
const T2_AT: XZ = [-5850, -200];
const B1_AT = sk(575, 490);
const B2_AT = sk(800, 585);

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
const DENSE = 10;
const dense = (ctrl: readonly XZ[]): XZ[] => resample(splineSamples(ctrl, 3), DENSE).pts;
/** Path length exactly as the road generator measures it (same spline and step). */
const pathLength = (ctrl: readonly XZ[]): number => resample(splineSamples(ctrl, 3), 3).length;

/** Width of the shared road where the two routes split and rejoin. */
export const TRUNK_WIDTH = 23;
/** Centre-to-centre distance the routes open out to, and how far the split and the merge take to get there (m). */
const GAP_FULL = 32;
const GAP_RAMP = 260;
/** Half-gap at distance d from the junction: the two branches start as the two halves of the shared road and open out. */
const gapAt = (d: number): number => TRUNK_WIDTH / 2 + (GAP_FULL - TRUNK_WIDTH / 2) * smooth(d / GAP_RAMP);
/** Length of the shared road between the merge and the finish (m). */
export const TRUNK_LENGTH = 400;

const leftOf = (p: readonly XZ[], i: number): XZ => {
  const a = p[Math.max(0, i - 1)];
  const b = p[Math.min(p.length - 1, i + 1)];
  const tx = b[0] - a[0];
  const tz = b[1] - a[1];
  const l = Math.hypot(tx, tz) || 1;
  return [tz / l, -tx / l];
};

/**
 * Turn the two sketch routes into a proper Y: one shared road (the lead-in) splits into Route A (on the left) and Route B, which stay
 * well apart, then narrow back into one shared road (the finish road). Near each junction both routes are built from one spine, each
 * half the shared road wide and centred a quarter of it either side, so together they are exactly the shared road and the mouth opens
 * out with no overlapping surfaces; further out they blend back into the sketch routes. The two never cross.
 */
function junctions(aNat: readonly XZ[], bNat: readonly XZ[], end: XZ): { a: XZ[]; b: XZ[]; m: XZ } {
  const DA = dense(aNat);
  const DB = dense(bNat);
  const nA = DA.length;
  const nB = DB.length;
  const mix = (p: XZ, q: XZ, w: number): XZ => [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w];
  // ---- split
  const NF = 75;
  const spine: XZ[] = [];
  for (let i = 0; i <= NF + 1; i++) spine.push(mix(DA[i], DB[i], 0.5));
  const fa: XZ[] = [];
  const fb: XZ[] = [];
  for (let i = 0; i <= NF; i++) {
    const d = i * DENSE;
    const w = d <= 400 ? 1 : 1 - smooth((d - 400) / 300);
    const n = leftOf(spine, i);
    const h = gapAt(d) / 2;
    const S = spine[i];
    fa.push([S[0] + (DA[i][0] - S[0]) * (1 - w) + n[0] * h * w, S[1] + (DA[i][1] - S[1]) * (1 - w) + n[1] * h * w]);
    fb.push([S[0] + (DB[i][0] - S[0]) * (1 - w) - n[0] * h * w, S[1] + (DB[i][1] - S[1]) * (1 - w) - n[1] * h * w]);
  }
  // ---- merge (indexes counted back from the finish)
  const J0 = Math.round(TRUNK_LENGTH / DENSE);
  const J1 = 230;
  const spineM: XZ[] = [];
  for (let j = J1 + 1; j >= J0 - 1; j--) {
    const e = j * DENSE;
    const straight: XZ = [end[0] + e, end[1]];
    spineM.push(mix(straight, mix(DA[nA - 1 - j], DB[nB - 1 - j], 0.5), smooth((e - 600) / 400)));
  }
  const ma: XZ[] = [];
  const mb: XZ[] = [];
  for (let j = J1; j >= J0; j--) {
    const e = j * DENSE;
    const w = e <= 1650 ? 1 : 1 - smooth((e - 1650) / 600);
    const k = J1 + 1 - j;
    const n = leftOf(spineM, k);
    const h = gapAt(e - TRUNK_LENGTH) / 2;
    const S = spineM[k];
    const pa = DA[nA - 1 - j];
    const pb = DB[nB - 1 - j];
    ma.push([S[0] + (pa[0] - S[0]) * (1 - w) + n[0] * h * w, S[1] + (pa[1] - S[1]) * (1 - w) + n[1] * h * w]);
    mb.push([S[0] + (pb[0] - S[0]) * (1 - w) - n[0] * h * w, S[1] + (pb[1] - S[1]) * (1 - w) - n[1] * h * w]);
  }
  const a = [...fa, ...DA.slice(NF + 1, nA - 1 - J1), ...ma];
  const b = [...fb, ...DB.slice(NF + 1, nB - 1 - J1), ...mb];
  return { a, b, m: [end[0] + TRUNK_LENGTH, end[1]] };
}

/** Width keys for a branch: half the shared road at the junctions, opening to its own width over GAP_RAMP. */
function branchWidths(len: number, startFull: number, endFull: number): Array<[number, number]> {
  const keys: Array<[number, number]> = [];
  for (let d = 0; d <= GAP_RAMP; d += 10) keys.push([d, Math.min(startFull, gapAt(d))]);
  if (startFull < 21 + 2 && len > 900) keys.push([900, 21]);
  keys.push([Math.max(GAP_RAMP + 10, len - GAP_RAMP - 20), endFull]);
  for (let d = GAP_RAMP; d >= 0; d -= 10) keys.push([len - d, Math.min(endFull, gapAt(d))]);
  return keys.filter((k, i) => i === 0 || k[0] > keys[i - 1][0]);
}

/** Where Route C leaves the start road (distance along it) and where it joins the finish road (distance along that). */
export const C_START_S = 488;
export const C_JOIN_S = 250;
/** Route C (the difficult outer route), world metres: down the valley, round the far south-west, up the west side and back along the
 *  north, then in over the hill road (flyovers) and down past the end of the two main routes to the finish road. */
const ROUTE_C: XZ[] = [
  [-424, -11.5], [-424, -140], [-470, -700], [-520, -1400], [-640, -2100], [-720, -2800], [-900, -3450], [-1500, -3750], [-2500, -3800], [-3500, -3800],
  [-4500, -3700], [-5600, -3700], [-6700, -3800], [-7600, -3700], [-8200, -3400], [-8450, -2600], [-8450, -1500], [-8350, -200], [-8400, 1000],
  [-8150, 2300], [-7300, 3000], [-6200, 3100], [-5000, 3000], [-4300, 2500], [-3800, 1900], [-3700, 1700], [-3700, 1250], [-3800, 700], [-4300, 200],
  [-4700, -400], [-5050, -1000], [-5300, -1500], [-5350, -2000], [-5330, -2800], [-5500, -3050], [-5900, -3150], [-6300, -3150], [-6490, -2950],
  [-6490, -2700], [-6490, -2606],
];

/** The drivable paths: lead-in, Route A, Route B, the shared finish road and Route C (the finish run-out is added by the generator). */
export function murreeLayout(): { lead: PathDef; a: PathDef; b: PathDef; tail: PathDef; c: PathDef; rivers: XZ[][]; lift: [XZ, XZ] } {
  const lead = world(LEAD);
  const aNat = wind(world(ROUTE_A), 0xa11, 46, [T1_AT, T2_AT], [700, 900]);
  const bNat = wind(world(ROUTE_B), 0xb22, 40, [B1_AT, B2_AT], [250, 250]);
  const end = world(ROUTE_A.slice(-1))[0];
  const j = junctions(aNat, bNat, end);
  const aLen = pathLength(j.a);
  const bLen = pathLength(j.b);
  const tailKeys = (len: number): Array<[number, number]> => [[len - 2000, 76], [len - 1400, 64], [len - 800, 56], [len - 200, 48], [len, 45]];
  const elev = (len: number, head: Array<[number, number]>): Array<[number, number]> => [...head, ...tailKeys(len)].map(([d, y]) => [d / len, y] as [number, number]);
  const aDef: PathDef = {
    id: 'route-a',
    kind: 'main',
    ctrl: j.a,
    elev: elev(aLen, [[0, 6], [165, 7], [330, 8], [807, 26], [2307, 96], [3922, 172], [5307, 228], [6691, 214], [7498, 170], [8306, 124]]),
    zones: [
      { kind: 'tunnel', at: T1_AT, length: 920 },
      { kind: 'tunnel', at: T2_AT, length: 1240 },
    ],
    areas: [[0, 'forest']],
    widths: branchWidths(aLen, 21, 21),
  };
  const bDef: PathDef = {
    id: 'route-b',
    kind: 'main',
    ctrl: j.b,
    elev: elev(bLen, [[0, 6], [165, 7], [330, 8], [847, 16], [2118, 40], [3178, 52], [4237, 56]]),
    zones: [
      { kind: 'bridge', at: B1_AT, length: 260 },
      { kind: 'bridge', at: B2_AT, length: 260 },
    ],
    areas: [[0, 'town'], [900, 'approach']],
    widths: branchWidths(bLen, 23, 21),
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
  const tailDef: PathDef = {
    id: 'finish-road',
    kind: 'main',
    ctrl: [j.m, [j.m[0] - TRUNK_LENGTH / 2, j.m[1]], end],
    elev: [[0, 45], [1, 40]],
    zones: [],
    areas: [[0, 'approach']],
    widths: [[0, TRUNK_WIDTH]],
  };
  // Route C leaves the start road at a right angle from its right-hand edge
  const lp = resample(splineSamples(lead, 3), 3).pts;
  const li = Math.round(C_START_S / 3);
  const lt = Math.atan2(lp[li + 1][0] - lp[li - 1][0], lp[li + 1][1] - lp[li - 1][1]);
  const rx = -Math.cos(lt);
  const rz = Math.sin(lt);
  const cStart: XZ = [lp[li][0] + rx * 11.5, lp[li][1] + rz * 11.5];
  const cRoute: XZ[] = [cStart, [cStart[0] + rx * 140, cStart[1] + rz * 140], ...ROUTE_C.slice(2)];
  const cNat = wind(cRoute, 0xc33, 64, [cStart, ROUTE_C[ROUTE_C.length - 1], C_CROSS[0], C_CROSS[1], C_CROSS[2]], [300, 300, 420, 420, 420]);
  const cCtrl: XZ[] = [cStart, ...cNat.filter((_, i) => i > 0 && i < cNat.length - 1), ROUTE_C[ROUTE_C.length - 1]];
  const cLen = pathLength(cCtrl);
  const joinY = 45 - 5 * smooth(C_JOIN_S / 400);
  const cDef: PathDef = {
    id: 'route-c',
    kind: 'main',
    ctrl: cCtrl,
    elev: C_ELEV.map(([f, y]) => [f, y === -1 ? joinY : y === -2 ? 6 * smooth(C_START_S / pathLength(lead)) : y] as [number, number]),
    zones: [],
    areas: [[0, 'forest']],
    widths: [[0, 19], [60, 19], [cLen - 60, 19], [cLen - 20, 30]],
    over: ['route-a', 'route-b'],
  };
  return { lead: leadDef, a: aDef, b: bDef, tail: tailDef, c: cDef, rivers: [world(RIVER_1), world(RIVER_2)], lift: [sk(LIFT[0][0], LIFT[0][1]), sk(LIFT[1][0], LIFT[1][1])] };
}
