import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
} from 'three';
import type { Effects } from '../game/effects';

function puffTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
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
  private skidVersion = -1;

  constructor(
    scene: Scene,
    private readonly fx: Effects,
  ) {
    const max = fx.smoke.max;
    this.smokeMesh = new InstancedMesh(
      new PlaneGeometry(1, 1),
      new MeshBasicMaterial({ map: puffTexture(), transparent: true, depthWrite: false, opacity: 0.55, color: 0xe0e0e0 }),
      max,
    );
    this.smokeMesh.frustumCulled = false;
    scene.add(this.smokeMesh);

    const quads = fx.skid.maxQuads;
    const geo = new BufferGeometry();
    this.skidAttr = new BufferAttribute(fx.skid.positions, 3);
    this.skidAttr.setUsage(DynamicDrawUsage);
    geo.setAttribute('position', this.skidAttr);
    const index = new Uint16Array(quads * 6);
    for (let q = 0; q < quads; q++) {
      const v = q * 4;
      index.set([v, v + 1, v + 2, v, v + 2, v + 3], q * 6);
    }
    geo.setIndex(new BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    this.skidMesh = new Mesh(geo, new MeshBasicMaterial({ color: 0x0a0a0a, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    this.skidMesh.frustumCulled = false;
    scene.add(this.skidMesh);
  }

  update(camera: PerspectiveCamera): void {
    const on = this.fx.enabled;
    this.smokeMesh.visible = on;
    this.skidMesh.visible = on;
    if (!on) return;

    const sm = this.fx.smoke;
    const d = this.dummy;
    for (let i = 0; i < sm.max; i++) {
      if (sm.life[i] <= 0) {
        d.scale.set(0, 0, 0);
      } else {
        const t = sm.age[i] / sm.life[i];
        const s = sm.size[i] * (0.6 + t * 1.6) * (1 - t * t);
        d.position.set(sm.x[i], sm.y[i], sm.z[i]);
        d.quaternion.copy(camera.quaternion);
        d.scale.set(s, s, s);
      }
      d.updateMatrix();
      this.smokeMesh.setMatrixAt(i, d.matrix);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;

    const sk = this.fx.skid;
    if (sk.version !== this.skidVersion) {
      this.skidVersion = sk.version;
      this.skidAttr.needsUpdate = true;
      this.skidMesh.geometry.setDrawRange(0, sk.count * 6);
    }
  }
}
