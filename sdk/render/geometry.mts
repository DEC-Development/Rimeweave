import type { EntityModel } from "../entity-model.mts";
import { vec, type Vector3 } from "../game.mts";
import type { RenderTarget, FaceMaterial } from "./target.mts";

export interface Vertex extends Vector3 {
  u?: number;
  v?: number;
}
export interface Mesh {
  vertices: readonly Vertex[];
  /** Zero-based vertex indices, three per triangle. Both windings are visible. */
  indices: readonly number[];
  color?: number;
  colors?: readonly number[];
  texture?: RenderTarget;
  /** One native face per triangle. Adjacent triangles of a quad share one identity. */
  materials?: readonly FaceMaterial[];
  position?: Vector3;
  /** Degrees around Y, applied before translation. */
  yaw?: number;
  /** Local Euler angles in degrees, applied in Y, X, Z order. Y includes yaw. */
  rotation?: Vector3;
}
export interface Surface {
  center: Vector3;
  /** Outward normal. Fabric world views also accept tilted and horizontal planes. */
  normal: Vector3;
  /** Local top edge direction. Defaults to world up, or north for horizontal planes. */
  up?: Vector3;
  width: number;
  height: number;
}

export function unit(v: Vector3) {
  const length = vec.length(v);
  if (!Number.isFinite(length) || length < 1e-8) throw RangeError("Invalid direction");
  return vec.scale(v, 1 / length);
}

export function cross(a: Vector3, b: Vector3) {
  return vec.of(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
}

export function surfaceAxes(surface: Surface) {
  const { center, width, height } = surface;
  if (![center.x, center.y, center.z, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    throw RangeError("Invalid surface bounds");
  const front = unit(surface.normal);
  const hint = surface.up ?? (Math.abs(front.y) > .99999 ? vec.of(0,0,-1) : vec.of(0,1,0));
  const right = unit(cross(hint, front));
  return {front, right, up: cross(front, right)};
}

export function axes(surface: Surface) {
  const { center, width, height, normal } = surface;
  if (
    ![center.x, center.y, center.z, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0 ||
    normal.y !== 0
  )
    throw RangeError("Expected a vertical rectangular surface");
  const front = unit(normal);
  return { front, right: vec.of(front.z, 0, -front.x) };
}

export function plane(surface: Surface, texture: RenderTarget): Mesh {
  const { right } = axes(surface);
  const vertices = [
    [0, 0],
    [0, 1],
    [1, 1],
    [1, 0],
  ].map(([u, v]) => ({
    ...vec.add(vec.scale(right, (u - 0.5) * surface.width), vec.of(0, (0.5 - v) * surface.height, 0)),
    u,
    v,
  }));
  return { position: surface.center, vertices, indices: [0, 1, 2, 0, 2, 3], texture };
}

// Face order follows the neighbour offsets used by the block mesher.
export const faces = [
  [0, 2, 6, 4],
  [1, 5, 7, 3],
  [0, 4, 5, 1],
  [2, 3, 7, 6],
  [0, 1, 3, 2],
  [4, 6, 7, 5],
];
export function faceUV(corner: number, f: number) {
  const x = corner & 1,
    y = (corner >> 1) & 1,
    z = corner >> 2;
  return {
    u: f === 0 ? z : f === 1 ? 1 - z : f === 4 ? 1 - x : x,
    v: f === 2 ? 1 - z : f === 3 ? z : 1 - y,
  };
}

// Native textures need independent UVs on the two sides of each shared edge.
export function texturedBox(shape: Mesh, material: (face: number) => FaceMaterial): Mesh {
  const vertices: Vertex[] = [],
    indices: number[] = [],
    materials: FaceMaterial[] = [];
  faces.forEach((corners, face) => {
    const start = vertices.length;
    for (const corner of corners) vertices.push({ ...shape.vertices[corner], ...faceUV(corner, face) });
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    const side = material(face);
    materials.push(side, side);
  });
  return { ...shape, vertices, indices, materials };
}

const brightness = [0.72, 0.72, 0.5, 1, 0.86, 0.86];

export function shade(rgb: number, face: number) {
  const l = brightness[face];
  return (((rgb >> 16) * l) << 16) | ((((rgb >> 8) & 255) * l) << 8) | (((rgb & 255) * l) | 0);
}

/** Use the same world-space corners as animated model picking. */
export function model(
  pose: EntityModel,
  color: number | ((bone: string, index: number) => number | undefined),
) {
  const vertices: Vector3[] = [],
    indices: number[] = [],
    colors: number[] = [];
  for (const [bone, part] of pose.parts) {
    part.cubes.forEach((cube, index) => {
      const rgb = typeof color === "number" ? color : color(bone, index);
      if (rgb === undefined) return;
      const start = vertices.length;
      vertices.push(...cube.corners);
      faces.forEach(([a, b, c, d], f) => {
        indices.push(start + a, start + b, start + c, start + a, start + c, start + d);
        const shaded = shade(rgb, f);
        colors.push(shaded, shaded);
      });
    });
  }
  return { vertices, indices, colors };
}

export function box(center: Vector3, size: Vector3, color: number): Mesh {
  const vertices = Array.from({ length: 8 }, (_, i) =>
    vec.of(size.x * (i & 1 ? 0.5 : -0.5), size.y * (i & 2 ? 0.5 : -0.5), size.z * (i & 4 ? 0.5 : -0.5)),
  );
  const indices = faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]);
  const colors = faces.flatMap((_, i) => [shade(color, i), shade(color, i)]);
  return { position: center, vertices, indices, colors };
}
