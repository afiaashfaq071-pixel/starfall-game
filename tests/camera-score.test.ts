import { CameraRig } from '../src/game/camera-rig';
import { DriftScorer, DEFAULT_SCORE } from '../src/game/drift-score';
import { Game, type GameInput } from '../src/game/game';
import { inBand, note, ok, run, test } from './harness';

const DT = 1 / 60;
const D2R = Math.PI / 180;

// ---- Test 10: chase camera ----
test('T10 camera converges behind the car and keeps its distance', () => {
  const c = new CameraRig();
  c.snap(0, 0, 0);
  for (let i = 0; i < 120; i++) c.update(1 / 30, 10, 20, 1.2, 0, 0); // car heading 1.2 rad, standing
  inBand('yaw error after 4 s (rad)', Math.abs(c.yaw - 1.2), 0, 0.01);
  inBand('distance behind the car (m)', Math.hypot(c.x - 10, c.z - 20), 6.9, 7.1);
  inBand('camera height (m)', c.y, 2.7, 2.9);
});
test('T10 camera takes the short way around the +-pi wrap', () => {
  const c = new CameraRig();
  c.snap(0, 0, 3.0);
  let maxStep = 0;
  let prev = c.yaw;
  for (let i = 0; i < 90; i++) {
    c.update(1 / 30, 0, 0, -3.0, 0, 0); // heading flips across pi: the shortest turn is only 0.28 rad
    let d = c.yaw - prev;
    if (d > Math.PI) d -= 2 * Math.PI;
    if (d < -Math.PI) d += 2 * Math.PI;
    maxStep = Math.max(maxStep, Math.abs(d));
    prev = c.yaw;
  }
  inBand('largest yaw change in one frame (rad)', maxStep, 0, 0.2);
});
test('T10 in a drift the camera leans toward the travel direction', () => {
  const c = new CameraRig();
  c.snap(0, 0, 0);
  // Heading 0; the car slides to the car-left (w negative = left): travel direction is toward +x.
  for (let i = 0; i < 90; i++) c.update(1 / 30, 0, 0, 0, 20, -12);
  const course = Math.atan2(-(-12) * Math.cos(0) + 0, 20); // vx = -w*cos(psi) = 12, vz = 20
  note(`    camera yaw ${c.yaw.toFixed(3)} rad, heading 0, travel direction ${course.toFixed(3)} rad`);
  ok(c.yaw > 0.05 && c.yaw < course, 'yaw must lie between the heading and the travel direction');
});
test('T10 camera is frame-rate independent and survives bad frame times', () => {
  const a = new CameraRig();
  const b = new CameraRig();
  a.snap(0, 0, 0);
  b.snap(0, 0, 0);
  for (let i = 0; i < 30; i++) a.update(1 / 30, 0, 0, 1, 0, 0);
  for (let i = 0; i < 60; i++) b.update(1 / 60, 0, 0, 1, 0, 0);
  inBand('yaw difference between 30 and 60 FPS after 1 s', Math.abs(a.yaw - b.yaw), 0, 0.02);
  for (const dt of [0, -1, NaN, Infinity, 5]) {
    a.update(dt, 1, 1, 0.5, 5, 1);
    ok(Number.isFinite(a.yaw + a.x + a.y + a.z + a.fov), `non-finite camera for dt=${dt}`);
  }
});
test('T10 field of view widens with speed within 60-68', () => {
  const c = new CameraRig();
  c.snap(0, 0, 0);
  for (let i = 0; i < 120; i++) c.update(1 / 30, 0, 0, 0, 40, 0);
  inBand('fov at 40 m/s', c.fov, 67.5, 68);
  const d = new CameraRig();
  d.snap(0, 0, 0);
  for (let i = 0; i < 120; i++) d.update(1 / 30, 0, 0, 0, 2, 0);
  inBand('fov at 2 m/s', d.fov, 60, 60.1);
});

