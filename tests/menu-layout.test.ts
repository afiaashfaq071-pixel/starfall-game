import { ok, run, test } from './harness';
import { MIN_TARGET, computeMenuLayout, computeShowroomLayout } from '../src/ui/menu-layout';

const SIZES: Array<[number, number]> = [
  [640, 320], [640, 360], [720, 360], [800, 360], [854, 390], [915, 412], [932, 430], [1024, 600], [1280, 720], [1366, 768], [1920, 1080], [2400, 1080], [2560, 1440], [3840, 2160],
];

test('the whole stack fits the viewport height at every tested size', () => {
  for (const [w, h] of SIZES) {
    const l = computeMenuLayout(w, h);
    ok(l.stackH <= h, `${w}x${h}: stack ${l.stackH} > ${h}`);
  }
});

test('buttons are never smaller than the touch target minimum', () => {
  for (const [w, h] of SIZES) {
    const l = computeMenuLayout(w, h);
    ok(l.buttonH >= MIN_TARGET && l.primaryH >= MIN_TARGET, `${w}x${h}: button ${l.buttonH}/${l.primaryH}`);
  }
});

test('the column never overflows the width and leaves room for the car', () => {
  for (const [w, h] of SIZES) {
    const l = computeMenuLayout(w, h);
    ok(l.column + l.pad <= w * 0.5, `${w}x${h}: column ${l.column} too wide`);
    ok(l.logo <= l.column, 'logo fits the column');
  }
});

test('short phone screens are compact and keep a visible logo', () => {
  const l = computeMenuLayout(800, 360);
  ok(l.compact, 'compact');
  ok(l.logo >= 56, `logo ${l.logo}`);
});

test('large screens are not compact and sizes stay bounded', () => {
  const l = computeMenuLayout(3840, 2160);
  ok(!l.compact, 'not compact');
  ok(l.buttonH <= 60 && l.logo <= 240 && l.column <= 360, 'bounded');
});

test('degenerate sizes do not produce NaN or negative values', () => {
  for (const [w, h] of [[0, 0], [1, 1], [100, 100], [-5, 300]] as Array<[number, number]>) {
    const l = computeMenuLayout(w, h);
    for (const v of [l.pad, l.gap, l.logo, l.primaryH, l.buttonH, l.font, l.column, l.stackH, l.stageShift]) ok(Number.isFinite(v) && v >= 0, `bad value at ${w}x${h}`);
  }
});

test('layout is deterministic (same input, same output)', () => {
  ok(JSON.stringify(computeMenuLayout(1280, 720)) === JSON.stringify(computeMenuLayout(1280, 720)), 'same');
});

test('showroom: right tiles never run into the bottom row, and tiles are touch sized', () => {
  for (const [w, h] of SIZES) {
    const l = computeShowroomLayout(w, h);
    const base = computeMenuLayout(w, h);
    const top = l.bar + base.pad;
    const bottomRowTop = h - base.pad - base.primaryH;
    ok(top + l.rightColumnH <= bottomRowTop, `${w}x${h}: column ends ${top + l.rightColumnH} > row top ${bottomRowTop}`);
    ok(l.tile >= (h < 360 ? 40 : MIN_TARGET), `${w}x${h}: tile ${l.tile}`);
  }
});

test('showroom: bottom row and side groups fit across the width', () => {
  for (const [w, h] of SIZES) {
    const l = computeShowroomLayout(w, h);
    const base = computeMenuLayout(w, h);
    const used = 2 * base.pad + 2 * l.tile + base.gap + l.garageW + l.playW + base.gap + 150; /* 150: centre dev button */
    ok(used <= w, `${w}x${h}: bottom row needs ${used}`);
  }
});

test('showroom: garage panel leaves room for the car and shifts it left', () => {
  for (const [w, h] of SIZES) {
    const l = computeShowroomLayout(w, h);
    ok(l.garagePanelW <= w * 0.4 && l.garageShift > 0, `${w}x${h}: panel ${l.garagePanelW}`);
  }
});

void run();
