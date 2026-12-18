import type { DamageCause } from "../../../sdk/game.mts";
import type { EntityDefinition } from "../../../sdk/entity.mts";
export function javaResistanceSource(entity: EntityDefinition) {
  const tag = (name: string) => `source.is(net.minecraft.tags.DamageTypeTags.${name})`;
  const kind = (name: string) => `source.is(net.minecraft.world.damagesource.DamageTypes.${name})`;
  const own = (name: string) =>
    `source.is(net.minecraft.tags.TagKey.create(net.minecraft.core.registries.Registries.DAMAGE_TYPE,net.minecraft.resources.ResourceLocation.parse("rimeweave:${name}")))`;
  const conditions: Record<DamageCause, string> = {
    generic: kind("GENERIC"),
    melee: [kind("MOB_ATTACK"), kind("PLAYER_ATTACK")].join("||"),
    magic: [kind("MAGIC"), kind("INDIRECT_MAGIC"), kind("WITHER")].join("||"),
    projectile: tag("IS_PROJECTILE"),
    fire: tag("IS_FIRE"),
    fall: tag("IS_FALL"),
    explosion: tag("IS_EXPLOSION"),
  };
  return (
    Object.entries(entity.damageResistance ?? {})
      .map(
        ([cause, value]) =>
          `if(${conditions[cause as DamageCause]}||${own(cause)})damage*=${1 - value}f;`,
      )
      .join("") +
    (Object.keys(entity.damageResistance ?? {}).length ? "if(damage<=0)return false;" : "")
  );
}
