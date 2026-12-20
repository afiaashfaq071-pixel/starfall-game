import { collideWalls, ARENA_HALF, CAR_RADIUS } from '../src/game/arena';
import { Game, type GameInput } from '../src/game/game';
import { DEFAULT_PARAMS, type VehicleParams } from '../src/game/params';
import {
  createState,
  driveAccel,
  frictionCircle,
  resetState,
  stepVehicle,
  tyreCurve,
  wheelAngle,
  type VehicleInput,
  type VehicleState,
} from '../src/game/vehicle';
import { inBand, note, ok, run, test } from './harness';

const DT = 1 / 60;
const KMH100 = 100 / 3.6;
const P: VehicleParams = { ...DEFAULT_PARAMS };
const deg = (r: number): number => (r * 180) / Math.PI;

function inp(steer = 0, throttle = 0, brake = 0, handbrake = false): VehicleInput {
  return { steer, throttle, brake, handbrake };
}
function run_(s: VehicleState, i: VehicleInput, seconds: number, p: VehicleParams = P): void {
  const n = Math.round(seconds / DT);
  for (let k = 0; k < n; k++) stepVehicle(s, i, p, DT);
}
function cruise(speed: number): VehicleState {
  const s = createState();
  s.u = speed;
  return s;
}

// Deterministic pseudo-random numbers so the fuzz tests are repeatable.
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Test 1: acceleration and braking ----
test('T1 acceleration 0-100 km/h', () => {
  const s = createState();
  let t = 0;
  while (s.u < KMH100 && t < 20) {
    stepVehicle(s, inp(0, 1), P, DT);
    t += DT;
  }
  inBand('0-100 km/h seconds', t, 4, 6.5);
});
test('T1 top speed', () => {
  const s = createState();
  run_(s, inp(0, 1), 60);
  inBand('top speed m/s', s.u, 35, 40);
});
test('T1 braking 100 km/h to 0', () => {
  const s = cruise(KMH100);
  let t = 0;
  while (s.u > 0.05 && t < 10) {
    stepVehicle(s, inp(0, 0, 1), P, DT);
    t += DT;
  }
  inBand('100-0 km/h seconds', t, 2.2, 3.5);
  ok(s.u >= 0, 'braking must not push the car backwards');
});
test('T1 braking from rest does not creep and coasting stops', () => {
  const s = cruise(10);
  run_(s, inp(), 60);
  inBand('coasting speed after 60 s', s.u, 0, 0.3);
});

// ---- Test 2: reverse ----
test('T2 reverse speed and control', () => {
  const s = createState();
  run_(s, inp(0, 0, 1), 12);
  inBand('reverse speed m/s (negative)', -s.u, 8, 10);
  ok(Math.abs(s.w) < 0.05, 'reverse in a straight line stays straight');
  run_(s, inp(0, 1), 1);
  ok(s.u > -8, 'throttle brakes a reversing car');
});

// ---- Test 3: steering ----
test('T3 low-speed turn radius', () => {
  const s = cruise(3);
  run_(s, inp(1, 0.25), 4);
  const radius = Math.abs(s.u / s.r);
  inBand('turn radius at ~3 m/s (m)', radius, 4, 6);
  ok(s.r > 0, 'steer right must give positive (right) yaw rate');
});
test('T3 steering direction in the world', () => {
  const s = cruise(15);
  run_(s, inp(1, 0.6), 2);
  ok(s.x < -0.5, 'steering right moves the car toward -x (its right when facing +z)');
  ok(s.psi < 0, 'steering right decreases heading');
});
test('T3 steering lock shrinks with speed', () => {
  const lo = createState();
  lo.u = 5;
  run_(lo, inp(1, 0.2), 1);
  const hi = createState();
  hi.u = 35;
  hi.steerS = 1;
  run_(hi, inp(1, 0.6), 0.02);
  ok(Math.abs(hi.delta) < Math.abs(lo.delta), `wheel angle at 35 m/s (${hi.delta}) must be smaller than at 5 m/s (${lo.delta})`);
  inBand('lock at 35 m/s (deg)', deg(Math.abs(hi.delta)), 6, 16);
});
test('T3 stationary with full steer stays still', () => {
  const s = createState();
  run_(s, inp(1), 3);
  inBand('speed after 3 s steering at rest', Math.hypot(s.u, s.w), 0, 0.05);
  inBand('yaw rate at rest', Math.abs(s.r), 0, 0.05);
});

