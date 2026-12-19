import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../content.mts";
import type {
  NativeAttribute,
  AttributeBonus,
  AttributeOperation,
} from "../../../sdk/attributes.mts";
import type {
  EnchantmentDefinition,
  EnchantmentSlot,
  EnchantmentTarget,
} from "../../../sdk/enchantments.mts";
import { toolProfile } from "../tools/tool-profile.mts";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { projectAssets } from "../../project/assets.mts";

export const javaAttributes: Record<NativeAttribute, [string, string]> = {
  maxHealth: ["MAX_HEALTH", "minecraft:generic.max_health"],
  movementSpeed: ["MOVEMENT_SPEED", "minecraft:generic.movement_speed"],
  attackDamage: ["ATTACK_DAMAGE", "minecraft:generic.attack_damage"],
  attackSpeed: ["ATTACK_SPEED", "minecraft:generic.attack_speed"],
  armor: ["ARMOR", "minecraft:generic.armor"],
  armorToughness: ["ARMOR_TOUGHNESS", "minecraft:generic.armor_toughness"],
  knockbackResistance: ["KNOCKBACK_RESISTANCE", "minecraft:generic.knockback_resistance"],
  followRange: ["FOLLOW_RANGE", "minecraft:generic.follow_range"],
  luck: ["LUCK", "minecraft:generic.luck"],
};
export const javaOperations: Record<AttributeOperation, [string, string]> = {
  add: ["ADD_VALUE", "add_value"],
  multiplyBase: ["ADD_MULTIPLIED_BASE", "add_multiplied_base"],
  multiplyTotal: ["ADD_MULTIPLIED_TOTAL", "add_multiplied_total"],
};
const targetSlots: Record<EnchantmentTarget, EnchantmentSlot> = {
  sword: "mainhand",
  axe: "mainhand",
  pickaxe: "mainhand",
  shovel: "mainhand",
  hoe: "mainhand",
  bow: "mainhand",
  crossbow: "mainhand",
  head: "head",
  chest: "chest",
  legs: "legs",
  feet: "feet",
};
export function enchantmentPlan(
  c: Config,
  content: ContentDefinitions,
  definition: EnchantmentDefinition,
) {
  const target = definition.target,
    slot = targetSlots[target];
  const armor = { head: "helmet", chest: "chestplate", legs: "leggings", feet: "boots" } as const;
  const vanilla =
    target === "bow" || target === "crossbow"
      ? ["minecraft:" + target]
      : target in armor
        ? ["leather", "chainmail", "iron", "golden", "diamond", "netherite"].map(
            (t) => "minecraft:" + t + "_" + armor[target as keyof typeof armor],
          )
        : ["wooden", "stone", "iron", "golden", "diamond", "netherite"].map(
            (t) => "minecraft:" + t + "_" + target,
          );
  const custom = content.items
    .filter(
      (i) =>
        toolProfile(i)?.kind === target ||
        i.ranged?.kind === target ||
        i.equipment?.slot === target,
    )
    .map((i) => c.id + ":" + i.id);
  return { id: definition.id, slot, items: [...vanilla, ...custom], maxLevel: definition.maxLevel };
}
export function enchantmentPlans(c: Config, content: ContentDefinitions) {
  return (content.enchantments ?? []).map((e) => enchantmentPlan(c, content, e));
}
export function validateStatus(c: Config, content: ContentDefinitions) {
  const ids = (values: readonly { id: string }[]) => {
    const seen = new Set<string>();
    for (const v of values) {
      if (!v || typeof v.id !== "string" || !/^[a-z][a-z0-9_]{0,63}$/.test(v.id) || seen.has(v.id))
        throw Error("Invalid or duplicate status id: " + v?.id);
      seen.add(v.id);
    }
    return seen;
  };
  const attributes = content.attributes ?? [],
    effects = content.effects ?? [],
    enchantments = content.enchantments ?? [],
    attributeIds = ids(attributes);
  ids(effects);
  ids(enchantments);
  for (const a of attributes)
    if (
      !Number.isFinite(a.defaultValue) ||
      (a.min !== undefined && !Number.isFinite(a.min)) ||
      (a.max !== undefined && !Number.isFinite(a.max)) ||
      (a.min ?? -Infinity) > a.defaultValue ||
      (a.max ?? Infinity) < a.defaultValue
    )
      throw Error("Invalid attribute bounds: " + a.id);
  function bonuses(
    modifiers: readonly AttributeBonus[] | undefined,
    id: string,
    maxLevel: number,
    uniqueNative = false,
  ) {
    const native = new Set<string>();
    if (modifiers !== undefined && !Array.isArray(modifiers))
      throw Error("Invalid attribute modifiers: " + id);
    for (const m of modifiers ?? []) {
      if (
        !m ||
        !Object.hasOwn(javaOperations, m.operation) ||
        !Number.isFinite(m.amount) ||
        Math.abs(m.amount) > 1e6 ||
        (m.operation === "multiplyTotal" && m.amount * maxLevel < -1)
      )
        throw Error("Invalid attribute modifier: " + id);
      if (typeof m.attribute === "string") {
        if (uniqueNative && native.has(m.attribute))
          throw Error("Duplicate native effect attribute: " + id + "." + m.attribute);
        native.add(m.attribute);
        if (!Object.hasOwn(javaAttributes, m.attribute))
          throw Error("Unknown native attribute: " + m.attribute);
        if (c.targets.includes("bedrock") && m.attribute !== "movementSpeed")
          throw Error(
            "Bedrock cannot modify native attribute " +
              m.attribute +
              "; use a custom SDK attribute: " +
              id,
          );
        if (
          c.targets.includes("netease") &&
          ![
            "movementSpeed",
            "maxHealth",
            "attackDamage",
            "knockbackResistance",
            "followRange",
            "luck",
            "attackSpeed",
          ].includes(m.attribute)
        )
          throw Error("NetEase modifier unavailable: " + m.attribute);
      } else if (!m.attribute || !attributeIds.has(m.attribute.id))
        throw Error("Unknown custom attribute in " + id);
      else if (c.mode !== "runtime")
        throw Error("Custom attribute modifiers require runtime mode: " + id);
    }
  }
  function callbacks(value: object | undefined, allowed: readonly string[], id: string) {
    for (const [hook, fn] of Object.entries(value ?? {})) {
      if (!allowed.includes(hook) || typeof fn !== "function")
        throw Error("Invalid status event: " + id + "." + hook);
      if (c.mode !== "runtime") throw Error("Status code hooks require runtime mode: " + id);
    }
  }
  for (const e of effects) {
    if (e.displayName !== undefined && (!e.displayName.trim() || /[\r\n]/.test(e.displayName)))
      throw Error("Invalid effect display name: " + e.id);
    if (
      !Number.isInteger(e.durationTicks) ||
      e.durationTicks < 1 ||
      e.durationTicks > 20_000_000 ||
      !Number.isInteger(e.maxStacks ?? 1) ||
      (e.maxStacks ?? 1) < 1 ||
      (e.maxStacks ?? 1) > 255 ||
      !["replace", "refresh", "extend", "stack"].includes(e.stacking ?? "refresh") ||
      !["beneficial", "harmful", "neutral"].includes(e.category ?? "neutral") ||
      !Number.isInteger(e.color ?? 0xffffff) ||
      (e.color ?? 0) < 0 ||
      (e.color ?? 0) > 0xffffff ||
      !Number.isInteger(e.tickInterval ?? 20) ||
      (e.tickInterval ?? 20) < 1
    )
      throw Error("Invalid effect definition: " + e.id);
    if (e.icon) {
      const assets = projectAssets(c),
        p = e.icon.endsWith(".png") ? e.icon : e.icon + ".png";
      if (
        !/^textures\/[a-z0-9_./-]+$/.test(e.icon) ||
        e.icon.split("/").includes("..") ||
        !assets ||
        assets.legacy ||
        !existsSync(join(assets.root, p))
      )
        throw Error("Missing effect icon: " + e.id);
    }
    if (c.targets.includes("netease") && !e.icon)
      throw Error("NetEase custom effect requires an icon: " + e.id);
    callbacks(e.events, ["onApply", "onRefresh", "onRemove", "onTick"], e.id);
    bonuses(e.modifiers, e.id, e.maxStacks ?? 1, true);
  }
  for (const e of enchantments) {
    if (e.displayName !== undefined && (!e.displayName.trim() || /[\r\n]/.test(e.displayName)))
      throw Error("Invalid enchantment display name: " + e.id);
    if (
      !Object.hasOwn(targetSlots, e.target) ||
      !Number.isInteger(e.maxLevel) ||
      e.maxLevel < 1 ||
      e.maxLevel > 255 ||
      !Number.isInteger(e.weight ?? 10) ||
      (e.weight ?? 10) < 1 ||
      (e.weight ?? 10) > 1024 ||
      !Number.isInteger(e.anvilCost ?? 1) ||
      (e.anvilCost ?? 1) < 0
    )
      throw Error("Invalid enchantment: " + e.id);
    callbacks(e.events, ["onApply", "onRemove", "onEquip", "onUnequip", "onHit"], e.id);
    bonuses(e.modifiers, e.id, e.maxLevel);
  }
  for (const item of content.items)
    for (const grant of item.food?.effects ?? []) {
      const effect = effects.find((e) => e.id === grant.effect?.id);
      if (!effect) throw Error("Food references an unregistered effect: " + item.id);
      const duration = grant.durationTicks ?? effect.durationTicks,
        stacks = grant.stacks ?? 1,
        chance = grant.chance ?? 1;
      if (
        !Number.isInteger(duration) ||
        duration < 1 ||
        duration > 20_000_000 ||
        !Number.isInteger(stacks) ||
        stacks < 1 ||
        stacks > (effect.maxStacks ?? 1) ||
        !Number.isFinite(chance) ||
        chance < 0 ||
        chance > 1
      )
        throw Error("Invalid food effect: " + item.id);
      if (c.targets.includes("netease") && duration % 20)
        throw Error("NetEase food effect duration must be a whole second: " + item.id);
    }
}
