import { BOUNCE, CAR_RADIUS } from './arena';
import type { VehicleState } from './vehicle';

/**
 * Development-only straight test road. About 2 km long, one flat straight, no buildings, traffic or obstacles. It exists to measure top speed,
 * acceleration, braking and high-speed stability. Pure data and maths, shared by rendering, collision and tests.
 */
export const ROAD_LENGTH = 2000;
export const ROAD_WIDTH = 16;
/** The road runs from z = 0 to z = ROAD_LENGTH along +z, centred on x = 0. */
export const ROAD_START_Z = 0;
export const ROAD_END_Z = ROAD_LENGTH;
/** Painted start and finish lines. The car spawns just behind the start line, facing +z. */
export const START_LINE_Z = 30;
export const FINISH_LINE_Z = 1970;
export const SPAWN_Z = 14;
/** Wider asphalt aprons at both ends: the start area and the end (run-off) area. */
export const APRON_LENGTH = 60;
export const APRON_WIDTH = 30;
export const APRON_BACK = 40; // the start apron reaches this far behind z = 0
/** The playable box. Low barriers mark it; the car bounces off them like the arena walls. */
export const TEST_AREA = { minX: -24, maxX: 24, minZ: -APRON_BACK, maxZ: ROAD_LENGTH + 60 } as const;

/** Small deterministic random numbers, so the scenery is the same on every load. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Tree {
  x: number;
  z: number;
  scale: number;
  tone: number; // 0..1, picks the shade of green
}

/** Trees on both sides, in two rows each, from just before the start to just past the finish. Nothing stands on the road or the aprons. */
export function treeLayout(): Tree[] {
  const r = rng(20261229);
  const out: Tree[] = [];
  const rows = [13.5, 18.5];
  for (const side of [-1, 1]) {
    rows.forEach((off, row) => {
      for (let z = -30 + row * 7; z < ROAD_LENGTH + 50; z += 15 + r() * 6) {
        const x = side * (off + (r() - 0.5) * 2.6);
        out.push({ x, z: z + (r() - 0.5) * 3, scale: 0.8 + r() * 0.55, tone: r() });
      }
    });
  }
  return out;
}

/** Marker posts every 100 m on the right-hand side (distance from the start line). */
export function markerPosts(): number[] {
  const zs: number[] = [];
  for (let m = 100; m < ROAD_LENGTH; m += 100) zs.push(START_LINE_Z + m);
  return zs.filter((z) => z < FINISH_LINE_Z);
}

/** Keep the car inside the test box, reflecting its velocity (same rule as the arena walls). Returns true if it hit. */
export function collideRoadBox(s: VehicleState): boolean {
  const { minX, maxX, minZ, maxZ } = TEST_AREA;
  const sp = Math.sin(s.psi);
  const cp = Math.cos(s.psi);
  let vx = s.u * sp - s.w * cp;
  let vz = s.u * cp + s.w * sp;
  let hit = false;
  if (s.x > maxX - CAR_RADIUS) {
    s.x = maxX - CAR_RADIUS;
    if (vx > 0) vx = -vx * BOUNCE;
    hit = true;
  } else if (s.x < minX + CAR_RADIUS) {
    s.x = minX + CAR_RADIUS;
    if (vx < 0) vx = -vx * BOUNCE;
    hit = true;
  }
  if (s.z > maxZ - CAR_RADIUS) {
    s.z = maxZ - CAR_RADIUS;
    if (vz > 0) vz = -vz * BOUNCE;
    hit = true;
  } else if (s.z < minZ + CAR_RADIUS) {
    s.z = minZ + CAR_RADIUS;
    if (vz < 0) vz = -vz * BOUNCE;
    hit = true;
  }
  if (hit) {
    s.u = vx * sp + vz * cp;
    s.w = -vx * cp + vz * sp;
    s.r *= 0.5;
  }
  return hit;
}
