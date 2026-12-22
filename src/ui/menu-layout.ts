/**
 * Sizes for the main menu column, computed from the viewport so the whole stack (logo, PLAY and three entries)
 * always fits without scrolling or clipping, from a 640x320 phone up to large desktop windows.
 * Pure logic, unit tested. The DOM layer writes the result into CSS custom properties.
 */

export interface MenuLayout {
  /** Short screens (phones in landscape). */
  compact: boolean;
  pad: number;
  gap: number;
  logo: number;
  primaryH: number;
  buttonH: number;
  font: number;
  column: number;
  /** Height of the stack including padding. Always <= viewport height. */
  stackH: number;
  /** Pixels the 3D view is shifted so the car sits in the free area to the right of the column. */
  stageShift: number;
}

/** Touch targets stay at least this tall (CSS px). */
export const MIN_TARGET = 44;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export function computeMenuLayout(w: number, h: number): MenuLayout {
  const width = Math.max(1, w);
  const height = Math.max(1, h);
  const compact = height <= 450;
  const pad = Math.round(clamp(height * 0.04, 10, 28));
  const gap = Math.round(clamp(height * 0.015, 6, 12));
  const buttonH = Math.round(clamp(height * 0.085, MIN_TARGET, 60));
  const primaryH = Math.round(clamp(buttonH * 1.3, 56, 84));
  const font = Math.round(clamp(buttonH * 0.3, 13, 18));
  const column = Math.round(clamp(width * 0.34, 230, 360));
  const buttons = primaryH + 3 * buttonH + 3 * gap;
  const logoGap = gap + 4;
  const avail = height - 2 * pad - buttons - logoGap;
  const logo = Math.round(clamp(avail, 0, Math.min(column - 20, height * 0.42, 240)));
  const stackH = 2 * pad + buttons + (logo > 0 ? logo + logoGap : 0);
  const stageShift = Math.round((pad + column) / 2);
  return { compact, pad, gap, logo, primaryH, buttonH, font, column, stackH, stageShift };
}
