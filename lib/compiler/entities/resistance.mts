import type { DamageCause } from "../../../sdk/game.mts";

export const nativeDamageCauses: Record<DamageCause, readonly string[]> = {
  generic: ["none"],
  melee: ["entity_attack"],
  projectile: ["projectile"],
  magic: ["magic", "wither"],
  fire: ["fire", "fire_tick", "lava", "campfire", "soul_campfire", "magma"],
  fall: ["fall"],
  explosion: ["block_explosion", "entity_explosion"],
};
