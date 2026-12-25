import "./dragon.mts";
import { defineItem } from "@dec-development/rimeweave/item";
import {
  particles,
  vec,
  world,
  type Entity,
  type Player,
} from "@dec-development/rimeweave/runtime";
import { chime, litFins, markFin, warmth, whale as whaleType, whaleId, type Fin } from "./whale.mts";
import { connect, halo } from "./starlight.mts";

const compassRange = 32;
particles.setLimits({ maxParticles: 1600, maxEmittersPerTick: 96 });

export const compass = defineItem({
  id: "compass",
  wiki: { intent: "召唤夜航鲸，并通过模型上的部位引导它启航。", notes: "瞄准鲸鳍或星核，距离不超过 32 格。" },
  displayName: "星潮罗盘",
  texture: "textures/item/compass",
  maxStackSize: 1,
  cooldown: 6,
  onUse(_item, player) {
    const whale = findGuide(player);
    if (!whale) return summonWhale(player);
    if (whale.actions?.isRunning("sail")) return;

    const ray = {
      origin: player.eyePosition,
      direction: player.viewDirection,
      distance: compassRange,
    };
    const hit = whale.model?.raycast(ray, player.dimension);
    switch (hit?.bone) {
      case "west":
      case "east":
        if (!lightFin(player, whale, hit.bone)) return;
        break;
      case "crown":
        if (!startVoyage(player, whale)) return;
        break;
      default:
        return player.sendMessage(
          litFins(whale) === "both" ? "瞄准额前的金色星核。" : "瞄准两侧发光的鳍。",
        );
    }

    const dimension = player.dimension.id;
    connect(dimension, vec.add(ray.origin, ray.direction), hit.position);
    halo(dimension, hit.position, 0.85);
  },
});

function findGuide(player: Player) {
  const id = player.data.get<string>("guide");
  if (!id) return;

  const whale = world.getEntity(id);
  if (!whale?.isAlive || whale.typeId !== whaleId) return;
  if (whale.dimension.id !== player.dimension.id) return;
  if (vec.distance(whale.position, player.position) > compassRange) return;
  return whale;
}

function summonWhale(player: Player) {
  const { dimension, eyePosition, viewDirection } = player;
  const forward = vec.normalize(vec.of(viewDirection.x, 0, viewDirection.z));
  const offset = vec.add(vec.scale(forward, 11), vec.of(0, 1.2, 0));
  const target = vec.add(eyePosition, offset);

  // 留出鲸身的长度和起飞时需要的净空。
  if (
    !vec.length(forward) ||
    dimension.raycastBlock(eyePosition, offset, 14) ||
    dimension.raycastBlock(target, vec.of(0, 1, 0), 7)
  ) {
    return player.sendMessage("找一片开阔的天空，朝地平线使用罗盘。");
  }

  const whale = dimension.spawnEntity(whaleType, target);
  whale.rotation = { yaw: player.rotation.yaw + 180, pitch: 0 };
  player.data.set("guide", whale.id);
  const view = whale.visuals.for(player);
  if (view.supported) view.set(warmth, 0.15);
  halo(dimension.id, target, 3.8);
  whale.playSound(chime, { pitch: 0.5 });
  player.sendMessage("夜航鲸回应了你。用罗盘分别点亮两侧的鳍。");
}

function lightFin(player: Player, whale: Entity, side: Fin) {
  const lit = litFins(whale);
  if (lit === "both" || lit === side) {
    player.sendMessage(lit === "both" ? "点亮额前的星核。" : "这侧已经亮了，试试另一侧。");
    return false;
  }

  const first = lit === "dark";
  markFin(whale, first ? side : "both");
  const view = whale.visuals.for(player);
  if (view.supported) view.set(warmth, first ? 0.55 : 0.9);
  whale.playSound(chime, { pitch: first ? 0.75 : 1.5 });
  player.sendMessage(first ? "星光已连接 · 还差另一侧" : "双鳍已亮。瞄准额前的金色星核。");
  return true;
}

function startVoyage(player: Player, whale: Entity) {
  if (litFins(whale) !== "both") {
    player.sendMessage("星核还在沉睡，先点亮双鳍。");
    return false;
  }
  if (!whale.actions?.start("sail")) return false;

  const view = whale.visuals.for(player);
  if (view.supported) view.reset(warmth);

  const voyages = (player.data.get<number>("voyages") ?? 0) + 1;
  player.data.set("voyages", voyages);
  player.sendMessage(`星图已合拢 · 第 ${voyages} 次夜航`);
  return true;
}
