import { BLUR_FS, BLUR_VS, MAX_MOVERS, pickMovers, movers } from './motion-blur';
import {
  DepthTexture,
  Matrix4,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Camera,
  type Material,
  type WebGLRenderer,
} from 'three';

/**
 * Wet road with screen-space reflections.
 *
 * Road pixels darken with the map's wetness, and shine with reflections of what is on screen: the road shader marches the reflected
 * ray through the previous frame's depth and colour (so the scene is first drawn into a render target, then copied to the screen).
 * Most of the road is slightly rough, so its reflection is blurred; puddles (a world-space noise mask) are sharp, and the
 * reflection fades out towards the edges of the screen where there is nothing to reflect, falling back to the sky colour.
 *
 * Modes: 'off' leaves the road alone (Low quality), 'fake' darkens and reflects the sky only, 'lite' and 'full' add the screen-space march
 * (fewer steps and blur taps in 'lite'). Pure rendering; nothing here touches the vehicle physics.
 */
export type WetMode = 'off' | 'fake' | 'lite' | 'full';

const U = {
  uWet: { value: 0 },
  uSsr: { value: 0 },
  uSteps: { value: 8 },
  uBlur: { value: 3 },
  uPrevColor: { value: null as unknown },
  uPrevDepth: { value: null as unknown },
  uPrevVP: { value: new Matrix4() },
  uPrevInfo: { value: new Vector4(0.3, 400, 1, 1) }, // near, far, 1/width, 1/height
  uHorizon: { value: new Vector3(0.55, 0.58, 0.62) },
  uZenith: { value: new Vector3(0.3, 0.34, 0.4) },
  uTime: { value: 0 },
};

const NOISE = `
float wrHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wrNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wrHash(i), wrHash(i + vec2(1.0, 0.0)), f.x), mix(wrHash(i + vec2(0.0, 1.0)), wrHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float wrFbm(vec2 p) { return 0.55 * wrNoise(p) + 0.3 * wrNoise(p * 2.13 + 7.1) + 0.15 * wrNoise(p * 4.4 + 3.7); }
float wrLin(float d) { float n = uPrevInfo.x; float f = uPrevInfo.y; float z = d * 2.0 - 1.0; return 2.0 * n * f / (f + n - z * (f - n)); }
`;

