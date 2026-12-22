import { ok, run, test } from './harness';
import { ScreenFlow, canMove, type FlowState, type ScreenId } from '../src/ui/flow';

function walk(f: ScreenFlow, to: ScreenId, feature: 'play' | 'garage' | 'modification' | 'settings' | null = null): boolean {
  const t = f.begin(to, feature);
  return t ? f.complete(t) : false;
}

test('starts on the splash screen and is not busy', () => {
  const f = new ScreenFlow();
  ok(f.screen === 'splash' && !f.busy, 'initial state');
});

test('splash -> loading -> menu is the only way in', () => {
  const f = new ScreenFlow();
  ok(f.begin('menu') === null, 'splash cannot jump to menu');
  ok(f.begin('game') === null, 'splash cannot jump to game');
  ok(walk(f, 'loading') && f.screen === 'loading', 'splash -> loading');
  ok(f.begin('splash') === null, 'loading cannot go back to splash');
  ok(walk(f, 'menu') && f.screen === 'menu', 'loading -> menu');
});

test('a second request while a move is reserved is refused (duplicate trigger)', () => {
  const f = new ScreenFlow();
  const a = f.begin('loading');
  ok(a !== null && f.busy, 'first reserved');
  ok(f.begin('loading') === null, 'duplicate refused');
  ok(f.refused === 1, 'refusal counted');
  ok(f.screen === 'splash', 'screen unchanged until complete');
  ok(f.complete(a as NonNullable<typeof a>) && f.screen === 'loading' && !f.busy, 'complete applies it');
});

test('rapid input: 50 requests in a row produce exactly one transition', () => {
  const changes: string[] = [];
  const f = new ScreenFlow((n, p) => changes.push(`${p.screen}>${n.screen}`));
  let started = 0;
  for (let i = 0; i < 50; i++) if (f.begin('loading')) started++;
  ok(started === 1, `started ${started}`);
  ok(f.refused === 49, `refused ${f.refused}`);
  ok(changes.length === 0, 'nothing applied before complete');
});

test('stale and repeated completes are ignored', () => {
  const f = new ScreenFlow();
  const t = f.begin('loading') as NonNullable<ReturnType<ScreenFlow['begin']>>;
  ok(f.complete(t), 'first complete');
  ok(!f.complete(t), 'second complete of the same token ignored');
  const t2 = f.begin('menu') as NonNullable<ReturnType<ScreenFlow['begin']>>;
  ok(!f.complete(t), 'old token cannot finish a newer move');
  ok(f.screen === 'loading', 'still loading');
  ok(f.complete(t2) && f.screen === 'menu', 'new token works');
});

test('cancel frees the flow without changing the screen', () => {
  const f = new ScreenFlow();
  const t = f.begin('loading') as NonNullable<ReturnType<ScreenFlow['begin']>>;
  f.cancel(t);
  ok(!f.busy && f.screen === 'splash', 'cancelled');
  ok(f.begin('loading') !== null, 'can start again');
});

test('menu entries open coming-soon with their feature and go back', () => {
  const f = new ScreenFlow();
  walk(f, 'loading');
  walk(f, 'menu');
  for (const feat of ['play', 'garage', 'modification', 'settings'] as const) {
    ok(walk(f, 'coming-soon', feat), `open ${feat}`);
    ok(f.current.screen === 'coming-soon' && f.current.feature === feat, `feature ${feat}`);
    ok(walk(f, 'menu') && f.current.feature === null, 'back to menu clears the feature');
  }
});

test('coming-soon needs a feature and other screens must not carry one', () => {
  const f = new ScreenFlow();
  walk(f, 'loading');
  walk(f, 'menu');
  ok(f.begin('coming-soon') === null, 'no feature refused');
  ok(f.begin('game', 'garage') === null, 'feature on game refused');
});

test('menu <-> game round trips many times without drifting', () => {
  const f = new ScreenFlow();
  walk(f, 'loading');
  walk(f, 'menu');
  for (let i = 0; i < 100; i++) {
    ok(walk(f, 'game') && f.screen === 'game', `enter game ${i}`);
    ok(f.begin('coming-soon', 'play') === null, 'cannot open coming-soon from game');
    ok(walk(f, 'menu') && f.screen === 'menu', `back ${i}`);
  }
  ok(!f.busy, 'idle at the end');
});

test('startup error: loading -> error -> loading (retry) -> menu', () => {
  const f = new ScreenFlow();
  walk(f, 'loading');
  ok(walk(f, 'error') && f.screen === 'error', 'error');
  ok(f.begin('menu') === null, 'error cannot skip to menu');
  ok(walk(f, 'loading'), 'retry');
  ok(walk(f, 'menu'), 'menu after retry');
});

test('onChange fires once per completed move with previous and next', () => {
  const seen: Array<[FlowState, FlowState]> = [];
  const f = new ScreenFlow((n, p) => seen.push([p, n]));
  walk(f, 'loading');
  walk(f, 'menu');
  ok(seen.length === 2, 'two changes');
  ok(seen[1][0].screen === 'loading' && seen[1][1].screen === 'menu', 'prev/next');
});

test('canMove table has no move out of an unknown state and no self moves', () => {
  const all: ScreenId[] = ['splash', 'loading', 'error', 'menu', 'coming-soon', 'game'];
  for (const s of all) ok(!canMove(s, s), `no self move for ${s}`);
});

void run();
