import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import type { AttributeBonus } from "../../../../sdk/attributes.mts";

const slots = {
  head: "armor_head",
  chest: "armor_torso",
  legs: "armor_legs",
  feet: "armor_feet",
} as const;
const attributes: Record<string, string> = {
  maxHealth: "HEALTH",
  movementSpeed: "SPEED",
  attackDamage: "DAMAGE",
  knockbackResistance: "KNOCKBACK_RESISTANCE",
  followRange: "FOLLOW_RANGE",
  luck: "LUCK",
  attackSpeed: "ATTACK_SPEED",
};
const operations = {
  add: "OperationAddition",
  multiplyBase: "OperationMultiplyBase",
  multiplyTotal: "OperationMultiplyTotal",
};

export function neteaseStatusResources(
  c: Config,
  content: ContentDefinitions,
  files: Files,
  names: string[],
) {
  for (const effect of content.effects ?? []) {
    const identifier = c.id + ":" + effect.id,
      alias = c.id + "_" + effect.id,
      color = effect.color ?? 0xffffff;
    files["behavior_pack/netease_effects/" + alias + ".json"] = JSON.stringify(
      {
        format_version: "1.10",
        "minecraft:effect": {
          description: { identifier },
          components: {
            "minecraft:particle_color": [(color >> 16) & 255, (color >> 8) & 255, color & 255],
            "minecraft:icon": alias,
          },
        },
      },
      null,
      2,
    );
    const icon = effect.icon!;
    files["resource_pack/textures/ui/" + alias + "_effect.png"] = readFileSync(
      join(c.root, "assets", icon.endsWith(".png") ? icon : icon + ".png"),
    );
    names.push(identifier + "=" + (effect.displayName ?? effect.id));
  }
  for (const enchantment of content.enchantments ?? []) {
    const identifier = c.id + ":" + enchantment.id,
      description = "enchantment." + c.id + "." + enchantment.id;
    const target = slots[enchantment.target as keyof typeof slots] ?? enchantment.target;
    const frequency =
      (enchantment.anvilCost ?? 1) <= 1
        ? "common"
        : (enchantment.anvilCost ?? 1) <= 2
          ? "uncommon"
          : (enchantment.anvilCost ?? 1) <= 4
            ? "rare"
            : "very_rare";
    const value = {
      "netease:enchant": {
        identifier,
        description,
        primary_slots: [target],
        cost: Array.from({ length: enchantment.maxLevel }, (_, i) => 5 + i * 8),
        frequency,
        is_treasure_only: enchantment.treasure ?? false,
        is_discoverable: true,
        is_lootable: true,
        is_curse: enchantment.curse ?? false,
        max_level: enchantment.maxLevel,
      },
    };
    for (const pack of ["behavior_pack", "resource_pack"])
      files[pack + "/netease_enchants/" + enchantment.id + ".json"] = JSON.stringify(
        value,
        null,
        2,
      );
    names.push(description + "=" + (enchantment.displayName ?? enchantment.id));
  }
}

function modifiers(
  c: Config,
  kind: string,
  id: string,
  bonuses: readonly AttributeBonus[] | undefined,
) {
  return (bonuses ?? []).map((bonus, index) => {
    if (typeof bonus.attribute !== "string")
      throw Error("NetEase requires native status attributes");
    return [
      attributes[bonus.attribute],
      c.id + ":" + kind + "/" + id + "/" + index,
      bonus.amount,
      operations[bonus.operation],
      bonus.attribute === "maxHealth" ? "OperandMax" : "OperandCurrent",
    ];
  });
}

