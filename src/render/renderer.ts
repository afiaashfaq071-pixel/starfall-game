import { AmbientLight, Color, DirectionalLight, Fog, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import type { QualityTier } from '../quality';
import { CameraRig } from '../game/camera-rig';
import type { Effects } from '../game/effects';
import { EffectsView } from './effects-view';
import type { VehicleState } from '../game/vehicle';
import { CarView } from './car-view';
import type { SceneHost } from '../maps/runtime';
import type { EffectiveQuality } from '../maps/map-quality';
import type { MapDefinition } from '../maps/types';

export interface RenderEvents {
  onContextLost(): void;
  onContextRestored(): void;
}

export interface GlInfo {
  renderer: string;
  vendor: string;
  webgl2: boolean;
}

/** Draws the loaded map, the placeholder car and the chase camera. Map content is added through `sceneHost`. */
export class RenderView {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 16 / 9, 0.3, 400);
  private readonly ambient = new AmbientLight(0xffffff, 1.05);
  private readonly sun = new DirectionalLight(0xffffff, 0.9);
  private readonly car = new CarView();
  private readonly rig = new CameraRig();
  private fxView: EffectsView | null = null;
  private readonly observer: ResizeObserver;
  /** ?cam=top: a high overhead view for checking skid marks and arena layout. Debug only. */
  private readonly topView = new URLSearchParams(window.location.search).get('cam') === 'top';

  constructor(
    private readonly host: HTMLElement,
    private readonly tier: QualityTier,
    events: RenderEvents,
  ) {
    // antialias is off on Low: it costs fill rate and the target is 30 FPS.
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    host.append(this.renderer.domElement);

    // Sky, fog and lights are set per map by applyEnvironment(); these are only the pre-load defaults.
    const haze = new Color(0x5d6c80);
    this.scene.background = haze;
    this.scene.fog = new Fog(haze, 70, 200);
    this.scene.add(this.ambient);
    this.scene.add(this.sun);
    this.scene.add(this.car.group);
    this.camera.position.set(0, 3, -7);
    this.camera.lookAt(0, 1, 4);

    const canvas = this.renderer.domElement;
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault(); // allows the browser to restore the context
      events.onContextLost();
    });
    canvas.addEventListener('webglcontextrestored', () => events.onContextRestored());

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    window.addEventListener('orientationchange', () => this.resize());
    this.resize();
  }

  /** Where map content is added and removed. */
  get sceneHost(): SceneHost {
    return this.scene;
  }

  /** Apply a map's sky, fog, lighting and draw distance. Mutates existing objects, so nothing is allocated. */
  applyEnvironment(def: MapDefinition, quality: EffectiveQuality): void {
    const { sky, lighting } = def;
    (this.scene.background as Color).set(sky.skyColor);
    const fog = this.scene.fog as Fog;
    fog.color.set(sky.fogColor);
    fog.near = sky.fogNear;
    fog.far = sky.fogFar;
    this.ambient.color.set(lighting.ambient.color);
    this.ambient.intensity = lighting.ambient.intensity;
    this.sun.color.set(lighting.sun.color);
    this.sun.intensity = lighting.sun.intensity;
    this.sun.position.set(...lighting.sun.position);
    if (this.camera.far !== quality.drawDistance) {
      this.camera.far = quality.drawDistance;
      this.camera.updateProjectionMatrix();
    }
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier.maxPixelRatio);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false); // CSS sizes the canvas; this sets the buffer
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  bufferSize(): { w: number; h: number; dpr: number } {
    const c = this.renderer.domElement;
    return { w: c.width, h: c.height, dpr: this.renderer.getPixelRatio() };
  }

  glInfo(): GlInfo {
    const gl = this.renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      renderer: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'masked by browser',
      vendor: ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : 'masked by browser',
      webgl2: this.renderer.capabilities.isWebGL2,
    };
  }

  /** Attach smoke and skid-mark drawing. Call once. */
  attachEffects(fx: Effects): void {
    this.fxView = new EffectsView(this.scene, fx);
  }

  /** Put the camera straight behind the car with no smoothing, for example after a reset. */
  snapCamera(state: VehicleState): void {
    this.rig.snap(state.x, state.z, state.psi);
  }

  /** Draw the car interpolated between the previous and current physics states. */
  draw(prev: VehicleState, cur: VehicleState, alpha: number, frameMs: number): void {
    const x = prev.x + (cur.x - prev.x) * alpha;
    const z = prev.z + (cur.z - prev.z) * alpha;
    let dpsi = cur.psi - prev.psi;
    if (dpsi > Math.PI) dpsi -= 2 * Math.PI;
    else if (dpsi < -Math.PI) dpsi += 2 * Math.PI;
    const psi = prev.psi + dpsi * alpha;
    const delta = prev.delta + (cur.delta - prev.delta) * alpha;
    this.car.set(x, z, psi, delta);

    const rig = this.rig;
    rig.update(frameMs / 1000, x, z, psi, cur.u, cur.w);
    if (this.topView) {
      this.camera.position.set(x, 38, z - 0.01);
      this.camera.lookAt(x, 0, z);
    } else {
      this.camera.position.set(rig.x, rig.y, rig.z);
      this.camera.lookAt(rig.lookX, rig.lookY, rig.lookZ);
    }
    if (Math.abs(this.camera.fov - rig.fov) > 0.05) {
      this.camera.fov = rig.fov;
      this.camera.updateProjectionMatrix();
    }
    this.fxView?.update(this.camera);
    this.renderer.render(this.scene, this.camera);
  }
}
