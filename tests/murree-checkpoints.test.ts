import { C_JOIN_S, C_START_S } from '../src/game/murree-layout';
import { buildCheckpoints, CAR_HALF_LENGTH, MurreeProgress, PROGRESS_KEY, ROUTES, type RouteKey } from '../src/game/murree-checkpoints';
import { murreeNetwork, pointAt } from '../src/game/murree-map';
import type { StorageLike } from '../src/save/best-score';
import { ok, run, test } from './harness';

const net = murreeNetwork();
const layout = buildCheckpoints(net);
const mem = (init: Record<string, string> = {}): StorageLike & { data: Record<string, string> } => {
  const data = { ...init };
  return { data, getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => void (data[k] = v) };
};
const fresh = (st = mem()): MurreeProgress => {
  net.hintY = NaN;
  return new MurreeProgress(net, layout, st);
};

/** The stretches of road a route's journey drives: [road, from, to]. */
function journey(route: RouteKey): Array<[string, number, number]> {
  const own = `route-${route}`;
  return route === 'c'
    ? [['start', 0, C_START_S + 20], [own, 0, net.roadById(own).length], ['finish-road', C_JOIN_S, 400], ['finish-run', 0, 119]]
    : [['start', 0, 707], [own, 0, net.roadById(own).length], ['finish-road', 0, 400], ['finish-run', 0, 119]];
}

/** Drive a journey kinematically (car centre on the centre line, heading along the road) feeding the progress logic every 1.5 m. */
function drive(p: MurreeProgress, legs: Array<[string, number, number]>, reverse = false): void {
  const L = reverse ? [...legs].reverse() : legs;
  let first = true;
  for (const [id, a, b] of L) {
    const r = net.roadById(id);
    const n = Math.floor((b - a) / 1.5);
    for (let k = 0; k <= n; k++) {
      const s = reverse ? b - k * 1.5 : a + k * 1.5;
      const pt = pointAt(r, s);
      if (first) {
        net.hintY = pt.y;
        first = false;
      }
      const st = { x: pt.x, z: pt.z, psi: reverse ? pt.psi + Math.PI : pt.psi };
      net.collide({ ...(st as object), u: 0, w: 0, r: 0 } as never);
      p.step(st);
    }
  }
}

test('CP layout: about one checkpoint per kilometre, the finish is the last of every route, none in a tunnel, bridge or flyover', () => {
  ok(layout.all.filter((c) => c.kind === 'cp').length >= 45, `arches ${layout.all.filter((c) => c.kind === 'cp').length} + finish`);
  const totals = ROUTES.map((k) => layout.route[k].length);
  ok(totals[0] >= 11 && totals[0] <= 13 && totals[1] >= 8 && totals[1] <= 9 && totals[2] >= 30 && totals[2] <= 31, `route totals ${totals.join()}`);
  for (const k of ROUTES) {
    const l = layout.route[k];
    ok(l[l.length - 1].kind === 'finish' && l.slice(0, -1).every((c) => c.kind === 'cp'), `${k}: finish last`);
    ok(l[0].road === 'start', `${k}: shared start checkpoint first`);
    const fin = net.roadById('finish-run');
    ok(l[l.length - 1].road === fin.id && fin.length - l[l.length - 1].s < 40, 'finish line at the end of the finish run');
  }
  for (const c of layout.all) {
    const road = net.roadById(c.road);
    ok(!road.zones.some((z) => c.s > z.s0 - 30 && c.s < z.s1 + 30), `checkpoint ${c.id} on ${c.road} at ${c.s.toFixed(0)} is in a structure`);
    ok(c.half > 8 && c.half < 30, 'arch spans the road');
  }
  // gaps along each route
  const jd = (k: RouteKey, c: { road: string; s: number }): number => (c.road === 'start' ? c.s : c.road === 'finish-run' ? (k === 'c' ? C_START_S + net.roadById('route-c').length + (400 - C_JOIN_S) : 707 + net.roadById(`route-${k}`).length + 400) + c.s : (k === 'c' ? C_START_S : 707) + c.s);
  for (const k of ROUTES) {
    const l = layout.route[k];
    for (let i = 1; i < l.length; i++) {
      const g = jd(k, l[i]) - jd(k, l[i - 1]);
      ok(g > 450 && g < 1500, `route ${k} gap ${i}: ${g.toFixed(0)} m`);
    }
  }
});

