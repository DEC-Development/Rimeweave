import type { ItemDefinition, ProjectileDefinition } from "../../../sdk/item.mts";

export const maxUseTicks = 72000;
export function chargeTicks(item: ItemDefinition): number {
  return (
    item.ranged?.chargeTicks ??
    (item.ranged ? (item.ranged.kind === "bow" ? 20 : 25) : (item.throwable?.chargeTicks ?? 0))
  );
}
export function projectileProfile(projectile: ProjectileDefinition) {
  return { ...projectile, speed: projectile.speed ?? 1.5, gravity: projectile.gravity ?? 0.03 };
}
