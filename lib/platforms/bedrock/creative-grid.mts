import { creativeIcon } from "../../compiler/creative.mts";
import type { JsonControl } from "./ui-animation.mts";
import { iconTexture, type CatalogBatch, type CatalogTab } from "./creative-layout.mts";

const at = { anchor_from: "top_left", anchor_to: "top_left" };
const slot = 18;
const view = (
  source_property_name: string,
  target_property_name = "#visible",
  source_control_name?: string,
) => ({
  binding_type: "view",
  source_property_name,
  target_property_name,
  ...(source_control_name ? { source_control_name } : {}),
  binding_condition: "always",
});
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

export function catalogControls(ui: JsonControl, prefix: string) {
  const icon = { ...texture("$rw_icon", 4), size: [16, 16] };
  const select = (from_button_id: string, to_button_id: string) => ({
    from_button_id,
    to_button_id,
    mapping_type: "pressed",
    consume_event: true,
  });
  ui[prefix + "slot@common.button"] = {
    size: [slot, slot],
    property_bag: { "#collection_name": "recipe_book", "#collection_index": -1 },
    tts_control_header: "$rw_label",
    "$rw_background|default": "textures/ui/recipe_book_dark_button",
    bindings: [
      view("(((#rw_base + $rw_n) * #rw_ready) - 1)", "#collection_index", "$rw_source"),
      view("#rw_ready", "#enabled", "$rw_source"),
    ],
    button_mappings: [
      select("button.menu_select", "button.recipe_select"),
      select("button.menu_ok", "button.recipe_select"),
      select("button.menu_auto_place", "button.recipe_tertiary"),
      select("button.controller_secondary_select", "button.recipe_tertiary"),
    ],
    controls: [
      { base: texture("$rw_background") },
      { default: { type: "panel" } },
      { hover: { type: "panel", controls: hover() } },
      { pressed: texture("textures/ui/recipe_book_dark_button_pressed", 1) },
      { icon },
    ],
  };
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
              { icon },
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

function balanced(terms: string[], operator: string): string {
  if (terms.length === 1) return terms[0];
  const half = Math.ceil(terms.length / 2);
  return (
    "(" +
    balanced(terms.slice(0, half), operator) +
    " " +
    operator +
    " " +
    balanced(terms.slice(half), operator) +
    ")"
  );
}

// Sample every k-th native slot. Exactly one sample falls inside a run of k
// consecutive, unambiguous titles, regardless of how many packs precede us.
// The matching title gives the displacement within the run. Never add an
// artificial item to the catalog or derive a recipe index from the UI order.
function landmark(batch: CatalogBatch) {
  const names = batch.members.map((m) => m.displayName || m.id);
  const frequencies = new Map<string, number>();
  for (const title of names) frequencies.set(title, (frequencies.get(title) ?? 0) + 1);
  let index = 0,
    stride = 0,
    run = 0;
  for (let i = names.length - 1; i >= 0 && stride < 16; i--) {
    const title = names[i];
    const unique =
      frequencies.get(title) === 1 && !names.some((other, j) => i !== j && other.includes(title));
    run = unique ? run + 1 : 0;
    if (run > stride) {
      index = i;
      stride = run;
    }
  }
  if (stride) return { index, labels: names.slice(index, index + stride), span: 0 };
  // With only duplicate titles the distance between the first and last
  // occurrence of the longest title disambiguates a contiguous batch.
  const label = names.reduce((a, b) => (a.length > b.length ? a : b));
  index = names.indexOf(label);
  return { index, labels: [label], span: names.lastIndexOf(label) - index };
}

export function catalogIndex(
  ui: JsonControl,
  batch: CatalogBatch,
  name: string,
  active: JsonControl[],
  limit: number,
) {
  const { index, labels, span } = landmark(batch);
  const stride = labels.length;
  const total = batch.members.length;
  const probe = name + "_landmark";
  const read = (field: string, alias?: string) => ({
    binding_type: "collection",
    binding_collection_name: "recipe_book",
    binding_name: field,
    ...(alias ? { binding_name_override: alias } : {}),
    binding_condition: "always_when_visible",
  });
  const watch = (expr: string, target: string, source?: string) => ({
    ...view(expr, target, source),
    binding_condition: "always_when_visible",
  });
  // One-based offsets reserve zero for a miss. Adding two matches is
  // guaranteed to fall outside the allowed interval.
  const radix = limit + 1;
  const marker: JsonControl = { "#rw_hit": 0, "#hover_text": "" };
  const reads: JsonControl[] = [
    { binding_type: "collection_details", binding_collection_name: "recipe_book" },
    read("#recipe_hover_text", "#hover_text"),
  ];
  const terms = labels.map((title, j) => {
    const label = "#rw_label_" + j;
    marker[label] = title;
    return "((not ((#hover_text - " + label + ") = #hover_text)) * " + (radix + stride - j) + ")";
  });
  const chunks: string[] = [];
  for (let start = 0; start < terms.length; start += 4) {
    const id = "#match_" + start;
    marker[id] = 0;
    reads.push(watch(balanced(terms.slice(start, start + 4), "+"), id));
    chunks.push(id);
  }
  reads.push(watch("(" + balanced(chunks, "+") + " + 0)", "#rw_hit"));
  ui[probe] = { type: "panel", size: [0, 0], property_bag: marker, bindings: reads };
  const children: JsonControl[] = [];
  const bindings: JsonControl[] = [...active, read("#recipe_book_total_items", "#rw_count")];
  const bag: JsonControl = {
    "#rw_count": 0,
    "#rw_tail": -1,
    "#rw_base": -1,
    "#rw_ready": false,
  };
  // bedrockCreative writes each host's loose batch last. The count remains
  // available on clients which don't bind hover text to offscreen controls.
  bindings.push(view("(#rw_count - " + total + ")", "#rw_tail"));
  for (let offset = 0; offset < limit + span; offset += stride) {
    const id = name + "_p" + offset;
    children.push({
      [id + "@crafting." + probe]: { collection_index: offset + index + stride - 1 },
    });
    const ref = "#hit_" + offset;
    bag[ref] = 0;
    bindings.push(watch("#rw_hit", ref, id));
  }
  let parts: string[] = [];
  for (let offset = 0; offset < limit; offset += stride) {
    const hit = "#hit_" + offset;
    const value = "(" + hit + " + ((" + hit + " > 0) * " + offset + "))";
    parts.push(span ? "(" + value + " * (#hit_" + (offset + span) + " > 0))" : value);
  }
  // Keep individual binding expressions short even for a one-item tab.
  for (let depth = 0; parts.length > 1; depth++) {
    const current = parts;
    parts = [];
    for (let j = 0; j < current.length; j += 8) {
      const id = "#sum_" + depth + "_" + j;
      bag[id] = 0;
      bindings.push(watch("(" + balanced(current.slice(j, j + 8), "+") + " + 0)", id));
      parts.push(id);
    }
  }
  // A zero sum means there is no title evidence. Use the suffix in that
  // case. Otherwise take the matched origin and check the complete interval.
  // Two hits cannot produce a valid origin because each includes the radix.
  const hit = parts[0];
  bindings.push(
    view("((" + hit + " - " + (radix + 1) + ") * (" + hit + " > 0))", "#rw_match"),
    view("(#rw_match + (#rw_tail * (" + hit + " = 0)))", "#rw_base"),
    view(
      "(((#rw_count > " +
        (total - 1) +
        ") and (#rw_base < " +
        limit +
        ")) and " +
        "((not (#rw_base < 0)) and (not (#rw_base > #rw_tail))))",
      "#rw_ready",
    ),
  );
  // A child of the recipe stack has a slot context. Keep the aggregate
  // count and the reducer outside it, even when some sampled slots do not exist.
  return {
    [name]: {
      type: "panel",
      size: [0, 0],
      visible: false,
      property_bag: bag,
      bindings,
      controls: [
        {
          [name + "_source"]: {
            type: "stack_panel",
            orientation: "vertical",
            size: [0, 0],
            collection_name: "recipe_book",
            controls: children,
          },
        },
      ],
    },
  };
}

// Keep status in the title. The local grid remains usable while the native
// recipe collection is loading. Exclude ambiguous and out-of-bounds slots.
export function catalogStatus(indexState: string) {
  return {
    type: "label",
    ...at,
    size: ["56%", 10],
    text: "#text",
    localize: false,
    text_alignment: "left",
    color: "$title_text_color",
    visible: false,
    bindings: [
      view("(not #rw_ready)", "#visible", indexState),
      view("((('暂停 ' + #rw_count) + '/') + #rw_base)", "#text", indexState),
    ],
  };
}

// Reuse the same column layout for every strip of a given width. Geometry
// depends on the section's leading slot and the strip number, never on which
// item it contains. Keep these scratch fields local to the strip.
function columnTemplate(columns: number) {
  const bag: JsonControl = { "#k": "$rw_k", "#left": 0, "#x": 0 };
  const bindings: JsonControl[] = [
    view("$rw_first", "#left", "$rw_state"),
    view("((#left + #k) - (((#left + #k) > " + (columns - 1) + ") * " + columns + "))", "#x"),
  ];
  const controls: JsonControl[] = [
    {
      shift: { type: "panel", size: [0, 0], property_bag: bag, bindings },
    },
  ];
  let remaining = "#x";
  for (let bit = 2 ** Math.floor(Math.log2(columns - 1)); bit >= 1; bit /= 2) {
    const test = "(" + remaining + " > " + (bit - 1) + ")";
    controls.push({
      ["pad" + bit]: {
        type: "panel",
        size: [bit * slot, 1],
        visible: false,
        bindings: [{ ...view(test, "#visible", "shift"), resolve_sibling_scope: true }],
      },
    });
    if (bit > 1) {
      const next = "#rest" + bit;
      bag[next] = 0;
      bindings.push(view("(" + remaining + " - (" + test + " * " + bit + "))", next));
      remaining = next;
    }
  }
  controls.push({ "slots@$rw_cells": {} });
  return {
    type: "stack_panel",
    orientation: "horizontal",
    ...at,
    size: ["100%", "100%cm"],
    controls,
  };
}

// Columns in the same section always keep their relative vertical order.
// Only the number of leading cells changes when an earlier section opens.
// Decompose that number into powers of two using comparisons and subtraction:
// Bedrock UI division can produce floats, and offsets are not binding targets.
function layout(
  ui: JsonControl,
  tab: CatalogTab,
  prefix: string,
  columns: number,
  templates: string,
  common: string,
  active: JsonControl[],
  mode: string,
) {
  const state = prefix + "_state";
  // A Bedrock view binding must reference a property. The first section
  // starts at zero regardless of the toggles, so never emit a numeric view.
  const bag: JsonControl = { "#start_0": 0 };
  const bindings: JsonControl[] = [
    ...active.slice(0, -1),
    { binding_type: "global", binding_name: mode },
    view("(" + active.at(-1)!.source_property_name + " and " + mode + ")"),
  ];
  function field(key: string, expression: string, source?: string) {
    const id = "#" + key;
    bag[id] = source ? false : 0;
    bindings.push({ ...view(expression, id, source), binding_condition: "always_when_visible" });
    return id;
  }
  const show = (condition: string) => ({
    visible: false,
    bindings: [view(condition, "#visible", state)],
  });
  function pad(size: number[], when: string) {
    return { type: "panel", size, ...show(when) };
  }
  function rowSpacers(key: string, remaining: string, max: number) {
    const pads: JsonControl[] = [];
    for (let bit = 2 ** Math.floor(Math.log2(max)); bit >= 1; bit /= 2) {
      const name = key + "_" + bit;
      const value = bit * columns;
      const test = "(" + remaining + " > " + (value - 1) + ")";
      pads.push({ [name]: pad([1, bit * slot], test) });
      remaining = field(name, "(" + remaining + " - (" + test + " * " + value + "))");
    }
    return { pads, remaining };
  }
  const vertical = (controls: JsonControl[]) => ({
    type: "stack_panel",
    orientation: "vertical",
    ...at,
    size: ["100%", "100%c"],
    controls,
  });
  const column = common + "col" + columns;
  ui[column] ??= columnTemplate(columns);
  const memberColumn = common + "members" + columns;
  ui[memberColumn + "@crafting." + column] ??= {
    visible: false,
    bindings: [view("$rw_open", "#visible", "$rw_state")],
  };
  const wrap = common + "wrap" + columns;
  ui[wrap] ??= {
    type: "panel",
    size: [slot, slot],
    visible: false,
    bindings: [view("(($rw_first + $rw_k) > " + (columns - 1) + ")", "#visible", "$rw_state")],
  };
  const sections: JsonControl[] = [];
  let cursor = "",
    maxStart = 0;
  for (const [i, section] of tab.sections.entries()) {
    const { group, members, start } = section;
    const head = Number(!!group);
    const toggle = prefix + "_toggle_" + i;
    const open = group ? field("open_" + i, "#toggle_state", toggle) : "";
    const base = i === 0 ? "#start_0" : field("start_" + i, cursor);
    const { pads, remaining } = rowSpacers("y_" + i, base, Math.floor(maxStart / columns));
    const count = members.length + head;
    const strips: JsonControl[] = [];
    for (let k = 0; k < Math.min(count, columns); k++) {
      const cells: JsonControl[] = [];
      if (k > 0 && maxStart + k >= columns) cells.push({ ["wrap@crafting." + wrap]: {} });
      if (group && k === 0) {
        cells.push({
          [toggle + "@crafting." + common + "group"]: {
            $toggle_name: toggle,
            $focus_id: toggle,
            $rw_open: open,
            $rw_state: state,
            $rw_label: group.title,
            $rw_icon: iconTexture(creativeIcon(group, members)),
          },
        });
      }
      const entries: JsonControl[] = [];
      for (let j = k; j < count; j += columns) {
        if (group && j === 0) continue;
        const index = start + j - head;
        entries.push({
          ["item_" + index + "@crafting." + templates + index]: {},
        });
      }
      // Only the header shares a strip with items that must be collapsed
      // separately. Other strips can put their items directly in the stack.
      if (group && k === 0 && entries.length) {
        cells.push({
          ["members@crafting." + common + "stack"]: { controls: entries, ...show(open) },
        });
      } else for (const entry of entries) cells.push(entry);
      const stack = templates + start + "_" + columns + "_" + k;
      ui[stack + "@crafting." + common + "stack"] = { controls: cells };
      strips.push({
        ["column_" + k + "@crafting." + (group && k !== 0 ? memberColumn : column)]: {
          $rw_k: k,
          $rw_cells: "crafting." + stack,
        },
      });
    }
    sections.push({
      ["section_" + i]: vertical([
        ...pads,
        {
          columns: {
            type: "panel",
            ...at,
            size: ["100%", "100%cm"],
            $rw_first: remaining,
            ...(group ? { $rw_open: open } : {}),
            controls: strips,
          },
        },
      ]),
    });
    cursor = group
      ? "((" + base + " + 1) + (" + open + " * " + members.length + "))"
      : "(" + base + " + " + members.length + ")";
    maxStart += count;
  }
  return {
    state: { type: "panel", size: [0, 0], property_bag: bag, bindings },
    grid: {
      type: "panel",
      size: [columns * slot, "100%cm"],
      anchor_from: "top_middle",
      anchor_to: "top_middle",
      controls: sections,
    },
  };
}

export function catalogPane(
  ui: JsonControl,
  tab: CatalogTab,
  key: string,
  active: JsonControl[],
  common: string,
  indexState: string,
  states: JsonControl[],
  templates: string,
) {
  for (const section of tab.sections) {
    section.members.forEach((entry, i) => {
      const index = section.start + i;
      ui[templates + index + "@crafting." + common + "slot"] = {
        $rw_n: index + 1,
        $focus_id: "($rw_layout + '_i" + index + "')",
        $rw_label: entry.displayName ?? entry.id,
        $rw_icon: iconTexture(entry),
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
