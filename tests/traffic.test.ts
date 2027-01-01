import { murreeNetwork } from '../src/game/murree-map';
import { Traffic, sampleLane, type LaneSample } from '../src/game/traffic';
import { inBand, note, ok, run, test } from './harness';

const net = murreeNetwork();
const main = net.roadById('route-b');

test('TRF lanes are smooth curves that stay inside their own half of the road', () => {
  const t = new Traffic(main);
  ok(t.lanes.length === 4, 'four lanes');
  const out: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  let worstExcess = -Infinity;
  for (const lane of t.lanes) {
    ok(Math.abs(lane.length - main.pts[main.pts.length - 1].s) < 80, `lane ${lane.index} is about as long as the road`);
    for (let d = 0; d < lane.length; d += 7) {
      sampleLane(lane, d, out);
      worstExcess = Math.max(worstExcess, net.excessAt(out.x, out.z));
    }
  }
  note(`    worst lane point excess over the asphalt edge: ${worstExcess.toFixed(2)} m (negative = inside)`);
  ok(worstExcess < -1, 'every lane point is on the asphalt, at least 1 m from its edge');
  // consecutive samples change heading gradually
  const a: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  const b: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  let worstTurn = 0;
  for (const lane of t.lanes) for (let d = 0; d < lane.length - 1; d += 1) {
    sampleLane(lane, d, a);
    sampleLane(lane, d + 1, b);
    let dp = Math.abs(b.psi - a.psi);
    if (dp > Math.PI) dp = 2 * Math.PI - dp;
    worstTurn = Math.max(worstTurn, dp);
  }
  inBand('largest heading change per metre (rad)', worstTurn, 0, 0.12);
});

test('TRF opposite lanes drive in opposite directions', () => {
  const t = new Traffic(main);
  const out: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  const a: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  sampleLane(t.lanes[0], 400, out);
  sampleLane(t.lanes[2], t.lanes[2].length - 400, a);
  const diff = Math.abs(Math.atan2(Math.sin(out.psi - a.psi), Math.cos(out.psi - a.psi)));
  inBand('heading difference between the two directions (rad)', diff, Math.PI - 0.3, Math.PI + 0.3);
});

test('TRF ten simulated minutes: cars never overlap and keep a safe gap', () => {
  const t = new Traffic(main, 11, 10);
  let moved = 0;
  for (let i = 0; i < 60 * 600; i++) {
    t.update(1 / 60);
    if (i % 600 === 0) for (const c of t.cars) if (c.v > 0.1) moved++;
  }
  note(`    smallest bumper gap seen: ${t.minGapSeen.toFixed(2)} m`);
  ok(t.minGapSeen >= 0.5, `no overlap (gap ${t.minGapSeen})`);
  ok(moved > 100, 'cars were driving');
  // also check the final positions lane by lane
  for (const lane of t.lanes) {
    const list = t.cars.filter((c) => c.lane === lane && !c.parked).sort((a, b) => a.d - b.d);
    for (let i = 1; i < list.length; i++) ok(list[i].d - list[i - 1].d - (list[i].length + list[i - 1].length) / 2 > 0.3, `lane ${lane.index} cars ${i - 1},${i} do not overlap`);
  }
});

test('TRF cars have different speeds, and a fast car stuck behind a slow one slows down to follow it', () => {
  const t = new Traffic(main, 3, 6);
  const v0s = new Set(t.cars.map((c) => Math.round(c.v0)));
  ok(v0s.size >= 6, `varied wanted speeds (${v0s.size} distinct)`);
  const lane = t.lanes[0];
  const cars = t.cars.filter((c) => c.lane === lane).sort((a, b) => a.d - b.d);
  const slow = cars[1];
  const fast = cars[0];
  // put a fast car 40 m behind a slow one
  const slowCar = slow as { d: number; v: number };
  const fastCar = fast as { d: number; v: number };
  for (const c of cars) if (c !== slow && c !== fast) (c as { d: number }).d += 5000; // park the rest far ahead
  slowCar.d = 1000;
  slowCar.v = 5;
  fastCar.d = 960;
  fastCar.v = 19;
  Object.assign(slow, { v0: 5 });
  Object.assign(fast, { v0: 22 });
  for (let i = 0; i < 60 * 40; i++) t.update(1 / 60);
  note(`    follower speed ${fast.v.toFixed(2)} m/s, leader ${slow.v.toFixed(2)} m/s`);
  ok(Math.abs(fast.v - slow.v) < 1.2, 'the follower settles at the leader speed');
  ok(slow.d - fast.d - (slow.length + fast.length) / 2 > 3, 'with a safe gap');
});

test('TRF cars stop behind the player, and cars leaving the end of a lane come back in at the start', () => {
  const t = new Traffic(main, 5, 3);
  const lane = t.lanes[0];
  const car = t.cars.find((c) => c.lane === lane)!;
  const o: LaneSample = { x: 0, z: 0, y: 0, psi: 0 };
  for (const c of t.cars) if (c !== car) (c as { d: number }).d += 3000;
  (car as { d: number }).d = 500;
  t.update(0.001);
  sampleLane(lane, 560, o);
  const player = { x: o.x, z: o.z, psi: o.psi, u: 0 };
  for (let i = 0; i < 60 * 30; i++) t.update(1 / 60, player);
  ok(car.d < 560 - 3.5, `the car stopped behind the player (d=${car.d.toFixed(1)})`);
  ok(560 - car.d - car.length / 2 - 2.4 > 0.5, 'without touching the player');
  // run a long time: nobody is lost
  const t2 = new Traffic(main, 8, 4);
  for (let i = 0; i < 60 * 900; i++) t2.update(1 / 30 * 0.5);
  ok(t2.cars.filter((c) => !c.parked).length >= t2.cars.length - 2, 'cars keep circulating');
  ok(t2.cars.every((c) => Number.isFinite(c.x + c.z + c.y + c.psi)), 'finite positions');
});

void run();
