import { signal, projectileSignals } from "./bedrock-signals.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { resources } from "../lib/build/resources.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { bedrockContent } from "../lib/platforms/bedrock/content/content.mts";
import { bedrockProjectileEntities } from "../lib/platforms/bedrock/content/projectiles.mts";
import { neteaseContent } from "../lib/platforms/netease/content/content.mts";
import { javaContentResources } from "../lib/platforms/java/content/content-source.mts";
import type { Files } from "../lib/build/artifacts.mts";

const root = resolve("examples/blocks-items");
test("1.26.71 routes shared models by geometry ID including authored permutations and mixed files", t => {
  const project = mkdtempSync(resolve(tmpdir(), "rw-client-models-"));
  t.after(() => rmSync(project, { recursive: true, force: true }));
  const c = { ...config(root), root: project };
  const bp = c.id + "_BP/", rp = c.id + "_RP/models/";
  const write = (name: string, value: object) => {
    const path = resolve(project, name);
    mkdirSync(resolve(path, ".."), { recursive: true });
    writeFileSync(path, JSON.stringify(value));
  };
  const geometry = (identifier: string) => ({
    description: { identifier, texture_width: 16, texture_height: 16 }, bones: [{ name: "body" }],
  });
  const document = (...ids: string[]) => ({ format_version: "1.12.0", "minecraft:geometry": ids.map(geometry) });
  write("assets/models/shared/mixed.geo.json", document("geometry.crop", "geometry.bird", "geometry.sprout"));
  write("assets/models/shared/old.geo.json", { "geometry.legacy": { bones: [] } });
  write("assets/models/armor/hat.geo.json", document("geometry.hat"));
  write("assets/models/block/stone.geo.json", document("geometry.stone"));
  write("native/behavior/blocks/plant.json", {
    "minecraft:block": {
      components: { "minecraft:geometry": "geometry.crop" },
      permutations: [{ components: { "minecraft:geometry": { identifier: "geometry.sprout" } } }],
    },
  });
  function compile(resolvedMinecraft: string) {
    const files: Files = {
      [bp + "manifest.json"]: "{}",
      [bp + "blocks/old.json"]: JSON.stringify({
        "minecraft:block": { components: { "minecraft:geometry": "geometry.legacy" } },
      }),
    };
    resources({ ...c, resolvedMinecraft }, "bedrock", files);
    return files;
  }
  const out = compile("1.26.71");
  const read = (path: string) => JSON.parse(String(out[rp + path]));
  assert.deepEqual(read("blocks/shared/mixed.geo.json"), document("geometry.crop", "geometry.sprout"));
  assert.deepEqual(read("entity/shared/mixed.geo.json"), document("geometry.bird"));
  assert.ok(read("blocks/shared/old.geo.json")["geometry.legacy"]);
  assert.ok(out[rp + "entity/armor/hat.geo.json"]);
  assert.ok(out[rp + "blocks/stone.geo.json"]);
  assert.equal(out[rp + "shared/mixed.geo.json"], undefined);
  assert.ok(compile("1.26.70")[rp + "shared/mixed.geo.json"]);
  write("assets/models/entity/armor/hat.geo.json", document("geometry.other"));
  assert.throws(() => compile("1.26.71"), /Duplicate resource/);

  const shot = { id: "dart", texture: "textures/item/dart", damage: 1,
    model: { geometry: "models/armor/hat.geo.json", scale: 0.75 } } as const;
  const files: Files = {};
  bedrockProjectileEntities({ ...c, resolvedMinecraft: "1.26.71" }, {
    blocks: [], items: [], projectiles: [shot, { ...shot, id: "spark", trailParticle: "example:trail" }],
  }, files);
  const entity = (id: string) => JSON.parse(String(files[c.id + "_RP/entity/" + id + ".entity.json"]))
    ["minecraft:client_entity"].description;
  assert.equal(entity("dart").animations, undefined);
  assert.deepEqual(entity("dart").scripts, { scale: 0.75 });
  assert.deepEqual(entity("spark").scripts, { animate: ["trail"], scale: 0.75 });
  assert.ok(entity("spark").animations.trail);
});

