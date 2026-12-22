import { ok, run, test } from './harness';
import { LoadingMeter } from '../src/app/loading-meter';
import { CAR_CATALOG, CarSelection, DEFAULT_CAR_ID, isSelectable } from '../src/game/cars';
import { QUALITY_KEY, loadQuality, saveQuality } from '../src/save/settings';
import { resolveTier } from '../src/quality';
import { ScreenFlow, canMove, type FeatureId, type ScreenId } from '../src/ui/flow';
import { runStartup, type Timers } from '../src/app/startup';

const mem = (init: Record<string, string> = {}) => {
  const d = { ...init };
  return { d, getItem: (k: string) => (k in d ? d[k] : null), setItem: (k: string, v: string) => void (d[k] = v) };
};
const noTimers: Timers = { set: () => 0, clear: () => {} };

// ---- loading meter ----
test('meter: never shows more than the real progress', () => {
  const m = new LoadingMeter(2500);
  m.start(0);
  m.setReal(0.3);
  ok(m.shown(10000) === 0.3, 'capped at real even after a long time');
  ok(m.percent(10000) === 30, 'percent equals real');
});

test('meter: paced, so the screen lasts at least minMs even when real work is instant', () => {
  const m = new LoadingMeter(2500);
  m.start(0);
  m.setReal(1);
  ok(m.percent(0) === 0, 'starts at 0');
  ok(m.percent(1250) === 50, 'half way at half the time');
  ok(!m.finished(2499), 'not finished before minMs');
  ok(m.percent(2499) === 99, 'shows 99 not 100 before complete');
  ok(m.finished(2500) && m.percent(2500) === 100, 'finished at minMs');
});

test('meter: slow real work holds below 100 until it really finishes', () => {
  const m = new LoadingMeter(1000);
  m.start(0);
  m.setReal(0.6);
  ok(m.percent(5000) === 60 && !m.finished(5000), 'waits at 60 while work is unfinished');
  m.setReal(1);
  ok(m.finished(5000) && m.percent(5000) === 100, 'completes after real 100');
});

test('meter: monotonic, ignores backwards or invalid real values', () => {
  const m = new LoadingMeter(1000);
  m.start(0);
  m.setReal(0.5);
  m.setReal(0.2);
  m.setReal(NaN);
  m.setReal(5);
  ok(m.realFraction === 1, 'clamped');
  let last = 0;
  for (let t = 0; t <= 1200; t += 50) {
    const v = m.shown(t);
    ok(v >= last, 'never decreases');
    last = v;
  }
});

test('meter: restart (retry) resets to zero', () => {
  const m = new LoadingMeter(1000);
  m.start(0);
  m.setReal(1);
  ok(m.finished(1000), 'done');
  m.start(2000);
  ok(m.percent(2000) === 0 && !m.finished(2000), 'reset');
});

test('startup reports weighted real fraction ending at exactly 1', async () => {
  const fr: number[] = [];
  await runStartup(
    [
      { label: 'a', weight: 1, run: async () => {} },
      { label: 'b', weight: 3, run: async () => {} },
    ],
    (p) => fr.push(p.fraction),
    noTimers,
  );
  ok(fr[0] === 0 && fr[fr.length - 1] === 1, 'from 0 to 1');
  ok(fr.includes(0.25), 'weights respected');
  for (let i = 1; i < fr.length; i++) ok(fr[i] >= fr[i - 1], 'monotonic');
});

// ---- cars ----
test('cars: only the placeholder is selectable; planned cars are refused', () => {
  const s = new CarSelection();
  ok(s.selectedId === DEFAULT_CAR_ID && s.selected.status === 'available', 'default');
  ok(!s.select('supra-mk4') && !s.select('gtr-r35') && !s.select('nope'), 'planned and unknown refused');
  ok(s.selectedId === DEFAULT_CAR_ID, 'selection unchanged');
  ok(s.select('placeholder'), 'placeholder can be selected');
  ok(isSelectable('placeholder') && !isSelectable('supra-mk4'), 'selectable flags');
});

