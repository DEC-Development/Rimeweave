import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { ai, defineEntity } from "../sdk/entity.mts";
import { compileEntityPredicate } from "../lib/compiler/entities/predicate.mts";
import {
  validateEntityBehavior,
  validateEntityStateMachine,
} from "../lib/compiler/entities/validate.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { config } from "../lib/project/config.mts";
import { bedrockEntities } from "../lib/platforms/bedrock/entities/entities.mts";
import { javaEntitySource } from "../lib/platforms/java/entities/entity-source.mts";
import { bundleJavaRuntime } from "../lib/platforms/java/script.mts";
import type { Files } from "../lib/build/artifacts.mts";

test("AI declarations use typed factories and ordinary TS decision expressions", () => {
  const behavior = ai.avoid(2, {
    targets: ["wolf"],
    distance: 12,
    when: (self) => self.health < 5 || !self.daytime,
  });
  assert.equal(behavior.kind, "avoid");
  assert.deepEqual(
    compileEntityPredicate(behavior.when as NonNullable<Parameters<typeof ai.avoid>[1]["when"]>),
    {
      any: [{ test: "health", operator: "<", value: 5 }, { not: { test: "daytime" } }],
    },
  );
  assert.deepEqual(
    compileEntityPredicate(({ health: h, onFire }) => 10 <= h && onFire === false),
    {
      all: [
        { test: "health", operator: ">=", value: 10 },
        { test: "onFire", value: false },
      ],
    },
  );
  assert.throws(
    () => compileEntityPredicate((self) => self.health < Math.random() * 10),
    /Unsupported native AI condition/,
  );
  assert.doesNotThrow(() =>
    validateEntityBehavior("parallel", 0.2, [ai.wander(3), ai.lookAtPlayer(3), ai.retaliate(3)]),
  );
  assert.throws(
    () => validateEntityBehavior("conflict", 0.2, [ai.wander(3), ai.panic(3)]),
    /Conflicting equal-priority/,
  );
  assert.throws(
    () =>
      validateEntityBehavior("conflict", 0.2, [
        ai.wander(3, { controls: ["look"] }),
        ai.lookAtPlayer(3),
      ]),
    /Conflicting equal-priority/,
  );
  assert.throws(
    () =>
      validateEntityBehavior("target", 0.2, [
        ai.retaliate(1),
        ai.nearestTarget(1, { targets: ["player"] }),
      ]),
    /Conflicting equal-priority/,
  );
  assert.throws(
    () =>
      validateEntityStateMachine(
        defineEntity({
          id: "bad",
          health: 10,
          size: { width: 1, height: 1 },
          movement: 0.2,
          behaviors: [ai.breed(1)],
        }),
      ),
    /Breeding goal requires/,
  );
});

