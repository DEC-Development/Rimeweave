import { defineItem } from "@dec-development/rimeweave/item";
import { particles, vec, world, type Player } from "@dec-development/rimeweave/runtime";
import { chime, whaleId } from "./whale.mts";
import { connect, halo } from "./starlight.mts";

particles.setLimits({ maxParticles: 1600, maxEmittersPerTick: 96 });

function callWhale(player: Player) {
  const { x, z } = player.viewDirection;
  const forward = vec.normalize(vec.of(x, 0, z));
  const eye = player.eyePosition;
  const target = vec.add(eye, vec.add(vec.scale(forward, 11), vec.of(0, 1.2, 0)));
  const dimension = player.dimension;
  if (!vec.length(forward) || dimension.raycastBlock(eye, vec.subtract(target, eye), 14)
    || dimension.raycastBlock(target, vec.of(0, 1, 0), 7)) {
    player.sendMessage("找一片开阔的天空，朝地平线使用罗盘。");
    return;
  }
  const whale = dimension.spawnEntity(whaleId, target);
  whale.rotation = { yaw: player.rotation.yaw + 180, pitch: 0 };
  player.data.set("guide", whale.id);
  halo(dimension.id, target, 3.8);
  whale.playSound(chime, { pitch: 0.5 });
  player.sendMessage("夜航鲸回应了你。用罗盘分别点亮两侧的鳍。");
}

export const compass = defineItem({
  id: "compass",
  displayName: "星潮罗盘",
  texture: "textures/item/compass",
  maxStackSize: 1,
  cooldown: 6,
  onUse(_item, player) {
    const id = player.data.get<string>("guide");
    const whale = id ? world.getEntity(id) : undefined;
    if (!whale || whale.typeId !== whaleId || !whale.isAlive ||
      whale.dimension.id !== player.dimension.id || vec.distance(whale.position, player.position) > 32)
      return callWhale(player);
    if (whale.actions?.isRunning("sail")) return;
    const hit = whale.model?.raycast({
      origin: player.eyePosition, direction: player.viewDirection, distance: 32,
    }, player.dimension);
    const lit = whale.data.get<number>("lit") ?? 0;
    if (!hit || !["west", "east", "crown"].includes(hit.bone)) {
      player.sendMessage(lit === 3 ? "瞄准额前的金色星核。" : "瞄准两侧发光的鳍。");
      return;
    }
    if (hit.bone === "crown") {
      if (lit !== 3) return player.sendMessage("星核还在沉睡，先点亮双鳍。");
      if (!whale.actions?.start("sail")) return;
      const voyages = (player.data.get<number>("voyages") ?? 0) + 1;
      player.data.set("voyages", voyages);
      player.sendMessage("星图已合拢 · 第 " + voyages + " 次夜航");
    } else {
      const bit = hit.bone === "west" ? 1 : 2;
      if (lit & bit) return player.sendMessage(lit === 3 ? "点亮额前的星核。" : "这侧已经亮了，试试另一侧。");
      whale.data.set("lit", lit | bit);
      whale.playSound(chime, { pitch: lit ? 1.5 : 0.75 });
      player.sendMessage(lit ? "双鳍已亮。瞄准额前的金色星核。" : "星光已连接 · 还差另一侧");
    }
    connect(player.dimension.id, vec.add(player.eyePosition, player.viewDirection), hit.position);
    halo(player.dimension.id, hit.position, 0.85);
  },
});
