import type { TrafficCar } from './traffic';
import type { VehicleState } from './vehicle';

/**
 * The player's car against ambient traffic. Both vehicles are a row of circles along their length (three for the player, enough to span
 * a traffic car or truck), which is cheap, has no corner tunnelling at road speeds and slides the player along a car's flank instead
 * of snagging. Traffic is treated as heavy: the player is pushed out and loses the speed it closed in on, the traffic car carries on
 * (and brakes for the player through its own car-following). Nothing here touches the vehicle physics step; it only corrects the
 * player's position and velocity after it, exactly as the wall collision does.
 */
export const PLAYER_CIRCLE_R = 1.0;
const PLAYER_OFFSETS = [-1.4, 0, 1.4] as const;
/** Fraction of the closing speed that comes back as a bounce. */
export const TRAFFIC_RESTITUTION = 0.2;

/** Circle centres (along the heading) for a body of the given size. */
export function bodyCircles(length: number, width: number): { r: number; offs: number[] } {
  const r = width / 2;
  const n = Math.max(2, Math.ceil(length / (2 * r)));
  const half = length / 2 - r;
  const offs: number[] = [];
  for (let i = 0; i < n; i++) offs.push(-half + (2 * half * i) / (n - 1));
  return { r, offs };
}

/** Push the player out of every overlapping traffic car and remove the speed it closed in at. Returns true on contact. */
export function collideWithTraffic(s: VehicleState, cars: readonly TrafficCar[]): boolean {
  let hit = false;
  const sp = Math.sin(s.psi);
  const cp = Math.cos(s.psi);
  for (const c of cars) {
    if (c.parked) continue;
    const reach = c.length / 2 + 2.4 + PLAYER_CIRCLE_R + 0.5;
    if (Math.abs(c.x - s.x) > reach || Math.abs(c.z - s.z) > reach) continue;
    const { r: cr, offs } = bodyCircles(c.length, c.width);
    const cs = Math.sin(c.psi);
    const cc = Math.cos(c.psi);
    const minD = cr + PLAYER_CIRCLE_R;
    for (let pass = 0; pass < 2; pass++) {
      // deepest overlap between any pair of circles
      let best = 0;
      let bnx = 0;
      let bnz = 0;
      for (const po of PLAYER_OFFSETS) {
        const px = s.x + sp * po;
        const pz = s.z + cp * po;
        for (const co of offs) {
          const dx = px - (c.x + cs * co);
          const dz = pz - (c.z + cc * co);
          const d2 = dx * dx + dz * dz;
          if (d2 >= minD * minD) continue;
          const d = Math.sqrt(d2);
          const depth = minD - d;
          if (depth > best) {
            best = depth;
            if (d > 1e-6) {
              bnx = dx / d;
              bnz = dz / d;
            } else {
              bnx = cc;
              bnz = -cs;
            }
          }
        }
      }
      if (best <= 0) break;
      hit = true;
      s.x += bnx * best;
      s.z += bnz * best;
      // world velocity of the player relative to the traffic car
      let vx = s.u * sp - s.w * cp - cs * c.v;
      let vz = s.u * cp + s.w * sp - cc * c.v;
      const vn = vx * bnx + vz * bnz;
      if (vn < 0) {
        vx -= (1 + TRAFFIC_RESTITUTION) * vn * bnx;
        vz -= (1 + TRAFFIC_RESTITUTION) * vn * bnz;
        const wx = vx + cs * c.v;
        const wz = vz + cc * c.v;
        s.u = wx * sp + wz * cp;
        s.w = -wx * cp + wz * sp;
        s.r *= 0.7;
      }
    }
  }
  return hit;
}
