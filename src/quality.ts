// Phase 1 keeps quality deliberately minimal: one tier, LOW, the default on
// both minimum devices. Medium and High are reserved names only; they are
// added after Phase 3 real-device measurements, not before.

/** Names reserved for the three planned tiers. Only LOW exists; Medium and High are not implemented. */
export type TierName = 'low' | 'medium' | 'high';
export type ShadowQuality = 'off' | 'low' | 'high';
export type EnvironmentEffects = 'minimal' | 'standard' | 'full';

export interface QualityTier {
  readonly name: 'low';
  /** Upper limit for devicePixelRatio. Fill rate is the first bottleneck on phones. */
  readonly maxPixelRatio: number;
  /** Render cap in frames per second. 0 means uncapped (PC testing only). */
  readonly targetFps: number;
  /**
   * Per-tier budget a map may override. CONSUMED today: drawDistance (camera far plane).
   * RESERVED, not yet read by any system: shadowQuality, particleScale, textureScale, environmentEffects.
   */
  readonly drawDistance: number;
  readonly shadowQuality: ShadowQuality;
  readonly particleScale: number;
  readonly textureScale: number;
  readonly environmentEffects: EnvironmentEffects;
}

export const LOW: QualityTier = {
  name: 'low',
  maxPixelRatio: 1,
  targetFps: 30,
  drawDistance: 400, // equals the camera far plane used before P1.1, so Low looks and behaves as before
  shadowQuality: 'off',
  particleScale: 1,
  textureScale: 1,
  environmentEffects: 'minimal',
};

/** `?fps=30|60|0` overrides the render cap for testing; everything else stays on LOW. */
export function resolveTier(search: string): QualityTier {
  const raw = new URLSearchParams(search).get('fps');
  if (raw === null) return LOW;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 240) return LOW;
  return { ...LOW, targetFps: Math.round(n) };
}
