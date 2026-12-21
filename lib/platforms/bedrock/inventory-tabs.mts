import type { Files } from "../../build/artifacts.mts";
import type { Config } from "../../project/types.mts";
import type { CreativeTab } from "../../../sdk/creative.mts";
import {
  creativeIcon,
  tabMembers,
  type CreativePlan,
  type CreativeRow,
} from "../../compiler/creative.mts";
import { categories } from "./creative-sections.mts";
import type { JsonControl } from "./ui-animation.mts";

type Host = (typeof categories)[keyof typeof categories];
const selected: Record<Host, string> = {
  construction: "#is_left_tab_construct",
  equipment: "#is_left_tab_equipment",
  items: "#is_left_tab_items",
  nature: "#is_left_tab_nature",
};
const nav = "tab_navigation_panel_layout/navigation_tabs/content";
const body = "tab_content/tab_content_search_bar_panel";
const at = { anchor_from: "top_left", anchor_to: "top_left" };
const insert = (value: JsonControl[]) => ({
  modifications: [{ array_name: "controls", operation: "insert_front", value }],
});
const view = (source_property_name: string, target_property_name = "#visible") => ({
  binding_type: "view",
  source_property_name,
  target_property_name,
});
const global = (binding_name: string) => ({ binding_type: "global", binding_name });
// Same-control properties need an expression rather than a bare view reference.
const visibleWhen = (condition: string) =>
  view(condition.startsWith("#") ? "(" + condition + " = true)" : condition);
// Bedrock evaluates one binary operation per parenthesized expression.
function combine(parts: string[], op: "and" | "or"): string {
  if (parts.length === 1) return parts[0];
  const middle = Math.ceil(parts.length / 2);
  return (
    "(" +
    combine(parts.slice(0, middle), op) +
    " " +
    op +
    " " +
    combine(parts.slice(middle), op) +
    ")"
  );
}
const collection = (binding_name: string) => ({
  binding_type: "collection",
  binding_collection_name: "recipe_book",
  binding_name,
});

/** One host per native selection index on a page. A repeated index starts a new page. */
export function inventoryPages(tabs: readonly CreativeTab[]) {
  const pages: Partial<Record<Host, CreativeTab>>[] = [];
  for (const tab of tabs) {
    const host = categories[tab.fallback];
    if (!pages.length || pages.at(-1)![host]) pages.push({});
    pages.at(-1)![host] = tab;
  }
  return pages;
}

function arrowFace(left: boolean, hover = false, disabled = false) {
  const direction = left ? "left" : "right";
  return {
    type: "image",
    size: [20, 20],
    texture:
      "textures/ui/" +
      (disabled
        ? "recipe_book_dark_button_pressed"
        : hover
          ? "pocket_button_hover"
          : "pocket_button_default"),
    controls: [
      {
        chevron: {
          type: "image",
          size: [7, 7],
          layer: 1,
          texture: "textures/ui/arrow_" + direction + "_white",
          color: hover || disabled ? [1, 1, 1] : [0.12, 0.12, 0.12],
          alpha: disabled ? 0.4 : 1,
        },
      },
    ],
  };
}

// Each page boundary has two fixed controls sharing a radio selection.
// Moving a single toggle from right to left carries its hover state across the screen.
function arrow(name: string, left: boolean, bindings: JsonControl[]) {
  const states = ["unchecked", "checked", "unchecked_hover", "checked_hover"];
  return {
    [left ? name + "_back" : name]: {
      type: "toggle",
      radio_toggle_group: true,
      toggle_group_forced_index: left ? 0 : 1,
      toggle_group_default_selected: 0,
      size: [20, 20],
      sound_name: "random.click",
      sound_volume: 0.5,
      toggle_name: name,
      toggle_default_state: left,
      property_bag: { "#toggle_state": left },
      reset_on_focus_lost: false,
      focus_enabled: true,
      layer: 6,
      bindings,
      ...Object.fromEntries(states.map((state) => [state + "_control", state])),
      button_mappings: [
        {
          from_button_id: "button.menu_select",
          to_button_id: "button.menu_select",
          mapping_type: "pressed",
        },
        {
          from_button_id: "button.menu_ok",
          to_button_id: "button.menu_ok",
          mapping_type: "focused",
        },
      ],
      controls: states.map((state) => ({
        [state]: arrowFace(left, state.endsWith("hover")),
      })),
    },
  };
}

