import type { Config } from "../../../project/types.mts";
import type { ContentDefinitions } from "../../../compiler/content.mts";
import type { Files } from "../../../build/artifacts.mts";
import { containerArea, registerContainerUiFile } from "../../bedrock/storage/container-ui.mts";
import { containerMarker, containerSize } from "../../../compiler/ui/container.mts";
import type { JsonControl } from "../../bedrock/ui/ui-animation.mts";

export function neteaseStorageScreen(c: Config, rows: number, blockId?: string) {
  return c.id + "_storage_" + (blockId ?? rows) + ".screen";
}
export function neteaseStorageResources(c: Config, content: ContentDefinitions, files: Files) {
  const rows = [
    ...new Set(
      content.blocks.flatMap((b) => (b.container && !b.container.screen ? [b.container.rows] : [])),
    ),
  ];
  const plans = [
    ...rows.map((rowCount) => ({ rowCount, block: undefined })),
    ...content.blocks
      .filter((b) => b.container?.screen)
      .map((block) => ({ rowCount: block.container!.rows, block })),
  ];
  for (const { rowCount, block } of plans) {
    const ns = c.id + "_storage_" + (block?.id ?? rowCount),
      path = "ui/" + ns + ".json",
      height = 112 + rowCount * 18;
    const animations: Record<string, JsonControl> = {};
    const custom = block
      ? containerArea(
          c,
          block,
          "netease_container",
          ns,
          "enter",
          files,
          "resource_pack",
          animations,
        )
      : undefined;
    const ui = {
      namespace: ns,
      ...animations,
      "slot@common.container_item": { $item_collection_name: "netease_container" },
      slots: custom
        ? { ...custom, anchor_from: "top_left", anchor_to: "top_left", offset: [7, 16] }
        : {
            type: "grid",
            size: [162, "100%c"],
            anchor_from: "top_left",
            anchor_to: "top_left",
            offset: [7, 16],
            grid_dimensions: [9, rowCount],
            grid_item_template: ns + ".slot",
            collection_name: "netease_container",
            maximum_grid_items: rowCount * 9,
          },
      panel: {
        type: "panel",
        controls: [
          { "helpers@common.container_gamepad_helpers": {} },
          { "cursor@common.flying_item_renderer": { layer: 11 } },
          {
            "details@common.selected_item_details_factory": {
              control_name: "@common.selected_item_details",
            },
          },
          {
            "root@common.root_panel": {
              size: [176, height],
              controls: [
                { "background@common.dialog_background_opaque": { size: [176, height] } },
                {
                  title: {
                    type: "label",
                    anchor_from: "top_left",
                    anchor_to: "top_left",
                    offset: [7, 4],
                    text: block
                      ? (block.container!.title ?? block.displayName ?? block.id)
                      : "$container_title",
                    color: "$title_text_color",
                  },
                },
                { ["storage@" + ns + ".slots"]: {} },
                { "inventory@common.inventory_panel_bottom_half_with_label": {} },
                { "hotbar@common.hotbar_grid_template": {} },
                { "close@common.close_button": {} },
              ],
            },
          },
        ],
      },
      "screen@common.inventory_screen_common": {
        close_on_player_hurt: true,
        $screen_content: ns + ".panel",
        $screen_bg_content: "common.screen_background",
        $screen_background_alpha: 0.4,
      },
    };
    files["resource_pack/" + path] = JSON.stringify(ui, null, 2);
    registerContainerUiFile(files, "resource_pack", path);
  }
}

/** Native Python entry point for custom container slot events in rules-mode mods. */
export function neteaseContainerRuntime(c: Config, content: ContentDefinitions) {
  const plans = content.blocks
    .filter((block) => block.container?.screen)
    .map((block) => [
      containerMarker(c.id, block.id),
      [c.id + ":" + block.id, containerSize(block)],
    ]);
  if (!plans.length) return undefined;
  return `# -*- coding: utf-8 -*-
import json
import mod.server.extraServerApi as api

PLANS = dict(json.loads(${JSON.stringify(JSON.stringify(plans))}))

class ContainerController(object):
    def __init__(self, system):
        self.callbacks = {}
        self.factory = api.GetEngineCompFactory()
        for event in ("PlayerAddCustomContainerItemServerEvent", "PlayerRemoveCustomContainerItemServerEvent"):
            system.ListenForEvent(api.GetEngineNamespace(), api.GetEngineSystemName(), event, self, self.changed)

    def subscribe(self, block_id, callback):
        self.callbacks.setdefault(block_id, []).append(callback)

    def unsubscribe(self, block_id, callback):
        callbacks = self.callbacks.get(block_id, [])
        if callback in callbacks:
            callbacks.remove(callback)

    def item(self, value):
        value = value or {}
        if value.get("count", 0) <= 0:
            return None
        return {"typeId": value.get("newItemName", value.get("itemName")), "count": value["count"]}

    def changed(self, args):
        if args.get("collectionType") != "netease_container":
            return
        plan = PLANS.get(args.get("collectionName"))
        if not plan or not 0 <= args["collectionIndex"] < plan[1]:
            return
        callbacks = self.callbacks.get(plan[0], [])
        if not callbacks:
            return
        player = args["playerId"]
        dimension = self.factory.CreateDimension(player).GetEntityDimensionId()
        dimension_id = {0: "minecraft:overworld", 1: "minecraft:nether", 2: "minecraft:the_end"}.get(dimension, str(dimension))
        payload = {
            "block": {"typeId": plan[0], "dimensionId": dimension_id, "x": args["x"], "y": args["y"], "z": args["z"]},
            "slot": args["collectionIndex"],
            "previous": self.item(args.get("beforeItemDict")),
            "current": self.item(args.get("afterItemDict")),
            "player": {"id": player, "name": self.factory.CreateName(player).GetName()}
        }
        for callback in list(callbacks):
            callback(payload)
`;
}
