import type { VehicleState } from './vehicle';

/** 200 m x 200 m grey-box arena: a flat rectangle with bouncy boundaries. */
export const ARENA_HALF = 100;
/** Distance from the car centre to the wall at which it bounces (car half length ~2.2 m). */
export const CAR_RADIUS = 2.0;
/** Fraction of the normal speed kept after hitting a wall. */
export const BOUNCE = 0.3;

export const RINGS = [15, 25];

/** Cone positions: a figure-eight slalom plus corner markers. Pure data, shared by rendering. */
export function coneLayout(): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push([Math.cos(a) * 15 - 40, Math.sin(a) * 15]);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push([Math.cos(a) * 15 + 40, Math.sin(a) * 15]);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) pts.push([sx * 85, sz * 85]);
  return pts;
}

/** Keep the car inside the arena and reflect its velocity off the wall. Returns true if it hit. */
export function collideWalls(s: VehicleState, halfExtent = ARENA_HALF): boolean {
  const lim = halfExtent - CAR_RADIUS;
  let hit = false;
  const sp = Math.sin(s.psi);
  const cp = Math.cos(s.psi);
  let vx = s.u * sp - s.w * cp;
  let vz = s.u * cp + s.w * sp;
  if (s.x > lim) {
    s.x = lim;
    if (vx > 0) vx = -vx * BOUNCE;
    hit = true;
  } else if (s.x < -lim) {
    s.x = -lim;
    if (vx < 0) vx = -vx * BOUNCE;
    hit = true;
  }
  if (s.z > lim) {
    s.z = lim;
    if (vz > 0) vz = -vz * BOUNCE;
    hit = true;
  } else if (s.z < -lim) {
    s.z = -lim;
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
