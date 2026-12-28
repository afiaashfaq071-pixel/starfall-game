import { collideWalls, ARENA_HALF, CAR_RADIUS } from '../src/game/arena';
import { Game, type GameInput } from '../src/game/game';
import { DEFAULT_PARAMS, type VehicleParams } from '../src/game/params';
import {
  assistShare,
  copyState,
  createState,
  driftIntent,
  driveAccel,
  frictionCircle,
  launchFactor,
  resetState,
  shapeSteer,
  stabilityTorque,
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

// ---- P2.1: handling stability and intentional drifting ----
// How the limits below are chosen. The tyre model peaks at alphaPk = 0.14 rad (8 deg) of slip and sliding grip is 75 % of the peak,
// so a rear slip angle well past 8 deg means the rear axle is sliding. The lateral acceleration both axles can give together is
// (muF wf + muR (1 - wf)) g, about 1.1 g. After a steering input is released, lateral velocity decays with the rear tyre's time
// constant, roughly u alphaPk / capR (about 1 s at 35 m/s), so four seconds is four time constants.
const ALPHA_PK = P.alphaPk;
const GRIP_AXLE_G = P.muF * P.wf + P.muR * (1 - P.wf);
const SPEEDS = [10, 15, 20, 25, 30, 35];

interface Metrics {
  s: VehicleState;
  maxAlphaR: number; // peak rear slip angle, rad
  maxBeta: number; // peak body slip angle, rad
  maxAy: number; // peak |u r|, m/s^2
  maxR: number;
  settle: number; // seconds after `releaseAt` until |r| < 0.1 and |beta| < 3 deg (-1: never)
  dPsiAfterRelease: number; // heading change from the release until the end, rad
}
type Driver = (t: number, s: VehicleState) => VehicleInput;

function drive(u0: number, driver: Driver, seconds: number, releaseAt = 0, p: VehicleParams = P, throttle0 = 0): Metrics {
  const s = createState();
  s.u = u0;
  s.throttleS = throttle0;
  const m: Metrics = { s, maxAlphaR: 0, maxBeta: 0, maxAy: 0, maxR: 0, settle: -1, dPsiAfterRelease: 0 };
  let psiRel = NaN;
  const n = Math.round(seconds / DT);
  for (let k = 0; k < n; k++) {
    const t = k * DT;
    if (Number.isNaN(psiRel) && t >= releaseAt) psiRel = s.psi;
    stepVehicle(s, driver(t, s), p, DT);
    ok(Number.isFinite(s.u + s.w + s.r + s.psi + s.drift), 'state must stay finite');
    m.maxAlphaR = Math.max(m.maxAlphaR, Math.abs(Math.atan2(s.w - p.b * s.r, Math.max(Math.abs(s.u), 1))));
    m.maxBeta = Math.max(m.maxBeta, Math.abs(s.beta));
    m.maxAy = Math.max(m.maxAy, Math.abs(s.u * s.r));
    m.maxR = Math.max(m.maxR, Math.abs(s.r));
    if (t >= releaseAt && m.settle < 0 && Math.abs(s.r) < 0.1 && Math.abs(s.beta) < (3 * Math.PI) / 180) m.settle = t - releaseAt;
  }
  let d = s.psi - psiRel;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  m.dPsiAfterRelease = d;
  return m;
}
/** Steer for `hold` seconds with full throttle, then release the wheel. `keepThrottle` says whether the throttle stays down. */
function steerThenRelease(steer: number, hold: number, keepThrottle: boolean): Driver {
  return (t) => inp(t < hold ? steer : 0, t < hold || keepThrottle ? 1 : 0);
}
/** A simple driver who catches a slide: steer toward the slide in proportion to its angle, with some throttle. */
const catcher = (s: VehicleState): VehicleInput => inp(Math.max(-1, Math.min(1, s.beta / 0.35)), 0.4);

test('P2.1 straight line: accelerating from rest and cruising give no rotation or sideways drift', () => {
  const a = drive(0, () => inp(0, 1), 10);
  ok(Math.abs(a.s.r) < 1e-9 && Math.abs(a.s.w) < 1e-9 && Math.abs(a.s.psi) < 1e-9, 'acceleration must not yaw the car');
  for (const u of SPEEDS) {
    const c = drive(u, () => inp(0, 0), 8);
    inBand(`no-input cruise at ${u} m/s: peak |r|`, c.maxR, 0, 1e-9);
    ok(Math.abs(c.s.psi) < 1e-9 && c.s.u > 0, 'no-input cruise keeps its heading and slows by drag only');
  }
});
test('P2.1 low-speed steering is smooth: no yaw overshoot and a steady turn', () => {
  const s = createState();
  s.u = 5;
  const rs: number[] = [];
  for (let k = 0; k < 180; k++) {
    stepVehicle(s, inp(0.5, 0.3), P, DT);
    rs.push(s.r);
  }
  const final = rs[rs.length - 1];
  ok(final > 0.1, 'turns the way it is steered');
  ok(Math.max(...rs) < final * 1.25, `yaw rate overshoots by more than 25 percent (${Math.max(...rs)} vs ${final})`);
  for (let k = 1; k < rs.length; k++) ok(Math.abs(rs[k] - rs[k - 1]) < 0.08, 'yaw rate must change smoothly from step to step');
});
test('P2.1 steering at 10 to 35 m/s respects the available grip', () => {
  for (const u of SPEEDS)
    for (const steer of [0.3, 0.5]) {
      const m = drive(u, () => inp(steer, 0.3), 3, 0, P, 0.3);
      inBand(`rear slip at ${u} m/s, steer ${steer} (deg)`, deg(m.maxAlphaR), 0, deg(1.5 * ALPHA_PK));
      inBand(`lateral accel at ${u} m/s, steer ${steer} (g)`, m.maxAy / 9.81, 0, GRIP_AXLE_G * 1.15);
      ok(m.s.r > 0, 'steers the right way');
    }
});
test('P2.1 steering release with throttle held: no spin, rotation dies away', () => {
  for (const u of SPEEDS)
    for (const [steer, hold] of [[1, 0.3], [1, 0.6], [0.5, 1], [0.5, 2], [0.3, 2]] as const) {
      const m = drive(u, steerThenRelease(steer, hold, true), 7, hold);
      const tag = `u=${u} steer=${steer} hold=${hold}s`;
      ok(deg(m.maxBeta) < 20, `${tag}: slip angle ${deg(m.maxBeta).toFixed(1)} deg is a spin, not grip driving`);
      // 2.5 x alphaPk is where the tyre curve has finished falling to sliding grip: beyond it the rear axle is fully sliding.
      ok(deg(m.maxAlphaR) < deg(2.5 * ALPHA_PK), `${tag}: rear slip ${deg(m.maxAlphaR).toFixed(1)} deg means the rear axle is fully sliding`);
      ok(m.settle >= 0 && m.settle < 4, `${tag}: still rotating or sliding 4 s after release (settle ${m.settle})`);
      ok(Math.abs(m.dPsiAfterRelease) < (30 * Math.PI) / 180, `${tag}: turned ${deg(Math.abs(m.dPsiAfterRelease)).toFixed(0)} deg after the wheel was released`);
    }
  const worst = drive(25, steerThenRelease(1, 0.4, true), 7, 0.4);
  note(`    25 m/s, full steer 0.4 s then release, throttle held: peak slip ${deg(worst.maxBeta).toFixed(1)} deg, settled after ${worst.settle.toFixed(2)} s, turned ${deg(Math.abs(worst.dPsiAfterRelease)).toFixed(0)} deg after release (before P2.1: spin to 77 deg)`);
});
test('P2.1 steering release with throttle lifted: no spin, rotation dies away', () => {
  for (const u of SPEEDS)
    for (const [steer, hold] of [[1, 0.3], [1, 0.6], [0.5, 1], [0.5, 2], [0.3, 2]] as const) {
      const m = drive(u, steerThenRelease(steer, hold, false), 7, hold);
      const tag = `u=${u} steer=${steer} hold=${hold}s`;
      ok(deg(m.maxBeta) < 20, `${tag}: slip angle ${deg(m.maxBeta).toFixed(1)} deg is a spin`);
      ok(m.settle >= 0 && m.settle < 4, `${tag}: still rotating or sliding 4 s after release (settle ${m.settle})`);
      ok(Math.abs(m.dPsiAfterRelease) < (30 * Math.PI) / 180, `${tag}: turned ${deg(Math.abs(m.dPsiAfterRelease)).toFixed(0)} deg after release`);
    }
});
test('P2.1 sustained full steering with full power is a slide, not a spin, and recovers on release', () => {
  // Full lock plus full throttle is a deliberate input. It may slide, but only to a bounded angle, and releasing must recover.
  for (const u of SPEEDS) {
    const m = drive(u, steerThenRelease(1, 1.5, true), 8, 1.5);
    ok(deg(m.maxBeta) < 60, `u=${u}: slide angle ${deg(m.maxBeta).toFixed(1)} deg reached spin territory`);
    ok(m.settle >= 0 && m.settle < 4, `u=${u}: not recovered 4 s after releasing the wheel`);
  }
});
test('P2.1 braking: straight braking stays straight, braking in a corner does not spin the car', () => {
  for (const u of SPEEDS) {
    const b = drive(u, () => inp(0, 0, 1), 1.5);
    inBand(`straight braking at ${u} m/s: peak |r|`, b.maxR, 0, 1e-9);
    for (const steer of [0.3, 0.5]) {
      const c = drive(u, (t) => inp(t < 0.5 ? 0 : steer, 0, t < 0.5 ? 0 : 1), 2.5);
      // measured while still moving at speed: slip angles are meaningless as the car stops
      ok(deg(c.maxBeta) < 15, `u=${u} steer=${steer}: braking in a corner reached ${deg(c.maxBeta).toFixed(1)} deg of slip`);
    }
    const rel = drive(u, (t) => inp(t < 1.5 && t >= 0.5 ? 0.5 : 0, 0, t >= 0.5 ? 1 : 0), 3.5, 1.5);
    ok(deg(rel.maxBeta) < 15, `u=${u}: releasing the wheel while braking produced ${deg(rel.maxBeta).toFixed(1)} deg of slip`);
  }
});
test('P2.1 intentional drift by handbrake: the slide develops and countersteering recovers it', () => {
  for (const u of [20, 25, 30]) {
    const s = createState();
    s.u = u;
    s.throttleS = 0.6;
    let peak = 0;
    let slidingTime = 0;
    for (let k = 0; k < 2.5 * 60; k++) {
      const t = k * DT;
      stepVehicle(s, inp(t < 0.5 ? 0 : 1, 0.6, 0, t >= 0.5 && t < 0.85), P, DT);
      peak = Math.max(peak, Math.abs(s.beta));
      if (Math.abs(Math.atan2(s.w - P.b * s.r, Math.max(s.u, 1))) > 1.5 * ALPHA_PK) slidingTime += DT;
    }
    ok(deg(peak) >= 25, `u=${u}: handbrake drift only reached ${deg(peak).toFixed(1)} deg`);
    ok(slidingTime >= 0.5, `u=${u}: the rear axle slid for only ${slidingTime.toFixed(2)} s, so it was not a drift`);
    let t = 0;
    let rec = -1;
    let peak2 = 0;
    while (t < 4) {
      const i = catcher(s);
      stepVehicle(s, i, P, DT);
      t += DT;
      peak2 = Math.max(peak2, Math.abs(s.beta));
      if (rec < 0 && Math.abs(s.beta) < (10 * Math.PI) / 180) rec = t;
    }
    ok(rec >= 0 && rec < 1.5, `u=${u}: countersteering did not bring the slide under 10 deg in 1.5 s (${rec})`);
    ok(deg(peak2) < 75, `u=${u}: spin during recovery`);
    ok(deg(Math.abs(s.beta)) < 5, `u=${u}: not straight again after recovery`);
  }
});
test('P2.1 intentional drift by full steer and power (the only way to drift on touch controls)', () => {
  for (const u of [15, 20, 25, 30]) {
    const m = drive(u, (t, s) => (t < 2 ? inp(1, 1) : catcher(s)), 7, 2, P, 1);
    ok(deg(m.maxBeta) >= 20, `u=${u}: held full steer and power never produced a drift (${deg(m.maxBeta).toFixed(1)} deg)`);
    ok(deg(m.maxBeta) < 70, `u=${u}: drift became a spin (${deg(m.maxBeta).toFixed(1)} deg)`);
    ok(m.settle >= 0 && m.settle < 3, `u=${u}: countersteering did not recover the drift (${m.settle})`);
  }
});
test('P2.1 a drift that the driver abandons (wheel and pedals released) returns to stable motion', () => {
  const s = createState();
  s.u = 25;
  s.throttleS = 0.6;
  for (let k = 0; k < 2.2 * 60; k++) {
    const t = k * DT;
    stepVehicle(s, inp(t < 0.5 ? 0 : 1, 0.6, 0, t >= 0.5 && t < 0.85), P, DT);
  }
  ok(Math.abs(s.beta) > (20 * Math.PI) / 180, 'precondition: the car must be in a drift');
  let peak = 0;
  let settle = -1;
  for (let k = 0; k < 6 * 60; k++) {
    stepVehicle(s, inp(0, 0), P, DT);
    peak = Math.max(peak, Math.abs(s.beta));
    if (settle < 0 && Math.abs(s.r) < 0.1 && Math.abs(s.beta) < (3 * Math.PI) / 180) settle = k * DT;
  }
  ok(deg(peak) < 75, `abandoned drift spun (${deg(peak).toFixed(1)} deg)`);
  ok(settle >= 0 && settle < 5, `abandoned drift did not settle (settle ${settle})`);
});
test('P2.1 repeated random input changes leave no growing state', () => {
  for (const seed of [1, 2, 3]) {
    const rnd = rng(seed);
    const s = createState();
    s.u = 20;
    let hold = 0;
    let cur = inp();
    for (let k = 0; k < 60 * 60; k++) {
      if (hold <= 0) {
        cur = inp(rnd() * 2 - 1, rnd() < 0.7 ? 1 : 0, rnd() < 0.15 ? 1 : 0, rnd() < 0.05);
        hold = Math.floor(rnd() * 40) + 1;
      }
      hold--;
      stepVehicle(s, cur, P, DT);
      ok(Number.isFinite(s.u + s.w + s.r + s.psi + s.steerS + s.throttleS + s.hbMult + s.delta + s.drift + s.beta), 'finite');
      ok(Math.abs(s.r) < 4 && Math.abs(s.w) < 60 && s.drift >= 0 && s.drift <= 1, `state grew out of range (r ${s.r}, w ${s.w}, drift ${s.drift})`);
    }
    ok(s.faults === 0, 'the NaN guard must never have been needed');
    for (let k = 0; k < 15 * 60; k++) stepVehicle(s, inp(0, 0), P, DT);
    ok(Math.abs(s.r) < 0.02 && Math.abs(s.drift) < 1e-6, `after 15 s of no input the car must be calm (r ${s.r}, drift ${s.drift})`);
  }
});
test('P2.1 stability assist: it reads intent from behaviour, and its pull is progressive and bounded', () => {
  // Intent
  const none = driftIntent(0, 0.5, 25, -4, -0.15, 1, P);
  ok(none === 0, 'a released wheel is not drift intent');
  ok(driftIntent(0, 0, 20, 0, 0, P.hbRearMult, P) === 1, 'handbrake is drift intent');
  ok(driftIntent(-1, 0.4, 20, -4, -0.3, 1, P) >= 0.99, 'steering toward the rear slide (countersteer) is drift intent');
  ok(driftIntent(1, 1, 25, 0, 0, 1, P) >= 0.99, 'full steering and full power at speed is drift intent');
  ok(driftIntent(0.3, 0, 25, -1, 0, 1, P) < 0.2, 'light steering without power is not drift intent');
  // Even with full intent, a deep slide gets the full assist back
  ok(assistShare(1, 0.1, P) < 1e-9, 'a drift of moderate angle is left alone');
  ok(assistShare(1, 1.3, P) > 0.999, 'a slide beyond the ceiling gets the full assist whatever the intent');
  ok(assistShare(0, 0.5, P) === 1, 'with no intent the assist is full');
  // Torque
  const wantedDelta = Math.atan((2.6 * 0.2) / 25); // the wheel angle that asks for r = 0.2 at 25 m/s
  ok(stabilityTorque(0.2, 25, wantedDelta, 1, P) === 0, 'no pull while the car turns as asked');
  const t = stabilityTorque(0.9, 25, 0, 1, P);
  ok(t < 0 && stabilityTorque(-0.9, 25, 0, 1, P) > 0, 'the pull opposes unwanted rotation in both directions');
  ok(stabilityTorque(0.9, 25, 0, 0, P) === 0, 'no pull when the share is zero (deliberate drift)');
  ok(stabilityTorque(0.9, 2, 0, 1, P) === 0, 'no pull at crawling speed, where slip angles mean nothing');
  ok(Math.abs(stabilityTorque(0.6, 25, 0, 1, P)) < Math.abs(stabilityTorque(1.2, 25, 0, 1, P)), 'a bigger error gets a bigger pull (progressive)');
  // One step never removes more than part of the excess, so there is no snapping and no overshoot
  const r0 = 0.9;
  const rLim = (P.stabAy * Math.min(P.muF, P.muR) * 9.81) / 25;
  const excess = r0 - P.stabTol * rLim;
  const dr = Math.abs(t) * DT;
  ok(dr < excess * 0.6 && dr > 0, `one step removes ${dr.toFixed(4)} rad/s of a ${excess.toFixed(3)} excess: must be a fraction, not a reset`);
});
test('P2.1 steering curve: unchanged at full lock, gentler for small inputs at speed', () => {
  ok(Math.abs(shapeSteer(1, 30, P) - 1) < 1e-12 && Math.abs(shapeSteer(-1, 30, P) + 1) < 1e-12, 'full lock is unchanged');
  ok(shapeSteer(0.2, 30, P) < 0.2 && shapeSteer(0.2, 30, P) > 0, 'small inputs are reduced at speed');
  ok(Math.abs(shapeSteer(0.2, 2, P) - 0.2) < 1e-12, 'no change when crawling');
  ok(shapeSteer(0.3, 30, P) < shapeSteer(0.5, 30, P) && shapeSteer(-0.3, 30, P) > shapeSteer(-0.5, 30, P), 'monotonic and odd');
});
test('P2.1 reset clears the drift permission', () => {
  const s = createState();
  s.drift = 0.8;
  resetState(s);
  ok(s.drift === 0, 'reset must clear drift');
  const c = createState();
  s.drift = 0.4;
  copyState(s, c);
  ok(c.drift === 0.4, 'copyState must carry drift');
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

// ---- Progressive acceleration (launch smoothing) ----
const LEGACY: VehicleParams = { ...DEFAULT_PARAMS, throttleRise: DEFAULT_PARAMS.throttleRate, launchFrac: 1 }; // the behaviour before the change: instant push, full acceleration from a standstill
function launchTrace(p: VehicleParams, dt: number, seconds: number): { u: number[]; a: number[]; jerk: number } {
  const s = createState();
  const u: number[] = [];
  const a: number[] = [];
  let prevU = 0;
  let prevA = 0;
  let jerk = 0;
  const n = Math.round(seconds / dt);
  for (let k = 0; k < n; k++) {
    stepVehicle(s, inp(0, 1), p, dt);
    const acc = (s.u - prevU) / dt;
    if (k > 1) jerk = Math.max(jerk, Math.abs(acc - prevA) / dt);
    u.push(s.u);
    a.push(acc);
    prevA = acc;
    prevU = s.u;
  }
  return { u, a, jerk };
}
test('ACCEL the push builds progressively: jerk is limited and speed only rises', () => {
  const now = launchTrace(P, DT, 6);
  const old = launchTrace(LEGACY, DT, 6);
  note(`    peak jerk: ${old.jerk.toFixed(0)} m/s^3 before, ${now.jerk.toFixed(0)} m/s^3 now; acceleration at 0.25 s: ${old.a[14].toFixed(1)} -> ${now.a[14].toFixed(1)} m/s^2, speed at 1 s: ${old.u[59].toFixed(1)} -> ${now.u[59].toFixed(1)} m/s`);
  ok(old.jerk > 40, 'the legacy parameters should show the old abrupt start');
  ok(now.jerk < 20, `peak jerk ${now.jerk.toFixed(1)} m/s^3 must stay below 20`);
  ok(now.a[14] < 0.5 * Math.max(...now.a), 'acceleration after 0.25 s is still well below its peak');
  for (let k = 1; k < now.u.length; k++) ok(now.u[k] >= now.u[k - 1] - 1e-9, `speed must not drop while the throttle is held (step ${k})`);
  inBand('0-100 km/h seconds (still a quick car)', (() => { const s = createState(); let t = 0; while (s.u < KMH100 && t < 20) { stepVehicle(s, inp(0, 1), P, DT); t += DT; } return t; })(), 4, 6.5);
});
test('ACCEL launch factor is speed-based, smooth and reaches 1', () => {
  ok(Math.abs(launchFactor(0, P) - P.launchFrac) < 1e-12, 'standstill gives launchFrac');
  ok(Math.abs(launchFactor(P.launchSpeed, P) - 1) < 1e-12 && Math.abs(launchFactor(40, P) - 1) < 1e-12, 'full acceleration from launchSpeed on');
  let prev = launchFactor(-5, P);
  for (let u = -5; u <= 20; u += 0.05) { const f = launchFactor(u, P); ok(f >= prev - 1e-12 && f <= 1 + 1e-12 && f >= P.launchFrac - 1e-12, `monotonic, bounded at ${u}`); prev = f; }
  inBand('driveAccel contract unchanged: a_drive(0)', driveAccel(0, 1, P), 7.99, 8.01);
});
test('ACCEL the top speed is unchanged', () => {
  const a = createState();
  const b = createState();
  const T = Math.round(60 / DT);
  for (let k = 0; k < T; k++) { stepVehicle(a, inp(0, 1), P, DT); stepVehicle(b, inp(0, 1), LEGACY, DT); }
  note(`    speed after 60 s at full throttle: ${a.u.toFixed(2)} m/s now, ${b.u.toFixed(2)} m/s before; maxSpeed clamp ${P.maxSpeed}`);
  ok(Math.abs(a.u - b.u) < 0.05, 'same terminal speed');
  ok(a.u <= P.maxSpeed, 'never above the clamp');
});
test('ACCEL does not depend on the step rate', () => {
  const at = (hz: number): number => launchTrace(P, 1 / hz, 4).u[Math.round(4 * hz) - 1];
  const u30 = at(30);
  const u60 = at(60);
  const u120 = at(120);
  note(`    speed after 4 s: ${u30.toFixed(2)} (30 Hz), ${u60.toFixed(2)} (60 Hz), ${u120.toFixed(2)} (120 Hz)`);
  ok(Math.abs(u30 - u60) / u60 < 0.02 && Math.abs(u120 - u60) / u60 < 0.02, 'within 2 percent across step rates');
});
test('ACCEL releasing the accelerator behaves as before', () => {
  const s = createState();
  s.u = 20;
  s.throttleS = 1;
  stepVehicle(s, inp(0, 0), P, DT);
  ok(Math.abs(s.throttleS - (1 - P.throttleRate * DT)) < 1e-9, `throttle falls at the unchanged release rate (${s.throttleS})`);
  const a = cruise(20);
  const b = cruise(20);
  a.throttleS = 1;
  b.throttleS = 1;
  run_(a, inp(0, 0), 3, P);
  run_(b, inp(0, 0), 3, LEGACY);
  ok(Math.abs(a.u - b.u) < 1e-9, 'coasting after release is identical');
});
test('ACCEL braking and reverse are not affected', () => {
  const stop = (p: VehicleParams): number => { const s = cruise(25); let d = 0; for (let k = 0; k < 600 && s.u > 0.05; k++) { stepVehicle(s, inp(0, 0, 1), p, DT); d += s.u * DT; } return d; };
  const dn = stop(P);
  const dold = stop(LEGACY);
  note(`    braking distance from 25 m/s: ${dn.toFixed(2)} m now, ${dold.toFixed(2)} m before`);
  ok(Math.abs(dn - dold) < 1e-9, 'braking identical');
  const rev = (p: VehicleParams): number => { const s = createState(); run_(s, inp(0, 0, 1), 3, p); return s.u; };
  ok(rev(P) < -3 && Math.abs(rev(P) - rev(LEGACY)) < 1e-9, `reverse identical (${rev(P).toFixed(2)} m/s after 3 s)`);
  const steer = (p: VehicleParams): number => { const s = cruise(15); s.throttleS = 0.5; run_(s, inp(1, 0.5), 2, p); return s.psi; };
  ok(Number.isFinite(steer(P)) && Math.abs(steer(P)) > 0.1, 'steering with throttle still turns the car');
});

run();
