import { vector, type FaceName, type ModelCube } from "../../../compiler/entities/visuals.mts";

const faces: readonly FaceName[] = ["north", "south", "east", "west", "up", "down"];

/** Generate explicit UV quads for cubes exported with per-face textures. */
export function faceMesh(
  cube: ModelCube,
  origin: number[],
  width: number,
  height: number,
  mirrored: boolean,
) {
  if (Array.isArray(cube.uv)) return undefined;
  const uv = cube.uv as Exclude<ModelCube["uv"], readonly number[]>;
  const inflate = cube.inflate ?? 0,
    [x0, y0, z0] = origin.map((n) => n - inflate),
    [x1, y1, z1] = origin.map((n, i) => n + cube.size[i] + inflate);
  const points: Record<FaceName, { vertices: number[][]; normal: number[]; size: number[] }> = {
    north: {
      vertices: [
        [x1, y0, z0],
        [x0, y0, z0],
        [x0, y1, z0],
        [x1, y1, z0],
      ],
      normal: [0, 0, -1],
      size: [cube.size[0], cube.size[1]],
    },
    south: {
      vertices: [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      normal: [0, 0, 1],
      size: [cube.size[0], cube.size[1]],
    },
    // Bedrock's east strip is on the minimum X side of a Java ModelPart box.
    west: {
      vertices: [
        [x1, y0, z1],
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
      ],
      normal: [1, 0, 0],
      size: [cube.size[2], cube.size[1]],
    },
    east: {
      vertices: [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      normal: [-1, 0, 0],
      size: [cube.size[2], cube.size[1]],
    },
    up: {
      vertices: [
        [x1, y0, z1],
        [x0, y0, z1],
        [x0, y0, z0],
        [x1, y0, z0],
      ],
      normal: [0, -1, 0],
      size: [cube.size[0], cube.size[2]],
    },
    down: {
      vertices: [
        [x1, y1, z0],
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
      ],
      normal: [0, 1, 0],
      size: [cube.size[0], cube.size[2]],
    },
  };
  if (mirrored) [points.east, points.west] = [points.west, points.east];
  const values: number[] = [];
  for (const face of faces) {
    const info = uv[face];
    if (!info) continue;
    if (!vector(info.uv, 2) || (info.uv_size && !vector(info.uv_size, 2)) || info.material_instance)
      throw Error("Invalid or unsupported per-face model UV: " + face);
    const shape = points[face],
      size = info.uv_size ?? shape.size,
      u = info.uv[0] / width,
      v = info.uv[1] / height,
      u1 = (info.uv[0] + size[0]) / width,
      v1 = (info.uv[1] + size[1]) / height;
    const coordinates = mirrored
      ? [
          [u, v],
          [u1, v],
          [u1, v1],
          [u, v1],
        ]
      : [
          [u1, v],
          [u, v],
          [u, v1],
          [u1, v1],
        ];
    for (const [index, p] of shape.vertices.entries())
      values.push(...p.map((n) => n / 16), ...coordinates[index], ...shape.normal);
  }
  return values;
}
