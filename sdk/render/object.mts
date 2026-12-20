import { vec, type Vector3 } from "../game.mts";
import { box, texturedBox, type Mesh } from "./geometry.mts";
import { blockColor } from "./world.mts";

export interface BoxOptions {
  position?: Vector3;
  size?: Vector3;
  rotation?: Vector3;
  /** RGB or a namespaced block identifier. */
  material?: number | `${string}:${string}`;
}

export interface SceneMesh extends Mesh {
  position: Vector3;
  rotation: { x: number; y: number; z: number };
  visible: boolean;
}

export function instance(mesh: Mesh): SceneMesh {
  return {
    ...mesh,
    position: mesh.position ?? vec.of(0, 0, 0),
    rotation: { ...(mesh.rotation ?? vec.of(0, 0, 0)) },
    visible: true,
  };
}

export function createBox({
  size = vec.of(1, 1, 1),
  position = vec.of(0, 0, 0),
  material = 0xffffff,
  rotation,
}: BoxOptions) {
  if (![size.x, size.y, size.z].every((n) => Number.isFinite(n) && n > 0))
    throw RangeError("Expected positive box dimensions");
  const shape = box(position, size, typeof material === "string" ? blockColor(material) : material);
  shape.rotation = rotation;
  return typeof material === "string" ? texturedBox(shape, (face) => ({ block: material, face })) : shape;
}
