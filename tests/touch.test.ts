import { TouchTracker, type ButtonId } from '../src/input/touch-tracker';
import { PATTERNS, TrialRunner } from '../src/input/touch-test-logic';
import type { InputState } from '../src/input/types';
import { note, ok, run, test } from './harness';

function blank(): InputState {
  return { steer: 0, throttle: 0, brake: 0, handbrake: false, resetPressed: false, pausePressed: false };
}
function fill(t: TouchTracker): InputState {
  const s = blank();
  t.fill(s);
  return s;
}

test('single buttons map to the right inputs', () => {
  const t = new TouchTracker();
  t.down(1, 'accel');
  ok(fill(t).throttle === 1, 'accel');
  t.up(1);
  t.down(2, 'brake');
  ok(fill(t).brake === 1, 'brake');
  t.up(2);
  t.down(3, 'handbrake');
  ok(fill(t).handbrake, 'handbrake');
  t.up(3);
  t.down(4, 'left');
  ok(fill(t).steer === -1, 'left');
  t.up(4);
  t.down(5, 'right');
  ok(fill(t).steer === 1, 'right');
  t.up(5);
  const s = fill(t);
  ok(s.steer === 0 && s.throttle === 0 && s.brake === 0 && !s.handbrake, 'everything released');
});

test('simultaneous combinations hold together (3 and 4 fingers)', () => {
  const combos: ButtonId[][] = [
    ['left', 'accel', 'handbrake'],
    ['right', 'accel', 'brake'],
    ['left', 'accel', 'brake', 'handbrake'],
    ['right', 'accel', 'brake', 'handbrake'],
  ];
  for (const c of combos) {
    for (let trial = 0; trial < 20; trial++) {
      const t = new TouchTracker();
      c.forEach((b, i) => t.down(10 + i, b));
      ok(t.heldSet().length === c.length, `all of ${c.join('+')} held`);
      const s = fill(t);
      ok(s.throttle === 1 && (!c.includes('brake') || s.brake === 1) && (!c.includes('handbrake') || s.handbrake), `state for ${c.join('+')}`);
      c.forEach((_, i) => t.up(10 + i));
      ok(t.pointers.size === 0 && t.heldSet().length === 0, 'no stuck button after release');
    }
  }
});

test('two fingers on one button: the button stays held until both lift', () => {
  const t = new TouchTracker();
  t.down(1, 'accel');
  t.down(2, 'accel');
  t.up(1);
  ok(t.held('accel'), 'still held by the second finger');
  t.up(2);
  ok(!t.held('accel'), 'released');
});

test('staggered release keeps the remaining buttons active', () => {
  const t = new TouchTracker();
  t.down(1, 'left');
  t.down(2, 'accel');
  t.down(3, 'brake');
  t.down(4, 'handbrake');
  t.up(1);
  ok(t.heldSet().join() === 'accel,brake,handbrake', 'after lifting left');
  t.up(2);
  ok(t.heldSet().join() === 'brake,handbrake', 'after lifting accel');
  t.up(3);
  ok(t.heldSet().join() === 'handbrake', 'after lifting brake');
});

test('sliding between steering buttons keeps the gas finger untouched', () => {
  const t = new TouchTracker();
  t.down(1, 'accel');
  t.down(2, 'left');
  t.move(2, 'right');
  ok(t.heldSet().join() === 'right,accel', 'left finger slid to right');
  t.move(2, null);
  ok(t.held('right'), 'leaving the buttons keeps the last steer button');
  t.move(1, 'left'); // gas finger drifting onto left must not change
  ok(t.held('accel') && !t.held('left'), 'only steer fingers slide');
  t.move(2, 'brake'); // steer finger sliding onto brake must not change
  ok(t.held('right') && !t.held('brake'), 'steer finger does not become brake');
});

test('extra fingers on empty screen are tracked but ignored', () => {
  const t = new TouchTracker();
  ['left', 'accel', 'brake', 'handbrake'].forEach((b, i) => t.down(i, b as ButtonId));
  t.down(9, null);
  t.down(10, null);
  ok(t.pointers.size === 6 && t.heldSet().length === 4, 'buttons unaffected');
  t.move(9, 'right');
  ok(!t.held('right'), 'a finger that started on empty screen never becomes a button');
});

test('both steering buttons held cancel out; pause and reset fire once', () => {
  const t = new TouchTracker();
  t.down(1, 'left');
  t.down(2, 'right');
  ok(fill(t).steer === 0, 'left + right = 0');
  t.down(3, 'reset');
  ok(fill(t).resetPressed, 'reset on press');
  ok(!fill(t).resetPressed, 'reset only once');
  t.down(4, 'pause');
  ok(fill(t).pausePressed && !fill(t).pausePressed, 'pause only once');
});

test('clear (blur, orientation, fullscreen) releases everything and drops queued one-shots', () => {
  const t = new TouchTracker();
  t.down(1, 'accel');
  t.down(2, 'reset');
  t.clear();
  const s = fill(t);
  ok(t.pointers.size === 0 && s.throttle === 0 && !s.resetPressed, 'all cleared');
  t.up(99); // releasing an unknown pointer must not throw
});

