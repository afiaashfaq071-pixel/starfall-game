import { BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, PointLight, SRGBColorSpace, TorusGeometry, type Scene } from 'three';
import type { TierName } from '../quality';
import type { LightingConfig, SkyFogConfig } from '../maps/types';

/**
 * Main-menu showroom: a dark platform with a thin red ring on a black floor, lit by the renderer's key light
 * plus (on Medium and High) a faint red rim light. The car on it is the temporary placeholder car (CarView),
 * which is the only car model that exists until the garage milestone.
 * Everything here is created when the menu opens and disposed when it closes, so nothing stays in memory during driving.
 */
export const MENU_ENV: { sky: SkyFogConfig; lighting: LightingConfig } = {
  sky: { skyColor: 0x050506, fogColor: 0x050506, fogNear: 22, fogFar: 60 },
  lighting: {
    ambient: { color: 0xa7aeb8, intensity: 0.85 },
    sun: { color: 0xffffff, intensity: 1.7, position: [-5, 7, 6] },
    provisional: false,
  },
};

/** Camera framing for the 3/4 showroom view (metres). */
export const MENU_CAMERA = { x: 7.9, y: 2.6, z: -9.4, lookY: 0.55, fov: 34 } as const;

export class MenuStage {
  private readonly group = new Group();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly rim: PointLight | null;
  private readonly fill: PointLight | null;

  constructor(
    private readonly scene: Scene,
    tier: TierName,
  ) {
    const track = <T extends { dispose(): void }>(o: T): T => {
      this.disposables.push(o);
      return o;
    };

    const floorMat = track(new MeshLambertMaterial({ color: 0x08090b }));
    const floor = new Mesh(track(new PlaneGeometry(120, 120)), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    const platMat = track(new MeshLambertMaterial({ color: 0x17181c }));
    const plat = new Mesh(track(new CylinderGeometry(4.2, 4.4, 0.16, 48)), platMat);
    plat.position.y = 0.08 - 0.001; // top face at y = 0.159; the car's tyres sit slightly into it, hidden
    plat.receiveShadow = true;
    this.group.add(plat);

    const ring = new Mesh(track(new TorusGeometry(4.0, 0.03, 6, 64)), track(new MeshBasicMaterial({ color: 0xc4161c })));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.17;
    this.group.add(ring);

    // Subtle floor markings: two long lane edges and a short dashed centre line, dark grey on the black floor (hidden under the platform where they cross it).
    const markMat = track(new MeshBasicMaterial({ color: 0x2a2d33 }));
    const edgeGeo = track(new BoxGeometry(70, 0.01, 0.09));
    for (const z of [-9.5, 9.5]) {
      const m = new Mesh(edgeGeo, markMat);
      m.position.set(0, 0.006, z);
      this.group.add(m);
    }
    if (tier !== 'low') {
      const dashGeo = track(new BoxGeometry(2.2, 0.01, 0.07));
      for (let i = -6; i <= 6; i++) {
        if (Math.abs(i * 4.4) < 6.4) continue; // keep the dashes off the platform
        const d = new Mesh(dashGeo, markMat);
        d.position.set(i * 4.4, 0.006, 0);
        this.group.add(d);
      }
    }

    // Soft light pool under the car: one small generated radial texture on a single plane (no shadow map, no reflection).
    if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const g = c.getContext('2d');
      if (g) {
        const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62);
        grad.addColorStop(0, 'rgba(210,222,240,0.5)');
        grad.addColorStop(0.45, 'rgba(170,185,210,0.2)');
        grad.addColorStop(1, 'rgba(120,130,150,0)');
        g.fillStyle = grad;
        g.fillRect(0, 0, 128, 128);
        const tex = track(new CanvasTexture(c));
        tex.colorSpace = SRGBColorSpace;
        const pool = new Mesh(track(new PlaneGeometry(8.4, 8.4)), track(new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
        pool.rotation.x = -Math.PI / 2;
        pool.position.y = 0.162; // just above the platform top (0.159)
        this.group.add(pool);
      }
    }

    // Backdrop wall behind the car (seen from the fixed camera), with slim silver panels and one thin red line.
    // Seven simple boxes in total, no textures.
    const wall = new Group();
    const wallMat = track(new MeshLambertMaterial({ color: 0x0d0e11 }));
    const panelMat = track(new MeshLambertMaterial({ color: 0x24272d }));
    const lineMat = track(new MeshBasicMaterial({ color: 0xc4161c }));
    const panelGeo = track(new BoxGeometry(1.6, 3.4, 0.12));
    wall.add(new Mesh(track(new BoxGeometry(30, 8, 0.3)), wallMat));
    for (const x of [-9, -4.5, 0, 4.5, 9]) {
      const p = new Mesh(panelGeo, panelMat);
      p.position.set(x, -0.5, 0.2);
      wall.add(p);
    }
    const line = new Mesh(track(new BoxGeometry(30, 0.07, 0.05)), lineMat);
    line.position.set(0, -2.2, 0.2);
    wall.add(line);
    // Restrained emissive strips (unlit materials: no lights needed): cool white above, a dim white one under the red line.
    const whiteMat = track(new MeshBasicMaterial({ color: 0xdfe8f5 }));
    const dimMat = track(new MeshBasicMaterial({ color: 0x6f7a8a }));
    const stripGeo = track(new BoxGeometry(30, 0.05, 0.05));
    const top = new Mesh(stripGeo, whiteMat);
    top.position.set(0, 2.1, 0.2);
    wall.add(top);
    const low = new Mesh(stripGeo, dimMat);
    low.position.set(0, -2.5, 0.2);
    wall.add(low);
    // Camera looks from (+x, -z) toward the origin, so the wall sits on the opposite side, facing the camera.
    wall.position.set(-6.4, 3.6, 7.7);
    wall.rotation.y = Math.atan2(0.644, -0.767);
    this.group.add(wall);

    if (tier === 'low') {
      this.rim = null;
      this.fill = null;
    } else {
      this.fill = new PointLight(0xcfe0ff, 7, 16, 2); // cool-white fill from the camera side, against the red rim
      this.fill.position.set(5, 2.4, -4.5);
      this.group.add(this.fill);
      this.rim = new PointLight(0xc4161c, 14, 14, 2);
      this.rim.position.set(-3.2, 1.4, -3.2);
      this.group.add(this.rim);
    }
    this.group.position.y = -0.16; // the car's wheels (y=0 origin) rest on the platform top
    scene.add(this.group);
  }

  get hasRimLight(): boolean {
    return this.rim !== null;
  }

  dispose(): void {
    this.scene.remove(this.group);
    this.rim?.dispose();
    this.fill?.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
