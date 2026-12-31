import { BodySuspension } from '../src/game/suspension';
import { inBand, note, ok, run, test } from './harness';

const DT = 1 / 60;

function settle(s: BodySuspension, u: number, r: number, y: (t: number) => number, seconds: number, t0 = 0): number {
  let t = t0;
  for (let i = 0; i < seconds * 60; i++) {
    t += DT;
    s.update(DT, u, r, y(t));
  }
  return t;
}

test('SUS a flat road at a steady speed leaves the body level', () => {
  const s = new BodySuspension();
  settle(s, 25, 0, () => 3, 3);
  inBand('roll', s.roll, -1e-6, 1e-6);
  inBand('pitch', s.pitch, -1e-6, 1e-6);
  inBand('heave', s.heave, -1e-6, 1e-6);
});

test('SUS a steady turn leans the body out of the turn, about 3 degrees at 1 g, then holds it', () => {
  const s = new BodySuspension();
  settle(s, 20, -9.8 / 20, () => 0, 4); // 1 g to the left (the vehicle's yaw rate is positive to the right)
  const deg = (s.roll * 180) / Math.PI;
  note(`    steady roll at 1 g: ${deg.toFixed(2)} deg`);
  inBand('roll degrees (left turn lifts the left side)', deg, 2.4, 3.6);
  const r2 = new BodySuspension();
  settle(r2, 20, 9.8 / 20, () => 0, 4);
  ok(Math.abs(r2.roll + s.roll) < 1e-6, 'a right turn mirrors a left turn');
});

test('SUS braking dips the nose and acceleration squats it, then both settle', () => {
  const s = new BodySuspension();
  let u = 30;
  let t = settle(s, u, 0, () => 0, 1);
  let peak = 0;
  for (let i = 0; i < 60; i++) {
    u -= 9 * DT; // hard braking, about 0.9 g
    t += DT;
    s.update(DT, u, 0, 0);
    peak = Math.max(peak, s.pitch);
  }
  note(`    nose dip under hard braking: ${((peak * 180) / Math.PI).toFixed(2)} deg`);
  inBand('nose-down pitch degrees', (peak * 180) / Math.PI, 1.2, 3);
  t = settle(s, u, 0, () => 0, 4, t);
  inBand('pitch after settling', s.pitch, -1e-4, 1e-4);
  const a = new BodySuspension();
  let ua = 10;
  settle(a, ua, 0, () => 0, 1);
  let low = 0;
  for (let i = 0; i < 60; i++) {
    ua += 5 * DT;
    a.update(DT, ua, 0, 0);
    low = Math.min(low, a.pitch);
  }
  ok(low < -0.01, `acceleration raises the nose (pitch ${low})`);
});

test('SUS a bump moves the body, it overshoots, and it settles; a steady slope does nothing', () => {
  const slope = new BodySuspension();
  settle(slope, 20, 0, (t) => 0.07 * 20 * t, 4);
  inBand('heave on a steady 7% climb', slope.heave, -2e-3, 2e-3);
  const s = new BodySuspension();
  const bump = (t: number): number => (t > 1 && t < 1.15 ? 0.25 * Math.sin(((t - 1) / 0.15) * Math.PI) : 0);
  let lo = 0;
  let hi = 0;
  let t = 0;
  for (let i = 0; i < 60 * 6; i++) {
    t += DT;
    s.update(DT, 15, 0, bump(t));
    lo = Math.min(lo, s.heave);
    hi = Math.max(hi, s.heave);
  }
  inBand('settled heave', s.heave, -2e-3, 2e-3);
  note(`    bump response: heave ${lo.toFixed(3)} to ${hi.toFixed(3)} m`);
  ok(hi - lo > 0.02, `the body moved over the bump (${hi - lo})`);
  ok(hi - lo <= 0.2 + 1e-9, 'heave stays inside its limit');
});

test('SUS wild or broken input never leaves the limits and a respawn restarts the springs', () => {
  const s = new BodySuspension();
  settle(s, 40, -3, () => 0, 3);
  ok(Math.abs(s.roll) <= s.tuning.maxRoll + 1e-12, 'roll within limit');
  s.update(DT, 40, 3, 500); // teleport up a mountain
  ok(s.heave === 0 && s.roll === 0 && s.pitch === 0, 'a jump in height resets the body');
  s.update(DT, Number.NaN, 0, 0);
  ok(Number.isFinite(s.roll + s.pitch + s.heave), 'NaN input is ignored');
  s.update(0, 10, 0, 0);
  ok(Number.isFinite(s.roll + s.pitch + s.heave), 'zero dt is ignored');
});

void run();
