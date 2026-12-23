// Graphics quality tiers. Every field below is read by a real system (see the "Used by" notes), so a
// tier changes what is drawn. Tiers are chosen with ?quality=low|medium|high (default low) until a
// settings screen exists. There is no automatic switching.

export type TierName = 'low' | 'medium' | 'high';
export type ShadowQuality = 'off' | 'low' | 'high';
export type EnvironmentEffects = 'minimal' | 'standard' | 'full';

export interface QualityTier {
  readonly name: TierName;
  /** Upper limit for devicePixelRatio. Used by RenderView.resize. Fill rate is the first bottleneck on phones. */
  readonly maxPixelRatio: number;
  /** Render cap in frames per second. 0 means uncapped (PC testing only). Used by the game loop. */
  readonly targetFps: number;
  /** Camera far plane in metres. Used by RenderView (render-settings). */
  readonly drawDistance: number;
  /** Multiplier on each map's fog near/far, so higher tiers see further. Used by render-settings. */
  readonly visibilityScale: number;
  /** Sun shadows around the car. Used by RenderView (shadow map size and filter, or off). */
  readonly shadowQuality: ShadowQuality;
  /** Multiplier on rain and snow particle counts. Used by the weather system. */
  readonly particleScale: number;
  /**
   * Largest size in pixels for generated textures. Weather and cloud sprites are drawn at one eighth of it.
   * Any texture file added later must be limited to this size.
   */
  readonly textureMaxSize: number;
  /**
   * 'minimal': coarse sky dome, 1 background ridge layer, few clouds, plain ground.
   * 'standard': finer sky dome, 2 ridge layers, more clouds, glossy wet ground.
   * 'full': finest sky dome, 2 ridge layers, most clouds, glossy wet ground.
   * Used by the environment builder.
   */
  readonly environmentEffects: EnvironmentEffects;
}

/** The original prototype settings: the baseline that must not change. */
export const LOW: QualityTier = {
  name: 'low',
  maxPixelRatio: 1,
  targetFps: 30,
  drawDistance: 400,
  visibilityScale: 1,
  shadowQuality: 'off',
  particleScale: 0.35,
  textureMaxSize: 256,
  environmentEffects: 'minimal',
};

export const MEDIUM: QualityTier = {
  name: 'medium',
  maxPixelRatio: 1.5,
  targetFps: 30,
  drawDistance: 600,
  visibilityScale: 1.2,
  shadowQuality: 'low',
  particleScale: 0.7,
  textureMaxSize: 512,
  environmentEffects: 'standard',
};

export const HIGH: QualityTier = {
  name: 'high',
  maxPixelRatio: 2,
  targetFps: 30,
  drawDistance: 900,
  visibilityScale: 1.5,
  shadowQuality: 'high',
  particleScale: 1,
  textureMaxSize: 1024,
  environmentEffects: 'full',
};

export const TIERS: Readonly<Record<TierName, QualityTier>> = { low: LOW, medium: MEDIUM, high: HIGH };
export const TIER_NAMES: readonly TierName[] = ['low', 'medium', 'high'];

export function isTierName(s: string): s is TierName {
  return Object.prototype.hasOwnProperty.call(TIERS, s);
}

/**
 * `?quality=low|medium|high` picks the tier (anything else gives low). `?fps=30|60|0` overrides the render
 * cap for testing. The frame-rate option is separate from the tier: no tier changes the cap by itself.
 */
export function resolveTier(search: string, saved: TierName | null = null, savedFps: number | null = null): QualityTier {
  const p = new URLSearchParams(search);
  const q = p.get('quality');
  // The URL wins (testing links), then the player's saved choice, then Low.
  const base = q !== null && isTierName(q) ? TIERS[q] : saved !== null && !p.has('quality') ? TIERS[saved] : LOW;
  const raw = p.get('fps');
  // The URL cap wins, then the player's saved cap, then the tier default (30).
  if (raw === null) return savedFps !== null ? { ...base, targetFps: savedFps } : base;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 240) return base;
  return { ...base, targetFps: Math.round(n) };
}

/** Same tier with a different render cap, used when switching tier at run time. */
export function withTargetFps(tier: QualityTier, fps: number): QualityTier {
  return { ...tier, targetFps: fps };
}
