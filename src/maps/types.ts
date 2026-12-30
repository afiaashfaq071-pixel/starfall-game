import type { EnvironmentEffects, ShadowQuality, TierName } from '../quality';

/** The three official Open World modes. */
export type GameMode = 'explore' | 'driving' | 'drifting';
/** Official maps use a GameMode. The internal development map uses 'test' and is never offered to players. */
export type MapMode = GameMode | 'test';

export const OFFICIAL_MAP_IDS = ['karachi', 'lahore', 'murree', 'kashmir', 'texas', 'mumbai', 'islamabad', 'new-york', 'melbourne'] as const;
export type OfficialMapId = (typeof OFFICIAL_MAP_IDS)[number];
export type MapId = OfficialMapId | 'test-arena' | 'test-road';

/** Content builders that exist. 'unbuilt' is a bare placeholder ground used by maps that have no real content yet. */
export const CONTENT_IDS = ['test-arena', 'test-road', 'murree', 'unbuilt'] as const;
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
  /** Precipitation strength 0..1. Must be 0 for clear, cloudy and undecided, above 0 for rain and snow. */
  intensity: number;
  /** How much of the sky is covered by cloud sprites, 0..1. */
  cloudCover: number;
}

export interface LightingConfig {
  ambient: { color: number; intensity: number };
  sun: { color: number; intensity: number; position: readonly [number, number, number] };
  /** True while the numbers are stand-ins and not a design decision. Every map is provisional in P1.1. */
  provisional: boolean;
}

/** Distant mountains drawn as a backdrop behind the world. Not terrain: they cannot be driven to. */
export interface RidgeConfig {
  /** Colour of the near layer's peaks. */
  nearColor: number;
  /** Colour of the far, hazier layer. */
  farColor: number;
  /** Peak height in metres at the backdrop distance. */
  heightM: number;
}

export interface SkyFogConfig {
  /** Horizon colour (also the flat background colour). */
  skyColor: number;
  /** Colour at the top of the sky. Leave out for a flat sky (the neutral placeholder look). */
  zenithColor?: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  cloudColor?: number;
  ridge?: RidgeConfig;
}

/** Look of the placeholder ground until each map has real roads and terrain. */
export interface GroundLook {
  color: number;
  /** 0 dry .. 1 soaked. Glossier ground on Medium and High. */
  wetness: number;
}

export interface SpawnPoint {
  x: number;
  z: number;
  /** Heading in radians, same convention as the vehicle model. */
  psi: number;
}

export interface RoadConfig {
  layout: 'unauthored' | 'open-flat' | 'mountain-network';
  /** Metres. Null until decided after visual and gameplay review. */
  defaultWidthM: number | null;
}

export interface TerrainConfig {
  kind: 'unauthored' | 'flat' | 'heightfield';
  /** Map size in metres. Null: not decided; maps are not required to share dimensions. */
  extentM: { x: number; z: number } | null;
  maxHeightM: number | null;
}

export interface CollisionConfig {
  kind: 'unauthored' | 'arena-walls' | 'road-box' | 'road-corridor';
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
  visibilityScale?: number;
  shadowQuality?: ShadowQuality;
  particleScale?: number;
  textureMaxSize?: number;
  environmentEffects?: EnvironmentEffects;
}

export interface MapDefinition {
  id: MapId;
  name: string;
  mode: MapMode;
  description: string;
  /** What the map is meant to resemble. Planned content, not built content. */
  inspiration: string;
  /** 'not-built': nothing but a placeholder ground exists. 'built': has its own authored content. 'test-map': internal development map. */
  buildStatus: 'not-built' | 'built' | 'test-map';
  content: ContentId;
  environment: EnvironmentPreset;
  weather: WeatherPreset;
  lighting: LightingConfig;
  sky: SkyFogConfig;
  ground: GroundLook;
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
