import { ai, defineEntity } from "@dec-development/rimeweave/entity";
import { frostCast, model } from "./frost.mts";

export const sentinel = defineEntity({
  id: "sentinel",
  health: 40,
  size: { width: 0.8, height: 1.8 },
  movement: 0.22,
  behaviors: [ai.wander(4), ai.lookAtPlayer(5)],
  client: model,
  actions: { idle: { blendTicks: 3 }, casting: frostCast },
  on: { hurt: "casting", interact: "casting" },
});

export const frostGuardian = defineEntity({
  id: "frost_guardian",
  health: 200,
  size: { width: 0.8, height: 1.8 },
  movement: 0.22,
  behaviors: [ai.wander(4), ai.lookAtPlayer(5)],
  client: model,
  actions: {
    windup: {
      duration: 12,
      movement: 0,
      behaviors: [ai.lookAtPlayer(0)],
      play: "idle",
      next: "casting",
    },
    casting: { ...frostCast, next: "recover" },
    recover: { duration: 16, movement: 0, behaviors: [], play: "idle" },
    stagger: { duration: 8, movement: 0, behaviors: [], play: "idle" },
    enrage: { duration: 20, movement: 0, behaviors: [], play: "cast", next: "burst" },
    burst: { ...frostCast, next: "casting" },
    ward: {
      channel: "defense",
      duration: 24,
      play: "ward",
      blendTicks: 3,
      async run(self) {
        await self.waitTicks(4);
        self.data.set("ward_active", true);
      },
      timeline: [
        { tick: 8, effect: { particle: "winter_visuals:frost_pulse", locator: "core_center" } },
      ],
      onExit(self) {
        self.data.set("ward_active", false);
      },
    },
  },
  on: {
    load(self) {
      self.data.set("ward_active", false);
    },
    interact(self) {
      self.actions.start("ward");
      return "windup";
    },
    hurt(entity, current) {
      if (!entity.data.get<boolean>("enraged") && (entity.health ?? 200) <= 100) {
        entity.data.set("enraged", true);
        entity.actions.start("ward");
        return "enrage";
      }
      if (current === "windup") return "stagger";
      if (current === "idle") return entity.data.get<boolean>("enraged") ? "burst" : "windup";
    },
  },
});