test("Bedrock hotfixes keep the mining and collision schemas, including permutations", () => {
  const c = config(root, "bedrock");
  const shape = { from: [2, 0, 2], to: [14, 8, 14] } as const;
  for (const [resolvedMinecraft, format, field] of [
    ["1.26.50", "1.26.50", "seconds_to_destroy"],
    ["1.26.70", "1.26.70", "base_time_to_destroy"],
    ["1.26.71", "1.26.70", "base_time_to_destroy"],
  ]) {
    const files: Files = {};
    bedrockContent({ ...c, resolvedMinecraft }, {
      blocks: [{
        id: "frost_block", texture: "textures/block/frost", destroyTime: 1.5, collision: shape,
        support: { face: "side" }, preferredTool: "pickaxe", events: { onRandomTick() {} },
        states: { cracked: [false, true] },
        variants: [{ when: { cracked: true }, destroyTime: 0, collision: shape }],
      }],
      items: [],
    }, files);
    const json = JSON.parse(String(files[c.id + "_BP/blocks/frost_block.json"]));
    assert.equal(json.format_version, format);
    const block = json["minecraft:block"];
    assert.deepEqual(block.components["minecraft:destructible_by_mining"], { [field]: 1.5 });
    assert.deepEqual(block.permutations[0].components["minecraft:destructible_by_mining"], { [field]: 0 });
    const collision = format === "1.26.70" ? [{ min: shape.from, max: shape.to }]
      : { origin: [-6, 0, -6], size: [12, 8, 12] };
    assert.deepEqual(block.components["minecraft:collision_box"], collision);
    assert.deepEqual(block.permutations[0].components["minecraft:collision_box"], collision);
    assert.deepEqual(block.components["minecraft:tags"], ["minecraft:is_pickaxe_item_destructible"]);
    assert.deepEqual(block.components["minecraft:placement_filter"].conditions[0].allowed_faces,
      ["north", "south", "east", "west"]);
    assert.equal(block.components["minecraft:random_ticking"], undefined);
    assert.deepEqual(block.components[c.id + ":rw_block_frost_block"], {});
  }
});

test("block and item declarations generate the native pack resource formats", async () => {
  const c = config(root),
    compiled = validateContent(c, await discoverDeclarations(c));
  const content = {
    blocks: compiled.blocks.filter(block => block.id === "frost_block"),
    items: compiled.items.filter(item => item.id === "frost_wand"),
  };
  assert.equal(content.blocks[0].id, "frost_block");
  assert.equal(content.items[0].id, "frost_wand");
  assert.throws(
    () =>
      validateContent(c, {
        blocks: content.blocks,
        items: [{ ...content.items[0], id: content.blocks[0].id }],
      }),
    /Duplicate/,
  );
  const java: Files = {};
  javaContentResources(c, content, java);
  assert.equal(
    JSON.parse(String(java["assets/frost_content/models/block/frost_block.json"])).textures.all,
    "frost_content:block/frost",
  );
  assert.ok(java["data/frost_content/loot_table/blocks/frost_block.json"]);
  const netease: Files = {};
  const dataOnly = {
    blocks: content.blocks.map(({ events, ...d }) => d),
    items: content.items.map(({ events, ...d }) => d),
  };
  neteaseContent(
    c,
    validateContent({ ...c, mode: "rules", targets: ["netease"] }, dataOnly),
    netease,
  );
  assert.ok(netease["behavior_pack/netease_blocks/frost_content_frost_block.json"]);
  assert.ok(netease["behavior_pack/netease_items_beh/frost_content_frost_wand.json"]);
  assert.ok(netease["resource_pack/netease_items_res/frost_content_frost_wand.json"]);
  assert.throws(
    () => validateContent({ ...c, mode: "rules", targets: ["netease"] }, content),
    /runtime mode/,
  );
});

