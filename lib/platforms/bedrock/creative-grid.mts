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

function slotButton(fixed: boolean) {
  const icon = { ...texture("$rw_icon", 4), size: [16, 16] };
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
}

export function catalogControls(ui: JsonControl, prefix: string) {
  const icon = { ...texture("$rw_icon", 4), size: [16, 16] };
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

// For a batch of N items, sample the first and last k slots at the same
// displacement. The two native indices differ by N-k. A single bucket of k
// possible origins needs only two reads, regardless of how many tabs are open.
function landmarks(batch: CatalogBatch) {
  const names = batch.members.map((m) => m.displayName ?? m.id);
  // A tooltip can contain formatting or a second line. Avoid pairs that
  // would also match another position in this batch (including substrings).
  for (let stride = Math.min(16, names.length - 1); stride > 1; stride--) {
    const end = names.length - stride;
    const pairs = names.slice(0, stride).map((first, i) => [first, names[end + i]]);
    if (
      pairs.every(
        ([a, b], i) => !pairs.some(([x, y], j) => i !== j && x.includes(a) && y.includes(b)),
      )
    )
      return pairs;
  }
  return [[names[0], names[names.length - 1]]];
}

// Bedrock 1.26's Items category ends in loom, four collapsible groups
// (banner patterns, sherds, templates and chains), then four loose items
// ending in the ominous trial key. Touch clients can expose the modifiers
// even when the offscreen recipe tooltips are empty. Check both edges of
// the run: one more item AFTER a 161-slot prefix must not look like 162.
function stockItems(name: string, bag: JsonControl, bindings: JsonControl[]) {
  const controls: JsonControl[] = [];
  const modifier = (i: number) => "#rw_modifier_" + i;
  for (let i = 152; i <= 158; i++) {
    const id = name + "_stock_" + i;
    controls.push({
      [id]: {
        type: "panel",
        size: [0, 0],
        collection_index: i,
        property_bag: { "#container_item_modifier": 0 },
        bindings: [
          {
            binding_type: "collection",
            binding_collection_name: "recipe_book",
            binding_name: "#container_item_modifier",
            binding_condition: "always_when_visible",
          },
        ],
      },
    });
    bag[modifier(i)] = 0;
    bindings.push(view("#container_item_modifier", modifier(i), id));
  }
  const signatures = [161, 162].map((start) => {
    const run = [8, 7, 6, 5].map((d) => "(" + modifier(start - d) + " = 2)");
    const loose = [9, 4].map((d) => "(" + modifier(start - d) + " = 0)");
    return "(" + balanced([...loose, ...run], "and") + " * " + start + ")";
  });
  bindings.push(view(balanced(signatures, "+"), "#rw_stock"));
  return {
    [name + "_stock"]: {
      type: "stack_panel",
      orientation: "vertical",
      size: [0, 0],
      collection_name: "recipe_book",
      controls,
    },
  };
}

export function catalogIndex(
  ui: JsonControl,
  batch: CatalogBatch,
  name: string,
  active: JsonControl[],
  limit: number,
  checkStockItems: boolean,
  fixedStart?: number,
) {
  const total = batch.members.length;
  const read = (field: string, alias?: string) => ({
    binding_type: "collection",
    binding_collection_name: "recipe_book",
    binding_name: field,
    ...(alias ? { binding_name_override: alias } : {}),
    binding_condition: "always_when_visible",
  });
  const bindings: JsonControl[] = [...active, read("#recipe_book_total_items", "#rw_count")];
  // A pinned, terminal batch needs no offscreen text, group scans, or
  // inherited calibration variables. Keep the count guard outside the slots.
  if (fixedStart !== undefined) {
    const count = fixedStart + total;
    if (!Number.isSafeInteger(count) || fixedStart < 0)
      throw Error("Invalid Bedrock creative prefix for " + batch.host);
    return {
      [name]: {
        type: "panel",
        size: [0, 0],
        visible: false,
        property_bag: { "#rw_count": 0, "#rw_ready": false },
        bindings: [...bindings, view("(#rw_count = " + count + ")", "#rw_ready")],
      },
    };
  }
  const pairs = landmarks(batch);
  const stride = pairs.length;
  const distance = total - stride;
  const probe = name + "_landmark";
  const watch = (expr: string, target: string, source?: string) => ({
    ...view(expr, target, source),
    binding_condition: "always_when_visible",
  });

  // Let a recipe grid assign each native slot by its position. A panel with
  // collection_index alone can expose a count but no item data. Keep the
  // name reads separate from the pair checks, outside the slot context.
  const cell = name + "_cell";
  const width = 32;
  const height = Math.ceil((limit + total - 1) / width);
  const cells = new Map<number, JsonControl>();
  ui[cell] = {
    type: "panel",
    size: [1, 1],
    bindings: [read("#recipe_hover_text")],
  };
  function sample(index: number) {
    const id = name + "_slot_" + index;
    cells.set(index, {
      [id + "@crafting." + cell]: { grid_position: [index % width, Math.floor(index / width)] },
    });
    return id;
  }
  const marker: JsonControl = { "#rw_hit": 0, "#rw_first": "" };
  const reads: JsonControl[] = [watch("#recipe_hover_text", "#rw_first", "$rw_first_cell")];
  if (distance) {
    marker["#rw_end"] = "";
    reads.push(watch("#recipe_hover_text", "#rw_end", "$rw_last_cell"));
  }
  // Reserve zero for a miss. Two matching pairs always exceed the limit.
  const radix = limit + 1;
  function contains(text: string, key: string, title: string) {
    marker[key] = title;
    return "(not ((" + text + " - " + key + ") = " + text + "))";
  }
  const terms = pairs.map(([first, last], j) => {
    const a = contains("#rw_first", "#rw_a" + j, first);
    const match = distance ? "(" + a + " and " + contains("#rw_end", "#rw_b" + j, last) + ")" : a;
    return "(" + match + " * " + (radix + stride - j) + ")";
  });
  const chunks: string[] = [];
  // Keep the paired predicates and count guards in short view expressions.
  for (let start = 0; start < terms.length; start += 2) {
    const id = "#match_" + start;
    marker[id] = 0;
    reads.push(watch(balanced(terms.slice(start, start + 2), "+"), id));
    chunks.push(id);
  }
  reads.push(watch("(" + balanced(chunks, "+") + " + 0)", "#rw_hit"));
  ui[probe] = { type: "panel", size: [1, 1], property_bag: marker, bindings: reads };

  const children: JsonControl[] = [];
  const profile = "$" + name + "_";
  const bag: JsonControl = {
    "#rw_count": 0,
    "#rw_base": -1,
    "#rw_ready": false,
    "#rw_stock": 0,
    "#rw_use_stock": false,
    "#rw_use_snapshot": false,
    "#rw_snapshot_size": profile + "size",
    "#rw_snapshot_start": profile + "start",
  };
  const stock = checkStockItems ? [stockItems(name, bag, bindings)] : [];
  let parts: string[] = [];
  for (let offset = 0; offset < limit; offset += stride) {
    const id = name + "_p" + offset;
    const index = offset + stride - 1;
    const last = index + distance;
    children.push({
      [id + "@crafting." + probe]: {
        $rw_first_cell: sample(index),
        ...(distance ? { $rw_last_cell: sample(last) } : {}),
      },
    });
    const hit = "#hit_" + offset;
    bag[hit] = 0;
    bindings.push(watch("#rw_hit", hit, id));
    // Hidden cells may retain their last value when the native list shrinks.
    parts.push(
      "((" + hit + " + ((" + hit + " > 0) * " + offset + ")) * (#rw_count > " + last + "))",
    );
  }
  for (let depth = 0; parts.length > 1; depth++) {
    const current = parts;
    parts = [];
    for (let j = 0; j < current.length; j += 4) {
      const id = "#sum_" + depth + "_" + j;
      bag[id] = 0;
      bindings.push(watch("(" + balanced(current.slice(j, j + 4), "+") + " + 0)", id));
      parts.push(id);
    }
  }
  // Only a unique pair of titles may resolve a shifted batch. For an
  // unmodified category require an exact fit after the native group run.
  // A map snapshot cannot overrule contradictory native evidence.
  const sum = parts[0];
  bindings.push(
    view(
      "((" + sum + " = 0) and ((#rw_stock > 0) and (#rw_count = (#rw_stock + " + total + "))))",
      "#rw_use_stock",
    ),
    view(
      "(((" +
        sum +
        " = 0) and (not #rw_use_stock)) and ((#rw_count = #rw_snapshot_size) and " +
        "((#rw_stock = 0) or (#rw_stock = #rw_snapshot_start))))",
      "#rw_use_snapshot",
    ),
    view(
      "(((" +
        sum +
        " - " +
        (radix + 1) +
        ") + (#rw_use_stock * (#rw_stock + " +
        (radix + 1) +
        "))) + (#rw_use_snapshot * (#rw_snapshot_start + " +
        (radix + 1) +
        ")))",
      "#rw_base",
    ),
    view(
      "(((not (#rw_base < 0)) and (#rw_base < " +
        limit +
        ")) and (#rw_count > (#rw_base + " +
        (total - 1) +
        ")))",
      "#rw_ready",
    ),
  );
  return {
    [name]: {
      type: "panel",
      [profile + "size|default"]: -1,
      [profile + "start|default"]: -1,
      size: [width, height],
      visible: false,
      property_bag: bag,
      bindings,
      controls: [
        {
          [name + "_source"]: {
            type: "grid",
            size: [width, height],
            grid_dimensions: [width, height],
            collection_name: "recipe_book",
            bindings: [read("#recipe_book_total_items", "#maximum_grid_items")],
            controls: [...cells.values()],
          },
        },
        ...stock,
        ...children,
      ],
    },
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
  fixedStart?: number,
) {
  const button = common + (fixedStart === undefined ? "slot" : "fixed_slot");
  ui[button + "@common.button"] ??= slotButton(fixedStart !== undefined);
  for (const section of tab.sections) {
    section.members.forEach((entry, i) => {
      const index = section.start + i;
      ui[templates + index + "@crafting." + button] = {
        ...(fixedStart === undefined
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
