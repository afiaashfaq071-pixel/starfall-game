import type { Material } from 'three';

/**
 * Lights that switch on as the day ends. One shared number (0 day .. 1 night) is compared with a per-vertex switch-on level, so every
 * window, sign and lamp turns on at its own moment and some never do. Materials opt in with applyGlow(); geometry carries the
 * level in a vec4 attribute `aGlow` (rgb = the colour it shines, a = the night level at which it comes on; 2 = never).
 */
export const nightLevel = { value: 0 };

export const GLOW_OFF: [number, number, number, number] = [0, 0, 0, 2];

type Patchable = Material & { onBeforeCompile: (shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }) => void; customProgramCacheKey?: () => string };

/** Add the glow to a MeshLambertMaterial or MeshStandardMaterial (once). Adds one attribute read, one smoothstep and one add per pixel. */
export function applyGlow(mat: Material): void {
  const m = mat as Patchable & { __glow?: boolean };
  if (m.__glow) return;
  m.__glow = true;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightLevel;
    shader.vertexShader = shader.vertexShader.replace('void main() {', 'attribute vec4 aGlow;\nvarying vec4 vGlow;\nvoid main() {\n  vGlow = aGlow;').replace('#include <begin_vertex>', '#include <begin_vertex>');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float uNight;\nvarying vec4 vGlow;\nvoid main() {')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vGlow.rgb * smoothstep(vGlow.a, vGlow.a + 0.12, uNight);');
  };
  m.customProgramCacheKey = () => 'glow';
}

/** Cheap deterministic 0..1 from two numbers, so the same window is lit or dark on every load. */
export function hash01(a: number, b: number): number {
  let h = Math.imul(Math.floor(a * 131.7) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(Math.floor(b * 97.3) ^ 0x1b873593, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 100000) / 100000;
}
