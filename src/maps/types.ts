import type { EnvironmentEffects, ShadowQuality, TierName } from '../quality';

/** The three official Open World modes. */
export type GameMode = 'explore' | 'driving' | 'drifting';
/** Official maps use a GameMode. The internal development map uses 'test' and is never offered to players. */
export type MapMode = GameMode | 'test';

export const OFFICIAL_MAP_IDS = ['karachi', 'lahore', 'murree', 'kashmir', 'texas', 'mumbai', 'islamabad', 'new-york', 'melbourne'] as const;
export type OfficialMapId = (typeof OFFICIAL_MAP_IDS)[number];
export type MapId = OfficialMapId | 'test-arena';

/** Content builders that exist. 'unbuilt' is a bare placeholder ground used by maps that have no real content yet. */
export const CONTENT_IDS = ['test-arena', 'unbuilt'] as const;
export type ContentId = (typeof CONTENT_IDS)[number];

/** Whether a design choice was approved by the project owner or is still open. */
export type DecisionStatus = 'confirmed' | 'awaiting-approval';

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'undecided';

export interface EnvironmentPreset {
  label: string;
  timeOfDay: 'day' | 'undecided';
  decision: DecisionStatus;
}

export interface WeatherPreset {
  kind: WeatherKind;
  decision: DecisionStatus;
}

export interface LightingConfig {
  ambient: { color: number; intensity: number };
  sun: { color: number; intensity: number; position: readonly [number, number, number] };
  /** True while the numbers are stand-ins and not a design decision. Every map is provisional in P1.1. */
  provisional: boolean;
}

export interface SkyFogConfig {
  skyColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
}

export interface SpawnPoint {
  x: number;
  z: number;
  /** Heading in radians, same convention as the vehicle model. */
  psi: number;
}

export interface RoadConfig {
  layout: 'unauthored' | 'open-flat';
  /** Metres. Null until decided after visual and gameplay review. */
  defaultWidthM: number | null;
}

export interface TerrainConfig {
  kind: 'unauthored' | 'flat';
  /** Map size in metres. Null: not decided; maps are not required to share dimensions. */
  extentM: { x: number; z: number } | null;
  maxHeightM: number | null;
}

export interface CollisionConfig {
  kind: 'unauthored' | 'arena-walls';
  halfExtentM: number | null;
}

export interface LandmarkRef {
  id: string;
  name: string;
  decision: DecisionStatus;
}

export type StuntElement = 'drift-areas' | 'ramps' | 'obstacles' | 'stunt-structures' | 'challenging-routes';

export interface MapFeatures {
  /**
   * 'enabled' where the brief says drifting is allowed. 'undecided' for Open World Driving maps: the brief
   * says "focus on normal driving" without saying whether drifting is allowed there.
   */
  drifting: 'enabled' | 'undecided';
  /** Planned stunt content. Names only; none of these exist yet. */
  stunts: readonly StuntElement[];
}

export interface MapQualityOverride {
  drawDistance?: number;
  shadowQuality?: ShadowQuality;
  particleScale?: number;
  textureScale?: number;
  environmentEffects?: EnvironmentEffects;
}

export interface MapDefinition {
  id: MapId;
  name: string;
  mode: MapMode;
  description: string;
  /** What the map is meant to resemble. Planned content, not built content. */
  inspiration: string;
  /** 'not-built': nothing but a placeholder ground exists. 'test-map': internal development map. */
  buildStatus: 'not-built' | 'test-map';
  content: ContentId;
  environment: EnvironmentPreset;
  weather: WeatherPreset;
  lighting: LightingConfig;
  sky: SkyFogConfig;
  spawn: SpawnPoint;
  roads: RoadConfig;
  terrain: TerrainConfig;
  collision: CollisionConfig;
  landmarks: readonly LandmarkRef[];
  /** Scenery themes named in the brief. References for future content, not assets. */
  scenery: readonly string[];
  features: MapFeatures;
  qualityOverrides: Partial<Record<TierName, MapQualityOverride>>;
}
