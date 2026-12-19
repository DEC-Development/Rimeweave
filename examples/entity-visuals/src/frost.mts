import {
  ai,
  type EntityAction,
  type ActionModel,
  type EntityRenderLayer,
} from "@dec-development/rimeweave/entity";
import { frostAura, frostPulse } from "./particles.mts";

export const model = {
  geometry: "geometry.winter_sentinel",
  texture: "textures/entity/sentinel",
  animations: {
    idle: "animation.winter_sentinel.idle",
    walk: "animation.winter_sentinel.walk",
    cast: "animation.winter_sentinel.cast",
    ward: "animation.winter_sentinel.ward",
  },
  locomotion: {
    idle: "idle",
    walk: { clip: "walk", weight: (self) => Math.min(1, self.speed * 2) },
    blendTicks: 4,
  },
  locators: { staff_tip: { bone: "arm", offset: [0, -9, -1] } },
  render: { material: { blend: "cutout", cull: true } },
} satisfies ActionModel;

const glow = {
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
} satisfies EntityRenderLayer;

export const frostCast = {
  duration: 28,
  movement: 0,
  behaviors: [ai.lookAtPlayer(0)],
  play: "cast",
  blendTicks: 6,
  layers: [glow],
  attachments: [
    { particle: frostAura.id, locator: "staff_tip", space: "local" },
    { particle: frostAura.id, locator: "core_center", space: "world" },
  ],
  timeline: [
    {
      tick: 10,
      effect: { particle: frostPulse.id, locator: "staff_tip" },
      run(entity, cue) {
        entity.data.set("animation_casts", (entity.data.get<number>("animation_casts") ?? 0) + 1);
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
} satisfies EntityAction;
