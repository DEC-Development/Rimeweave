import type { EntityPlan } from "../../../../sdk/entity-plan.mts";
import type { Config } from "../../../project/types.mts";
import { layers, material, type ModelBone } from "../../../compiler/entities/visuals.mts";
import { visualCondition } from "../../../compiler/entities/visual-condition.mts";
import { javaMaterialPass, javaTint, javaUv } from "./entity-render-material.mts";

export function baseMaterial(entity: EntityPlan) {
  const client = entity.client!;
  if (
    ![
      "entity_alphatest",
      "entity_alphablend",
      "entity",
      "entity_alphatest_one_sided",
      undefined,
    ].includes(client.material)
  )
    throw Error("Unsupported Java entity material: " + client.material);
  if (client.renderController)
    throw Error("Use typed render layers for cross-platform render controllers: " + entity.id);
  return material(
    client.render?.material ??
      (client.material
        ? {
            blend:
              client.material === "entity_alphablend"
                ? "translucent"
                : client.material === "entity"
                  ? "opaque"
                  : "cutout",
            cull: client.material === "entity_alphatest_one_sided" || client.material === "entity",
          }
        : undefined),
  );
}

export function modelLayers(
  c: Config,
  entity: EntityPlan,
  bones: readonly ModelBone[],
  names: ReadonlyMap<string, number>,
) {
  const client = entity.client!;
  const visibility = bones
    .map(
      (bone, i) =>
        `visible[${i}]=${visualCondition(client.render?.visibility?.[bone.name], entity, c.id, "java", false)};`,
    )
    .join("\n");
  const layerFields: string[] = [],
    layerDraws: string[] = [];
  for (const [index, layer] of layers(entity).entries()) {
    const spec = material(layer.material),
      mask = new Set(layer.bones ?? names.keys()),
      field = `MASK_${index}`;
    layerFields.push(
      `private static final boolean[] ${field}={${bones.map((b) => mask.has(b.name)).join(",")}};private static final ResourceLocation TEXTURE_${index}=ResourceLocation.parse(${JSON.stringify(c.id + ":" + layer.texture.replace(/\.png$/, "") + ".png")});`,
    );
    let texture = `TEXTURE_${index}`;
    for (const [i, variant] of Array.from((layer.variants ?? []).entries()).reverse()) {
      const field = `TEXTURE_${index}_VARIANT_${i}`;
      layerFields.push(
        `private static final ResourceLocation ${field}=ResourceLocation.parse(${JSON.stringify(c.id + ":" + variant.texture.replace(/\.png$/, "") + ".png")});`,
      );
      texture = `(${visualCondition(variant.when, entity, c.id, "java", false)}?${field}:${texture})`;
    }
    layerDraws.push(
      `if(${visualCondition(layer.when, entity, c.id, "java", false)})drawPass(stack,buffers.getBuffer(${javaMaterialPass(spec, texture)}),${spec.emissive ? "LightTexture.FULL_BRIGHT" : "light"},OverlayTexture.NO_OVERLAY,${javaTint(spec, entity, c.id)},${field},${javaUv(layer.material?.uv, entity, c.id)});`,
    );
  }
  return { visibility, layerFields, layerDraws };
}
