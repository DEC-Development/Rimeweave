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
import { build } from "../lib/build/build.mts";

test("Java runtime executes compiled TypeScript through loader events and native bridges", async () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-java-"));
  try {
    mkdirSync(join(root, "src"));
    const entry = join(root, "src", "main.mts");
    writeFileSync(
      entry,
      `import {world, system, entities} from "@dec-development/rimeweave/runtime";
entities.bind("mock:probe", () => ({ onEvent(event) {
  if(event!=="mock:go")throw Error("event routing");
  world.getPlayers()[0].runCommand("say entity event");
}}));
let count = 0;
const handle = system.runInterval(() => {
  count++;
  for (const player of world.getPlayers()) {
    player.sendMessage(player.name + ":" + count);
    if (count === 2) { const spawned=world.spawnEntity("mock:probe", {dimension:"end",x:1,y:2,z:3});
      if(spawned.id!=="00000000-0000-0000-0000-000000000001" || spawned.typeId!=="mock:probe") throw Error("spawn response");
      const queried=world.getEntities("mock:probe");
      if(queried.length!==1||queried[0].id!==spawned.id||spawned.state!=="idle")throw Error("entity query");
      spawned.triggerEvent("go");if(spawned.state!=="walking")throw Error("native state");
      player.runCommand("say ok"); system.clearRun(handle); }
  }
}, 1);`,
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
    const outputs = await build(root, undefined, false);
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        mode: "runtime",
        id: "mock_two",
        name: "Mock",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["fabric"],
      }),
    );
    const [secondJar] = await build(root, undefined, false);
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        mode: "runtime",
        javaEngine: "v8",
        id: "mock",
        name: "Mock",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["fabric", "neoforge"],
      }),
    );
    const v8Outputs = await build(root, undefined, false);
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        mode: "runtime",
        javaEngine: "v8",
        id: "mock_two",
        name: "Mock",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["fabric"],
      }),
    );
    const [secondV8Jar] = await build(root, undefined, false);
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
      const target = name === "AdapterSmoke" ? "fabric" : "neoforge";
      const jar = outputs.find((path) => path.endsWith("-" + target + ".jar"))!;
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
    const fabricJar = outputs.find((path) => path.endsWith("-fabric.jar"))!;
    const log4j = join(
      root,
      ".rimeweave/java-runtime/ff1a58a39df66d55534de744eb97225d4f7665482e73988a496681f5f2744938.jar",
    );
    const isolation = execFileSync(
      "java",
      ["-cp", [root, fabricJar, secondJar, log4j].join(delimiter), "dev.rimeweave.IsolationSmoke"],
      { encoding: "utf8" },
    );
    assert.match(isolation, /Two isolated Java runtimes passed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