test('CP driving each route in order completes every checkpoint exactly once, finish last, with no other route\'s checkpoints', () => {
  for (const k of ROUTES) {
    const p = fresh();
    drive(p, journey(k));
    const ev = p.drain();
    const total = layout.route[k].length;
    ok(ev.filter((e) => e.kind === 'checkpoint').length === total - 1, `${k}: ${ev.filter((e) => e.kind === 'checkpoint').length} checkpoint events`);
    ok(ev.filter((e) => e.kind === 'finish').length === 1 && ev[ev.length - 1].kind === 'finish', `${k}: one finish, last`);
    const ns = ev.filter((e) => e.kind === 'checkpoint').map((e) => (e as { n: number }).n);
    ok(ns.every((n, i) => n === i + 1), `${k}: counted in order ${ns.slice(0, 4).join()}...`);
    ok(p.finished.has(k) && p.finished.size === 1, `${k}: only this route finished`);
    const foreign = [...p.done].filter((id) => !layout.route[k].some((c) => c.id === id));
    ok(foreign.length === 0, `${k}: no other route's checkpoints (${foreign.length})`);
    drive(p, journey(k)); // again: nothing counts twice
    ok(p.drain().length === 0, `${k}: driving it again gives no second reward or event`);
  }
});

test('CP the whole car must cross: the bumper going past the arch does not count, the rear does; reversing through does not count', () => {
  const p = fresh();
  const cp = layout.route.a[0];
  const road = net.roadById(cp.road);
  const put = (s: number): void => {
    const pt = pointAt(road, s);
    net.hintY = pt.y;
    p.step({ x: pt.x, z: pt.z, psi: pt.psi });
  };
  // approach; stop with the front 1.5 m past the arch (centre 0.8 m before it): the rear is still behind
  for (let s = cp.s - 30; s <= cp.s - 0.8; s += 0.5) put(s);
  ok(p.drain().length === 0 && !p.done.has(cp.id), 'front past the arch, rear behind: not counted');
  put(cp.s + CAR_HALF_LENGTH + 0.3);
  ok(p.done.has(cp.id) && p.drain().length === 1, 'rear past the arch: counted');
  const q = fresh();
  for (let s = cp.s + 30; s >= cp.s - 30; s -= 0.5) {
    const pt = pointAt(road, s);
    net.hintY = pt.y;
    q.step({ x: pt.x, z: pt.z, psi: pt.psi + Math.PI });
  }
  ok(q.done.size === 0, 'backwards through the arch: not counted');
  const w = fresh();
  drive(w, journey('a'), true);
  ok(w.done.size === 0 && w.finished.size === 0, 'a whole route driven backwards counts nothing');
});

test('CP an arch off to the side, or on another level, does not count', () => {
  const p = fresh();
  const cp = layout.route.a[0];
  const road = net.roadById(cp.road);
  for (let s = cp.s - 30; s <= cp.s + 30; s += 0.5) {
    const pt = pointAt(road, s);
    net.hintY = pt.y;
    p.step({ x: pt.x + Math.cos(pt.psi) * (cp.half + 3), z: pt.z - Math.sin(pt.psi) * (cp.half + 3), psi: pt.psi });
  }
  ok(p.done.size === 0, 'outside the arch width');
  const q = fresh();
  for (let s = cp.s - 30; s <= cp.s + 30; s += 0.5) {
    const pt = pointAt(road, s);
    q.step({ x: pt.x, z: pt.z, psi: pt.psi });
    net.hintY = cp.y - 25; // the car is on a road 25 m lower (e.g. under a flyover)
  }
  ok(q.done.size === 0, 'on another level');
});

