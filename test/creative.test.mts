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
import { bedrockCreative } from "../lib/platforms/bedrock/creative.mts";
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
    assert.match(String(files[c.id + "_RP/texts/zh_CN.lang"]), /原有文本/);
    assert.match(JSON.stringify(screen), /霜晶/);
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

test("Bedrock item definitions retain explicit glint values", () => {
  const files: Files = {};
  const runtime = { ...c, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [{ ...item("shiny"), glint: true }, { ...item("plain"), glint: false }, item("default")],
    blocks: [],
  }), files);
  const components = (id: string) => JSON.parse(String(files[`winter_catalog_BP/items/${id}.json`]))["minecraft:item"].components;
  assert.equal(components("shiny")["minecraft:glint"], true);
  assert.equal(components("plain")["minecraft:glint"], false);
  assert.equal(components("default")["minecraft:glint"], undefined);
});

test("Bedrock use movement multiplier is declared per item", () => {
  const files: Files = {};
  const runtime = { ...c, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [{ ...item("food"), use: { durationTicks: 32, animation: "eat", movementModifier: 0.4 } },
      { ...item("default"), use: { durationTicks: 32, animation: "eat" } },
      { ...item("instant"), use: { bedrockDurationTicks: 200, movementModifier: 0.7 } }],
    blocks: [],
  }), files);
  const modifier = (id: string) => JSON.parse(String(files[`winter_catalog_BP/items/${id}.json`]))["minecraft:item"].components["minecraft:use_modifiers"];
  assert.deepEqual(modifier("food"), { use_duration: 1.6, movement_modifier: 0.4 });
  assert.deepEqual(modifier("default"), { use_duration: 1.6, movement_modifier: 0.2 });
  assert.deepEqual(modifier("instant"), { use_duration: 10, movement_modifier: 0.7 });
  assert.equal(JSON.parse(String(files["winter_catalog_BP/items/instant.json"]))["minecraft:item"].components["minecraft:use_animation"], undefined);
  assert.throws(() => validateContent(runtime, {
    items: [{ ...item("invalid"), use: { durationTicks: 32, movementModifier: -1 } }], blocks: [],
  }), /Invalid item use movement modifier/);
});

test("Bedrock items emit declared compost, fuel and shared cooldown values", () => {
  const files: Files = {};
  const runtime = { ...c, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [{ ...item("plant"), compostChance: 0.65, fuelTicks: 140, tags: ["comp:plant"], stackedByData: false,
      cooldownCategory: "shared", use: { cooldownTicks: 50 } }], blocks: [],
  }), files);
  const components = JSON.parse(String(files["winter_catalog_BP/items/plant.json"]))["minecraft:item"].components;
  assert.deepEqual(components["minecraft:compostable"], { composting_chance: 65 });
  assert.deepEqual(components["minecraft:fuel"], { duration: 7 });
  assert.deepEqual(components["minecraft:cooldown"], { category: "shared", duration: 2.5 });
  assert.deepEqual(components["minecraft:tags"], { tags: ["comp:plant"] });
  assert.equal(components["minecraft:stacked_by_data"], false);
  assert.throws(() => validateContent(runtime, { items: [{ ...item("invalid"), compostChance: 1.1 }], blocks: [] }), /Invalid compost chance/);
  assert.throws(() => validateContent(runtime, { items: [{ ...item("invalid"), fuelTicks: -1 }], blocks: [] }), /Invalid fuel duration/);
});

test("Bedrock durable items preserve per-material repair and damage chances", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], resolvedMinecraft: "1.26.70" };
  const rate = { items: ["minecraft:paper" as const], fraction: 0.05 };
  bedrockContent(runtime, validateContent(runtime, {
    items: [{ ...item("mask"), durability: 256, maxStackSize: 1,
      durabilityDamageChance: { min: 60, max: 100 },
      repair: { items: ["minecraft:paper"], rates: [rate] } }], blocks: [],
  }), files);
  const components = JSON.parse(String(files["winter_catalog_BP/items/mask.json"]))["minecraft:item"].components;
  assert.deepEqual(components["minecraft:durability"], { max_durability: 256, damage_chance: { min: 60, max: 100 } });
  assert.deepEqual(components["minecraft:repairable"], { repair_items: [{ items: ["minecraft:paper"],
    repair_amount: "context.other->query.remaining_durability + query.max_durability * 0.05" }] });
});

test("Bedrock native block placers do not attach a duplicate placement callback", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], mode: "runtime" as const, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [{ ...item("seed"), blockPlacer: "winter_catalog:plant", events: { onUseOnBlock() {} } },
      { ...item("statue"), entityPlacer: { entity: "winter_catalog:golem", useOn: ["minecraft:stone"], dispenseOn: ["minecraft:stone"] }, events: { onUseOnBlock() {} } }],
    blocks: [],
  }), files);
  const components = JSON.parse(String(files["winter_catalog_BP/items/seed.json"]))["minecraft:item"].components;
  assert.deepEqual(components["minecraft:block_placer"], { block: "winter_catalog:plant" });
  assert.equal(components["minecraft:custom_components"], undefined);
  const statue = JSON.parse(String(files["winter_catalog_BP/items/statue.json"]))["minecraft:item"].components;
  assert.deepEqual(statue["minecraft:entity_placer"], { entity: "winter_catalog:golem", use_on: ["minecraft:stone"], dispense_on: ["minecraft:stone"] });
  assert.equal(statue["minecraft:custom_components"], undefined);
  assert.throws(() => validateContent(runtime, {
    items: [{ ...item("seed"), blockPlacer: "winter_catalog:plant", events: { onUse() {}, onUseOnBlock() {} } }], blocks: [],
  }), /cannot be combined with other item callbacks/);
});

