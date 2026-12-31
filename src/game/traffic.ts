import { rng } from './test-road';
import type { Road } from './murree-map';

/**
 * Ambient traffic on a road. Every car follows the centre line of one lane, a smooth (Catmull-Rom) curve through the road's samples,
 * at its own speed, and brakes to keep a safe gap to the car in front (an intelligent-driver car-following model), so cars never
 * overlap. Cars do not change lane. Pure data and maths: nothing here touches the vehicle physics, and the player's car is only
 * treated as an obstacle for the traffic to stop behind (traffic does not push the player).
 *
 * Wide roads have four lanes: two for each direction, either side of the centre line. Traffic keeps to the left of its own heading.
 */
export interface LanePath {
  readonly index: number;
  /** +1 drives with increasing road distance, -1 against it. */
  readonly dir: 1 | -1;
  /** Lateral position as a fraction of the half width, positive to the left of the road's own direction. */
  readonly frac: number;
  readonly count: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly y: Float32Array;
  /** Distance travelled along the lane at each sample. */
  readonly cum: Float32Array;
  readonly length: number;
}

export interface LaneSample {
  x: number;
  z: number;
  y: number;
  /** Heading of travel (the game's psi: forward = (sin psi, cos psi)). */
  psi: number;
}

/** Build the lane curve for one lane of a road. */
export function buildLane(road: Road, index: number, frac: number): LanePath {
  const dir: 1 | -1 = frac > 0 ? 1 : -1;
  const n = road.pts.length;
  const x = new Float32Array(n);
  const z = new Float32Array(n);
  const y = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const p = road.pts[dir === 1 ? k : n - 1 - k];
    const lat = frac * p.hw;
    x[k] = p.x + Math.cos(p.psi) * lat; // left of heading is (cos psi, -sin psi)
    z[k] = p.z - Math.sin(p.psi) * lat;
    y[k] = p.y;
  }
  const cum = new Float32Array(n);
  for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + Math.hypot(x[k] - x[k - 1], z[k] - z[k - 1]);
  return { index, dir, frac, count: n, x, z, y, cum, length: cum[n - 1] };
}

/** Position and heading at distance d along a lane (clamped to its ends). */
export function sampleLane(l: LanePath, d: number, out: LaneSample): LaneSample {
  const dd = d < 0 ? 0 : d > l.length ? l.length : d;
  let lo = 0;
  let hi = l.count - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (l.cum[mid] <= dd) lo = mid;
    else hi = mid;
  }
  const seg = l.cum[lo + 1] - l.cum[lo] || 1;
  const t = (dd - l.cum[lo]) / seg;
  const i0 = Math.max(0, lo - 1);
  const i3 = Math.min(l.count - 1, lo + 2);
  const t2 = t * t;
  const t3 = t2 * t;
  const cr = (a: number, b: number, c: number, d2: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d2) * t2 + (-a + 3 * b - 3 * c + d2) * t3);
  const dcr = (a: number, b: number, c: number, d2: number): number => 0.5 * (-a + c + 2 * (2 * a - 5 * b + 4 * c - d2) * t + 3 * (-a + 3 * b - 3 * c + d2) * t2);
  out.x = cr(l.x[i0], l.x[lo], l.x[lo + 1], l.x[i3]);
  out.z = cr(l.z[i0], l.z[lo], l.z[lo + 1], l.z[i3]);
  out.y = l.y[lo] + (l.y[lo + 1] - l.y[lo]) * t;
  out.psi = Math.atan2(dcr(l.x[i0], l.x[lo], l.x[lo + 1], l.x[i3]), dcr(l.z[i0], l.z[lo], l.z[lo + 1], l.z[i3]));
  return out;
}

export type CarKind = 0 | 1; // 0 car, 1 van or truck

export interface TrafficCar {
  readonly id: number;
  readonly kind: CarKind;
  readonly length: number;
  readonly width: number;
  readonly colour: number;
  /** Wanted speed, m/s. */
  readonly v0: number;
  lane: LanePath;
  /** Distance of the car's centre along its lane. */
  d: number;
  v: number;
  /** True while a car is waiting off the end of its lane to be put back at the start. */
  parked: boolean;
  // outputs, refreshed by update()
  x: number;
  z: number;
  y: number;
  psi: number;
  /** Nose-up angle from the road grade, radians. */
  pitch: number;
}

export interface TrafficTuning {
  accel: number; // m/s^2 at full throttle
  comfortBrake: number; // m/s^2
  headway: number; // desired time gap, s
  minGap: number; // bumper gap kept when stopped, m
  hardGap: number; // overlap guard: bumpers are never allowed closer than this, m
}

export const TRAFFIC_TUNING: TrafficTuning = { accel: 2.2, comfortBrake: 3.2, headway: 1.5, minGap: 4, hardGap: 0.6 };

export interface PlayerObstacle {
  x: number;
  z: number;
  psi: number;
  /** Forward speed, m/s. */
  u: number;
}

const COLOURS = [0xd8d8d4, 0x1c2a44, 0x8c1f1f, 0x2f3a33, 0xb8b6ac, 0x3a4658, 0xc9a227, 0x6b6f75, 0x14181d, 0x8a5a2b];
const PLAYER_HALF_LENGTH = 2.4;
const PLAYER_HALF_WIDTH = 1.0;

export class Traffic {
  readonly lanes: LanePath[];
  readonly cars: TrafficCar[] = [];
  /** Smallest bumper-to-bumper gap seen among moving cars since construction (for tests and the stats line). */
  minGapSeen = Infinity;
  private readonly tmp: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  private readonly tmp2: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  private readonly byLane: TrafficCar[][];

