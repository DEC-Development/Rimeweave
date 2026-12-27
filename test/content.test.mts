import { signal, projectileSignals } from "./bedrock-signals.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { neteaseContent } from "../lib/platforms/netease/content/content.mts";
import { javaContentResources } from "../lib/platforms/java/content/content-source.mts";
import type { Files } from "../lib/build/artifacts.mts";

const root = resolve("examples/blocks-items");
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
