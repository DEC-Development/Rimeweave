import { existsSync } from "node:fs";
import { join } from "node:path";
import type { BlockDefinition } from "../../sdk/block.mts";
import type { ItemDefinition } from "../../sdk/item.mts";
import type { Config } from "../project/types.mts";
import { loadItemGeometry, javaItemElements, javaArmorMesh } from "./models/item-geometry.mts";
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
      if (
        ![
          "beforeUse",
          "onUse",
          "onUseOnBlock",
          "onHitEntity",
          "onMineBlock",
          "onUseComplete",
          "onConsume",
          "onEquip",
          "onUnequip",
        ].includes(hook)
      )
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
    const requireTexture = (path: string) => {
      if (
        typeof path !== "string" ||
        !/^textures\/[a-z0-9_./-]+$/.test(path) ||
        path.split("/").includes("..") ||
        !assets ||
        assets.legacy ||
        !existsSync(join(assets.root, path.endsWith(".png") ? path : path + ".png"))
      )
        throw Error("Missing or invalid item texture: " + path);
    };
    if (item.use) {
      for (const ticks of [item.use.durationTicks, item.use.cooldownTicks])
        if (ticks !== undefined && (!Number.isInteger(ticks) || ticks < 0 || ticks > 72000))
          throw Error("Invalid item use timing: " + item.id);
      if (
        item.use.animation !== undefined &&
        !["none", "eat", "drink", "bow", "block", "crossbow"].includes(item.use.animation)
      )
        throw Error("Invalid item use animation: " + item.id);
    }
    if (item.food) {
      if (
        !Number.isInteger(item.food.nutrition) ||
        item.food.nutrition < 0 ||
        item.food.nutrition > 20
      )
        throw Error("Invalid nutrition: " + item.id);
      const saturation = item.food.saturationModifier ?? 0.6;
      if (!Number.isFinite(saturation) || saturation < 0 || saturation > 2)
        throw Error("Invalid saturation modifier: " + item.id);
      if (item.food.alwaysEdible !== undefined && typeof item.food.alwaysEdible !== "boolean")
        throw Error("Invalid food hunger flag: " + item.id);
      if (item.food.convertsTo && !/^minecraft:[a-z0-9_]+$/.test(item.food.convertsTo))
        throw Error("Invalid food container identifier: " + item.id);
      if (item.use?.durationTicks === 0)
        throw Error("Food needs a positive use duration: " + item.id);
      if (item.equipment)
        throw Error("Food and wearable item behaviors cannot be combined: " + item.id);
      if (c.targets.includes("netease") && ![0.1, 0.3, 0.6, 0.8, 1, 1.2].includes(saturation))
        throw Error("NetEase food requires saturation 0.1, 0.3, 0.6, 0.8, 1 or 1.2: " + item.id);
    }
    if (item.equipment) {
      const gear = item.equipment;
      if (!["head", "chest", "legs", "feet", "offhand"].includes(gear.slot))
        throw Error("Invalid equipment slot: " + item.id);
      if ((item.maxStackSize ?? 1) !== 1)
        throw Error("Equipment requires stack size one: " + item.id);
      if (item.use?.durationTicks) throw Error("Equipment cannot have charged use: " + item.id);
      if (gear.slot !== "offhand") {
        requireTexture(gear.texture);
        if (gear.geometry) {
          const geometry = loadItemGeometry(c, { geometry: gear.geometry });
          if (c.targets.some((target) => target === "fabric" || target === "neoforge"))
            javaArmorMesh(geometry, gear.slot);
        }
        if (!Number.isInteger(gear.protection) || gear.protection < 0 || gear.protection > 20)
          throw Error("Invalid armor protection: " + item.id);
        if (
          gear.enchantability !== undefined &&
          (!Number.isInteger(gear.enchantability) ||
            gear.enchantability < 0 ||
            gear.enchantability > 255)
        )
          throw Error("Invalid armor enchantability: " + item.id);
        if (
          gear.toughness !== undefined &&
          (!Number.isFinite(gear.toughness) || gear.toughness < 0 || gear.toughness > 20)
        )
          throw Error("Invalid armor toughness: " + item.id);
        if (
          gear.knockbackResistance !== undefined &&
          (!Number.isFinite(gear.knockbackResistance) ||
            gear.knockbackResistance < 0 ||
            gear.knockbackResistance > 1)
        )
          throw Error("Invalid knockback resistance: " + item.id);
        if (c.targets.includes("bedrock") && (gear.toughness || gear.knockbackResistance))
          throw Error(
            "Armor toughness and knockback resistance unavailable in Bedrock 1.21.50: " + item.id,
          );
      }
    }
    if (item.events?.onConsume && !item.food) throw Error("onConsume requires food: " + item.id);
    if (item.events?.onUseComplete && !item.food && !item.use?.durationTicks)
      throw Error("onUseComplete requires a positive use duration: " + item.id);
    if ((item.events?.onEquip || item.events?.onUnequip) && !item.equipment)
      throw Error("Equipment hooks require equipment: " + item.id);
    if (item.model) {
      if (item.model.texture) requireTexture(item.model.texture);
      const geometry = loadItemGeometry(c, item.model);
      if (c.targets.some((target) => target === "fabric" || target === "neoforge"))
        javaItemElements(geometry);
    }
  }
  return { blocks: definitions.blocks, items: definitions.items };
}
