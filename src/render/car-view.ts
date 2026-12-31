import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Matrix4, Mesh, MeshLambertMaterial, Object3D, Vector3 } from 'three';
import { buildBoxes, type BoxPart } from './box-mesh';
import type { GtrModel } from './gtr-model';

type V3 = readonly [number, number, number];

function rgb(hex: number): V3 {
  const c = new Color(hex); // converts the sRGB hex into the renderer's working colour space
  return [c.r, c.g, c.b];
}

const BODY = rgb(0xe0472f);
const ROOF = rgb(0xb53a28);
const GLASS = rgb(0x9db4c9);
const DARK = rgb(0x1b1e23);
const TAIL = rgb(0xff2a2a);
const HEAD = rgb(0xfff2c0);

const SKIRT = rgb(0x121418);

/**
 * Forward is +z. A low coupe built from boxes: body, stepped cabin with glass, hood and rear deck (painted), splitter, diffuser,
 * side skirts, mirrors, grille, lights and a wing. Parts 0 and 2 are the painted body and roof; PAINTED lists every painted part.
 */
const PARTS: BoxPart[] = [
  { c: [0, 0.5, 0], s: [1.86, 0.44, 4.3], rgb: BODY }, // 0 body (painted)
  { c: [0, 1.02, -0.45], s: [1.5, 0.5, 1.7], rgb: GLASS }, // 1 cabin glass
  { c: [0, 1.29, -0.45], s: [1.54, 0.07, 1.6], rgb: ROOF }, // 2 roof (painted, darker)
  { c: [0, 1.12, -2.02], s: [1.7, 0.07, 0.38], rgb: DARK }, // 3 wing
  { c: [-0.72, 0.94, -2.02], s: [0.07, 0.3, 0.2], rgb: DARK }, // 4 wing stand
  { c: [0.72, 0.94, -2.02], s: [0.07, 0.3, 0.2], rgb: DARK }, // 5 wing stand
  { c: [-0.62, 0.62, -2.17], s: [0.5, 0.14, 0.05], rgb: TAIL }, // 6 tail light
  { c: [0.62, 0.62, -2.17], s: [0.5, 0.14, 0.05], rgb: TAIL }, // 7 tail light
  { c: [-0.66, 0.62, 2.17], s: [0.46, 0.12, 0.05], rgb: HEAD }, // 8 headlight
  { c: [0.66, 0.62, 2.17], s: [0.46, 0.12, 0.05], rgb: HEAD }, // 9 headlight
  { c: [0, 0.82, 1.35], s: [1.74, 0.12, 1.5], rgb: BODY }, // 10 hood (painted)
  { c: [0, 0.9, 0.55], s: [1.46, 0.26, 0.55], rgb: GLASS }, // 11 windscreen step
  { c: [0, 0.82, -1.35], s: [1.74, 0.12, 1.2], rgb: BODY }, // 12 rear deck (painted)
  { c: [0, 0.27, 2.15], s: [1.9, 0.08, 0.5], rgb: SKIRT }, // 13 front splitter
  { c: [0, 0.27, -2.15], s: [1.9, 0.1, 0.5], rgb: SKIRT }, // 14 rear diffuser
  { c: [-0.95, 0.3, 0], s: [0.08, 0.14, 2.5], rgb: SKIRT }, // 15 side skirt
  { c: [0.95, 0.3, 0], s: [0.08, 0.14, 2.5], rgb: SKIRT }, // 16 side skirt
  { c: [-0.98, 0.96, 0.5], s: [0.2, 0.1, 0.16], rgb: BODY }, // 17 mirror (painted)
  { c: [0.98, 0.96, 0.5], s: [0.2, 0.1, 0.16], rgb: BODY }, // 18 mirror (painted)
  { c: [0, 0.5, 2.18], s: [0.9, 0.16, 0.04], rgb: SKIRT }, // 19 grille
];
/** [part index, brightness] of every painted part, so Garage paint changes recolour all of them. */
const PAINTED: ReadonlyArray<readonly [number, number]> = [
  [0, 1],
  [2, 0.8],
  [10, 1],
  [12, 1],
  [17, 0.9],
  [18, 0.9],
];

/**
 * The visual car. It always owns the placeholder (one merged body mesh plus four wheels with silver rims, 9 draw calls). When the GT-R
 * model is attached the placeholder is hidden and the model follows the same set()/setPaint() calls; if the model never loads the
 * placeholder stays on screen, so the game is always drivable. One CarView is shared by the showroom and driving.
 */
/** Visual size of the car while driving. Purely cosmetic: physics, collision size and handling do not read it. */
export const GAMEPLAY_CAR_SCALE = 1.12;

export class CarView {
  readonly group = new Group();
  /** The sprung body: everything except the road. Leans, pitches and bobs (setBody); the wheel nodes are moved back so the tyres stay put. */
  private readonly sus = new Group();
  private readonly placeholder = new Group();
  private readonly wheelNodes: Array<{ node: Object3D; base: Vector3 }> = [];
  private readonly tmpM = new Matrix4();
  private readonly tmpInv = new Matrix4();
  private readonly tmpV = new Vector3();
  private readonly frontWheels: Group[] = [];
  private model: GtrModel | null = null;
  private readonly placeholderWheels: Array<{ node: Object3D; base: Vector3 }> = [];
  private paintHex: number | null = null;
  private paintFinish: { metalness: number; roughness: number } | undefined;
  private rollAngle = 0;
  private scale = GAMEPLAY_CAR_SCALE;
  private readonly colourAttr: BufferAttribute;

