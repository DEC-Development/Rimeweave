import type { ItemPlan, ProjectilePlan } from "../../../sdk/content-plan.mts";

import type { ContentDefinitions } from "../content.mts";

export const maxUseTicks = 72000;
export function chargeTicks(item: ItemPlan): number {
  return (
    item.ranged?.chargeTicks ??
    (item.ranged ? (item.ranged.kind === "bow" ? 20 : 25) : (item.throwable?.chargeTicks ?? 0))
  );
}
export function projectileProfile(projectile: ProjectilePlan) {
  return { ...projectile, speed: projectile.speed ?? 1.5, gravity: projectile.gravity ?? 0.03 };
}

export function projectileDamageStages(projectile: ProjectilePlan): readonly number[] {
  const growth = projectile.damageGrowth;
  return growth
    ? Array.from({ length: growth.steps + 1 }, (_, i) =>
        Math.floor(projectile.damage * growth.multiplier ** i),
      )
    : [projectile.damage];
}

export function ammunitionIds(item: ItemPlan): readonly string[] {
  const ammo = item.ranged?.ammunition ?? "minecraft:arrow";
  return typeof ammo === "string" ? [ammo] : ammo;
}

export function ammunitionIdentifier(namespace: string, id: string) {
  return id.includes(":") ? id : namespace + ":" + id;
}

export function rangedAppearance(item: ItemPlan) {
  const appearance = item.ranged?.appearance;
  if (!appearance) return undefined;
  const base = item.texture.replace(/\.png$/, "");
  const pulling =
    typeof appearance.pulling === "number"
      ? Array.from(
          { length: appearance.pulling },
          (_, i) => `${base}_pulling_${i + 1}` as `textures/${string}`,
        )
      : appearance.pulling;
  return {
    pulling,
    loaded:
      appearance.loaded === true ? (`${base}_loaded` as `textures/${string}`) : appearance.loaded,
  };
}

/** Native vanilla arrows and registered custom ammunition use the same ordered selection plan. */
export function ammunitionProfiles(
  namespace: string,
  content: ContentDefinitions,
  item: ItemPlan,
) {
  return (item.ranged ? ammunitionIds(item) : [item.id]).map((id) => {
    if (id === "minecraft:arrow")
      return { item: id, projectile: id, speed: item.ranged?.kind === "crossbow" ? 3.15 : 3 };
    const ammo = content.items.find((value) => value.id === id)!;
    const definition = projectileProfile(
      content.projectiles!.find((p) => p.id === ammo.projectile)!,
    );
    return {
      item: ammunitionIdentifier(namespace, id),
      projectile: namespace + ":" + definition.id,
      speed: definition.speed,
      gravity: definition.gravity,
      damage: definition.damage,
    };
  });
}
