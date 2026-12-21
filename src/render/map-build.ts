import { BufferGeometry, InstancedMesh, Material, Object3D, Texture } from 'three';
import type { BuildContext } from '../maps/runtime';

/**
 * Add a node (and its children) to the map and register every geometry, material, texture and
 * instance buffer in it as map-owned, so unloading the map frees them. Resources already registered
 * (for example a material shared by two meshes) are disposed once.
 */
export function addOwned<T extends Object3D>(ctx: BuildContext, node: T): T {
  ctx.add(node);
  node.traverse((o) => {
    const holder = o as Object3D & { geometry?: unknown; material?: unknown };
    if (holder.geometry instanceof BufferGeometry) ctx.resources.own(holder.geometry);
    const mats = Array.isArray(holder.material) ? holder.material : [holder.material];
    for (const m of mats) {
      if (!(m instanceof Material)) continue;
      ctx.resources.own(m);
      for (const v of Object.values(m)) if (v instanceof Texture) ctx.resources.own(v);
    }
    if (o instanceof InstancedMesh) ctx.resources.own(o); // frees the instance matrix buffer
  });
  return node;
}
