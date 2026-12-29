import { DOWNSHIFT_AT, GEAR_SPEED_AT_REDLINE_KMH, Gearbox, RPM_DIAL_MAX, RPM_IDLE, RPM_REDLINE, rpmToAngle } from '../src/game/gearbox';
import { ok, run, test } from './harness';

/** Accelerate evenly from 0 to a speed, returning the gears seen in order and the rpm trace. */
function climb(toKmh: number, secs: number): { gears: number[]; rpms: number[]; g: Gearbox } {
  const g = new Gearbox();
  const gears = [1];
  const rpms: number[] = [];
  const n = Math.round(secs * 60);
  for (let i = 1; i <= n; i++) {
    g.update((toKmh * i) / n, 1 / 60);
    if (g.gear !== gears[gears.length - 1]) gears.push(g.gear);
    rpms.push(g.rpm);
  }
  return { gears, rpms, g };
}

test('GEAR climbing to top speed passes through every gear in order, once each, ending in 5th', () => {
  const { gears, g } = climb(135, 16);
  ok(gears.join() === '1,2,3,4,5', `gears ${gears}`);
  ok(g.gear === 5, 'ends in 5th');
});

test('GEAR rpm rises, falls at each upshift, and never leaves the dial', () => {
  const { rpms } = climb(135, 16);
  let episodes = 0;
  let falling = false;
  for (let i = 1; i < rpms.length; i++) {
    const f = rpms[i] < rpms[i - 1] - 15;
    if (f && !falling) episodes++;
    falling = f;
  }
  ok(episodes === 4, `one rpm drop per upshift (${episodes})`);
  ok(rpms.every((r) => r >= RPM_IDLE - 1 && r <= RPM_DIAL_MAX), 'inside the dial');
  ok(Math.max(...rpms) <= RPM_REDLINE * 1.02, 'shifts before the red zone');
});

test('GEAR idles at standstill in first, and slowing down shifts back down without hunting', () => {
  const g = new Gearbox();
  for (let i = 0; i < 60; i++) g.update(0, 1 / 60);
  ok(g.gear === 1 && Math.abs(g.rpm - RPM_IDLE) < 5 && g.label === '1', 'idle');
  for (let v = 0; v <= 135; v += 0.5) g.update(v, 1 / 30);
  ok(g.gear === 5, 'top');
  let changes = 0;
  let last = g.gear;
  for (let v = 135; v >= 0; v -= 0.5) {
    g.update(v, 1 / 30);
    if (g.gear !== last) {
      changes++;
      ok(g.gear < last, 'only downshifts while slowing');
      last = g.gear;
    }
  }
  ok(changes === 4 && g.gear === 1, `4 downshifts to first (${changes})`);
  ok(DOWNSHIFT_AT * GEAR_SPEED_AT_REDLINE_KMH[4] / GEAR_SPEED_AT_REDLINE_KMH[3] < 0.93, 'no hunting margin');
});

test('GEAR a shift is never repeated within the hold time, and reverse shows R', () => {
  const g = new Gearbox();
  g.update(39, 1 / 60);
  g.update(41, 1 / 60);
  const first = g.gear;
  g.update(70, 0.05);
  ok(first === 1 || g.gear <= 2, 'hold time respected');
  g.update(10, 0.5, true);
  ok(g.label === 'R', 'R when reversing');
  g.update(0, 0.5, true);
  ok(g.label === '1', 'back to 1 when stopped');
});

test('GEAR every gear change is counted, so the tail lights can blink once per shift', () => {
  const { g } = climb(135, 16);
  ok(g.shifts === 4, `4 upshifts counted (${g.shifts})`);
  const before = g.shifts;
  g.update(135, 1 / 60);
  ok(g.shifts === before, 'no shift, no count');
});

test('GEAR bad numbers are handled, and the needle angle spans the dial', () => {
  const g = new Gearbox();
  g.update(NaN, NaN);
  g.update(Infinity, 1);
  ok(Number.isFinite(g.rpm) && g.rpm <= RPM_DIAL_MAX, 'finite');
  ok(rpmToAngle(0) === -120 && rpmToAngle(RPM_DIAL_MAX) === 120 && rpmToAngle(1e9) === 120 && rpmToAngle(-5) === -120, 'angles');
});

void run();
