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

export const frostAura = defineParticle(
  "winter_visuals:frost_aura",
  {},
  {
    texture: "textures/particle/snow",
    material: "particles_blend",
    emitter: {
      duration: 0.8,
      rate: { kind: "steady", perSecond: 30, maxParticles: 36 },
      shape: { kind: "sphere", radius: 0.18, direction: "outwards" },
    },
    particle: {
      lifetime: 0.55,
      speed: 0.25,
      appearance: {
        size: [0.07, 0.07],
        color: [0.3, 0.8, 1, ({ particle }) => 1 - particle.age / particle.lifetime],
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
          play: [{ clip: "walk", weight: (self) => Math.min(1, self.speed * 2) }],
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
            blend: "additive",
            emissive: true,
            cull: false,
            depthWrite: false,
            tint: [(self) => 0.65 + 0.25 * Math.sin(self.age * 6), 0.95, 1, 0.9],
            uv: { offset: [(self) => (self.age * 0.08) % 1, 0] },
          },
          variants: [{ texture: "textures/entity/sentinel_glow_alt", when: (self) => self.hurt }],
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
          attachments: [
            { particle: frostAura.id, locator: "staff_tip", space: "local" },
            { particle: frostAura.id, locator: "core_center", space: "world" },
          ],
          cues: [
            {
              tick: 10,
              effect: { particle: frostPulse.id, locator: "staff_tip" },
              run(entity, cue) {
                entity.data.set(
                  "animation_casts",
                  (entity.data.get<number>("animation_casts") ?? 0) + 1,
                );
                entity.data.set("animation_cue_tick", cue.tick);
              },
            },
            {
              tick: 14,
              run(entity) {
                entity.data.set("animation_midpoint", true);
              },
            },
            { tick: 18, effect: { particle: frostPulse.id, locator: "staff_tip" } },
          ],
        },
      },
    },
  },
  events: { cast: { to: "casting" }, rest: { to: "idle" } },
  triggers: { hurt: "cast", interact: "cast" },
});
