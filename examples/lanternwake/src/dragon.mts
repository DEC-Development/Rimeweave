import { defineEntity, motion, surface, type VisualProperty } from "@dec-development/rimeweave/entity";
import { defineItem } from "@dec-development/rimeweave/item";
import { vec, world } from "@dec-development/rimeweave/runtime";
import { halo, light } from "./starlight.mts";

const dragonId = "lanternwake:star_dragon";
const lap = 320;
const spine = motion.trailRig(
  "head", "neck", "shoulders", "chest", "rib", "back", "waist",
  "coil", "hips", "haunch", "tail_a", "tail_b", "tail_c", "comet",
);

// 两次穿过中心时相差八格高度。只给龙头指定航线。
function orbit(tick: number) {
  const t = 2 * Math.PI * tick / lap;
  return vec.of(14 * Math.sin(t), 4 * Math.cos(t) + 1.4 * Math.sin(3*t), 7 * Math.sin(2*t));
}

export const dragonPearl = defineItem({
  id: "dragon_pearl",
  displayName: "星神龙珠",
  texture: "textures/item/dragon_pearl",
  maxStackSize: 1,
  cooldown: 10,
  onUse(_item, player) {
    const id = player.data.get<string>("dragon");
    const previous = id && world.getEntity(id);
    if (previous && previous.isAlive && previous.typeId === dragonId) {
      halo(previous.dimension.id, previous.position, 2);
      previous.remove();
      return;
    }
    const start = vec.add(player.position, vec.of(0, 12, 0));
    const dragon = player.dimension.spawnEntity(dragonId, start);
    player.data.set("dragon", dragon.id);
    halo(player.dimension.id, start, 2);
  },
});

export const starDragon = defineEntity({
  id: "star_dragon",
  health: 120,
  size: { width: 1.6, height: 1.5 },
  spawnable: false,
  gravity: false,
  navigation: "fly",
  client: {
    geometry: "geometry.lanternwake.star_dragon",
    texture: "textures/entity/star_dragon",
    properties: spine.properties,
    render: {
      material: surface.material(surface.cutout(), surface.unlit()),
      layers: [{ texture: "textures/entity/dragon_glow", material: surface.material(surface.glow()) }],
    },
    clips: {
      flight: motion.loop(motion.clip(40,
        ...spine.tracks,
        motion.rotate("jaw", motion.at(0, 2, 0, 0), motion.smooth(20, 12, 0, 0), motion.at(40, 2, 0, 0)),
      )),
    },
  },
  actions: { idle: { play: "flight" } },
  on: {
    load(self, resources) {
      let tick = self.data.get<number>("flight_tick") ?? 0;
      const center = vec.subtract(self.position, orbit(tick));
      const headAt = (time: number) => vec.add(center, orbit(time));
      // 模型中相邻关节相隔 20 像素。预填半圈，让刚出现的龙也能自然盘曲。
      const trail = motion.trail(spine.bones.map(() => 20 / 16));
      for (let i = tick - lap / 2; i < tick; i++) trail.record(headAt(i));
      const angles = new Map<VisualProperty<number>, number>();
      function pose() {
        const { points, rotations, yaw } = trail.advance(headAt(tick));
        // 交给原生移动系统做帧间插值。仅在受阻、被击退等偏离航线时复位。
        let head = self.position;
        if (vec.distance(head, points[0]) > 0.8) {
          head = points[0];
          self.teleport({ ...head, dimension: self.dimension.id });
        }
        self.velocity = vec.subtract(headAt(tick + 1), head);
        self.rotation = { yaw, pitch: 0 };
        rotations.forEach(([pitch, turn], i) => {
          const [x, y] = spine.channels[i];
          angles.set(x, pitch);
          angles.set(y, turn);
        });
        self.visuals.apply(angles);
        if (tick % 2 === 0) light(self.dimension.id, points[spine.bones.length], "mint", 0.38);
        if (tick % 6 === 0) light(self.dimension.id, points[7], "honey", 0.22);
      }
      pose();
      resources.interval(() => {
        if (!self.isAlive) return;
        if (++tick >= 2 * lap) {
          halo(self.dimension.id, self.position, 3);
          return self.remove();
        }
        self.data.set("flight_tick", tick);
        pose();
      }, 1);
    },
  },
});
