import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type { Template } from "../../../sdk/worldgen.mts";
import { assetChunks, piece } from "../../../sdk/worldgen/terrain.mts";
import {
  type Compound, type Tag, compound, entries, int, list, numbers, obj, str, text,
} from "./nbt-tags.mts";
import { readBedrock, writeBedrock } from "./nbt-codec.mts";

// Only occupied Y levels exist. Each cell references its original palette entry.
interface Slice {
  primary: Tag[];
  secondary: Tag[];
  positions: Tag[];
}
function slice(chunk: Slice[], y: number) {
  return chunk[y] ??= { primary: [], secondary: [], positions: [] };
}

function blockState(spec: string, version = int(18163713)) {
  const match = /^([\w:./-]+)(?:\[(.*)\])?$/.exec(spec.trim());
  if (!match) throw Error("Invalid landmark block: " + spec);
  const name = match[1].includes(":") ? match[1] : "minecraft:" + match[1];
  const states: Compound = Object.create(null);
  if (name.startsWith("minecraft:") && name.endsWith("_leaves")) states.persistent_bit = { type: 1, value: 1 };
  if (match[2]) for (const property of match[2].split(",")) {
    const pair = /^\s*"?([\w:.-]+)"?\s*=\s*("[^"]*"|[\w:.-]+)\s*$/.exec(property);
    if (!pair) throw Error("Invalid jigsaw final_state: " + spec);
    const [, key, value] = pair;
    states[key] = value === "true" || value === "false" ? { type: 1, value: Number(value === "true") }
      : /^-?\d+$/.test(value) ? int(Number(value)) : str(value.replace(/^"|"$/g, ""));
  }
  return obj({ name: str(name), states: obj(states), version });
}

function relocate(position: Tag, x: number, y: number, z: number) {
  const data = compound(position).block_entity_data;
  if (!data) return;
  const entity = { ...compound(data) };
  compound(position).block_entity_data = obj(entity);
  if (entity.id?.value === "CommandBlock" || entity.id?.value === "minecraft:command_block")
    throw Error("Command block entity in landmark");
  if (entity.pairx && entity.pairz) {
    entity.pairx = int(x + Number(entity.pairx.value) - Number(entity.x.value));
    entity.pairz = int(z + Number(entity.pairz.value) - Number(entity.z.value));
  }
  entity.x = int(x);
  entity.y = int(y);
  entity.z = int(z);
}

function encode(chunk: Slice[]) {
  const height = Math.max(1, chunk.length), volume = 256 * height;
  const skip = int(-1), primary = Array<Tag>(volume).fill(skip), secondary = Array<Tag>(volume).fill(skip);
  const positions: Compound = {}, palette = new Map<Tag, Tag>();
  function index(block: Tag) {
    let id = palette.get(block);
    if (!id) {
      const name = text(compound(block).name);
      if (/^minecraft:(?:chain_|repeating_)?command_block$/.test(name) || name === "minecraft:jigsaw")
        throw Error("Unexpected landmark block: " + name);
      id = int(palette.size);
      palette.set(block, id);
    }
    return id;
  }
  chunk.forEach((row, y) => {
    const offset = (xz: number) => ((xz >> 4) * height + y) * 16 + (xz & 15);
    row.primary.forEach((block, xz) => primary[offset(xz)] = index(block));
    row.secondary.forEach((block, xz) => secondary[offset(xz)] = index(block));
    row.positions.forEach((position, xz) => {
      relocate(position, xz >> 4, y, xz & 15);
      positions[offset(xz)] = position;
    });
  });
  return writeBedrock({
    format_version: int(1), size: list(3, [int(16), int(height), int(16)]),
    structure: obj({
      block_indices: list(9, [list(3, primary), list(3, secondary)]), entities: list(10, []),
      palette: obj({ default: obj({ block_palette: list(10, [...palette.keys()]), block_position_data: obj(positions) }) }),
    }),
    structure_world_origin: list(3, [int(0), int(0), int(0)]),
  });
}

