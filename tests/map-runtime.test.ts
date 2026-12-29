import { ok, run, test } from './harness';
import { MapLoadCancelledError, MapRuntime, type BuildContext, type ContentLoader, type MapContent, type SceneHost } from '../src/maps/runtime';
import { ResourceTracker, type Disposable } from '../src/maps/resources';
import { FlatGround, SquareWallCollision } from '../src/maps/world';
import { UnknownMapError, officialMaps } from '../src/maps/registry';
import { LOW } from '../src/quality';

// Fake scene and resources: the lifecycle logic is pure, so no Three.js is needed to test it.
class FakeHost implements SceneHost {
  nodes = new Set<object>();
  log: string[] = [];
  add(n: object): void {
    this.nodes.add(n);
    this.log.push('add');
  }
  remove(n: object): void {
    this.nodes.delete(n);
    this.log.push('remove');
  }
}

class FakeResource implements Disposable {
  disposed = 0;
  constructor(readonly log: string[], readonly name: string) {}
  dispose(): void {
    this.disposed++;
    this.log.push(`dispose ${this.name}`);
  }
}

interface Rig {
  host: FakeHost;
  rt: MapRuntime;
  all: FakeResource[];
  builds: string[];
  envCalls: string[];
  order: string[];
}

function rig(opts: { failBuild?: (id: string) => boolean; failLoad?: (id: string) => boolean; failDispose?: boolean; delayLoad?: Promise<void> } = {}): Rig {
  const host = new FakeHost();
  const all: FakeResource[] = [];
  const builds: string[] = [];
  const envCalls: string[] = [];
  const order: string[] = host.log;
  const loader: ContentLoader = async (id) => {
    if (opts.delayLoad) await opts.delayLoad;
    if (opts.failLoad?.(id)) throw new Error('content import failed');
    const content: MapContent = {
      build(ctx: BuildContext) {
        builds.push(ctx.def.id);
        order.push(`build ${ctx.def.id}`);
        const geo = ctx.resources.own(new FakeResource(order, `${ctx.def.id}.geo`));
        const mat = ctx.resources.shared('mat', () => new FakeResource(order, `${ctx.def.id}.mat`));
        ctx.resources.own(mat); // registered twice on purpose
        all.push(geo, mat);
        if (opts.failDispose) ctx.resources.own({ dispose: () => { throw new Error('boom'); } });
        ctx.add({ id: ctx.def.id, n: 1 });
        ctx.add({ id: ctx.def.id, n: 2 });
        if (opts.failBuild?.(ctx.def.id)) throw new Error('build failed');
        return { spawn: { ...ctx.def.spawn }, ground: new FlatGround(), collision: new SquareWallCollision(100) };
      },
    };
    return content;
  };
  const rt = new MapRuntime(host, loader, LOW, { onEnvironment: (d) => { envCalls.push(d.id); order.push(`env ${d.id}`); } });
  return { host, rt, all, builds, envCalls, order };
}

test('RUNTIME load builds the map, applies its environment and exposes the world', async () => {
  const r = rig();
  ok(r.rt.state === 'idle' && r.rt.current === null, 'initial');
  const m = await r.rt.load('karachi');
  ok(r.rt.state === 'ready' && r.rt.current === m && m.def.id === 'karachi', 'state');
  ok(r.host.nodes.size === 2, `nodes ${r.host.nodes.size}`);
  ok(r.envCalls.join() === 'karachi', 'environment hook');
  ok(m.world.collision.bounds.maxX === 100, 'world');
  ok(r.order.indexOf('env karachi') < r.order.indexOf('build karachi'), 'environment before content');
});

test('RUNTIME unload removes nodes and disposes each resource exactly once, even when registered twice', async () => {
  const r = rig();
  await r.rt.load('lahore');
  const rep = r.rt.unload();
  ok(r.rt.state === 'idle' && r.rt.current === null && r.host.nodes.size === 0, 'state');
  ok(rep !== null && rep.errors.length === 0, 'report');
  ok(r.all.length === 2 && r.all.every((x) => x.disposed === 1), `dispose counts ${r.all.map((x) => x.disposed)}`);
  ok(r.rt.unload() === null, 'second unload is a no-op');
  ok(r.all.every((x) => x.disposed === 1), 'disposed again');
});

test('RUNTIME loading the same map twice builds once, concurrently or after', async () => {
  const r = rig();
  const [a, b] = await Promise.all([r.rt.load('murree'), r.rt.load('murree')]);
  ok(a === b && r.builds.length === 1, `concurrent builds ${r.builds.length}`);
  const c = await r.rt.load('murree');
  ok(c === a && r.builds.length === 1 && r.host.nodes.size === 2, 'repeat');
});

test('RUNTIME switching maps unloads the old one before building the new one, so only one is in memory', async () => {
  const r = rig();
  await r.rt.load('texas');
  await r.rt.load('mumbai');
  const iDispose = r.order.indexOf('dispose texas.geo');
  const iBuild = r.order.indexOf('build mumbai');
  ok(iDispose >= 0 && iBuild > iDispose, `order ${r.order.join(' | ')}`);
  ok(r.rt.current?.def.id === 'mumbai' && r.host.nodes.size === 2, 'only new nodes remain');
  ok(r.all.filter((x) => x.name.startsWith('texas')).every((x) => x.disposed === 1), 'old disposed');
  ok(r.all.filter((x) => x.name.startsWith('mumbai')).every((x) => x.disposed === 0), 'new alive');
});