// The host collection includes vanilla items and other packs. Let the engine assign
// each cell's collection index, then collapse the non-matching cells in a stack.
function rowFilter(labels: string[]) {
  // Keep display text (including quotes) out of the expression language.
  const property_bag = Object.fromEntries(
    [...new Set(labels)].map((label, i) => ["#rw_label_" + i, label]),
  );
  // Keep a single running string. Once any label has been removed, later
  // subtractions cannot restore the original tooltip. Avoid nested OR trees
  // that lose the first group on the Bedrock client.
  const tooltip = "#recipe_hover_text";
  const bindings: JsonControl[] = [collection(tooltip)];
  const keys = Object.keys(property_bag);
  let rest = tooltip;
  for (let start = 0; start < keys.length; start += 8) {
    rest = keys.slice(start, start + 8).reduce((text, key) => "(" + text + " - " + key + ")", rest);
    if (start + 8 < keys.length) {
      const next = "#rw_remaining_" + bindings.length;
      bindings.push(view(rest, next));
      rest = next;
    }
  }
  bindings.push(view("(not (" + rest + " = " + tooltip + "))"));
  return { property_bag, bindings };
}

// The catalog and the visible cells must agree on which entries share a group header.
export function tabRows(plan: CreativePlan, tab: CreativeTab) {
  const rows: CreativeRow[] = [];
  for (const row of plan.rows) {
    if (row.tab !== tab) continue;
    const last = rows.at(-1);
    if (last && !last.group && !row.group) last.members.push(...row.members);
    else rows.push({ ...row, members: [...row.members] });
  }
  return rows;
}

