import type { ItemPlan } from "../../../../sdk/content-plan.mts";
import type { ArmorSlot } from "../../../../sdk/item.mts";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import { modelMotion, heldGeometry, loadItemGeometry } from "../../../compiler/models/item-geometry.mts";
import { chargeTicks, rangedAppearance } from "../../../compiler/items/projectiles.mts";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const armorGeometry: Record<ArmorSlot, string> = {
  head: "helmet",
  chest: "chestplate",
  legs: "leggings",
  feet: "boots",
};
const armorLayer: Record<ArmorSlot, string> = {
  head: "helmet",
  chest: "chest",
  legs: "leg",
  feet: "boot",
};
const texture = (path: string) => path.replace(/\.png$/, "");

function rangedAttachable(c: Config, item: ItemPlan, rp: string, files: Files) {
  const appearance = rangedAppearance(item);
  if (!appearance) return;
  const identifier = c.id + ":" + item.id,
    controller = "controller.render.rimeweave." + c.id + "." + item.id;
  const frames = [
    item.texture,
    ...appearance.pulling,
    ...(appearance.loaded ? [appearance.loaded] : []),
  ];
  const aliases = frames.map((_, index) => "frame_" + index);
  const ids = aliases.map((alias) => "geometry.rimeweave." + c.id + "." + item.id + "." + alias);
  const netease = rp === "resource_pack";
  const geometries = frames.map((path, index) => {
    const image = readFileSync(join(c.root, "assets", texture(path) + ".png"));
    return {
      description: {
        identifier: ids[index],
        texture_width: image.readUInt32BE(16),
        texture_height: image.readUInt32BE(20),
      },
      bones: [
        {
          name: "rightitem",
          binding: "q.item_slot_to_bone_name(c.item_slot)",
          texture_meshes: [
            { position: [0, -5, -3], rotation: [90, 0, -49], texture: aliases[index] },
          ],
        },
      ],
    };
  });
  const json = (path: string, data: object) => {
    files[rp + "/" + path] = JSON.stringify(data, null, 2);
  };
  json("models/entity/rimeweave/" + item.id + ".ranged.geo.json", {
    format_version: "1.16.0",
    "minecraft:geometry": geometries,
  });
  json("render_controllers/rimeweave/" + item.id + ".json", {
    format_version: "1.10.0",
    render_controllers: {
      [controller]: {
        arrays: {
          textures: { "Array.frames": aliases.map((alias) => "Texture." + alias) },
          geometries: { "Array.models": aliases.map((alias) => "Geometry." + alias) },
        },
        geometry: "Array.models[v.frame]",
        materials: [{ "*": "v.is_enchanted ? Material.enchanted : Material.default" }],
        textures: ["Array.frames[v.frame]", "Texture.enchanted"],
      },
    },
  });
  const frameCount = appearance.pulling.length;
  const charge =
    "q.is_using_item ? 1 + math.min(" +
    (frameCount - 1) +
    ",math.floor(math.clamp(q.item_in_use_duration / " +
    chargeTicks(item) / 20 +
    ",0,1) * " +
    frameCount +
    ")) : 0";
  const loaded = appearance.loaded
    ? netease
      ? "q.mod.rw_" + c.id + "_loaded"
      : "q.item_is_charged"
    : "0";
  const kind = item.ranged!.kind;
  json("attachables/rimeweave/" + item.id + ".json", {
    format_version: "1.10.0",
    "minecraft:attachable": {
      description: {
        identifier,
        materials: { default: "entity_alphatest", enchanted: "entity_alphatest_glint" },
        textures: {
          ...Object.fromEntries(frames.map((path, index) => [aliases[index], texture(path)])),
          enchanted: "textures/misc/enchanted_item_glint",
        },
        geometry: Object.fromEntries(ids.map((id, index) => [aliases[index], id])),
        animations: {
          wield: "animation." + kind + ".wield",
          pull: "animation." + kind + ".wield_first_person_pull",
        },
        scripts: {
          pre_animation: [
            "v.frame = " + loaded + " ? " + (frames.length - 1) + " : (" + charge + ");",
          ],
          animate: ["wield", { pull: "c.is_first_person && q.is_using_item" }],
        },
        render_controllers: [controller],
      },
    },
  });
}

