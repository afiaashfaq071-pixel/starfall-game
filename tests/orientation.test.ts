import { ok, run, test } from './harness';
import { OrientationGate, needsLandscape, tryLockLandscape } from '../src/app/orientation';

test('needsLandscape matches the CSS rule (portrait and width <= 900)', () => {
  ok(needsLandscape(412, 915), 'phone portrait');
  ok(!needsLandscape(915, 412), 'phone landscape');
  ok(!needsLandscape(1280, 720), 'desktop landscape');
  ok(!needsLandscape(1080, 1920), 'wide portrait monitor is not blocked');
  ok(needsLandscape(900, 901), 'edge: 900 wide portrait');
  ok(!needsLandscape(500, 500), 'square is not portrait');
});

test('gate resolves immediately in landscape', async () => {
  const g = new OrientationGate(() => false);
  await g.landscape();
  ok(g.waiting === 0, 'nothing queued');
});

test('gate holds in portrait and releases once on rotation', async () => {
  let portrait = true;
  const g = new OrientationGate(() => portrait);
  let a = 0;
  let b = 0;
  const pa = g.landscape().then(() => a++);
  const pb = g.landscape().then(() => b++);
  g.check();
  await Promise.resolve();
  ok(a === 0 && b === 0 && g.waiting === 2, 'still held while portrait');
  portrait = false;
  g.check();
  await Promise.all([pa, pb]);
  ok(a === 1 && b === 1 && g.waiting === 0, 'both released exactly once');
  g.check();
  ok(a === 1, 'extra check does nothing');
});

test('rotating back to portrait after release holds new waiters again', async () => {
  let portrait = false;
  const g = new OrientationGate(() => portrait);
  await g.landscape();
  portrait = true;
  let done = false;
  void g.landscape().then(() => (done = true));
  await Promise.resolve();
  ok(!done, 'held');
  portrait = false;
  g.check();
  await Promise.resolve();
  ok(done, 'released');
});

test('lock: unsupported, refused and granted are all reported without throwing', async () => {
  ok(!(await tryLockLandscape(undefined)).ok, 'no orientation object');
  ok(!(await tryLockLandscape({})).ok, 'no lock function');
  const refused = await tryLockLandscape({ lock: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotSupportedError' })) });
  ok(!refused.ok && refused.reason === 'NotSupportedError', 'refusal reason kept');
  ok((await tryLockLandscape({ lock: () => Promise.resolve() })).ok, 'granted');
});

void run();