const WET = `
  {
    vec3 wN = normalize(inverseTransformDirection(normal, viewMatrix));
    vec3 wV = normalize(vWetPos - cameraPosition);
    float wPatch = wrFbm(vWetPos.xz * 0.16);
    float puddle = smoothstep(0.56, 0.64, wrFbm(vWetPos.xz * 0.23 + 11.0)) * uWet;
    float wetness = uWet * (0.6 + 0.4 * smoothstep(0.25, 0.75, wPatch));
    // darker where wet, darkest in puddles
    outgoingLight *= mix(1.0, 0.55, wetness) * mix(1.0, 0.72, puddle);
    // a touch of ripple in the puddles so their reflection shivers a little in the rain
    vec3 wNr = normalize(wN + vec3(wrNoise(vWetPos.xz * 6.0 + uTime * 1.3) - 0.5, 0.0, wrNoise(vWetPos.xz * 6.0 - uTime * 1.1 + 9.0) - 0.5) * 0.05 * puddle);
    vec3 wR = reflect(wV, wNr);
    float cosT = clamp(-dot(wV, wN), 0.0, 1.0);
    float fres = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
    float strength = clamp(fres * (0.9 + 2.2 * puddle) + 0.05 * wetness + 0.22 * puddle, 0.0, 0.85) * wetness;
    vec3 refl = mix(uHorizon, uZenith, clamp(wR.y * 1.6, 0.0, 1.0));
    refl = mix(refl, uHorizon * 0.7, 0.35 * (1.0 - clamp(wR.y * 4.0, 0.0, 1.0)));
    float skyW = 1.0;
    #ifdef WET_SSR
    if (uSsr > 0.5 && strength > 0.02) {
      float rough = mix(0.55, 0.0, smoothstep(0.0, 1.0, puddle * 1.6));
      float t = 0.7;
      float dt = 0.7;
      vec2 hitUv = vec2(-1.0);
      float hitT = 0.0;
      for (int i = 0; i < 16; i++) {
        if (float(i) >= uSteps) break;
        vec3 Q = vWetPos + wR * t;
        vec4 c = uPrevVP * vec4(Q, 1.0);
        if (c.w <= 0.05) break;
        vec2 uv = c.xy / c.w * 0.5 + 0.5;
        if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) break;
        float sceneZ = wrLin(texture2D(uPrevDepth, uv).x);
        float diff = c.w - sceneZ;
        if (diff > 0.0 && diff < 0.8 + t * 0.12) { hitUv = uv; hitT = t; break; }
        dt *= 1.42;
        t += dt;
      }
      if (hitUv.x >= 0.0) {
        // blur grows with roughness and with how far the reflected thing is
        float rad = rough * (0.004 + 0.0016 * hitT);
        vec3 acc = texture2D(uPrevColor, hitUv).rgb;
        float wsum = 1.0;
        for (int k = 0; k < 8; k++) {
          if (float(k) >= uBlur || rad <= 0.00005) break;
          float a = float(k) * 2.39996 + wrHash(gl_FragCoord.xy) * 6.283;
          float rr = rad * (0.5 + float(k + 1) / 8.0);
          vec2 o = vec2(cos(a), sin(a) * 1.7) * rr;
          acc += texture2D(uPrevColor, clamp(hitUv + o, 0.001, 0.999)).rgb;
          wsum += 1.0;
        }
        vec3 hitCol = pow(acc / wsum, vec3(2.2)); // the picture holds sRGB values
        // fade towards the screen edges and with distance: nothing is known out there
        vec2 e = min(hitUv, 1.0 - hitUv);
        float edge = smoothstep(0.0, 0.14, min(e.x, e.y));
        float farFade = 1.0 - smoothstep(25.0, 90.0, hitT);
        skyW = 1.0 - edge * farFade;
        refl = mix(hitCol, refl, skyW);
      }
    }
    #endif
    outgoingLight = mix(outgoingLight, refl, strength);
  }
`;

type Patchable = Material & { onBeforeCompile: (shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string }) => void; customProgramCacheKey?: () => string; defines?: Record<string, unknown> };

