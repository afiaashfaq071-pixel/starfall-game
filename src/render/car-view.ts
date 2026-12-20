import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshLambertMaterial } from 'three';

/** Placeholder car: a body, a cabin and four wheels. Forward is +z in model space. */
export class CarView {
  readonly group = new Group();
  private readonly frontWheels: Group[] = [];

  constructor() {
    const bodyMat = new MeshLambertMaterial({ color: 0xc23b3b });
    const cabinMat = new MeshLambertMaterial({ color: 0x2a2f36 });
    const tyreMat = new MeshLambertMaterial({ color: 0x15171a });

    const body = new Mesh(new BoxGeometry(1.8, 0.6, 4.2), bodyMat);
    body.position.y = 0.6;
    const cabin = new Mesh(new BoxGeometry(1.5, 0.5, 2.0), cabinMat);
    cabin.position.set(0, 1.15, -0.2);
    this.group.add(body, cabin);

    const wheelGeo = new CylinderGeometry(0.34, 0.34, 0.26, 14);
    wheelGeo.rotateZ(Math.PI / 2);
    const place = (x: number, z: number, front: boolean): void => {
      const pivot = new Group();
      pivot.position.set(x, 0.34, z);
      pivot.add(new Mesh(wheelGeo, tyreMat));
      this.group.add(pivot);
      if (front) this.frontWheels.push(pivot);
    };
    place(0.95, 1.3, true);
    place(-0.95, 1.3, true);
    place(0.95, -1.3, false);
    place(-0.95, -1.3, false);
  }

  /** psi: heading; delta: right-positive front wheel angle (heading increases to the left). */
  set(x: number, z: number, psi: number, delta: number): void {
    this.group.position.set(x, 0, z);
    this.group.rotation.y = psi;
    for (const w of this.frontWheels) w.rotation.y = -delta;
  }
}