// ---- Test 4: handbrake ----
test('T4 handbrake initiates a slide', () => {
  const s = cruise(20);
  s.throttleS = 0.6;
  run_(s, inp(0, 0.6), 0.5);
  const start = Math.hypot(s.u, s.w);
  let best = 0;
  let t = 0;
  while (t < 0.8) {
    stepVehicle(s, inp(1, 0.6, 0, true), P, DT);
    best = Math.max(best, Math.abs(s.beta));
    t += DT;
  }
  inBand('peak slip angle within 0.8 s (deg)', deg(best), 25, 90);
  inBand('speed kept (fraction)', Math.hypot(s.u, s.w) / start, 0.65, 1.1);
});
test('T4 handbrake at low speed does nothing wild', () => {
  const s = cruise(2);
  run_(s, inp(1, 0, 0, true), 2);
  ok(Math.abs(s.r) < 3, 'no violent spin at low speed');
});

// ---- Test 5: countersteer recovery ----
/** Handbrake drift at 20 m/s, held until the slide angle reaches 40 degrees. */
function driftTo40(p: VehicleParams): VehicleState {
  const s = cruise(20);
  s.throttleS = 0.6;
  run_(s, inp(0, 0.6), 0.5, p);
  run_(s, inp(1, 0.6, 0, true), 0.35, p);
  let t = 0;
  while (Math.abs(s.beta) < (40 * Math.PI) / 180 && t < 4) {
    stepVehicle(s, inp(1, 0.6), p, DT);
    t += DT;
  }
  return s;
}
/** A simple driver: steer toward the slide in proportion to its angle, with some throttle. */
function recover(p: VehicleParams): { tRecover: number; peak: number; endBeta: number } {
  const s = driftTo40(p);
  let peak = deg(Math.abs(s.beta));
  let tRecover = -1;
  let t = 0;
  while (t < 5) {
    stepVehicle(s, inp(Math.max(-1, Math.min(1, s.beta / 0.35)), 0.4), p, DT);
    t += DT;
    peak = Math.max(peak, deg(Math.abs(s.beta)));
    if (tRecover < 0 && deg(Math.abs(s.beta)) < 10) tRecover = t;
  }
  return { tRecover, peak, endBeta: deg(Math.abs(s.beta)) };
}
test('T5 countersteer recovers from 40 degrees and does not spin', () => {
  const r = recover(P);
  note(`    start 40 deg, peak ${r.peak.toFixed(1)} deg, slide angle at 5 s ${r.endBeta.toFixed(1)} deg`);
  ok(r.peak < 90, `slide angle reached ${r.peak.toFixed(1)} deg (spin)`);
  inBand('seconds until slide angle < 10 deg', r.tRecover < 0 ? 99 : r.tRecover, 0, 1.5);
  ok(r.endBeta < 10, 'must stay recovered, not swing into a new slide');
});
test('T5 the countersteer boost is what makes recovery possible', () => {
  const on = recover(P);
  const off = recover({ ...P, csBoost: 0 });
  note(`    boost on: ${on.tRecover.toFixed(2)} s; boost off: ${off.tRecover < 0 ? 'never recovers' : off.tRecover.toFixed(2) + ' s'}`);
  ok(off.tRecover < 0 || off.tRecover > on.tRecover, 'boost should speed up recovery');
});
test('T5 countersteer boost only acts toward the slide, not in ordinary corners', () => {
  const dTo = Math.abs(wheelAngle(1, 20, 5, 0, P)); // sliding right, steering right
  const dAway = Math.abs(wheelAngle(-1, 20, 5, 0, P));
  const dNone = Math.abs(wheelAngle(1, 20, 0, 0, P));
  const dCorner = Math.abs(wheelAngle(1, 3, 1.3 * 1.0, 1.0, P)); // kinematic corner: w = b r, rear slip = 0
  note(`    toward slide ${deg(dTo).toFixed(1)}, away ${deg(dAway).toFixed(1)}, no slide ${deg(dNone).toFixed(1)}, ordinary corner ${deg(dCorner).toFixed(1)} deg`);
  ok(dTo > dAway && Math.abs(dAway - dNone) < 1e-9, 'boost must apply only when steering into the slide');
  ok(Math.abs(dCorner - Math.abs(wheelAngle(1, 3, 0, 0, P))) < 1e-9, 'ordinary corner must get no boost');
});

