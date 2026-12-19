import { defineEntity, motion, surface } from "@dec-development/rimeweave/entity";
import { vec, type Entity, type EntityModel } from "@dec-development/rimeweave/runtime";
import { connect, halo, light } from "./starlight.mts";

export const chime = { java: "minecraft:block.note_block.chime", bedrock: "note.chime" };
export const whaleId = "lanternwake:whale";

export function constellation(model: EntityModel) {
  return {
    west: model.bone("west")!.cubes[1].center,
    east: model.bone("east")!.cubes[1].center,
    crown: model.bone("crown")!.cubes[3].center,
  };
}

function shimmer(self: Entity, step: number) {
  const pose = self.model;
  if (!pose) return;
  const p = constellation(pose);
  const dimension = self.dimension.id;
  const flying = pose.state === "sail";
  const lit = flying ? 3 : self.data.get<number>("lit") ?? 0;
  for (const side of ["west", "east"] as const) {
    const active = lit & (side === "west" ? 1 : 2);
    const tip = p[side];
    light(dimension, tip, active ? "honey" : "mint", active ? 0.35 : 0.16);
    if (flying) {
      const height = 0.6 + 0.5 * Math.sin(step / 4);
      for (let i = 1; i <= 5; i++) {
        light(dimension, vec.add(tip, vec.of(0, height * i * 0.44, 0)),
          i > 3 ? "iris" : "mint", 0.22);
      }
    } else if (active && step % 8 === 0) connect(dimension, tip, p.crown);
  }
  if (lit === 3) light(dimension, p.crown, "honey", 0.32);
  if (flying && step % 10 === 0) halo(dimension, p.crown, 2.4);
}

export const whale = defineEntity({
  id: "whale",
  health: 80,
  size: { width: 2, height: 2.4 },
  spawnable: false,
  gravity: false,
  navigation: "fly",
  client: {
    geometry: "geometry.lanternwake.whale",
    texture: "textures/entity/whale",
    hitboxes: ["west", "east", "crown", "body", "tail"],
    render: {
      material: surface.material(surface.cutout(), surface.unlit()),
      layers: [{ texture: "textures/entity/light", material: surface.material(
        surface.glow(), surface.color(1, 1, 1, self => 0.72 + 0.26 * Math.sin(self.age * 3)),
      ) }],
    },
    clips: {
      drift: motion.loop(motion.clip(80,
        motion.move("body", motion.at(0, 0, 0, 0), motion.smooth(40, 0, 6, 0), motion.smooth(80, 0, 0, 0)),
        motion.rotate("east", motion.at(0, 0, 0, -14), motion.smooth(40, 0, 0, 21), motion.smooth(80, 0, 0, -14)),
        motion.rotate("west", motion.at(0, 0, 0, 14), motion.smooth(40, 0, 0, -21), motion.smooth(80, 0, 0, 14)),
        motion.rotate("tail", motion.at(0, 13, 0, 0), motion.smooth(40, -14, 0, 0), motion.smooth(80, 13, 0, 0)),
      )),
      dive: motion.clip(120,
        motion.rotate("body", motion.at(0, 0, 0, 0), motion.smooth(36, -21, 0, -12),
          motion.smooth(84, -8, 0, 20), motion.smooth(120, -29, 0, 0)),
      ),
    },
  },
  actions: {
    idle: { play: "drift" },
    sail: {
      play: ["drift", "dive"],
      duration: 125,
      timeline: [
        { tick: 1, run(self) { self.playSound(chime, { pitch: 1 }); } },
        { tick: 9, run(self) { self.playSound(chime, { pitch: 1.25 }); } },
        { tick: 17, run(self) { self.playSound(chime, { pitch: 1.5 }); } },
        { tick: 25, run(self) { self.playSound(chime, { pitch: 2 }); } },
      ],
    },
  },
  on: {
    load(self, resources) {
      let age = 0, flight = 0;
      resources.interval(() => {
        if (!self.isAlive) return;
        age++;
        if (self.actions.isRunning("sail")) {
          if (++flight >= 60) {
            halo(self.dimension.id, self.position, 4);
            self.remove();
            return;
          }
          const yaw = self.rotation.yaw * Math.PI / 180;
          const speed = 0.12 + 0.009 * flight;
          const step = vec.of(-Math.sin(yaw) * speed, 0.11, Math.cos(yaw) * speed);
          const next = vec.add(self.position, step);
          self.teleport({ ...next, dimension: self.dimension.id });
        } else if (age >= 1200 || flight > 0) {
          self.remove();
          return;
        }
        if (flight || age % 3 === 0) shimmer(self, age);
      }, 2);
    },
  },
});