function tabGrid(
  ui: JsonControl,
  plan: CreativePlan,
  tab: CreativeTab,
  key: string,
  active: JsonControl[],
) {
  // Native group headers occupy a slot too. Filter the whole tab in one
  // pass so a collapsed group never reserves space for its hidden members.
  const labels = tabRows(plan, tab).flatMap((row) => [
    row.group ? tab.title + " · " + row.group.title : tab.title,
    ...row.members.map((member) => member.displayName ?? member.id),
  ]);
  const cell = key + "_cell";
  ui[cell + "@crafting.grid_item_for_recipe_book"] = rowFilter(labels);
  // A native grid reserves indices even for filtered-out vanilla cells. Keep
  // the compact stack, but measure whole slots against the real scroll port.
  const slot = 18;
  // The classic split pane is 146px before margins, touch inset and scrollbar.
  // Budget one extra column of shrinkage without cloning a factory per item.
  const minColumns = 5;
  const ruler = key + "_ruler";
  // Measure on the other axis so child percentages never depend on the
  // stack's own content size. Each complete slot adds exactly 18px of height.
  ui[ruler] = {
    type: "stack_panel",
    orientation: "vertical",
    ...at,
    size: ["100%", "100%c"],
    controls: Array.from({ length: labels.length }, (_, index) => ({
      ["unit_" + index]: {
        type: "panel",
        size: ["100%", slot * 100 + "%x - " + ((index + 1) * slot - 1) * slot + "px"],
        min_size: [0, 0],
        max_size: ["100%", slot],
      },
    })),
  };
  const rows = Array.from({ length: Math.ceil(labels.length / minColumns) }, (_, i) => {
    const name = key + "_row_" + i;
    const strip = {
      type: "stack_panel",
      orientation: "horizontal",
      ...at,
      offset: [i ? -i * 100 + "%" : 0, 0],
      size: [labels.length * slot, slot],
      collection_name: "recipe_book",
      factory: { name: name + "_factory", control_name: "crafting." + cell },
      bindings: [
        {
          ...collection("#recipe_book_total_items"),
          binding_name_override: "#collection_length",
          binding_condition: "visible",
        },
      ],
    };
    // Row i disappears as soon as the preceding i rows fit every slot.
    const height = i
      ? Math.ceil(labels.length / i) * slot * slot + "px - " + slot * 100 + "%x"
      : slot;
    return {
      [name]: {
        type: "panel",
        ...at,
        size: ["100%", height],
        min_size: [0, 0],
        max_size: ["100%", slot],
        clips_children: true,
        controls: [
          { ["measure@crafting." + ruler]: {} },
          {
            span: {
              type: "panel",
              ...at,
              size: ["100%y", "100%sm"],
              controls: [
                {
                  viewport: {
                    type: "panel",
                    ...at,
                    size: ["100%", slot],
                    clips_children: true,
                    controls: [{ strip }],
                  },
                },
              ],
            },
          },
        ],
      },
    };
  });
  ui[key + "_content@common.crafting_root_input_panel"] = {
    type: "input_panel",
    size: ["100%", "100%c"],
    ...at,
    controls: [
      {
        rows: {
          type: "stack_panel",
          orientation: "vertical",
          ...at,
          size: ["100%", "100%c"],
          controls: rows,
        },
      },
    ],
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

/** Page the existing navigation buttons. Their toggle indices and slot input handlers stay native. */
export function inventoryTabs(c: Config, plan: CreativePlan, files: Files) {
  const pages = inventoryPages(plan.tabs);
  if (!pages.length) return;
  const prefix = "rw_" + c.id + "_page_";
  const ui: JsonControl = { namespace: "crafting" };
  const toggles = pages.map((_, i) => ({
    binding_type: "view",
    source_control_name: prefix + i,
    source_property_name: "#toggle_state",
    target_property_name: "#rw_next_" + i,
  }));
  const page = (i: number) =>
    i === pages.length - 1
      ? "#rw_next_" + i
      : "(#rw_next_" + i + " and not #rw_next_" + (i + 1) + ")";
  const base = "(not #is_creative_mode or not #rw_next_0)";
  const bindings = [global("#is_creative_mode"), ...toggles];
  const arrows: JsonControl[] = [];
  const onPage = (index: number) => (index === 0 ? "(not #rw_next_0)" : page(index - 1));
  const pageBindings = (index: number) => [...toggles, visibleWhen(onPage(index))];
  arrows.push({ start: { ...arrowFace(true, false, true), bindings: pageBindings(0) } });
  for (let i = 0; i <= pages.length; i++) {
    if (i > 0) arrows.push(arrow(prefix + (i - 1), true, pageBindings(i)));
    arrows.push({
      [prefix + "number_" + i]: {
        type: "label",
        size: ["100% - 40px", 20],
        text_alignment: "center",
        text: i + 1 + " / " + (pages.length + 1),
        localize: false,
        shadow: true,
        bindings: pageBindings(i),
      },
    });
    if (i < pages.length) arrows.push(arrow(prefix + i, false, pageBindings(i)));
  }
  arrows.push({ end: { ...arrowFace(false, false, true), bindings: pageBindings(pages.length) } });
  ui.recipe_book = insert([
    {
      [prefix + "arrows"]: {
        type: "stack_panel",
        orientation: "horizontal",
        size: ["100%", 20],
        anchor_from: "top_left",
        anchor_to: "bottom_left",
        offset: [0, -26],
        layer: 10,
        bindings: [{ ...global("#is_creative_mode"), binding_name_override: "#visible" }],
        controls: arrows,
      },
    },
  ]);
  const panes: JsonControl[] = [],
    titles: JsonControl[] = [],
    activeTabs: string[] = [];
  const hosts = Object.keys(selected) as Host[];
  for (const host of hosts) {
    const earlier = hosts.slice(0, hosts.indexOf(host));
    const leftEdges: string[] = [];
    const iconName = prefix + "icon_" + host;
    const icons: JsonControl[] = [
      { ["original@crafting." + host + "_icon"]: { bindings: [...bindings, view(base)] } },
    ];
    const available = [base];
    for (const [i, slots] of pages.entries()) {
      const tab = slots[host];
      if (!tab) continue;
      const key = prefix + "tab_" + tab.id;
      const icon = creativeIcon(tab, tabMembers(plan, tab));
      const texture = (("inventoryIcon" in icon && icon.inventoryIcon) || icon.texture).replace(
        /\.png$/,
        "",
      );
      available.push(page(i));
      // Hidden native panels collapse in the stack. The first remaining tab
      // needs the extra pixels that join the recipe book's rounded corner.
      const preceding = earlier.filter((name) => slots[name]);
      leftEdges.push(
        combine([page(i), ...preceding.map((name) => "(not #" + name + "_tab_visible)")], "and"),
      );
      icons.push({
        [key + "@common.tab_icon_image"]: {
          texture,
          bindings: [...bindings, view("(#is_creative_mode and " + page(i) + ")")],
        },
      });
      const condition = combine(["#is_creative_mode", page(i), selected[host]], "and");
      activeTabs.push(condition);
      const active = [...bindings, global(selected[host]), view(condition)];
      panes.push(tabGrid(ui, plan, tab, key, active));
      titles.push({
        [key + "_label"]: {
          type: "label",
          text: tab.title,
          localize: false,
          text_alignment: "right",
          size: ["100% - 5px", 10],
          color: "$title_text_color",
          layer: 3,
          bindings: active,
        },
      });
    }
    if (icons.length > 1) {
      ui[iconName] = { type: "panel", size: [17, 17], controls: icons };
      const control: JsonControl = { $tab_icon: "crafting." + iconName };
      ui[host + "_tab"] = control;
      if (host !== "construction") {
        const background = prefix + "background_" + host;
        const left = "(#is_creative_mode and " + combine(leftEdges, "or") + ")";
        const state = [...bindings, ...earlier.map((name) => global("#" + name + "_tab_visible"))];
        ui[background] = {
          type: "panel",
          controls: [
            {
              "normal@common_tabs.tab_image": {
                size: ["100%", "100%"],
                bindings: [...state, view("(not " + left + ")")],
              },
            },
            {
              edge: {
                type: "image",
                size: ["100%", "100%"],
                texture: "$edge_texture",
                variables: [
                  {
                    requires: "($is_checked_state and $is_hover_state)",
                    $edge_texture: "textures/ui/TabTopFrontLeftMostHover",
                  },
                  {
                    requires: "($is_checked_state and not $is_hover_state)",
                    $edge_texture: "textures/ui/TabTopFrontLeftMost",
                  },
                  {
                    requires: "(not $is_checked_state and $is_hover_state)",
                    $edge_texture: "textures/ui/TabTopBackLeftMostHover",
                  },
                  {
                    requires: "(not $is_checked_state and not $is_hover_state)",
                    $edge_texture: "textures/ui/TabTopBackLeftMost",
                  },
                ],
                bindings: [...state, view(left)],
              },
            },
          ],
        };
        control.$tab_image = "crafting." + background;
      }
    }
    const visible = "#" + host + "_tab_visible";
    ui[nav + "/" + host + "_tab_panel"] = {
      bindings: [
        ...bindings,
        global(visible),
        view("(" + visible + " and " + combine(available, "or") + ")"),
      ],
    };
  }
  const vanilla = [
    ...bindings,
    ...hosts.map((host) => global(selected[host])),
    view("(not " + combine(activeTabs, "or") + ")"),
  ];
  const heading = body + "/creative_label_and_filter_toggle_holder";
  ui[heading] = insert(titles);
  ui[heading + "/creative_label"] = { bindings: [global("#tab_label_text"), ...vanilla] };
  ui[body + "/items_panel"] = insert(panes);
  ui[body + "/items_panel/scroll_pane"] = { bindings: vanilla };
  files[c.id + "_RP/ui/inventory_screen.json"] = JSON.stringify(ui, null, 2);
}
