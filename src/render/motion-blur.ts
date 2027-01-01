/**
 * Motion blur support: a list of moving things for the frame (the player's car and the nearest traffic) and the blur shader source.
 * The blur works on the finished picture and its depth: each pixel is traced back to where that spot was a frame ago, using the camera's
 * movement for anything standing still (road, buildings, trees) and the thing's own movement for the player's car and traffic. Road and
 * side buildings streak; the player's car, which travels with the camera, stays sharp; traffic blurs by how fast it moves relative to you.
 */
export interface Mover {
  /** Centre of the box, world metres. */
  x: number;
  y: number;
  z: number;
  /** Heading: forward is (sin psi, cos psi). */
  psi: number;
  /** Half sizes along left, up and forward. */
  hx: number;
  hy: number;
  hz: number;
  /** How far it moved since the last frame. */
  dx: number;
  dy: number;
  dz: number;
  /** 0 keeps it perfectly sharp (the player's car), 1 blurs it by its movement relative to the camera. */
  blur: number;
}

export const MAX_MOVERS = 8;

/** Filled every frame by the renderer (player) and the traffic views; read once by the blur pass and cleared. */
export const movers: Mover[] = [];

export function addMover(m: Mover): void {
  if (movers.length < 64) movers.push(m);
}

/** The nearest `MAX_MOVERS` to (cx, cz), the player (blur 0) always first. */
export function pickMovers(cx: number, cz: number): Mover[] {
  const player = movers.filter((m) => m.blur === 0).slice(0, 1);
  const rest = movers
    .filter((m) => m.blur !== 0)
    .map((m) => ({ m, d: (m.x - cx) ** 2 + (m.z - cz) ** 2 }))
    .filter((e) => e.d < 90 * 90)
    .sort((a, b) => a.d - b.d)
    .slice(0, MAX_MOVERS - player.length)
    .map((e) => e.m);
  return [...player, ...rest];
}

export const BLUR_VS = 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export const BLUR_FS = `
uniform sampler2D tMap;
uniform sampler2D tDepth;
uniform mat4 uInvVP;
uniform mat4 uPrevVP;
uniform vec4 uInfo;      // near, far, longest streak (fraction of the screen), taps
uniform float uCount;
uniform vec4 uC[8];      // centre xyz, heading
uniform vec4 uH[8];      // half sizes xyz, blur factor
uniform vec4 uD[8];      // movement since last frame xyz
varying vec2 vUv;
float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * uInfo.x * uInfo.y / (uInfo.y + uInfo.x - z * (uInfo.y - uInfo.x)); }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec4 col = texture2D(tMap, vUv);
  float d = texture2D(tDepth, vUv).x;
  if (d >= 0.99999) { gl_FragColor = col; return; }
  vec4 wp = uInvVP * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  vec3 P = wp.xyz / wp.w;
  vec3 Pprev = P;
  float k = 1.0;
  for (int i = 0; i < 8; i++) {
    if (float(i) >= uCount) break;
    vec3 rel = P - uC[i].xyz;
    float s = sin(uC[i].w); float c = cos(uC[i].w);
    float xl = dot(rel, vec3(c, 0.0, -s));
    float zl = dot(rel, vec3(s, 0.0, c));
    if (abs(xl) < uH[i].x && abs(rel.y) < uH[i].y && abs(zl) < uH[i].z) {
      Pprev = P - uD[i].xyz;
      k = uH[i].w;
      break;
    }
  }
  // the road right around the player's car (its shadow and contact patch) moves with it: keep it sharp too
  if (uCount > 0.5 && uH[0].w == 0.0) {
    vec3 rel0 = P - uC[0].xyz;
    float s1 = sin(uC[0].w); float c1 = cos(uC[0].w);
    float xl0 = dot(rel0, vec3(c1, 0.0, -s1));
    float zl0 = dot(rel0, vec3(s1, 0.0, c1));
    if (abs(xl0) < uH[0].x + 0.5 && zl0 > -uH[0].z - 5.0 && zl0 < uH[0].z + 1.0 && abs(rel0.y) < 2.5) k = 0.0;
  }
  vec4 pc = uPrevVP * vec4(Pprev, 1.0);
  vec2 prevUv = pc.xy / pc.w * 0.5 + 0.5;
  vec2 v = (vUv - prevUv) * 0.5 * k;              // half a frame of shutter
  float len = length(v);
  if (len < 0.0007) { gl_FragColor = col; return; }
  if (len > uInfo.z) v *= uInfo.z / len;
  float dz = lin(d);
  vec3 acc = col.rgb;
  float wsum = 1.0;
  float jit = hash(gl_FragCoord.xy) - 0.5;
  for (int i = 0; i < 12; i++) {
    if (float(i) >= uInfo.w) break;
    float t = (float(i) + 0.5 + jit) / uInfo.w - 0.5;
    vec2 uv = clamp(vUv + v * t, 0.002, 0.998);
    float td = lin(texture2D(tDepth, uv).x);
    // something much nearer than this pixel (the car, a barrier) must not smear over it
    float w = td < dz - 1.2 ? 0.0 : 1.0;
    // the sharp car (and the road under it) travels with the camera: never smear it over the road around it
    if (w > 0.0 && uH[0].w == 0.0 && uCount > 0.5) {
      vec4 tp = uInvVP * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).x * 2.0 - 1.0, 1.0);
      vec3 rel = tp.xyz / tp.w - uC[0].xyz;
      float s0 = sin(uC[0].w); float c0 = cos(uC[0].w);
      if (abs(dot(rel, vec3(c0, 0.0, -s0))) < uH[0].x + 0.3 && abs(rel.y) < uH[0].y + 0.3 && abs(dot(rel, vec3(s0, 0.0, c0))) < uH[0].z + 0.3) w = 0.0;
    }
    acc += texture2D(tMap, uv).rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, col.a);
}
`;
