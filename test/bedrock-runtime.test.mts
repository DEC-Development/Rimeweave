import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bedrockRuntime } from "../lib/platforms/bedrock/runtime.mts";

test("Bedrock executes actual bundled TypeScript and invokes native APIs at runtime", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-bedrock-"));
  try {
    const entry = join(root, "main.mts");
    writeFileSync(
      entry,
      `
import { world, system, events, particles } from "@dec-development/rimeweave/runtime";
import { world as native } from "@minecraft/server";
if (!events.block.break.before.supported) throw Error("Missing block event");
events.player.join.subscribe(({player}) => world.sendMessage("join:" + player.id));
events.on("player.leave", ({player}) => world.sendMessage("leave:" + player.id));
const stop = events.block.break.before.subscribe(event => {
  if (event.block.typeId !== "minecraft:stone" || event.block.dimensionId !== "overworld") throw Error("Invalid block snapshot");
  event.cancel();
});
events.on("block.break.after", ({block}) => world.sendMessage("broke:" + block.typeId));
events.on("block.break.before", event => {
  if (!event.canceled) throw Error("Cancellation was lost");
  stop();
});
let count: number = 0;
system.runInterval(() => {
  count++;
  const p = world.getPlayers()[0];
  p.sendMessage(p.name + ":" + count);
  p.runCommand("say " + p.id);
  world.sendMessage("total=" + count);
  native.sendMessage("native=" + count);
  particles.spawn("demo:snow", {dimension:"end",x:1,y:2,z:3}, {scale:2.5});
  const entity = world.spawnEntity("minecraft:pig", {dimension:"end",x:1,y:2,z:3});
  native.sendMessage(entity.id + ":" + entity.typeId);
}, 5);
`,
    );
    const result = await bedrockRuntime({
      root,
      entry,
      id: "demo",
      name: "Demo",
      version: "1.0.0",
      targets: ["bedrock"],
    });
    const source = String(result["demo_BP/scripts/main.js"]);
    assert.match(source, /@minecraft\/server/);
    const manifest = JSON.parse(String(result["demo_BP/manifest.json"]));
    assert.equal(manifest.dependencies[0].version, "1.16.0");
    const calls: string[] = [];
    let callback: (() => void) | undefined;
    function signal() {
      const listeners = new Set<(event: object) => void>();
      return {
        listeners,
        subscribe(listener: (event: object) => void) { listeners.add(listener); },
        unsubscribe(listener: (event: object) => void) { listeners.delete(listener); },
        emit(event: object) { for (const listener of listeners) listener(event); },
      };
    }
    const joined = signal(), left = signal(), before = signal(), after = signal();
    const nativePlayer = { id: "id1", typeId: "minecraft:player", name: "Alex", sendMessage: (s: string) => calls.push(s), runCommand: (s: string) => calls.push(s) };
    const mock = {
      ItemStack: class {},
      MolangVariableMap: class {
        values: Record<string,number> = {};
        setFloat(name:string,value:number) { this.values[name] = value; }
      },
      world: {
        beforeEvents: { playerBreakBlock: before },
        afterEvents: { playerJoin: joined, playerLeave: left, playerBreakBlock: after },
        sendMessage: (text: string) => calls.push(text),
        getDimension: (name: string) => ({
          spawnParticle: (type: string, pos: {x:number;y:number;z:number}, variables: {values: Record<string,number>}) => {
            assert.deepEqual(variables.values, {"variable.scale":2.5});
            calls.push(name + ":particle:" + type + ":" + pos.x);
          },
          spawnEntity: (type: string, pos: { x: number; y: number; z: number }) => {
            calls.push(name + ":" + type + ":" + pos.x + "," + pos.y + "," + pos.z);
            return { id: "e1", typeId: type };
          },
        }),
        getAllPlayers: () => [nativePlayer],
        getEntity: (id: string) => id === nativePlayer.id ? nativePlayer : undefined,
      },
      system: {
        runInterval: (fn: () => void, ticks: number) => {
          assert.equal(ticks, 5);
          callback = fn;
          return 7;
        },
        clearRun: () => {},
      },
    };
    // Replace only game module imports to exercise the output under Node.
    const mocked = source.replace('import * as serverApi from "@minecraft/server";',
      'const serverApi = globalThis.__rimeweaveBedrockMock;').replace(
      /import \{([^}]+)\} from "@minecraft\/server";/g,
      (_match, names: string) => {
        const entries = names.split(",").map((name) => {
          const [original, alias] = name.trim().split(/\s+as\s+/);
          return original + (alias ? ": " + alias : "");
        });
        return "const {" + entries.join(",") + "} = globalThis.__rimeweaveBedrockMock;";
      },
    );
    (globalThis as Record<string, unknown>).__rimeweaveBedrockMock = mock;
    try {
      await import("data:text/javascript;base64," + Buffer.from(mocked).toString("base64"));
      assert.equal(before.listeners.size, 1);
      const player = {id: "id1", name: "Alex"};
      const block = {typeId: "minecraft:stone", dimension: {id: "minecraft:overworld"}, location: {x: 1, y: 2, z: 3}};
      const breaking = {player, block, cancel: false};
      joined.emit({playerId: player.id, playerName: player.name});
      before.emit(breaking);
      assert.equal(breaking.cancel, true);
      assert.equal(before.listeners.size, 1);
      after.emit({player, block: {...block, typeId: "minecraft:air"}, brokenBlockPermutation: {type: {id: "minecraft:stone"}}});
      left.emit({playerId: player.id, playerName: player.name});
      assert.ok(callback);
      callback();
      callback();
      assert.deepEqual(calls, [
        "join:id1",
        "broke:minecraft:stone",
        "leave:id1",
        "Alex:1",
        "say id1",
        "total=1",
        "native=1",
        "the_end:particle:demo:snow:1",
        "the_end:minecraft:pig:1,2,3",
        "e1:minecraft:pig",
        "Alex:2",
        "say id1",
        "total=2",
        "native=2",
        "the_end:particle:demo:snow:1",
        "the_end:minecraft:pig:1,2,3",
        "e1:minecraft:pig",
      ]);
    } finally {
      delete (globalThis as Record<string, unknown>).__rimeweaveBedrockMock;
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
import { create } from "../lib/project/create.mts";
import { build } from "../lib/build/build.mts";
import { unzipSync, strFromU8 } from "fflate";
import { mkdirSync, readFileSync } from "node:fs";

test("runtime project builds executable script and includes a linked resource pack", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-scaffold-"));
  try {
    const dir = join(root, "SnowWorld");
    create(dir);
    const project = JSON.parse(readFileSync(join(dir, "rimeweave.json"), "utf8"));
    const schema = JSON.parse(readFileSync(join(dir, "rimeweave.schema.json"), "utf8"));
    assert.ok(!Object.hasOwn(project, "javaEngine"));
    assert.ok(!Object.hasOwn(schema.properties, "javaEngine"));
    const launch = JSON.parse(readFileSync(join(dir, ".vscode", "launch.json"), "utf8"));
    const tasks = JSON.parse(readFileSync(join(dir, ".vscode", "tasks.json"), "utf8"));
    assert.equal(launch.configurations[0].type, "minecraft-js");
    assert.equal(launch.configurations[0].preLaunchTask, tasks.tasks[1].label);
    assert.equal(launch.configurations[0].postDebugTask, tasks.tasks[2].label);
    assert.equal(tasks.tasks[2].args.at(-1), "bedrock-stop");
    assert.equal(tasks.tasks[1].isBackground, true);
    for (const target of ["fabric", "neoforge"]) {
      const configuration = launch.configurations.find((item: { name: string }) => item.name === `Rimeweave: ${target} 游戏调试`);
      assert.equal(configuration.type, "pwa-node");
      assert.equal(configuration.timeout, 300000);
      assert.ok(tasks.tasks.some((task: { label: string }) => task.label === configuration.preLaunchTask));
      assert.ok(tasks.tasks.some((task: { label: string }) => task.label === configuration.postDebugTask));
    }
    const resource = join(dir, "native", "resource");
    mkdirSync(resource, { recursive: true });
    writeFileSync(
      join(resource, "manifest.json"),
      JSON.stringify({
        format_version: 2,
        header: { uuid: "f4f946c5-e4cc-4eb9-9206-2d1f1043dc34", version: [1, 0, 0] },
      }),
    );
    const [path] = await build(dir, "bedrock", false);
    const files = unzipSync(readFileSync(path));
    const bp = JSON.parse(strFromU8(files["snow_world_BP/manifest.json"]));
    assert.ok(
      bp.dependencies.some(
        (d: { uuid?: string }) => d.uuid === "f4f946c5-e4cc-4eb9-9206-2d1f1043dc34",
      ),
    );
    assert.ok(files["snow_world_RP/manifest.json"]);
    assert.match(strFromU8(files["snow_world_BP/scripts/main.js"]), /runInterval/);
    await assert.rejects(build(dir, "netease", false), /Runtime not yet available/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
