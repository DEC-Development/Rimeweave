import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BlockDefinition } from "../../sdk/block.mts";
import type { ItemDefinition } from "../../sdk/item.mts";
import type { Config } from "../project/types.mts";
import { projectAssets } from "../project/assets.mts";

export interface ContentDefinitions {
  blocks: BlockDefinition[];
  items: ItemDefinition[];
}

export function validateContent(c: Config, definitions: ContentDefinitions): ContentDefinitions {
  const ids = new Set<string>(),
    assets = projectAssets(c);
  for (const definition of [...definitions.blocks, ...definitions.items]) {
    if (
      !definition ||
      typeof definition.id !== "string" ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(definition.id)
    )
      throw Error("Invalid block or item id");
    if (ids.has(definition.id)) throw Error("Duplicate block/item id: " + definition.id);
    ids.add(definition.id);
    if (
      typeof definition.texture !== "string" ||
      !/^textures\/[a-z0-9_./-]+$/.test(definition.texture) ||
      definition.texture.split("/").includes("..")
    )
      throw Error("Invalid texture: " + definition.id);
    const texture = definition.texture.endsWith(".png")
      ? definition.texture
      : definition.texture + ".png";
    if (!assets || assets.legacy || !existsSync(join(assets.root, texture)))
      throw Error(`Missing shared texture ${texture} for ${definition.id}`);
    if (
      definition.displayName !== undefined &&
      (typeof definition.displayName !== "string" ||
        !definition.displayName.trim() ||
        /[\r\n]/.test(definition.displayName))
    )
      throw Error("Invalid display name: " + definition.id);
    if (
      definition.events &&
      (typeof definition.events !== "object" ||
        Object.values(definition.events).some((callback) => typeof callback !== "function"))
    )
      throw Error("Expected typed content callback: " + definition.id);
    if (c.mode !== "runtime" && definition.events && Object.keys(definition.events).length)
      throw Error("Content code hooks require runtime mode: " + definition.id);
  }
  for (const block of definitions.blocks) {
    for (const hook of Object.keys(block.events ?? {}))
      if (!["onPlace", "onInteract", "beforeInteract", "beforeBreak", "afterBreak"].includes(hook))
        throw Error("Unknown block hook: " + hook);
    for (const value of [block.destroyTime, block.explosionResistance])
      if (value !== undefined && (!Number.isFinite(value) || value < 0))
        throw Error("Invalid block strength: " + block.id);
    if (
      block.light !== undefined &&
      (!Number.isInteger(block.light) || block.light < 0 || block.light > 15)
    )
      throw Error("Invalid block light: " + block.id);
    if (block.dropsSelf !== undefined && typeof block.dropsSelf !== "boolean")
      throw Error("Invalid block drops: " + block.id);
    if (block.events?.afterBreak && c.targets.includes("neoforge"))
      throw Error("afterBreak is unavailable on NeoForge: " + block.id);
  }
  for (const item of definitions.items) {
    for (const hook of Object.keys(item.events ?? {}))
      if (!["beforeUse", "onUse", "onUseOnBlock", "onHitEntity", "onMineBlock"].includes(hook))
        throw Error("Unknown item hook: " + hook);
    if (
      item.maxStackSize !== undefined &&
      (!Number.isInteger(item.maxStackSize) || item.maxStackSize < 1 || item.maxStackSize > 64)
    )
      throw Error("Invalid item stack size: " + item.id);
    if (
      item.durability !== undefined &&
      (!Number.isInteger(item.durability) ||
        item.durability < 1 ||
        item.durability > 32767 ||
        (item.maxStackSize ?? 1) !== 1)
    )
      throw Error("Durable items require stack size one: " + item.id);
    if (item.handEquipped !== undefined && typeof item.handEquipped !== "boolean")
      throw Error("Invalid hand equipped property: " + item.id);
  }
  return { blocks: definitions.blocks, items: definitions.items };
}
