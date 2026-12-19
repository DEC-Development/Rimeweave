import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import type { BlockDefinition } from "../../../sdk/block.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import { containerMarker, containerScreenLayout } from "../../compiler/ui/container.mts";
import { solidTexture } from "../../compiler/ui/png.mts";
import { bedrockUiAnimation, type JsonControl } from "./ui-animation.mts";

const at = (x: number, y: number) => ({
  anchor_from: "top_left",
  anchor_to: "top_left",
  offset: [x, y],
});

/** A native slot collection with visual decoration drawn behind the interactive cells. */
export function containerArea(
  c: Config,
  block: BlockDefinition,
  collection: string,
  namespace: string,
  name: string,
  files: Files,
  rp: string,
  definitions: Record<string, JsonControl>,
  pocket = false,
): JsonControl {
  const layout = containerScreenLayout(block);
  const decorations = layout.decoration.map((node, index) => {
    const base = { ...at(node.x, node.y), size: [node.width, node.height], layer: index + 1 };
    if (node.kind === "text") {
      const hex = node.color.slice(1);
      return {
        ["decoration_" + index]: {
          type: "label",
          ...base,
          text: node.text,
          localize: false,
          shadow: node.shadow,
          text_alignment: node.align,
          color: [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255),
          alpha: hex.length === 8 ? parseInt(hex.slice(6), 16) / 255 : 1,
        },
      };
    }
    let texture: string;
    if (node.kind === "image") texture = node.texture.slice(0, -4);
    else {
      texture = `textures/rimeweave/container/${c.id}/${node.color.slice(1).toLowerCase()}`;
      files[rp + "/" + texture + ".png"] = solidTexture(node.color);
    }
    return {
      ["decoration_" + index]: { type: "image", ...base, texture, keep_ratio: false, fill: true },
    };
  });
  const slots = layout.slots.map((slot) => ({
    [`slot_${slot.index}@common.${pocket ? "pocket_ui_container_item" : "container_item"}`]: {
      ...at(slot.x, slot.y),
      size: [18, 18],
      layer: 50,
      collection_index: slot.index,
      $item_collection_name: collection,
    },
  }));
  return {
    type: "panel",
    size: [layout.width, layout.height],
    collection_name: collection,
    controls: [
      {
        decoration: {
          type: "panel",
          size: [layout.width, layout.height],
          ...at(0, 0),
          controls: decorations,
          ...bedrockUiAnimation(namespace, name, layout.animation, [0, 0], definitions),
        },
      },
      ...slots,
    ],
  };
}

export function registerContainerUiFile(files: Files, rp: string, path: string) {
  const defsPath = rp + "/ui/_ui_defs.json";
  const defs = files[defsPath] ? JSON.parse(String(files[defsPath])) : { ui_defs: [] };
  if (!defs.ui_defs.includes(path)) defs.ui_defs.push(path);
  files[defsPath] = JSON.stringify(defs, null, 2);
}

/** Patch only the native chest regions when their container title identifies our host. */
export function bedrockContainerScreens(c: Config, content: ContentDefinitions, files: Files) {
  const blocks = content.blocks.filter((b) => b.container?.screen);
  if (!blocks.length) return;
  const rp = c.id + "_RP";
  const classic: Record<string, JsonControl | string> = { namespace: "chest" };
  const pocket: Record<string, JsonControl | string> = { namespace: "pocket_containers" };
  const match = (b: BlockDefinition) => `($rw_container_title = '${containerMarker(c.id, b.id)}')`;
  const visibility = (basics: BlockDefinition[]) => ({
    $rw_container_title: "$container_title",
    visible: `(not (${basics.map(match).join(" or ")}))`,
  });
  for (const rows of [3, 6]) {
    const selected = blocks.filter((b) => b.container!.rows === rows);
    if (!selected.length) continue;
    const half = rows === 3 ? "small_chest_panel_top_half" : "large_chest_panel_top_half";
    const grid = rows === 3 ? "small_chest_grid" : "large_chest_grid";
    classic[half + "/chest_label"] = visibility(selected);
    classic[half + "/" + grid] = visibility(selected);
    classic[half] = {
      modifications: [
        {
          array_name: "controls",
          operation: "insert_back",
          value: selected.map((b) => {
            const name = `rw_${c.id}_${b.id}`;
            const animations: Record<string, JsonControl> = {};
            const area = containerArea(
              c,
              b,
              "container_items",
              "chest",
              name,
              files,
              rp,
              animations,
            );
            Object.assign(classic, animations);
            return {
              [name]: {
                type: "panel",
                size: [176, rows * 18 + 20],
                ...at(0, 0),
                $rw_container_title: "$container_title",
                visible: match(b),
                controls: [
                  {
                    title: {
                      type: "label",
                      ...at(7, -1),
                      size: [162, 10],
                      text: b.container!.title ?? b.displayName ?? b.id,
                      color: "$title_text_color",
                      localize: false,
                    },
                  },
                  { storage: { ...area, ...at(7, rows === 3 ? 9 : 10) } },
                ],
              },
            };
          }),
        },
      ],
    };
  }
  pocket["panel/container"] = visibility(blocks);
  pocket["header_area/container_header"] = visibility(blocks);
  pocket.panel = {
    modifications: [
      {
        array_name: "controls",
        operation: "insert_back",
        value: blocks.map((b) => {
          const name = `rw_${c.id}_${b.id}`;
          const animations: Record<string, JsonControl> = {};
          const area = containerArea(
            c,
            b,
            "container_items",
            "pocket_containers",
            name,
            files,
            rp,
            animations,
            true,
          );
          Object.assign(pocket, animations);
          return {
            [name]: {
              type: "panel",
              size: ["50%", "100%"],
              anchor_from: "top_right",
              anchor_to: "top_right",
              $rw_container_title: "$container_title",
              visible: match(b),
              controls: [
                {
                  title: {
                    type: "label",
                    text: b.container!.title ?? b.displayName ?? b.id,
                    localize: false,
                    size: ["100%", 20],
                    ...at(4, 4),
                    color: "$pocket_title_text_color",
                  },
                },
                {
                  storage: {
                    ...area,
                    anchor_from: "top_middle",
                    anchor_to: "top_middle",
                    offset: [0, 31],
                  },
                },
              ],
            },
          };
        }),
      },
    ],
  };
  for (const [name, ui] of [
    ["chest_screen", classic],
    ["pocket_containers", pocket],
  ] as const) {
    const path = `ui/${name}.json`;
    files[rp + "/" + path] = JSON.stringify(ui, null, 2);
    registerContainerUiFile(files, rp, path);
  }
}