test('stress: 20000 random events never leave a stuck button', () => {
  let seed = 5;
  const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const ids: ButtonId[] = ['left', 'right', 'accel', 'brake', 'handbrake', 'pause', 'reset'];
  const t = new TouchTracker();
  const live = new Set<number>();
  for (let i = 0; i < 20000; i++) {
    const r = rnd();
    const id = Math.floor(rnd() * 6);
    if (r < 0.4 && !live.has(id)) {
      live.add(id);
      t.down(id, rnd() < 0.2 ? null : ids[Math.floor(rnd() * ids.length)]);
    } else if (r < 0.7) {
      live.delete(id);
      t.up(id);
    } else if (r < 0.95) {
      t.move(id, rnd() < 0.2 ? null : ids[Math.floor(rnd() * ids.length)]);
    } else if (r < 0.97) {
      live.clear();
      t.clear();
    }
    fill(t);
    ok(t.pointers.size === live.size, 'tracker and live pointer sets agree');
  }
  live.forEach((id) => t.up(id));
  ok(t.pointers.size === 0 && t.heldSet().length === 0, 'nothing stuck after all fingers lift');
});

// ---- Trial runner (the logic behind ?touchtest=1) ----
interface Sim {
  r: TrialRunner;
  t: TouchTracker;
  now: number;
  cancels: number;
}
function sim(): Sim {
  return { r: new TrialRunner(), t: new TouchTracker(), now: 1000, cancels: 0 };
}
function adv(s: Sim, ms: number): void {
  for (let i = 0; i < ms / 50; i++) {
    s.now += 50;
    s.r.tick(s.now, s.t.heldSet(), s.t.pointers.size, s.cancels);
  }
}
function releaseAll(s: Sim): void {
  for (const id of [...s.t.pointers.keys()]) s.t.up(id);
  adv(s, 100);
}
function perfectTrial(s: Sim, id: string): void {
  const t = s.t;
  const p = PATTERNS.find((x) => x.id === id)!;
  if (id === 'D') {
    ['left', 'accel', 'brake', 'handbrake'].forEach((b, i) => t.down(i, b as ButtonId));
    adv(s, 600);
    t.up(0);
    adv(s, 300);
    t.up(1);
    adv(s, 300);
    t.up(2);
    adv(s, 400);
  } else if (id === 'E') {
    t.down(1, 'accel');
    t.down(2, 'left');
    adv(s, 600);
    t.move(2, 'right');
    adv(s, 600);
  } else {
    p.steps[0].forEach((b, i) => t.down(i, b));
    if (id === 'F') t.down(9, null);
    adv(s, 1100);
  }
  releaseAll(s);
}

test('runner: a perfect user passes all six patterns, 20 trials each (simulated)', () => {
  const s = sim();
  for (const p of PATTERNS) {
    s.r.start(s.now, s.cancels);
    for (let i = 0; i < p.trials; i++) perfectTrial(s, p.id);
  }
  const sum = s.r.summary();
  note('    ' + sum.map((x) => `${x.id} ${x.pass}/${x.trials}`).join('  '));
  ok(s.r.phase === 'done', `phase ${s.r.phase}`);
  ok(sum.every((x) => x.pass === 20 && x.fail === 0), 'every trial should pass');
});

test('runner: a missing finger fails by timeout and names what was seen', () => {
  const s = sim();
  s.r.start(s.now, 0);
  s.r.start(s.now, 0);
  s.r.phase = 'running';
  s.r.patternIndex = 2; // pattern C needs four buttons
  s.t.down(1, 'left');
  s.t.down(2, 'accel');
  s.t.down(3, 'brake');
  adv(s, 9000);
  const last = s.r.results[s.r.results.length - 1];
  ok(last && !last.pass && last.detail.includes('left+accel+brake'), 'timeout failure with the buttons seen');
});

test('runner: a cancelled touch during a trial is a failure', () => {
  const s = sim();
  s.r.start(s.now, s.cancels);
  [['left'], ['accel'], ['handbrake']].forEach((b, i) => s.t.down(i, b[0] as ButtonId));
  adv(s, 300);
  s.cancels++;
  adv(s, 100);
  const last = s.r.results[s.r.results.length - 1];
  ok(last && !last.pass && last.detail.includes('cancelled'), 'cancel counted as failure');
});

test('runner: a dropped button mid-pattern is caught', () => {
  const s = sim();
  s.r.start(s.now, 0);
  s.r.patternIndex = 3; // D
  ['left', 'accel', 'brake', 'handbrake'].forEach((b, i) => s.t.down(i, b as ButtonId));
  adv(s, 600);
  s.t.up(0);
  adv(s, 300);
  s.t.up(3); // handbrake dropped out of order: accel+brake remain, not the expected next set
  adv(s, 600);
  const last = s.r.results[s.r.results.length - 1];
  ok(last && !last.pass, 'out-of-order drop fails the trial');
});

run();