/** Make a MeshLambertMaterial road wet. Adds a world-position varying, noise for puddles and the reflection march (when enabled). */
export function applyWetRoad(mat: Material, withSsr: boolean): void {
  const m = mat as Patchable & { __wet?: boolean };
  if (m.__wet) return;
  m.__wet = true;
  m.onBeforeCompile = (shader) => {
    for (const k of Object.keys(U)) shader.uniforms[k] = (U as Record<string, { value: unknown }>)[k];
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vWetPos;\nvoid main() {')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWetPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    const uniforms = `uniform float uWet; uniform float uSsr; uniform float uSteps; uniform float uBlur; uniform sampler2D uPrevColor; uniform sampler2D uPrevDepth; uniform mat4 uPrevVP; uniform vec4 uPrevInfo; uniform vec3 uHorizon; uniform vec3 uZenith; uniform float uTime;\nvarying vec3 vWetPos;\n`;
    shader.fragmentShader = (withSsr ? '#define WET_SSR\n' : '') + shader.fragmentShader
      .replace('void main() {', uniforms + NOISE + 'void main() {')
      .replace('#include <opaque_fragment>', WET + '\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => (withSsr ? 'wet-road-ssr' : 'wet-road');
}

const U_TMP = new Vector3();
const BLIT_VS = BLUR_VS;
const BLIT_FS = 'uniform sampler2D tMap;\nvarying vec2 vUv;\nvoid main() { gl_FragColor = texture2D(tMap, vUv); }';

/** Owns the two render targets and the copy to the screen. Call render() instead of renderer.render() while it is active. */
export class WetRoad {
  private mode: WetMode = 'off';
  private readonly rt: WebGLRenderTarget[] = [];
  private cur = 0;
  private haveHistory = false;
  private blit: { scene: Scene; cam: OrthographicCamera; mat: ShaderMaterial } | null = null;
  private readonly size = new Vector2();
  private readonly vp = new Matrix4();
  private clock = 0;
  /** Motion blur taps (0 = off). */
  private blurTaps = 0;
  private blurMat: ShaderMaterial | null = null;
  private readonly invVp = new Matrix4();
  private readonly lastCam = new Vector3();
  private haveLastCam = false;

  constructor(private readonly renderer: WebGLRenderer) {}

  /** `wetness` 0..1 (the map's ground wetness). */
  configure(mode: WetMode, wetness: number): void {
    this.mode = wetness <= 0.01 ? 'off' : mode;
    U.uWet.value = this.mode === 'off' ? 0 : wetness;
    U.uSsr.value = this.mode === 'lite' || this.mode === 'full' ? 1 : 0;
    U.uSteps.value = this.mode === 'full' ? 14 : 8;
    U.uBlur.value = this.mode === 'full' ? 6 : 3;
    if (!this.active) {
      this.haveHistory = false;
      this.releaseTargets();
    }
  }

  /** Sky colours for the part of the reflection that is not on screen (linear values). */
  setSky(horizon: [number, number, number], zenith: [number, number, number]): void {
    U.uHorizon.value.set(horizon[0], horizon[1], horizon[2]);
    U.uZenith.value.set(zenith[0], zenith[1], zenith[2]);
  }

  /** Motion blur: taps along the streak (0 switches it off). Needs the render target, so it is never on in Low quality. */
  setMotion(taps: number): void {
    this.blurTaps = Math.max(0, Math.min(12, Math.floor(taps)));
    if (!this.active) {
      this.haveHistory = false;
      this.releaseTargets();
    }
  }

  get motionTaps(): number {
    return this.blurTaps;
  }

  private get ssr(): boolean {
    return this.mode === 'lite' || this.mode === 'full';
  }

  get active(): boolean {
    return this.ssr || this.blurTaps > 0;
  }

  get currentMode(): WetMode {
    return this.mode;
  }

  private makeTarget(w: number, h: number): WebGLRenderTarget {
    const rt = new WebGLRenderTarget(w, h, { depthBuffer: true, stencilBuffer: false });
    // Materials encode to sRGB in the shader (as they do for the screen) and the target stores those values raw, so transparent things
    // (clouds, rain, smoke) blend exactly as they do on the canvas. three only encodes in the shader for the screen or an XR target, hence the flag.
    rt.texture.colorSpace = SRGBColorSpace;
    (rt as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    rt.depthTexture = new DepthTexture(w, h);
    return rt;
  }

  private releaseTargets(): void {
    for (const r of this.rt) {
      r.depthTexture?.dispose();
      r.dispose();
    }
    this.rt.length = 0;
    U.uPrevColor.value = null;
    U.uPrevDepth.value = null;
  }

  /** Draw the scene (into the render target and then to the screen when reflections are on, plain otherwise). */
  render(scene: Scene, camera: Camera, dt: number): void {
    this.clock += dt;
    U.uTime.value = this.clock;
    if (!this.active) {
      this.renderer.render(scene, camera);
      return;
    }
    const r = this.renderer;
    r.getDrawingBufferSize(this.size);
    const w = Math.max(1, Math.floor(this.size.x));
    const h = Math.max(1, Math.floor(this.size.y));
    if (this.rt.length === 0) {
      this.rt.push(this.makeTarget(w, h), this.makeTarget(w, h));
      this.haveHistory = false;
    } else if (this.rt[0].width !== w || this.rt[0].height !== h) {
      for (const t of this.rt) t.setSize(w, h);
      this.haveHistory = false;
    }
    const prev = this.rt[1 - this.cur];
    const cur = this.rt[this.cur];
    // road shaders read last frame's picture; with no history yet they read nothing and fall back to the sky colours
    const hist = this.haveHistory;
    U.uSsr.value = hist && this.ssr ? 1 : 0;
    U.uPrevColor.value = prev.texture;
    U.uPrevDepth.value = prev.depthTexture;
    r.setRenderTarget(cur);
    r.render(scene, camera);
    r.setRenderTarget(null);
    const cam = camera as unknown as { projectionMatrix: Matrix4; matrixWorldInverse: Matrix4; matrixWorld: Matrix4; near: number; far: number };
    // a cut (respawn, map change) must not smear the whole picture
    const cx = cam.matrixWorld.elements[12], cy = cam.matrixWorld.elements[13], cz = cam.matrixWorld.elements[14];
    const jumped = this.haveLastCam && this.lastCam.distanceToSquared(U_TMP.set(cx, cy, cz)) > 40 * 40;
    this.lastCam.set(cx, cy, cz);
    this.haveLastCam = true;
    if (this.blurTaps > 0 && hist && !jumped) this.drawBlurred(cur, cam, cx, cz);
    else this.drawToScreen(cur);
    movers.length = 0;
    // remember this frame's camera for the next frame's reprojection
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    U.uPrevVP.value.copy(this.vp);
    U.uPrevInfo.value.set(cam.near, cam.far, 1 / w, 1 / h);
    this.haveHistory = true;
    this.cur = 1 - this.cur;
  }

  private drawBlurred(
    src: WebGLRenderTarget,
    cam: { projectionMatrix: Matrix4; matrixWorldInverse: Matrix4; near: number; far: number },
    cx: number,
    cz: number,
  ): void {
    if (!this.blurMat) {
      const mkVec = (): Vector4[] => Array.from({ length: MAX_MOVERS }, () => new Vector4());
      this.blurMat = new ShaderMaterial({
        uniforms: {
          tMap: { value: null }, tDepth: { value: null }, uInvVP: { value: new Matrix4() }, uPrevVP: { value: U.uPrevVP.value },
          uInfo: { value: new Vector4() }, uCount: { value: 0 }, uC: { value: mkVec() }, uH: { value: mkVec() }, uD: { value: mkVec() },
        },
        vertexShader: BLUR_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false,
      });
      const quad = new Mesh(new PlaneGeometry(2, 2), this.blurMat);
      quad.frustumCulled = false;
      const scene = new Scene();
      scene.add(quad);
      this.blurScene = { scene, cam: new OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    }
    const u = this.blurMat.uniforms;
    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.invVp.copy(this.vp).invert();
    (u.uInvVP.value as Matrix4).copy(this.invVp);
    (u.uPrevVP.value as Matrix4).copy(U.uPrevVP.value);
    u.tMap.value = src.texture;
    u.tDepth.value = src.depthTexture;
    u.uInfo.value.set(cam.near, cam.far, 0.045, this.blurTaps);
    const list = pickMovers(cx, cz);
    u.uCount.value = list.length;
    list.forEach((m, i) => {
      (u.uC.value as Vector4[])[i].set(m.x, m.y, m.z, m.psi);
      (u.uH.value as Vector4[])[i].set(m.hx, m.hy, m.hz, m.blur);
      (u.uD.value as Vector4[])[i].set(m.dx, m.dy, m.dz, 0);
    });
    this.renderer.render(this.blurScene!.scene, this.blurScene!.cam);
  }

  private blurScene: { scene: Scene; cam: OrthographicCamera } | null = null;

  private drawToScreen(src: WebGLRenderTarget): void {
    if (!this.blit) {
      const mat = new ShaderMaterial({ uniforms: { tMap: { value: null } }, vertexShader: BLIT_VS, fragmentShader: BLIT_FS, depthTest: false, depthWrite: false });
      const quad = new Mesh(new PlaneGeometry(2, 2), mat);
      quad.frustumCulled = false;
      const scene = new Scene();
      scene.add(quad);
      this.blit = { scene, cam: new OrthographicCamera(-1, 1, 1, -1, 0, 1), mat };
    }
    this.blit.mat.uniforms.tMap.value = src.texture;
    this.renderer.render(this.blit.scene, this.blit.cam);
  }

  dispose(): void {
    this.releaseTargets();
    this.blurMat?.dispose();
    this.blurMat = null;
    if (this.blit) {
      this.blit.mat.dispose();
      this.blit = null;
    }
  }
}