test("declaration discovery compiles constant thresholds and rejects mutated captures", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-ai-"));
  try {
    const entry = join(root, "main.mts"),
      c = { ...config(resolve("examples/dungeon")), root, entry };
    const program = (
      prefix: string,
    ) => `import { defineEntity, ai as goals } from "@dec-development/rimeweave/entity";
      ${prefix}
      const actions=goals;
      defineEntity({id:"guard",health:20,size:{width:1,height:1},movement:0.3,
      behaviors:[actions.panic(1,{when:self=>self.health<threshold}),actions.wander(4)]});`;
    writeFileSync(entry, program("const threshold=4+6;"));
    const { entities } = await discoverDeclarations(c);
    assert.deepEqual(entities[0].behaviors![0], {
      kind: "panic",
      priority: 1,
      when: { test: "health", operator: "<", value: 10 },
    });
    writeFileSync(entry, program("let threshold=10; threshold++;"));
    await assert.rejects(discoverDeclarations(c), /mutable runtime variable/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("native goal backends compile the same example and use conditional group transitions", async () => {
  const c = config(resolve("examples/dungeon")),
    entities = await loadEntities(c);
  assert.deepEqual(entities.map(e => e.id).sort(), ["guardian", "herdwisp", "nightwatch", "sentinel", "summoner", "wraith"]);
  for (const target of ["bedrock", "netease"] as const) {
    const files: Files = {};
    bedrockEntities(c, entities, files, target);
    const prefix = target === "bedrock" ? c.id + "_BP/" : "behavior_pack/";
    const get = (id: string) =>
      JSON.parse(String(files[prefix + "entities/" + id + ".json"]))["minecraft:entity"];
    const guardian = get("sentinel"),
      herd = get("herdwisp"),
      night = get("nightwatch");
    assert.equal(guardian.components["minecraft:behavior.random_stroll"].priority, 5);
    assert.equal(guardian.components["minecraft:behavior.look_at_player"].priority, 5);
    assert.equal(guardian.components["minecraft:attack"].damage, 5);
    assert.equal(guardian.components["minecraft:behavior.hurt_by_target"].priority, 0);
    assert.equal(
      guardian.components["minecraft:behavior.nearest_attackable_target"].entity_types[0].max_dist,
      20,
    );
    assert.equal(
      guardian.component_groups["winter_dungeon:rw_ai_0"]["minecraft:behavior.avoid_mob_type"].priority,
      1,
    );
    assert.ok(guardian.components["minecraft:environment_sensor"]);
    assert.deepEqual(guardian.events["winter_dungeon:rw_ai_0_on"].sequence[0].filters.all_of[0], {
      test: "has_component",
      subject: "self",
      operator: "!=",
      value: "minecraft:behavior.avoid_mob_type",
    });
    assert.deepEqual(guardian.events["winter_dungeon:rw_ai_0_off"].sequence[0].remove.component_groups, [
      "winter_dungeon:rw_ai_0",
    ]);
    assert.ok(herd.component_groups["winter_dungeon:rw_adult"]["minecraft:breedable"]);
    assert.ok(herd.component_groups["winter_dungeon:rw_baby"]["minecraft:ageable"]);
    assert.equal(herd.components["minecraft:behavior.follow_parent"].priority, 5);
    assert.equal(
      night.components["minecraft:behavior.nearest_attackable_target"].entity_types[0]
        .reevaluate_description,
      true,
    );
    assert.equal(guardian.components["minecraft:timer"], undefined);
    if (target === "bedrock")
      assert.deepEqual(guardian.components["minecraft:behavior.look_at_player"].control_flags, [
        "look",
      ]);
  }
  const java = javaEntitySource(entities.find(e => e.id === "sentinel")!, "Sentinel", c.id);
  assert.match(java, /new PanicGoal|new AvoidEntityGoal/);
  assert.match(java, /targetSelector:goalSelector/);
  assert.match(java, /new MeleeAttackGoal/);
  assert.match(java, /getHealth\(\) >= 10/);
  assert.match(
    javaEntitySource(entities.find(e => e.id === "herdwisp")!, "Herdwisp", c.id),
    /extends net\.minecraft\.world\.entity\.animal\.Animal/,
  );
  const old = config(resolve("examples/custom-entity"));
  assert.match(await bundleJavaRuntime(old, ["frostling"]), /frostling/);
});

test("state switches remove conditional groups and stale sensor events are state-guarded", () => {
  const c = config(resolve("examples/dungeon")),
    files: Files = {};
  bedrockEntities(
    c,
    [
      defineEntity({
        id: "switcher",
        health: 20,
        size: { width: 1, height: 1 },
        movement: 0.3,
        actions: {
          idle: { behaviors: [ai.wander(4, { when: (self) => self.daytime })] },
          active: { behaviors: [ai.wander(4)] },
        },
        on: { interact: "active" },
      }),
    ],
    files,
    "bedrock",
  );
  const entity = JSON.parse(String(files["winter_dungeon_BP/entities/switcher.json"]))[
    "minecraft:entity"
  ];
  const transition = entity.events["winter_dungeon:interact"].sequence[0];
  assert.ok(transition.remove.component_groups.includes("winter_dungeon:rw_ai_0"));
  assert.equal(
    entity.events["winter_dungeon:rw_ai_0_on"].sequence[0].filters.all_of[0].domain,
    "winter_dungeon:state",
  );
});
