import {
  ai,
  motion,
  surface,
  type EntityAction,
  type ActionModel,
  type EntityRenderLayer,
} from "@dec-development/rimeweave/entity";
import { frostAura, frostPulse } from "./particles.mts";

export const model = {
  geometry: "geometry.winter_sentinel",
  texture: "textures/entity/sentinel",
  animations: {
    walk: "animation.winter_sentinel.walk",
    cast: "animation.winter_sentinel.cast",
    ward: "animation.winter_sentinel.ward",
    legacy: "animation.winter_sentinel.legacy",
  },
  clips: {
    idle: motion.loop(motion.clip(40,
      motion.rotate("head", self => self.lookPitch, self => self.lookYaw, 0),
      motion.scale("core", self => 1 + Math.sin(self.elapsed * Math.PI) * 0.08, 1, 1),
      motion.move("arm", motion.at(0, 0, 0, 0), motion.smooth(20, 0, 0.5, 0), motion.smooth(40, 0, 0, 0)),
      motion.particleAt(20,frostPulse.id,"staff_tip"),
    )),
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
  material: surface.material(
    surface.glow(),
    surface.depthTest("always"),
    surface.doubleSided(),
    surface.color(self => 0.65 + 0.25 * Math.sin(self.age * 6),0.95,1,0.9),
    surface.offsetTexture(self => (self.age * 0.08) % 1,0),
  ),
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