/** Both Bedrock variants render worn armor and held items through resource-pack attachables. */
export function itemAttachable(c: Config, item: ItemPlan, rp: string, files: Files) {
  if (item.ranged?.appearance) {
    rangedAttachable(c, item, rp, files);
    return;
  }
  const identifier = c.id + ":" + item.id;
  const gear = item.equipment;
  const armor = gear && gear.slot !== "offhand" ? gear : undefined;
  if (armor) {
    let geometryId = "geometry.humanoid.armor." + armorGeometry[armor.slot];
    let wornAnimationId: string | undefined;
    if (armor.geometry) {
      const geometry = loadItemGeometry(c, { geometry: armor.geometry });
      const modelPath = join(c.root, "assets", armor.geometry.slice(0, -".geo.json".length));
      const motion = modelMotion(modelPath, geometry.bones.map((bone) => bone.name));
      const animation = motion?.tracks ? {
        loop: true, animation_length: motion.duration,
        bones: Object.fromEntries([...motion.tracks].map(([name, frames]) => [name, {
          rotation: Object.fromEntries(frames.map(([time, post]) => [time, { post, lerp_mode: "catmullrom" }])),
        }])),
      } : motion && { loop: true, bones: motion.pose };
      if (animation) {
        wornAnimationId = `animation.rimeweave.${c.id}.${item.id}.worn_pose`;
        files[`${rp}/animations/rimeweave/${item.id}.worn_pose.json`] = JSON.stringify({
          format_version: "1.8.0",
          animations: { [wornAnimationId]: animation },
        });
      }
      geometryId = "geometry.rimeweave." + c.id + "." + item.id + ".worn";
      files[rp + "/models/entity/rimeweave/" + item.id + ".armor.geo.json"] = JSON.stringify(
        {
          format_version: "1.12.0",
          "minecraft:geometry": [
            { ...geometry, description: { ...geometry.description, identifier: geometryId } },
          ],
        },
        null,
        2,
      );
    }
    files[rp + "/attachables/rimeweave/" + item.id + ".json"] = JSON.stringify(
      {
        format_version: "1.10.0",
        "minecraft:attachable": {
          description: {
            identifier,
            materials: { default: "armor", enchanted: "armor_enchanted" },
            textures: {
              default: texture(armor.texture),
              enchanted: "textures/misc/enchanted_item_glint",
            },
            geometry: { default: geometryId },
            ...(wornAnimationId ? { animations: { worn_pose: wornAnimationId } } : {}),
            scripts: {
              parent_setup: "variable." + armorLayer[armor.slot] + "_layer_visible = 0.0;",
              ...(wornAnimationId ? { animate: ["worn_pose"] } : {}),
            },
            render_controllers: ["controller.render.armor"],
          },
        },
      },
      null,
      2,
    );
  } else if (item.model) {
    const generated = heldGeometry(c, item.id, item.model);
    files[rp + "/models/entity/rimeweave/" + item.id + ".geo.json"] = JSON.stringify(
      generated.document,
      null,
      2,
    );
    const controller = "controller.render.rimeweave." + c.id + "." + item.id;
    files[rp + "/render_controllers/rimeweave/" + item.id + ".json"] = JSON.stringify(
      {
        format_version: "1.8.0",
        render_controllers: {
          [controller]: {
            geometry: "Geometry.default",
            materials: [{ "*": "Material.default" }],
            textures: ["Texture.default"],
          },
        },
      },
      null,
      2,
    );
    files[rp + "/attachables/rimeweave/" + item.id + ".json"] = JSON.stringify(
      {
        format_version: "1.10.0",
        "minecraft:attachable": {
          description: {
            identifier,
            materials: { default: "entity_alphatest" },
            textures: { default: texture(item.model.texture ?? item.texture) },
            geometry: { default: generated.identifier },
            render_controllers: [controller],
          },
        },
      },
      null,
      2,
    );
  }
}
