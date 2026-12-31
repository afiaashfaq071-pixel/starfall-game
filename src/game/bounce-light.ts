/**
 * Fake global illumination for the street: a cheap, baked stand-in for light bouncing between the road and the buildings.
 * Each building vertex gets a small colour tint: the street bounces warm grey light up into the lower walls (more on surfaces that face down,
 * fading with height), and a wall facing another building picks up a little of that building's colour (more when it is close).
 * The tint is applied once when the mesh is built, so it costs nothing per frame.
 */
export type Rgb = [number, number, number];

/** sRGB hex to linear 0..1 (the vertex colours are stored linear). */
export function linearRgb(hex: number): Rgb {
  const c = (v: number): number => Math.pow(v / 255, 2.2);
  return [c((hex >> 16) & 255), c((hex >> 8) & 255), c(hex & 255)];
}

export const STREET_BOUNCE_HEX = 0x8a7d70;
export const GROUND_BOUNCE_STRENGTH = 0.9;
export const WALL_BOUNCE_STRENGTH = 0.8;
/** Distance over which light bounced off an opposite wall fades out, metres. */
export const WALL_BOUNCE_RANGE = 14;
/** Height over which street bounce fades out, metres. */
export const GROUND_BOUNCE_HEIGHT = 7;

/**
 * Extra light as a fraction of the surface colour. `n` is the unit surface normal, `heightAboveStreet` how far the point is above the road,
 * `opposite` the wall colour (hex) of the building straight out from this surface and `oppositeDist` how far away it is (null if none).
 */
export function bounceTint(n: Rgb, heightAboveStreet: number, opposite: number | null, oppositeDist: number): Rgb {
  const street = linearRgb(STREET_BOUNCE_HEX);
  const down = Math.max(0, 0.5 - 0.5 * n[1]); // 1 facing down, 0.5 for a wall, 0 facing up
  const fall = Math.exp(-Math.max(0, heightAboveStreet) / GROUND_BOUNCE_HEIGHT);
  const g = down * fall * GROUND_BOUNCE_STRENGTH;
  let r = street[0] * g;
  let gg = street[1] * g;
  let b = street[2] * g;
  if (opposite !== null) {
    const horiz = Math.hypot(n[0], n[2]);
    const o = linearRgb(opposite);
    const w = horiz * Math.exp(-oppositeDist / WALL_BOUNCE_RANGE) * WALL_BOUNCE_STRENGTH;
    r += o[0] * w;
    gg += o[1] * w;
    b += o[2] * w;
  }
  return [r, gg, b];
}
