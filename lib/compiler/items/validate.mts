import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ItemPlan } from "../../../sdk/content-plan.mts";
import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../content.mts";
import type { ContentAssets } from "../content/shared.mts";
import { loadItemGeometry, javaItemElements } from "../models/item-geometry.mts";
import { maxDurability, toolProfile, repairIngredients } from "../tools/tool-profile.mts";
import { validateRangedItem, validateRangedAppearance } from "./validate-projectiles.mts";
import { validateItemUse } from "./validate-use.mts";

function validateItemProperties(c: Config, item: ItemPlan, durability: number | undefined) {
  for (const hook of Object.keys(item.events ?? {}))
    if (
      ![
        "beforeUse",
        "onUse",
        "onUseOnBlock",
        "onHitEntity",
        "beforeMine",
        "onMineBlock",
        "onUseComplete",
        "onConsume",
        "onEquip",
        "onUnequip",
        "onDurabilityChange",
        "onBreak",
        "onRepair",
        "onChargeStart",
        "onChargeRelease",
      ].includes(hook)
    )
      throw Error("Unknown item hook: " + hook);
  if (
    item.maxStackSize !== undefined &&
    (!Number.isInteger(item.maxStackSize) || item.maxStackSize < 1 || item.maxStackSize > 64)
  )
    throw Error("Invalid item stack size: " + item.id);
  if (
    item.compostChance !== undefined &&
    (!Number.isFinite(item.compostChance) || item.compostChance < 0 || item.compostChance > 1)
  )
    throw Error("Invalid compost chance: " + item.id);
  if (item.fuelTicks !== undefined && (!Number.isInteger(item.fuelTicks) || item.fuelTicks < 0))
    throw Error("Invalid fuel duration: " + item.id);
  if (
    durability !== undefined &&
    (!Number.isInteger(durability) ||
      durability < 1 ||
      durability > 32767 ||
      (item.maxStackSize ?? 1) !== 1)
  )
    throw Error("Durable items require stack size one: " + item.id);
  if (item.handEquipped !== undefined && typeof item.handEquipped !== "boolean")
    throw Error("Invalid hand equipped property: " + item.id);
  if (item.allowOffhand !== undefined && typeof item.allowOffhand !== "boolean")
    throw Error("Invalid offhand property: " + item.id);
  if (item.stackedByData !== undefined && typeof item.stackedByData !== "boolean")
    throw Error("Invalid item data stacking: " + item.id);
  if (item.hoverTextColor !== undefined && !/^[a-z_]+$/.test(item.hoverTextColor))
    throw Error("Invalid item tooltip color: " + item.id);
  if (item.canDestroyInCreative !== undefined && typeof item.canDestroyInCreative !== "boolean")
    throw Error("Invalid creative block breaking: " + item.id);
  if (item.blockPlacer && !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item.blockPlacer))
    throw Error("Invalid item block placer: " + item.id);
  if (
    item.entityPlacer &&
    [
      item.entityPlacer.entity,
      ...(item.entityPlacer.useOn ?? []),
      ...(item.entityPlacer.dispenseOn ?? []),
    ].some((id) => !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id))
  )
    throw Error("Invalid item entity placer: " + item.id);
  if (
    (item.blockPlacer || item.entityPlacer) &&
    c.targets.includes("bedrock") &&
    (Object.keys(item.events ?? {}).some((key) => key !== "onUseOnBlock") ||
      item.food?.effects?.length)
  )
    throw Error(
      "Native block placer cannot be combined with other item callbacks on Bedrock: " + item.id,
    );
  if (
    item.tags &&
    (!Array.isArray(item.tags) || item.tags.some((tag) => typeof tag !== "string" || !tag))
  )
    throw Error("Invalid item tags: " + item.id);
  if (
    item.enchantable &&
    (!item.enchantable.slot ||
      !Number.isInteger(item.enchantable.value) ||
      item.enchantable.value < 0)
  )
    throw Error("Invalid item enchantability: " + item.id);
}

