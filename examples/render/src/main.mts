import { render } from "@dec-development/rimeweave/render";
import "./fold-key.mts";
import type { Scene } from "@dec-development/rimeweave/render";
import { system, vec, world, type Player } from "@dec-development/rimeweave/runtime";
import { gates } from "./gates.mts";
import { lookingGlass } from "./looking-glass.mts";
import { turntable } from "./turntable.mts";

function selectedScene(player: Player) {
  switch (player.equipment.get("mainhand")?.typeId) {
    case "minecraft:amethyst_shard":
      return render.supportsWorldView ? undefined : gates;
    case "minecraft:compass":
      return lookingGlass;
    case "minecraft:clock":
      return turntable;
  }
}

function open(player: Player, create: (player: Player) => Pick<Scene, "show" | "dispose">) {
  const scene = create(player);
  const dimension = player.dimension.id;
  const start = player.position;
  scene.show(player);
  return {
    create,
    scene,
    inRange: (viewer: Player) =>
      viewer.dimension.id === dimension && vec.distance(start, viewer.position) <= 12,
  };
}

const active = new Map<string, ReturnType<typeof open>>();

function close(id: string) {
  active.get(id)?.scene.dispose();
  active.delete(id);
}

system.runInterval(() => {
  const disconnected = new Set(active.keys());
  for (const listed of world.getPlayers()) {
    const player = render.supportsWorldView ? world.getPlayer(listed.id) : listed;
    if (!player) continue;
    disconnected.delete(player.id);
    const current = active.get(player.id);
    const create = selectedScene(player);
    if (current && current.create === create && current.inRange(player)) continue;
    if (current) close(player.id);
    if (create) active.set(player.id, open(player, create));
  }
  for (const id of disconnected) close(id);
}, 4);