export function landmarkPieces(root: string, t: Template): Record<string, Buffer> {
  const chunks = new Map<string, Slice[]>();
  for (const [dx, dz] of assetChunks(t)) chunks.set(piece(t.name, 0, dx, dz), []);
  function column(x: number, z: number) {
    x += 8;
    z += 8;
    const key = piece(t.name, 0, Math.floor(x / 16), Math.floor(z / 16));
    return { chunk: chunks.get(key)!, xz: (x & 15) * 16 + (z & 15) };
  }
  function load(path: string) {
    const file = readFileSync(join(root, "assets", "structures", path + ".mcstructure"));
    const layers: Buffer[] = [];
    const source = readBedrock(file[0] === 0x1f && file[1] === 0x8b ? gunzipSync(file) : file, layers);
    const palette = compound(compound(compound(source.structure).palette).default);
    const blocks = entries(palette.block_palette), names = blocks.map(block => text(compound(block).name));
    const positions = palette.block_position_data ? compound(palette.block_position_data) : {};
    return { layers, blocks, names, positions, actual: numbers(source.size) };
  }
  // A labyrinth may reuse a handful of rooms thousands of times. Only copy mutable entity data.
  const sources = new Map<string, ReturnType<typeof load>>();
  for (const { path, at, size } of t.assets ?? []) {
    if (!sources.has(path)) sources.set(path, load(path));
    const { layers, blocks, names, positions, actual } = sources.get(path)!;
    if (actual.length !== 3 || actual.some((n, i) => !Number.isSafeInteger(n) || n < 1 || n !== size[i]))
      throw Error(`Invalid structure size for ${path}: expected ${size}, got ${actual}`);
    const [width, height, depth] = size;
    if (at[1] + height < 1 || at[1] + height > 256) throw Error("Invalid landmark height for " + path);
    if (!layers.length || layers.some(layer => layer.length !== width * height * depth * 4))
      throw Error("Invalid structure block indices for " + path);
    for (let x = 0; x < width; x++) for (let z = 0; z < depth; z++) {
      const { chunk, xz } = column(at[0] + x, at[2] + z);
      for (let y = Math.max(0, -at[1]); y < height; y++) {
        const i = (x * height + y) * depth + z;
        const a = layers[0].readInt32LE(i * 4), b = layers[1]?.readInt32LE(i * 4) ?? -1;
        if (a === -1 && b === -1) continue;
        if (a < -1 || a >= blocks.length || b < -1 || b >= blocks.length)
          throw Error(`Invalid palette index in ${path} at ${i}`);
        const row = slice(chunk, at[1] + y);
        if (a !== -1) {
          let block = blocks[a];
          const position = positions[i] && obj({ ...compound(positions[i]) });
          if (names[a] === "minecraft:jigsaw") {
            const data = position && compound(position);
            const entity = data?.block_entity_data && compound(data.block_entity_data);
            const final = entity?.final_state;
            block = blockState(final?.type === 8 && final.value || "minecraft:air", compound(block).version);
            if (data) delete data.block_entity_data;
          }
          row.primary[xz] = block;
          delete row.secondary[xz];
          if (position && Object.keys(compound(position)).length) row.positions[xz] = position;
          else delete row.positions[xz];
        }
        if (b !== -1) row.secondary[xz] = blocks[b];
      }
    }
  }
  for (const { block, from, to } of t.boxes) {
    if (typeof block !== "string") throw Error("Unresolved structure block: " + block.id);
    if (from[1] < 0 || to[1] >= 256) throw Error("Invalid landmark height for " + t.name);
    const state = blockState(block);
    for (let x = from[0]; x <= to[0]; x++) for (let z = from[2]; z <= to[2]; z++) {
      const { chunk, xz } = column(x, z);
      for (let y = from[1]; y <= to[1]; y++) {
        const row = slice(chunk, y);
        row.primary[xz] = state;
        delete row.secondary[xz];
        delete row.positions[xz];
      }
    }
  }
  const files: Record<string, Buffer> = {};
  for (const [key, chunk] of chunks) {
    files[key] = encode(chunk);
    chunks.delete(key);
  }
  return files;
}
