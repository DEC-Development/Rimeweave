import type { BlockBox, BlockMaterials, BlockVariant } from "../../../../sdk/block.mts";
import type { BlockPlan } from "../../../../sdk/content-plan.mts";
import type { Files } from "../../../build/artifacts.mts";
import { loadItemGeometry, neteaseBlockGeometry } from "../../../compiler/models/item-geometry.mts";
import type { Config } from "../../../project/types.mts";

const renderMethods = { opaque: "opaque", cutout: "alpha_test", translucent: "blend" };
const fullBlock = "minecraft:geometry.full_block";

function placementFilter(face: "up" | "side", blocks?: readonly string[]) {
  const names = blocks?.map((id) => id === "minecraft:grass_block" ? "minecraft:grass"
    : id === "minecraft:snow_block" ? "minecraft:snow" : id);
  return { conditions: [{ allowed_faces: [face], ...(names?.length ? { block_filter: names } : {}) }] };
}

function nativeBox(box: BlockBox | false) {
  return box === false ? false : {
    origin: [box.from[0] - 8, box.from[1], box.from[2] - 8],
    size: box.to.map((value, i) => value - box.from[i]),
  };
}

function legacyBox(box?: BlockBox | false) {
  if (box === false) return { min: [0, 0, 0], max: [0, 0, 0] };
  if (!box) return { min: [0, 0, 0], max: [1, 1, 1] };
  return { min: box.from.map((n) => n / 16), max: box.to.map((n) => n / 16) };
}

