import type { EnvironmentEffects, QualityTier, ShadowQuality } from '../quality';
import type { MapDefinition } from './types';

export interface EffectiveQuality {
  drawDistance: number;
  visibilityScale: number;
  shadowQuality: ShadowQuality;
  particleScale: number;
  textureMaxSize: number;
  environmentEffects: EnvironmentEffects;
}

/** The tier's budget with the map's override for that tier applied. */
export function resolveMapQuality(def: MapDefinition, tier: QualityTier): EffectiveQuality {
  const o = def.qualityOverrides[tier.name] ?? {};
  return {
    drawDistance: o.drawDistance ?? tier.drawDistance,
    visibilityScale: o.visibilityScale ?? tier.visibilityScale,
    shadowQuality: o.shadowQuality ?? tier.shadowQuality,
    particleScale: o.particleScale ?? tier.particleScale,
    textureMaxSize: o.textureMaxSize ?? tier.textureMaxSize,
    environmentEffects: o.environmentEffects ?? tier.environmentEffects,
  };
}

/** The tier's own budget with no map override, for screens that are not a map (the main menu). */
export function tierQuality(tier: QualityTier): EffectiveQuality {
  return {
    drawDistance: tier.drawDistance,
    visibilityScale: tier.visibilityScale,
    shadowQuality: tier.shadowQuality,
    particleScale: tier.particleScale,
    textureMaxSize: tier.textureMaxSize,
    environmentEffects: tier.environmentEffects,
  };
}
