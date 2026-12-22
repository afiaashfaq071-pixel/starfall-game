import { isTierName, type TierName } from '../quality';
import type { StorageLike } from './best-score';

/** Saved graphics quality. Absent or invalid values mean "not chosen", so the default (Low) applies. */
export const QUALITY_KEY = 'gripline.quality';

export function loadQuality(storage: StorageLike | null): TierName | null {
  if (!storage) return null;
  try {
    const v = storage.getItem(QUALITY_KEY);
    return v !== null && isTierName(v) ? v : null;
  } catch {
    return null;
  }
}

export function saveQuality(storage: StorageLike | null, name: TierName): boolean {
  if (!storage) return false;
  try {
    storage.setItem(QUALITY_KEY, name);
    return storage.getItem(QUALITY_KEY) === name;
  } catch {
    return false;
  }
}
