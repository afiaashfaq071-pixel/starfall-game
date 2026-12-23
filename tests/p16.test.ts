import { ok, run, test } from './harness';
import { TouchTracker } from '../src/input/touch-tracker';
import type { InputState } from '../src/input/types';
import { idsForLayout, wheelValue } from '../src/input/control-logic';
import { CONTROLS_KEY, CONTROL_LAYOUTS, DEFAULT_CONTROLS, loadControls, saveControls, isControlLayout, type ControlLayout } from '../src/save/settings';
import type { StorageLike } from '../src/save/best-score';
import { SPEEDO_MAX_KMH, dialTicks, msToKmh, polar, speedToAngle } from '../src/game/speedo';

class Mem implements StorageLike {
  d = new Map<string, string>();
  getItem(k: string): string | null {
    return this.d.has(k) ? (this.d.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    this.d.set(k, v);
  }
}
const blank = (): InputState => ({ steer: 0, throttle: 0, brake: 0, handbrake: false, resetPressed: false, pausePressed: false });
const fill = (t: TouchTracker): InputState => {
  const s = blank();
  t.fill(s);
  return s;
};

test('CONTROLS exactly two layouts, steering is the default', () => {
  ok(CONTROL_LAYOUTS.join() === 'steering,buttons', 'two layouts');
  ok(DEFAULT_CONTROLS === 'steering', 'default');
  ok(isControlLayout('buttons') && !isControlLayout('tilt') && !isControlLayout(null), 'validation');
});
test('CONTROLS saved layout round-trips and survives a restart', () => {
  const m = new Mem();
  ok(loadControls(m) === 'steering', 'nothing saved gives default');
  ok(saveControls(m, 'buttons') && m.getItem(CONTROLS_KEY) === 'buttons', 'saved');
  ok(loadControls(m) === 'buttons', 'restored by a fresh load');
  saveControls(m, 'steering');
  ok(loadControls(m) === 'steering', 'switch back');
});
test('CONTROLS invalid or blocked storage falls back to the default', () => {
  const m = new Mem();
  m.setItem(CONTROLS_KEY, 'tilt');
  ok(loadControls(m) === 'steering', 'junk ignored');
  ok(loadControls(null) === 'steering' && !saveControls(null, 'buttons'), 'no storage');
  const bad: StorageLike = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  ok(loadControls(bad) === 'steering' && !saveControls(bad, 'buttons'), 'throwing storage');
});
test('CONTROLS each layout shows exactly its own steering control, plus brake and accelerator', () => {
  const st = idsForLayout('steering');
  const bt = idsForLayout('buttons');
  ok(st.includes('wheel') && !st.includes('left') && !st.includes('right'), 'steering layout');
  ok(bt.includes('left') && bt.includes('right') && !bt.includes('wheel'), 'buttons layout');
  for (const l of ['steering', 'buttons'] as ControlLayout[]) {
    const ids = idsForLayout(l);
    ok(ids.includes('accel') && ids.includes('brake'), `${l} has accel and brake`);
    ok(!ids.includes('handbrake'), `${l} has no handbrake button`);
    ok(!ids.some((i) => /gear/i.test(i)), `${l} has no gear control`);
  }
});
test('STEERING wheel gives analog steering, dead zone and clamp', () => {
  ok(wheelValue(0) === 0 && wheelValue(0.05) === 0 && wheelValue(-0.05) === 0, 'dead zone');
  ok(wheelValue(1) === 1 && wheelValue(-1) === -1 && wheelValue(3) === 1 && wheelValue(-9) === -1, 'clamped');
  const half = wheelValue(0.54);
  ok(half > 0.45 && half < 0.55, `about half lock ${half}`);
  ok(wheelValue(Number.NaN) === 0, 'NaN safe');
  ok(wheelValue(0.3) < wheelValue(0.6), 'monotonic');
});
test('STEERING tracker uses the wheel value and releases on lift', () => {
  const t = new TouchTracker();
  t.down(1, 'wheel');
  t.setWheel(1, 0.4);
  ok(Math.abs(fill(t).steer - 0.4) < 1e-9, 'analog steer');
  t.setWheel(1, -2);
  ok(fill(t).steer === -1, 'clamped');
  t.up(1);
  ok(fill(t).steer === 0, 'released');
  t.setWheel(9, 1); // pointer not on the wheel is ignored
  ok(fill(t).steer === 0, 'ignored');
});
test('STEERING wheel works together with accelerator and brake fingers', () => {
  const t = new TouchTracker();
  t.down(1, 'wheel');
  t.setWheel(1, 0.7);
  t.down(2, 'accel');
  const s = fill(t);
  ok(s.throttle === 1 && Math.abs(s.steer - 0.7) < 1e-9, 'wheel + gas');
  t.down(3, 'brake');
  ok(fill(t).brake === 1, 'wheel + gas + brake');
  t.clear();
  const z = fill(t);
  ok(z.steer === 0 && z.throttle === 0 && z.brake === 0, 'clear releases all, wheel too');
});
test('BUTTONS layout still steers with left and right', () => {
  const t = new TouchTracker();
  t.down(1, 'left');
  ok(fill(t).steer === -1, 'left');
  t.up(1);
  t.down(2, 'right');
  ok(fill(t).steer === 1, 'right');
});
test('SPEEDOMETER angle maps 0..max across a 240 degree sweep and clamps', () => {
  ok(speedToAngle(0) === -120 && speedToAngle(SPEEDO_MAX_KMH) === 120 && speedToAngle(SPEEDO_MAX_KMH / 2) === 0, 'ends and middle');
  ok(speedToAngle(-50) === -120 && speedToAngle(999) === 120 && speedToAngle(Number.NaN) === -120, 'clamps and NaN');
  ok(Math.abs(msToKmh(10) - 36) < 1e-9 && msToKmh(-3) === 0 && msToKmh(Number.NaN) === 0, 'm/s to km/h');
  ok(speedToAngle(msToKmh(60)) < 120, 'the vehicle top speed (60 m/s) stays on the scale');
});
test('SPEEDOMETER ticks and polar points', () => {
  const t = dialTicks();
  ok(t[0].kmh === 0 && t[t.length - 1].kmh === SPEEDO_MAX_KMH, 'range');
  ok(t.filter((x) => x.major).map((x) => x.kmh).join() === '0,40,80,120,160,200,240', 'majors every 40');
  const [x, y] = polar(100, 100, 50, 0);
  ok(Math.abs(x - 100) < 1e-9 && Math.abs(y - 50) < 1e-9, 'straight up');
});
void run();
