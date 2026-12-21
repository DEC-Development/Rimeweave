import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { VoxelWorld, VoxelBlock } from "./world.mts";
import type { ModelGeometry } from "./geometry.mts";
import { createModel } from "./model.mts";

export type BlockRender = {
  material: T.MeshLambertMaterial;
  geometry?: ModelGeometry;
  caps?: { top: T.MeshLambertMaterial; bottom: T.MeshLambertMaterial };
};
/** Chunk-local instance buffers for repeated blocks. Irregular architecture shares
 * one static mesh per material per chunk. Materials and textures are caller-owned. */
export function createTerrain(world: VoxelWorld, block: (id: string) => BlockRender) {
  const root = new T.Group();
  const cube = new T.BoxGeometry();
  const cache = new Map<string, T.BufferGeometry>();
  const chunks = new Map<string, T.Group>();
  const key = (x: number, z: number) => Math.floor(x / 16) + "," + Math.floor(z / 16);
  function shape(id: string, render: BlockRender) {
    if (!render.geometry || !render.material.map) return cube;
    if (cache.has(id)) return cache.get(id)!;
    const model = createModel(render.geometry, render.material.map);
    const meshes: T.BufferGeometry[] = [];
    model.root.traverse((m) => {
      if (m instanceof T.Mesh)
        meshes.push(m.geometry.clone().applyMatrix4(m.matrixWorld).translate(0, -0.5, 0));
    });
    model.dispose();
    if (!meshes.length) return cube;
    const merged = mergeGeometries(meshes);
    for (const m of meshes) m.dispose();
    cache.set(id, merged);
    return merged;
  }
  function remove(id: string) {
    const group = chunks.get(id);
    if (!group) return;
    group.removeFromParent();
    for (const m of group.children) {
      if (m instanceof T.InstancedMesh) m.dispose();
      else if (m instanceof T.Mesh) m.geometry.dispose();
    }
    chunks.delete(id);
  }
  function rebuild(changed?: { x: number; z: number }) {
    const only = changed && key(changed.x, changed.z);
    if (only) remove(only);
    else for (const k of chunks.keys()) remove(k);
    const groups = new Map<string, Map<string, VoxelBlock[]>>();
    for (const p of world.blocks()) {
      const k = key(p.x, p.z);
      if (only && only !== k) continue;
      const batch = groups.get(k) ?? new Map<string, VoxelBlock[]>();
      const list = batch.get(p.id) ?? [];
      list.push(p);
      batch.set(p.id, list);
      groups.set(k, batch);
    }
    for (const [k, byId] of groups) {
      const group = new T.Group();
      const pool = new Map<T.Material, T.BufferGeometry[]>();
      for (const [id, items] of byId) {
        const render = block(id);
        const geometry = shape(id, render);
        if (items.length < 4 && geometry !== cube) {
          const all = pool.get(render.material) ?? [];
          for (const { x, y, z } of items)
            all.push(geometry.clone().translate(x + 0.5, y + 0.5, z + 0.5));
          pool.set(render.material, all);
          continue;
        }
        const { material: side, caps } = render;
        // BoxGeometry orders faces as +X, -X, +Y, -Y, +Z, -Z.
        const material =
          caps && geometry === cube ? [side, side, caps.top, caps.bottom, side, side] : side;
        const mesh = new T.InstancedMesh(geometry, material, items.length);
        const matrix = new T.Matrix4();
        items.forEach(({ x, y, z }, i) => {
          mesh.setMatrixAt(i, matrix.makeTranslation(x + 0.5, y + 0.5, z + 0.5));
          if (geometry === cube) {
            const n = 0.91 + 0.09 * (0.5 + 0.5 * Math.sin(107 * x + 97 * z + 103 * y));
            mesh.setColorAt(i, new T.Color(n, n, n));
          }
        });
        group.add(mesh);
      }
      for (const [mat, list] of pool) {
        group.add(new T.Mesh(mergeGeometries(list), mat));
        list.forEach((s) => s.dispose());
      }
      for (const mesh of group.children) {
        mesh.receiveShadow = true;
        mesh.castShadow = true;
      }
      root.add(group);
      chunks.set(k, group);
    }
  }
  rebuild();
  return {
    root,
    rebuild,
    dispose() {
      for (const k of chunks.keys()) remove(k);
      cube.dispose();
      cache.forEach((g) => g.dispose());
      root.removeFromParent();
    },
  };
}
