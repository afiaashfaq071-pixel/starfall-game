import { Color, Vector3, type MeshStandardMaterial } from 'three';

/**
 * Cheap clear-coat for the car paint. There is no environment map and no extra render pass: the paint's own fragment shader gets a
 * second, glossy layer made of
 *   - a procedural sky reflection (ground colour below the horizon, horizon colour to zenith colour above it), weighted by Fresnel so
 *     it is faint head-on and strong at grazing angles, and
 *   - one crisp, hard-edged sun highlight (a small disc in the reflection direction, plus a faint soft glint around it).
 * The base paint (colour, metalness, roughness, Garage repaint) is untouched, so everything that recolours the material still works.
 * The numbers are shared by every clear-coated material and are updated by the renderer from the map's sky and sun.
 */
export interface ClearCoatState {
  /** Direction towards the sun, world space, unit length. */
  readonly sunDir: Vector3;
  readonly sunColor: Color;
  /** Brightness of the sun highlight. */
  sunStrength: number;
  readonly horizon: Color;
  readonly zenith: Color;
  readonly ground: Color;
  /** Overall strength of the sky reflection, 0 turns the whole coat off. */
  skyStrength: number;
  /** Packed for the shader: x sky strength, y sun strength. Kept in step by setClearCoatEnvironment. */
  readonly params: Vector3;
}

export const clearCoat: ClearCoatState = {
  sunDir: new Vector3(0.2, 0.9, 0.3).normalize(),
  sunColor: new Color(0xffffff),
  sunStrength: 1,
  horizon: new Color(0x9aa6b0),
  zenith: new Color(0x5a6b80),
  ground: new Color(0x2c2b29),
  skyStrength: 0.4,
  params: new Vector3(0.4, 1, 0),
};

/** Angular radius of the sun disc as seen in the paint, as a cosine (about 3 degrees), and the width of its edge. */
const DISC_COS = 0.9986;
const DISC_EDGE = 0.0007;

/** Update the shared state from a map's lighting and sky (all colours are sRGB hex like the rest of the config). */
export function setClearCoatEnvironment(env: { sunDir: Vector3; sunColor: number; sunIntensity: number; horizon: number; zenith: number | undefined; ground: number }): void {
  clearCoat.sunDir.copy(env.sunDir).normalize();
  clearCoat.sunColor.set(env.sunColor);
  clearCoat.sunStrength = Math.min(1.4, 0.7 + env.sunIntensity * 0.7);
  clearCoat.horizon.set(env.horizon);
  clearCoat.zenith.set(env.zenith ?? env.horizon);
  clearCoat.ground.set(env.ground).multiplyScalar(0.35);
  clearCoat.params.set(clearCoat.skyStrength, clearCoat.sunStrength, 0);
}

/** Add the clear-coat layer to one MeshStandardMaterial (once). Cost: one extra reflect, one pow and two smoothsteps per paint pixel. */
export function applyClearCoat(mat: MeshStandardMaterial): void {
  const flagged = mat as MeshStandardMaterial & { __clearCoat?: boolean };
  if (flagged.__clearCoat) return;
  flagged.__clearCoat = true;
  mat.onBeforeCompile = (shader: { uniforms: Record<string, { value: unknown }>; fragmentShader: string }) => {
    shader.uniforms.ccSunDir = { value: clearCoat.sunDir };
    shader.uniforms.ccSunColor = { value: clearCoat.sunColor };
    shader.uniforms.ccHorizon = { value: clearCoat.horizon };
    shader.uniforms.ccZenith = { value: clearCoat.zenith };
    shader.uniforms.ccGround = { value: clearCoat.ground };
    shader.uniforms.ccParams = { value: clearCoat.params };
    shader.fragmentShader = shader.fragmentShader
      .replace(
        'void main() {',
        `uniform vec3 ccSunDir; uniform vec3 ccSunColor; uniform vec3 ccHorizon; uniform vec3 ccZenith; uniform vec3 ccGround; uniform vec3 ccParams;
void main() {`,
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  vec3 ccV = normalize( vViewPosition );
  vec3 ccN = normalize( normal );
  vec3 ccR = inverseTransformDirection( reflect( -ccV, ccN ), viewMatrix );
  float ccCosT = clamp( dot( ccN, ccV ), 0.0, 1.0 );
  float ccF = 0.04 + 0.96 * pow( 1.0 - ccCosT, 5.0 );
  vec3 ccSky = mix( ccHorizon, ccZenith, smoothstep( 0.0, 0.85, ccR.y ) );
  ccSky = mix( ccGround, ccSky, smoothstep( -0.12, 0.08, ccR.y ) );
  float ccSd = dot( ccR, ccSunDir );
  float ccDisc = smoothstep( ${DISC_COS.toFixed(4)} - ${DISC_EDGE.toFixed(4)}, ${DISC_COS.toFixed(4)} + ${DISC_EDGE.toFixed(4)}, ccSd );
  float ccGlint = pow( max( ccSd, 0.0 ), 48.0 ) * 0.12;
  float ccK = ccParams.x * ( 0.35 + 0.65 * ccF );
  outgoingLight = mix( outgoingLight, ccSky, ccK * 0.45 ) + ccSunColor * ccParams.y * ( ccDisc * 1.6 + ccGlint );
}
#include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => 'clearcoat-v1';
  mat.needsUpdate = true;
}