test('cars: catalogue lists the two planned cars as planned, not available', () => {
  const planned = CAR_CATALOG.filter((c) => c.status === 'planned').map((c) => c.name);
  ok(planned.includes('Toyota Supra MK4') && planned.includes('Nissan GT-R R35'), 'planned names');
  ok(CAR_CATALOG.filter((c) => c.status === 'available').length === 1, 'exactly one available car');
  ok(new Set(CAR_CATALOG.map((c) => c.id)).size === CAR_CATALOG.length, 'unique ids');
});

// ---- saved quality ----
test('quality: saved choice is used only when the URL does not set one', () => {
  ok(resolveTier('').name === 'low', 'default low');
  ok(resolveTier('', 'high').name === 'high', 'saved high');
  ok(resolveTier('?quality=low', 'high').name === 'low', 'URL wins over saved');
  ok(resolveTier('?quality=bogus', 'high').name === 'low', 'bad URL value gives low, as before');
  ok(resolveTier('?fps=60', 'medium').targetFps === 60 && resolveTier('?fps=60', 'medium').name === 'medium', 'fps override keeps saved tier');
});

test('quality storage: round trip, invalid values and blocked storage', () => {
  const s = mem();
  ok(loadQuality(s) === null, 'nothing saved');
  ok(saveQuality(s, 'medium') && s.d[QUALITY_KEY] === 'medium' && loadQuality(s) === 'medium', 'round trip');
  ok(loadQuality(mem({ [QUALITY_KEY]: 'ultra' })) === null && loadQuality(mem({ [QUALITY_KEY]: '__proto__' })) === null, 'invalid ignored');
  ok(loadQuality(null) === null && !saveQuality(null, 'low'), 'no storage');
  const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  ok(loadQuality(throwing) === null && !saveQuality(throwing, 'low'), 'throwing storage does not throw');
});

// ---- flow: new screens ----
const walk = (f: ScreenFlow, to: ScreenId, feat: FeatureId | null = null): boolean => {
  const t = f.begin(to, feat);
  return t ? f.complete(t) : false;
};
const atMenu = (): ScreenFlow => {
  const f = new ScreenFlow();
  walk(f, 'loading');
  walk(f, 'menu');
  return f;
};

test('flow: menu <-> garage and menu <-> settings, with no two screens at once', () => {
  const f = atMenu();
  ok(walk(f, 'garage') && f.screen === 'garage', 'garage');
  ok(f.begin('settings') === null && f.begin('game') === null, 'garage cannot jump to settings or game');
  ok(walk(f, 'menu'), 'back');
  ok(walk(f, 'settings') && f.screen === 'settings', 'settings');
  ok(f.begin('garage') === null, 'settings cannot jump to garage');
  ok(walk(f, 'menu'), 'back');
});

test('flow: garage can open coming-soon (modification) and return to garage or menu', () => {
  const f = atMenu();
  walk(f, 'garage');
  ok(walk(f, 'coming-soon', 'modification'), 'open');
  ok(walk(f, 'garage'), 'back to garage');
  walk(f, 'coming-soon', 'modification');
  ok(canMove('coming-soon', 'menu'), 'menu also allowed');
});

test('flow: every new menu feature opens coming-soon', () => {
  const f = atMenu();
  for (const feat of ['store', 'challenges', 'progress', 'premium', 'rewards', 'play'] as FeatureId[]) {
    ok(walk(f, 'coming-soon', feat) && f.current.feature === feat, feat);
    ok(walk(f, 'menu'), 'back');
  }
});

test('flow: 60 rapid garage/settings round trips end idle on the menu', () => {
  const f = atMenu();
  for (let i = 0; i < 30; i++) {
    ok(walk(f, 'garage') && walk(f, 'menu') && walk(f, 'settings') && walk(f, 'menu'), 'round ' + i);
  }
  ok(f.screen === 'menu' && !f.busy, 'idle');
});

void run();