test("Bedrock pack registers custom components, dispatches typed code and cancels before hooks", async () => {
  const [artifact] = await build(root, "bedrock", false);
  const files = unzipSync(readFileSync(artifact));
  const bp = "frost_content_BP/",
    rp = "frost_content_RP/";
  const block = JSON.parse(strFromU8(files[bp + "blocks/frost_block.json"]));
  const item = JSON.parse(strFromU8(files[bp + "items/frost_wand.json"]));
  assert.deepEqual(block["minecraft:block"].components["minecraft:custom_components"], [
    "frost_content:rw_block_frost_block",
  ]);
  assert.deepEqual(item["minecraft:item"].components["minecraft:custom_components"], [
    "frost_content:rw_item_frost_wand",
  ]);
  assert.ok(files[rp + "textures/block/frost.png"]);
  assert.ok(files[rp + "textures/item_texture.json"]);
  type Handler = (e: any) => void;
  const init = signal(),
    breakBlock = signal(),
    interact = signal(),
    use = signal();
  const blocks = new Map<string, Record<string, Handler>>(),
    items = new Map<string, Record<string, Handler>>();
  const messages: string[] = [];
  const timers: (() => void)[] = [];
  const mock = {
    world: {
      afterEvents: projectileSignals(),
      beforeEvents: {
        worldInitialize: init,
        playerBreakBlock: breakBlock,
        playerInteractWithBlock: interact,
        itemUse: use,
      },
      sendMessage: (text: string) => messages.push(text),
    },
    system: {
      currentTick: 1,
      runInterval(fn: () => void) {
        timers.push(fn);
        return timers.length;
      },
      clearRun() {},
    },
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__rwContentMock = mock;
  const native =
    "data:text/javascript;base64," +
    Buffer.from(
      "export const world=globalThis.__rwContentMock.world;export const system=globalThis.__rwContentMock.system;export class MolangVariableMap {} export class ItemStack {} export class BlockPermutation {}",
    ).toString("base64");
  try {
    const script = strFromU8(files[bp + "scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + native + '"',
    );
    await import("data:text/javascript;base64," + Buffer.from(script).toString("base64"));
    init.fire({
      blockComponentRegistry: {
        registerCustomComponent: (id: string, callbacks: Record<string, Handler>) =>
          blocks.set(id, callbacks),
      },
      itemComponentRegistry: {
        registerCustomComponent: (id: string, callbacks: Record<string, Handler>) =>
          items.set(id, callbacks),
      },
    });
    const player = { id: "p", name: "Alex", typeId: "minecraft:player" };
    const placed = {
      typeId: "frost_content:frost_block",
      location: { x: 1, y: -1, z: 3 },
      dimension: { id: "minecraft:overworld" },
    };
    const wand = { typeId: "frost_content:frost_wand", amount: 1 };
    const blockCallbacks = blocks.get("frost_content:rw_block_frost_block")!;
    const itemCallbacks = items.get("frost_content:rw_item_frost_wand")!;
    assert.ok(blockCallbacks && itemCallbacks);
    blockCallbacks.onPlace({ block: placed, previousBlock: { type: { id: "minecraft:air" } } });
    blockCallbacks.onPlayerInteract({ block: placed, player });
    itemCallbacks.onUse({ source: player, itemStack: wand });
    // A second click in a later tick fires both signals. Only the block hook should run for it.
    mock.system.currentTick++;
    itemCallbacks.onUse({ source: player, itemStack: wand });
    itemCallbacks.onUseOn({
      source: player,
      itemStack: wand,
      block: placed,
      usedOnBlockPermutation: { type: { id: placed.typeId } },
    });
    itemCallbacks.onHitEntity({
      attackingEntity: player,
      itemStack: wand,
      hadEffect: true,
      hitEntity: { id: "target", typeId: "minecraft:pig" },
    });
    itemCallbacks.onMineBlock({
      source: player,
      itemStack: wand,
      block: placed,
      minedBlockPermutation: { type: { id: placed.typeId } },
    });
    const breaking = { block: placed, player, cancel: false },
      interacting = { ...breaking },
      using = { source: player, itemStack: { ...wand, amount: 2 }, cancel: false };
    breakBlock.fire(breaking);
    interact.fire(interacting);
    use.fire(using);
    assert.ok(breaking.cancel && interacting.cancel && using.cancel);
    assert.equal(messages.length, 0);
    assert.equal(timers.length, 1);
    timers[0]();
    assert.deepEqual(messages, [
      "Frost placed at 1, -1, 3 over minecraft:air",
      "Alex touched the frost block",
      "Alex activated the wand",
      "Target: frost_content:frost_block",
      "Hit minecraft:pig",
      "Mined frost_content:frost_block",
    ]);
    timers[0]();
    assert.equal(messages.length, 6);
  } finally {
    delete globals.__rwContentMock;
  }
});
