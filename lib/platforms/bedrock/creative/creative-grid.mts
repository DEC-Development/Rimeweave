import type { JsonControl } from "../ui/ui-animation.mts";
import { iconTexture, type CatalogTab } from "./creative-layout.mts";
import { at } from "./grid-primitives.mts";
import { catalogControls, nativeRecipeSlot, slotButton } from "./grid-controls.mts";
import { layout } from "./grid-layout.mts";

export { catalogControls };
export { catalogIndex } from "./recipe-index.mts";

export function catalogPane(
  ui: JsonControl,
  tab: CatalogTab,
  key: string,
  active: JsonControl[],
  common: string,
  indexState: string,
  states: JsonControl[],
  templates: string,
  fixedStart?: number,
  classic71 = false,
  native?: { start: number; match: string },
) {
  const button = native ? indexState + "_slot" : common + (fixedStart === undefined ? "slot" : "fixed_slot");
  if (native) ui[button] ??= nativeRecipeSlot(indexState, native.match, fixedStart === undefined);
  else ui[button + "@common.button"] ??= slotButton(fixedStart !== undefined, classic71);
  for (const section of tab.sections) {
    section.members.forEach((entry, i) => {
      const index = section.start + i;
      const face = tab.blockFaces?.get(entry.id);
      ui[templates + index + "@crafting." + button] = {
        ...(native
          ? { $rw_index: native.start + index, $rw_n: index + 1 }
          : fixedStart === undefined
          ? { $rw_n: index + 1 }
          : {
              property_bag: {
                "#collection_name": "recipe_book",
                "#collection_index": fixedStart + index,
              },
            }),
        $focus_id: "($rw_layout + '_i" + index + "')",
        $rw_label: entry.displayName ?? entry.id,
        $rw_icon: iconTexture(entry),
        ...(face ? { $rw_face: face, $rw_native_face: "common.item_renderer" } : {}),
        ...(!section.group ? { $rw_background: "textures/ui/recipe_book_item_bg" } : {}),
      };
    });
  }
  const grids: JsonControl[] = [];
  for (const [columns, split, touch] of [
    [17, false, false],
    [7, true, false],
    [16, false, true],
    [6, true, true],
  ] as const) {
    const name = key + "_" + columns;
    const state = name + "_state";
    const mode = split ? "#is_recipe_book_layout" : "#is_creative_layout";
    const ignored = touch ? "(not $touch)" : "$touch";
    const compiled = layout(ui, tab, name, columns, templates, common, active, mode);
    states.push({ [state]: { ...compiled.state, ignored } });
    ui[name + "_grid"] = {
      ...compiled.grid,
      $rw_layout: name,
      $rw_source: indexState,
      $rw_state: state,
    };
    grids.push({
      ["slots_" + columns + "@crafting." + name + "_grid"]: {
        ignored,
        visible: false,
        bindings: [
          { binding_type: "global", binding_name: mode, binding_name_override: "#visible" },
        ],
      },
    });
  }
  ui[key + "_content@common.crafting_root_input_panel"] = {
    type: "input_panel",
    size: ["100%", "100%c"],
    ...at,
    controls: grids,
  };
  return {
    [key + "_pane@crafting.scroll_panel"]: {
      size: ["100%", "100%"],
      $scroll_view_name: key + "_scroll",
      $scrolling_content: "crafting." + key + "_content",
      $collection_name: "recipe_book",
      $scroll_view_port_offset: [0, 0],
      $scroll_view_port_offset_touch: [0, 0],
      $scroll_view_port_size: ["100%", "100%"],
      $scroll_view_port_size_touch: ["100% - 16px", "100%"],
      $view_port_clip_background: false,
      layer: 3,
      bindings: active,
    },
  };
}
