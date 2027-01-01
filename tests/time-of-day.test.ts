import { formatTimeOfDay, lampsLevel, parseTimeOfDay, sunDirection, sunElevationDeg, timeOfDayLook, wrapHours, type DayBase } from '../src/game/time-of-day';
import { inBand, ok, run, test } from './harness';

const murree: DayBase = { horizon: 0x8d979e, zenith: 0x4f5963, fog: 0x8d979e, cloud: 0x9aa3ab, ambientColor: 0xe4eaf0, ambientIntensity: 1.45, sunColor: 0xe3e8ee, sunIntensity: 1.0, cloudCover: 0.9 };
const sunny: DayBase = { horizon: 0xbfd9ee, zenith: 0x4f86c6, fog: 0xbfd9ee, cloud: 0xffffff, ambientColor: 0xffffff, ambientIntensity: 1.05, sunColor: 0xfff4dc, sunIntensity: 0.9, cloudCover: 0.1 };
const near = (a: number[], b: number[], tol: number): boolean => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const hex = (h: number): number[] => [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

test('TOD the sun rises in the east, peaks at noon in the south, sets in the west, and is below the horizon at night', () => {
  inBand('noon elevation deg', sunElevationDeg(12), 60, 63);
  ok(Math.abs(sunElevationDeg(6)) < 1e-9 && Math.abs(sunElevationDeg(18)) < 1e-9, 'horizon at 6 and 18');
  ok(sunElevationDeg(0) < -50 && sunElevationDeg(23) < 0 && sunElevationDeg(3) < 0, 'night below horizon');
  const dawn = sunDirection(6.5);
  const noon = sunDirection(12);
  const dusk = sunDirection(17.5);
  ok(dawn[0] > 0.5 && dusk[0] < -0.5, 'east then west');
  ok(noon[2] > 0.3 && noon[1] > 0.8, 'south and high at noon');
  for (const h of [0, 3, 6, 9, 12, 15, 18, 21, 23.9]) {
    const d = sunDirection(h);
    ok(Math.abs(Math.hypot(d[0], d[1], d[2]) - 1) < 1e-9 && d[1] > 0.05, `unit vector above the ground at ${h}`);
  }
});

test('TOD shadows stretch: a low sun throws far longer shadows than the noon sun', () => {
  const len = (h: number): number => 1 / Math.tan((Math.asin(sunDirection(h)[1]) * 180) / Math.PI * (Math.PI / 180));
  ok(len(6.6) > 3 * len(12), `shadow per metre of height: dawn ${len(6.6).toFixed(1)} m, noon ${len(12).toFixed(2)} m`);
  ok(len(17.4) > 3 * len(12), 'and at sunset');
});

test('TOD the time is continuous: light, colour and direction never jump', () => {
  for (const base of [murree, sunny]) {
    let prev = timeOfDayLook(0, base);
    for (let h = 0.01; h <= 24.0001; h += 0.01) {
      const l = timeOfDayLook(h, base);
      ok(Math.abs(l.sunIntensity - prev.sunIntensity) < 0.02, `sun intensity jump at ${h.toFixed(2)}`);
      ok(Math.abs(l.ambientIntensity - prev.ambientIntensity) < 0.02, `ambient jump at ${h.toFixed(2)}`);
      ok(near(l.horizon, prev.horizon, 0.03) && near(l.zenith, prev.zenith, 0.03) && near(l.sunColor, prev.sunColor, 0.03), `colour jump at ${h.toFixed(2)}`);
      const dot = l.sunDir[0] * prev.sunDir[0] + l.sunDir[1] * prev.sunDir[1] + l.sunDir[2] * prev.sunDir[2];
      ok(dot > 0.9995, `direction jump at ${h.toFixed(2)} (${dot})`);
      prev = l;
    }
    ok(near(timeOfDayLook(0, base).horizon, timeOfDayLook(24, base).horizon, 1e-9) && near(timeOfDayLook(0, base).horizon, timeOfDayLook(48, base).horizon, 1e-9), 'the day wraps');
  }
});

test('TOD full daytime is the map\'s own look, unchanged', () => {
  for (const base of [murree, sunny]) for (const h of [9, 10.5, 12, 14, 16]) {
    const l = timeOfDayLook(h, base);
    ok(near(l.horizon, hex(base.horizon), 1e-9) && near(l.zenith, hex(base.zenith as number), 1e-9), `sky at ${h}`);
    ok(near(l.ambientColor, hex(base.ambientColor), 1e-9) && near(l.sunColor, hex(base.sunColor), 1e-9), `light colour at ${h}`);
    ok(Math.abs(l.sunIntensity - base.sunIntensity) < 1e-9 && Math.abs(l.ambientIntensity - base.ambientIntensity) < 1e-9, `intensity at ${h}`);
    ok(near(l.fog, hex(base.fog), 1e-9), `fog at ${h}`);
  }
});

test('TOD the sky goes blue, orange at sunset, purple at dusk, then dark', () => {
  const day = timeOfDayLook(12, sunny);
  const sunset = timeOfDayLook(18.2, sunny);
  const dusk = timeOfDayLook(19.1, sunny);
  const night = timeOfDayLook(23, sunny);
  ok(day.horizon[2] > day.horizon[0], 'day is blue-ish');
  ok(sunset.horizon[0] > 0.9 && sunset.horizon[0] > sunset.horizon[1] && sunset.horizon[1] > sunset.horizon[2], 'sunset horizon is orange');
  ok(dusk.horizon[0] > 0.3 && dusk.horizon[2] > dusk.horizon[1] && dusk.horizon[0] > dusk.horizon[1], 'dusk horizon is purple');
  ok(night.horizon[0] + night.horizon[1] + night.horizon[2] < 0.5 && night.night > 0.95, 'night is dark');
  ok(sunset.sunColor[0] > sunset.sunColor[2], 'warm low sun');
  ok(day.sunIntensity > sunset.sunIntensity && sunset.sunIntensity > night.sunIntensity, 'light fades towards night');
  inBand('night ambient keeps the road readable', night.ambientIntensity, 0.3, 0.6);
});

test('TOD an overcast map keeps its warm colours muted', () => {
  const a = timeOfDayLook(18.2, sunny);
  const b = timeOfDayLook(18.2, murree);
  const sat = (c: number[]): number => Math.max(...c) - Math.min(...c);
  ok(sat(b.horizon) < sat(a.horizon) * 0.7, `overcast ${sat(b.horizon).toFixed(2)} vs clear ${sat(a.horizon).toFixed(2)}`);
});

test('TOD the evening lights come on slowly after sunset and go off in the morning; dark by day', () => {
  for (const h of [7, 9, 12, 15, 17]) ok(lampsLevel(h, 0) === 0, `lights off at ${h}`);
  ok(lampsLevel(18, 0) > 0 && lampsLevel(18, 0) < 0.3, 'just starting at sunset');
  ok(lampsLevel(18.6, 0) > 0.3 && lampsLevel(18.6, 0) < 0.85, 'halfway a little later');
  ok(lampsLevel(22, 0) === 1 && lampsLevel(2, 0) === 1, 'fully on at night');
  ok(lampsLevel(5.2, 0) > 0.3 && lampsLevel(7.5, 0) === 0, 'off again after sunrise');
  ok(lampsLevel(17.5, 0.9) > lampsLevel(17.5, 0), 'a cloudy evening is lit earlier');
  let prev = 0;
  for (let h = 17; h <= 21; h += 0.01) {
    const v = lampsLevel(h, 0.3);
    ok(v >= prev - 1e-12 && v - prev < 0.02, 'smooth and rising');
    prev = v;
  }
  ok(timeOfDayLook(22, murree).lamps === 1 && timeOfDayLook(12, murree).lamps === 0, 'in the look');
});

test('TOD time text: parsing and formatting', () => {
  ok(parseTimeOfDay('18:30') === 18.5 && parseTimeOfDay('6') === 6 && parseTimeOfDay('7.25') === 7.25 && parseTimeOfDay('24') === 0, 'parse');
  ok(parseTimeOfDay('abc') === null && parseTimeOfDay('25') === null && parseTimeOfDay(null) === null, 'reject');
  ok(formatTimeOfDay(6.5) === '06:30' && formatTimeOfDay(23.999) === '00:00' && wrapHours(-1) === 23, 'format');
});

run();
