import { createHash } from "node:crypto";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { AnimationAttachment } from "../../../sdk/entity-visuals.mts";
import { projectAssets } from "../../project/assets.mts";
import { readVisualJson } from "../entities/visuals.mts";
import type { ParticleDocument } from "./registry.mts";

type NativeParticle = {
  particle_effect: { description: { identifier: string }; components: Record<string, unknown> };
};

/** Make a resource variant without mutating the source particle's one-shot lifetime or space. */
export function attachedParticle(
  c: Config,
  definitions: ParticleDocument[],
  attachment: AnimationAttachment,
): ParticleDocument {
  const root = projectAssets(c)?.root ?? join(c.root, "assets");
  const declared = definitions.find((def) => def.id === attachment.particle);
  if (declared?.loopTicks !== undefined)
    throw Error("Finite particle loops require a world spawn: " + attachment.particle);
  const asset =
    declared?.document ??
    readVisualJson(join(root, "particles")).find(
      (value) =>
        (value as NativeParticle)?.particle_effect?.description?.identifier === attachment.particle,
    );
  if (!asset) throw Error("Unknown attached particle: " + attachment.particle);
  const source = asset as NativeParticle;
  // Keep compiled numeric expression nodes intact; cloning their symbol tags would lose the IR.
  const document = {
      ...source,
      particle_effect: {
        ...source.particle_effect,
        description: { ...source.particle_effect.description },
        components: { ...source.particle_effect.components },
      },
    },
    components = document.particle_effect.components;
  if (!Object.hasOwn(components, "minecraft:emitter_rate_steady"))
    throw Error("Attached particle requires a steady emitter: " + attachment.particle);
  if (
    attachment.space === "local" &&
    Object.hasOwn(components, "minecraft:particle_motion_collision")
  )
    throw Error(
      "Local-space attached particles cannot use world collision: " + attachment.particle,
    );
  const lifetime = components["minecraft:emitter_lifetime_once"] as
    { active_time?: unknown } | undefined;
  if (Object.hasOwn(components, "minecraft:emitter_lifetime_expression"))
    throw Error("Attached particle requires a timed emitter: " + attachment.particle);
  const id =
    c.id +
    ":rw_attached_" +
    createHash("sha256")
      .update(attachment.particle + "/" + (attachment.space ?? "world"))
      .digest("hex")
      .slice(0, 16);
  document.particle_effect.description.identifier = id;
  delete components["minecraft:emitter_lifetime_once"];
  components["minecraft:emitter_lifetime_looping"] ??= {
    active_time: lifetime?.active_time ?? 1,
    sleep_time: 0,
  };
  components["minecraft:emitter_local_space"] = {
    position: attachment.space === "local",
    rotation: attachment.space === "local",
    velocity: false,
  };
  return { id, document };
}
