import { Box3, Color, DoubleSide, Group, Mesh, type BufferAttribute, type Material, type MeshStandardMaterial, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { QualityTier } from '../quality';

/**
 * The GT-R R35 visual model (GLB, optimised copies of the supplied file). Three variants exist, one per graphics tier; they differ only in
 * texture size, which is the same limit as QualityTier.textureMaxSize, so the existing tier selects the file and there is no second setting.
 * Model space (kept inside the file): forward -X, up +Y, left +Z, metres, tyre bottoms at y = -0.68. The wrapper below turns it into
 * game space: forward +Z, up +Y, ground y = 0.
 */
const VARIANTS = [1024, 512, 256] as const;
export const GTR_BASE_URL = '/assets/vehicles/gtr-r35-optimized-';

/** File for a tier: the largest variant whose textures fit the tier's texture limit (Low 256, Medium 512, High 1024). */
export function gtrUrlFor(tier: Pick<QualityTier, 'textureMaxSize'>): string {
  const size = VARIANTS.find((v) => v <= tier.textureMaxSize) ?? VARIANTS[VARIANTS.length - 1];
  return `${GTR_BASE_URL}${size}.glb`;
}

/** Visual transform from the file's axes to the game's: turn +90 degrees about Y (-X becomes +Z), raise by 0.68 (tyres onto y = 0). */
export const GTR_YAW = Math.PI / 2;
export const GTR_LIFT = 0.68;
/** Rolling radius of the tyres in metres (wheel centre height above the ground), used to turn speed into wheel angle. */
export const GTR_TYRE_RADIUS = 0.38;

/** Tail-light glow: dim while driving, bright when the brake is applied. Head lights stay on one level. */
const TAIL_STRIP = { off: 0.3, on: 1.6 };
const TAIL_LENS = { off: 0.4, on: 2.4 };
const TAIL_COVER = { off: 0.04, on: 0.75 }; // red wash on the lamp cover, so braking reads as the whole lamp lighting up
const HEAD_GLOW = 0.9;

type Std = MeshStandardMaterial;
const std = (m: Material | undefined): Std | undefined => (m && (m as Std).isMeshStandardMaterial ? (m as Std) : undefined);

export class GtrModel {
  /** Add this to the car group. It already carries the axis transform. */
  readonly root = new Group();
  /** Front-left and front-right steer pivots. Rotate about local Y to steer (same sign convention as the placeholder's front wheels). */
  readonly steerPivots: Object3D[];
  private readonly paint: Material[];
  /** The four wheels' roll pivots: FL, FR, RL, RR. Rotate about local Z (the axle) to roll. */
  private readonly rollPivots: Object3D[];
  private readonly tailStrip: Std | undefined;
  private readonly tailLens: Std | undefined;
  private readonly tailCover: Std | undefined;
  private braking = false;
  private lit = false; // tail glow applied at least once

  constructor(readonly url: string, scene: Object3D) {
    this.root.name = 'GTR_R35';
    this.root.rotation.y = GTR_YAW;
    this.root.position.y = GTR_LIFT;
    this.root.add(scene);
    const need = (name: string): Object3D => {
      const o = scene.getObjectByName(name);
      if (!o) throw new Error(`GT-R model ${url}: node "${name}" is missing`);
      return o;
    };
    this.steerPivots = [need('Wheel_FL_SteerPivot'), need('Wheel_FR_SteerPivot')];
    this.rollPivots = ['Wheel_FL_RollPivot', 'Wheel_FR_RollPivot', 'Wheel_RL_RollPivot', 'Wheel_RR_RollPivot'].map(need);
    this.paint = [];
    const seen = new Map<string, Std>();
    scene.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      const mat = m.material as Material;
      m.castShadow = !mat.transparent; // same as the placeholder: the body and wheels cast sun shadows (when the tier has them)
      if (mat.name === 'CarPaint' && !this.paint.includes(mat)) this.paint.push(mat);
      const sm = std(mat);
      if (sm) seen.set(sm.name, sm);
      if (/^Wheel_(FL|FR|RL|RR)$/.test(m.name)) recolourWheel(m);
    });
    for (const sm of seen.values()) tuneMaterial(sm);
    this.tailStrip = seen.get('Light_Tail');
    this.tailLens = seen.get('Red_Light');
    this.tailCover = seen.get('Glass.001');
    this.setBrake(false);
    if (this.paint.length === 0) throw new Error(`GT-R model ${url}: the CarPaint material is missing`);
  }

  /** Garage paint: the one shared CarPaint material. */
  setPaint(hex: number): void {
    const c = new Color(hex);
    for (const m of this.paint) (m as Material & { color: Color }).color.copy(c);
  }

  /** Roll all four wheels to this angle (radians, positive = car moving forward). Calipers are not on the roll pivots, so they stay still. */
  setWheelRoll(angle: number): void {
    for (const p of this.rollPivots) p.rotation.z = angle;
  }

  /** Brake lights on or off. Only the two tail-light materials change, and only when the state flips. */
  setBrake(on: boolean): void {
    if (this.lit && on === this.braking) return;
    this.lit = true;
    this.braking = on;
    if (this.tailStrip) this.tailStrip.emissiveIntensity = on ? TAIL_STRIP.on : TAIL_STRIP.off;
    if (this.tailLens) this.tailLens.emissiveIntensity = on ? TAIL_LENS.on : TAIL_LENS.off;
    if (this.tailCover) this.tailCover.emissiveIntensity = on ? TAIL_COVER.on : TAIL_COVER.off;
  }

  get brakeOn(): boolean {
    return this.braking;
  }

  /** Ground contact check: lowest point of the model in the car group's space (y of the tyre bottoms; 0 when aligned). */
  lowestY(): number {
    this.root.updateWorldMatrix(true, true);
    return new Box3().setFromObject(this.root).min.y;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        for (const v of Object.values(mat)) if (v && typeof (v as { dispose?: unknown }).dispose === 'function' && (v as { isTexture?: boolean }).isTexture) (v as { dispose(): void }).dispose();
        mat.dispose();
      }
    });
  }
}

