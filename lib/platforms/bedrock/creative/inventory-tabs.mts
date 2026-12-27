import type { Files } from "../../../build/artifacts.mts";
import type { Config } from "../../../project/types.mts";
import type { CreativeTab } from "../../../../sdk/creative.mts";
import { creativeIcon, tabMembers, type CreativePlan } from "../../../compiler/creative.mts";
import { catalogBatches, iconTexture } from "./creative-layout.mts";
import { catalogPane, catalogIndex, catalogControls } from "./creative-grid.mts";
import { categories } from "./creative-sections.mts";
import { bedrockVersion } from "../version.mts";
import type { JsonControl } from "../ui/ui-animation.mts";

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
function combine(parts: string[], op: "and" | "or" | "+"): string {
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

/** Page the existing navigation buttons. Their toggle indices and slot input handlers stay native. */
export function inventoryTabs(
  c: Config,
  plan: CreativePlan,
  files: Files,
  batches = catalogBatches(plan),
) {
  const pages = inventoryPages(plan.tabs);
  if (!pages.length) return;
  const prefix = "rw_" + c.id + "_page_";
  const ui: JsonControl = { namespace: "crafting" };
  catalogControls(ui, prefix);
  const states: JsonControl[] = [];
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
  const navigation: JsonControl[] = [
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
  ];
  const panes: JsonControl[] = [],
    titles: JsonControl[] = [],
    activeTabs: string[] = [];
  const hosts = Object.keys(selected) as Host[];
  for (const host of hosts) {
    const batch = batches.get(host);
    const fixedStart = c.bedrockCreativePrefix?.[host];
    const indexState = prefix + host + "_index";
    if (batch) {
      const activeConditions = pages.flatMap((slots, i) => (slots[host] ? [page(i)] : []));
      const nativeExtras = plan.rows
        .filter((row) => !row.tab && categories[row.section] === host)
        .reduce((sum, row) => sum + row.members.length + 1, 0);
      states.push(
        catalogIndex(
          ui,
          batch,
          indexState,
          [
            ...bindings,
            global(selected[host]),
            view(
              combine(
                ["#is_creative_mode", selected[host], combine(activeConditions, "or")],
                "and",
              ),
            ),
          ],
          640 + nativeExtras,
          host === "items" && !nativeExtras && bedrockVersion(c).startsWith("1.26."),
          fixedStart,
        ),
      );
    }
    const earlier = hosts.slice(0, hosts.indexOf(host));
    const leftEdges: string[] = [];
    const iconName = prefix + "icon_" + host;
    const icons: JsonControl[] = [
      { ["original@crafting." + host + "_icon"]: { bindings: [...bindings, view(base)] } },
    ];
    const available = [base];
    for (const [i, slots] of pages.entries()) {
      const tab = slots[host];
      if (!tab || !batch) continue;
      const key = prefix + "tab_" + tab.id;
      const icon = creativeIcon(tab, tabMembers(plan, tab));
      const texture = iconTexture(icon);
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
      // Navigation owns the page. Slot lookup must never replace its contents
      // with the backing vanilla category or disable the group toggles.
      const condition = combine(["#is_creative_mode", page(i), selected[host]], "and");
      activeTabs.push(condition);
      const active = [...bindings, global(selected[host]), view(condition)];
      const catalog = batch.tabs.find((entry) => entry.tab === tab)!;
      panes.push(
        catalogPane(
          ui,
          catalog,
          key,
          active,
          prefix,
          indexState,
          states,
          "rw_" + c.id + "_" + host[0],
          fixedStart,
        ),
      );
      titles.push({
        [key + "_label"]: {
          type: "label",
          text: tab.title,
          controls: [
            {
              lookup: {
                type: "label",
                ...at,
                size: ["50%", 10],
                text: "#text",
                localize: false,
                text_alignment: "left",
                color: "$title_text_color",
                visible: false,
                bindings: [
                  { ...view("(not #rw_ready)"), source_control_name: indexState },
                  {
                    ...view("('请用搜索 · ' + #rw_count)", "#text"),
                    source_control_name: indexState,
                  },
                ],
              },
            },
          ],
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
  ui.recipe_book = insert([...navigation, ...states]);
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
  files[c.id + "_RP/ui/inventory_screen.json"] = JSON.stringify(ui);
}