test("Bedrock block declarations preserve plant placement, geometry and defaults", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], mode: "runtime" as const, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [], blocks: [{ id: "plant", texture: "textures/item/orb", mapColor: "#123456", lightDampening: 0,
      renderMethod: "alpha_test", tags: ["plant"], redstoneConductor: false, pistonReaction: "destroy", friction: 0.45,
      bedrockGeometry: "geometry.plant", bedrockPlacement: [{ faces: ["up"], blocks: ["dirt"] }],
      bedrockDefaultExplosion: true, bedrockDefaultLight: true }],
  }), files);
  const components = JSON.parse(String(files["winter_catalog_BP/blocks/plant.json"]))["minecraft:block"].components;
  assert.equal(components["minecraft:geometry"], "geometry.plant");
  assert.deepEqual(components["minecraft:placement_filter"], { conditions: [{ allowed_faces: ["up"], block_filter: ["dirt"] }] });
  assert.equal(components["minecraft:destructible_by_explosion"], undefined);
  assert.equal(components["minecraft:light_emission"], undefined);
  assert.deepEqual(components["minecraft:movable"], { movement_type: "popped" });
  assert.deepEqual(components["minecraft:redstone_conductivity"], { allows_wire_to_step_down: false, redstone_conductor: false });
  assert.deepEqual(components["tag:plant"], {});
  assert.equal(components["minecraft:map_color"], "#123456");
  assert.equal(components["minecraft:friction"], 0.55);
  assert.equal(components["minecraft:material_instances"]["*"].render_method, "alpha_test");
});

test("Bedrock face materials keep named references and base-game texture keys", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [], blocks: [{ id: "faced", texture: "textures/item/orb", bedrockMaterials: {
      north: "sides", sides: { texture: "textures/item/orb", renderMethod: "alpha_test" },
      down: { textureKey: "end_stone" },
    } }],
  }), files);
  const components = JSON.parse(String(files["winter_catalog_BP/blocks/faced.json"]))["minecraft:block"].components;
  assert.deepEqual(components["minecraft:material_instances"], {
    north: "sides", sides: { texture: "winter_catalog_faced_mat_0", render_method: "alpha_test" },
    down: { texture: "end_stone" },
  });
  const atlas = JSON.parse(String(files["winter_catalog_RP/textures/terrain_texture.json"]));
  assert.deepEqual(atlas.texture_data.winter_catalog_faced_mat_0, { textures: "textures/item/orb" });
});

test("Bedrock crop stages retain transparent textures and state-specific drops", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [], blocks: [{ id: "crop", texture: "textures/item/orb", renderMethod: "alpha_test",
      states: { age: [0, 1, 2] }, variants: [
        { when: { age: 0 }, texture: "textures/item/orb", bedrockDrop: "none" },
        { when: { age: 1 }, texture: "textures/item/orb", bedrockDrop: "block" },
        { when: { age: 2 }, texture: "textures/item/orb", bedrockLoot: { id: "crop_mature", pools: [] } },
      ] }],
  }), files);
  const block = JSON.parse(String(files["winter_catalog_BP/blocks/crop.json"]))["minecraft:block"];
  assert.equal(block.permutations[0].components["minecraft:material_instances"]["*"].render_method, "alpha_test");
  assert.equal(block.permutations[0].components["minecraft:loot"], "loot_tables/rimeweave/empty_block.json");
  assert.equal(block.permutations[1].components["minecraft:loot"], "loot_tables/blocks/crop.json");
  assert.equal(block.permutations[2].components["minecraft:loot"], "loot_tables/rimeweave/crop_mature.json");
  assert.deepEqual(JSON.parse(String(files["winter_catalog_BP/loot_tables/rimeweave/empty_block.json"])), { pools: [] });
});

test("Bedrock block variants emit their declared orientation", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [], blocks: [{ id: "rotated", texture: "textures/item/orb", states: { facing: ["up", "side"] },
      variants: [{ when: { facing: "side" }, bedrockRotation: [90, 90, 0] }] }],
  }), files);
  const block = JSON.parse(String(files["winter_catalog_BP/blocks/rotated.json"]))["minecraft:block"];
  assert.deepEqual(block.permutations[0].components["minecraft:transformation"], { rotation: [90, 90, 0] });
});

test("Bedrock separate material and rotation permutations cover all states", () => {
  const runtime = { ...c, targets: ["bedrock" as const], resolvedMinecraft: "1.26.70" };
  const block = { id: "fence", texture: "textures/item/orb" as const,
    bedrockVariantMaterialsOnly: true, bedrockVariantGeometryOnly: true,
    states: { part: [0, 1], facing: ["north", "south"] },
    variants: [
      { when: { part: 0 }, texture: "textures/item/orb" as const, bedrockGeometry: "geometry.fence" as const },
      { when: { part: 1 }, texture: "textures/item/orb" as const, bedrockGeometry: "geometry.fence" as const },
      { when: { facing: "south" }, bedrockRotation: [0, 180, 0] as const },
    ],
  };
  const files: Files = {};
  bedrockContent(runtime, validateContent(runtime, { items: [], blocks: [block] }), files);
  const emitted = JSON.parse(String(files["winter_catalog_BP/blocks/fence.json"]))["minecraft:block"];
  assert.equal(emitted.components["minecraft:material_instances"], undefined);
  assert.equal(emitted.components["minecraft:geometry"], undefined);
  assert.equal(emitted.permutations[0].components["minecraft:geometry"], "geometry.fence");
  assert.deepEqual(emitted.permutations[2].components["minecraft:transformation"], { rotation: [0, 180, 0] });
  assert.throws(() => validateContent(runtime, { items: [], blocks: [{ ...block, variants: [block.variants[0], block.variants[2]] }] }),
    /materials do not cover every state/);
});

