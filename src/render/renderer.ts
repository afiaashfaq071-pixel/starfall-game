import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  GridHelper,
  Mesh,
  MeshLambertMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import type { QualityTier } from '../quality';

export interface RenderEvents {
  onContextLost(): void;
  onContextRestored(): void;
}

export interface GlInfo {
  renderer: string;
  vendor: string;
  webgl2: boolean;
}

/** Phase 1 placeholder scene: a grey box on a grid. It proves the loop, not the game. */
export class RenderView {
  readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(55, 16 / 9, 0.1, 100);
  private readonly box: Mesh;
  private readonly observer: ResizeObserver;

  constructor(
    private readonly host: HTMLElement,
    private readonly tier: QualityTier,
    events: RenderEvents,
  ) {
    // antialias is off on Low: it costs fill rate and the target is 30 FPS.
    this.renderer = new WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    host.append(this.renderer.domElement);

    this.scene.background = new Color(0x14171c);
    this.scene.add(new AmbientLight(0xffffff, 0.8));
    const sun = new DirectionalLight(0xffffff, 1.2);
    sun.position.set(4, 8, 5);
    this.scene.add(sun);
    this.scene.add(new GridHelper(40, 40, 0x3a4048, 0x242830));

    this.box = new Mesh(new BoxGeometry(2, 1, 4), new MeshLambertMaterial({ color: 0x9aa0a6 }));
    this.box.position.y = 0.5;
    this.scene.add(this.box);

    this.camera.position.set(0, 5, 9);
    this.camera.lookAt(0, 0.5, 0);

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

  /** Set the box heading from interpolated physics state, then draw. */
  draw(angle: number): void {
    this.box.rotation.y = angle;
    this.renderer.render(this.scene, this.camera);
  }
}
