import type { Files } from "../../../build/artifacts.mts";
import type { Config } from "../../../project/types.mts";
import { creativeIcon, type CreativePlan } from "../../../compiler/creative.mts";
import {
  catalogBatches,
  iconTexture,
  materialIcon,
  type CatalogBatch,
  type CreativeHost as Host,
} from "./creative-layout.mts";
import { catalogPane, catalogIndex, catalogControls } from "./creative-grid.mts";
import { categories } from "./creative-sections.mts";
import { bedrockVersion } from "../version.mts";
import type { JsonControl } from "../ui/ui-animation.mts";
export { inventoryPages } from "./creative-layout.mts";

const selected: Record<Host, string> = {
  construction: "#is_left_tab_construct",
  equipment: "#is_left_tab_equipment",
  items: "#is_left_tab_items",
  nature: "#is_left_tab_nature",
};
// Collapsed classic recipe book on 1.26.71, before the pack's loose rows.
// Items also includes entries added by the client outside the vanilla catalog.
const collapsed71: Record<Host, number> = {
  construction: 65,
  equipment: 50,
  items: 162,
  nature: 126,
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
// A view writing #maximum_grid_items on 1.26.71 leaves a single cell.
// Use the client's static grid size for a known collapsed category. Keep the
// stock collection binding intact for search, survival and variable totals.
function homeScroll(
  ui: JsonControl,
  prefix: string,
  batches: Map<Host, CatalogBatch>,
  starts: Map<Host, number>,
  c: Config,
  states: JsonControl[],
) {
  const source = prefix + "home_state";
  const bag: JsonControl = { "#rw_total": 0, "#rw_home": false, "#rw_limit": 0 };
  const bindings: JsonControl[] = [
    {
      binding_type: "collection",
      binding_collection_name: "recipe_book",
      binding_name: "#recipe_book_total_items",
      binding_name_override: "#rw_total",
      binding_condition: "always_when_visible",
    },
    global("#is_creative_mode"),
    global("#is_left_tab_search"),
    view("(#is_creative_mode and (not #is_left_tab_search))", "#rw_home"),
  ];
  const controls: JsonControl[] = [];
  const caps: string[] = [], cuts: string[] = [], filters: string[] = [];
  function pane(name: string, show: string, grid: JsonControl) {
    controls.push({
      [name]: {
        type: "panel",
        ...at,
        size: ["100%", "100%c"],
        visible: name === "live",
        bindings: [{ ...view(show), source_control_name: source }],
        controls: [{ "grid@crafting.scroll_grid": grid }],
      },
    });
  }
  for (const [host, batch] of batches) {
    const count = batch.members.length;
    const start = starts.get(host);
    const minimum = (start ?? collapsed71[host]) + count;
    const filter = "#rw_filter_" + host;
    filters.push(filter);
    bag[filter] = false;
    bindings.push(global(selected[host]));
    const conditions = ["#rw_home", selected[host], "(#rw_total > " + (minimum - 1) + ")"];
    if (c.bedrockCreativePrefix?.[host] === undefined) {
      // Leave the list intact when a later pack follows our entries.
      const after = "#rw_after_" + host;
      bag[after] = false;
      bindings.push({
        ...view("(#rw_ready and (#rw_count > (#rw_base + " + count + ")))", after),
        source_control_name: prefix + host + "_index",
      });
      conditions.push("(not " + after + ")");
    }
    bindings.push(view(combine(conditions, "and"), filter));
    const cut = "#rw_cut_" + host;
    bag[cut] = 0;
    cuts.push(cut);
    bindings.push(view("(" + filter + " * " + count + ")", cut));
    if (!start) continue;
    const cap = "#rw_cap_" + host;
    caps.push(cap);
    bag[cap] = false;
    bindings.push(view("(" + filter + " and (#rw_total = " + minimum + "))", cap));
    pane(host, "(" + cap + " = true)", { maximum_grid_items: start, bindings: [] });
  }
  bag["#rw_trim"] = false;
  bindings.push(
    view("(#rw_total - " + combine(cuts, "+") + ")", "#rw_limit"),
    view("(" + combine(filters, "or") + " = true)", "#rw_trim"),
  );
  states.push({ [source]: { type: "panel", size: [0, 0], property_bag: bag, bindings } });

  // Expanded groups add a variable number of native cells. Filter their
  // trailing entries at the individual slot, never at the grid's data source.
  const item = prefix + "home_item";
  ui[item + "@crafting.grid_item_for_recipe_book"] = {
    property_bag: { "#rw_limit": 0 },
    bindings: [
      { binding_type: "collection_details", binding_collection_name: "recipe_book" },
      { ...view("#rw_limit", "#rw_limit"), source_control_name: source },
      view("((#rw_limit < 1) or (#collection_index < #rw_limit))"),
    ],
  };
  pane("expanded", caps.length ? "(#rw_trim and (not " + combine(caps, "or") + "))" : "(#rw_trim = true)", {
    $grid_item_template: "crafting." + item,
  });
  pane("live", "(not #rw_trim)", {});
  ui[prefix + "home_content@common.crafting_root_input_panel"] = {
    type: "input_panel",
    size: ["100%", "100%cm"],
    controls,
  };
  ui[prefix + "home_scroll@crafting.recipe_book_scroll_panel"] = {
    $scrolling_content: "crafting." + prefix + "home_content",
  };
  return "crafting." + prefix + "home_scroll";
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
  { pages, batches } = catalogBatches(plan, bedrockVersion(c) === "1.26.71"),
  models?: ReadonlySet<string>,
) {
  if (!pages.length) return;
  const classic71 = bedrockVersion(c) === "1.26.71";
  const prefix = "rw_" + c.id + "_page_";
  const ui: JsonControl = { namespace: "crafting" };
  catalogControls(ui, prefix, classic71);
  const blockFaces = new Map<string, string>();
  if (classic71 && models?.size) {
    for (const { members } of batches.values()) for (const member of members) {
      if (!models.has(member.id)) continue;
      const name = prefix + "block_" + member.id;
      // A navigation icon must work even while another collection is selected.
      // The resource pass has the models and terrain atlas to render this image.
      ui[name] = { type: "image", size: [16, 16], texture: iconTexture(materialIcon(member)) };
      blockFaces.set(member.id, "crafting." + name);
    }
  }
  const states: JsonControl[] = [];
  const toggles = pages.map((_, i) => ({
    binding_type: "view",
    source_control_name: prefix + i,
    source_property_name: "#toggle_state",
    target_property_name: "#rw_next_" + i,
  }));
  const page = (i: number) => {
    if (i === pages.length - 1) return "#rw_next_" + i;
    const next = "not #rw_next_" + (i + 1);
    return "(#rw_next_" + i + " and " + (classic71 ? "(" + next + ")" : next) + ")";
  };
  const base = classic71
    ? "((not #is_creative_mode) or (not #rw_next_0))"
    : "(not #is_creative_mode or not #rw_next_0)";
  // The forward switches form a prefix. A run of consecutive pages only
  // needs its two boundaries, even for dozens of tabs on the same host.
  function hostPages(host: Host) {
    const runs: string[] = [];
    for (let i = 0; i < pages.length; i++) {
      if (!pages[i][host]) continue;
      const start = i;
      while (pages[i + 1]?.[host]) i++;
      const first = "#rw_next_" + start;
      runs.push(i === pages.length - 1 ? first : "(" + first + " and (not #rw_next_" + (i + 1) + "))");
    }
    return runs;
  }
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
  const starts = new Map<Host, number>();
  for (const host of hosts) {
    const batch = batches.get(host);
    const fixedStart = c.bedrockCreativePrefix?.[host];
    const indexState = prefix + host + "_index";
    const runs = classic71 ? hostPages(host) : [];
    let native: { start: number; match: string } | undefined;
    if (batch) {
      // On 1.26.71 the same index also protects the home grid from
      // truncating a later pack. Only read the selected native category.
      const indexBindings = classic71 ? [
        global("#is_creative_mode"),
        global("#is_left_tab_search"),
        global(selected[host]),
        view("(#is_creative_mode and (" + selected[host] + " and (not #is_left_tab_search)))"),
      ] : [
        ...bindings,
        global(selected[host]),
        view(combine([
          "#is_creative_mode", selected[host],
          combine(pages.flatMap((slots, i) => (slots[host] ? [page(i)] : [])), "or"),
        ], "and")),
      ];
      const nativeRows = plan.rows.filter((row) => !row.tab && categories[row.section] === host);
      const nativeExtras = nativeRows.reduce((sum, row) => sum + row.members.length + 1, 0);
      // A merged vanilla group or an expanded custom group is not a known
      // number of loose cells. Only use a snapshot for contiguous loose rows.
      const snapshot = classic71 && nativeRows.every(row => !row.group && !row.vanilla)
        ? collapsed71[host] + nativeRows.reduce((sum, row) => sum + row.members.length, 0)
        : undefined;
      const start = fixedStart ?? snapshot;
      if (classic71 && start !== undefined) {
        starts.set(host, start);
        // The client exposes the correct count even when the offscreen name
        // probes never finish. Don't gate native clicks on their ready flag.
        const exact = "(#rw_count = " + (start + batch.members.length) + ")";
        native = { start, match: fixedStart !== undefined ? exact : "(" + exact + " and (not #rw_conflict))" };
      }
      const stockItems = host === "items" && !nativeExtras && bedrockVersion(c).startsWith("1.26.");
      states.push(
        catalogIndex(
          ui,
          batch,
          indexState,
          indexBindings,
          640 + nativeExtras,
          stockItems,
          fixedStart,
          snapshot,
          classic71,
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
      const source = batch.tabs.find((entry) => entry.tab === tab)!;
      const catalog = classic71 ? {
        tab,
        blockFaces,
        sections: source.sections.map(section => ({ ...section, members: section.members.map(materialIcon) })),
      } : source;
      const icon = creativeIcon(tab, catalog.sections.flatMap(section => section.members));
      const face = catalog.blockFaces?.get(icon.id);
      available.push(page(i));
      // Hidden native panels collapse in the stack. The first remaining tab
      // needs the extra pixels that join the recipe book's rounded corner.
      const preceding = earlier.filter((name) => slots[name]);
      leftEdges.push(
        combine([page(i), ...preceding.map((name) => "(not #" + name + "_tab_visible)")], "and"),
      );
      icons.push({
        [key + "@" + (face ?? "common.tab_icon_image")]: {
          ...(face ? { layer: -1, size: [17, 17] } : { texture: iconTexture(icon) }),
          bindings: [...bindings, view("(#is_creative_mode and " + page(i) + ")")],
        },
      });
      // Navigation owns the page. Slot lookup must never replace its contents
      // with the backing vanilla category or disable the group toggles.
      const condition = combine(["#is_creative_mode", page(i), selected[host]], "and");
      activeTabs.push(condition);
      const active = [...bindings, global(selected[host]), view(condition)];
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
          classic71,
          native,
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
                  {
                    ...view(native
                      ? "((not " + native.match + ") and (not #rw_ready))"
                      : "(not #rw_ready)"),
                    source_control_name: indexState,
                  },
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
      // On 1.26.71 the native base_tab owns the checked, hovered and idle images.
      if (host !== "construction" && !classic71) {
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
    // Leave the entire native visibility binding alone when the tab exists
    // everywhere. Recombining every page here hid Equipment on pages 1–3.
    if (classic71 && pages.every(slots => slots[host])) continue;
    const visible = "#" + host + "_tab_visible";
    ui[nav + "/" + host + "_tab_panel"] = {
      bindings: [
        ...bindings,
        global(visible),
        view("(" + visible + " and " + combine(classic71 ? [base, ...runs] : available, "or") + ")"),
      ],
    };
  }
  if (classic71) {
    // Pocket and other inventory views also instantiate crafting.tab_content
    // without a recipe_book. Keep every consumer next to its classic-only state.
    // Switch the whole native content panel, including its scroll input and shadows.
    const route = [global("#is_creative_mode"), global("#is_left_tab_search"), toggles[0]];
    const custom = "((#is_creative_mode and #rw_next_0) and (not #is_left_tab_search))";
    ui["recipe_book/tab_content_panel"] = {
      $scrolling_pane_control: homeScroll(ui, prefix, batches, starts, c, states),
      bindings: [...route, view("(not " + custom + ")")],
    };
    // A page change does not change Bedrock's selected native category.
    // Ask for a click only if the previous selection is absent on this page.
    const prompts = pages.flatMap((slots, i) => {
      const choices = hosts.filter(host => slots[host]);
      if (choices.length === hosts.length) return [];
      const flags = choices.map(host => selected[host]);
      return [{
        [prefix + "choose_tab_" + i]: {
          type: "label",
          text: choices.length === 1 ? "点击上方图标进入 " + slots[choices[0]]!.title : "请选择上方分类",
          localize: false,
          color: "$title_text_color",
          visible: false,
          bindings: [
            ...toggles.slice(i, i + 2),
            ...flags.map(global),
            view("(" + page(i) + " and (not " + combine(flags, "or") + "))"),
          ],
        },
      }];
    });
    ui.recipe_book = insert([...navigation, ...states, {
      [prefix + "catalog"]: {
        type: "panel",
        "$rw_face|default": "crafting." + prefix + "flat",
        "$rw_native_face|default": "crafting." + prefix + "flat",
        size: ["100% - 12px", "100% - 12px"],
        layer: 9,
        visible: false,
        bindings: [...route, view(custom)],
        controls: [
          { heading: { type: "panel", ...at, offset: [0, 2], size: ["100%", 10], controls: titles } },
          { items: { type: "panel", ...at, offset: [0, 15], size: ["100%", "100% - 15px"], controls: panes } },
          ...prompts,
        ],
      },
    }]);
  } else {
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
  }
  files[c.id + "_RP/ui/inventory_screen.json"] = JSON.stringify(ui);
}
