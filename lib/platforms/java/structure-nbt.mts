import { gunzipSync } from "node:zlib";
import { type Compound, type Tag, int, str, obj, list, compound, entries, numbers, text } from "../structures/nbt-tags.mts";
import { readBedrock, writeJava } from "../structures/nbt-codec.mts";
import { horizontal, paletteEntry } from "./worldgen/structure-palette.mts";
import { blockEntity } from "./worldgen/structure-block-entities.mts";
import { itemFrame, structureEntity, villager } from "./worldgen/structure-entities.mts";

export { type Compound, type Tag, int, str, obj, list, compound, entries, numbers, text, readBedrock };
export { writeBedrock } from "../structures/nbt-codec.mts";

/** Convert little-endian Bedrock .mcstructure to a Java 1.21.1 gzip structure template. */
export function convertMcstructure(input: Buffer, namespace: string): Buffer {
  const layers: Buffer[] = [];
  const root = readBedrock(input[0] === 0x1f && input[1] === 0x8b ? gunzipSync(input) : input, layers);
  const size = numbers(root.size);
  if (size.length !== 3 || size.some(n => !Number.isSafeInteger(n) || n < 1)) throw Error("Invalid structure size");
  const [, height, width] = size;
  const structure = compound(root.structure);
  const volume = size[0] * height * width;
  const structurePalette = compound(structure.palette);
  const noBlocks = layers.length > 0 && layers.every(layer => layer.length === 0) && !structurePalette.default;
  if (!noBlocks && (!layers.length || layers.some(layer => layer.length !== volume * 4))) throw Error("Invalid structure block indices");
  const sourcePalette = noBlocks ? {} : compound(structurePalette.default);
  const rawPalette = noBlocks ? [] : entries(sourcePalette.block_palette).map(compound);
  const positionData = sourcePalette.block_position_data ? compound(sourcePalette.block_position_data) : {};
  const entityAt = (index: number) => {
    const data = positionData[index];
    const entity = data && compound(data).block_entity_data;
    return entity && compound(entity);
  };
  const palette: Tag[] = [], blocks: Tag[] = [], entities: Tag[] = [], states = new Map<string, number>();
  const byIndex = new Map<number, number>();
  for (let i = 0; !noBlocks && i < volume; i++) {
    const primary = layers[0].readInt32LE(i * 4), secondary = layers[1]?.readInt32LE(i * 4) ?? -1;
    if (primary === -1 && secondary === -1) continue;
    const source = rawPalette[primary === -1 ? secondary : primary];
    if (!source || (secondary !== -1 && !rawPalette[secondary])) throw Error("Invalid structure palette index at " + i);
    const water = secondary !== -1 && ["minecraft:water", "minecraft:flowing_water"].includes(text(rawPalette[secondary].name));
    const pos = [Math.floor(i / (height * width)), Math.floor(i / width) % height, i % width];
    const entity = entityAt(i);
    // Plain blocks repeat across large landmarks. States derived from block entities are per position.
    const sourceIndex = (primary === -1 ? secondary : primary) * 2 + Number(water && primary !== -1);
    const existing = !entity ? byIndex.get(sourceIndex) : undefined;
    if (existing !== undefined) {
      blocks.push(obj({ pos: list(3, pos.map(int)), state: int(existing) }));
      continue;
    }
    const frame = source.name.value === "minecraft:frame" || source.name.value === "minecraft:glow_frame";
    const state: Compound = frame ? { Name: str(water ? "minecraft:water" : "minecraft:air") }
      : paletteEntry(primary !== -1 && water && text(source.name) === "minecraft:air" ? rawPalette[secondary] : source, water && primary !== -1, entity);
    const name = text(state.Name);
    if (name === "minecraft:structure_void") continue;
    if (name === "minecraft:chest" || name === "minecraft:trapped_chest") {
      const properties = state.Properties ? compound(state.Properties) : {};
      properties.type = str("single");
      state.Properties = obj(properties);
      if (entity?.pairx && entity.pairz && entity.x && entity.z && properties.facing) {
        const dx = Number(entity.pairx.value) - Number(entity.x.value);
        const dz = Number(entity.pairz.value) - Number(entity.z.value);
        const partnerFacing = dx === 1 ? "east" : dx === -1 ? "west" : dz === 1 ? "south" : "north";
        const facing = horizontal.indexOf(text(properties.facing));
        const otherX = pos[0] + dx, otherZ = pos[2] + dz;
        if (Math.abs(dx) + Math.abs(dz) === 1 && facing >= 0 && otherX >= 0 && otherX < size[0] && otherZ >= 0 && otherZ < width) {
          const other = entityAt(i + dx * height * width + dz);
          if (other?.pairx?.value === entity.x.value && other?.pairz?.value === entity.z.value && other.id?.value === entity.id?.value) {
            if (partnerFacing === horizontal[(facing + 1) % 4]) properties.type = str("left");
            if (partnerFacing === horizontal[(facing + 3) % 4]) properties.type = str("right");
          }
        }
      }
    }
    const key = JSON.stringify(state);
    let index = states.get(key);
    if (index === undefined) {
      index = palette.length;
      palette.push(obj(state));
      states.set(key, index);
    }
    if (!entity && !frame && name !== "minecraft:chest" && name !== "minecraft:trapped_chest") byIndex.set(sourceIndex, index);
    const block: Compound = { pos: list(3, pos.map(int)), state: int(index) };
    if (frame) entities.push(itemFrame(pos, source, entity ?? {}));
    else if (entity) {
      const nbt = blockEntity(entity, namespace, name);
      if (nbt) block.nbt = obj(nbt);
    }
    blocks.push(obj(block));
  }
  const origin = root.structure_world_origin ? numbers(root.structure_world_origin) : [0, 0, 0];
  for (const entity of entries(structure.entities)) {
    const { identifier, id, Pos, UniqueID, UUID, ...nbt } = compound(entity);
    const name = identifier ?? id;
    if (name?.type !== 8 || !Pos) continue;
    const pos = numbers(Pos).map((value, index) => value - origin[index]);
    const isVillager = name.value === "minecraft:villager_v2" || name.value === "minecraft:zombie_villager_v2";
    const entityNbt = isVillager ? villager(nbt) : nbt;
    entityNbt.id = isVillager ? str(name.value.replace(/_v2$/, "")) : name;
    entities.push(structureEntity(pos, entityNbt));
  }
  return writeJava({ DataVersion: int(3955), size: list(3, size.map(int)), palette: list(10, palette), blocks: list(10, blocks), entities: list(10, entities) });
}