function validateRepairs(item: ItemPlan, durability: number | undefined) {
  if (item.repair && (!durability || !Array.isArray(item.repair.items)))
    throw Error("Repair requires a durable item and repair material list: " + item.id);
  if (
    item.repair?.rates?.some(
      (rule) =>
        !rule.items.length ||
        rule.items.some((id) => !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) ||
        !Number.isFinite(rule.fraction) ||
        rule.fraction <= 0 ||
        rule.fraction > 1,
    )
  )
    throw Error("Invalid repair rate: " + item.id);
  if (item.durabilityDamageChance === "default" && !durability)
    throw Error("Invalid durability damage chance: " + item.id);
  if (
    item.durabilityDamageChance &&
    item.durabilityDamageChance !== "default" &&
    (!durability ||
      !Number.isInteger(item.durabilityDamageChance.min) ||
      !Number.isInteger(item.durabilityDamageChance.max) ||
      item.durabilityDamageChance.min < 0 ||
      item.durabilityDamageChance.max > 100 ||
      item.durabilityDamageChance.min > item.durabilityDamageChance.max)
  )
    throw Error("Invalid durability damage chance: " + item.id);
  for (const [block, speed] of Object.entries(item.tool?.effectiveAgainst ?? {})) {
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(block) || !Number.isFinite(speed) || speed < 0)
      throw Error("Invalid mining speed for " + block + " on " + item.id);
  }
  const materials = repairIngredients(item);
  if (
    materials.some((id) => typeof id !== "string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id)) ||
    new Set(materials).size !== materials.length
  )
    throw Error("Invalid repair materials: " + item.id);
  if (
    (item.events?.onDurabilityChange || item.events?.onBreak || item.events?.onRepair) &&
    !durability
  )
    throw Error("Durability callbacks require a durable item: " + item.id);
  return materials;
}

function validateTool(
  c: Config,
  item: ItemPlan,
  tool: ReturnType<typeof toolProfile>,
  materials: ReturnType<typeof repairIngredients>,
) {
  if (item.wear && !tool) throw Error("Tool wear settings require a tool or weapon: " + item.id);
  if (item.weapon && !Number.isInteger(item.weapon.attackDamage))
    throw Error("Invalid weapon attack damage: " + item.id);
  if (tool) {
    if (item.tool?.unbreakable && (item.durability !== undefined || (item.maxStackSize ?? 1) !== 1))
      throw Error(
        "Unbreakable tools require stack size one and no explicit durability: " + item.id,
      );
    if (item.equipment || (item.food && tool.kind !== "sword"))
      throw Error("Only swords support combining tools with food: " + item.id);
    if (!Number.isFinite(tool.miningSpeed) || tool.miningSpeed < 1 || tool.miningSpeed > 32767)
      throw Error("Invalid mining speed: " + item.id);
    if (!Number.isInteger(tool.attackDamage) || tool.attackDamage < 1 || tool.attackDamage > 32767)
      throw Error("Invalid attack damage: " + item.id);
    if (
      !Number.isInteger(tool.enchantability) ||
      tool.enchantability < 0 ||
      tool.enchantability > 255
    )
      throw Error("Invalid tool enchantability: " + item.id);
    for (const cost of [tool.onHit, tool.onMine])
      if (!Number.isInteger(cost) || cost < 0 || cost > 32767)
        throw Error("Invalid durability wear cost: " + item.id);
    if (c.targets.includes("netease")) {
      if (tool.onHit !== tool.nativeHit || tool.onMine !== tool.nativeMine)
        throw Error("NetEase only supports native tool wear costs: " + item.id);
      // Legacy NetEase ties material repairs to mining level and speed.
      if (tool.tier === "netherite" && materials.length)
        throw Error(
          "NetEase tier four does not support material repair; set repair.items to [] or select a lower tier: " +
            item.id,
        );
      if (
        tool.tier !== "netherite" &&
        (materials.length !== tool.nativeRepair.length ||
          materials.some((id) => !tool.nativeRepair.includes(id)))
      )
        throw Error("NetEase repair materials are fixed by tool tier: " + item.id);
      if (
        (tool.tier === "wood" && tool.miningSpeed !== 2) ||
        (tool.tier === "gold" && tool.miningSpeed === 2)
      )
        throw Error(
          "NetEase distinguishes wood and gold repair materials by mining speed: " + item.id,
        );
    }
  } else if (item.repair && c.targets.includes("netease") && materials.length)
    throw Error(
      "NetEase legacy item format cannot declare custom material repair for non-tools: " + item.id,
    );
}

export function validateItems(
  c: Config,
  definitions: ContentDefinitions,
  projectileIds: ReadonlySet<string>,
  assets: ContentAssets,
) {
  for (const item of definitions.items) {
    const tool = toolProfile(item),
      durability = maxDurability(item);
    validateItemProperties(c, item, durability);
    const materials = validateRepairs(item, durability);
    validateRangedItem(item, definitions, projectileIds, tool, durability);
    validateTool(c, item, tool, materials);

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
    validateRangedAppearance(item, requireTexture);
    validateItemUse(c, item, requireTexture);
    if (item.model) {
      if (item.model.texture) requireTexture(item.model.texture);
      const geometry = loadItemGeometry(c, item.model);
      if (
        c.targets.some(
          (target) => target === "fabric" || target === "neoforge" || target === "forge",
        )
      )
        javaItemElements(geometry);
    }
  }
}
