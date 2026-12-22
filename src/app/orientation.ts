/**
 * Landscape handling for start-up. Pure logic (no DOM), unit tested.
 *
 * Browsers do not let an ordinary web page force orientation. Screen Orientation lock() only works in fullscreen or an
 * installed app, and needs a user gesture. So the reliable behaviour is: try the lock where it may work, and otherwise
 * hold the start-up (splash, loading, menu) until the device really is in landscape.
 */

/** Same rule as the CSS rotate prompt in style.css: portrait and narrower than 900 px. */
export function needsLandscape(width: number, height: number): boolean {
  return height > width && width <= 900;
}

/** Resolves landscape() when the device is (or becomes) landscape. Call check() from resize/orientation events. */
export class OrientationGate {
  private waiters: Array<() => void> = [];

  constructor(private readonly portrait: () => boolean) {}

  get isPortrait(): boolean {
    return this.portrait();
  }

  /** Resolves at once in landscape, otherwise when check() next sees landscape. Does not restart or time out. */
  landscape(): Promise<void> {
    if (!this.portrait()) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  check(): void {
    if (this.waiters.length === 0 || this.portrait()) return;
    const w = this.waiters;
    this.waiters = [];
    for (const r of w) r();
  }

  get waiting(): number {
    return this.waiters.length;
  }
}

export type LockResult = { ok: true } | { ok: false; reason: string };

/** Try the Screen Orientation lock. Never throws; a refusal (not fullscreen, no gesture, unsupported) is reported as a result. */
export async function tryLockLandscape(screenOrientation: unknown): Promise<LockResult> {
  // Typed as unknown because the DOM typings for ScreenOrientation differ between TypeScript versions.
  const orientation = screenOrientation as { lock?: (o: 'landscape') => Promise<void> } | undefined | null;
  if (!orientation || typeof orientation.lock !== 'function') return { ok: false, reason: 'unsupported' };
  try {
    await orientation.lock('landscape');
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.name : String(e) };
  }
}
