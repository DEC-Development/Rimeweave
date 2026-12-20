import { vec, type Dimension, type Vector3 } from "../game.mts";
import type { Entity } from "../runtime.d.mts";
import type { BlockFace } from "./target.mts";
import { faces, faceUV, shade, type Mesh, type Vertex } from "./geometry.mts";
import { entityRenderer, type RenderPose } from "./entity.mts";
import { renderHost } from "./host.mts";

export type EntityRenderer = (entity: Entity, position: Vector3) => Mesh | readonly Mesh[] | undefined;

export interface Region {
  origin: Vector3;
  size: Vector3;
  /** Return undefined to hide a block. */
  color?: (typeId: string, position: Vector3) => number | undefined;
}

export function blockColor(id: string) {
  if (/water|ice/.test(id)) return 0x448fd6;
  if (/lava|magma/.test(id)) return 0xff6818;
  if (/leaves|moss/.test(id)) return 0x438650;
  if (/grass|fern/.test(id)) return 0x82bc52;
  if (/snow|quartz/.test(id)) return 0xf0f5ff;
  if (/sand|birch/.test(id)) return 0xefdca0;
  if (/wood|log|dirt|planks/.test(id)) return 0x98653c;
  if (/deepslate|obsidian/.test(id)) return 0x44405a;
  return 0xa0a2a8;
}

function geometry(origin: Vector3, size: Vector3, voxels: Int32Array, ids: (string | null)[]): Mesh {
  const { x: w, y: h, z: d } = size;
  const strides = [-1, 1, -w * d, w * d, -w, w];
  const materials: BlockFace[] = [];
  const vertices: Vertex[] = [],
    indices: number[] = [],
    colors: number[] = [];
  for (let i = 0; i < voxels.length; i++) {
    if (voxels[i] < 0) continue;
    const x = i % w,
      z = Math.floor(i / w) % d,
      y = Math.floor(i / w / d);
    const edge = [x === 0, x === w - 1, y === 0, y === h - 1, z === 0, z === d - 1];
    for (let f = 0; f < 6; f++) {
      if (!edge[f] && voxels[i + strides[f]] >= 0) continue;
      const base = vertices.length;
      const material = { block: ids[i] ?? "", face: f };
      materials.push(material, material);
      for (const corner of faces[f]) {
        const cx = corner & 1,
          cy = (corner >> 1) & 1,
          cz = corner >> 2;
        vertices.push({ x: x + cx, y: y + cy, z: z + cz, ...faceUV(corner, f) });
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      const color = shade(voxels[i], f);
      colors.push(color, color);
    }
  }
  return {
    position: origin,
    vertices,
    indices,
    colors,
    materials: ids.some(Boolean) ? materials : undefined,
  };
}

/** One shared read-only snapshot, reusable by many observers and cameras. */
export function capture(dimension: Dimension, region: Region) {
  const origin = { ...region.origin },
    size = { ...region.size };
  const { x: width, y: height, z: depth } = size,
    count = width * height * depth;
  if (
    ![origin.x, origin.y, origin.z].every(Number.isSafeInteger) ||
    ![width, height, depth].every((n) => Number.isInteger(n) && n > 0) ||
    count > 32768
  )
    throw RangeError("Invalid capture region (maximum 32768 blocks)");
  const invoke = renderHost(dimension);
  const voxels = new Int32Array(count).fill(-1);
  const ids: (string | null)[] = new Array(count).fill(null);
  const renderEntity = entityRenderer();
  const colorFor = region.color ?? blockColor;
  const center = vec.add(origin, vec.scale(size, 0.5));
  let cursor = 0,
    dirty = false;
  let mesh: Mesh = { vertices: [], indices: [] };
  return {
    get terrain() {
      return mesh;
    },
    /** Read at most this many blocks. Swap the mesh only on completion of a full scan. */
    refresh(limit = 256) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 4096)
        throw RangeError("Expected 1..4096 blocks per batch");
      const length = Math.min(limit, count - cursor);
      const blocks = invoke("dimension.capture", {
        dimension: dimension.id,
        origin,
        width,
        depth,
        start: cursor,
        count: length,
      }) as (string | null)[];
      if (!Array.isArray(blocks) || blocks.length !== length) throw Error("Incomplete block capture");
      for (let j = 0; j < length; j++) {
        const i = cursor + j,
          id = blocks[j];
        const color = id
          ? (colorFor(
              id,
              vec.of(
                origin.x + (i % width),
                origin.y + Math.floor(i / width / depth),
                origin.z + (Math.floor(i / width) % depth),
              ),
            ) ?? -1)
          : -1;
        const source = region.color ? null : id;
        if (voxels[i] !== color || ids[i] !== source) {
          ids[i] = source;
          voxels[i] = color;
          dirty = true;
        }
      }
      cursor += length;
      if (cursor < count) return false;
      if (dirty) mesh = geometry(origin, size, voxels, ids);
      cursor = 0;
      dirty = false;
      return true;
    },
    /** Live entities are independent of terrain refresh. Supply custom models per entity. */
    entities(model?: EntityRenderer, limit = 32) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 256) throw RangeError("Invalid entity limit");
      const meshes: Mesh[] = [];
      const visible = new Set<string>();
      for (const entity of dimension.getEntities({ location: center, radius: vec.length(size) / 2 })) {
        if (limit-- <= 0) break;
        const state = invoke("entity.snapshot", { id: entity.id }) as RenderPose;
        const p = state.position;
        if (
          p.x < origin.x ||
          p.y < origin.y ||
          p.z < origin.z ||
          p.x >= origin.x + width ||
          p.y >= origin.y + height ||
          p.z >= origin.z + depth
        )
          continue;
        visible.add(entity.id);
        const result = model ? model(entity, p) : renderEntity.draw(entity, state);
        if (result) meshes.push(...(Array.isArray(result) ? result : [result]));
      }
      renderEntity.retain(visible);
      return meshes;
    },
  };
}