/**
 * Wheel colours live in vertex colours (one mesh per wheel, so editing them duplicates nothing). Make the tyres a deep dark rubber and lift the
 * rim parts to a clear silver. Red caliper vertices (their own meshes) are left alone.
 */
function recolourWheel(mesh: Mesh): void {
  const a = mesh.geometry.getAttribute('color') as BufferAttribute | undefined;
  if (!a) return;
  for (let i = 0; i < a.count; i++) {
    const r = a.getX(i);
    const g = a.getY(i);
    const b = a.getZ(i);
    const lum = (r + g + b) / 3;
    if (lum < 0.12) a.setXYZ(i, 0.028, 0.028, 0.03); // tyre rubber
    else a.setXYZ(i, Math.min(1, r * 3), Math.min(1, g * 3), Math.min(1, b * 3.1)); // rim: silver with a faint cool tint
  }
  a.needsUpdate = true;
}

/**
 * The supplied materials assume an environment map the game does not have, so mirror-like and metallic parts render black. Without adding an
 * environment system, bring them to a lit look, make the glass see-through, and give the lights their roles. Each material is edited once.
 */
function tuneMaterial(m: Std): void {
  switch (m.name) {
    case 'CarPaint':
      m.metalness = 0.2;
      m.roughness = 0.3;
      break;
    case 'Glass':
      m.opacity = 0.5;
      m.color.set(0x0a0e14);
      m.metalness = 0;
      m.roughness = 0.08;
      glassState(m);
      break;
    case 'Glass.001': // tail-light cover: tinted so the red lamps show through
      m.opacity = 0.55;
      m.color.set(0x2a0608);
      m.emissive.set(0xff0a0a);
      m.emissiveIntensity = TAIL_COVER.off;
      m.metalness = 0;
      m.roughness = 0.1;
      glassState(m);
      break;
    case 'Mirror':
      m.color.set(0x8c939c);
      m.metalness = 0.2;
      m.roughness = 0.2;
      break;
    case 'Metal.001':
    case 'Reflective_Plastic':
    case 'Plate':
      m.metalness = Math.min(m.metalness, 0.2);
      m.roughness = Math.max(m.roughness, 0.3);
      break;
    case 'Light': // head lights: clean white
      m.emissive.set(0xffffff);
      m.emissiveIntensity = HEAD_GLOW;
      break;
    case 'Light_Tail': // was white-emissive: make it red (brightened by braking)
      m.color.set(0x3a0606);
      m.emissive.set(0xff1408);
      m.emissiveIntensity = TAIL_STRIP.off;
      break;
    case 'Red_Light':
      m.emissiveIntensity = TAIL_LENS.off;
      break;
    default:
  }
}

/** Glass must not write depth (no holes through it, no artefacts on the interior behind it) and is drawn in one pass. */
function glassState(m: Std): void {
  m.transparent = true;
  m.depthWrite = false;
  m.side = DoubleSide;
  m.forceSinglePass = true;
}

/** Load and validate one variant. Rejects (never resolves half-built) on a network, parsing or structure problem. */
export async function loadGtr(url: string): Promise<GtrModel> {
  const gltf = await new GLTFLoader().loadAsync(url);
  return new GtrModel(url, gltf.scene);
}
