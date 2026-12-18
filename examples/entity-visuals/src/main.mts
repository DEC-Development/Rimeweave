import { ai, defineEntity } from "@dec-development/rimeweave/entity";
import { defineParticle } from "@dec-development/rimeweave/particles";

export const frostPulse = defineParticle(
  "winter_visuals:frost_pulse",
  {},
  {
    texture: "textures/particle/snow",
    material: "particles_blend",
    emitter: {
      rate: { kind: "instant", count: 18 },
      duration: 0.1,
      shape: { kind: "sphere", radius: 0.15, direction: "outwards" },
    },
    particle: {
      lifetime: 0.6,
      speed: 1.4,
      appearance: {
        size: [0.12, 0.12],
        color: [0.45, 0.9, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
      },
    },
  },
);

const CAST = "casting";

export const sentinel = defineEntity({
  id: "sentinel",
  health: 40,
  size: { width: 0.8, height: 1.8 },
  movement: 0.22,
  client: {
    geometry: "geometry.winter_sentinel",
    texture: "textures/entity/sentinel",
    animations: {
      idle: "animation.winter_sentinel.idle",
      walk: "animation.winter_sentinel.walk",
      cast: "animation.winter_sentinel.cast",
    },
    // The locomotion controller reacts to the actual synchronized behavior state.
    controller: {
      initial: "idle",
      states: {
        idle: {
          play: ["idle"],
          blendTicks: 4,
          transitions: [
            { to: "casting", when: (self) => self.behavior === CAST },
            { to: "walking", when: (self) => self.moving },
          ],
        },
        walking: {
          play: ["walk"],
          blendTicks: 4,
          transitions: [
            { to: "casting", when: (self) => self.behavior === CAST },
            { to: "idle", when: (self) => !self.moving },
          ],
        },
        casting: { transitions: [{ to: "idle", when: (self) => self.behavior !== CAST }] },
      },
    },
    locators: { staff_tip: { bone: "arm", offset: [0, -9, -1] } },
    render: {
      material: { blend: "cutout", cull: true },
      layers: [
        {
          texture: "textures/entity/sentinel_glow",
          bones: ["core", "arm"],
          material: {
            blend: "translucent",
            emissive: true,
            cull: false,
            tint: [0.65, 0.95, 1, 0.9],
          },
          when: (self) => self.behavior === CAST,
        },
      ],
    },
  },
  stateMachine: {
    initial: "idle",
    states: {
      idle: { behaviors: [ai.wander(4), ai.lookAtPlayer(5)], animation: { blendTicks: 3 } },
      casting: {
        movement: 0,
        behaviors: [ai.lookAtPlayer(0)],
        after: { ticks: 28, event: "rest" },
        // Server behavior and visual pose are declared together.
        animation: {
          play: ["cast"],
          blendTicks: 6,
          cues: [
            { tick: 10, effect: { particle: frostPulse.id, locator: "staff_tip" } },
            { tick: 18, effect: { particle: frostPulse.id, locator: "staff_tip" } },
          ],
        },
      },
    },
  },
  events: { cast: { to: "casting" }, rest: { to: "idle" } },
  triggers: { hurt: "cast", interact: "cast" },
});
