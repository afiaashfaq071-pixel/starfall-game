/**
 * Start-up sequencing with real progress. Each task is real work (create the renderer, decode the logo, build the
 * menu stage, fetch the first map's code). Progress is "tasks finished out of tasks total", never a made-up percentage.
 * Pure logic with an injectable timer, so it is unit tested.
 */

export interface StartupTask {
  /** Shown to the player while this task runs. */
  label: string;
  run(): Promise<void>;
  /** Fail this task if it takes longer than this. Default 20 s. */
  timeoutMs?: number;
  /** Relative size of this task, so the percentage reflects how much work is done. Default 1. */
  weight?: number;
  /** An optional task is skipped (not fatal) when it fails, for example the logo image. */
  optional?: boolean;
}

export interface StartupProgress {
  /** Fraction 0..1 of the total weight that has really finished. */
  fraction: number;
  done: number;
  total: number;
  label: string;
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(id: unknown): void;
}

export const realTimers: Timers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export class StartupError extends Error {
  constructor(
    readonly task: string,
    message: string,
    readonly timedOut = false,
  ) {
    super(message);
    this.name = 'StartupError';
  }
}

export const DEFAULT_TASK_TIMEOUT_MS = 20000;

export interface StartupResult {
  /** Labels of optional tasks that failed and were skipped. */
  skipped: string[];
}

/** Run tasks one after another. Rejects with StartupError on the first required task that fails or times out. */
export async function runStartup(
  tasks: readonly StartupTask[],
  onProgress: (p: StartupProgress) => void,
  timers: Timers = realTimers,
): Promise<StartupResult> {
  const skipped: string[] = [];
  const total = tasks.length;
  const weights = tasks.map((t) => Math.max(0, t.weight ?? 1));
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  let finished = 0;
  onProgress({ fraction: 0, done: 0, total, label: tasks[0]?.label ?? '' });
  for (let i = 0; i < total; i++) {
    const t = tasks[i];
    onProgress({ fraction: finished / sum, done: i, total, label: t.label });
    try {
      await withTimeout(t.run(), t.timeoutMs ?? DEFAULT_TASK_TIMEOUT_MS, t.label, timers);
    } catch (e) {
      if (t.optional) {
        skipped.push(t.label);
      } else if (e instanceof StartupError) {
        throw e;
      } else {
        throw new StartupError(t.label, e instanceof Error ? e.message : String(e));
      }
    }
    finished += weights[i];
    onProgress({ fraction: finished / sum, done: i + 1, total, label: tasks[i + 1]?.label ?? t.label });
  }
  return { skipped };
}

export function withTimeout<T>(p: Promise<T>, ms: number, label: string, timers: Timers = realTimers): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = timers.set(() => reject(new StartupError(label, `"${label}" took too long`, true)), ms);
    p.then(
      (v) => {
        timers.clear(id);
        resolve(v);
      },
      (e) => {
        timers.clear(id);
        reject(e);
      },
    );
  });
}

/** Result of trying to load a branding asset. A missing asset is reported, not thrown, so the UI can use its fallback. */
export type AssetResult = { ok: true } | { ok: false; reason: string };

export async function tryLoadAsset(load: () => Promise<void>): Promise<AssetResult> {
  try {
    await load();
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) };
  }
}
