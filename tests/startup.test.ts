import { ok, run, test } from './harness';
import { StartupError, runStartup, tryLoadAsset, withTimeout, type StartupProgress, type Timers } from '../src/app/startup';

/** Manual timers so timeouts are tested without waiting. */
class FakeTimers implements Timers {
  private next = 1;
  readonly pending = new Map<number, () => void>();
  set(fn: () => void): unknown {
    const id = this.next++;
    this.pending.set(id, fn);
    return id;
  }
  clear(id: unknown): void {
    this.pending.delete(id as number);
  }
  fireAll(): void {
    for (const [id, fn] of [...this.pending]) {
      this.pending.delete(id);
      fn();
    }
  }
}

const ok1 = (label: string, log: string[]) => ({ label, run: async () => void log.push(label) });

test('tasks run in order and progress is real step counts', async () => {
  const log: string[] = [];
  const prog: StartupProgress[] = [];
  const t = new FakeTimers();
  await runStartup([ok1('a', log), ok1('b', log), ok1('c', log)], (p) => prog.push({ ...p }), t);
  ok(log.join() === 'a,b,c', 'order');
  const last = prog[prog.length - 1];
  ok(last.done === 3 && last.total === 3, 'ends at 3/3');
  for (let i = 1; i < prog.length; i++) ok(prog[i].done >= prog[i - 1].done, 'progress never goes backwards');
  ok(prog.every((p) => p.done <= p.total), 'never above total');
  ok(prog.some((p) => p.done === 1 && p.total === 3), 'reports a real intermediate step');
  ok(t.pending.size === 0, 'all timeouts cleared');
});

test('progress never reports done before the task actually finished', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const prog: StartupProgress[] = [];
  const p = runStartup([{ label: 'slow', run: () => gate }], (x) => prog.push({ ...x }), new FakeTimers());
  await Promise.resolve();
  ok(prog.every((x) => x.done === 0), 'still at 0 while the task runs');
  release();
  await p;
  ok(prog[prog.length - 1].done === 1, 'done after it finished');
});

test('a failing required task rejects with StartupError naming the task and stops the rest', async () => {
  const log: string[] = [];
  let err: unknown = null;
  try {
    await runStartup([ok1('a', log), { label: 'gpu', run: () => Promise.reject(new Error('no webgl')) }, ok1('c', log)], () => {}, new FakeTimers());
  } catch (e) {
    err = e;
  }
  ok(err instanceof StartupError, 'StartupError');
  const se = err as StartupError;
  ok(se.task === 'gpu' && se.message === 'no webgl' && !se.timedOut, 'details kept');
  ok(log.join() === 'a', 'tasks after the failure did not run');
});

test('a task that never finishes times out instead of hanging', async () => {
  const t = new FakeTimers();
  const p = runStartup([{ label: 'hang', run: () => new Promise<void>(() => {}), timeoutMs: 50 }], () => {}, t);
  await Promise.resolve();
  t.fireAll();
  let err: unknown = null;
  try {
    await p;
  } catch (e) {
    err = e;
  }
  ok(err instanceof StartupError && (err as StartupError).timedOut, 'timed out');
});

test('an optional task failing is skipped and reported, startup still completes', async () => {
  const log: string[] = [];
  const res = await runStartup(
    [ok1('a', log), { label: 'logo', optional: true, run: () => Promise.reject(new Error('404')) }, ok1('c', log)],
    () => {},
    new FakeTimers(),
  );
  ok(log.join() === 'a,c', 'ran the rest');
  ok(res.skipped.join() === 'logo', 'skip recorded');
});

test('withTimeout clears its timer on success and on failure', async () => {
  const t = new FakeTimers();
  await withTimeout(Promise.resolve(1), 10, 'x', t);
  ok(t.pending.size === 0, 'cleared after success');
  try {
    await withTimeout(Promise.reject(new Error('boom')), 10, 'x', t);
  } catch {
    /* expected */
  }
  ok(t.pending.size === 0, 'cleared after failure');
});

test('retry: the same task list can be run again after a failure', async () => {
  let fail = true;
  const tasks = [
    {
      label: 'flaky',
      run: async () => {
        if (fail) throw new Error('x');
      },
    },
  ];
  let first: unknown = null;
  try {
    await runStartup(tasks, () => {}, new FakeTimers());
  } catch (e) {
    first = e;
  }
  ok(first instanceof StartupError, 'first run fails');
  fail = false;
  await runStartup(tasks, () => {}, new FakeTimers());
});

test('missing branding asset is reported as a result, not thrown', async () => {
  const bad = await tryLoadAsset(() => Promise.reject(new Error('404 gripline-logo.jpg')));
  ok(!bad.ok && bad.reason.includes('404'), 'failure reported');
  const good = await tryLoadAsset(() => Promise.resolve());
  ok(good.ok, 'success reported');
});

void run();
