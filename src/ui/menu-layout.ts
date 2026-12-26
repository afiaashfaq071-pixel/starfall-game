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
  const primaryH = Math.round(clamp(buttonH * 1.05, 46, 64));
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

export interface ShowroomLayout {
  /** Height of the top bar (profile, brand, currency). */
  bar: number;
  /** Side of one square tile in the right column and bottom-left group. */
  tile: number;
  tileGap: number;
  /** Bottom action sizes. */
  playW: number;
  garageW: number;
  /** Space the 4 right tiles use, top to bottom, below the bar and above the bottom row. Always fits. */
  rightColumnH: number;
  /** Garage screen: details panel (left) width and the sideways shift (px) that centres the car in the free area to its right. */
  garagePanelW: number;
  garageShift: number;
  /** Premium menu: banner height (CSS px; the artwork keeps its 16:9 ratio), PLAY button size, bottom navigation height. */
  bannerH: number;
  playH: number;
  navH: number;
  /** Featured panel width on the right, and whether it shows only its compact form (short phones). */
  featW: number;
  featCompact: boolean;
  /** Sideways shift of the 3D view in the main menu (negative = car moves left of centre, clear of the right panel). */
  menuShift: number;
}

/** Sizes for the showroom screen so nothing overlaps on short landscape phones or large monitors. Pure, unit tested. */
export function computeShowroomLayout(w: number, h: number): ShowroomLayout {
  const base = computeMenuLayout(w, h);
  const width = Math.max(1, w);
  const height = Math.max(1, h);
  const bar = Math.round(clamp(height * 0.105, 40, 52));
  const minTile = height < 360 ? 40 : MIN_TARGET;
  const tileGap = base.gap;
  const avail = height - bar - base.pad * 2 - (base.primaryH + base.pad);
  const tile = Math.round(clamp((avail - 3 * tileGap) / 4, minTile, 66));
  const rightColumnH = 4 * tile + 3 * tileGap;
  const garageW = Math.round(clamp(width * 0.1, 92, 130));
  const garagePanelW = Math.round(clamp(width * 0.32, 220, 360));
  const garageShift = Math.round((garagePanelW + base.pad) / 2); // panel on the left, car moves right
  const bannerH = height >= 600 ? 30 : height >= 400 ? 28 : 26;
  const playH = Math.round(clamp(56 + (height - 360) * (12 / 360), 56, 68));
  const playW = Math.round(clamp(176 + (width - 640) * 0.1, 176, 240));
  const navH = height >= 600 ? 48 : MIN_TARGET;
  const featCompact = height < 400;
  const featW = Math.round(clamp(width * 0.235, featCompact ? 196 : 224, 320));
  const menuShift = -Math.round((featW + base.pad) * 0.42);
  return { bar, tile, tileGap, playW, garageW, rightColumnH, garagePanelW, garageShift, bannerH, playH, navH, featW, featCompact, menuShift };
}
