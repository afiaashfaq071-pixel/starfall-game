import type { EnvironmentEffects, QualityTier, ShadowQuality } from '../quality';
import type { MapDefinition } from './types';

export interface EffectiveQuality {
  drawDistance: number;
  shadowQuality: ShadowQuality;
  particleScale: number;
  textureScale: number;
  environmentEffects: EnvironmentEffects;
}

/** The tier's budget with the map's override for that tier applied. */
export function resolveMapQuality(def: MapDefinition, tier: QualityTier): EffectiveQuality {
  const o = def.qualityOverrides[tier.name] ?? {};
  return {
    drawDistance: o.drawDistance ?? tier.drawDistance,
    shadowQuality: o.shadowQuality ?? tier.shadowQuality,
    particleScale: o.particleScale ?? tier.particleScale,
    textureScale: o.textureScale ?? tier.textureScale,
    environmentEffects: o.environmentEffects ?? tier.environmentEffects,
  };
}