test("Bedrock blocks may explicitly declare the native full collision box", () => {
  const runtime = { ...c, targets: ["bedrock" as const], resolvedMinecraft: "1.26.70" };
  const block = { id: "trellis", texture: "textures/item/orb" as const, bedrockFullCollision: true };
  const files: Files = {};
  bedrockContent(runtime, validateContent(runtime, { items: [], blocks: [block] }), files);
  const result = JSON.parse(String(files["winter_catalog_BP/blocks/trellis.json"]))["minecraft:block"];
  assert.equal(result.components["minecraft:collision_box"], true);
  assert.throws(() => validateContent(runtime, { items: [], blocks: [{ ...block, collision: false }] }),
    /full collision cannot override/);
});

test("Bedrock scheduled ticks retain a declared random interval", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], mode: "runtime" as const, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [], blocks: [{ id: "ghost", texture: "textures/item/orb", tickInterval: 80,
      tickRanges: [{ when: {}, range: [80, 140] }], events: { onTick() {} } }],
  }), files);
  const components = JSON.parse(String(files["winter_catalog_BP/blocks/ghost.json"]))["minecraft:block"].components;
  assert.deepEqual(components["minecraft:tick"], { interval_range: [80, 140], looping: true });
});

test("Bedrock tick ranges apply only to the matching block state", () => {
  const files: Files = {};
  const runtime = { ...c, targets: ["bedrock" as const], mode: "runtime" as const, resolvedMinecraft: "1.26.70" };
  bedrockContent(runtime, validateContent(runtime, {
    items: [], blocks: [{ id: "altar", texture: "textures/item/orb", states: { state: ["empty", "active"] },
      tickInterval: 20, tickRanges: [{ when: { state: "empty" }, range: [20, 40] }], events: { onTick() {} },
      bedrockVariantMaterialsOnly: true, variants: [
        { when: { state: "empty" }, texture: "textures/item/orb", mapColor: "#112233", lightDampening: 15, destroyTime: 2, explosionResistance: 4 },
        { when: { state: "active" }, texture: "textures/item/orb" },
      ] }],
  }), files);
  const block = JSON.parse(String(files["winter_catalog_BP/blocks/altar.json"]))["minecraft:block"];
  assert.equal(block.components["minecraft:tick"], undefined);
  assert.equal(block.components["minecraft:material_instances"], undefined);
  assert.deepEqual(block.permutations[0].components["minecraft:tick"], { interval_range: [20, 40], looping: true });
  assert.equal(block.permutations[1].components["minecraft:tick"], undefined);
  assert.equal(block.permutations[0].components["minecraft:map_color"], "#112233");
});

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
  assert.deepEqual(categories.items, [
    { items: ["frost_shard", "frost_ore", "frost_orb", "ice_pick", "ice_axe"].map(path) },
  ]);
  assert.deepEqual(categories.equipment, [
    { group_identifier: { name: "minecraft:itemGroup.name.sword" }, items: [path("ice_sword")] },
  ]);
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
  const slot = screen["rw_winter_catalog_page_slot@common.button"];
  assert.equal(slot.property_bag["#collection_name"], "recipe_book");
  assert.deepEqual(
    slot.button_mappings.map((b: any) => b.to_button_id),
    [
      "button.recipe_select",
      "button.recipe_select",
      "button.recipe_tertiary",
      "button.recipe_tertiary",
    ],
  );
  const getEntry = (id: number) =>
    screen["rw_winter_catalog_i" + id + "@crafting.rw_winter_catalog_page_slot"];
  assert.equal(getEntry(0).$rw_icon, "textures/item/shard");
  assert.equal(getEntry(1).$rw_icon, "textures/block/crystal");
  assert.equal(getEntry(4).$rw_label, "冰斧");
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
    "#collection_index",
    "#recipe_hover_text",
    "#rw_base",
    "霜晶矿",
    "冰镐",
    "霜晶",
  ])
    assert.ok(ui.includes(text), text);
  assert.doesNotMatch(
    ui,
    /addon_offset|在末尾展开|guide|search_tab_holder|grid_item_for_recipe_book|#collection_length|factory|#parity_/,
  );
  // Explicit collection indices belong to the shared lookup only.
  function checkIndices(value: unknown, name = "") {
    if (!value || typeof value !== "object") return;
    if ("binding_type" in value && value.binding_type === "view") {
      assert.ok("source_property_name" in value);
      assert.match(
        String(value.source_property_name),
        /[#$]\w+/,
        "Bedrock view must read a property: " + value.source_property_name,
      );
    }
    if ("collection_index" in value)
      assert.match(name, /^rw_winter_catalog_page_items_index_stock_\d+$/);
    if ("grid_position" in value)
      assert.match(name, /@crafting\.rw_winter_catalog_page_items_index_cell$/);
    for (const [child, node] of Object.entries(value)) checkIndices(node, child);
  }
  checkIndices(screen);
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
  const cell = screen[
    "tab_content/tab_content_search_bar_panel/creative_label_and_filter_toggle_holder"
  ].modifications[0].value.find(
    (x: any) => x.rw_winter_catalog_page_tab_a_label,
  ).rw_winter_catalog_page_tab_a_label;
  const itemEdge = screen.rw_winter_catalog_page_background_items.controls[1].edge;
  assert.match(itemEdge.bindings.at(-1).source_property_name, /not #equipment_tab_visible/);
  const equipmentEdge = screen.rw_winter_catalog_page_background_equipment.controls[1].edge;
  assert.match(equipmentEdge.bindings.at(-1).source_property_name, /not #construction_tab_visible/);
  assert.equal(screen.construction_tab.$tab_image, undefined);
  assert.equal(cell.text, "Frost's Tools");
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

// Evaluate the small arithmetic subset emitted by the inventory compiler.
// This checks the generated bindings, not the client's collection lifecycle.
type Bag = Record<string, string | number | boolean>;
function evaluate(expression: string, bag: Bag) {
  const tokens = expression.match(/#\w+|\d+|[a-z]+|[()+*/=<>-]/g)!;
  let i = 0;
  function term(): Bag[string] {
    const t = tokens[i++];
    if (t === "-") return -Number(tokens[i++]);
    if (t === "true" || t === "false") return t === "true";
    if (t.startsWith("#")) {
      assert.ok(t in bag, t);
      return bag[t];
    }
    if (t !== "(") return Number(t);
    const result = operation();
    assert.equal(tokens[i++], ")", expression);
    return result;
  }
  function operation(): Bag[string] {
    if (tokens[i] === "not") {
      i++;
      return !term();
    }
    const a = term(),
      op = tokens[i++],
      b = term();
    switch (op) {
      case "+":
        return Number(a) + Number(b);
      case "-":
        return typeof a === "string" ? a.replace(String(b), "") : Number(a) - Number(b);
      case "*":
        return Number(a) * Number(b);
      case "/":
        return Math.trunc(Number(a) / Number(b));
      case "=":
        return a === b;
      case ">":
        return a > b;
      case "<":
        return a < b;
      case "and":
        return !!a && !!b;
      case "or":
        return !!a || !!b;
      default:
        throw Error(expression);
    }
  }
  const val = term();
  assert.equal(i, tokens.length);
  return val;
}

// Resolve exactly the inheritance used for columns and their content stacks.
// Materialize once per width. Item and toggle names remain leaves for measure().
function expandGrid(screen: Record<string, any>, name: string, fixedStart?: number) {
  const defs = new Map(Object.keys(screen).map((key) => [key.split("@")[0], key]));
  function resolve(template: string): any {
    const key = defs.get(template.replace(/^crafting\./, ""));
    assert.ok(key, template);
    const parent = key.split("@")[1];
    return { ...(parent ? resolve(parent) : {}), ...screen[key] };
  }
  function expand(node: any, vars: Record<string, any>): any {
    const params = {
      ...vars,
      ...Object.fromEntries(Object.entries(node).filter(([k]) => k.startsWith("$"))),
    };
    const controls = node.controls?.map((child: any) => {
      const [ref, instance] = Object.entries<any>(child)[0];
      const [id, template] = ref.split("@");
      if (id.startsWith("item_") || id.includes("_toggle_")) {
        if (id.startsWith("item_")) {
          const key = defs.get(template.slice("crafting.".length));
          assert.ok(key);
          const i = Number(id.slice(5));
          if (fixedStart === undefined) assert.equal(screen[key].$rw_n, i + 1);
          else
            assert.deepEqual(screen[key].property_bag, {
              "#collection_name": "recipe_book",
              "#collection_index": fixedStart + i,
            });
        }
        return child;
      }
      const inherited = template ? resolve(params[template] ?? template) : {};
      return { [id]: expand({ ...inherited, ...instance }, params) };
    });
    if (node.property_bag?.["#k"] === "$rw_k") {
      assert.equal(node.bindings[0].source_control_name, "$rw_state");
      assert.equal(params.$rw_state, name + "_state");
      return {
        ...node,
        property_bag: { ...node.property_bag, "#k": params.$rw_k },
        bindings: node.bindings.map((b: any) => ({
          ...b,
          source_property_name: params[b.source_property_name] ?? b.source_property_name,
        })),
      };
    }
    const bindings = node.bindings?.map((b: any) => ({
      ...b,
      source_property_name: b.source_property_name.replace(/\$rw_\w+/g, (token: string) => {
        assert.ok(token in params, token);
        return String(params[token]);
      }),
    }));
    return { ...node, controls, bindings };
  }
  return expand(screen[name + "_grid"], {});
}

// Measure the generated panel tree. Horizontal/vertical stacks sum visible
// children along their axis, and %cm uses the tallest visible child.
function measure(
  node: any,
  state: Bag,
  x: number,
  y: number,
  slots: Map<number, string>,
  columns: number,
): [number, number] {
  const visible = node.bindings?.find((b: any) => b.target_property_name === "#visible");
  if (visible && !evaluate(visible.source_property_name, state)) return [0, 0];
  const shift = node.controls?.[0]?.shift;
  if (shift) {
    state = { ...state, ...shift.property_bag };
    for (const b of shift.bindings)
      state[b.target_property_name] = evaluate(b.source_property_name, state);
  }
  const horizontal = node.orientation === "horizontal";
  const vertical = node.orientation === "vertical";
  let width = 0,
    height = 0;
  for (const child of node.controls ?? []) {
    const [name, control] = Object.entries<any>(child)[0];
    const cx = x + (horizontal ? width : 0),
      cy = y + (vertical ? height : 0);
    let w = 18,
      h = 18;
    if (name.includes("@crafting.")) {
      assert.ok(cx < columns * 18 && cx >= 0);
      const pos = (cy / 18) * columns + cx / 18;
      assert.ok(!slots.has(pos), "overlap at " + pos);
      slots.set(pos, name.split("@")[0]);
    } else [w, h] = measure(control, state, cx, cy, slots, columns);
    width = horizontal ? width + w : Math.max(width, w);
    height = vertical ? height + h : Math.max(height, h);
  }
  return [
    typeof node.size[0] === "number" ? node.size[0] : width,
    typeof node.size[1] === "number" ? node.size[1] : height,
  ];
}

function flow(screen: any, key: string, columns: number, open: boolean[], fixedStart?: number) {
  const name = key + "_" + columns;
  const all = Object.assign({}, ...screen.recipe_book.modifications[0].value);
  const node = all[name + "_state"];
  const state: Bag = { ...node.property_bag };
  for (const b of node.bindings) {
    if (
      b.binding_type !== "view" ||
      b.target_property_name === "#visible" ||
      b.target_property_name.startsWith("#rw_next")
    )
      continue;
    if (b.source_control_name) {
      assert.equal(b.source_property_name, "#toggle_state");
      const index = Number(b.source_control_name.split("_").at(-1));
      assert.equal(b.source_control_name, name + "_toggle_" + index);
      state[b.target_property_name] = open[index];
    } else state[b.target_property_name] = evaluate(b.source_property_name, state);
  }
  const grid = expandGrid(screen, name, fixedStart);
  const slots = new Map<number, string>();
  const [, height] = measure(grid, state, 0, 0, slots, columns);
  assert.equal(height, Math.ceil(slots.size / columns) * 18);
  return Array.from({ length: slots.size }, (_, i) => slots.get(i));
}

test("local catalog wraps without cloning buttons, including early toggles and the final partial row", () => {
  for (const lengths of [
    [3, 2, 129],
    [18, 52, 11, 4],
    [1, 1, 2, 1, 3],
  ]) {
    const tab = creative.tab("mine", "Mine");
    const groups = lengths.map((_, i) =>
      creative.group("group_" + i, "G" + i, { in: tab, order: i }),
    );
    const plan = planCreative({
      blocks: [],
      items: groups.flatMap((group, i) =>
        Array.from({ length: lengths[i] }, (_, j) => item("crystal_" + i + "_" + j, group)),
      ),
    });
    const files: Files = {};
    inventoryTabs(c, plan, files);
    const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
    const key = "rw_winter_catalog_page_tab_mine";
    const count = lengths.reduce((a, b) => a + b, 0);
    for (const columns of [17, 7, 16, 6]) {
      const name = key + "_" + columns;
      const raw = JSON.stringify(expandGrid(screen, name));
      assert.equal(raw.match(/"item_\d+@crafting\./g)?.length, count);
      assert.equal(raw.match(/_toggle_\d+@crafting\./g)?.length, lengths.length);
      assert.doesNotMatch(raw, /recipe_hover_text|collection_length|factory|pager/);
      for (let bits = 0; bits < 2 ** groups.length; bits++) {
        const open = groups.map((_, i) => !!(bits & (1 << i)));
        let start = 0;
        const expected = lengths.flatMap((length, i) => {
          const cells = [name + "_toggle_" + i];
          if (open[i]) for (let j = 0; j < length; j++) cells.push("item_" + (start + j));
          start += length;
          return cells;
        });
        assert.deepEqual(flow(screen, key, columns, open), expected);
      }
    }
  }
});

function reader(screen: Record<string, any>, prefix: string) {
  const id = prefix + "items_index";
  const node = Object.assign({}, ...screen.recipe_book.modifications[0].value)[id];
  assert.equal(node.type, "panel");
  assert.equal(node.collection_name, undefined);
  const children = Object.assign({}, ...node.controls);
  const scope = children[id + "_source"];
  assert.equal(scope.type, "grid");
  assert.equal(scope.collection_name, "recipe_book");
  assert.deepEqual(scope.grid_dimensions, scope.size);
  const [width, height] = scope.grid_dimensions;
  const positions = new Map<string, number>();
  const indices = new Set<number>();
  for (const child of scope.controls) {
    const [name, cell] = Object.entries<any>(child)[0];
    const [x, y] = cell.grid_position;
    assert.ok(x >= 0 && x < width && y >= 0 && y < height);
    const slot = y * width + x;
    assert.ok(!indices.has(slot));
    indices.add(slot);
    positions.set(name.split("@")[0], slot);
    const raw = screen[name.split("@crafting.")[1]];
    assert.equal(raw.bindings[0].binding_name, "#recipe_hover_text");
    assert.equal(raw.bindings[0].binding_collection_name, "recipe_book");
  }
  const property = (key: string) => screen.recipe_book[key] ?? node[key + "|default"];
  const stock = children[id + "_stock"];
  if (stock) {
    assert.equal(stock.collection_name, "recipe_book");
    assert.equal(stock.type, "stack_panel");
    assert.equal(stock.controls.length, 7);
  }
  return (native: string[], staleHits = 0, modifiers: number[] = []) => {
    const probes: Record<string, Bag> = {};
    for (const child of node.controls.slice(1)) {
      const [name, probe] = Object.entries<any>(child)[0];
      if (name === id + "_stock") {
        for (const entry of probe.controls) {
          const [slot, control] = Object.entries<any>(entry)[0];
          const binding = control.bindings[0];
          assert.equal(binding.binding_collection_name, "recipe_book");
          assert.equal(binding.binding_name, "#container_item_modifier");
          probes[slot] = { [binding.binding_name]: modifiers[control.collection_index] ?? 0 };
        }
        continue;
      }
      const marker = screen[name.split("@crafting.")[1]];
      const props: Bag = { ...marker.property_bag };
      for (const b of marker.bindings) {
        assert.equal(b.binding_type, "view");
        if (b.source_control_name) {
          const index = positions.get(probe[b.source_control_name]);
          assert.notEqual(index, undefined);
          assert.equal(b.source_property_name, "#recipe_hover_text");
          if (index! >= native.length) {
            props["#rw_hit"] = staleHits;
            break;
          }
          props[b.target_property_name] = native[index!];
        } else props[b.target_property_name] = evaluate(b.source_property_name, props);
      }
      probes[name.split("@")[0]] = props;
    }
    const data: Bag = { ...node.property_bag };
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === "string" && value.startsWith("$")) data[key] = property(value);
    }
    for (const b of node.bindings) {
      if (b.binding_type === "collection") {
        assert.equal(b.binding_name, "#recipe_book_total_items");
        data[b.binding_name_override] = native.length;
      }
      const target = b.target_property_name;
      if (!target || target === "#visible" || target.startsWith("#rw_next")) continue;
      data[target] = evaluate(
        b.source_property_name,
        b.source_control_name ? probes[b.source_control_name] : data,
      );
    }
    return data;
  };
}

test("a long catalog verifies two native slots per 16 origins and handles repeated names", () => {
  const tab = creative.tab("sample", "Sample");
  for (const rows of [
    Array.from({ length: 134 }, (_, i) => "测试 " + String(i).padStart(3, "0")),
    ["ore", "ore", "ore"],
    ["single"],
  ]) {
    const plan = planCreative({
      blocks: [],
      items: rows.map((displayName, i) => ({ ...item("sample_" + i, tab), displayName })),
    });
    const files: Files = {};
    inventoryTabs(c, plan, files);
    const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
    const prefix = "rw_winter_catalog_page_";
    const locate = reader(screen, prefix);
    if (rows.length === 134) {
      const node = Object.assign({}, ...screen.recipe_book.modifications[0].value)[
        prefix + "items_index"
      ];
      const controls = Object.assign({}, ...node.controls);
      assert.equal(controls[prefix + "items_index_source"].controls.length, 80);
      // 1.0.12 read zero from an aggregate inside the indexed stack.
      // Leave the start unknown: the other pack's two items may follow ours.
      for (const trailing of [0, 1, 2, 5, 16, 90]) {
        const start: number = 297 - rows.length - trailing;
        const state = locate([
          ...Array(start).fill("stock"),
          ...rows.map((label) => "§f" + label + "§r"),
          ...Array(trailing).fill("other"),
        ]);
        assert.equal(state["#rw_count"], 297);
        assert.equal(state["#rw_ready"], true);
        assert.equal(state["#rw_base"], start);
      }
      // The count alone is never evidence of ownership.
      const slot = screen[prefix + "slot@common.button"];
      assert.equal(slot.property_bag["#enabled"], undefined);
      assert.equal(slot.button_mappings[0].to_button_id, "button.recipe_select");
      for (const placeholder of ["", "untranslated"]) {
        const missing = locate(Array(297).fill(placeholder));
        assert.equal(missing["#rw_count"], 297);
        assert.equal(missing["#rw_ready"], false);
        assert.equal(evaluate(slot.bindings[1].source_property_name, missing), false);
      }
      for (const length of [0, 1, 133]) {
        const notLoaded = locate(Array(length).fill(""));
        assert.equal(notLoaded["#rw_ready"], false);
      }
      // Guard against copying the per-button bindings into every cell again.
      const json = JSON.stringify(screen);
      assert.equal(json.match(/"target_property_name":"#collection_index"/g)?.length, 1);
      assert.ok(Buffer.byteLength(json) < 160 * 1024);
    }
    const cases = rows.length === 134 ? Array.from({ length: 16 }, (_, i) => 112 + i) : [1, 20];
    for (const start of [...cases, 0, 639]) {
      const state = locate([...Array(start).fill("other"), ...rows, "other"]);
      assert.equal(state["#rw_base"], start);
      assert.equal(state["#rw_ready"], true);
    }
    // A translation that contains the marker also counts as a hit.
    if (rows[0] === "ore") assert.equal(locate(["more", ...rows])["#rw_ready"], false);
    for (const bad of [
      [...rows, ...rows],
      [...Array(640).fill("other"), ...rows],
    ])
      assert.equal(locate(bad)["#rw_ready"], false);
  }
});

test("touch uses a single grid and locates a standalone Items batch without recipe tooltips", () => {
  const tab = creative.tab("touch", "Touch");
  const group = creative.group("gear", "Gear", { in: tab });
  const plan = planCreative({
    blocks: [],
    items: Array.from({ length: 134 }, (_, i) => item("sample_" + i, group)),
  });
  const files: Files = {};
  inventoryTabs({ ...c, resolvedMinecraft: "1.26.32" }, plan, files);
  const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
  const prefix = "rw_winter_catalog_page_";
  const key = prefix + "tab_touch";
  const grids = screen[key + "_content@common.crafting_root_input_panel"].controls;
  const states = Object.assign({}, ...screen.recipe_book.modifications[0].value);
  for (const touch of [true, false]) {
    for (const split of [true, false]) {
      const enabled = grids.filter((grid: any) => {
        const [name, slot] = Object.entries<any>(grid)[0];
        const layout = name.split("@crafting.")[1].replace(/_grid$/, "");
        assert.equal(states[layout + "_state"].ignored, slot.ignored);
        return (
          !evaluate(slot.ignored.replace("$touch", "#touch"), { "#touch": touch }) &&
          slot.bindings[0].binding_name ===
            (split ? "#is_recipe_book_layout" : "#is_creative_layout")
        );
      });
      const width = touch ? (split ? 6 : 16) : split ? 7 : 17;
      assert.deepEqual(
        enabled.map((g: any) => Object.keys(g)[0]),
        ["slots_" + width + "@crafting." + key + "_" + width + "_grid"],
      );
    }
  }
  const locate = reader(screen, prefix);
  const slot = screen[prefix + "slot@common.button"];
  const empty = Array(296).fill("");
  const modifiers = Array(296).fill(0);
  modifiers.fill(2, 154, 158);
  const stock = locate(empty, 0, modifiers);
  assert.equal(stock["#rw_base"], 162);
  assert.equal(evaluate(slot.bindings[1].source_property_name, stock), true);
  for (const i of [0, 3, 129, 133]) {
    const entry = screen["rw_winter_catalog_i" + i + "@crafting." + prefix + "slot"];
    assert.equal(
      evaluate(slot.bindings[0].source_property_name.replace("$rw_n", String(entry.$rw_n)), stock),
      162 + i,
    );
  }
  assert.equal(locate([...empty, ""], 0, modifiers)["#rw_ready"], false);
  assert.equal(locate(empty, 0, modifiers.slice(1))["#rw_ready"], false);
  assert.equal(locate(empty.slice(1), 0, modifiers.slice(1))["#rw_base"], 161);
  const expanded = modifiers.slice();
  expanded[154] = 1;
  assert.equal(locate(empty, 0, expanded)["#rw_ready"], false);
  assert.equal(locate(empty)["#rw_ready"], false);
  // The standalone release may also have a measured profile. A known
  // 161-slot prefix plus one trailing foreign item has the same count.
  screen.recipe_book["$" + prefix + "items_index_size"] = 296;
  screen.recipe_book["$" + prefix + "items_index_start"] = 162;
  assert.equal(locate(empty)["#rw_base"], 162);
  assert.equal(locate(empty, 0, modifiers.slice(1))["#rw_ready"], false);
});

test("fixed Bedrock slots compile to native indices with just a count guard", () => {
  const tab = creative.tab("fixed", "Fixed");
  const other = creative.tab("other", "Other");
  const tools = creative.tab("tools", "Tools", { fallback: "tools" });
  const group = creative.group("gear", "Gear", { in: tab });
  const plan = planCreative({
    blocks: [],
    items: [
      ...Array.from({ length: 133 }, (_, i) => item("sample_" + i, group)),
      item("last", other),
      item("dynamic", tools),
    ],
  });
  const files: Files = {};
  inventoryTabs({ ...c, bedrockCreativePrefix: { items: 162 } }, plan, files);
  const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
  const prefix = "rw_winter_catalog_page_";
  const states = Object.assign({}, ...screen.recipe_book.modifications[0].value);
  const state = states[prefix + "items_index"];
  assert.equal(state.controls, undefined);
  assert.deepEqual(state.property_bag, { "#rw_count": 0, "#rw_ready": false });
  const count = state.bindings.find((b: any) => b.binding_name === "#recipe_book_total_items");
  assert.equal(count.binding_collection_name, "recipe_book");
  const slot = screen[prefix + "fixed_slot@common.button"];
  assert.equal(slot.button_mappings[0].to_button_id, "button.recipe_select");
  assert.equal(slot.bindings.length, 1);
  assert.equal(slot.bindings[0].target_property_name, "#enabled");
  for (const width of [6, 7, 16, 17]) {
    const key = prefix + "tab_fixed";
    assert.equal(flow(screen, key, width, [false], 162).length, 1);
    assert.equal(flow(screen, key, width, [true], 162).length, 134);
    assert.deepEqual(flow(screen, prefix + "tab_other", width, [], 162), ["item_133"]);
  }
  for (const n of [0, 295, 296, 297, 298]) {
    const ready = evaluate(state.bindings.at(-1).source_property_name, {
      [count.binding_name_override]: n,
    });
    assert.equal(
      evaluate(slot.bindings[0].source_property_name, { "#rw_ready": ready }),
      n === 296,
    );
  }
  for (let i = 0; i < 134; i++) {
    const entry = screen["rw_winter_catalog_i" + i + "@crafting." + prefix + "fixed_slot"];
    assert.deepEqual(entry.property_bag, {
      "#collection_name": "recipe_book",
      "#collection_index": 162 + i,
    });
    assert.equal(entry.$rw_label, i === 133 ? "last" : "sample_" + i);
  }
  // Other hosts retain the dynamic lookup and their own slot template.
  assert.ok(states[prefix + "equipment_index"].controls.length);
  assert.equal(screen["rw_winter_catalog_e0@crafting." + prefix + "slot"].$rw_n, 1);
  assert.equal(
    screen[prefix + "slot@common.button"].bindings[0].target_property_name,
    "#collection_index",
  );
});

test("a trailing pack cannot move Ice Pick to Test 004 or Test 125 into a foreign slot", () => {
  const tab = creative.tab("expedition", "冬境远征");
  const crystals = creative.group("crystals", "霜晶", { in: tab, order: 10 });
  const gear = creative.group("gear", "远征工具", { in: tab, order: 20 });
  const samples = creative.group("samples", "换行测试", { in: tab, order: 30 });
  const plan = planCreative({
    blocks: [{ ...item("frost_ore", creative.at(crystals, 20)), displayName: "霜晶矿" }],
    items: [
      { ...item("frost_shard", creative.at(crystals, 10)), displayName: "霜晶碎片" },
      { ...item("frost_orb", creative.at(crystals, 30)), displayName: "凝霜宝珠" },
      { ...item("ice_pick", creative.at(gear, 0)), displayName: "冰镐" },
      { ...item("ice_axe", creative.at(gear, 1)), displayName: "冰斧" },
      ...Array.from({ length: 128 }, (_, i) => ({
        ...item("sample_" + (i + 1), creative.at(samples, i + 1)),
        displayName: "测试 " + String(i + 1).padStart(3, "0"),
      })),
      { ...item("wrap_finish", creative.at(samples, 129)), displayName: "换行终点" },
    ],
  });
  const files: Files = {};
  bedrockCreative({ ...c, resolvedMinecraft: "1.26.32" }, plan, files);
  const catalog = JSON.parse(
    String(files["winter_catalog_BP/item_catalog/crafting_item_catalog.json"]),
  );
  const ids: string[] = catalog["minecraft:crafting_items_catalog"].categories[0].groups[0].items;
  const names = new Map(
    plan.rows.flatMap((row) => row.members.map((m) => [path(m.id), m.displayName!] as const)),
  );
  assert.equal(ids.length, 134);
  const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
  const prefix = "rw_winter_catalog_page_";
  const key = prefix + "tab_expedition";
  const slot = screen[prefix + "slot@common.button"];
  const locate = reader(screen, prefix);
  const body = "tab_content/tab_content_search_bar_panel";
  const panel = body + "/items_panel";
  const title = body + "/creative_label_and_filter_toggle_holder";
  const customPane = screen[panel].modifications[0].value[0][key + "_pane@crafting.scroll_panel"];
  const customTitle = screen[title].modifications[0].value[0][key + "_label"];
  function checkRoute(data: Bag, canPick: boolean) {
    assert.equal(data["#rw_ready"], canPick);
    assert.equal(evaluate(slot.bindings[1].source_property_name, data), canPick);
    for (const node of [
      customPane,
      customTitle,
      screen[panel + "/scroll_pane"],
      screen[title + "/creative_label"],
    ]) {
      assert.ok(!node.bindings.some((b: any) => b.source_property_name === "#rw_ready"));
      const visible = evaluate(node.bindings.at(-1).source_property_name, {
        "#is_creative_mode": true,
        "#rw_next_0": true,
        "#is_left_tab_items": true,
      });
      assert.equal(visible, node === customPane || node === customTitle);
    }
  }
  const native = [...Array(163).fill("stock"), ...ids, "foreign:disc", "b", "c", "d", "e"];
  const labels = native.map((id) => "§f" + (names.get(id) ?? id) + "§r");
  const oldOrigin = native.length - ids.length;
  assert.equal(names.get(native[oldOrigin + 3]), "测试 004");
  assert.equal(names.get(ids[129]), "测试 125");
  assert.equal(native[oldOrigin + 129], "foreign:disc");
  const data = locate(labels);
  checkRoute(data, true);
  assert.equal(locate(labels, 650)["#rw_base"], 163);
  checkRoute(locate([], 650), false);
  for (const columns of [16, 6, 17, 7]) {
    for (let mask = 0; mask < 8; mask++) {
      const cells = flow(
        screen,
        key,
        columns,
        [1, 2, 4].map((bit) => !!(mask & bit)),
      );
      for (const cell of cells) {
        if (!cell?.startsWith("item_")) continue;
        const i = Number(cell.slice(5));
        const entry = screen["rw_winter_catalog_i" + i + "@crafting." + prefix + "slot"];
        const index = Number(
          evaluate(
            slot.bindings[0].source_property_name.replace("$rw_n", String(entry.$rw_n)),
            data,
          ),
        );
        assert.equal(native[index], ids[i]);
        assert.equal(names.get(native[index]), entry.$rw_label);
      }
    }
  }
  // A matching end alone (the previous lookup), a matching start alone, or
  // no tooltip data can disable selection but must never hide custom groups.
  for (const missing of [
    labels.map(() => ""),
    labels.map((x, i) => (i < 200 ? "" : x)),
    labels.map((x, i) => (i > 200 ? "" : x)),
    [...labels, ...labels],
  ]) {
    checkRoute(locate(missing), false);
  }
  // An explicitly calibrated map can still pick with no tooltip data. A
  // changed count invalidates its snapshot and actual matched titles win.
  screen.recipe_book["$" + prefix + "items_index_size"] = native.length;
  screen.recipe_book["$" + prefix + "items_index_start"] = 163;
  const calibrated = locate(Array(native.length).fill(""));
  checkRoute(calibrated, true);
  assert.equal(calibrated["#rw_base"], 163);
  checkRoute(locate(Array(native.length + 1).fill("")), false);
  assert.equal(locate(labels.slice(1).concat("x"))["#rw_base"], 162);
});

test("shared recipe indices ignore local collapse state, support mixed loose items and reject ambiguous matches", () => {
  const a = creative.tab("mine", "Mine"),
    b = creative.tab("gems", "Gems");
  const group = creative.group("ores", "Ores", { in: a, order: 1 });
  const files: Files = {};
  const plan = planCreative({
    blocks: [],
    items: [
      item("one", creative.at(a, 0)),
      item("two", group),
      item("three", group),
      item("four", creative.at(a, 2)),
      item("five", b),
    ],
  });
  inventoryTabs(c, plan, files);
  const screen = JSON.parse(String(files["winter_catalog_RP/ui/inventory_screen.json"]));
  const prefix = "rw_winter_catalog_page_";
  const key = prefix + "tab_mine";
  const locate = reader(screen, prefix);
  assert.deepEqual(flow(screen, key, 7, [false, false]), ["item_0", key + "_7_toggle_1", "item_3"]);
  assert.deepEqual(flow(screen, key, 7, [false, true]), [
    "item_0",
    key + "_7_toggle_1",
    "item_1",
    "item_2",
    "item_3",
  ]);
  const layouts = screen[key + "_content@common.crafting_root_input_panel"].controls;
  assert.equal(layouts.length, 4);
  for (const layout of layouts) {
    const grid = Object.values<any>(layout)[0];
    assert.doesNotMatch(JSON.stringify(grid.bindings), /#rw_ready/);
    assert.equal(grid.bindings[0].binding_name_override, "#visible");
  }
  const rows = ["one", "two", "three", "four", "five"];
  for (const first of [0, 1, 2, 3, 4, 143, 525, 639]) {
    const data = locate([...Array(first).fill("other"), ...rows, "foreign"]);
    assert.equal(data["#rw_ready"], true);
    assert.equal(data["#rw_base"], first);
    for (const [i, id] of rows.entries()) {
      const entry = screen["rw_winter_catalog_i" + i + "@crafting." + prefix + "slot"];
      const slot = screen[prefix + "slot@common.button"];
      const pick = slot.bindings[0];
      assert.equal(pick.target_property_name, "#collection_index");
      assert.equal(pick.source_control_name, "$rw_source");
      const grid = screen[prefix + "tab_" + (i === 4 ? "gems" : "mine") + "_7_grid"];
      assert.equal(grid.$rw_source, prefix + "items_index");
      const expr = pick.source_property_name.replace("$rw_n", String(entry.$rw_n));
      assert.equal(entry.$rw_label, id);
      assert.equal(evaluate(expr, data), first + i);
      const paused = { ...data, "#rw_ready": false };
      assert.equal(evaluate(expr, paused), -1);
      assert.equal(slot.bindings[1].target_property_name, "#enabled");
      assert.equal(evaluate(slot.bindings[1].source_property_name, paused), false);
    }
  }
  for (const invalid of [[], ["unknown"], [...rows, ...rows], ["five"]])
    assert.equal(locate(invalid)["#rw_ready"], false);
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