// ---- Test 9: reset ----
test('T9 reset restores the start state', () => {
  const g = new Game();
  const gi: GameInput = { steer: 1, throttle: 1, brake: 0, handbrake: true, resetPressed: false, pausePressed: false };
  for (let i = 0; i < 300; i++) g.update(DT, gi);
  ok(g.state.u !== 0 && (g.state.x !== 0 || g.state.z !== 0), 'car should have moved');
  g.update(DT, { ...gi, resetPressed: true });
  const s = g.state;
  ok(s.x === 0 && s.z === 0 && s.psi === 0 && s.u === 0 && s.w === 0 && s.r === 0 && s.steerS === 0 && s.hbMult === 1, 'state not fully reset');
  ok(g.prev.x === 0 && g.prev.u === 0, 'previous state must also reset so drawing does not interpolate from the old position');
});
test('T9 pause freezes physics and unpause resumes', () => {
  const g = new Game();
  const gi: GameInput = { steer: 0, throttle: 1, brake: 0, handbrake: false, resetPressed: false, pausePressed: false };
  for (let i = 0; i < 60; i++) g.update(DT, gi);
  g.update(DT, { ...gi, pausePressed: true });
  const u = g.state.u;
  for (let i = 0; i < 60; i++) g.update(DT, gi);
  ok(g.paused && g.state.u === u, 'paused car must not change');
  g.update(DT, { ...gi, pausePressed: true });
  for (let i = 0; i < 30; i++) g.update(DT, gi);
  ok(!g.paused && g.state.u > u, 'unpaused car must accelerate again');
});

