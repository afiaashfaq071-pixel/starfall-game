/**
 * P1.5: what the player sees when choosing a game mode and a map. Pure data and logic, no DOM, so it is unit tested.
 * Map lists come from the map registry (never hard-coded here), so ids always match what the loader accepts.
 * The test arena is never listed.
 */
import { mapsForMode } from '../maps/registry';
import type { GameMode, MapDefinition } from '../maps/types';

export type ModeId = 'driving' | 'drifting' | 'explore' | 'time-trial' | 'challenges';
export type ModeKind = 'maps' | 'levels' | 'challenges';

export interface ModeCategory {
  readonly id: ModeId;
  /** Exact player-facing name. */
  readonly title: string;
  readonly description: string;
  readonly kind: ModeKind;
  /** Registry mode for map based categories. */
  readonly mapMode: GameMode | null;
  /** Honest status label shown on the card. */
  readonly status: string;
  readonly icon: 'car' | 'flag' | 'chart' | 'play' | 'gear';
}

export const MODE_CATEGORIES: readonly ModeCategory[] = [
  { id: 'driving', title: 'Open World Driving', description: 'Free driving on open city and highway maps.', kind: 'maps', mapMode: 'driving', status: '3 maps', icon: 'car' },
  { id: 'drifting', title: 'Open World Drifting', description: 'Urban drifting and stunt maps with ramps, obstacles and drift areas.', kind: 'maps', mapMode: 'drifting', status: '2 maps', icon: 'play' },
  { id: 'explore', title: 'Open World Explore', description: 'Explore four varied regions. Driving and drifting are allowed on all of them.', kind: 'maps', mapMode: 'explore', status: '4 maps', icon: 'flag' },
  { id: 'time-trial', title: 'Time Trial', description: 'Beat the clock on a straight 1 km route. About 100 levels are planned.', kind: 'levels', mapMode: null, status: 'Not built yet', icon: 'chart' },
  { id: 'challenges', title: 'Racing Challenges', description: 'Race objectives with rising difficulty. 50 to 100 challenges are planned.', kind: 'challenges', mapMode: null, status: 'Not built yet', icon: 'gear' },
];

export function getCategory(id: string): ModeCategory | undefined {
  return MODE_CATEGORIES.find((c) => c.id === id);
}

/** Maps a player may choose for a category. Empty for Time Trial and Racing Challenges. */
export function mapsForCategory(id: ModeId): readonly MapDefinition[] {
  const c = getCategory(id);
  return c && c.mapMode ? mapsForMode(c.mapMode) : [];
}

export interface MapPreview {
  readonly sky: string;
  readonly horizon: string;
  readonly ridge: string | null;
  readonly ground: string;
  readonly weather: 'clear' | 'cloudy' | 'rain' | 'snow';
}

const hex = (n: number): string => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;

/** Lightweight CSS preview colours taken from the map's own definition. No image files are loaded. */
export function previewFor(d: MapDefinition): MapPreview {
  const k = d.weather.kind;
  return {
    sky: hex(d.sky.zenithColor ?? d.sky.skyColor),
    horizon: hex(d.sky.skyColor),
    ridge: d.sky.ridge ? hex(d.sky.ridge.farColor) : null,
    ground: hex(d.ground.color),
    weather: k === 'undecided' ? 'clear' : k,
  };
}

/** Facts for the info panel, only from the definition. Undecided values are reported as undecided. */
export function mapFacts(d: MapDefinition): Array<[string, string]> {
  const env = d.environment.decision === 'confirmed' ? d.environment.label : 'Not decided yet';
  const wx = d.weather.decision === 'confirmed' ? d.weather.kind : 'Not decided yet';
  const rows: Array<[string, string]> = [
    ['Environment', env],
    ['Weather', wx.charAt(0).toUpperCase() + wx.slice(1)],
    ['Map content', d.buildStatus === 'not-built' ? 'Placeholder ground (not built yet)' : d.buildStatus === 'built' ? 'Built map' : 'Test content'],
  ];
  if (d.landmarks.length) rows.push(['Landmark', d.landmarks.map((l) => l.name).join(', ')]);
  if (d.features.stunts.length) rows.push(['Planned', d.features.stunts.map((s) => s.replace(/-/g, ' ')).join(', ')]);
  return rows;
}

export interface Slot {
  readonly number: number;
  readonly locked: boolean;
  /** Only set when real data exists. None does yet. */
  readonly bestTimeMs: number | null;
}

export const TIME_TRIAL_PLANNED = 100;
export const CHALLENGES_PLANNED = 50;

/** Level slots. Level 1 is the open slot; the rest are locked. Nothing is playable and no best times exist. */
export function timeTrialLevels(n = TIME_TRIAL_PLANNED): Slot[] {
  return Array.from({ length: n }, (_, i) => ({ number: i + 1, locked: i > 0, bestTimeMs: null }));
}

export interface ChallengeSlot extends Slot {
  readonly objective: string;
  /** 0 = not set. No difficulty has been designed yet. */
  readonly difficulty: 0;
}

export function challengeSlots(n = CHALLENGES_PLANNED): ChallengeSlot[] {
  return Array.from({ length: n }, (_, i) => ({ number: i + 1, locked: i > 0, bestTimeMs: null, objective: 'Objective not defined yet', difficulty: 0 as const }));
}

/** Selection state with a single-flight guard: a second select or start while one is in progress is ignored. */
export class Selection {
  mode: ModeId | null = null;
  mapId: string | null = null;
  private starting = false;

  /** Forget the chosen mode and map (back at the Game Mode screen). Ignored while a map is loading. */
  reset(): void {
    if (this.starting) return;
    this.mode = null;
    this.mapId = null;
  }

  pickMode(id: ModeId): void {
    if (this.starting) return;
    if (this.mode !== id) this.mapId = null;
    this.mode = id;
  }

  pickMap(id: string): boolean {
    if (this.starting || !this.mode) return false;
    if (!mapsForCategory(this.mode).some((m) => m.id === id)) return false;
    this.mapId = id;
    return true;
  }

  get busy(): boolean {
    return this.starting;
  }

  /** Run a load once. Returns false (without calling load) when one is already running or nothing is selected. */
  async start(load: (mapId: string) => Promise<void>): Promise<boolean> {
    if (this.starting || !this.mapId) return false;
    this.starting = true;
    try {
      await load(this.mapId);
      return true;
    } finally {
      this.starting = false;
    }
  }
}
