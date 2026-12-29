import { prepareVisualEntity } from "../../../compiler/entities/legacy-client.mts";
import type { Config } from "../../../project/types.mts";
import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { ParticleAsset } from "../../../compiler/particles/assets.mts";
import { hasTypedVisuals } from "../../../compiler/entities/visuals.mts";
import { nativeLayerModel, vanillaLayerModel } from "./vanilla-layer-model.mts";
import { sharedEntityModel } from "./shared-model.mts";

export function javaEntityModel(
  c: Config,
  entity: EntityPlan,
  index: number,
  particles: ParticleAsset[] = [],
) {
  entity = prepareVisualEntity(c, entity);
  if (entity.appearance?.model === "layer") {
    const layer = entity.appearance.layer;
    if (!layer || !/^(?:[A-Z][A-Z0-9_]*|invisible)$/.test(layer))
      throw Error("Invalid Minecraft model layer: " + entity.id);
    if (entity.appearance.animation === "native") return nativeLayerModel(entity, index, layer);
    return vanillaLayerModel(c, entity, index, layer);
  }
  if (entity.appearance?.model === "pig") {
    if (entity.client?.animations || entity.client?.animate || hasTypedVisuals(entity))
      throw Error("Shared animation and materials require the geometry renderer: " + entity.id);
    return undefined;
  }
  return sharedEntityModel(c, entity, index, particles);
}
