import test from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { defineMod } from "../sdk/index.mts";
import { lower } from "../lib/compiler/rules/commands.mts";

test("dialects, escaped messages, independent tag namespaces and grouped intervals", () => {
  const ir = defineMod(({ every }) => {
    every(5, (p) => p.message('a"b'));
    every(5, (p) =>
      p.whenTagged("seen", (x) => x.run({ java: "say java", bedrock: "say bedrock" }), false),
    );
  });
  for (const java of [true, false]) {
    const { files, timers } = lower("test", ir, java ? "fabric" : "bedrock");
    assert.equal(timers.length, 1);
    assert.match(files["every_5.mcfunction"], /tag=!test.user.seen/);
    assert.equal(files["condition_0.mcfunction"].trim(), java ? "say java" : "say bedrock");
    const json = JSON.parse(files["every_5.mcfunction"].split("\n")[0].slice("tellraw @s ".length));
    assert.equal((java ? json : json.rawtext[0]).text, 'a"b');
  }
});
test("reject invalid ticks and multiline commands", () => {
  assert.throws(
    () =>
      lower(
        "demo",
        defineMod((r) => r.every(0, (p) => p.message("bad"))),
        "fabric",
      ),
    /interval/,
  );
  assert.throws(
    () =>
      lower(
        "demo",
        defineMod((r) => r.firstSeen((p) => p.run("say ok\nkill @a"))),
        "bedrock",
      ),
    /single command/,
  );
});
test("six packages include entry points and executable functions", async () => {
  const paths = await build(resolve("examples/rules"), "all", false);
  assert.equal(paths.length, 6);
  for (const path of paths) {
    const files = unzipSync(readFileSync(path));
    const read = (key: string) => strFromU8(files[key]);
    if (path.endsWith(".jar")) {
      assert.equal(
        Buffer.from(files["rimeweave/mod_winter_demo/Entry.class"]).readUInt32BE(),
        0xcafebabe,
      );
      if (path.endsWith("-fabric.jar"))
        assert.equal(
          JSON.parse(read("fabric.mod.json")).entrypoints.main[0],
          "rimeweave.mod_winter_demo.Entry",
        );
      else assert.match(read(path.endsWith("-forge.jar")?"META-INF/mods.toml":"META-INF/neoforge.mods.toml"), /modId="winter_demo"/);
      assert.match(read("data/minecraft/tags/function/tick.json"), /dispatch_first_seen/);
      assert.match(read("data/winter_demo/function/load.mcfunction"), /100t replace/);
      assert.match(read("data/winter_demo/function/first_seen.mcfunction"), /minecraft:snowball 3/);
    } else if (path.endsWith("-levilamina.zip")) {
      const manifest = JSON.parse(read("plugins/winter_demo/manifest.json"));
      assert.equal(manifest.type, "lse-nodejs");
      assert.match(read("plugins/winter_demo/main.js"), /mc.listen\("onTick"/);
      const companion = unzipSync(files["winter_demo.mcaddon"]);
      assert.match(strFromU8(companion["winter_demo_BP/functions/winter_demo/first_seen.mcfunction"]), /rawtext/);
    } else {
      const cn = path.endsWith(".zip");
      const bp = cn ? "behavior_pack/" : "winter_demo_BP/";
      const m = JSON.parse(read(bp + "manifest.json"));
      assert.equal(m.header.name, "冬之纪行诗 · 示例");
      assert.match(read(bp + "functions/winter_demo/first_seen.mcfunction"), /rawtext/);
      if (cn) {
        assert.match(read(bp + "rimeweave_winter_demo/modMain.py"), /RegisterSystem/);
        assert.match(read(bp + "rimeweave_winter_demo/server.py"), /SetCommand/);
      } else assert.match(read(bp + m.modules[1].entry), /system.runInterval/);
    }
  }
});
test(
  "watch rebuilds after a syntax error and preserves previous output",
  { timeout: 20000 },
  async () => {
    const root = mkdtempSync(resolve("test", "fixture-"));
    const entry = join(root, "src/main.mts");
    const artifact = join(root, "dist/winter_demo-1.0.0-bedrock.mcaddon");
    for (const f of ["src", "rimeweave.json", "tsconfig.json"])
      cpSync(resolve("examples/rules", f), join(root, f), { recursive: true });
    const child = spawn(process.execPath, ["lib/cli.mts", "watch", "bedrock", "-p", root]);
    let log = "";
    child.stdout.on("data", (chunk) => (log += chunk));
    child.stderr.on("data", (chunk) => (log += chunk));
    async function until(pattern: RegExp) {
      for (let i = 0; i < 100; i++) {
        if (pattern.test(log)) {
          log = "";
          return;
        }
        await sleep(50);
      }
      assert.fail(log);
    }
    try {
      await until(/Built 1/);
      const before = readFileSync(artifact);
      const src = readFileSync(entry, "utf8");
      writeFileSync(entry, "export default (");
      await until(/ERROR|Error/);
      assert.deepEqual(readFileSync(artifact), before);
      writeFileSync(entry, src.replace("snowball", "apple"));
      await until(/Built 1/);
      assert.match(
        strFromU8(
          unzipSync(readFileSync(artifact))[
            "winter_demo_BP/functions/winter_demo/first_seen.mcfunction"
          ],
        ),
        /minecraft:apple/,
      );
    } finally {
      if (child.exitCode === null)
        await new Promise<void>((done) => {
          child.once("exit", () => done());
          child.kill();
        });
      rmSync(root, { recursive: true, force: true });
    }
  },
);

import { preview } from "../lib/dev/preview/rules.mts";
test("preview runs firstSeen once and updates conditional tags", () => {
  const ir = defineMod(({ firstSeen, every }) => {
    firstSeen((p) => p.tag("ready"));
    every(3, (p) =>
      p.whenTagged("ready", (q) => {
        q.message("ok");
        q.tag("ready", false);
      }),
    );
  });
  assert.deepEqual(preview(ir, 10), ["[1] +ready", "[3] ok", "[3] -ready"]);
});
import { mkdirSync } from "node:fs";
import { resources } from "../lib/build/resources.mts";
import { config } from "../lib/project/config.mts";
test("native resources stay within their target and cannot replace generated files", () => {
  const root = mkdtempSync(resolve("test", "resources-"));
  try {
    const c = { ...config(resolve("examples/rules")), root };
    const dir = join(root, "native", "bedrock");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "icon.png"), Buffer.from([0, 255]));
    const files: Record<string, Uint8Array> = {};
    resources(c, "netease", files);
    assert.deepEqual(files, {});
    resources(c, "bedrock", files);
    assert.deepEqual(files["winter_demo_BP/icon.png"], Buffer.from([0, 255]));
    writeFileSync(join(dir, "manifest.json"), "{}");
    assert.throws(
      () => resources(c, "bedrock", { "winter_demo_BP/manifest.json": "x" }),
      /Duplicate resource/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
import { create } from "../lib/project/create.mts";
test("scaffolding generates an independent module and refuses to overwrite it", async () => {
  const root = mkdtempSync(resolve("test", "project-"));
  try {
    const dir = join(root, "SkyGarden");
    create(dir, undefined, true);
    assert.equal(config(dir).id, "sky_garden");
    const launch = JSON.parse(readFileSync(join(dir, ".vscode", "launch.json"), "utf8"));
    assert.deepEqual(launch.configurations, []);
    const tasks = JSON.parse(readFileSync(join(dir, ".vscode", "tasks.json"), "utf8"));
    assert.equal(tasks.tasks[0].type, "process");
    assert.deepEqual(tasks.tasks[0].args.slice(-1), ["build"]);
    execFileSync(
      process.execPath,
      [process.env.npm_execpath!, "install", "--offline", "--no-audit", "--no-fund"],
      { cwd: dir },
    );
    assert.throws(() => create(dir), /EEXIST/);
    const [out] = await build(dir, "bedrock", false);
    const files = unzipSync(readFileSync(out));
    assert.match(
      strFromU8(files["sky_garden_BP/functions/sky_garden/first_seen.mcfunction"]),
      /Welcome to SkyGarden!/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
