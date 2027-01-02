import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  Scene,
  Vector3,
} from 'three';
import { skidIndices, type Effects } from '../game/effects';

/** A soft, slightly lumpy puff: several overlapping blobs with no visible edge, so neighbouring puffs merge into one plume. */
function puffTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const blob = (x: number, y: number, r: number, a: number): void => {
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, `rgba(255,255,255,${a})`);
      grad.addColorStop(0.5, `rgba(255,255,255,${a * 0.45})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    };
    blob(32, 32, 30, 0.5);
    blob(24, 27, 17, 0.32);
    blob(40, 36, 18, 0.3);
    blob(33, 43, 14, 0.24);
  }
  return new CanvasTexture(c);
}

/**
 * Draws the smoke pool as one instanced mesh of camera-facing quads and the skid buffer as one mesh.
 * Two draw calls in total. Buffers are created once and reused; skid data is re-uploaded only when it changed.
 */
export class EffectsView {
  private readonly smokeMesh: InstancedMesh;
  private readonly skidMesh: Mesh;
  private readonly skidAttr: BufferAttribute;
  private readonly dummy = new Object3D();
  private readonly fade: Float32Array;
  private readonly spin = new Quaternion();
  private readonly zAxis = new Vector3(0, 0, 1);
  private skidVersion = -1;

  constructor(
    scene: Scene,
    private readonly fx: Effects,
  ) {
    const max = fx.smoke.max;
    const geo2 = new PlaneGeometry(1, 1);
    this.fade = new Float32Array(max);
    geo2.setAttribute('aFade', new InstancedBufferAttribute(this.fade, 1).setUsage(DynamicDrawUsage));
    const smokeMat = new MeshBasicMaterial({ map: puffTexture(), transparent: true, depthWrite: false, opacity: 0.8, color: 0xdcdcdc });
    // each puff fades out on its own instead of shrinking away, so the plume thins out smoothly
    smokeMat.onBeforeCompile = (sh) => {
      sh.vertexShader = 'attribute float aFade;\nvarying float vFade;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
      sh.fragmentShader = 'varying float vFade;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vFade;');
    };
    this.smokeMesh = new InstancedMesh(geo2, smokeMat, max);
    this.smokeMesh.frustumCulled = false;
    scene.add(this.smokeMesh);

    const quads = fx.skid.maxQuads;
    const geo = new BufferGeometry();
    this.skidAttr = new BufferAttribute(fx.skid.positions, 3);
    this.skidAttr.setUsage(DynamicDrawUsage);
    geo.setAttribute('position', this.skidAttr);
    const index = skidIndices(quads);
    geo.setIndex(new BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    this.skidMesh = new Mesh(geo, new MeshBasicMaterial({ color: 0x050607, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.skidMesh.frustumCulled = false;
    scene.add(this.skidMesh);
  }

  /** Hide smoke and skid marks without clearing them, for example while the main menu is shown. */
  private suspended = false;

  setSuspended(on: boolean): void {
    this.suspended = on;
    if (on) {
      this.smokeMesh.visible = false;
      this.skidMesh.visible = false;
    }
  }

  update(camera: PerspectiveCamera): void {
    const on = this.fx.enabled && !this.suspended;
    this.smokeMesh.visible = on;
    this.skidMesh.visible = on;
    if (!on) return;

    const sm = this.fx.smoke;
    const d = this.dummy;
    for (let i = 0; i < sm.max; i++) {
      if (sm.life[i] <= 0) {
        d.scale.set(0, 0, 0);
        this.fade[i] = 0;
      } else {
        const t = sm.age[i] / sm.life[i];
        const s = sm.size[i] * (0.7 + t * 1.5);
        d.position.set(sm.x[i], sm.y[i], sm.z[i]);
        d.quaternion.copy(camera.quaternion).multiply(this.spin.setFromAxisAngle(this.zAxis, sm.rot[i]));
        d.scale.set(s, s, s);
        this.fade[i] = Math.min(1, t / 0.12) * (1 - t) * (1 - t);
      }
      d.updateMatrix();
      this.smokeMesh.setMatrixAt(i, d.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    (this.smokeMesh.geometry.getAttribute('aFade') as InstancedBufferAttribute).needsUpdate = true;

    const sk = this.fx.skid;
    if (sk.version !== this.skidVersion) {
      this.skidVersion = sk.version;
      this.skidAttr.needsUpdate = true;
      this.skidMesh.geometry.setDrawRange(0, sk.count * 6);
    }
  }
}
