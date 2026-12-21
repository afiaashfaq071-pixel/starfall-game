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
