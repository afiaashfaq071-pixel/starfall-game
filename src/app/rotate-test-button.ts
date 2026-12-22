/**
 * TEMPORARY TEST FEATURE: "ROTATE TO LANDSCAPE" button on the portrait prompt.
 * It exists only to test whether a real phone's browser accepts fullscreen + orientation lock from a tap.
 *
 * To remove before release:
 *   1. delete this file and tests/rotate-test-button.test.ts (and its entries in tests/tsconfig.json and package.json),
 *   2. delete the `installRotateTestButton` import and call in src/main.ts (marked TEMPORARY),
 *   3. delete the "TEMPORARY rotate test button" block in src/ui/ui.css.
 * Nothing else depends on it.
 */
import { tryLockLandscape, type LockResult } from './orientation';

export interface RotateAttempt {
  fullscreen: boolean;
  fullscreenReason: string;
  lock: LockResult;
}

export interface RotateEnv {
  /** Enter fullscreen. Must reject or throw if the browser refuses. */
  enterFullscreen(): Promise<void>;
  /** Result of trying the orientation lock. */
  lock(): Promise<LockResult>;
}

/** Fullscreen first (Chrome on Android only allows the lock while fullscreen), then the lock. Never throws. */
export async function runRotateAttempt(env: RotateEnv): Promise<RotateAttempt> {
  let fullscreen = false;
  let fullscreenReason = 'ok';
  try {
    await env.enterFullscreen();
    fullscreen = true;
  } catch (e) {
    fullscreenReason = e instanceof Error ? e.name : String(e);
  }
  const lock = await env.lock();
  return { fullscreen, fullscreenReason, lock };
}

export function describeAttempt(a: RotateAttempt): string {
  if (a.lock.ok) return 'Landscape lock accepted.';
  return `This browser refused automatic rotation (${a.lock.reason}). Rotate your phone manually.`;
}

type FsEl = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };

export const ROTATE_TEST_BUTTON_ID = 'rotate-test-btn';

/** Adds the button to the existing #rotate prompt. Touch devices only. Returns a function that removes it. */
export function installRotateTestButton(prompt: HTMLElement): () => void {
  if (!matchMedia('(pointer: coarse)').matches) return () => {};
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.id = ROTATE_TEST_BUTTON_ID;
  btn.className = 'ui-btn ui-btn--primary';
  btn.textContent = 'Rotate to landscape';
  const note = document.createElement('p');
  note.className = 'rotate-test-note';
  note.setAttribute('role', 'status');
  prompt.classList.add('has-test-btn');
  prompt.append(btn, note);

  const onTap = async (): Promise<void> => {
    btn.disabled = true;
    const el = document.documentElement as FsEl;
    const a = await runRotateAttempt({
      enterFullscreen: async () => {
        if (el.requestFullscreen) await el.requestFullscreen();
        else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
        else throw new Error('unsupported');
      },
      lock: () => tryLockLandscape(screen.orientation),
    });
    (window as unknown as { griplineRotateTest?: RotateAttempt }).griplineRotateTest = a;
    note.textContent = describeAttempt(a);
    btn.disabled = false;
  };
  btn.addEventListener('click', () => void onTap());
  return () => {
    btn.remove();
    note.remove();
    prompt.classList.remove('has-test-btn');
  };
}
