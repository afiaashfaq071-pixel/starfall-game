/**
 * One number drives the whole look of the day: the time of day in hours (0-24, wraps). From it this module works out where the
 * sun (or moon) is, how long shadows stretch, how strong and what colour the light is, and the sky from blue through orange to
 * purple and night. Pure maths, no rendering: the renderer applies the result.
 *
 * A map supplies its own "daytime" look (its sky, fog, ambient and sun). Between about 9:00 and 16:00 that look is used unchanged,
 * so an overcast or rainy map keeps its character; dawn, sunset, dusk and night are tints and dimming applied on top of it, and on
 * a cloudy map the warm colours are toned down.
 */
export type RGB = [number, number, number];

export interface DayBase {
  horizon: number;
  zenith: number | undefined;
  fog: number;
  cloud: number | undefined;
  ambientColor: number;
  ambientIntensity: number;
  sunColor: number;
  sunIntensity: number;
  /** 0 clear .. 1 fully overcast. */
  cloudCover: number;
}

export interface DayLook {
  hours: number;
  horizon: RGB;
  zenith: RGB;
  fog: RGB;
  cloud: RGB;
  ambientColor: RGB;
  ambientIntensity: number;
  sunColor: RGB;
  sunIntensity: number;
  /** Unit vector pointing from the ground towards the light (sun, or moon at night). */
  sunDir: [number, number, number];
  /** Sun height above the horizon in degrees (negative at night). */
  elevationDeg: number;
  /** 0 full daylight .. 1 dead of night. */
  night: number;
  /** 0..1 how much of the orange/purple twilight is showing. */
  twilight: number;
  /** 0..1 how far the evening lights (windows, signs, lamps) have come on; they switch on one by one as this rises. */
  lamps: number;
  /** Multiplier for things that should dim with the day, for example clouds and rain streaks. */
  brightness: number;
}

export const DEFAULT_START_HOURS = 12;
export const MAX_SUN_ELEVATION_DEG = 62;

export const wrapHours = (h: number): number => ((h % 24) + 24) % 24;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const smooth = (t: number): number => t * t * (3 - 2 * t);

export function hexToRgb(hex: number): RGB {
  return [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const luma = (c: RGB): number => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];
const grey = (c: RGB, amount: number): RGB => mix(c, [luma(c), luma(c), luma(c)], amount);

interface Key {
  h: number;
  /** Colours; null = the map's own daytime value. */
  horizon: number | null;
  zenith: number | null;
  sun: number | null;
  ambient: number | null;
  /** Sun intensity and ambient intensity relative to the map's daytime values. */
  sunK: number;
  ambK: number;
  /** 0 = day, 1 = night, for dimming clouds and rain. */
  night: number;
  /** Warm/purple colours are twilight colours (toned down on overcast maps). */
  twilight: number;
}

// A full day. 9:00-16:00 is plain daytime; the rest are sunrise, sunset, dusk and night.
const KEYS: Key[] = [
  { h: 0, horizon: 0x0d1330, zenith: 0x03050f, sun: 0x7f96d6, ambient: 0x2b3a66, sunK: 0.16, ambK: 0.34, night: 1, twilight: 0 },
  { h: 4.5, horizon: 0x0d1330, zenith: 0x03050f, sun: 0x7f96d6, ambient: 0x2b3a66, sunK: 0.16, ambK: 0.34, night: 1, twilight: 0 },
  { h: 5.5, horizon: 0x6a4a86, zenith: 0x1a1f52, sun: 0xffa27a, ambient: 0x5e5586, sunK: 0.3, ambK: 0.7, night: 0.6, twilight: 1 },
  { h: 6.3, horizon: 0xff9a50, zenith: 0x586db0, sun: 0xffa45e, ambient: 0xe0a585, sunK: 0.62, ambK: 0.98, night: 0.15, twilight: 1 },
  { h: 7.6, horizon: 0xe9c9a4, zenith: 0x7a9fd6, sun: 0xffd9a8, ambient: 0xe2d2c2, sunK: 0.88, ambK: 0.98, night: 0, twilight: 0.35 },
  { h: 9, horizon: null, zenith: null, sun: null, ambient: null, sunK: 1, ambK: 1, night: 0, twilight: 0 },
  { h: 16, horizon: null, zenith: null, sun: null, ambient: null, sunK: 1, ambK: 1, night: 0, twilight: 0 },
  { h: 17.2, horizon: 0xf0be85, zenith: 0x6f98d0, sun: 0xffc98a, ambient: 0xe6d0b8, sunK: 0.9, ambK: 0.98, night: 0, twilight: 0.4 },
  { h: 18.2, horizon: 0xff7a35, zenith: 0x4a5aa0, sun: 0xff8a45, ambient: 0xe09a78, sunK: 0.62, ambK: 0.98, night: 0.15, twilight: 1 },
  { h: 19, horizon: 0x8a4e8c, zenith: 0x232862, sun: 0xd0708a, ambient: 0x7a6496, sunK: 0.28, ambK: 0.7, night: 0.6, twilight: 1 },
  { h: 20.2, horizon: 0x0d1330, zenith: 0x03050f, sun: 0x7f96d6, ambient: 0x2b3a66, sunK: 0.16, ambK: 0.34, night: 1, twilight: 0 },
  { h: 24, horizon: 0x0d1330, zenith: 0x03050f, sun: 0x7f96d6, ambient: 0x2b3a66, sunK: 0.16, ambK: 0.34, night: 1, twilight: 0 },
];

const MOON_DIR: [number, number, number] = [-0.35, 0.62, -0.5];

/** Sun height in degrees: rises at 6:00, highest at noon, sets at 18:00, below the horizon all night. */
export function sunElevationDeg(hours: number): number {
  return Math.sin(((wrapHours(hours) - 6) / 24) * Math.PI * 2) * MAX_SUN_ELEVATION_DEG;
}

/** Unit vector towards the sun (east at dawn, south at noon, west at dusk), or towards the moon when the sun is well down. */
export function sunDirection(hours: number): [number, number, number] {
  const h = wrapHours(hours);
  const el = Math.max(sunElevationDeg(h), 7) * (Math.PI / 180); // low sun: long shadows, but never skimming the ground
  const az = ((h - 6) / 12) * Math.PI; // 0 = east (+x) .. PI = west (-x), the middle is south (+z)
  const sun: [number, number, number] = [Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)];
  const moonW = smooth(clamp((4 - sunElevationDeg(h)) / 22, 0, 1)); // the light hands over slowly from sun to moon, while it is faint
  const d: [number, number, number] = [sun[0] + (MOON_DIR[0] - sun[0]) * moonW, sun[1] + (MOON_DIR[1] - sun[1]) * moonW, sun[2] + (MOON_DIR[2] - sun[2]) * moonW];
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}

