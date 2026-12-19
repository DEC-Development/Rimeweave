import { ai, defineEntity } from "@dec-development/rimeweave/entity";
import { frostCast, model, visibleThreats } from "./frost.mts";
import { frostAura, frostPulse } from "./particles.mts";

const patrol = [
  ai.float(0),
  ai.lookAtPlayer(2, { distance: 8 }),
  ai.wander(4, { speedMultiplier: 0.7 }),
  ai.randomLook(5),
];

export const sentinel = defineEntity({
  id: "sentinel",
  health: 40,
  size: { width: 1, height: 1.8 },
  movement: 0.22,
  behaviors: patrol,
  client: model,
  actions: { idle: { blendTicks: 3 }, casting: frostCast },
  on: {
    load(self, resources) {
      resources.interval(() => {
        if (!self.isAlive || !self.actions.isRunning("idle")) return;
        const [target] = visibleThreats(self);
        if (!target) return;

        self.lookAt(target.eyePosition);
        self.actions.start("casting");
      }, 10);
    },
    hurt: "casting",
    interact: "casting",
  },
});

const guardianHealth = 200;

export const frostGuardian = defineEntity({
  id: "frost_guardian",
  health: guardianHealth,
  size: { width: 1, height: 1.8 },
  movement: 0.22,
  behaviors: patrol,
  client: {
    ...model,
    texture: "textures/entity/guardian",
    spawnEgg: { base: "#874BB7", spots: "#FFCD64" },
  },
  actions: {
    windup: {
      duration: 12,
      movement: 0,
      behaviors: [ai.lookAtPlayer(0)],
      play: "windup",
      next: "casting",
    },
    casting: { ...frostCast, next: "recover" },
    recover: { duration: 16, movement: 0, behaviors: [], play: "recover" },
    stagger: { duration: 8, movement: 0, behaviors: [], play: "stagger" },
    enrage: {
      duration: 20,
      movement: 0,
      behaviors: [],
      play: "enrage",
      attachments: [{ particle: frostAura.id, locator: "core_center", space: "local" }],
      next: "burst",
    },
    burst: { ...frostCast, next: "casting" },

    // 盾臂有自己的时间轴，主手可以同时蓄力或施法。
    ward: {
      channel: "defense",
      duration: 24,
      play: "ward",
      blendTicks: 3,
      async run(self) {
        await self.waitTicks(4);
        self.addEffect("minecraft:resistance", {
          duration: 20,
          amplifier: 1,
          showParticles: false,
        });
      },
      timeline: [{ tick: 8, effect: { particle: frostPulse.id, locator: "shield_center" } }],
    },
  },
  on: {
    interact(self, current) {
      if (current !== "idle") return;
      self.actions.start("ward");
      return "windup";
    },
    hurt(self, current) {
      const enraged = self.data.get<boolean>("enraged");
      const health = self.health ?? guardianHealth;
      if (!enraged && health <= guardianHealth / 2) {
        self.data.set("enraged", true);
        self.actions.start("ward");
        return "enrage";
      }
      if (current === "windup") return "stagger";
      if (current === "idle") return enraged ? "burst" : "windup";
    },
  },
});
