import { hud, type Player } from "@dec-development/rimeweave/runtime";
import { At, definePlayerHud, Image, Stack } from "@dec-development/rimeweave/ui";
import { HealthBar, Crystal, Skill } from "./vitals.mts";

function levelProgress(player: Player) {
  const { points, nextLevelPoints } = player.experience;
  return points / Math.max(1, nextLevelPoints);
}

export const winter = definePlayerHud({
  id: "vitals",
  anchor: "top_left",
  preview: { health: 16, maximum: 20, mana: 74, experience: 0.63, weapon: 0.55, armor: 0.85 },

  render(player) {
    const health = player.health ?? 0;
    const maximum = player.maxHealth ?? 20;
    const mana = player.data.get<number>("mana") ?? 100;
    const experience = levelProgress(player);
    const weapon = player.data.get<number>("weaponReady") ?? 1;
    const armor = player.data.get<number>("armorReady") ?? 1;

    return Stack([
      Image("textures/winter/frame.png", 230, 120),
      At(30, 55, Skill("sword", weapon)),
      At(58, 55, Skill("armor", armor)),
      Image("textures/winter/emblems.png", 230, 120),
      At(72, 35, HealthBar(health, maximum)),
      At(33, 19, Crystal(mana, experience)),
    ]);
  },
});

hud.mount(winter);
