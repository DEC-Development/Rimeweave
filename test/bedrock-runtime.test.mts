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
import { world, system } from "@dec-development/rimeweave/runtime";
import { world as native } from "@minecraft/server";
let count: number = 0;
system.runInterval(() => {
  count++;
  const p = world.getPlayers()[0];
  p.sendMessage(p.name + ":" + count);
  p.runCommand("say " + p.id);
  world.sendMessage("total=" + count);
  native.sendMessage("native=" + count);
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
    const mock = {
      world: {
        sendMessage: (text: string) => calls.push(text),
        getDimension: (name: string) => ({
          spawnEntity: (type: string, pos: { x: number; y: number; z: number }) => {
            calls.push(name + ":" + type + ":" + pos.x + "," + pos.y + "," + pos.z);
            return { id: "e1", typeId: type };
          },
        }),
        getAllPlayers: () => [
          {
            id: "id1",
            name: "Alex",
            sendMessage: (s: string) => calls.push(s),
            runCommand: (s: string) => calls.push(s),
          },
        ],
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
    const mocked = source.replace(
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
      assert.ok(callback);
      callback();
      callback();
      assert.deepEqual(calls, [
        "Alex:1",
        "say id1",
        "total=1",
        "native=1",
        "the_end:minecraft:pig:1,2,3",
        "e1:minecraft:pig",
        "Alex:2",
        "say id1",
        "total=2",
        "native=2",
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
    assert.equal(JSON.parse(readFileSync(join(dir, "rimeweave.json"), "utf8")).javaEngine, "v8");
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
