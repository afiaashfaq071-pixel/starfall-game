import { BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Mesh, MeshLambertMaterial } from 'three';
import { buildBoxes, type BoxPart } from './box-mesh';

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

/** Forward is +z. Tail lights, a spoiler and a lighter cabin make the car readable from behind and from the side. */
const PARTS: BoxPart[] = [
  { c: [0, 0.55, 0], s: [1.8, 0.5, 4.2], rgb: BODY },
  { c: [0, 1.05, -0.3], s: [1.5, 0.5, 1.9], rgb: GLASS },
  { c: [0, 1.33, -0.3], s: [1.56, 0.07, 1.96], rgb: ROOF },
  { c: [0, 1.0, -1.95], s: [1.7, 0.07, 0.38], rgb: DARK },
  { c: [-0.72, 0.9, -1.95], s: [0.07, 0.3, 0.2], rgb: DARK },
  { c: [0.72, 0.9, -1.95], s: [0.07, 0.3, 0.2], rgb: DARK },
  { c: [-0.62, 0.62, -2.11], s: [0.42, 0.16, 0.05], rgb: TAIL },
  { c: [0.62, 0.62, -2.11], s: [0.42, 0.16, 0.05], rgb: TAIL },
  { c: [-0.62, 0.62, 2.11], s: [0.42, 0.16, 0.05], rgb: HEAD },
  { c: [0.62, 0.62, 2.11], s: [0.42, 0.16, 0.05], rgb: HEAD },
];

/** Placeholder car: one merged body mesh plus four wheels, 5 draw calls. */
export class CarView {
  readonly group = new Group();
  private readonly frontWheels: Group[] = [];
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
    this.group.add(body);

    const tyreMat = new MeshLambertMaterial({ color: 0x0c0d0f });
    const wheelGeo = new CylinderGeometry(0.36, 0.36, 0.3, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const place = (x: number, z: number, front: boolean): void => {
      const pivot = new Group();
      pivot.position.set(x, 0.36, z);
      const wheel = new Mesh(wheelGeo, tyreMat);
      wheel.castShadow = true;
      pivot.add(wheel);
      this.group.add(pivot);
      if (front) this.frontWheels.push(pivot);
    };
    place(0.95, 1.3, true);
    place(-0.95, 1.3, true);
    place(0.95, -1.3, false);
    place(-0.95, -1.3, false);
  }

  /** Repaint the body (and a darker roof). Glass, lights, spoiler and tyres keep their colours. */
  setPaint(hex: number): void {
    const c = new Color(hex);
    const fill = (part: number, k: number): void => {
      for (let v = part * 24; v < part * 24 + 24; v++) this.colourAttr.setXYZ(v, c.r * k, c.g * k, c.b * k);
    };
    fill(0, 1);
    fill(2, 0.8);
    this.colourAttr.needsUpdate = true;
  }

  /** psi: heading; delta: right-positive front wheel angle (heading increases to the left). */
  set(x: number, z: number, psi: number, delta: number): void {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = psi;
    for (const w of this.frontWheels) w.rotation.y = -delta;
  }
}

