import type { Duel, Grip } from "./duel.mts";

function meter(value: number, color: string) {
  const filled = Math.round(value * 10);
  return color + "|".repeat(filled) + "§8" + "|".repeat(10 - filled);
}

export function combatHint(duel: Duel, grip: Grip) {
  const phase = duel.second ? "§bII 流刃" : "§6I 沉星";
  const health = Math.ceil(duel.boss.health ?? 0);
  const windup = duel.progress ? "  " + meter(duel.progress, "§e") : "";
  const charge = grip.ticks ? "  §b锤 " + meter(grip.ticks / 12, "§b") : "";
  return `${phase}  §c${health}  §f${duel.warning}${windup}${charge}`;
}