// ---- Test 11: drift scoring ----
function feed(s: DriftScorer, seconds: number, u: number, betaDeg: number, r = 1, wall = false): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) s.update(DT, u, betaDeg * D2R, r, wall);
}
test('T11 straight driving and small angles never score', () => {
  const s = new DriftScorer();
  feed(s, 10, 30, 0, 0);
  feed(s, 10, 30, 8, 0.5);
  ok(s.total === 0 && s.chain === 0 && s.state === 'idle', 'no score expected');
  feed(s, 10, 5, 40, 1); // too slow
  ok(s.total === 0 && s.state === 'idle', 'no score below the minimum speed');
});
test('T11 a drift qualifies after 0.4 s and then scores', () => {
  const s = new DriftScorer();
  feed(s, 0.3, 20, 40);
  ok(s.state === 'qualifying' && s.chain === 0, 'still qualifying at 0.3 s');
  feed(s, 0.2, 20, 40);
  ok(s.state === 'active', 'active after 0.4 s');
  const c0 = s.chain;
  feed(s, 1, 20, 40);
  inBand('points earned in 1 s at 20 m/s, 40 deg, x1', s.chain - c0, 98, 102);
});
test('T11 multiplier rises every 3 s up to 5', () => {
  const s = new DriftScorer();
  feed(s, 0.5, 20, 40);
  feed(s, 3.1, 20, 40);
  ok(s.multiplier === 2, `x2 after 3 s, got ${s.multiplier}`);
  feed(s, 20, 20, 40);
  ok(s.multiplier === DEFAULT_SCORE.multiplierMax, `capped at 5, got ${s.multiplier}`);
});
test('T11 grace period keeps the chain and banking adds it to the total', () => {
  const s = new DriftScorer();
  feed(s, 2.5, 20, 40);
  const c1 = s.chain;
  feed(s, 0.6, 20, 5); // straightens briefly
  ok(s.state === 'grace', 'grace state');
  feed(s, 1, 20, 40); // drifts again within grace
  ok(s.state === 'active' && s.chain > c1, 'chain continues after the grace gap');
  const before = s.chain;
  feed(s, 1.1, 20, 0); // straight for more than the grace time
  ok(s.state === 'banked', 'banked');
  inBand('total equals the chain that was banked', s.total, before - 0.01, before + 0.01);
  ok(s.best === s.total, 'best follows the total');
  feed(s, 1.5, 20, 0);
  ok(s.state === 'idle', 'returns to idle after showing the result');
});
test('T11 a wall hit or spin-out loses the chain and best is not raised', () => {
  const s = new DriftScorer(undefined, 50);
  feed(s, 3, 20, 40);
  const lost = s.chain;
  ok(lost > 100, 'chain built up');
  feed(s, 0.02, 20, 40, 1, true);
  ok(s.state === 'failed' && s.total === 0 && s.chain === 0 && s.best === 50, 'wall hit forfeits the chain');
  inBand('last result shown', s.lastResult, lost - 1, lost + 5);
  const t = new DriftScorer();
  feed(t, 2, 20, 40);
  feed(t, 0.05, 20, 95);
  ok(t.state === 'failed' && t.total === 0, 'a spin past 85 deg fails the chain');
});
test('T11 reset clears the score but keeps the best', () => {
  const s = new DriftScorer();
  feed(s, 2, 20, 40);
  feed(s, 2, 20, 0);
  const best = s.best;
  ok(best > 0, 'best was set');
  s.reset();
  ok(s.total === 0 && s.chain === 0 && s.state === 'idle' && s.best === best, 'reset keeps best only');
});
test('T11 bad values never produce NaN or negative scores', () => {
  const s = new DriftScorer(undefined, NaN);
  ok(s.best === 0, 'invalid saved best is ignored');
  for (let i = 0; i < 2000; i++) s.update(DT, 20 + Math.sin(i), (Math.sin(i / 7) * 80 + 5) * D2R, Math.cos(i / 5) * 3, i % 400 === 399);
  ok(Number.isFinite(s.total + s.chain + s.best) && s.total >= 0 && s.chain >= 0, 'finite and non-negative');
});
test('T11 integration: a handbrake drift scores in the real model and straight driving does not', () => {
  const gi = (steer: number, thr: number, hb: boolean): GameInput => ({ steer, throttle: thr, brake: 0, handbrake: hb, resetPressed: false, pausePressed: false });
  const g = new Game();
  for (let i = 0; i < 60 * 6; i++) g.update(DT, gi(0, 1, false));
  ok(g.score.total === 0 && g.score.chain === 0, 'straight driving does not score');
  g.update(DT, { ...gi(0, 0, false), resetPressed: true });
  for (let i = 0; i < 150; i++) g.update(DT, gi(0, 1, false)); // 2.5 s of acceleration
  for (let i = 0; i < 21; i++) g.update(DT, gi(1, 0.6, true)); // 0.35 s handbrake with steering
  let maxChain = 0;
  let maxBeta = 0;
  for (let i = 0; i < 60 * 2; i++) {
    g.update(DT, gi(1, 0.6, false)); // keep steering into the turn to hold the slide
    maxChain = Math.max(maxChain, g.score.chain);
    maxBeta = Math.max(maxBeta, Math.abs(g.state.beta) / D2R);
  }
  note(`    peak chain ${maxChain.toFixed(0)} points, peak slide ${maxBeta.toFixed(0)} deg, state ${g.score.state}, wall hits ${g.wallHits}`);
  ok(maxChain > 0 || g.score.total > 0, 'a real drift should have scored');
});

run();
