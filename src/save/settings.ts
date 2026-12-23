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

/** Mobile control layout. 'steering' = a steering wheel you drag, 'buttons' = left and right buttons. */
export type ControlLayout = 'steering' | 'buttons';
export const CONTROL_LAYOUTS: readonly ControlLayout[] = ['steering', 'buttons'];
export const DEFAULT_CONTROLS: ControlLayout = 'steering';
export const CONTROLS_KEY = 'gripline.controls';

export function isControlLayout(v: unknown): v is ControlLayout {
  return v === 'steering' || v === 'buttons';
}

/** Saved layout, or the default when nothing valid is saved. */
export function loadControls(storage: StorageLike | null): ControlLayout {
  if (!storage) return DEFAULT_CONTROLS;
  try {
    const v = storage.getItem(CONTROLS_KEY);
    return isControlLayout(v) ? v : DEFAULT_CONTROLS;
  } catch {
    return DEFAULT_CONTROLS;
  }
}

export function saveControls(storage: StorageLike | null, layout: ControlLayout): boolean {
  if (!storage) return false;
  try {
    storage.setItem(CONTROLS_KEY, layout);
    return storage.getItem(CONTROLS_KEY) === layout;
  } catch {
    return false;
  }
}
