import { AmbientLight, Color, DirectionalLight, Fog, Material, Mesh, PCFShadowMap, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three';
import { nightLevel } from './night-lights';
import { WetRoad, type WetMode } from './wet-road';
import { timeOfDayLook, wrapHours, type DayBase } from '../game/time-of-day';
import type { QualityTier } from '../quality';
import { CAMERA_MODES, CameraRig, nextCameraMode, type CameraMode } from '../game/camera-rig';
import type { Effects } from '../game/effects';
import { EffectsView } from './effects-view';
import type { VehicleState } from '../game/vehicle';
import { BodySuspension } from '../game/suspension';
import { setClearCoatEnvironment } from './clearcoat';
import { CarView, GAMEPLAY_CAR_SCALE } from './car-view';
import { GTR_TYRE_RADIUS, gtrUrlFor, loadGtr } from './gtr-model';
import type { SceneHost } from '../maps/runtime';
import { tierQuality, type EffectiveQuality } from '../maps/map-quality';
import type { MapDefinition } from '../maps/types';
import { addMover, movers } from './motion-blur';
import { newGroundSample, type GroundQuery, type MapEnvironmentRuntime } from '../maps/world';
import { renderSettings, type RenderSettings } from './render-settings';
import { MenuOrbit } from './menu-orbit';
import { MENU_CAMERA, MENU_ENV, MenuStage } from './menu-stage';

export interface RenderEvents {
  onContextLost(): void;
  onContextRestored(): void;
}

export interface GlInfo {
  renderer: string;
  vendor: string;
  webgl2: boolean;
}

/** Draws the loaded map, the car (GT-R, or the placeholder until it loads) and the chase camera. Map content is added through `sceneHost`. */
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export class RenderView {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(60, 16 / 9, 0.3, 400);
  private readonly ambient = new AmbientLight(0xffffff, 1.05);
  private readonly sun = new DirectionalLight(0xffffff, 0.9);
  private readonly car = new CarView();
  private readonly body = new BodySuspension();
  private carWanted = false;
  private roll = 0;
  private carSeq = 0;
  private carLoad: { url: string; promise: Promise<boolean> } | null = null;
  private readonly rig = new CameraRig();
  private fxView: EffectsView | null = null;
  private mapEnv: MapEnvironmentRuntime | null = null;
  private readonly wet: WetRoad;
  // Time of day: null keeps the map's own look. Otherwise one number (hours) drives sun, shadows, light colour and sky.
  private dayBase: DayBase | null = null;
  private baseSunDir: [number, number, number] = [2, 9, 3];
  private tod: number | null = null;
  private todRate = 0; // hours per real second
  private todApplied = -1;
  private readonly sunDir = new Vector3(4, 8, 5).normalize();
  private shadowOn = false;
  private shadowSize = 0;
  private shadowSoft = false;
  private shadowExtent = 40;
  private settings: RenderSettings | null = null;
  // Last drawn frame, so a resize (which clears the canvas) can be redrawn at once instead of showing a blank frame.
  private lastPrev: VehicleState | null = null;
  private lastCur: VehicleState | null = null;
  private lastAlpha = 0;
  private sizeKey = '';
  // Main-menu showroom. Non-null only while the menu is shown.
  private menu: MenuStage | null = null;
  /** False while the showroom is completely covered by other screens: nothing is drawn, so the GPU is idle. */
  private menuVisible = true;
  private menuDraws = 0;
  private orbit = new MenuOrbit();
  private menuFov: number = MENU_CAMERA.fov;
  private menuLookY: number = MENU_CAMERA.lookY;
  private menuShift = 0;
  private readonly observer: ResizeObserver;
  /** ?cam=top: a high overhead view for checking skid marks and arena layout. Debug only. */
  private readonly topView = new URLSearchParams(window.location.search).get('cam') === 'top';

  constructor(
    private readonly host: HTMLElement,
    private tier: QualityTier,
    events: RenderEvents,
  ) {
    // antialias is off on Low: it costs fill rate and the target is 30 FPS.
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.wet = new WetRoad(this.renderer);
    host.append(this.renderer.domElement);

    // Sky, fog and lights are set per map by applyEnvironment(); these are only the pre-load defaults.
    const haze = new Color(0x5d6c80);
    this.scene.background = haze;
    this.scene.fog = new Fog(haze, 70, 200);
    this.scene.add(this.ambient);
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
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

  /** Map sky animation and weather for the loaded map, or null when none. Set by the code that loads maps. */
  /** Ground of the current map. Gameplay draws read it to lift the car and camera; null on the menu. */
  ground: GroundQuery | null = null;
  private readonly gs = newGroundSample();
  private readonly gs2 = newGroundSample();

  setMapEnvironment(env: MapEnvironmentRuntime | null): void {
    this.mapEnv = env;
    if (!env) {
      this.wet.configure('off', 0);
      this.wet.setMotion(0);
    }
    this.todApplied = -1;
    this.applyTimeOfDay();
  }

  /**
   * Load the GT-R variant that matches the current tier (its texture limit picks the file) and show it in place of the placeholder.
   * Only that one file is fetched. Calls for the same file share one request, and a model that is already shown is not loaded again.
   * Resolves true when the GT-R is on the car, false when the placeholder stays (the failure is logged; it never rejects).
   */
  loadCarModel(): Promise<boolean> {
    this.carWanted = true;
    const url = gtrUrlFor(this.tier);
    if (this.car.gtr?.url === url) return Promise.resolve(true);
    if (this.carLoad?.url === url) return this.carLoad.promise;
    const seq = ++this.carSeq;
    const promise = loadGtr(url).then(
      (model) => {
        if (seq !== this.carSeq) {
          model.dispose(); // the tier changed again while this file was loading
          return false;
        }
        this.car.showModel(model);
        return true;
      },
      (e: unknown) => {
        console.error(`[GRIPLINE] GT-R model ${url} could not be loaded; ${this.car.gtr ? 'keeping the current model' : 'using the placeholder car'}.`, e);
        return false;
      },
    ).finally(() => {
      if (this.carLoad?.url === url) this.carLoad = null;
    });
    this.carLoad = { url, promise };
    return promise;
  }

  /** Change the tier used for pixel ratio. Map-level settings are applied again when the map is reloaded. */
  setTier(tier: QualityTier): void {
    this.tier = tier;
    this.resize();
    if (this.carWanted && gtrUrlFor(tier) !== this.car.gtr?.url) void this.loadCarModel(); // swap the variant in the background
  }

  /** What was last applied, for the overlay and tests. */
  currentSettings(): RenderSettings | null {
    return this.settings;
  }

  /** Apply a map's sky, fog, lighting, draw distance and shadows. Mutates existing objects, so nothing is allocated per frame. */
  applyEnvironment(def: Pick<MapDefinition, 'sky' | 'lighting'> & { weather?: MapDefinition['weather']; ground?: MapDefinition['ground'] }, quality: EffectiveQuality): void {
    const { sky, lighting } = def;
    const rs = renderSettings(def, quality);
    this.settings = rs;
    (this.scene.background as Color).set(sky.skyColor);
    const fog = this.scene.fog as Fog;
    fog.color.set(sky.fogColor);
    fog.near = rs.fogNear;
    fog.far = rs.fogFar;
    this.ambient.color.set(lighting.ambient.color);
    this.ambient.intensity = lighting.ambient.intensity;
    this.sun.color.set(lighting.sun.color);
    this.sun.intensity = lighting.sun.intensity;
    this.sunDir.set(...lighting.sun.position).normalize();
    if (this.camera.far !== rs.cameraFar || this.camera.near !== rs.cameraNear) {
      this.camera.far = rs.cameraFar;
      this.camera.near = rs.cameraNear;
      this.camera.updateProjectionMatrix();
    }
    setClearCoatEnvironment({ sunDir: this.sunDir, sunColor: lighting.sun.color, sunIntensity: lighting.sun.intensity, horizon: sky.skyColor, zenith: sky.zenithColor, ground: sky.fogColor });
    this.applyShadows(rs);
    this.dayBase = {
      horizon: sky.skyColor,
      zenith: sky.zenithColor,
      fog: sky.fogColor,
      cloud: sky.cloudColor,
      ambientColor: lighting.ambient.color,
      ambientIntensity: lighting.ambient.intensity,
      sunColor: lighting.sun.color,
      sunIntensity: lighting.sun.intensity,
      cloudCover: def.weather?.cloudCover ?? 0.5,
    };
    this.baseSunDir = [...lighting.sun.position];
    this.todApplied = -1;
    // wet road: off on Low, a darker road with sky reflections never needs a render target; Medium and High add the screen-space march
    const mode: WetMode = quality.environmentEffects === 'minimal' ? 'off' : quality.environmentEffects === 'standard' ? 'lite' : 'full';
    this.wet.configure(mode, def.ground?.wetness ?? 0);
    // motion blur shares the render target: off on Low, 6 taps on Medium, 10 on High (?motionblur=0 switches it off)
    const blurOff = typeof location !== 'undefined' && new URLSearchParams(location.search).get('motionblur') === '0';
    this.wet.setMotion(blurOff ? 0 : quality.environmentEffects === 'minimal' ? 0 : quality.environmentEffects === 'standard' ? 6 : 10);
    this.applyTimeOfDay();
    this.placeSun(0, 0);
  }

  /** Current time of day in hours, or null when the map's own look is in use. */
  get timeOfDay(): number | null {
    return this.tod;
  }

  get timeOfDayRate(): number {
    return this.todRate;
  }

  /** Set the time of day (hours, wraps) or null for the map's own look. `hoursPerSecond` > 0 makes the day run by itself. */
  setTimeOfDay(hours: number | null, hoursPerSecond = this.todRate): void {
    this.tod = hours === null ? null : wrapHours(hours);
    this.todRate = hours === null ? 0 : hoursPerSecond;
    this.applyTimeOfDay();
  }

  private applyTimeOfDay(): void {
    const base = this.dayBase;
    if (!base) return;
    const day = this.tod === null;
    this.todApplied = this.tod ?? -1;
    // with no time set the map's own look is used: the same colours as "full daytime", the map's own sun direction
    const look = timeOfDayLook(this.tod ?? 12, base);
    const [r, g, b] = look.horizon;
    (this.scene.background as Color).setRGB(r, g, b, SRGBColorSpace);
    (this.scene.fog as Fog).color.setRGB(look.fog[0], look.fog[1], look.fog[2], SRGBColorSpace);
    this.ambient.color.setRGB(look.ambientColor[0], look.ambientColor[1], look.ambientColor[2], SRGBColorSpace);
    this.ambient.intensity = look.ambientIntensity;
    this.sun.color.setRGB(look.sunColor[0], look.sunColor[1], look.sunColor[2], SRGBColorSpace);
    this.sun.intensity = look.sunIntensity;
    if (day) this.sunDir.set(...this.baseSunDir).normalize();
    else this.sunDir.set(...look.sunDir);
    setClearCoatEnvironment({
      sunDir: this.sunDir,
      sunColor: this.sun.color.getHex(),
      sunIntensity: look.sunIntensity,
      horizon: (this.scene.background as Color).getHex(),
      zenith: new Color().setRGB(look.zenith[0], look.zenith[1], look.zenith[2], SRGBColorSpace).getHex(),
      ground: (this.scene.fog as Fog).color.getHex(),
    });
    nightLevel.value = this.tod === null ? 0 : look.lamps;
    this.mapEnv?.setLook?.(look);
    // reflections of whatever is off screen take the sky's colours (linear, as the shader works in linear)
    const lin = (c: number): number => Math.pow(c, 2.2);
    this.wet.setSky([lin(look.horizon[0]), lin(look.horizon[1]), lin(look.horizon[2])], [lin(look.zenith[0]), lin(look.zenith[1]), lin(look.zenith[2])]);
  }

  private applyShadows(rs: RenderSettings): void {
    const changed = rs.shadowsEnabled !== this.shadowOn || rs.shadowMapSize !== this.shadowSize || rs.shadowSoft !== this.shadowSoft;
    this.shadowExtent = rs.shadowExtent;
    const sc = this.sun.shadow.camera;
    sc.left = -rs.shadowExtent;
    sc.right = rs.shadowExtent;
    sc.top = rs.shadowExtent;
    sc.bottom = -rs.shadowExtent;
    sc.near = 1;
    sc.far = 160;
    sc.updateProjectionMatrix();
    if (!changed) return;
    this.shadowOn = rs.shadowsEnabled;
    this.shadowSize = rs.shadowMapSize;
    this.shadowSoft = rs.shadowSoft;
    this.renderer.shadowMap.enabled = rs.shadowsEnabled;
    this.renderer.shadowMap.type = rs.shadowSoft ? PCFSoftShadowMap : PCFShadowMap;
    this.sun.castShadow = rs.shadowsEnabled;
    if (rs.shadowsEnabled) {
      this.sun.shadow.mapSize.set(rs.shadowMapSize, rs.shadowMapSize);
      this.sun.shadow.bias = -0.0005;
      this.sun.shadow.normalBias = 0.03;
    }
    // Free the old shadow map so a new one is made at the new size, and recompile materials for the shadow change.
    this.sun.shadow.map?.dispose();
    this.sun.shadow.map = null;
    this.scene.traverse((o) => {
      const m = (o as Mesh).material as Material | Material[] | undefined;
      if (Array.isArray(m)) for (const x of m) x.needsUpdate = true;
      else if (m) m.needsUpdate = true;
    });
  }

  resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.tier.maxPixelRatio);
    // setSize clears the canvas, so skip it when nothing changed (orientationchange often fires with no size change).
    const key = `${w}x${h}@${dpr}`;
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false); // CSS sizes the canvas; this sets the buffer
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // The canvas is now blank until the next scheduled frame (up to 33 ms at 30 FPS). Draw again straight away.
    if (this.menu) {
      this.applyMenuOffset();
      if (!this.renderer.getContext().isContextLost()) this.drawMenu(0); // no-op while the showroom is suspended
    } else if (this.lastPrev && this.lastCur && !this.renderer.getContext().isContextLost()) this.draw(this.lastPrev, this.lastCur, this.lastAlpha, 0);
  }

  // ---------- main menu showroom ----------

  get inMenu(): boolean {
    return this.menu !== null;
  }

  /** Show the showroom: dark stage, placeholder car on a turntable, fixed 3/4 camera. Call only when no map is loaded. */
  enterMenu(): void {
    if (this.menu) return;
    this.menu = new MenuStage(this.scene, this.tier.name);
    this.car.setBrake(false);
    this.car.setCabinView(false); // the showroom never shows the cockpit's cleared windscreen
    this.body.reset();
    this.car.setBody(0, 0, 0);
    this.car.setScale(1); // the showroom shows the car at its true size; the garage gets its size from the camera framing
    this.orbit.reset();
    if (this.fxView) this.fxView.setSuspended(true);
    this.applyEnvironment(MENU_ENV, tierQuality(this.tier));
    this.camera.fov = this.menuFov;
    this.camera.updateProjectionMatrix();
    this.applyMenuOffset();
    this.drawMenu(0);
  }

  /** Remove the showroom and give the camera back to the game. */
  exitMenu(): void {
    if (!this.menu) return;
    this.menu.dispose();
    this.menu = null;
    if (this.fxView) this.fxView.setSuspended(false);
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.car.setScale(GAMEPLAY_CAR_SCALE);
    this.car.set(0, 0, 0, 0);
    this.body.reset();
    this.car.setBody(0, 0, 0);
  }

  /**
   * Pause or resume drawing of the showroom. While hidden behind other screens nothing is rendered (the scene and the car stay
   * loaded, so coming back is instant). Resuming draws one frame straight away so there is no blank or stale frame.
   */
  setMenuVisible(visible: boolean): void {
    if (visible === this.menuVisible) return;
    this.menuVisible = visible;
    if (visible && this.menu && !this.renderer.getContext().isContextLost()) this.drawMenu(0);
  }

  get menuDrawing(): boolean {
    return this.menuVisible;
  }

  /** Shift the 3D view to the right by this many CSS pixels so the car sits beside the menu column. */
  setMenuShift(px: number): void {
    if (px === this.menuShift) return;
    this.menuShift = px;
    if (this.menu) this.applyMenuOffset();
  }

  private applyMenuOffset(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.camera.setViewOffset(w, h, -this.menuShift, 0, w, h);
  }

  /** Body colour of the car (garage paint). */
  setCarPaint(hex: number, finish?: { metalness: number; roughness: number }): void {
    this.car.setPaint(hex, finish);
  }

  /** Zoom and look height of the showroom camera. A smaller fov makes the car larger. */
  setMenuView(fov: number, lookY: number): void {
    this.menuFov = fov;
    this.menuLookY = lookY;
    if (this.menu && this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
  }

  /** Manual rotation of the showroom car (pointer drag). Ignored outside the menu. */
  menuDragStart(): void {
    if (this.menu) this.orbit.begin();
  }
  menuDrag(dx: number, dy: number): void {
    if (this.menu) this.orbit.drag(dx, dy);
  }
  menuDragEnd(): void {
    this.orbit.end();
  }
  /** Current showroom view state, for tests and debugging. */
  menuState(): { yaw: number; pitch: number; auto: boolean; dragging: boolean; fov: number; drawing: boolean; draws: number } {
    return { yaw: this.orbit.yaw, pitch: this.orbit.pitch, auto: this.orbit.autoActive, dragging: this.orbit.dragging, fov: this.camera.fov, drawing: this.menuVisible, draws: this.menuDraws };
  }

  /** One showroom frame: the car turns slowly unless the player is turning it by hand. frameMs is the time since the last frame. */
  drawMenu(frameMs: number): void {
    if (!this.menu || !this.menuVisible) return;
    this.menuDraws++;
    this.orbit.update(Math.min(frameMs, 100) / 1000);
    this.car.set(0, 0, this.orbit.yaw, 0);
    this.menu.setFrontYaw(this.orbit.yaw);
    const dx = MENU_CAMERA.x;
    const dz = MENU_CAMERA.z;
    const r = Math.hypot(dx, dz);
    const az = Math.atan2(dx, dz);
    const base = Math.atan2(MENU_CAMERA.y - MENU_CAMERA.lookY, r);
    const elev = clamp(base + this.orbit.pitch, 0.02, 1.2);
    const dist = Math.hypot(r, MENU_CAMERA.y - MENU_CAMERA.lookY);
    this.camera.position.set(Math.sin(az) * Math.cos(elev) * dist, this.menuLookY + Math.sin(elev) * dist, Math.cos(az) * Math.cos(elev) * dist);
    this.camera.lookAt(0, this.menuLookY, 0);
    this.menu.setCameraHeight(this.camera.position.y + 0.16); // the stage group sits 0.16 below the car origin
    this.renderer.render(this.scene, this.camera);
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

  /** The player camera in use: chase, official, cockpit or hood. */
  get cameraMode(): CameraMode {
    return this.rig.mode;
  }

  /** Switch camera. The view eases to the new one; the car and the simulation are not touched. */
  setCameraMode(m: CameraMode): CameraMode {
    if (CAMERA_MODES.includes(m)) this.rig.setMode(m);
    return this.rig.mode;
  }

  /** Chase -> Official -> Cockpit -> Hood -> Chase. */
  cycleCamera(): CameraMode {
    this.rig.setMode(nextCameraMode(this.rig.mode));
    return this.rig.mode;
  }

  /** Back to the Chase camera (start of a driving session). */
  resetCameraMode(): void {
    this.rig.reset();
  }

  /** Put the camera straight behind the car with no smoothing, for example after a reset. */
  snapCamera(state: VehicleState): void {
    this.rig.snap(state.x, state.z, state.psi);
  }

  private carY = 0;
  /** Keep the sun's shadow window centred on the car, snapped to shadow texels so shadows do not shimmer. */
  private placeSun(x: number, z: number): void {
    const texel = this.shadowSize > 0 ? (this.shadowExtent * 2) / this.shadowSize : 0;
    const sx = texel > 0 ? Math.round(x / texel) * texel : x;
    const sz = texel > 0 ? Math.round(z / texel) * texel : z;
    this.sun.target.position.set(sx, this.carY, sz);
    this.sun.position.set(sx + this.sunDir.x * 80, this.carY + this.sunDir.y * 80, sz + this.sunDir.z * 80);
  }

  /** Draw the car interpolated between the previous and current physics states. */
  draw(prev: VehicleState, cur: VehicleState, alpha: number, frameMs: number, braking = false, animate = true): void {
    movers.length = 0;
    const x = prev.x + (cur.x - prev.x) * alpha;
    const z = prev.z + (cur.z - prev.z) * alpha;
    let dpsi = cur.psi - prev.psi;
    if (dpsi > Math.PI) dpsi -= 2 * Math.PI;
    else if (dpsi < -Math.PI) dpsi += 2 * Math.PI;
    const psi = prev.psi + dpsi * alpha;
    const delta = prev.delta + (cur.delta - prev.delta) * alpha;
    // The vehicle is planar; the renderer lifts the car (and later the camera) to the road height of the current map.
    let gy = 0;
    let pitch = 0;
    if (this.ground) {
      const gs = this.ground.sample(x, z, this.gs);
      gy = gs.height;
      pitch = gs.ny > 0.2 ? Math.atan(-(gs.nx * Math.sin(psi) + gs.nz * Math.cos(psi)) / gs.ny) : 0;
    }
    this.car.set(x, z, psi, delta, gy, pitch);
    // Wheel roll is derived for drawing only: interpolated forward speed over the real frame time, so it is smooth, stops with the car and reverses with it.
    const u = prev.u + (cur.u - prev.u) * alpha;
    const dtF = Math.min(Math.max(frameMs, 0), 100) / 1000;
    if (animate && dtF > 0 && Number.isFinite(u)) {
      this.roll = (this.roll + (u * dtF) / (GTR_TYRE_RADIUS * this.car.visualScale)) % (2 * Math.PI);
      this.car.setRoll(this.roll);
    }
    if (animate) {
      this.body.update(dtF, u, prev.r + (cur.r - prev.r) * alpha, gy);
      this.car.setBody(this.body.roll, this.body.pitch, this.body.heave);
    }
    this.car.setBrake(braking);

    const rig = this.rig;
    rig.carScale = this.car.visualScale;
    rig.update(frameMs / 1000, x, z, psi, cur.u, cur.w);
    if (this.topView) {
      this.camera.position.set(x, 38 + gy, z - 0.01);
      this.camera.lookAt(x, gy, z);
    } else {
      let cy = rig.y + gy;
      // keep chase and official cameras above hillsides they pass behind (cockpit and hood sit on the car)
      if (this.ground && (rig.mode === 'chase' || rig.mode === 'official')) {
        const h = this.ground.sample(rig.x, rig.z, this.gs2).height + 0.8;
        if (cy < h) cy = h;
      }
      this.camera.position.set(rig.x, cy, rig.z);
      this.camera.lookAt(rig.lookX, rig.lookY + gy, rig.lookZ);
    }
    this.car.setCabinView(rig.mode === 'cockpit');
    const wantNear = rig.near > 0 ? rig.near : (this.settings?.cameraNear ?? this.camera.near);
    if (Math.abs(this.camera.fov - rig.fov) > 0.05 || this.camera.near !== wantNear) {
      this.camera.fov = rig.fov;
      this.camera.near = wantNear;
      this.camera.updateProjectionMatrix();
    }
    this.fxView?.update(this.camera);
    if (this.tod !== null && this.todRate !== 0) {
      this.tod = wrapHours(this.tod + (frameMs / 1000) * this.todRate);
      const moved = Math.abs(this.tod - this.todApplied);
      if (Math.min(moved, 24 - moved) > 0.004) this.applyTimeOfDay(); // about every 15 s of play at 1 h per minute
    }
    this.mapEnv?.update(frameMs / 1000, this.camera.position.x, this.camera.position.y, this.camera.position.z, { x, z, psi, u: cur.u });
    this.carY = gy;
    if (this.shadowOn) this.placeSun(x, z);
    this.lastPrev = prev;
    this.lastCur = cur;
    this.lastAlpha = alpha;
    if (this.wet.motionTaps > 0) {
      // the player's car travels with the camera, so it is kept sharp (blur 0) while everything around it streaks
      const jump = this.haveMoverPos && (x - this.mvX) ** 2 + (z - this.mvZ) ** 2 < 25;
      addMover({
        x, y: gy + 0.7, z, psi, hx: 1.05, hy: 0.85, hz: 2.6,
        dx: jump ? x - this.mvX : 0, dy: jump ? gy - this.mvY : 0, dz: jump ? z - this.mvZ : 0, blur: 0,
      });
    }
    this.mvX = x;
    this.mvY = gy;
    this.mvZ = z;
    this.haveMoverPos = true;
    this.wet.render(this.scene, this.camera, frameMs / 1000);
  }

  private mvX = 0;
  private mvY = 0;
  private mvZ = 0;
  private haveMoverPos = false;
}
