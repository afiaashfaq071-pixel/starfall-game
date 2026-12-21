// Best drift score persistence, including the one-time DRIFT X to GRIPLINE key migration.

export const BEST_KEY = 'gripline.best';
/** Key written by the DRIFT X prototype. Read for migration only; never written, and not deleted in P1.0. */
export const LEGACY_BEST_KEY = 'driftx.best';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type MigrationResult = 'not-needed' | 'no-legacy-value' | 'migrated' | 'failed';

function parseScore(raw: string | null): number {
  if (raw === null) return 0;
  const v = Number(raw);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Copy the old best score to the new key once. The old key is left untouched as a backup, so nothing
 * is lost if the copy fails or if an older build is opened again. Safe to call on every start.
 */
export function migrateBest(storage: StorageLike): MigrationResult {
  try {
    if (parseScore(storage.getItem(BEST_KEY)) > 0) return 'not-needed';
    const legacy = parseScore(storage.getItem(LEGACY_BEST_KEY));
    if (legacy <= 0) return 'no-legacy-value';
    storage.setItem(BEST_KEY, String(Math.round(legacy)));
    // Verify by reading back before reporting success.
    return parseScore(storage.getItem(BEST_KEY)) === Math.round(legacy) ? 'migrated' : 'failed';
  } catch {
    return 'failed';
  }
}

/** Best score to show. Uses the new key, falls back to the old key if migration could not complete. */
export function loadBest(storage: StorageLike | null): number {
  if (!storage) return 0;
  try {
    migrateBest(storage);
    const current = parseScore(storage.getItem(BEST_KEY));
    return current > 0 ? current : parseScore(storage.getItem(LEGACY_BEST_KEY));
  } catch {
    return 0;
  }
}

export function saveBest(storage: StorageLike | null, value: number): void {
  if (!storage) return;
  try {
    storage.setItem(BEST_KEY, String(Math.round(value)));
  } catch {
    /* storage can be full or blocked; the game still works */
  }
}

/** window.localStorage, or null where access itself throws (blocked storage). */
export function browserStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