  /** carsPerLane cars are spread along each lane with different wanted speeds. */
  constructor(road: Road, seed = 5, carsPerLane = 9, readonly tuning: TrafficTuning = TRAFFIC_TUNING) {
    const fracs = [0.25, 0.75, -0.25, -0.75];
    this.lanes = fracs.map((f, i) => buildLane(road, i, f));
    this.byLane = this.lanes.map(() => []);
    const r = rng(seed);
    let id = 0;
    for (const lane of this.lanes) {
      const slow = Math.abs(lane.frac) > 0.5; // the outer lanes are the slower ones
      const slot = (lane.length - 120) / carsPerLane;
      for (let k = 0; k < carsPerLane; k++) {
        const truck = r() < 0.2;
        const v0 = truck ? 7 + r() * 3 : slow ? 10 + r() * 5 : 14 + r() * 6;
        const car: TrafficCar = {
          id: id++,
          kind: truck ? 1 : 0,
          length: truck ? 7.5 : 4.5,
          width: truck ? 2.3 : 1.85,
          colour: COLOURS[Math.floor(r() * COLOURS.length)],
          v0,
          lane,
          d: 60 + slot * k + r() * slot * 0.5,
          v: v0,
          parked: false,
          x: 0,
          z: 0,
          y: 0,
          psi: 0,
          pitch: 0,
        };
        this.cars.push(car);
        this.byLane[lane.index].push(car);
      }
    }
    for (const list of this.byLane) list.sort((a, b) => a.d - b.d);
    this.place();
  }

  /** Advance the simulation by dt seconds (large steps are subdivided). */
  update(dt: number, player?: PlayerObstacle): void {
    if (!(dt > 0)) return;
    let left = Math.min(dt, 0.5);
    while (left > 1e-9) {
      const h = Math.min(left, 1 / 30);
      left -= h;
      this.step(h, player);
    }
    this.place();
  }

  private step(h: number, player?: PlayerObstacle): void {
    const t = this.tuning;
    for (const list of this.byLane) {
      // cars are kept sorted by distance; index i+1 is the car in front of index i
      for (let i = 0; i < list.length; i++) {
        const car = list[i];
        if (car.parked) continue;
        let leader: TrafficCar | null = null;
        for (let j = i + 1; j < list.length; j++) if (!list[j].parked) { leader = list[j]; break; }
        let gap = Infinity;
        let lv = car.v0;
        if (leader) {
          gap = leader.d - car.d - (leader.length + car.length) / 2;
          lv = leader.v;
        }
        if (player) {
          const pg = this.playerGap(car, player);
          if (pg !== null && pg.gap < gap) {
            gap = pg.gap;
            lv = pg.speed;
          }
        }
        let a = t.accel * (1 - Math.pow(car.v / car.v0, 4));
        if (gap < Infinity) {
          const g = Math.max(gap, 0.1);
          const sStar = t.minGap + Math.max(0, car.v * t.headway + (car.v * (car.v - lv)) / (2 * Math.sqrt(t.accel * t.comfortBrake)));
          a -= t.accel * (sStar / g) * (sStar / g);
        }
        car.v = Math.max(0, car.v + Math.max(-9, a) * h);
        car.d += car.v * h;
        // hard guard: whatever the model asks for, two cars never overlap
        if (leader) {
          const limit = leader.d - (leader.length + car.length) / 2 - t.hardGap;
          if (car.d > limit) {
            car.d = limit;
            car.v = Math.min(car.v, leader.v);
          }
          const g2 = leader.d - car.d - (leader.length + car.length) / 2;
          if (g2 < this.minGapSeen) this.minGapSeen = g2;
        }
      }
      // cars that drive off the far end wait, then re-enter at the start when there is room behind the first car
      for (const car of list) {
        if (!car.parked && car.d > car.lane.length - 3) {
          car.parked = true;
        }
      }
      for (const car of list) {
        if (!car.parked) continue;
        let nearest = Infinity;
        for (const o of list) if (!o.parked) nearest = Math.min(nearest, o.d - (o.length + car.length) / 2);
        if (nearest > 40 + car.v0 * 2) {
          car.parked = false;
          car.d = 0;
          car.v = Math.min(car.v0, 6);
        }
      }
      list.sort((a, b) => (a.parked === b.parked ? a.d - b.d : a.parked ? -1 : 1));
    }
  }

  /** Gap to the player if the player sits ahead of this car inside its lane. */
  private playerGap(car: TrafficCar, p: PlayerObstacle): { gap: number; speed: number } | null {
    const s = Math.sin(car.psi);
    const c = Math.cos(car.psi);
    const dx = p.x - car.x;
    const dz = p.z - car.z;
    if (dx * dx + dz * dz > 140 * 140) return null;
    const ahead = dx * s + dz * c;
    const side = dx * c - dz * s;
    if (ahead <= 0 || Math.abs(side) > car.width / 2 + PLAYER_HALF_WIDTH + 0.4) return null;
    const along = Math.cos(p.psi - car.psi) * p.u;
    return { gap: ahead - car.length / 2 - PLAYER_HALF_LENGTH, speed: Math.max(0, along) };
  }

  /** Refresh x, z, y, heading and pitch of every car from its lane position. */
  place(): void {
    const a = this.tmp;
    const b = this.tmp2;
    for (const car of this.cars) {
      sampleLane(car.lane, car.d, a);
      car.x = a.x;
      car.z = a.z;
      car.y = a.y;
      car.psi = a.psi;
      sampleLane(car.lane, car.d + 2.5, a);
      sampleLane(car.lane, car.d - 2.5, b);
      car.pitch = Math.atan2(a.y - b.y, 5);
    }
  }
}
