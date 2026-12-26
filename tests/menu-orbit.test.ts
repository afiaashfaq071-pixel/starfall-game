import { ok, run, test } from './harness';
import { AUTO_RATE, IDLE_S, MenuOrbit, PITCH_MAX, PITCH_MIN } from '../src/render/menu-orbit';

const step = (o: MenuOrbit, sec: number): void => {
  for (let t = 0; t < sec; t += 1 / 60) o.update(1 / 60);
};

test('automatic rotation turns the car at the turntable rate', () => {
  const o = new MenuOrbit();
  const y0 = o.yaw;
  step(o, 2);
  ok(Math.abs(o.yaw - y0 - AUTO_RATE * 2) < 0.02, `yaw moved ${o.yaw - y0}`);
});

test('dragging right turns the car to the right and pauses automatic rotation', () => {
  const o = new MenuOrbit();
  o.begin();
  o.drag(100, 0);
  step(o, 0.5);
  ok(o.yaw > 0.6 + 0.5 && !o.autoActive && o.dragging, 'turned by hand');
  const held = o.yaw;
  step(o, 1.5);
  ok(Math.abs(o.yaw - held) < 0.001, 'no automatic turning while held');
});

test('up/down drag changes the viewing angle within limits', () => {
  const o = new MenuOrbit();
  o.begin();
  o.drag(0, 5000);
  step(o, 1);
  ok(o.pitch <= PITCH_MAX + 1e-6 && o.pitch > PITCH_MAX - 0.02, `max ${o.pitch}`);
  o.drag(0, -50000);
  step(o, 1);
  ok(o.pitch >= PITCH_MIN - 1e-6 && o.pitch < PITCH_MIN + 0.02, `min ${o.pitch}`);
});

test('after release the car stays put for a while, then automatic rotation resumes from where it was', () => {
  const o = new MenuOrbit();
  o.begin();
  o.drag(200, 100);
  o.end();
  step(o, 1);
  const y = o.yaw;
  step(o, IDLE_S - 1 - 0.3);
  ok(!o.autoActive && Math.abs(o.yaw - y) < 0.01, 'still waiting');
  step(o, 1);
  ok(o.autoActive && o.yaw > y + 0.1, 'resumed, continuing from the dragged angle');
});

test('the viewing angle eases back to default after the idle time', () => {
  const o = new MenuOrbit();
  o.begin();
  o.drag(0, 100);
  o.end();
  step(o, 1);
  ok(o.pitch > 0.2, 'raised');
  step(o, 12);
  ok(Math.abs(o.pitch) < 0.02, `back to default (${o.pitch})`);
});

test('motion is smooth: one large drag does not jump in a single frame', () => {
  const o = new MenuOrbit();
  o.begin();
  o.drag(300, 0);
  const y0 = o.yaw;
  o.update(1 / 60);
  ok(o.yaw - y0 < 300 * 0.009 * 0.5, 'eased');
});

void run();