export function neteaseBlock(
  c: Config,
  block: BlockPlan,
  alias: string,
  terrain: Record<string, object>,
  files: Files,
) {
  const identifier = c.id + ":" + block.id;
  const resource: Record<string, unknown> = { textures: alias, sound: "stone" };
  const texture = (key: string, path: string) => {
    terrain[key] = { textures: path.replace(/\.png$/, "") };
    return key;
  };
  texture(alias, block.texture);
  const renderMethod = renderMethods[block.opacity ?? (block.plant ? "cutout" : "opaque")];
  const uniformMaterial = (key: string) => ({ "*": { texture: key, render_method: renderMethod } });
  function materials(definitions: BlockMaterials, prefix: string) {
    return Object.fromEntries(Object.entries(definitions).map(([face, definition], index) => [
      face,
      typeof definition === "string" ? definition : {
        texture: definition.texture ? texture(`${prefix}.material.${index}`, definition.texture) : definition.textureKey,
        ...(definition.opacity ? { render_method: renderMethods[definition.opacity] } : {}),
      },
    ]));
  }
  const geometry = (view: Pick<BlockVariant, "model" | "mesh">) =>
    view.mesh ? "geometry." + view.mesh : view.model ? loadItemGeometry(c, view.model).description.identifier : fullBlock;
  const usesMaterialInstances = block.mesh || block.materials || block.opacity || block.plant ||
    block.variants?.some((variant) => variant.texture || variant.materials || variant.mesh || variant.model !== undefined || variant.rotation);
  const usesBoxPermutations = block.variants?.some((variant) => variant.collision !== undefined || variant.selection);
  const loot = "loot_tables/blocks/" + block.id + ".json";
  const components: Record<string, unknown> = {
    "minecraft:destructible_by_mining": { seconds_to_destroy: block.destroyTime ?? 1 },
    "minecraft:destructible_by_explosion": { explosion_resistance: block.explosionResistance ?? block.destroyTime ?? 1 },
    "minecraft:light_emission": block.light ?? 0,
    "minecraft:light_dampening": block.lightDampening ?? 15,
    "minecraft:loot": loot,
  };
  if (usesMaterialInstances) {
    if (block.mesh !== "variants") components["minecraft:geometry"] = geometry(block);
    if (block.materials !== "variants") components["minecraft:material_instances"] = block.materials
      ? materials(block.materials, alias) : uniformMaterial(alias);
  } else if (block.model) {
    const modelId = identifier + "_model";
    resource.netease_model = modelId;
    files[`resource_pack/models/netease_block/${block.id}.json`] = JSON.stringify(
      neteaseBlockGeometry(loadItemGeometry(c, block.model), modelId, alias), null, 2,
    );
  }
  if (block.support) components["minecraft:placement_filter"] = placementFilter(block.support.face, block.support.blocks);
  if (block.mapColor !== undefined) components["minecraft:map_color"] = block.mapColor;
  if (block.friction !== undefined) components["minecraft:friction"] = Number((1 - block.friction).toFixed(6));
  if (block.flammability) components["minecraft:flammable"] = {
    catch_chance_modifier: block.flammability.spread, destroy_chance_modifier: block.flammability.burn,
  };
  if (block.pistonReaction) components["minecraft:movable"] = {
    movement_type: block.pistonReaction === "block" ? "immovable" : "popped",
  };
  if (block.redstoneConductor !== undefined) components["minecraft:redstone_conductivity"] = {
    redstone_conductor: block.redstoneConductor, allows_wire_to_step_down: block.redstoneConductor,
  };
  if (block.tags?.length) components["minecraft:tags"] = { tags: block.tags };
  if (block.redstone) components["netease:redstone"] = { type: "producer", strength: block.redstone.output };
  const selection = block.selection ?? (block.collision || undefined);
  if (usesBoxPermutations) {
    if (block.collision !== undefined) components["minecraft:collision_box"] = nativeBox(block.collision);
    if (selection) components["minecraft:selection_box"] = nativeBox(selection);
  } else if (block.collision !== undefined || selection) {
    components["netease:aabb"] = { collision: legacyBox(block.collision), clip: legacyBox(selection) };
  }

  const condition = (when: BlockVariant["when"]) => Object.entries(when)
    .map(([key, value]) => `query.block_state('${c.id}:${key}') == ${typeof value === "string" ? `'${value}'` : Number(value)}`)
    .join(" && ");
  const permutations = (block.variants ?? []).map((variant, index) => {
    const key = `${alias}.variant.${index}`;
    const overrides: Record<string, unknown> = {};
    if (variant.materials) overrides["minecraft:material_instances"] = materials(variant.materials, key);
    else if (variant.texture) overrides["minecraft:material_instances"] = uniformMaterial(texture(key, variant.texture));
    if (variant.model !== undefined || variant.mesh) overrides["minecraft:geometry"] = geometry(variant);
    if (variant.rotation) overrides["minecraft:transformation"] = { rotation: variant.rotation };
    if (variant.collision !== undefined) overrides["minecraft:collision_box"] = nativeBox(variant.collision);
    if (variant.selection) overrides["minecraft:selection_box"] = nativeBox(variant.selection);
    if (variant.redstone) overrides["netease:redstone"] = { type: "producer", strength: variant.redstone.output };
    if (variant.light !== undefined) overrides["minecraft:light_emission"] = variant.light;
    if (variant.lightDampening !== undefined) overrides["minecraft:light_dampening"] = variant.lightDampening;
    if (variant.mapColor !== undefined) overrides["minecraft:map_color"] = variant.mapColor;
    if (variant.destroyTime !== undefined) overrides["minecraft:destructible_by_mining"] = { seconds_to_destroy: variant.destroyTime };
    if (variant.explosionResistance !== undefined) overrides["minecraft:destructible_by_explosion"] = { explosion_resistance: variant.explosionResistance };
    if (variant.drop === "none") {
      const empty = "loot_tables/blocks/rimeweave/empty.json";
      files["behavior_pack/" + empty] ??= JSON.stringify({ pools: [] });
      overrides["minecraft:loot"] = empty;
    } else if (variant.drop === "block") overrides["minecraft:loot"] = loot;
    else if (variant.loot) overrides["minecraft:loot"] = `loot_tables/rimeweave/${variant.loot.id}.json`;
    return { condition: condition(variant.when), components: overrides };
  });
  if (block.support?.upper) {
    const { when, block: lower } = block.support.upper;
    permutations.push({ condition: condition(when), components: {
      "minecraft:placement_filter": placementFilter("up", [lower]),
    } });
  }
  const states = block.states && Object.fromEntries(
    Object.entries(block.states).map(([key, values]) => [`${c.id}:${key}`, values]),
  );
  return { components, permutations, resource, states };
}
