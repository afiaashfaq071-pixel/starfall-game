import { CONTENT_IDS, OFFICIAL_MAP_IDS, type GameMode, type MapDefinition, type MapId, type OfficialMapId } from './types';
import { karachi } from './definitions/karachi';
import { lahore } from './definitions/lahore';
import { murree } from './definitions/murree';
import { kashmir } from './definitions/kashmir';
import { texas } from './definitions/texas';
import { mumbai } from './definitions/mumbai';
import { islamabad } from './definitions/islamabad';
import { newYork } from './definitions/new-york';
import { melbourne } from './definitions/melbourne';
import { testArena } from './definitions/test-arena';
import { testRoad } from './definitions/test-road';

/** The approved assignment. Cities must not move between modes and modes must not merge. */
export const OFFICIAL_ASSIGNMENT: Readonly<Record<OfficialMapId, GameMode>> = {
  karachi: 'explore',
  lahore: 'explore',
  murree: 'explore',
  kashmir: 'explore',
  texas: 'driving',
  mumbai: 'driving',
  islamabad: 'driving',
  'new-york': 'drifting',
  melbourne: 'drifting',
};

export const MODE_COUNTS: Readonly<Record<GameMode, number>> = { explore: 4, driving: 3, drifting: 2 };
export const GAME_MODES: readonly GameMode[] = ['explore', 'driving', 'drifting'];

export class UnknownMapError extends Error {
  constructor(readonly requested: string) {
    super(`Unknown map id "${requested}"`);
    this.name = 'UnknownMapError';
  }
}

const isUnit = (n: number): boolean => Number.isFinite(n) && n >= 0 && n <= 1;
const isColor = (n: number | undefined): boolean => n === undefined || (Number.isInteger(n) && n >= 0 && n <= 0xffffff);

/** Environment and weather problems for one map. Exported so tests can feed bad data. */
export function validateEnvironment(d: MapDefinition): string[] {
  const p: string[] = [];
  const w = d.weather;
  if (!isUnit(w.intensity)) p.push(`${d.id}: weather intensity must be 0..1`);
  if (!isUnit(w.cloudCover)) p.push(`${d.id}: cloud cover must be 0..1`);
  const falls = w.kind === 'rain' || w.kind === 'snow';
  if (falls && !(w.intensity > 0)) p.push(`${d.id}: ${w.kind} needs intensity above 0`);
  if (!falls && w.intensity !== 0) p.push(`${d.id}: ${w.kind} weather must have intensity 0`);
  if (w.kind === 'undecided' && w.decision !== 'awaiting-approval') p.push(`${d.id}: undecided weather must be awaiting-approval`);
  const s = d.sky;
  for (const c of [s.skyColor, s.zenithColor, s.fogColor, s.cloudColor, s.ridge?.nearColor, s.ridge?.farColor, d.ground.color, d.lighting.ambient.color, d.lighting.sun.color])
    if (!isColor(c)) p.push(`${d.id}: colour out of range`);
  if (s.ridge && !(s.ridge.heightM > 0 && s.ridge.heightM <= 400)) p.push(`${d.id}: ridge height out of range`);
  if (!isUnit(d.ground.wetness)) p.push(`${d.id}: ground wetness must be 0..1`);
  if (!(d.lighting.ambient.intensity >= 0 && d.lighting.sun.intensity >= 0)) p.push(`${d.id}: negative light intensity`);
  if (![...d.lighting.sun.position].every(Number.isFinite) || d.lighting.sun.position.every((v) => v === 0)) p.push(`${d.id}: sun position invalid`);
  // The five maps without approved weather must stay neutral until the owner decides.
  if (d.environment.decision === 'awaiting-approval') {
    if (w.kind !== 'undecided' || w.cloudCover !== 0) p.push(`${d.id}: undecided map has weather`);
    if (s.zenithColor !== undefined || s.ridge || s.cloudColor !== undefined) p.push(`${d.id}: undecided map has a designed sky`);
    if (!d.lighting.provisional) p.push(`${d.id}: undecided map lighting must be provisional`);
  }
  return p;
}

/** Problems with a set of definitions; an empty list means valid. Exported so tests can feed bad data. */
export function validateMaps(official: readonly MapDefinition[], dev: readonly MapDefinition[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const d of [...official, ...dev]) {
    if (!/^[a-z][a-z0-9-]*$/.test(d.id)) problems.push(`bad id format: ${d.id}`);
    if (ids.has(d.id)) problems.push(`duplicate id: ${d.id}`);
    ids.add(d.id);
    if (!(CONTENT_IDS as readonly string[]).includes(d.content)) problems.push(`${d.id}: unknown content id ${d.content}`);
    if (!(d.sky.fogNear >= 0 && d.sky.fogNear < d.sky.fogFar)) problems.push(`${d.id}: fog range invalid`);
    if (![d.spawn.x, d.spawn.z, d.spawn.psi].every(Number.isFinite)) problems.push(`${d.id}: spawn not finite`);
    if (d.name.trim() === '') problems.push(`${d.id}: empty name`);
    problems.push(...validateEnvironment(d));
  }
  const oIds = official.map((d) => d.id as string);
  if (oIds.length !== OFFICIAL_MAP_IDS.length) problems.push(`expected ${OFFICIAL_MAP_IDS.length} official maps, found ${oIds.length}`);
  for (const id of OFFICIAL_MAP_IDS) if (!oIds.includes(id)) problems.push(`missing official map: ${id}`);
  for (const d of official) {
    const want = (OFFICIAL_ASSIGNMENT as Record<string, GameMode | undefined>)[d.id];
    if (want === undefined) problems.push(`${d.id}: not an official map id`);
    else if (d.mode !== want) problems.push(`${d.id}: mode is ${d.mode}, must be ${want}`);
    if (d.buildStatus === 'test-map') problems.push(`${d.id}: official map flagged as test map`);
  }
  for (const m of GAME_MODES) {
    const n = official.filter((d) => d.mode === m).length;
    if (n !== MODE_COUNTS[m]) problems.push(`mode ${m}: ${n} maps, must be ${MODE_COUNTS[m]}`);
  }
  for (const d of dev) if (d.mode !== 'test') problems.push(`${d.id}: development map must use mode 'test'`);
  return problems;
}

const OFFICIAL: readonly MapDefinition[] = [karachi, lahore, murree, kashmir, texas, mumbai, islamabad, newYork, melbourne];
const DEV: readonly MapDefinition[] = [testArena, testRoad];

const startupProblems = validateMaps(OFFICIAL, DEV);
if (startupProblems.length) throw new Error(`Invalid map registry: ${startupProblems.join('; ')}`);

// A Map, not an object, so ids such as "constructor" or "__proto__" can never match.
const INDEX = new Map<string, MapDefinition>([...OFFICIAL, ...DEV].map((d) => [d.id, d]));

/** The nine official maps, in menu order. Never includes the test arena. */
export function officialMaps(): readonly MapDefinition[] {
  return OFFICIAL;
}

/** Maps for one mode: what a future selection screen shows. Never includes the test arena. */
export function mapsForMode(mode: GameMode): readonly MapDefinition[] {
  return OFFICIAL.filter((d) => d.mode === mode);
}

export function developmentMaps(): readonly MapDefinition[] {
  return DEV;
}

export function findMap(id: string): MapDefinition | undefined {
  return INDEX.get(id);
}

export function isMapId(id: string): id is MapId {
  return INDEX.has(id);
}

export function getMap(id: string): MapDefinition {
  const d = INDEX.get(id);
  if (!d) throw new UnknownMapError(id);
  return d;
}