  constructor() {
    const data = buildBoxes(PARTS);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(data.positions, 3));
    geo.setAttribute('normal', new BufferAttribute(data.normals, 3));
    this.colourAttr = new BufferAttribute(data.colors, 3);
    geo.setAttribute('color', this.colourAttr);
    geo.setIndex(new BufferAttribute(data.indices, 1));
    const body = new Mesh(geo, new MeshLambertMaterial({ vertexColors: true }));
    body.castShadow = true;
    this.placeholder.add(body);
    this.sus.add(this.placeholder);
    this.group.add(this.sus);
    this.group.scale.setScalar(this.scale);

    const tyreMat = new MeshLambertMaterial({ color: 0x0c0d0f });
    const wheelGeo = new CylinderGeometry(0.37, 0.37, 0.32, 16);
    wheelGeo.rotateZ(Math.PI / 2);
    const rimMat = new MeshLambertMaterial({ color: 0xaeb4bb });
    const rimGeo = new CylinderGeometry(0.24, 0.24, 0.16, 12);
    rimGeo.rotateZ(Math.PI / 2);
    const place = (x: number, z: number, front: boolean): void => {
      const pivot = new Group();
      pivot.position.set(x, 0.37, z);
      const wheel = new Mesh(wheelGeo, tyreMat);
      wheel.castShadow = true;
      pivot.add(wheel);
      const rim = new Mesh(rimGeo, rimMat);
      rim.position.x = Math.sign(x) * 0.09; // sits on the outer face of the tyre
      pivot.add(rim);
      this.placeholder.add(pivot);
      this.placeholderWheels.push({ node: pivot, base: pivot.position.clone() });
      if (front) this.frontWheels.push(pivot);
    };
    place(0.95, 1.3, true);
    place(-0.95, 1.3, true);
    place(0.95, -1.3, false);
    place(-0.95, -1.3, false);
  }

  /** Repaint the body (and a darker roof). Glass, lights, spoiler and tyres keep their colours. */
  setPaint(hex: number, finish?: { metalness: number; roughness: number }): void {
    this.paintHex = hex;
    this.paintFinish = finish;
    this.model?.setPaint(hex, finish);
    const c = new Color(hex);
    const fill = (part: number, k: number): void => {
      for (let v = part * 24; v < part * 24 + 24; v++) this.colourAttr.setXYZ(v, c.r * k, c.g * k, c.b * k);
    };
    for (const [part, k] of PAINTED) fill(part, k);
    this.colourAttr.needsUpdate = true;
  }

  /** psi: heading; delta: right-positive front wheel angle (heading increases to the left). */
  set(x: number, z: number, psi: number, delta: number, y = 0, pitch = 0): void {
    this.group.position.set(x, y, z);
    this.group.rotation.order = 'YXZ';
    this.group.rotation.y = psi;
    this.group.rotation.x = -pitch; // nose up on a climb; 0 on flat maps
    for (const w of this.frontWheels) w.rotation.y = -delta;
    if (this.model) for (const w of this.model.steerPivots) w.rotation.y = -delta; // the GT-R's front wheels steer on their own pivots
  }

  /**
   * Sprung body pose (drawing only): roll about the forward axis, pitch about the side axis (positive = nose down), heave in metres.
   * The wheels do not follow the body: each wheel node is moved by the inverse of the body pose so its tyre stays exactly where it was,
   * on the road. Call after set().
   */
  setBody(roll: number, pitch: number, heave: number): void {
    const sus = this.sus;
    const level = roll === 0 && pitch === 0 && heave === 0;
    sus.position.set(0, heave, 0);
    sus.rotation.set(pitch, 0, roll);
    sus.updateMatrix();
    const nodes = this.model ? this.wheelNodes : this.placeholderWheels;
    for (const w of nodes) w.node.position.copy(w.base);
    if (level) return;
    this.group.updateMatrixWorld(true);
    this.tmpInv.copy(sus.matrix).invert();
    const gInv = this.tmpM.copy(this.group.matrixWorld).invert();
    for (const w of nodes) {
      const parent = w.node.parent;
      if (!parent) continue;
      // where the wheel is now (carried by the body), and where it would be with a level body
      const v = w.node.getWorldPosition(this.tmpV);
      v.applyMatrix4(gInv).applyMatrix4(this.tmpInv).applyMatrix4(this.group.matrixWorld);
      w.node.position.copy(parent.worldToLocal(v));
    }
  }

  /** Uniform visual scale about the ground contact point, so the tyres stay on the road. */
  setScale(s: number): void {
    this.scale = s;
    this.group.scale.setScalar(s);
  }

  get visualScale(): number {
    return this.scale;
  }

  /** Cockpit camera: clear the windscreen tint (GT-R only). */
  setCabinView(on: boolean): void {
    this.model?.setCabinView(on);
  }

  /** Wheel roll angle in radians (GT-R only; the placeholder's wheels do not roll). */
  setRoll(angle: number): void {
    this.rollAngle = angle;
    this.model?.setWheelRoll(angle);
  }

  /** Brake lights (GT-R only). */
  setBrake(on: boolean): void {
    this.model?.setBrake(on);
  }

  /** The attached GT-R model, or null while the placeholder is shown. */
  get gtr(): GtrModel | null {
    return this.model;
  }

  /** Show a loaded GT-R model in place of the placeholder (or in place of the previous variant, which is disposed). */
  showModel(model: GtrModel): void {
    const old = this.model;
    this.model = model;
    this.sus.add(model.root);
    this.placeholder.visible = false;
    this.wheelNodes.length = 0;
    for (const n of [...model.steerPivots, ...model.rearWheelPivots]) this.wheelNodes.push({ node: n, base: n.position.clone() });
    if (this.paintHex !== null) model.setPaint(this.paintHex, this.paintFinish);
    model.setWheelRoll(this.rollAngle);
    model.setBrake(false);
    old?.dispose();
  }
}

