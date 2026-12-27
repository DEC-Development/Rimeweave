import { signal, projectileSignals } from "./bedrock-signals.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateContent } from "../lib/compiler/content.mts";
import { javaContentResources, javaContentSources } from "../lib/platforms/java/content/content-source.mts";
import { build } from "../lib/build/build.mts";
import type { Files } from "../lib/build/artifacts.mts";
import { ammunitionIds, projectileDamageStages } from "../lib/compiler/items/projectiles.mts";

const runtimeRoot = resolve("examples/items"),
  dataRoot = resolve("examples/workshop-data");

test("Winter crossbows use real arrow ammunition, shared draw frames and growing projectile damage", async () => {
  const root = resolve("examples/winter-crossbows"),
    c = config(root);
  const content = validateContent(c, await discoverDeclarations(c));
  const heavy = content.items.find((item) => item.id === "iron_crossbow")!;
  const sunlight = content.items.find((item) => item.id === "sunlight_crossbow")!;
  assert.deepEqual(ammunitionIds(heavy), ["minecraft:arrow"]);
  assert.deepEqual(ammunitionIds(sunlight), ["sunlight_arrow", "minecraft:arrow"]);
  assert.deepEqual(projectileDamageStages(content.projectiles![0]), [25, 31, 39, 48, 61, 76, 95]);
  const resources: Files = {};
  javaContentResources(c, content, resources);
  const javaModel = JSON.parse(
    String(resources["assets/winter_crossbows/models/item/iron_crossbow.json"]),
  );
  assert.equal(javaModel.overrides.length, 5);
  for (const target of ["fabric", "neoforge"] as const) {
    const sources = javaContentSources(c, content, target);
    assert.match(sources["ContentInit.java"], /RangedCrossbowItem extends CrossbowItem/);
    assert.match(sources["ContentInit.java"], /createArrow\(level,ammunition/);
    assert.match(sources["ContentInit.java"], /DAMAGE_STAGES=\{25,31,39,48,61,76,95\}/);
  }
  const [bedrock] = await build(root, "bedrock", false);
  const be = unzipSync(readFileSync(bedrock)),
    bp = "winter_crossbows_BP/",
    rp = "winter_crossbows_RP/";
  const json = (path: string) => JSON.parse(strFromU8(be[path]));
  const item = json(bp + "items/sunlight_crossbow.json")["minecraft:item"];
  assert.deepEqual(
    item.components["minecraft:shooter"].ammunition.map((entry: { item: string }) => entry.item),
    ["winter_crossbows:sunlight_arrow", "minecraft:arrow"],
  );
  assert.equal(item.components["minecraft:shooter"].charge_on_draw, true);
  const model = json(rp + "models/entity/rimeweave/sunlight_crossbow.ranged.geo.json");
  assert.equal(model["minecraft:geometry"].length, 6);
  const projectile = json(bp + "entities/sunlight_projectile.json")["minecraft:entity"];
  assert.equal(
    projectile.component_groups.rw_flight_6["minecraft:projectile"].on_hit.impact_damage.damage,
    95,
  );
  const [netease] = await build(root, "netease", false),
    cn = unzipSync(readFileSync(netease));
  assert.ok(cn["behavior_pack/rimeweave_winter_crossbows/ranged_client.py"]);
  assert.match(
    strFromU8(cn["behavior_pack/rimeweave_winter_crossbows/ranged.py"]),
    /consumed\[2\]\["item"\]/,
  );
  assert.match(
    strFromU8(cn["resource_pack/attachables/rimeweave/iron_crossbow.json"]),
    /rw_winter_crossbows_loaded/,
  );
});

test("projectile declarations resolve ammunition and generate native Java entities and charge state", async () => {
  const c = config(runtimeRoot),
    content = validateContent(c, await discoverDeclarations(c));
  assert.deepEqual(
    content.projectiles?.map((p) => p.id),
    ["frost_shard", "frost_orb"],
  );
  const bow = content.items.find((item) => item.ranged?.kind === "bow")!;
  assert.equal(bow.ranged?.ammunition, "frost_arrow");
  assert.throws(
    () =>
      validateContent(c, {
        ...content,
        items: [
          ...content.items.filter((item) => item !== bow),
          { ...bow, ranged: { kind: "bow", ammunition: "missing" } },
        ],
      }),
    /registered projectile ammunition/,
  );
  assert.throws(
    () =>
      validateContent(c, {
        ...content,
        projectiles: content.projectiles!.map((p) => ({ ...p, gravity: -1 })),
      }),
    /physics/,
  );
  for (const target of ["fabric", "neoforge"] as const) {
    const sources = javaContentSources(c, content, target),
      source = sources["ContentInit.java"];
    assert.match(source, /extends ThrowableItemProjectile/);
    assert.match(source, /shootFromRotation/);
    assert.match(source, /damageSources\(\)\.thrown/);
    assert.match(source, /ChargedProjectiles\.of\(ammo\.copyWithCount\(1\)\)/);
    assert.match(source, /stack\.remove\(DataComponents\.CHARGED_PROJECTILES\)/);
    assert.match(sources["ContentEvents.java"], /data\.put\("projectile",entity\(projectile\)\)/);
  }
  const resources: Files = {};
  javaContentResources(c, content, resources);
  assert.ok(resources["assets/winter_items/models/item/rw_projectile_frost_shard.json"]);
});

test("four-platform ranged data declarations lower to native Bedrock and NetEase resources", async () => {
  const [bedrock] = await build(dataRoot, "bedrock", false),
    files = unzipSync(readFileSync(bedrock));
  const bp = "winter_workshop_data_BP/";
  const item = (id: string) =>
    JSON.parse(strFromU8(files[bp + "items/" + id + ".json"]))["minecraft:item"].components;
  assert.equal(item("frost_bow")["minecraft:shooter"].max_draw_duration, 1);
  assert.equal(item("frost_crossbow")["minecraft:shooter"].charge_on_draw, true);
  assert.equal(
    item("frost_arrow")["minecraft:projectile"].projectile_entity,
    "winter_workshop_data:shard_projectile",
  );
  assert.equal(item("charged_ball")["minecraft:throwable"].max_draw_duration, 0.75);
  assert.equal(
    JSON.parse(strFromU8(files[bp + "entities/shard_projectile.json"]))["minecraft:entity"].components[
      "minecraft:projectile"
    ].on_hit.impact_damage.damage,
    7,
  );
  const [netease] = await build(dataRoot, "netease", false),
    cn = unzipSync(readFileSync(netease));
  const netItem = (id: string) =>
    JSON.parse(strFromU8(cn["behavior_pack/netease_items_beh/winter_workshop_data_" + id + ".json"]))[
      "minecraft:item"
    ];
  assert.equal(netItem("frost_bow").description.custom_item_type, "ranged_weapon");
  assert.equal(netItem("frost_crossbow").description.custom_item_type, "ranged_weapon");
  assert.equal(
    netItem("frost_ball").components["netease:projectile"],
    "winter_workshop_data:frost_orb",
  );
  assert.equal(netItem("frost_arrow").components["netease:projectile"], undefined);
  const python = strFromU8(cn["behavior_pack/rimeweave_winter_workshop_data/ranged.py"]);
  for (const method of [
    "ItemReleaseUsingServerEvent",
    "ServerItemTryUseEvent",
    "CreateProjectileEntity",
    "SetInvItemNum",
    "SetItemDurability",
  ])
    assert.ok(python.includes(method));
});

test("built Bedrock script routes native charge and hit events through typed declarations", async () => {
  const [artifact] = await build(runtimeRoot, "bedrock", false),
    files = unzipSync(readFileSync(artifact));
  const after = projectileSignals();
  const messages: string[] = [],
    timers: (() => void)[] = [],
    scheduled: (() => void)[] = [];
  const system = {
    currentTick: 0,
    runInterval(fn: () => void) {
      timers.push(fn);
      return timers.length;
    },
    clearRun() {},
    run(fn: () => void) {
      scheduled.push(fn);
    },
  };
  const mock = {
    world: {
      afterEvents: after,
      beforeEvents: { worldInitialize: signal(), playerBreakBlock: signal() },
      getAllPlayers: () => [],
      sendMessage: (s: string) => messages.push(s),
    },
    system,
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__rangedMock = mock;
  try {
    const native =
      "data:text/javascript;base64," +
      Buffer.from(
        "export const world=globalThis.__rangedMock.world;export const system=globalThis.__rangedMock.system;export class MolangVariableMap {} export class ItemStack {} export class BlockPermutation {}",
      ).toString("base64");
    const script = strFromU8(files["winter_items_BP/scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + native + '"',
    );
    await import("data:text/javascript;base64," + Buffer.from(script).toString("base64"));
    const player = { id: "player", typeId: "minecraft:player", name: "Alex" },
      itemStack = { typeId: "winter_items:frost_bow", amount: 1 };
    after.itemStartUse.fire({ source: player, itemStack });
    system.currentTick = 10;
    after.itemReleaseUse.fire({ source: player, itemStack });
    after.itemCompleteUse.fire({ source: player, itemStack });
    const dimension = { id: "minecraft:overworld" },
      location = { x: 1, y: 2, z: 3 };
    const projectile = {
      id: "arrow",
      typeId: "winter_items:frost_shard",
      dimension,
      location,
      getComponent: () => ({ owner: player }),
    };
    after.entitySpawn.fire({ entity: projectile });
    after.projectileHitEntity.fire({
      projectile,
      source: player,
      dimension,
      location,
      getEntityHit: () => ({ entity: { id: "pig", typeId: "minecraft:pig" } }),
    });
    after.projectileHitBlock.fire({
      projectile,
      source: player,
      dimension,
      location,
      getBlockHit: () => ({ block: { typeId: "minecraft:stone", dimension, location } }),
    });
    after.entitySpawn.fire({ entity: { ...projectile, typeId: "minecraft:arrow" } });
    timers.forEach((fn) => fn());
    assert.deepEqual(messages, [
      "Alex starts drawing",
      "Charge 50%",
      "Launched winter_items:frost_shard",
      "Hit minecraft:pig",
      "Impact minecraft:stone",
    ]);
    after.itemStartUse.fire({ source: player, itemStack });
    after.itemStopUse.fire({ source: player, itemStack });
    scheduled.forEach((fn) => fn());
    after.itemReleaseUse.fire({ source: player, itemStack });
    timers.forEach((fn) => fn());
    assert.equal(messages.at(-1), "Alex starts drawing");
  } finally {
    delete globals.__rangedMock;
  }
});