test('CP the finish line stays locked until every earlier checkpoint of the route is done, then unlocks', () => {
  const p = fresh();
  // jump straight to the end of Route B without taking the checkpoints
  drive(p, [['route-b', 6400, 6780], ['finish-road', 0, 400], ['finish-run', 0, 119]]);
  const ev = p.drain();
  ok(ev.some((e) => e.kind === 'locked'), 'a locked notice');
  ok(!p.finished.has('b') && p.next('b')?.kind === 'cp', 'not finished');
  ok(!p.finishUnlocked('b'), 'still locked');
  // take them in order, then the finish works
  const q = fresh();
  const legs = journey('b');
  drive(q, legs.slice(0, 2));
  ok(q.finishUnlocked('b') && q.next('b')?.kind === 'finish', 'unlocked once all are done');
  ok(q.isDone(layout.route.b[layout.route.b.length - 1]), 'finish arch shows green when unlocked');
  drive(q, legs.slice(2));
  ok(q.finished.has('b'), 'finished');
  ok(ROUTES.filter((k) => k !== 'b').every((k) => !q.finishUnlocked(k)), 'the other routes\' finish lines stay locked');
});

test('CP progress is saved: restart keeps it, a reopened game keeps it, and the route follows the road driven', () => {
  const st = mem();
  const p = fresh(st);
  const legs = journey('c');
  drive(p, [legs[0], [legs[1][0], 0, 7400]]);
  const done = p.done.size;
  ok(done >= 8, `done ${done}`);
  ok(p.route === 'c', 'route follows the road');
  const sp = p.respawn();
  const last = layout.all[p.lastId as number];
  const lp = pointAt(net.roadById(last.road), last.s);
  ok(Math.hypot(sp.x - lp.x, sp.z - lp.z) < 15 && Math.hypot(sp.x - lp.x, sp.z - lp.z) > 5, 'restart puts the car just past the last checkpoint');
  ok(p.done.size === done, 'restart keeps the checkpoints');
  // reopen: a new progress object from the same storage
  const reopened = fresh(st);
  ok(reopened.done.size === done && reopened.lastId === p.lastId, 'saved across closing the game');
  ok(reopened.route === null, 'a fresh session starts on the start road');
  const spawn = new MurreeProgress(net, layout, mem()).respawn();
  ok(spawn.x === 0 && spawn.z === 0, 'with nothing done, restart is the start of the map');
  // corrupt save does not crash
  const bad = fresh(mem({ [PROGRESS_KEY]: '{not json' }));
  ok(bad.done.size === 0, 'corrupt save ignored');
  // finishing clears the restart point (restart goes back to the start) but keeps what is done
  const f = fresh();
  drive(f, journey('a'));
  ok(f.lastId === null && f.done.size === layout.route.a.length - 1, 'finished route keeps its checkpoints and restarts at the start');
});

test('CP switching route: checkpoints of the road being driven count, those of the other route do not', () => {
  const p = fresh();
  drive(p, [['start', 0, 707], ['route-a', 0, 2200]]);
  const a = [...p.done].length;
  ok(a >= 3 && p.route === 'a', `A checkpoints ${a}`);
  // now the car is put on Route B (teleport): its counter is its own
  drive(p, [['route-b', 0, 3000]]);
  ok(p.route === 'b', 'route switched');
  const bIds = new Set(layout.route.b.map((c) => c.id));
  const bDone = [...p.done].filter((id) => bIds.has(id)).length;
  ok(bDone >= 3, `B counted its own (${bDone})`);
  ok(p.counts().route === 'b' && p.counts().total === layout.route.b.length, 'counter is out of Route B\'s total');
});

void run();
