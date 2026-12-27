import type { DamageCause } from "../../../../sdk/game.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import { nativeDamageCauses } from "../../../compiler/entities/resistance.mts";
export function bedrockResistanceTriggers(entity: EntityPlan, namespace: string) {
  const hurt = entity.triggers?.hurt;
  const entries = Object.entries(entity.damageResistance ?? {}).flatMap(([cause, value]) =>
    nativeDamageCauses[cause as DamageCause].map((native) => ({
      cause: native,
      deals_damage: value !== 1,
      damage_multiplier: 1 - value,
      ...(hurt && value !== 1
        ? { on_damage: { event: namespace + ":" + hurt, target: "self" } }
        : {}),
    })),
  );
  return [
    ...entries,
    ...(hurt
      ? [{ deals_damage: true, on_damage: { event: namespace + ":" + hurt, target: "self" } }]
      : []),
  ];
}
