import type { ItemDefinition, ArmorSlot } from "../../../sdk/item.mts";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { heldGeometry, loadItemGeometry } from "../../compiler/models/item-geometry.mts";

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

/** Both Bedrock variants render worn armor and held items through resource-pack attachables. */
export function itemAttachable(c: Config, item: ItemDefinition, rp: string, files: Files) {
  const identifier = c.id + ":" + item.id;
  const gear = item.equipment;
  const armor = gear && gear.slot !== "offhand" ? gear : undefined;
  if (armor) {
    let geometryId = "geometry.humanoid.armor." + armorGeometry[armor.slot];
    if (armor.geometry) {
      const geometry = loadItemGeometry(c, { geometry: armor.geometry });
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
            scripts: {
              parent_setup: "variable." + armorLayer[armor.slot] + "_layer_visible = 0.0;",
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
