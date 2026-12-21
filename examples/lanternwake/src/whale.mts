import { defineEntity, motion, surface } from "@dec-development/rimeweave/entity";
import { vec, type Entity } from "@dec-development/rimeweave/runtime";
import { connect, halo, light, trail } from "./starlight.mts";

export const chime = { java: "minecraft:block.note_block.chime", bedrock: "note.chime" };
export const whaleId = "lanternwake:whale";

// 只有引航人看见灯光从冷蓝逐渐转为暖金。
export const warmth = surface.property("warmth", 1);

const updateTicks = 2;
const idleTimeout = 120 * 20;
const flightDuration = 120;

// 数组顺序对应已有世界保存的 0、1、2、3。
const finStates = ["dark", "west", "east", "both"] as const;
export type Fin = "west" | "east";

export function litFins(whale: Entity) {
  const saved = whale.data.get<number>("lit") ?? 0;
  return finStates[saved] ?? "dark";
}

export function markFin(whale: Entity, state: Fin | "both") {
  whale.data.set("lit", finStates.indexOf(state));
}

export const whale = defineEntity({
  id: "whale",
  wiki: {
    title: "夜航鲸",
    intent: "一座会游向星空的灯塔。玩家用罗盘点亮双鳍，在鲸背上找到通往夜空的航线。",
    notes: "它只响应召唤者的罗盘。保持 32 格以内的距离，给起飞留出足够的净空。",
    animation: "drift",
    steps: ["朝空旷的地平线使用星潮罗盘。", "依次瞄准两侧的鳍，再点亮额前星核。", "观察夜航鲸升空。"],
  },
  health: 80,
  size: { width: 2, height: 2.4 },
  spawnable: false,
  gravity: false,
  navigation: "fly",
  client: {
    properties: [warmth],
    geometry: "geometry.lanternwake.whale",
    texture: "textures/entity/whale",
    hitboxes: ["west", "east", "crown", "body", "tail"],
    render: {
      material: surface.material(surface.cutout(), surface.unlit()),
      layers: [
        {
          texture: "textures/entity/light",
          material: surface.material(
            surface.glow(),
            surface.color(
              warmth,
              1,
              (self) => 1 - 0.6 * warmth(self),
              (self) => 0.72 + 0.26 * Math.sin(self.age * 3),
            ),
          ),
        },
      ],
    },
    clips: {
      drift: motion.loop(
        motion.clip(
          80,
          motion.move(
            "body",
            motion.at(0, 0, 0, 0),
            motion.smooth(40, 0, 6, 0),
            motion.smooth(80, 0, 0, 0),
          ),
          motion.rotate(
            "east",
            motion.at(0, 0, 0, -14),
            motion.smooth(40, 0, 0, 21),
            motion.smooth(80, 0, 0, -14),
          ),
          motion.rotate(
            "west",
            motion.at(0, 0, 0, 14),
            motion.smooth(40, 0, 0, -21),
            motion.smooth(80, 0, 0, 14),
          ),
          motion.rotate(
            "tail",
            motion.at(0, 13, 0, 0),
            motion.smooth(40, -14, 0, 0),
            motion.smooth(80, 13, 0, 0),
          ),
        ),
      ),
      dive: motion.clip(
        flightDuration,
        motion.rotate(
          "body",
          motion.at(0, 0, 0, 0),
          motion.smooth(36, -21, 0, -12),
          motion.smooth(84, -8, 0, 20),
          motion.smooth(120, -29, 0, 0),
        ),
      ),
    },
  },
  actions: {
    idle: { play: "drift" },
    sail: {
      play: ["drift", "dive"],
      duration: 125,
      timeline: [
        {
          tick: 1,
          run(self) {
            self.playSound(chime, { pitch: 1 });
          },
        },
        {
          tick: 9,
          run(self) {
            self.playSound(chime, { pitch: 1.25 });
          },
        },
        {
          tick: 17,
          run(self) {
            self.playSound(chime, { pitch: 1.5 });
          },
        },
        {
          tick: 25,
          run(self) {
            self.playSound(chime, { pitch: 2 });
          },
        },
      ],
    },
  },
  on: {
    load(self, resources) {
      let ageTicks = 0;
      let flightTicks = 0;
      resources.interval(() => {
        if (!self.isAlive) return;
        ageTicks += updateTicks;

        if (self.actions.isRunning("sail")) {
          flightTicks += updateTicks;
          if (flightTicks >= flightDuration) {
            halo(self.dimension.id, self.position, 4);
            return self.remove();
          }
          ascend(self, flightTicks);
          drawStars(self, ageTicks);
          return;
        }

        if (flightTicks > 0 || ageTicks >= idleTimeout) return self.remove();
        if (ageTicks % 6 === 0) drawStars(self, ageTicks);
      }, updateTicks);
    },
  },
});

function ascend(whale: Entity, flightTicks: number) {
  const yaw = (whale.rotation.yaw * Math.PI) / 180;
  const forward = vec.of(-Math.sin(yaw), 0, Math.cos(yaw));
  const speed = 0.12 + 0.009 * (flightTicks / updateTicks);
  const step = vec.add(vec.scale(forward, speed), vec.of(0, 0.11, 0));
  whale.teleport({ ...vec.add(whale.position, step), dimension: whale.dimension.id });
}

function drawStars(whale: Entity, ageTicks: number) {
  const pose = whale.model;
  const crown = pose?.locator("crown_light");
  if (!pose || !crown) return;

  const dimension = whale.dimension.id;
  const flying = pose.state === "sail";
  const lit = flying ? "both" : litFins(whale);
  for (const side of ["west", "east"] as const) {
    const tip = pose.locator(`${side}_light`);
    if (!tip) continue;

    if (lit !== "both" && lit !== side) {
      light(dimension, tip, "mint", 0.16);
      continue;
    }

    light(dimension, tip, "honey", 0.35);
    if (flying) trail(dimension, tip, ageTicks);
    else if (ageTicks % 48 === 0) connect(dimension, tip, crown);
  }

  if (lit === "both") light(dimension, crown, "honey", 0.32);
  if (flying && ageTicks % 20 === 0) halo(dimension, crown, 2.4);
}