export function neteaseStatusRuntime(c: Config, content: ContentDefinitions) {
  const effects = Object.fromEntries(
    (content.effects ?? []).map((e) => [
      c.id + ":" + e.id,
      modifiers(c, "effect", e.id, e.modifiers),
    ]),
  );
  const enchants = Object.fromEntries(
    (content.enchantments ?? []).map((e) => [
      c.id + ":" + e.id,
      [
        e.target in slots ? ["head", "chest", "legs", "feet"].indexOf(e.target) : -1,
        modifiers(c, "enchant", e.id, e.modifiers),
      ],
    ]),
  );
  const foods = Object.fromEntries(
    content.items
      .filter((i) => i.food?.effects?.length)
      .map((i) => [
        c.id + ":" + i.id,
        i.food!.effects!.map((g) => [
          c.id + ":" + g.effect.id,
          (g.durationTicks ?? g.effect.durationTicks) / 20,
          g.stacks ?? 1,
          g.chance ?? 1,
          g.effect.stacking ?? "refresh",
          g.effect.maxStacks ?? 1,
        ]),
      ]),
  );
  if (!Object.keys(effects).length && !Object.keys(enchants).length) return undefined;
  return `# -*- coding: utf-8 -*-
import mod.server.extraServerApi as api
import random

EFFECTS = ${JSON.stringify(effects)}
ENCHANTMENTS = ${JSON.stringify(enchants)}
FOODS = ${JSON.stringify(foods)}
ENUM = api.GetMinecraftEnum()
FACTORY = api.GetEngineCompFactory()

def update_modifiers(entity, modifiers, level):
    attr = FACTORY.CreateAttr(entity)
    for attribute, identifier, amount, operation, operand in modifiers:
        kind = getattr(ENUM.AttrType, attribute)
        if level:
            args = (kind, identifier, amount * level, getattr(ENUM.AttributeModifierOperation, operation), getattr(ENUM.AttributeOperands, operand))
            if attr.HasModifier(kind, identifier):
                attr.UpdateModifier(*args)
            else:
                attr.AddModifier(*args)
        elif attr.HasModifier(kind, identifier):
            attr.RemoveModifier(kind, identifier)

class StatusController(object):
    def __init__(self, system):
        self.equipped = {}
        self.effects = set()
        for name, callback in (("AddEffectServerEvent", self.effect_changed), ("RefreshEffectServerEvent", self.effect_changed), ("RemoveEffectServerEvent", self.effect_removed), ("PlayerEatFoodServerEvent", self.food_eaten)):
            system.ListenForEvent(api.GetEngineNamespace(), api.GetEngineSystemName(), name, self, callback)

    def food_eaten(self, event):
        stack = event.get("itemDict") or {}
        grants = FOODS.get(stack.get("newItemName", stack.get("itemName")), [])
        if not grants:
            return
        comp = FACTORY.CreateEffect(event["playerId"])
        for identifier, duration, stacks, chance, policy, maximum in grants:
            if random.random() >= chance:
                continue
            previous = next((e for e in (comp.GetEntityEffects() or []) if e["effectName"] == identifier), None)
            if previous:
                if policy != "replace":
                    remaining = previous["duration"]
                    old_stacks = previous["amplifier"] + 1
                    stacks = min(maximum, old_stacks + stacks) if policy == "stack" else max(old_stacks, stacks)
                    duration = min(1000000, remaining + duration) if policy == "extend" else max(remaining, duration)
                comp.RemoveEffectFromEntity(identifier)
            comp.AddEffectToEntity(identifier, int(duration), stacks - 1, True)

    def effect_changed(self, event):
        identifier = event["effectName"]
        if identifier in EFFECTS:
            entity = event["entityId"]
            update_modifiers(entity, EFFECTS[identifier], event.get("effectAmplifier", 0) + 1)

    def effect_removed(self, event):
        identifier = event["effectName"]
        if identifier in EFFECTS:
            update_modifiers(event["entityId"], EFFECTS[identifier], 0)

    def tick(self):
        players = set(api.GetPlayerList())
        for player in players:
            if player not in self.effects:
                current = dict((e["effectName"], e["amplifier"] + 1) for e in (FACTORY.CreateEffect(player).GetEntityEffects() or []))
                for identifier, bonuses in EFFECTS.items():
                    update_modifiers(player, bonuses, current.get(identifier, 0))
            if not ENCHANTMENTS:
                continue
            items = FACTORY.CreateItem(player)
            previous = self.equipped.get(player, {})
            levels = {}
            equipped = {}
            for identifier, (slot, bonuses) in ENCHANTMENTS.items():
                if slot not in equipped:
                    if slot == -1:
                        stack = items.GetPlayerItem(ENUM.ItemPosType.CARRIED, 0, True)
                    else:
                        stack = items.GetPlayerItem(ENUM.ItemPosType.ARMOR, slot, True)
                    equipped[slot] = dict((stack or {}).get("modEnchantData", []))
                level = equipped[slot].get(identifier, 0)
                if previous.get(identifier) != level:
                    update_modifiers(player, bonuses, level)
                levels[identifier] = level
            self.equipped[player] = levels
        self.effects = players
        for player in list(self.equipped):
            if player not in players:
                del self.equipped[player]
`;
}
