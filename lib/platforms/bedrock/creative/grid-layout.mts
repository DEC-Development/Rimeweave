import { creativeIcon } from "../../../compiler/creative.mts";
import type { JsonControl } from "../ui/ui-animation.mts";
import { iconTexture, type CatalogTab } from "./creative-layout.mts";
import { at, slot, view } from "./grid-primitives.mts";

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
export function layout(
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
        const icon = creativeIcon(group, members);
        const face = tab.blockFaces?.get(icon.id);
        cells.push({
          [toggle + "@crafting." + common + "group"]: {
            $toggle_name: toggle,
            $focus_id: toggle,
            $rw_open: open,
            $rw_state: state,
            $rw_label: group.title,
            $rw_icon: iconTexture(icon),
            ...(face ? { $rw_face: face } : {}),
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
