import type { JsonControl } from "../ui/ui-animation.mts";
import { at, slot, view } from "./grid-primitives.mts";

const texture = (name: string, layer = 0) => ({ type: "image", texture: name, layer });
const marker = (open: boolean) =>
  "textures/ui/recipe_book_" + (open ? "collapse" : "expand") + "_icon";

function hover() {
  return [
    { "highlight@common.highlight_slot": { layer: 1 } },
    { "edge@common.white_border_slot": { layer: 2 } },
    { "label@common.hover_text": { layer: 80, property_bag: { "#hover_text": "$rw_label" } } },
  ];
}

function slotFaces(face?: string) {
  return [
    { base: texture("$rw_background") },
    { default: { type: "panel" } },
    { hover: { type: "panel", controls: hover() } },
    { pressed: texture("textures/ui/recipe_book_dark_button_pressed", 1) },
    face ? { ["icon@" + face]: { layer: 4, size: [16, 16] } }
      : { icon: { ...texture("$rw_icon", 4), size: [16, 16] } },
  ];
}

export function slotButton(fixed: boolean, classic71 = false) {
  const select = (from_button_id: string, to_button_id: string) => ({
    from_button_id,
    to_button_id,
    mapping_type: "pressed",
    consume_event: true,
  });
  return {
    size: [slot, slot],
    ...(!fixed && { property_bag: { "#collection_name": "recipe_book", "#collection_index": -1 } }),
    tts_control_header: "$rw_label",
    "$rw_background|default": "textures/ui/recipe_book_dark_button",
    bindings: [
      ...(!fixed
        ? [view("(((#rw_base + $rw_n) * #rw_ready) - 1)", "#collection_index", "$rw_source")]
        : []),
      view("#rw_ready", "#enabled", "$rw_source"),
    ],
    button_mappings: [
      select("button.menu_select", "button.recipe_select"),
      select("button.menu_ok", "button.recipe_select"),
      ...(classic71 ? [
        select("button.menu_secondary_select", "button.recipe_secondary"),
        select("button.controller_select", "button.recipe_secondary"),
      ] : []),
      select("button.menu_auto_place", "button.recipe_tertiary"),
      select("button.controller_secondary_select", "button.recipe_tertiary"),
    ],
    controls: slotFaces(classic71 ? "$rw_face" : undefined),
  };
}

// A real collection parent makes Bedrock supply the selection context to
// its own recipe button. The same physical cell can appear in four layouts.
export function nativeRecipeSlot(source: string, match: string, dynamic: boolean) {
  const fallback = slotButton(false, true);
  return {
    type: "stack_panel",
    orientation: "horizontal",
    size: [slot, slot],
    collection_name: "recipe_book",
    "$rw_background|default": "textures/ui/recipe_book_dark_button",
    controls: [
      {
        "take@crafting.creative_no_coalesce_container_slot_button": {
          size: [slot, slot],
          collection_index: "$rw_index",
          $item_collection_name: "recipe_book",
          tts_control_header: "$rw_label",
          default_control: "default",
          hover_control: "hover",
          pressed_control: "pressed",
          visible: false,
          bindings: [
            { binding_type: "collection_details", binding_collection_name: "recipe_book" },
            view(match, "#visible", source),
          ],
          // Inherit the indexed button's recipe_book context. For blocks
          // common.item_renderer reads the same item data as the hotbar.
          controls: slotFaces("$rw_native_face"),
        },
      },
      // An expanded vanilla group or another pack can shift every index.
      // Only the original, independently verified lookup may serve that case.
      dynamic ? {
        "shifted@common.button": {
          ...fallback,
          visible: false,
          bindings: [...fallback.bindings, view("(not " + match + ")", "#visible", source)],
        },
      } : {
        unavailable: {
          type: "panel",
          size: [slot, slot],
          visible: false,
          bindings: [view("(not " + match + ")", "#visible", source)],
          controls: [{ base: texture("$rw_background") }, { "icon@$rw_face": { layer: 4, size: [16, 16] } }],
        },
      },
    ],
  };
}

export function catalogControls(ui: JsonControl, prefix: string, classic71 = false) {
  const icon = { ...texture("$rw_icon", 4), size: [16, 16] };
  if (classic71) ui[prefix + "flat"] = icon;
  // The same local toggle moves with its column. No duplicated toggle state.
  const group: JsonControl = {
    size: [slot, slot],
    $toggle_binding_type: "none",
    $toggle_default_state: false,
    $radio_toggle_group: false,
    reset_on_focus_lost: false,
    $toggle_tts_header: "$rw_label",
    $button_type_panel: "common.empty_panel",
    property_bag: { "#toggle_state": false },
  };
  for (const hot of [false, true]) {
    const face = prefix + (hot ? "hot" : "normal");
    for (const checked of ["checked", "unchecked"])
      for (const locked of ["", "_locked"])
        group["$" + checked + locked + (hot ? "_hover" : "") + "_control"] = "crafting." + face;
    ui[face] = {
      type: "panel",
      controls: [
        ...[false, true].map((open) => ({
          [open ? "expanded" : "collapsed"]: {
            type: "panel",
            visible: !open,
            bindings: [view(open ? "$rw_open" : "(not $rw_open)", "#visible", "$rw_state")],
            controls: [
              {
                base: texture(
                  open
                    ? "textures/ui/recipe_book_dark_button_pressed"
                    : "textures/ui/recipe_book_light_button",
                ),
              },
              classic71 ? { "icon@$rw_face": { layer: 4 } } : { icon },
              { "mark@crafting.item_overlay_image": { texture: marker(open), layer: 8 } },
            ],
          },
        })),
        ...(hot ? hover() : []),
      ],
    };
  }
  ui[prefix + "group@common.layout_template_toggle"] = group;
  ui[prefix + "stack"] = {
    type: "stack_panel",
    orientation: "vertical",
    ...at,
    size: [slot, "100%c"],
  };
}
