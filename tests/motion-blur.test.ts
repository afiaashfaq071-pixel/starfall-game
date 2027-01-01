import { addMover, movers, pickMovers, MAX_MOVERS, type Mover } from '../src/render/motion-blur';
import { ok, run, test } from './harness';

const mk = (x: number, z: number, blur: number): Mover => ({ x, y: 0, z, psi: 0, hx: 1, hy: 1, hz: 2, dx: 0, dy: 0, dz: 0.5, blur });

test('MB the player is always first and stays sharp', () => {
  movers.length = 0;
  addMover(mk(10, 0, 1));
  addMover(mk(0, 0, 0));
  const list = pickMovers(0, 0);
  ok(list[0].blur === 0 && list.length === 2, 'player first');
  movers.length = 0;
});

test('MB only the nearest traffic within 90 m is kept, at most eight movers in all', () => {
  movers.length = 0;
  addMover(mk(0, 0, 0));
  for (let i = 1; i <= 20; i++) addMover(mk(i * 4, 0, 1));
  addMover(mk(200, 0, 1));
  const list = pickMovers(0, 0);
  ok(list.length === MAX_MOVERS, `capped at ${MAX_MOVERS}, got ${list.length}`);
  ok(list.slice(1).every((m, i) => m.x === (i + 1) * 4), 'nearest seven traffic cars');
  ok(!list.some((m) => m.x === 200), 'far car dropped');
  movers.length = 0;
  addMover(mk(500, 0, 1));
  ok(pickMovers(0, 0).length === 0, 'nothing in range');
  movers.length = 0;
});

test('MB the list never grows past its cap', () => {
  movers.length = 0;
  for (let i = 0; i < 200; i++) addMover(mk(i, 0, 1));
  ok(movers.length === 64, 'capped at 64');
  movers.length = 0;
});

run();
