import { DirectionalLight, Group, type PointLight, type Scene } from 'three';
import type { TierName } from '../quality';
import type { LightingConfig, SkyFogConfig } from '../maps/types';
import { ROOM, buildShowroom, roomOf } from './showroom';

/**
 * Main-menu showroom: a complete GRIPLINE showroom room (see showroom.ts) around a circular display platform.
 * The car on it is the temporary placeholder car (CarView), which is the only car model that exists until the GT-R milestone.
 * Everything here is created when the menu opens and disposed when it closes, so nothing stays in memory during driving.
 */
export const MENU_ENV: { sky: SkyFogConfig; lighting: LightingConfig } = {
  sky: { skyColor: 0x050506, fogColor: 0x050506, fogNear: 70, fogFar: 160 }, // the room is closed: no visible fog
  lighting: {
    ambient: { color: 0xb4bac4, intensity: 0.95 },
    sun: { color: 0xffffff, intensity: 1.5, position: [-5, 7, 6] },
    provisional: false,
  },
};

/**
 * The one front key light of the garage: white, in front of the car and a little above it, so the hood, grille and front bumper
 * (and dark paints) are readable. It turns with the car, so it always lights the nose. A directional light, so it is cheap on every
 * tier, and it casts no shadow. Kept moderate so white paint does not overexpose.
 */
export const FRONT_LIGHT = { intensity: 0.75, color: 0xffffff, distance: 5, height: 2.4, aimY: 0.5 } as const;

/** Camera framing for the 3/4 showroom view (metres). */
export const MENU_CAMERA = { x: 7.9, y: 2.6, z: -9.4, lookY: 0.55, fov: 34 } as const;

/** Rotation that makes the room's +z axis point from the menu camera towards the car, so the back wall faces the camera. */
/** Turned a little so the camera sees the back wall and the right wall meeting in a corner, as a real room, not one flat wall. */
const ROOM_YAW = Math.atan2(-MENU_CAMERA.x, -MENU_CAMERA.z) - 0.42;

export class MenuStage {
  private readonly group = new Group();
  private readonly disposables: Array<{ dispose(): void }> = [];
  private readonly lights: PointLight[];
  private readonly accent: PointLight | null;
  private readonly overhead: Group;
  private readonly front: DirectionalLight;
  private readonly markDisposed: () => void;

  constructor(
    private readonly scene: Scene,
    tier: TierName,
  ) {
    const track = <T extends { dispose(): void }>(o: T): T => {
      this.disposables.push(o);
      return o;
    };
    const parts = buildShowroom(tier, track);
    roomOf(parts).rotation.y = ROOM_YAW;
    this.accent = parts.rim;
    this.overhead = parts.overhead;
    this.markDisposed = parts.markDisposed;
    this.lights = [parts.rim, parts.fill, parts.top].filter((l): l is PointLight => l !== null);
    this.group.add(parts.group);
    this.front = new DirectionalLight(FRONT_LIGHT.color, FRONT_LIGHT.intensity);
    this.front.castShadow = false;
    this.front.target.position.set(0, FRONT_LIGHT.aimY + 0.16, 0);
    this.group.add(this.front, this.front.target);
    this.setFrontYaw(0);
    this.group.position.y = -0.16; // the car's wheels (y=0 origin) rest on the platform top
    scene.add(this.group);
  }

  /** Turn the front key light with the car (car heading in radians). */
  setFrontYaw(yaw: number): void {
    this.front.position.set(Math.sin(yaw) * FRONT_LIGHT.distance, FRONT_LIGHT.height + 0.16, Math.cos(yaw) * FRONT_LIGHT.distance);
  }

  /** The garage front light, for tests. */
  get frontLight(): DirectionalLight {
    return this.front;
  }

  get hasRimLight(): boolean {
    return this.accent !== null;
  }

  /** Number of real-time point lights in the showroom (0 on Low, 2 on Medium, 3 on High). */
  get pointLightCount(): number {
    return this.lights.length;
  }

  /** The ceiling is only drawn while the camera is below it; tilting the view up looks into the room from above. */
  setCameraHeight(y: number): void {
    this.overhead.visible = y < ROOM.ceiling - 0.2;
  }

  dispose(): void {
    this.markDisposed();
    this.scene.remove(this.group);
    for (const l of this.lights) l.dispose();
    this.front.dispose();
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
