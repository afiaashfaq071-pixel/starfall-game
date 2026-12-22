import { MODE_CATEGORIES, mapsForCategory, previewFor, timeTrialLevels, challengeSlots, Selection, getCategory } from '../src/game/modes';
import { mapsForMode } from '../src/maps/registry';
import { test, run, ok } from './harness';
void mapsForMode;
const eq = (a: unknown, b: unknown): void => ok(JSON.stringify(a) === JSON.stringify(b), `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

const ids = (m: ModeIdArg): string[] => mapsForCategory(m).map((d) => d.id);
type ModeIdArg = Parameters<typeof mapsForCategory>[0];

test('five categories with exact names', () => {
  eq(MODE_CATEGORIES.map((c) => c.title), ['Open World Driving', 'Open World Drifting', 'Open World Explore', 'Time Trial', 'Racing Challenges']);
});
test('driving maps', () => eq(ids('driving').sort(), ['islamabad', 'mumbai', 'texas']));
test('drifting maps', () => eq(ids('drifting').sort(), ['melbourne', 'new-york']));
test('explore maps', () => eq(ids('explore').sort(), ['karachi', 'kashmir', 'lahore', 'murree']));
test('time trial and challenges list no maps', () => {
  eq(ids('time-trial'), []);
  eq(ids('challenges'), []);
});
test('test-arena never listed', () => {
  for (const c of MODE_CATEGORIES) ok(!ids(c.id).includes('test-arena'), c.id);
});
test('no map in two categories', () => {
  const all = (['driving', 'drifting', 'explore'] as const).flatMap((m) => ids(m));
  eq(new Set(all).size, 9);
});
test('status labels match counts', () => {
  for (const c of MODE_CATEGORIES) if (c.kind === 'maps') eq(c.status, `${mapsForCategory(c.id).length} maps`);
});
test('previews come from definitions', () => {
  const k = mapsForCategory('explore').find((d) => d.id === 'kashmir');
  ok(!!k, 'kashmir');
  if (k) eq(previewFor(k).weather, 'snow');
  const m = mapsForCategory('explore').find((d) => d.id === 'murree');
  if (m) eq(previewFor(m).weather, 'rain');
});
test('time trial slots: 100, only level 1 open, no best times', () => {
  const l = timeTrialLevels();
  eq(l.length, 100);
  eq(l.filter((s) => !s.locked).length, 1);
  ok(l.every((s) => s.bestTimeMs === null), 'bt');
});
test('challenge slots honest', () => {
  const c = challengeSlots();
  ok(c.every((s) => s.difficulty === 0 && s.bestTimeMs === null), 'honest');
});
test('selection rejects maps of other modes', () => {
  const s = new Selection();
  s.pickMode('drifting');
  ok(!s.pickMap('texas'), 'texas');
  ok(!s.pickMap('test-arena'), 'arena');
  ok(s.pickMap('melbourne'), 'mel');
  s.pickMode('driving');
  eq(s.mapId, null);
});
test('selection start is single-flight', async () => {
  const s = new Selection();
  s.pickMode('driving');
  s.pickMap('texas');
  let calls = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const a = s.start(async () => { calls++; await gate; });
  const b = await s.start(async () => { calls++; });
  eq(b, false);
  ok(s.busy, 'busy');
  release();
  eq(await a, true);
  eq(calls, 1);
  ok(!s.busy, 'free');
});
test('failed load frees the guard', async () => {
  const s = new Selection();
  s.pickMode('explore');
  s.pickMap('karachi');
  let threw = false;
  try { await s.start(async () => { throw new Error('x'); }); } catch { threw = true; }
  ok(threw && !s.busy, 'freed');
  ok(getCategory('explore') !== undefined, 'cat');
});

import { ScreenFlow, canMove } from '../src/ui/flow';
test('flow: play path and back path allowed', () => {
  ok(canMove('menu', 'modes') && canMove('modes', 'maps') && canMove('maps', 'confirm') && canMove('confirm', 'game'), 'forward');
  ok(canMove('confirm', 'maps') && canMove('maps', 'modes') && canMove('modes', 'menu'), 'back');
  ok(canMove('modes', 'levels') && canMove('modes', 'challenges') && canMove('levels', 'modes') && canMove('challenges', 'modes'), 'tt/ch');
});
test('flow: no skipping steps', () => {
  ok(!canMove('menu', 'maps') && !canMove('menu', 'confirm') && !canMove('modes', 'game') && !canMove('maps', 'game') && !canMove('levels', 'game') && !canMove('challenges', 'game'), 'skips refused');
});
test('flow: double press on Play moves once', () => {
  const f = new ScreenFlow();
  const go = (to: Parameters<ScreenFlow['begin']>[0]): void => { const t = f.begin(to); if (t) f.complete(t); };
  go('loading'); go('menu');
  const a = f.begin('modes');
  ok(a !== null && f.begin('modes') === null && f.begin('garage') === null, 'second refused');
  if (a) f.complete(a);
  ok(f.screen === 'modes', 'modes');
});
test('flow: failed load leaves confirm screen', () => {
  const f = new ScreenFlow();
  for (const s of ['loading', 'menu', 'modes', 'maps', 'confirm'] as const) { const t = f.begin(s); if (t) f.complete(t); }
  const t = f.begin('game');
  ok(t !== null, 'begin');
  if (t) f.cancel(t);
  ok(f.screen === 'confirm' && !f.busy, 'still confirm, free');
  ok(f.begin('game') !== null, 'retry allowed');
});
void run();