test('RUNTIME 100 load/unload cycles leave nothing behind', async () => {
  const r = rig();
  const ids = officialMaps().map((d) => d.id);
  for (let i = 0; i < 100; i++) {
    await r.rt.load(ids[i % ids.length]);
    ok(r.host.nodes.size === 2, `nodes during cycle ${i}`);
    if (i % 3 === 0) r.rt.unload();
  }
  r.rt.unload();
  ok(r.host.nodes.size === 0, 'nodes left');
  ok(r.all.length >= 100 && r.all.every((x) => x.disposed === 1), `undisposed: ${r.all.filter((x) => x.disposed !== 1).length}`);
  ok(r.rt.state === 'idle', 'state');
});

test('RUNTIME every one of the nine maps and the test arena can be loaded and unloaded', async () => {
  const r = rig();
  for (const id of [...officialMaps().map((d) => d.id), 'test-arena', 'test-road']) {
    const m = await r.rt.load(id);
    ok(m.def.id === id, id);
    r.rt.unload();
  }
  ok(r.builds.length === 11 && r.all.every((x) => x.disposed === 1) && r.host.nodes.size === 0, 'cleanup');
});

test('RUNTIME unknown id rejects and keeps the current map untouched', async () => {
  const r = rig();
  const m = await r.rt.load('kashmir');
  let err: unknown = null;
  try {
    await r.rt.load('atlantis');
  } catch (e) {
    err = e;
  }
  ok(err instanceof UnknownMapError, 'error type');
  ok(r.rt.state === 'ready' && r.rt.current === m && r.host.nodes.size === 2 && r.all.every((x) => x.disposed === 0), 'current map was disturbed');
});

test('RUNTIME a failing build rolls back fully, reports the error and can be retried', async () => {
  let failing = true;
  const r = rig({ failBuild: (id) => failing && id === 'islamabad' });
  await r.rt.load('texas');
  let err: unknown = null;
  try {
    await r.rt.load('islamabad');
  } catch (e) {
    err = e;
  }
  ok(err instanceof Error && err.message === 'build failed', 'error surfaced');
  ok(r.rt.state === 'error' && r.rt.current === null && r.rt.lastError === err, 'state');
  ok(r.host.nodes.size === 0, `partial nodes left: ${r.host.nodes.size}`);
  ok(r.all.every((x) => x.disposed === 1), 'partial resources left');
  failing = false;
  const m = await r.rt.load('islamabad');
  ok(r.rt.state === 'ready' && m.def.id === 'islamabad' && r.rt.lastError === null, 'retry');
});

test('RUNTIME a content import failure is reported and leaves a clean idle-like error state', async () => {
  const r = rig({ failLoad: () => true });
  let err: unknown = null;
  try {
    await r.rt.load('melbourne');
  } catch (e) {
    err = e;
  }
  ok(err instanceof Error && r.rt.state === 'error' && r.rt.current === null && r.host.nodes.size === 0 && r.builds.length === 0, 'state');
});

test('RUNTIME a newer request cancels a load that is still in flight', async () => {
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  const r = rig({ delayLoad: gate });
  const first = r.rt.load('karachi');
  const second = r.rt.load('lahore');
  let firstErr: unknown = null;
  first.catch((e) => (firstErr = e));
  release();
  const m = await second;
  await Promise.resolve();
  ok(firstErr instanceof MapLoadCancelledError, 'first not cancelled');
  ok(m.def.id === 'lahore' && r.builds.join() === 'lahore' && r.host.nodes.size === 2, `builds ${r.builds}`);
});

test('RUNTIME unload during a load cancels it and builds nothing', async () => {
  let release!: () => void;
  const gate = new Promise<void>((res) => (release = res));
  const r = rig({ delayLoad: gate });
  const p = r.rt.load('murree');
  r.rt.unload();
  release();
  let err: unknown = null;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  ok(err instanceof MapLoadCancelledError && r.builds.length === 0 && r.rt.state === 'idle' && r.host.nodes.size === 0, 'not cancelled cleanly');
});

test('RUNTIME a throwing dispose does not stop the others and is reported', async () => {
  const r = rig({ failDispose: true });
  await r.rt.load('texas');
  const rep = r.rt.unload();
  ok(rep !== null && rep.errors.length === 1, 'error not reported');
  ok(r.all.every((x) => x.disposed === 1) && r.host.nodes.size === 0 && r.rt.state === 'idle', 'cleanup stopped early');
});

test('TRACKER dedupes, disposes newest first, is idempotent and refuses new items after disposal', () => {
  const log: string[] = [];
  const t = new ResourceTracker();
  const a = t.own(new FakeResource(log, 'a'));
  const b = t.own(new FakeResource(log, 'b'));
  t.own(a);
  t.cleanup(() => log.push('cleanup'));
  ok(t.count === 3, `count ${t.count}`);
  const s1 = t.shared('k', () => new FakeResource(log, 's'));
  const s2 = t.shared('k', () => new FakeResource(log, 'other'));
  ok(s1 === s2 && t.count === 4, 'shared');
  const rep = t.disposeAll();
  ok(rep.disposed === 4 && rep.errors.length === 0, 'report');
  ok(log.indexOf('dispose b') < log.indexOf('dispose a') && log.indexOf('dispose s') < log.indexOf('dispose b'), `order ${log}`);
  ok(a.disposed === 1 && b.disposed === 1, 'once');
  ok(t.disposeAll().disposed === 0 && t.isDisposed, 'second disposeAll');
  let threw = false;
  try {
    t.own(new FakeResource(log, 'late'));
  } catch {
    threw = true;
  }
  ok(threw, 'accepted a resource after disposal');
});

void run();