/**
 * How far the evening lights have come on. Rises slowly, over about an hour, from just before the sun touches the horizon to well after it
 * has set (earlier on a cloudy day), and falls again over the morning. 0 all day.
 */
export function lampsLevel(hours: number, cloudCover = 0): number {
  const el = sunElevationDeg(hours);
  return clamp((3 + 6 * cloudCover - el) / 17, 0, 1);
}

/** The complete look for a time of day on top of a map's own daytime look. */
export function timeOfDayLook(hours: number, base: DayBase): DayLook {
  const h = wrapHours(hours);
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= h) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = smooth(clamp((h - a.h) / (b.h - a.h), 0, 1));
  const baseH = hexToRgb(base.horizon);
  const baseZ = hexToRgb(base.zenith ?? base.horizon);
  const baseS = hexToRgb(base.sunColor);
  const baseA = hexToRgb(base.ambientColor);
  const pick = (k: number | null, fallback: RGB, twilight: number): RGB => {
    if (k === null) return fallback;
    // warm twilight colours are toned down under cloud; night colours are only slightly greyer
    const c = hexToRgb(k);
    return grey(c, base.cloudCover * (0.15 + 0.5 * twilight));
  };
  const horizon = mix(pick(a.horizon, baseH, a.twilight), pick(b.horizon, baseH, b.twilight), t);
  const zenith = mix(pick(a.zenith, baseZ, a.twilight), pick(b.zenith, baseZ, b.twilight), t);
  const sunColor = mix(pick(a.sun, baseS, a.twilight), pick(b.sun, baseS, b.twilight), t);
  const ambientColor = mix(pick(a.ambient, baseA, a.twilight), pick(b.ambient, baseA, b.twilight), t);
  const sunK = a.sunK + (b.sunK - a.sunK) * t;
  const ambK = a.ambK + (b.ambK - a.ambK) * t;
  const night = a.night + (b.night - a.night) * t;
  const twilight = (a.twilight + (b.twilight - a.twilight) * t) * (1 - 0.6 * base.cloudCover);
  // fog takes the horizon colour, keeping the map's own fog hue by day
  const baseF = hexToRgb(base.fog);
  const dayW = 1 - clamp(night * 1.2 + twilight * 1.4, 0, 1);
  const fog = mix(horizon, baseF, dayW);
  const cloudBase = hexToRgb(base.cloud ?? base.horizon);
  const brightness = 1 - 0.82 * night;
  const cloud = mix([cloudBase[0] * brightness, cloudBase[1] * brightness, cloudBase[2] * brightness], horizon, clamp(twilight * 0.7, 0, 0.7));
  return {
    hours: h,
    horizon,
    zenith,
    fog,
    cloud,
    ambientColor,
    ambientIntensity: base.ambientIntensity * ambK,
    sunColor,
    sunIntensity: base.sunIntensity * sunK,
    sunDir: sunDirection(h),
    elevationDeg: sunElevationDeg(h),
    night,
    twilight,
    brightness,
    lamps: lampsLevel(h, base.cloudCover),
  };
}

/** "18:30", "18.5" or "18" to hours; null when it is not a time. */
export function parseTimeOfDay(text: string | null | undefined): number | null {
  if (!text) return null;
  const m = /^\s*(\d{1,2})(?::(\d{2}))?(?:\.(\d+))?\s*$/.exec(text);
  if (!m) return null;
  const h = Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0) + (m[3] ? Number(`0.${m[3]}`) : 0);
  return h >= 0 && h <= 24 ? wrapHours(h) : null;
}

/** "06:30" */
export function formatTimeOfDay(hours: number): string {
  const total = Math.round(wrapHours(hours) * 60) % (24 * 60);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
