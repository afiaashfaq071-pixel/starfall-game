import { ok, run, test } from './harness';
import { WheelModel, WHEEL_MAX_RAD, FULL_LOCK_RAD, angleDelta, steerFromAngle, pointAngle } from '../src/input/wheel-model';
import { TouchTracker } from '../src/input/touch-tracker';
import type { InputState } from '../src/input/types';
import { idsForLayout } from '../src/input/control-logic';
import { CONTROLS_KEY, DEFAULT_CONTROLS, loadControls, saveControls } from '../src/save/settings';
import { DEFAULT_FPS, FPS_KEY, FPS_OPTIONS, loadFps, saveFps } from '../src/save/settings';
import type { StorageLike } from '../src/save/best-score';
import { resolveTier, withTargetFps } from '../src/quality';
import { GameLoop } from '../src/core/loop';
import { FixedStepper } from '../src/core/stepper';
import { Game } from '../src/game/game';
import { ScreenFlow, canMove } from '../src/ui/flow';

class Mem implements StorageLike {
  d = new Map<string, string>();
  getItem(k: string): string | null {
    return this.d.has(k) ? (this.d.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    this.d.set(k, v);
  }
}
const R = 100;
const deg = (d: number): number => (d * Math.PI) / 180;
/** Point on a circle of radius R around the centre at `d` degrees clockwise from the top. */
const at = (d: number): [number, number] => [R * Math.sin(deg(d)), -R * Math.cos(deg(d))];
const turnTo = (w: WheelModel, from: number, to: number, stepDeg = 5): void => {
  const dir = to >= from ? 1 : -1;
  for (let d = from + dir * stepDeg; dir > 0 ? d <= to : d >= to; d += dir * stepDeg) w.drag(...at(d), R);
};
const blank = (): InputState => ({ steer: 0, throttle: 0, brake: 0, handbrake: false, resetPressed: false, pausePressed: false });

test('WHEEL angle unwrapping: a full turn is continuous, no 2PI jump', () => {
  const w = new WheelModel();
  w.grab(...at(0));
  let prev = 0;
  for (let d = 5; d <= 180; d += 5) {
    w.drag(...at(d), R);
    ok(Math.abs(w.angle - prev) < deg(6), 'step stays small near ' + d);
    prev = w.angle;
  }
  for (let d = 185; d <= 330; d += 5) {
    w.drag(...at(d), R); // crosses the +/-180 boundary of atan2
    ok(Math.abs(w.angle - prev) < deg(6), 'step stays small near ' + d);
    prev = w.angle;
  }
  ok(Math.abs(w.angle - deg(330)) < 1e-6, 'visual angle is 330, not -30');
  ok(angleDelta(deg(170), deg(-170)) > 0 && Math.abs(angleDelta(deg(170), deg(-170)) - deg(20)) < 1e-9, 'delta wraps the short way');
});

test('WHEEL visual rotation continues to plus and minus 360 and stops there', () => {
  const w = new WheelModel();
  w.grab(...at(0));
  turnTo(w, 0, 720);
  ok(Math.abs(w.angle - WHEEL_MAX_RAD) < 1e-9, 'clamped at +360');
  w.release();
  w.grab(...at(0));
  w.angle = 0;
  turnTo(w, 0, -720);
  ok(Math.abs(w.angle + WHEEL_MAX_RAD) < 1e-9, 'clamped at -360');
});

test('WHEEL steering mapping: linear to full lock at 135, clamped beyond, sign follows direction', () => {
  ok(steerFromAngle(0) === 0, 'centre');
  ok(Math.abs(steerFromAngle(FULL_LOCK_RAD / 2) - 0.5) < 1e-9, 'half');
  ok(steerFromAngle(FULL_LOCK_RAD) === 1 && steerFromAngle(deg(300)) === 1 && steerFromAngle(WHEEL_MAX_RAD) === 1, 'full and clamped');
  ok(steerFromAngle(-deg(200)) === -1, 'negative side');
  ok(steerFromAngle(NaN) === 0, 'bad value is safe');
  const w = new WheelModel();
  w.grab(...at(0));
  turnTo(w, 0, 90);
  ok(w.steer > 0 && w.steer < 1, 'clockwise steers right');
  ok(pointAngle(1, 0) > 0, 'right of centre is positive');
});

test('WHEEL grabbing mid-return keeps the angle (no jump)', () => {
  const w = new WheelModel();
  w.grab(...at(0));
  turnTo(w, 0, 200);
  w.release();
  w.advance(0.05);
  const a = w.angle;
  w.grab(...at(-90));
  ok(Math.abs(w.angle - a) < 1e-9, 'unchanged on grab');
  w.drag(...at(-90), R);
  ok(Math.abs(w.angle - a) < 1e-6, 'unchanged by first drag at same spot');
});

test('WHEEL spring returns to centre in about 0.25 s and steering follows smoothly', () => {
  const w = new WheelModel();
  w.grab(...at(0));
  turnTo(w, 0, 135);
  ok(w.steer === 1, 'full lock held');
  w.release();
  let t = 0;
  let prev = w.steer;
  let monotone = true;
  while (t < 0.5) {
    w.advance(1 / 60);
    t += 1 / 60;
    if (w.steer > prev + 1e-12) monotone = false;
    prev = w.steer;
    if (t < 0.1) ok(w.steer > 0.3, 'not instant');
  }
  ok(monotone, 'steering never overshoots past its return path');
  ok(Math.abs(w.angle) < deg(1), 'near centre by 0.5 s');
  const v = new WheelModel();
  v.grab(...at(0));
  turnTo(v, 0, 135);
  v.release();
  for (let i = 0; i < 15; i++) v.advance(1 / 60); // 0.25 s
  ok(Math.abs(v.angle) < deg(135) * 0.05, 'within 5% after 0.25 s');
  ok(!(v.angle < -1e-6), 'critically damped: no swing to the other side');
});

test('WHEEL spring is frame-rate independent', () => {
  const a = new WheelModel();
  const b = new WheelModel();
  for (const w of [a, b]) {
    w.grab(...at(0));
    turnTo(w, 0, 100);
    w.release();
  }
  for (let i = 0; i < 30; i++) a.advance(1 / 120);
  for (let i = 0; i < 15; i++) b.advance(1 / 60);
  ok(Math.abs(a.angle - b.angle) < 1e-9, 'same result at 120 and 60 fps');
});

test('WHEEL multi-touch: wheel finger steers while gas and brake fingers hold', () => {
  const t = new TouchTracker();
  t.down(1, 'wheel');
  t.down(2, 'accel');
  t.down(3, 'brake');
  const s = blank();
  t.fill(s);
  ok(s.throttle > 0 && s.brake > 0, 'both pedals active with the wheel held');
  t.up(1);
  const s2 = blank();
  t.fill(s2);
  ok(s2.throttle > 0, 'lifting the wheel finger does not release the gas');
});

test('FPS settings save, load and reject bad values', () => {
  const m = new Mem();
  ok(DEFAULT_FPS === 30 && FPS_OPTIONS.length === 2, 'default 30, two options');
  ok(loadFps(m) === null, 'nothing saved yet');
  saveFps(m, 60);
  ok(m.getItem(FPS_KEY) === '60' && loadFps(m) === 60, 'round trip');
  m.setItem(FPS_KEY, '45');
  ok(loadFps(m) === null, 'invalid value ignored');
  m.setItem(FPS_KEY, 'abc');
  ok(loadFps(m) === null, 'garbage ignored');
  const blocked: StorageLike = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  ok(loadFps(blocked) === null, 'blocked storage is safe');
  saveFps(blocked, 60);
});

test('FPS priority: URL, then saved, then tier default', () => {
  ok(resolveTier('', null, null).targetFps === 30, 'default 30');
  ok(resolveTier('', null, 60).targetFps === 60, 'saved 60 restored on startup');
  ok(resolveTier('?fps=30', null, 60).targetFps === 30, 'URL wins over saved');
  ok(resolveTier('?quality=high', 'low', 60).name === 'high', 'URL quality still wins');
  ok(withTargetFps(resolveTier('', 'medium', 30), 60).name === 'medium', 'fps change keeps the tier');
});

test('FPS runtime change reaches the loop', () => {
  const loop = new GameLoop({ update() {}, render() {} }, new FixedStepper({ fixedDt: 1 / 60, maxSteps: 5, maxFrameDt: 0.25 }), 30);
  const cap = (): number => (loop as unknown as { targetFps: number }).targetFps;
  ok(cap() === 30, 'starts at 30');
  loop.setCap(60);
  ok(cap() === 60, 'now 60');
  loop.setCap(-5);
  loop.setCap(NaN);
  ok(cap() === 60, 'invalid ignored');
});

test('PAUSE game stops simulating and ignores driving input; resume continues', () => {
  const g = new Game();
  const drive = { ...blank(), throttle: 1, steer: 0.5 };
  g.paused = true;
  for (let i = 0; i < 60; i++) g.update(1 / 60, drive);
  ok(g.state.x === 0 && g.state.z === 0 && g.state.u === 0, 'car did not move while paused');
  g.paused = false;
  for (let i = 0; i < 60; i++) g.update(1 / 60, drive);
  ok(g.state.u > 0.5, 'car moves after resume');
  for (let k = 0; k < 3; k++) {
    g.paused = true;
    g.update(1 / 60, drive);
    g.paused = false;
  }
  ok(!g.paused, 'repeated pause/resume works');
});

test('PAUSE reset key does nothing while paused; RETRY restarts the session', () => {
  const g = new Game();
  const drive = { ...blank(), throttle: 1 };
  for (let i = 0; i < 90; i++) g.update(1 / 60, drive);
  const moved = Math.hypot(g.state.x, g.state.z);
  ok(moved > 1, 'driven away');
  g.paused = true;
  g.update(1 / 60, { ...blank(), resetPressed: true });
  ok(Math.hypot(g.state.x, g.state.z) === moved, 'reset ignored while paused');
  const rc = g.resetCount;
  g.retry();
  ok(!g.paused, 'retry unpauses');
  ok(g.state.x === g.spawn.x && g.state.z === g.spawn.z && g.state.u === 0, 'car at spawn, speed zero');
  ok(g.wallHits === 0 && g.score.total === 0, 'session stats cleared');
  ok(g.resetCount === rc + 1, 'camera snap requested');
});

test('FLOW pause and exit transitions; pause menu opens once and cannot skip', () => {
  ok(canMove('game', 'pause') && canMove('pause', 'game') && canMove('pause', 'menu'), 'game, pause, resume, exit allowed');
  ok(!canMove('menu', 'pause') && !canMove('pause', 'settings') && !canMove('pause', 'pause'), 'no other way in or out');
  const f = new ScreenFlow();
  for (const to of ['banner', 'loading', 'menu', 'game'] as const) f.complete(f.begin(to, null) as never);
  const t = f.begin('pause', null);
  ok(t !== null, 'pause begins');
  ok(f.begin('pause', null) === null, 'second pause refused while one is in progress');
  f.complete(t as never);
  ok(f.screen === 'pause', 'in pause');
  ok(f.begin('pause', null) === null, 'already paused: no second menu');
  f.complete(f.begin('menu', null) as never);
  ok(f.screen === 'menu', 'exit to menu works, then modes are selectable');
  f.complete(f.begin('modes', null) as never);
  ok(f.screen === 'modes', 'another mode can be opened');
});

test('CONTROLS selection persists: steering and buttons, restored after restart', () => {
  const m = new Mem();
  ok(loadControls(m) === DEFAULT_CONTROLS && DEFAULT_CONTROLS === 'steering', 'default is steering');
  saveControls(m, 'buttons');
  ok(m.getItem(CONTROLS_KEY) === 'buttons', 'saved under the one existing key');
  ok(loadControls(m) === 'buttons', 'buttons restored on restart (new reader, same storage)');
  saveControls(m, 'steering');
  ok(loadControls(m) === 'steering', 'steering restored');
  m.setItem(CONTROLS_KEY, 'tilt');
  ok(loadControls(m) === 'steering', 'invalid value falls back');
});

test('CONTROLS Settings and Pause menu share one preference (same storage key, same loader)', () => {
  const m = new Mem();
  saveControls(m, 'buttons'); // written by the pause menu handler
  ok(loadControls(m) === 'buttons', 'Settings reads what pause wrote');
  saveControls(m, 'steering'); // written by Settings
  ok(loadControls(m) === 'steering', 'pause menu reads what Settings wrote');
  ok(Array.from(m.d.keys()).filter((k) => k.includes('control')).length === 1, 'only one controls key exists');
});

test('CONTROLS never show both layouts at once', () => {
  const st = idsForLayout('steering');
  const bt = idsForLayout('buttons');
  ok(st.includes('wheel') && !st.includes('left') && !st.includes('right'), 'steering: wheel only');
  ok(bt.includes('left') && bt.includes('right') && !bt.includes('wheel'), 'buttons: left and right only');
  ok(st.includes('accel') && st.includes('brake') && bt.includes('accel') && bt.includes('brake'), 'gas and brake in both');
});

test('CONTROLS change keeps pause active (no flow transition, car stays frozen)', () => {
  const g = new Game();
  const f = new ScreenFlow();
  for (const to of ['banner', 'loading', 'menu', 'game', 'pause'] as const) f.complete(f.begin(to, null) as never);
  g.paused = true;
  const m = new Mem();
  saveControls(m, 'buttons'); // what the pause menu does: save and apply, nothing else
  for (let i = 0; i < 60; i++) g.update(1 / 60, { ...blank(), throttle: 1 });
  ok(f.screen === 'pause' && g.paused, 'still paused after a controls change');
  ok(g.state.x === 0 && g.state.z === 0 && g.state.u === 0, 'no movement while choosing');
});

run();
