import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { resources } from "../lib/build/resources.mts";
import { bedrockRuntime } from "../lib/platforms/bedrock/runtime.mts";
import { unzipSync, strFromU8 } from "fflate";
import { creative, type CreativePlacement } from "../sdk/creative.mts";
import { config } from "../lib/project/config.mts";
import { build } from "../lib/build/build.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { planCreative } from "../lib/compiler/creative.mts";
import { javaContentSources, javaContentResources } from "../lib/platforms/java/content-source.mts";
import { inventoryPages, inventoryTabs } from "../lib/platforms/bedrock/inventory-tabs.mts";
import { bedrockContent } from "../lib/platforms/bedrock/content.mts";
import type { Files } from "../lib/build/artifacts.mts";

const root = resolve("examples/creative");
const c = config(root);

test("a runtime project can compose the inventory tabs with authored UI and translations", async () => {
  const project = mkdtempSync(resolve("test", "creative-assets-"));
  try {
    const content = validateContent(c, await discoverDeclarations(c));
    const runtime = { ...c, mode: "runtime" as const, resolvedMinecraft: "1.26.32" };
    const files = await bedrockRuntime(runtime, [], content);
    bedrockContent(runtime, content, files);
    for (const dir of ["ui", "texts"])
      mkdirSync(resolve(project, "assets", dir), { recursive: true });
    const control = "tab_content/tab_content_search_bar_panel/items_panel";
    const original = {
      array_name: "controls",
      operation: "insert_back",
      value: [{ custom: { type: "panel" } }],
    };
    writeFileSync(
      resolve(project, "assets/ui/inventory_screen.json"),
      JSON.stringify({
        namespace: "crafting",
        [control]: { modifications: [original] },
        other: { type: "panel" },
      }),
    );
    writeFileSync(resolve(project, "assets/texts/zh_CN.lang"), "my_key=原有文本");
    resources({ ...runtime, root: project }, "bedrock", files);
    const screen = JSON.parse(String(files[c.id + "_RP/ui/inventory_screen.json"]));
    assert.deepEqual(screen[control].modifications[0], original);
    assert.equal(screen[control].modifications.length, 2);
    assert.equal(screen.other.type, "panel");
    assert.match(String(files[c.id + "_RP/texts/zh_CN.lang"]), /原有文本[\s\S]*霜晶/);
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
});
const item = (id: string, creative?: CreativePlacement) => ({
  id,
  creative,
  texture: "textures/item/orb" as const,
});
const path = (id: string) => "winter_catalog:" + id;

test("relative placement follows anchors across blocks, items and modules without changing registration order", () => {
  const group = creative.group("ore", "Ore", { in: "nature" });
  const inputs = {
    creativeSequence: ["a", "b", "c", "d", "e", "f"],
    blocks: [item("b", group)],
    items: [
      item("a", group),
      item("c", creative.before("b")),
      item("d", creative.after("c")),
      item("e", creative.at(group, -1)),
      item("f", false),
    ],
  };
  const plan = planCreative(inputs);
  assert.deepEqual(
    plan.rows[0].members.map((m) => m.id),
    ["e", "a", "c", "d", "b"],
  );
  assert.equal(plan.byId.has("f"), false);
  assert.deepEqual(
    inputs.items.map((m) => m.id),
    ["a", "c", "d", "e", "f"],
  );
});

test("invalid creative metadata fails before native code generation", () => {
  const plan = (...items: ReturnType<typeof item>[]) => planCreative({ blocks: [], items });
  assert.throws(() => plan(item("x", creative.before("x"))), /Circular/);
  assert.throws(
    () => plan(item("x", creative.before("y")), item("y", creative.after("x"))),
    /Circular/,
  );
  assert.throws(() => plan(item("x", creative.after("missing"))), /anchor/);
  assert.throws(() => plan(item("x", creative.after("y")), item("y", false)), /hidden/);
  assert.throws(
    () => plan(item("x", creative.group("set", "Set", { in: "tools", icon: "y" }))),
    /icon/,
  );
  assert.throws(
    () => plan(item("x", creative.tab("mod", "X")), item("y", creative.tab("mod", "Y"))),
    /Duplicate/,
  );
  assert.throws(() => plan(item("x", creative.at("tools", NaN))), /order/);
  assert.throws(() => plan(item("x", creative.tab("bad name", "X"))), /Invalid creative tab/);
  // @ts-expect-error native identifiers are not SDK group names
  creative.vanilla("minecraft:itemGroup.name.sword");
});

test("Bedrock emits an ordered catalog with a paged top-level tab and native recipe slots", async () => {
  const [out] = await build(root, "bedrock", false);
  const files = unzipSync(readFileSync(out));
  const bp = "winter_catalog_BP/",
    rp = "winter_catalog_RP/";
  const json = (name: string) => JSON.parse(strFromU8(files[name]));
  const catalog = json(bp + "item_catalog/crafting_item_catalog.json")[
    "minecraft:crafting_items_catalog"
  ];
  const categories = Object.fromEntries(
    catalog.categories.map((v: any) => [v.category_name, v.groups]),
  );
  assert.deepEqual(
    categories.items.map((g: any) => g.items),
    [["frost_shard", "frost_ore", "frost_orb"].map(path), ["ice_pick", "ice_axe"].map(path)],
  );
  assert.equal(categories.items[0].group_identifier.icon, path("frost_orb"));
  assert.deepEqual(categories.equipment, [
    { group_identifier: { name: "minecraft:itemGroup.name.sword" }, items: [path("ice_sword")] },
  ]);
  for (const locale of ["zh_CN", "en_US"])
    assert.ok(
      strFromU8(files[rp + "texts/" + locale + ".lang"]).includes(
        categories.items[0].group_identifier.name + "=冬境远征 · 霜晶",
      ),
    );
  assert.equal(
    json(bp + "items/frost_orb.json")["minecraft:item"].description.menu_category,
    undefined,
  );
  assert.equal(
    json(bp + "blocks/frost_ore.json")["minecraft:block"].description.menu_category.category,
    "items",
  );
  assert.equal(
    json(bp + "blocks/marker.json")["minecraft:block"].description.menu_category.category,
    "none",
  );
  const screen = json(rp + "ui/inventory_screen.json");
  assert.equal(screen.namespace, "crafting");
  const items = "tab_content/tab_content_search_bar_panel/items_panel";
  const arrows = screen.recipe_book.modifications[0].value[0].rw_winter_catalog_page_arrows;
  assert.deepEqual(arrows.offset, [0, -26]);
  assert.equal(arrows.bindings[0].binding_name, "#is_creative_mode");
  assert.equal(arrows.controls[1].rw_winter_catalog_page_number_0.text, "1 / 2");
  assert.equal(arrows.controls[4].rw_winter_catalog_page_number_1.text, "2 / 2");
  const toggle = arrows.controls[2].rw_winter_catalog_page_0;
  assert.equal(toggle.type, "toggle");
  assert.deepEqual(toggle.size, [20, 20]);
  const back = arrows.controls[3].rw_winter_catalog_page_0_back;
  assert.equal(toggle.radio_toggle_group, true);
  assert.equal(toggle.toggle_name, back.toggle_name);
  assert.deepEqual([back.toggle_group_forced_index, toggle.toggle_group_forced_index], [0, 1]);
  for (const [button, direction] of [
    [toggle, "right"],
    [back, "left"],
  ] as const) {
    for (const state of button.controls) {
      const face = Object.values<any>(state)[0];
      assert.equal(face.controls[0].chevron.texture, "textures/ui/arrow_" + direction + "_white");
    }
  }
  assert.notEqual(toggle.controls[0].unchecked.texture, toggle.controls[2].unchecked_hover.texture);
  const key = "rw_winter_catalog_page_tab_expedition";
  const content = screen[key + "_content@common.crafting_root_input_panel"];
  const rows = content.controls[0].rows_7.controls;
  assert.equal(rows.length, 1, "both expanded groups occupy one row");
  const strip = rows[0][key + "_7_row_0"].controls[0].strip;
  assert.equal(strip.factory.control_name, "crafting." + key + "_cell");
  const cell = screen[key + "_cell@crafting.grid_item_for_recipe_book"];
  const filter = cell.bindings.at(-1);
  assert.equal(filter.target_property_name, "#visible");
  assert.doesNotMatch(filter.source_property_name, /\bor\b/);
  assert.deepEqual(
    filter.source_property_name.match(/#rw_label_\d+/g),
    Object.keys(cell.property_bag),
  );
  assert.deepEqual(Object.values(cell.property_bag), [
    "冬境远征 · 霜晶",
    "霜晶碎片",
    "霜晶矿",
    "凝霜宝珠",
    "冬境远征 · 远征工具",
    "冰镐",
    "冰斧",
  ]);
  const icons = screen[screen.items_tab.$tab_icon.slice("crafting.".length)].controls;
  const background = screen[screen.items_tab.$tab_image.slice("crafting.".length)];
  const [normal, { edge }] = background.controls;
  assert.equal(edge.bindings.at(-1).source_property_name, "(#is_creative_mode and #rw_next_0)");
  assert.equal(
    normal["normal@common_tabs.tab_image"].bindings.at(-1).source_property_name,
    "(not (#is_creative_mode and #rw_next_0))",
  );
  assert.deepEqual(
    edge.variables.map((v: { $edge_texture: string }) => v.$edge_texture),
    ["FrontLeftMostHover", "FrontLeftMost", "BackLeftMostHover", "BackLeftMost"].map(
      (name) => "textures/ui/TabTop" + name,
    ),
  );
  assert.ok(icons[0]["original@crafting.items_icon"]);
  assert.equal(
    icons[1]["rw_winter_catalog_page_tab_expedition@common.tab_icon_image"].texture,
    "textures/item/orb",
  );
  assert.ok(
    screen[items].modifications[0].value[0][
      "rw_winter_catalog_page_tab_expedition_pane@crafting.scroll_panel"
    ],
  );
  assert.match(JSON.stringify(screen[items + "/scroll_pane"]), /#is_left_tab_items/);
  const ui = JSON.stringify(screen);
  for (const text of [
    "#toggle_state",
    "#is_creative_mode",
    "#recipe_book_total_items",
    "#collection_length",
    "#recipe_hover_text",
    "grid_item_for_recipe_book",
    "霜晶矿",
    "冰镐",
    "冬境远征 · 霜晶",
  ])
    assert.ok(ui.includes(text), text);
  assert.doesNotMatch(ui, /addon_offset|collection_index|在末尾展开|guide|search_tab_holder/);
});

test("Bedrock pages reuse each selection index at most once and keep names out of UI expressions", () => {
  const a = creative.tab("a", "Frost's Tools");
  const b = creative.tab("b", "Armor", { fallback: "combat" });
  const d = creative.tab("d", "Tools", { fallback: "tools" });
  const e = creative.tab("e", "Stone", { fallback: "building" });
  const f = creative.tab("f", "Tools 2", { fallback: "tools" });
  assert.deepEqual(inventoryPages([a, b, d, e, f]), [
    { items: a, equipment: b },
    { equipment: d, construction: e },
    { equipment: f },
  ]);
  const plan = planCreative({ blocks: [], items: [a, b, d, e, f].map((tab) => item(tab.id, tab)) });
  const files: Files = {};
  inventoryTabs(c, plan, files);
  const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
  const cell = screen["rw_winter_catalog_page_tab_a_cell@crafting.grid_item_for_recipe_book"];
  const itemEdge = screen.rw_winter_catalog_page_background_items.controls[1].edge;
  assert.match(itemEdge.bindings.at(-1).source_property_name, /not #equipment_tab_visible/);
  const equipmentEdge = screen.rw_winter_catalog_page_background_equipment.controls[1].edge;
  assert.match(equipmentEdge.bindings.at(-1).source_property_name, /not #construction_tab_visible/);
  assert.equal(screen.construction_tab.$tab_image, undefined);
  assert.ok(Object.values(cell.property_bag).includes("Frost's Tools"));
  assert.doesNotMatch(JSON.stringify(cell.bindings), /Frost/);
  const arrows = screen.recipe_book.modifications[0].value[0].rw_winter_catalog_page_arrows;
  assert.equal(arrows.controls.length, 12);
  const middle = arrows.controls[5].rw_winter_catalog_page_1;
  assert.match(middle.bindings.at(-1).source_property_name, /#rw_next_0 and not #rw_next_1/);
  // A page change must leave exactly two arrow positions and one centered counter.
  const order = arrows.controls.map((control: Record<string, any>) => Object.values(control)[0]);
  for (let page = 0; page < 4; page++) {
    const visible = order.filter((control: any) => {
      const condition = control.bindings.at(-1).source_property_name;
      const flags = condition.match(/#rw_next_\d+/g) ?? [];
      return flags.every((flag: string) => {
        const checked = page > Number(flag.slice("#rw_next_".length));
        return condition.includes("not " + flag) ? !checked : checked;
      });
    });
    assert.equal(visible.length, 3);
    assert.equal(visible[0].type, page === 0 ? "image" : "toggle");
    assert.equal(visible[1].text, page + 1 + " / 4");
    assert.equal(visible[2].type, page === 3 ? "image" : "toggle");
  }
});

test("packed rows wrap at the native wide and split widths, including group headers", () => {
  const tab = creative.tab("mine", "Mine");
  const ore = creative.group("ore", "Ore", { in: tab });
  const gems = creative.group("gem", "Gems", { in: tab });
  const plan = planCreative({
    blocks: [],
    items: Array.from({ length: 16 }, (_, i) => item("crystal_" + i, i < 3 ? ore : gems)),
  });
  const files: Files = {};
  inventoryTabs(c, plan, files);
  const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
  const key = "rw_winter_catalog_page_tab_mine";
  const { bindings, property_bag } = screen[key + "_cell@crafting.grid_item_for_recipe_book"];
  const slices = bindings.slice(1);
  assert.equal(slices.length, 3);
  assert.deepEqual(
    slices.flatMap((b: any) => b.source_property_name.match(/#rw_label_\d+/g)),
    Object.keys(property_bag),
  );
  for (const [index, binding] of slices.entries()) {
    assert.ok(
      binding.source_property_name.includes(
        index ? slices[index - 1].target_property_name : "#recipe_hover_text",
      ),
    );
  }
  assert.equal(slices.at(-1).target_property_name, "#visible");
  const layouts = screen[key + "_content@common.crafting_root_input_panel"].controls;
  const wide = layouts[0].rows_17,
    split = layouts[1].rows_7;
  assert.equal(wide.controls.length, 2);
  assert.equal(split.controls.length, 3);
  for (const [layout, columns] of [
    [wide, 17],
    [split, 7],
  ] as const) {
    for (const [index, control] of layout.controls.entries()) {
      const row = control[key + "_" + columns + "_row_" + index];
      assert.equal(row.clips_children, true);
      assert.equal(row.size[0], columns * 18);
      const strip = row.controls[0].strip;
      assert.equal(strip.offset[0] + index * 18 * columns, 0);
      assert.equal(strip.factory.control_name, "crafting." + key + "_cell");
    }
  }
});

test("legacy Bedrock keeps simple section placement and rejects unsupported group ordering", async () => {
  const files: Files = {};
  const legacy = { ...c, resolvedMinecraft: "1.21.50" };
  bedrockContent(
    legacy,
    validateContent(c, { items: [item("leaf", "nature"), item("gem")], blocks: [] }),
    files,
  );
  assert.equal(
    JSON.parse(String(files["winter_catalog_BP/items/leaf.json"]))["minecraft:item"].description
      .menu_category.category,
    "nature",
  );
  assert.equal(files["winter_catalog_RP/ui/inventory_screen.json"], undefined);
  const defs = validateContent(c, await discoverDeclarations(c));
  assert.throws(() => bedrockContent(legacy, defs, {}), /1.21.60/);
});

test("NetEase native tabs, mixed groups and hidden blocks", async () => {
  const [out] = await build(root, "netease", false);
  const files = unzipSync(readFileSync(out));
  const json = (name: string) => JSON.parse(strFromU8(files["behavior_pack/" + name + ".json"]));
  const tab = json("netease_tab/winter_catalog").category[0];
  assert.equal(tab.icon, "textures/item/orb");
  const group = json("netease_group/winter_catalog").groups.find(
    (g: any) => g.icon === path("frost_orb"),
  );
  assert.deepEqual(group.list, ["frost_shard", "frost_ore", "frost_orb"].map(path));
  assert.equal(
    json("netease_blocks/winter_catalog_frost_ore")["minecraft:block"].description.category,
    tab.name,
  );
  assert.equal(
    json("netease_items_beh/winter_catalog_ice_axe")["minecraft:item"].description.category,
    tab.name,
  );
  assert.equal(
    json("netease_blocks/winter_catalog_marker")["minecraft:block"].description.category,
    "commands",
  );
});

test("Java native tabs use the arranged order and avoid duplicate vanilla entries", async () => {
  const content = validateContent(c, await discoverDeclarations(c));
  for (const target of ["fabric", "neoforge"] as const) {
    const src = javaContentSources(c, content, target)["ContentInit.java"].replaceAll(".get()", "");
    assert.match(src, /CREATIVE_MODE_TAB/);
    assert.ok(
      src.includes(
        "out.accept(ITEM_2);out.accept(BLOCK_ITEM_0);out.accept(ITEM_3);out.accept(ITEM_0);out.accept(ITEM_1);",
      ),
    );
    assert.match(src, /CreativeModeTabs.COMBAT/);
    assert.doesNotMatch(
      src,
      /accept\(BLOCK_ITEM_1\)|CreativeModeTabs.INGREDIENTS|CreativeModeTabs.BUILDING_BLOCKS/,
    );
  }
  const files: Files = {};
  javaContentResources(c, content, files);
  assert.equal(
    JSON.parse(String(files["assets/winter_catalog/lang/en_us.json"]))[
      "itemGroup.winter_catalog.expedition"
    ],
    "冬境远征",
  );
});
