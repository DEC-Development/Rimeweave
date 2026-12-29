import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { createServer } from "node:net";
import { join } from "node:path";
import { build } from "../lib/build/build.mts";
import { config } from "../lib/project/config.mts";
import { prepareBedrockDebug, runBedrockDebug } from "../lib/dev/bedrock/session.mts";

test("Bedrock dedicated debug creates a project-owned server and maps source", async () => {
  const dir = mkdtempSync(join(tmpdir(), "rime-bedrock-"));
  try {
    const project = join(dir, "project"),
      template = join(dir, "template");
    mkdirSync(join(project, "src"), { recursive: true });
    mkdirSync(join(template, "worlds", "personal"), { recursive: true });
    mkdirSync(join(template, "behavior_packs", "vanilla"), { recursive: true });
    mkdirSync(join(template, "behavior_packs", "private"), { recursive: true });
    writeFileSync(join(template, "behavior_packs", "vanilla", "base.json"), "base");
    writeFileSync(join(template, "behavior_packs", "private", "data.json"), "private");
    writeFileSync(join(template, "bedrock_server.exe"), "stub");
    writeFileSync(
      join(template, "server.properties"),
      "level-name=Personal\nscript-debugger-passcode=secret\n",
    );
    writeFileSync(join(template, "allowlist.json"), "private");
    writeFileSync(join(template, "runtime.dll"), "required");
    writeFileSync(join(template, "worlds", "personal", "secret"), "preserve");
    writeFileSync(
      join(project, "rimeweave.json"),
      JSON.stringify({
        mode: "runtime",
        id: "sample",
        name: "sample",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["bedrock"],
      }),
    );
    writeFileSync(
      join(project, "src", "main.mts"),
      'import { system } from "@dec-development/rimeweave/runtime";\nsystem.runInterval(() => {}, 10);',
    );
    await build(project, "bedrock", false);
    const result = prepareBedrockDebug(
      config(project),
      join(template, "bedrock_server.exe"),
      19144,
    );
    assert.match(
      readFileSync(join(result.server, "server.properties"), "utf8"),
      /level-name=RimeweaveDebug/,
    );
    assert.doesNotMatch(readFileSync(join(result.server, "server.properties"), "utf8"), /secret/);
    assert.equal(readFileSync(join(result.server, "runtime.dll"), "utf8"), "required");
    assert.deepEqual(JSON.parse(readFileSync(join(result.server, "allowlist.json"), "utf8")), []);
    assert.equal(
      readFileSync(join(result.server, "behavior_packs", "vanilla", "base.json"), "utf8"),
      "base",
    );
    assert.equal(existsSync(join(result.server, "behavior_packs", "private")), false);
    assert.match(
      readFileSync(join(result.server, "server.properties"), "utf8"),
      /script-debugger-auto-attach-timeout=120/,
    );
    const packs = JSON.parse(
      readFileSync(
        join(result.server, "worlds", "RimeweaveDebug", "world_behavior_packs.json"),
        "utf8",
      ),
    );
    assert.equal(packs.length, 1);
    const sm = JSON.parse(readFileSync(join(result.debug, "scripts", "main.js.map"), "utf8"));
    assert.ok(sm.sources.some((p: string) => p.endsWith("src/main.mts")));
    const first = readdirSync(join(result.server, "behavior_packs")).find(p => p.startsWith("sample_"))!;
    writeFileSync(join(project, "src", "main.mts"), 'import { system } from "@dec-development/rimeweave/runtime";\nsystem.runInterval(() => { console.log("changed"); }, 10);');
    await build(project, "bedrock", false);
    prepareBedrockDebug(config(project), join(template, "bedrock_server.exe"));
    const live = readdirSync(join(result.server, "behavior_packs")).filter(p => p.startsWith("sample_"));
    assert.equal(live.length, 1);
    assert.notEqual(live[0], first);
    assert.ok(existsSync(join(result.server, ".rimeweave-retired-packs", "behavior_packs", first, "manifest.json")));
    assert.match(readFileSync(join(result.server, "behavior_packs", live[0], "scripts", "main.js"), "utf8"), /changed/);
    assert.equal(readFileSync(join(template, "worlds", "personal", "secret"), "utf8"), "preserve");
    const occupied = createServer();
    await new Promise<void>((ok) => occupied.listen(0, "127.0.0.1", ok));
    const address = occupied.address();
    if (!address || typeof address === "string") throw Error("No TCP address");
    try {
      await assert.rejects(
        runBedrockDebug(config(project), join(template, "bedrock_server.exe"), address.port),
        /already in use/,
      );
    } finally {
      await new Promise<void>((ok, fail) =>
        occupied.close((error) => (error ? fail(error) : ok())),
      );
    }
    assert.throws(
      () =>
        prepareBedrockDebug(
          { ...config(project), id: "other" },
          join(template, "bedrock_server.exe"),
        ),
      /different project/,
    );
    const previousWorld = join(result.server, "worlds", "RimeweaveDebug", "preserved.dat");
    writeFileSync(previousWorld, "old test world");
    writeFileSync(join(template, "bedrock_server.exe"), "updated version");
    const updated = prepareBedrockDebug(config(project), join(template, "bedrock_server.exe"));
    assert.notEqual(updated.server, result.server);
    assert.equal(readFileSync(previousWorld, "utf8"), "old test world");
    assert.equal(
      prepareBedrockDebug(config(project), join(template, "bedrock_server.exe")).server,
      updated.server,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
