import { existsSync } from "node:fs";
import { join } from "node:path";
import type { ItemPlan, ProjectilePlan } from "../../../sdk/content-plan.mts";
import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../content.mts";
import type { ContentAssets } from "../content/shared.mts";
import type { toolProfile } from "../tools/tool-profile.mts";
import {
  ammunitionIds,
  chargeTicks,
  projectileDamageStages,
  rangedAppearance,
} from "./projectiles.mts";

export function validateProjectiles(
  c: Config,
  projectiles: readonly ProjectilePlan[],
  ids: ReadonlySet<string>,
  assets: ContentAssets,
) {
  const projectileIds = new Set<string>();
  for (const projectile of projectiles) {
    if (
      !projectile ||
      typeof projectile.id !== "string" ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(projectile.id) ||
      projectileIds.has(projectile.id)
    )
      throw Error("Invalid or duplicate projectile id: " + projectile?.id);
    projectileIds.add(projectile.id);
    if (
      projectile.igniteTicks !== undefined &&
      (!Number.isInteger(projectile.igniteTicks) ||
        projectile.igniteTicks < 0 ||
        projectile.igniteTicks > 12000)
    )
      throw Error("Invalid projectile ignition: " + projectile.id);
    if (projectile.damageGrowth) {
      const { multiplier, steps, intervalTicks = 1 } = projectile.damageGrowth;
      if (
        !Number.isFinite(multiplier) ||
        multiplier < 1 ||
        !Number.isInteger(steps) ||
        steps < 1 ||
        steps > 120 ||
        !Number.isInteger(intervalTicks) ||
        intervalTicks < 1 ||
        steps * intervalTicks >= 1200 ||
        projectileDamageStages(projectile).some((d) => !Number.isFinite(d) || d > 32767)
      )
        throw Error("Invalid projectile damage growth: " + projectile.id);
    }
    for (const inertia of [projectile.inertia, projectile.liquidInertia])
      if (inertia !== undefined && (!Number.isFinite(inertia) || inertia < 0 || inertia > 2))
        throw Error("Invalid projectile inertia: " + projectile.id);
    if (
      projectile.lifetimeTicks !== undefined &&
      (!Number.isSafeInteger(projectile.lifetimeTicks) || projectile.lifetimeTicks < 1)
    )
      throw Error("Invalid projectile lifetime: " + projectile.id);
    const texture = projectile.texture;
    if (
      typeof texture !== "string" ||
      !/^textures\/[a-z0-9_./-]+$/.test(texture) ||
      texture.split("/").includes("..") ||
      !assets ||
      assets.legacy ||
      !existsSync(join(assets.root, texture.endsWith(".png") ? texture : texture + ".png"))
    )
      throw Error("Missing or invalid projectile texture: " + projectile.id);
    if (
      !Number.isFinite(projectile.damage) ||
      projectile.damage < 0 ||
      projectile.damage > 32767 ||
      (projectile.speed !== undefined &&
        (!Number.isFinite(projectile.speed) || projectile.speed < 0 || projectile.speed > 10)) ||
      (projectile.gravity !== undefined &&
        (!Number.isFinite(projectile.gravity) || projectile.gravity < 0 || projectile.gravity > 1))
    )
      throw Error("Invalid projectile physics: " + projectile.id);
    for (const [hook, callback] of Object.entries(projectile.events ?? {})) {
      if (
        !["onLaunch", "onHitEntity", "onHitBlock"].includes(hook) ||
        typeof callback !== "function"
      )
        throw Error("Invalid projectile hook: " + hook);
      if (c.mode !== "runtime")
        throw Error("Projectile callbacks require runtime mode: " + projectile.id);
    }
    if (ids.has("rw_projectile_" + projectile.id))
      throw Error("Reserved projectile render item identifier: " + projectile.id);
  }
  return projectileIds;
}

export function validateRangedItem(
  item: ItemPlan,
  definitions: ContentDefinitions,
  projectileIds: ReadonlySet<string>,
  tool: ReturnType<typeof toolProfile>,
  durability: number | undefined,
) {
  if (item.projectile && !projectileIds.has(item.projectile))
    throw Error("Unknown projectile: " + item.projectile);
  if (item.ranged || item.throwable) {
    if (
      tool ||
      item.food ||
      item.equipment ||
      item.use?.durationTicks ||
      item.use?.animation ||
      (item.ranged && item.throwable)
    )
      throw Error("Conflicting ranged item behavior: " + item.id);
    const ticks = chargeTicks(item);
    if (!Number.isInteger(ticks) || ticks < (item.ranged ? 1 : 0) || ticks > 1200)
      throw Error("Invalid charge duration: " + item.id);
    if (item.ranged) {
      if (!["bow", "crossbow"].includes(item.ranged.kind) || item.projectile)
        throw Error("Invalid ranged weapon: " + item.id);
      const ids = ammunitionIds(item);
      if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
        throw Error("Invalid ammunition list: " + item.id);
      for (const id of ids) {
        if (id === "minecraft:arrow") continue;
        const ammunition = definitions.items.find((ammo) => ammo.id === id);
        if (
          !ammunition?.projectile ||
          !projectileIds.has(ammunition.projectile) ||
          ammunition.ranged
        )
          throw Error("Ranged weapons require a registered projectile ammunition item: " + item.id);
      }
      const enchantability = item.ranged.enchantability ?? 1;
      if (!Number.isInteger(enchantability) || enchantability < 0 || enchantability > 255)
        throw Error("Invalid ranged enchantability: " + item.id);
    } else if (!item.projectile || durability)
      throw Error("Throwable requires a projectile and a consumable item stack: " + item.id);
    if (item.events?.onUseComplete)
      throw Error("Use onChargeRelease for charged ranged items: " + item.id);
  }
  if ((item.events?.onChargeStart || item.events?.onChargeRelease) && !chargeTicks(item))
    throw Error("Charge callbacks require a charged item: " + item.id);
}

export function validateRangedAppearance(item: ItemPlan, requireTexture: (path: string) => void) {
  if (item.ranged?.appearance) {
    const appearance = item.ranged.appearance;
    const count =
      typeof appearance.pulling === "number" ? appearance.pulling : appearance.pulling?.length;
    if (!Number.isInteger(count) || count < 1 || count > 16 || item.model)
      throw Error(
        "Ranged texture frames require a sprite item with one to sixteen pulling textures: " +
          item.id,
      );
    if (appearance.loaded && item.ranged.kind !== "crossbow")
      throw Error("Loaded texture requires a crossbow: " + item.id);
    const frames = rangedAppearance(item)!;
    for (const texture of frames.pulling) requireTexture(texture);
    if (frames.loaded) requireTexture(frames.loaded);
  }
}