// ---- Invariants ----
test('INV friction circle can never be negative or non-finite (fuzz 200k)', () => {
  const r = rng(1);
  let minF = 1;
  for (let i = 0; i < 200000; i++) {
    const axr = (r() - 0.3) * 40;
    const cap = r() < 0.05 ? 0 : r() * 12;
    const f = frictionCircle(axr, cap, P);
    ok(Number.isFinite(f) && f >= 0, `bad factor ${f}`);
    minF = Math.min(minF, f);
  }
  inBand('minimum friction factor', minF, 0.31, 1);
  ok(Number.isNaN(frictionCircle(NaN, 5, P)) === false, 'NaN demand handled');
});
test('INV drive acceleration safeguard', () => {
  inBand('a_drive(0)', driveAccel(0, 1, P), 7.99, 8.01);
  inBand('a_drive(18.75)', driveAccel(18.75, 1, P), 7.99, 8.01);
  inBand('a_drive(38)', driveAccel(38, 1, P), 3.8, 4.1);
  for (let u = -60; u <= 60; u += 0.05) ok(Number.isFinite(driveAccel(u, 1, P)), `non-finite at ${u}`);
});
test('INV tyre curve is continuous, odd and bounded', () => {
  let prev = tyreCurve(-5, P.slideFrac);
  for (let x = -5; x <= 5; x += 0.001) {
    const v = tyreCurve(x, P.slideFrac);
    ok(Math.abs(v - prev) < 0.01 && Math.abs(v) <= 1, `jump at ${x}`);
    ok(Math.abs(tyreCurve(-x, P.slideFrac) + v) < 1e-12, 'not odd');
    prev = v;
  }
});
test('INV random states and inputs stay finite (fuzz)', () => {
  const r = rng(7);
  let worst = 0;
  for (let trial = 0; trial < 2000; trial++) {
    const s = createState();
    s.u = (r() - 0.5) * 120;
    s.w = (r() - 0.5) * 60;
    s.r = (r() - 0.5) * 12;
    s.psi = (r() - 0.5) * 6;
    for (let k = 0; k < 300; k++) {
      if (k % 20 === 0) {
        var i = inp(r() * 2 - 1, r(), r(), r() < 0.4);
      }
      stepVehicle(s, i!, P, DT);
      worst = Math.max(worst, Math.abs(s.u), Math.abs(s.w), Math.abs(s.r));
      ok(Number.isFinite(s.x + s.z + s.psi + s.u + s.w + s.r), `non-finite at trial ${trial} step ${k}`);
    }
    ok(s.faults === 0, `fault recovery triggered in trial ${trial}`);
  }
  note(`    largest |u|,|w|,|r| seen: ${worst.toFixed(1)}`);
});
test('INV kinematic blend is continuous across speed', () => {
  let maxJump = 0;
  for (let k = 0; k <= 24; k++) {
    const u = k * 0.5;
    const a = cruise(u);
    const b = cruise(u + 0.5);
    run_(a, inp(1), 0.02);
    run_(b, inp(1), 0.02);
    maxJump = Math.max(maxJump, Math.abs(a.r - b.r));
  }
  inBand('largest yaw-rate difference between neighbouring speeds (rad/s)', maxJump, 0, 1.0);
  const s = cruise(0.5);
  let flips = 0;
  let last = 0;
  for (let k = 0; k < 600; k++) {
    stepVehicle(s, inp(1, 0, 1), P, DT);
    const sg = Math.sign(s.u);
    if (last !== 0 && sg !== 0 && sg !== last) flips++;
    if (sg !== 0) last = sg;
  }
  note(`    speed sign changes while braking to a stop and then reversing: ${flips}`);
});
test('INV determinism: same inputs give identical results', () => {
  const run1 = (): number => {
    const s = createState();
    for (let k = 0; k < 600; k++) stepVehicle(s, inp(Math.sin(k / 30), 1, 0, k % 120 < 20), P, DT);
    return s.x * 1000 + s.z + s.psi + s.u;
  };
  ok(run1() === run1(), 'simulation is not deterministic');
});
test('INV physics cost per step', () => {
  const s = createState();
  const n = 200000;
  const t0 = Date.now();
  for (let k = 0; k < n; k++) stepVehicle(s, inp(Math.sin(k / 50), 1, 0, k % 300 < 30), P, DT);
  const ms = ((Date.now() - t0) / n) * 1000; // microseconds per step
  note(`    ${ms.toFixed(2)} microseconds per step on this machine (not a device result)`);
  ok(ms < 500, 'physics step should be far under 0.5 ms');
});
test('ARENA car stays inside the 200 m arena and bounces', () => {
  const s = createState();
  resetState(s, 0, 0, 0.3);
  let hits = 0;
  for (let k = 0; k < 60 * 60; k++) {
    stepVehicle(s, inp(0, 1), P, DT);
    if (collideWalls(s)) hits++;
    const lim = ARENA_HALF - CAR_RADIUS + 1e-9;
    ok(Math.abs(s.x) <= lim && Math.abs(s.z) <= lim, `left the arena at step ${k}`);
  }
  note(`    wall contacts in 60 s of driving: ${hits}`);
  ok(hits > 0, 'test should have reached a wall');
});

run();
