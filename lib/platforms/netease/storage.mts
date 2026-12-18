import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import type { Files } from "../../build/artifacts.mts";

export function neteaseStorageScreen(c: Config, rows: number) {
  return c.id + "_storage_" + rows + ".screen";
}
export function neteaseStorageResources(c: Config, content: ContentDefinitions, files: Files) {
  const rows = [...new Set(content.blocks.flatMap((b) => (b.container ? [b.container.rows] : [])))];
  if (!rows.length) return;
  const defsPath = "resource_pack/ui/_ui_defs.json",
    defs = files[defsPath] ? JSON.parse(String(files[defsPath])) : { ui_defs: [] };
  for (const rowCount of rows) {
    const ns = c.id + "_storage_" + rowCount,
      path = "ui/" + ns + ".json",
      height = 112 + rowCount * 18;
    const ui = {
      namespace: ns,
      "slot@common.container_item": { $item_collection_name: "netease_container" },
      slots: {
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
                    text: "$container_title",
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
    if (!defs.ui_defs.includes(path)) defs.ui_defs.push(path);
  }
  files[defsPath] = JSON.stringify(defs, null, 2);
}
