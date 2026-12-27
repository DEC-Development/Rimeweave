import type { ItemPlan } from "../../../sdk/content-plan.mts";
import type { Config } from "../../project/types.mts";
import { loadItemGeometry, javaArmorMesh } from "../models/item-geometry.mts";

function validateEquipment(c: Config, item: ItemPlan, requireTexture: (path: string) => void) {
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
        if (
          c.targets.some(
            (target) => target === "fabric" || target === "neoforge" || target === "forge",
          )
        )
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
      if (c.targets.includes("bedrock") && gear.toughness)
        throw Error("Bedrock does not support armor toughness: " + item.id);
    }
  }
}

export function validateItemUse(c: Config, item: ItemPlan, requireTexture: (path: string) => void) {
  if (item.use) {
    if (
      item.use.movementModifier !== undefined &&
      item.use.movementModifier !== "default" &&
      (!Number.isFinite(item.use.movementModifier) || item.use.movementModifier < 0)
    )
      throw Error("Invalid item use movement modifier: " + item.id);
    const repeat = item.use.repeatTicks;
    if (repeat !== undefined &&
        (!Number.isInteger(repeat) || repeat < 1 || !item.use.durationTicks || repeat >= item.use.durationTicks || !item.events?.onUse))
      throw Error("Invalid onUse repeat interval: " + item.id);
    for (const [ticks, limit] of [
      [item.use.durationTicks, 600000],
      [item.use.cooldownTicks, 72000],
    ] as const)
      if (ticks !== undefined && (!Number.isInteger(ticks) || ticks < 0 || ticks > limit))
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
  validateEquipment(c, item, requireTexture);
  if (item.events?.onConsume && !item.food) throw Error("onConsume requires food: " + item.id);
  if (item.events?.onUseComplete && !item.food && !item.use?.durationTicks)
    throw Error("onUseComplete requires a positive use duration: " + item.id);
  if ((item.events?.onEquip || item.events?.onUnequip) && !item.equipment)
    throw Error("Equipment hooks require equipment: " + item.id);
}
