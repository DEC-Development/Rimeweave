import { world, system, type Player } from "@dec-development/rimeweave/runtime";
import "./warden.mts";
import { warning, impact, parry, grips } from "./arsenal.mts";
import { Duel, Grip, distance, fights } from "./duel.mts";
import { combatHint } from "./bar.mts";

const effects = { warning, impact, parry };
const visible = new Map<string, { text: string; age: number; sneaking: boolean }>();

function overlay(player: Player, duel?: Duel) {
  if (!duel) {
    if (visible.delete(player.id)) player.actionBar("");
    grips.delete(player.id);
    return;
  }
  const grip = grips.get(player.id) ?? new Grip();
  grips.set(player.id, grip);
  const held = player.equipment.get("mainhand")?.typeId;
  const sneaking = player.movement.sneaking;
  const last = visible.get(player.id);
  if (held === "iron_strider:sabre" && sneaking && !last?.sneaking)
    duel.clash(player, "sabre");
  if (last) last.sneaking = sneaking;
  grip.update(held === "iron_strider:breaker", sneaking);
  const text = combatHint(duel, grip);
  if (!last || last.text !== text || ++last.age >= 20) {
    player.actionBar(text);
    visible.set(player.id, { text, age: 0, sneaking });
  }
}

system.runInterval(() => {
  const online = world.getPlayers();
  const players = online.filter((p) => p.isAlive && p.gameMode !== "spectator");
  const bosses = world.getEntities("iron_strider:warden").filter((b) => b.isAlive);
  const nearest = new Map<string, Duel>();
  for (const boss of bosses) {
    let duel = fights.get(boss.id);
    if (!duel) {
      duel = new Duel(boss, (at, kind) => {
        const dimension = boss.dimension;
        world.spawnParticle(effects[kind].id, { ...at, dimension: dimension.id });
        if (kind === "impact")
          dimension.playSound(
            { bedrock: "random.explode", java: "minecraft:entity.generic.explode" },
            at,
            { volume: 0.8, pitch: 0.77 },
          );
        if (kind === "parry")
          dimension.playSound(
            { bedrock: "random.anvil_land", java: "minecraft:block.anvil.land" },
            at,
            { volume: 0.8, pitch: 1.35 },
          );
      });
      fights.set(boss.id, duel);
    }
    const center = boss.position;
    const nearby = players
      .filter((p) => p.dimension.id === boss.dimension.id && distance(p.position, center) <= 22)
      .sort((a, b) => distance(a.position, center) - distance(b.position, center));
    duel.tick(nearby);
    for (const p of nearby) {
      const other = nearest.get(p.id);
      if (!other || distance(center, p.position) < distance(other.boss.position, p.position))
        nearest.set(p.id, duel);
    }
  }
  for (const id of fights.keys()) if (!bosses.some((b) => b.id === id)) fights.delete(id);
  for (const id of visible.keys())
    if (!online.some((p) => p.id === id)) {
      visible.delete(id);
      grips.delete(id);
    }
  for (const p of online) overlay(p, nearest.get(p.id));
}, 1);
