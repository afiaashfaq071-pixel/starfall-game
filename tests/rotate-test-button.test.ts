import { ok, run, test } from './harness';
import { describeAttempt, runRotateAttempt } from '../src/app/rotate-test-button';

const granted = { ok: true } as const;
const refused = { ok: false, reason: 'NotSupportedError' } as const;

test('fullscreen is requested before the lock, both succeed', async () => {
  const order: string[] = [];
  const a = await runRotateAttempt({ enterFullscreen: async () => void order.push('fs'), lock: async () => (order.push('lock'), granted) });
  ok(order.join() === 'fs,lock' && a.fullscreen && a.lock.ok, 'order and result');
  ok(describeAttempt(a).includes('accepted'), 'message');
});

test('fullscreen refused: lock is still attempted and the failure is reported', async () => {
  let locked = 0;
  const a = await runRotateAttempt({ enterFullscreen: () => Promise.reject(Object.assign(new Error('x'), { name: 'TypeError' })), lock: async () => (locked++, refused) });
  ok(!a.fullscreen && a.fullscreenReason === 'TypeError' && locked === 1, 'fullscreen failure kept');
  ok(describeAttempt(a).includes('refused') && describeAttempt(a).includes('manually'), 'fallback message mentions manual rotation');
});

test('lock refused after fullscreen succeeded is reported as refused', async () => {
  const a = await runRotateAttempt({ enterFullscreen: async () => {}, lock: async () => refused });
  ok(a.fullscreen && !a.lock.ok, 'fullscreen ok, lock refused');
});

void run();
