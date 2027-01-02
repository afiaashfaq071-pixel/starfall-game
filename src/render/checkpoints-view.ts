import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import type { MurreeProgress } from '../game/murree-checkpoints';
import type { BuildContext } from '../maps/runtime';
import { addOwned } from './map-build';

/** Arches further than this from the camera are hidden (m). */
const SHOW_RADIUS = 900;
const RED = 0xff2a3c;
const GREEN = 0x2cff7a;

/** Half-ring of unit radius in the XY plane (angle 0 to PI), inner radius r0 to outer r1. */
function halfRing(r0: number, r1: number, segs: number, p: number[], idx: number[]): void {
  const base = p.length / 3;
  for (let i = 0; i <= segs; i++) {
    const a = (Math.PI * i) / segs;
    p.push(Math.cos(a) * r0, Math.sin(a) * r0, 0, Math.cos(a) * r1, Math.sin(a) * r1, 0);
  }
  for (let i = 0; i < segs; i++) {
    const o = base + i * 2;
    idx.push(o, o + 1, o + 3, o, o + 3, o + 2);
  }
}

/** One chevron (a V pointing at the road) at angle a: two thin bars meeting at the apex. */
function chevron(a: number, p: number[], idx: number[]): void {
  const pt = (ang: number, r: number): [number, number, number] => [Math.cos(ang) * r, Math.sin(ang) * r, 0];
  const w = 0.07;
  const apexO = pt(a, 0.86);
  const apexI = pt(a, 0.8);
  for (const side of [-1, 1]) {
    const tipO = pt(a + side * w, 0.96);
    const tipI = pt(a + side * w, 0.9);
    const base = p.length / 3;
    p.push(...apexO, ...apexI, ...tipI, ...tipO);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

/**
 * Checkpoint arches: a lit half-ring over the road with a row of chevrons (red before the car has gone through, green after), as in
 * the reference. Two shared materials and two shared geometries serve every arch; they have no collision and only those near the
 * camera are shown. The finish line is the same arch, red while locked and green once unlocked.
 */
export function buildCheckpointArches(ctx: BuildContext, progress: MurreeProgress): { update(dt: number, cx: number, cz: number): void } {
  const rp: number[] = [];
  const ri: number[] = [];
  halfRing(1.0, 1.05, 48, rp, ri);
  halfRing(0.74, 0.76, 48, rp, ri);
  const ring = new BufferGeometry();
  ring.setAttribute('position', new Float32BufferAttribute(rp, 3));
  ring.setIndex(ri);
  const cp: number[] = [];
  const ci: number[] = [];
  const n = 13;
  for (let k = 0; k < n; k++) chevron((Math.PI * (k + 0.5)) / n, cp, ci);
  const chev = new BufferGeometry();
  chev.setAttribute('position', new Float32BufferAttribute(cp, 3));
  chev.setIndex(ci);
  const ringMat = new MeshBasicMaterial({ color: 0xf2f6fa, side: DoubleSide, toneMapped: false });
  const red = new MeshBasicMaterial({ color: RED, side: DoubleSide, toneMapped: false });
  const green = new MeshBasicMaterial({ color: GREEN, side: DoubleSide, toneMapped: false });
  const items = progress.layout.all.map((c) => {
    const r = c.half + 0.6;
    const a = addOwned(ctx, new Mesh(ring, ringMat));
    const b = addOwned(ctx, new Mesh(chev, red));
    for (const m of [a, b]) {
      m.position.set(c.x, c.y, c.z);
      m.rotation.y = c.psi;
      m.scale.set(r, r, r);
      m.visible = false;
      m.frustumCulled = true;
      m.name = `checkpoint-${c.id}`;
    }
    return { c, a, b, done: false };
  });
  let t = 0;
  const refresh = (cx: number, cz: number): void => {
    for (const it of items) {
      // the three finish lines share one spot: draw only the one for the route being driven
      const mine = it.c.kind === 'cp' || it.c.routes[0] === (progress.route ?? 'a');
      const near = mine && Math.hypot(it.c.x - cx, it.c.z - cz) < SHOW_RADIUS;
      it.a.visible = near;
      it.b.visible = near;
      if (!near) continue;
      const done = progress.status(it.c) === 2;
      it.b.material = done ? green : red;
      it.done = done;
    }
  };
  refresh(1e9, 1e9);
  return {
    update(dt, cx, cz) {
      t -= dt;
      if (t > 0) return;
      t = 0.15;
      refresh(cx, cz);
    },
  };
}
