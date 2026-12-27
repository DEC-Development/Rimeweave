import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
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
import { unzipSync } from "fflate";
import { build } from "../lib/build/build.mts";

function aotJar(outputs: string[], id: string, target: string) {
  const jar = outputs.find((path) => path.endsWith(`-${target}-aot-${process.platform}-${process.arch}.jar`));
  assert.ok(jar, "Missing AOT artifact for " + target);
  const entries = Object.keys(unzipSync(readFileSync(jar)));
  const prefix = `rimeweave-jvm/${id}/dev/rimeweave/`;
  const library = process.platform === "win32" ? "rwgame.dll"
    : process.platform === "darwin" ? "librwgame.dylib" : "librwgame.so";
  assert.ok(entries.includes(prefix + "Runtime.class"));
  assert.deepEqual(entries.filter((name) => /\.(dll|so|dylib)$/i.test(name)), [prefix + library]);
  assert.deepEqual(
    entries.filter((name) => /org\/mozilla\/|rhino|quickjs|javet|rimeweave-v8|graaljs|nashorn|\/(Gameplay|PortalNative)\b|\.m?js$/i.test(name)),
    [],
  );
  return jar;
}

test("Java AOT runtime executes compiled TypeScript through loader events and native bridges", async () => {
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
    const cache = resolve("examples/rules/.rimeweave/java");
    if (existsSync(cache)) cpSync(cache, join(root, ".rimeweave/java"), { recursive: true });
    const outputs = await build(root, undefined, false);
    const fabricJar = aotJar(outputs, "mock", "fabric");
    const neoForgeJar = aotJar(outputs, "mock", "neoforge");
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
    const secondJar = aotJar(await build(root, undefined, false), "mock_two", "fabric");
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
    for (const [jar, name] of [
      [fabricJar, "AdapterSmoke"],
      [neoForgeJar, "NeoSmoke"],
    ]) {
      const output = execFileSync(
        "java",
        ["-cp", [root, jar].join(delimiter), "dev.rimeweave." + name],
        { encoding: "utf8" },
      );
      assert.match(output, /mock lifecycle and native calls passed/);
    }
    const isolation = execFileSync(
      "java",
      ["-cp", [root, fabricJar, secondJar].join(delimiter), "dev.rimeweave.IsolationSmoke"],
      { encoding: "utf8" },
    );
    assert.match(isolation, /Two isolated Java runtimes passed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
