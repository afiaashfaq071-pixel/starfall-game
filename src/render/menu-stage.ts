import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, PointLight, TorusGeometry, type Scene } from 'three';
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
export const MENU_CAMERA = { x: 9.4, y: 3.0, z: -11.2, lookY: 0.6, fov: 34 } as const;

export class MenuStage {
  private readonly group = new Group();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly rim: PointLight | null;

  constructor(
    private readonly scene: Scene,
    tier: TierName,
  ) {
    const track = <T extends { dispose(): void }>(o: T): T => {
      this.disposables.push(o);
      return o;
    };

    const floorMat = track(new MeshLambertMaterial({ color: 0x070708 }));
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

    if (tier === 'low') {
      this.rim = null;
    } else {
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
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
