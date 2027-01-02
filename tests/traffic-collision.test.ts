import { bodyCircles, collideWithTraffic, PLAYER_CIRCLE_R } from '../src/game/traffic-collision';
import type { TrafficCar } from '../src/game/traffic';
import { createState, type VehicleState } from '../src/game/vehicle';
import { ok, run, test } from './harness';

const car = (x: number, z: number, psi: number, v: number, kind: 0 | 1 = 0): TrafficCar =>
  ({ id: 1, kind, length: kind === 0 ? 4.5 : 8.6, width: kind === 0 ? 1.85 : 2.3, colour: 0, v0: v, lane: null as never, d: 0, v, parked: false, x, z, y: 0, psi, pitch: 0 }) as TrafficCar;

/** Smallest centre distance minus the touching distance over all circle pairs; negative means overlapping. */
function clearance(s: VehicleState, c: TrafficCar): number {
  const { r, offs } = bodyCircles(c.length, c.width);
  let m = Infinity;
  for (const po of [-1.4, 0, 1.4]) for (const co of offs) {
    const d = Math.hypot(s.x + Math.sin(s.psi) * po - (c.x + Math.sin(c.psi) * co), s.z + Math.cos(s.psi) * po - (c.z + Math.cos(c.psi) * co));
    m = Math.min(m, d - (r + PLAYER_CIRCLE_R));
  }
  return m;
}

/** Drive the player into a traffic car for 3 s of 1/120 s steps from the given pose and speed, moving the car along. */
function drive(c: TrafficCar, px: number, pz: number, psi: number, u: number): { s: VehicleState; minClear: number; hits: number } {
  const s = createState();
  s.x = px; s.z = pz; s.psi = psi; s.u = u;
  let minClear = Infinity;
  let hits = 0;
  for (let i = 0; i < 360; i++) {
    const dt = 1 / 120;
    s.x += (Math.sin(s.psi) * s.u - Math.cos(s.psi) * s.w) * dt;
    s.z += (Math.cos(s.psi) * s.u + Math.sin(s.psi) * s.w) * dt;
    c.x += Math.sin(c.psi) * c.v * dt;
    c.z += Math.cos(c.psi) * c.v * dt;
    if (collideWithTraffic(s, [c])) hits++;
    minClear = Math.min(minClear, clearance(s, c));
  }
  return { s, minClear, hits };
}

test('TC rear-ending a slower car at 45 m/s: never overlaps, closing speed is removed', () => {
  const c = car(0, 40, 0, 15);
  const r = drive(c, 0, 0, 0, 45);
  ok(r.hits > 0, 'contact happened');
  ok(r.minClear > -0.02, `no overlap (${r.minClear.toFixed(3)})`);
  ok(r.s.u < 22, `speed after ${r.s.u.toFixed(1)}`);
});

test('TC head-on against oncoming traffic, from the side and at an angle, at several speeds', () => {
  for (const u of [5, 15, 30, 55]) {
    for (const psi of [0, 0.4, -0.4, Math.PI / 2]) {
      const c = car(0, 60, Math.PI, 14);
      const px = psi === Math.PI / 2 ? -40 : -Math.sin(psi) * 30;
      const pz = psi === Math.PI / 2 ? 60 : 60 - Math.cos(psi) * 30;
      const r = drive(c, px, pz, psi, u);
      ok(r.minClear > -0.05, `u=${u} psi=${psi.toFixed(2)} clearance ${r.minClear.toFixed(3)}`);
    }
  }
});

test('TC a truck is as solid as a car along its whole length (side swipes at every position)', () => {
  for (let z = 31; z <= 36; z += 1) {
    const c = car(0, 30, 0, 10, 1);
    const s = createState();
    s.x = -5; s.z = z; s.psi = 0; s.u = 0; s.w = -12; // w is right-positive, so negative is to the left, i.e. +x... sign checked by the overlap test below
    let min = Infinity;
    for (let i = 0; i < 240; i++) {
      s.x += (Math.sin(s.psi) * s.u - Math.cos(s.psi) * s.w) / 120;
      s.z += (Math.cos(s.psi) * s.u + Math.sin(s.psi) * s.w) / 120;
      c.z += 10 / 120;
      collideWithTraffic(s, [c]);
      min = Math.min(min, clearance(s, c));
    }
    ok(min > -0.05, `z=${z} clearance ${min.toFixed(3)}`);
    ok(s.x < 3, `z=${z} stayed on its own side (x=${s.x.toFixed(2)})`);
  }
});

test('TC no contact, no change; parked cars are ignored', () => {
  const s = createState();
  s.x = 10; s.z = 0; s.u = 20;
  ok(!collideWithTraffic(s, [car(0, 0, 0, 10)]) && s.u === 20 && s.x === 10, 'far away');
  const p = car(10, 0, 0, 0);
  (p as { parked: boolean }).parked = true;
  ok(!collideWithTraffic(s, [p]), 'parked ignored');
});

run();
