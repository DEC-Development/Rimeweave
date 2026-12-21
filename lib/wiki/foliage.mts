import * as T from "three";
import type { VoxelWorld } from "../../simulator/index.mts";

/** Decorative grass is attached to ground cells and never intercepts a pick or collision. */
export function foliage(material: (tile: string) => T.Material) {
  const root = new T.Group();
  const plane = new T.PlaneGeometry(1, 1);
  const tiles = ["grass_3", "grass_5", "dandelion_white", "dandelion_yellow", "rose"];
  const batches = tiles.map((name) => new T.InstancedMesh(plane, material(name), 800));
  for (const batch of batches) {
    batch.receiveShadow = true;
    root.add(batch);
  }
  function update(world: VoxelWorld) {
    for (const batch of batches) batch.count = 0;
    const transform = new T.Object3D();
    for (const { x, y, z, id } of world.blocks()) {
      if (
        id !== "minecraft:grass_block" ||
        world.getBlock(x, y + 1, z) !== "minecraft:air" ||
        Math.hypot(x + 0.5, z + 0.5) < 2.2
      )
        continue;
      const seed = Math.abs(Math.imul(x + 31, 29311) ^ Math.imul(z + 23, 10789));
      if (seed % 10 > 3) continue;
      const mesh = batches[seed % 7 < 5 ? seed % 2 : 2 + (seed % 3)];
      const scale = 0.52 + (seed % 23) / 68;
      transform.position.set(
        x + 0.32 + (seed % 13) / 32,
        y + 1 + scale * 0.5 - 0.01,
        z + 0.33 + (seed % 11) / 30,
      );
      transform.scale.setScalar(scale);
      for (let i = 0; i < 2; i++) {
        transform.rotation.y = (seed % 61) * 0.1 + (i * Math.PI) / 2;
        transform.updateMatrix();
        if (mesh.count < mesh.instanceMatrix.count)
          mesh.setMatrixAt(mesh.count++, transform.matrix);
      }
    }
    for (const batch of batches) {
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
    }
  }
  return { root, update };
}
