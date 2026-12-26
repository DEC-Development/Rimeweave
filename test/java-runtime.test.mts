import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  cpSync,
  existsSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { zipSync, strToU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { java } from "../lib/platforms/java/pack.mts";
import { javaRuntime } from "../lib/platforms/java/quickjs.mts";
import { bundleJavaRuntime } from "../lib/platforms/java/script.mts";

// QuickJS remains an internal engine candidate and is exercised independently
// of the public build configuration.
async function buildQuickJS(root: string, target: "fabric" | "neoforge") {
  const c = config(root, target);
  const files = {
    ...java(c, { schema: 1, rules: [] }, target, true),
    ...javaRuntime(c, await bundleJavaRuntime(c, []), target),
  };
  const entries = Object.fromEntries(
    Object.entries(files).map(([key, value]) => [
      key,
      typeof value === "string" ? strToU8(value) : value,
    ]),
  );
  const path = join(root, c.id + "-" + target + "-quickjs.jar");
  writeFileSync(path, zipSync(entries));
  return path;
}

test("Java runtime executes compiled TypeScript through loader events and native bridges", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-java-"));
  try {
    mkdirSync(join(root, "src"));
    const entry = join(root, "src", "main.mts");
    writeFileSync(
      entry,
      `import {world, system, entities, events, particles, items, __content} from "@dec-development/rimeweave/runtime";
events.player.join.subscribe(({player}) => world.getPlayers()[0].runCommand("say joined " + player.id));
events.on("player.leave", ({player}) => world.getPlayers()[0].runCommand("say left " + player.id));
events.item.use.before.subscribe(event=>{
  if(event.item.typeId!=="minecraft:stick"||event.item.count!==2)throw Error("item snapshot");
  event.cancel();
});
events.block.interact.before.subscribe(event=>{
  if(event.block.typeId!=="minecraft:stone")throw Error("interact snapshot");
  event.cancel();
});
events.block.break.before.subscribe(event => {
  if(event.block.typeId === "mock:trellis")return;
  if(event.block.typeId !== "minecraft:stone" || event.block.dimensionId !== "overworld" || event.block.x !== 3 || event.block.y !== 64 || event.block.z !== -5) throw Error("block snapshot: " + JSON.stringify(event));
  event.cancel();
});
events.block.break.after.subscribe(({block}) => {
  if(block.typeId === "minecraft:stone")world.getPlayers()[0].runCommand("say broken");
});
__content.block({id:"trellis",texture:"textures/block/trellis",events:{afterBreak({block, player}) {
  if(block.x !== 3 || block.y !== 64 || block.z !== -5 || player.name !== "Alex") throw Error("break snapshot");
  world.getPlayers()[0].runCommand("say trellis removed");
}}});
__content.block({id:"frost",texture:"textures/block/frost",events:{onPlace({block,previousTypeId}){
  if (block.typeId !== "mock:frost" || previousTypeId !== "minecraft:air")throw Error("content block snapshot");
  world.getPlayers()[0].runCommand("say frost placed");
}}});
__content.item({id:"wand",texture:"textures/item/wand",events:{onUse({item,player}){
  if(item.count!==1 || player.name!=="Alex")throw Error("content item snapshot");
  world.getPlayers()[0].runCommand("say wand used");
}}});
const durabilityHistory=[];
let beforeMineCalls=0;
__content.item({id:"pick",texture:"textures/item/pick",tool:{kind:"pickaxe"},events:{
  beforeMine(event){if(event.block.typeId==="mock:trellis")return;if(event.item.durability?.remaining!==10)throw Error("mining item snapshot");beforeMineCalls++;event.cancel();},
  onDurabilityChange(event){durabilityHistory.push(event.cause+":"+event.remaining);},
  onRepair(event){durabilityHistory.push("repaired:"+event.remaining);}
}});
let foodCallbacks=0;
const equipmentHistory=[];
__content.item({id:"stew",texture:"textures/item/stew",food:{nutrition:4},events:{onConsume({item,player}){
  if(item.typeId!=="mock:stew" || item.count!==1 || player.name!=="Alex")throw Error("food snapshot");
  foodCallbacks++;
}}});
__content.item({id:"helmet",texture:"textures/item/helmet",equipment:{slot:"head",texture:"textures/armor/helmet",protection:2},events:{
  onEquip({item,slot}) {if(slot!=="head"||item.count!==1)throw Error("equip snapshot");equipmentHistory.push("equip");},
  onUnequip({item,slot}) {if(slot!=="head"||item.count!==1)throw Error("unequip snapshot");equipmentHistory.push("unequip");}
}});
let ticks = 0;
const stopTick = events.system.tick.subscribe(({tick}) => {
  if(tick !== ++ticks) throw Error("event tick");
  if(tick === 2) stopTick();
});
entities.bind("mock:probe", () => ({ onEvent(event) {
  if(event!=="mock:go")throw Error("event routing");
  world.getPlayers()[0].runCommand("say entity event");
}}));
let count = 0;
const handle = system.runInterval(() => {
  count++;
  for (const player of world.getPlayers()) {
    player.sendMessage(player.name + ":" + count);
    if(count===1){
      const held=items.getHeld(player);
      if(held?.durability?.remaining!==10||items.damageHeld(player,2)!==2||items.repairHeld(player,1)!==1||items.getHeld(player)?.durability?.remaining!==9)throw Error("held item durability bridge");
    }
    if (count === 2) { if(beforeMineCalls!==1||durabilityHistory.join(",")!=="script:8,repair:9,repaired:9")throw Error("missing durability events: "+durabilityHistory);if(foodCallbacks!==1||equipmentHistory.join(",")!=="equip")throw Error("missing food/equip event"); particles.spawn("mock:snow", {dimension:"end",x:1,y:2,z:3}, {scale:2.5}); const spawned=world.spawnEntity("mock:probe", {dimension:"end",x:1,y:2,z:3});
      if(spawned.id!=="00000000-0000-0000-0000-000000000001" || spawned.typeId!=="mock:probe") throw Error("spawn response");
      const queried=world.getEntities("mock:probe");
      if(queried.length!==1||queried[0].id!==spawned.id||spawned.state!=="idle")throw Error("entity query");
      spawned.triggerEvent("go");if(spawned.state!=="walking")throw Error("native state");
      player.runCommand("say ok"); system.clearRun(handle); }
  }
}, 1);
let playerTick=0;
const checkRespawn=system.runInterval(()=>{
  playerTick++;
  if(playerTick===4 && world.getPlayers().some(p=>p.name==="Alex"))throw Error("removed player still enumerated");
  if(playerTick===5){world.getPlayers()[0]?.sendMessage("returned");system.clearRun(checkRespawn);}
},1);
let equipmentTick=0;
const stopEquipment=system.runInterval(()=>{
  if(++equipmentTick===3) {
    if(equipmentHistory.join(",")!=="equip,unequip")throw Error("missing unequip event");
    system.clearRun(stopEquipment);
  }
},1);`,
    );
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        mode: "runtime",
        id: "mock",
        name: "Mock",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["fabric", "neoforge"],
      }),
    );
    for (const cache of ["java", "java-runtime", "v8"]) {
      const src = resolve("examples/rules/.rimeweave", cache);
      if (existsSync(src)) cpSync(src, join(root, ".rimeweave", cache), { recursive: true });
    }
    const v8Outputs = await build(root, undefined, false);
    const quickJsFabric = await buildQuickJS(root, "fabric");
    const quickJsNeoForge = await buildQuickJS(root, "neoforge");
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        mode: "runtime",
        // An obsolete setting must not select another runtime.
        javaEngine: "quickjs",
        id: "mock_two",
        name: "Mock",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["fabric"],
      }),
    );
    const [secondV8Jar] = await build(root, undefined, false);
    assert.ok(secondV8Jar.endsWith(`-fabric-v8-${process.platform}-${process.arch}.jar`));
    const secondQuickJsJar = await buildQuickJS(root, "fabric");
    const sources: string[] = [];
    function collect(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) collect(path);
        else if (entry.name.endsWith(".java")) sources.push(path);
      }
    }
    collect(resolve("runtime/java/test/mocks"));
    execFileSync(
      "javac",
      ["-encoding", "UTF-8", "--release", "21", "-cp", root, "-d", root, ...sources],
      {
        stdio: "pipe",
      },
    );
    for (const name of ["AdapterSmoke", "NeoSmoke"]) {
      const jar = name === "AdapterSmoke" ? quickJsFabric : quickJsNeoForge;
      const log4j = join(
        root,
        ".rimeweave/java-runtime/ff1a58a39df66d55534de744eb97225d4f7665482e73988a496681f5f2744938.jar",
      );
      const output = execFileSync(
        "java",
        ["-cp", [root, jar, log4j].join(delimiter), "dev.rimeweave." + name],
        {
          encoding: "utf8",
        },
      );
      assert.match(output, /mock lifecycle and native calls passed/);
    }
    for (const [target, name] of [
      ["fabric", "AdapterSmoke"],
      ["neoforge", "NeoSmoke"],
    ]) {
      const jar = v8Outputs.find((path) =>
        path.endsWith(`-${target}-v8-${process.platform}-${process.arch}.jar`),
      );
      assert.ok(jar, "Missing V8 artifact for " + target);
      const output = execFileSync(
        "java",
        ["-cp", [root, jar].join(delimiter), "dev.rimeweave." + name],
        {
          encoding: "utf8",
        },
      );
      assert.match(output, /mock lifecycle and native calls passed/);
    }
    const v8FabricJar = v8Outputs.find((path) =>
      path.endsWith(`-fabric-v8-${process.platform}-${process.arch}.jar`),
    )!;
    const v8Isolation = execFileSync(
      "java",
      ["-cp", [root, v8FabricJar, secondV8Jar].join(delimiter), "dev.rimeweave.IsolationSmoke"],
      {
        encoding: "utf8",
      },
    );
    assert.match(v8Isolation, /Two isolated Java runtimes passed/);
    const log4j = join(
      root,
      ".rimeweave/java-runtime/ff1a58a39df66d55534de744eb97225d4f7665482e73988a496681f5f2744938.jar",
    );
    const isolation = execFileSync(
      "java",
      ["-cp", [root, quickJsFabric, secondQuickJsJar, log4j].join(delimiter), "dev.rimeweave.IsolationSmoke"],
      { encoding: "utf8" },
    );
    assert.match(isolation, /Two isolated Java runtimes passed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
