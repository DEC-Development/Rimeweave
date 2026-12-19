import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createConnection, createServer } from "node:net";
import { createBedrockControl, stopBedrockDebug } from "../lib/dev/bedrock/control.mts";

test("only the matching project token can stop its server, and concurrent starts are rejected", async () => {
  const root = mkdtempSync(join(tmpdir(), "rime-control-"));
  let called = 0;
  const control = await createBedrockControl(root, async () => {
    called++;
  });
  try {
    const file = join(root, ".rimeweave/bedrock-debug/control.json");
    const descriptor = JSON.parse(readFileSync(file, "utf8"));
    await assert.rejects(
      createBedrockControl(root, async () => {}),
      /already running/,
    );
    const response = await new Promise<string>((ok, fail) => {
      const socket = createConnection({ host: "127.0.0.1", port: descriptor.port });
      let text = "";
      socket.on("connect", () =>
        socket.write(JSON.stringify({ token: "0".repeat(64), action: "stop" }) + "\n"),
      );
      socket.on("data", (chunk) => (text += chunk.toString()));
      socket.on("end", () => ok(text));
      socket.on("error", fail);
    });
    assert.equal(JSON.parse(response).ok, false);
    assert.equal(called, 0);
    assert.equal(await stopBedrockDebug(root), true);
    assert.equal(called, 1);
  } finally {
    await control.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("stale control metadata is removed without signalling any process", async () => {
  const root = mkdtempSync(join(tmpdir(), "rime-control-"));
  try {
    const listener = createServer();
    await new Promise<void>((ok) => listener.listen(0, "127.0.0.1", ok));
    const address = listener.address();
    if (!address || typeof address === "string") throw Error("No TCP address");
    const port = address.port;
    await new Promise<void>((ok) => listener.close(() => ok()));
    const dir = join(root, ".rimeweave", "bedrock-debug");
    mkdirSync(dir, { recursive: true });
    const filename = join(dir, "control.json");
    writeFileSync(
      filename,
      JSON.stringify({ version: 1, project: resolve(root), port, token: "a".repeat(64) }),
    );
    assert.equal(await stopBedrockDebug(root), false);
    assert.equal(existsSync(filename), false);
    assert.equal(await stopBedrockDebug(root), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("two simultaneous launches do not acquire the same project", async () => {
  const root = mkdtempSync(join(tmpdir(), "rime-control-"));
  try {
    const results = await Promise.allSettled([
      createBedrockControl(root, async () => {}),
      createBedrockControl(root, async () => {}),
    ]);
    const acquired = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");
    assert.equal(acquired.length, 1);
    assert.equal(rejected.length, 1);
    if (acquired[0].status === "fulfilled") await acquired[0].value.close();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
import { copyFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { zipSync, strToU8 } from "fflate";
import { runBedrockDebug } from "../lib/dev/bedrock/session.mts";

test("debug port timeout asks the server to stop and waits for its exit", { timeout: 30000 }, async () => {
  const root = mkdtempSync(join(tmpdir(), "rime-timeout-"));
  const oldOptions = process.env.NODE_OPTIONS;
  try {
    const template = join(root, "template"), project = join(root, "project"), dist = join(project, "dist");
    mkdirSync(template, { recursive: true }); mkdirSync(dist, { recursive: true });
    const executable = join(template, process.platform === "win32" ? "bedrock_server.exe" : "bedrock_server");
    copyFileSync(process.execPath, executable);
    const marker = join(root, "server-stopped");
    const preload = join(root, "fake.cjs");
    writeFileSync(preload, `const fs=require('node:fs');process.stdin.setEncoding('utf8');process.stdin.on('data',s=>{if(s.includes('stop'))setTimeout(()=>{fs.writeFileSync(${JSON.stringify(marker)},'stopped');process.exit(0)},150)});process.stdin.resume();`);
    process.env.NODE_OPTIONS = '--require="' + preload.replaceAll("\\", "/") + '"';
    const manifest = JSON.stringify({ header: {uuid:"af0b2e43-84ec-4a32-8eee-708132c11907", version:[1,0,0]} });
    writeFileSync(join(dist, "sample-1.0.0-bedrock.mcaddon"), zipSync({"sample_BP/manifest.json":strToU8(manifest)}));
    const listener = createServer(); await new Promise<void>(ok=>listener.listen(0, "127.0.0.1", ok));
    const address = listener.address(); if (!address || typeof address === "string") throw Error("No port");
    const port = address.port; await new Promise<void>(ok=>listener.close(()=>ok()));
    await assert.rejects(runBedrockDebug({root:project,id:"sample",name:"Sample",version:"1.0.0",entry:join(project,"main.mts"),targets:["bedrock"]}, executable, port, {startupTimeoutMs:100}), /did not open port/);
    assert.equal(readFileSync(marker,"utf8"), "stopped");
    assert.equal(existsSync(join(project, ".rimeweave/bedrock-debug/control.json")), false);
  } finally {
    if (oldOptions === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = oldOptions;
    rmSync(root, {recursive:true,force:true});
  }
});

test(
  "fake executable starts, reports ready and stops through its authenticated control channel",
  { timeout: 30000 },
  async () => {
    const root = mkdtempSync(join(tmpdir(), "rime-e2e-"));
    let runner: ReturnType<typeof spawn> | undefined;
    try {
      const template = join(root, "template"),
        project = join(root, "project"),
        dist = join(project, "dist");
      mkdirSync(template, { recursive: true });
      mkdirSync(dist, { recursive: true });
      const program = join(
        template,
        process.platform === "win32" ? "bedrock_server.exe" : "bedrock_server",
      );
      copyFileSync(process.execPath, program);
      mkdirSync(join(template, "behavior_packs", "server_library"), { recursive: true });
      writeFileSync(join(template, "behavior_packs", "server_library", "manifest.json"), "{}");
      const preload = join(root, "fake-server.cjs");
      writeFileSync(
        preload,
        `const net=require('node:net');const server=net.createServer();server.listen(Number(process.env.RIMEWEAVE_FAKE_PORT),'127.0.0.1');process.stdin.setEncoding('utf8');process.stdin.on('data',data=>{if(data.includes('stop'))server.close(()=>process.exit(0))});process.stdin.resume();`,
      );
      const listener = createServer();
      await new Promise<void>((ok) => listener.listen(0, "127.0.0.1", ok));
      const address = listener.address();
      if (!address || typeof address === "string") throw Error("No port");
      const port = address.port;
      await new Promise<void>((ok) => listener.close(() => ok()));
      const manifest = JSON.stringify({
        header: { uuid: "af0b2e43-84ec-4a32-8eee-708132c11907", version: [1, 0, 0] },
        dependencies: [{ module_name: "@minecraft/server", version: "1.16.0" }],
      });
      writeFileSync(
        join(dist, "sample-1.0.0-bedrock.mcaddon"),
        zipSync({
          "sample_BP/manifest.json": strToU8(manifest),
          "sample_BP/scripts/main.js": strToU8("// fake"),
        }),
      );
      const debugModule = new URL("../lib/dev/bedrock/session.mts", import.meta.url).href;
      const script = `import {runBedrockDebug} from ${JSON.stringify(debugModule)};process.env.NODE_OPTIONS=${JSON.stringify('--require="' + preload.replaceAll("\\", "/") + '"')};process.env.RIMEWEAVE_FAKE_PORT=${JSON.stringify(String(port))};await runBedrockDebug(${JSON.stringify({ root: project, id: "sample", name: "Sample", version: "1.0.0", entry: join(project, "main.mts"), targets: ["bedrock"] })},${JSON.stringify(program)},${port});`;
      runner = spawn(process.execPath, ["--input-type=module", "-e", script], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      const child = runner;
      let output = "";
      child.stdout!.on("data", (s) => (output += s));
      child.stderr!.on("data", (s) => (output += s));
      await new Promise<void>((ok, fail) => {
        const timer = setInterval(() => {
          if (output.includes("RIMEWEAVE_BEDROCK_DEBUG_READY")) {
            clearInterval(timer);
            clearTimeout(deadline);
            ok();
          } else if (child.exitCode !== null) {
            clearInterval(timer);
            clearTimeout(deadline);
            fail(Error(output));
          }
        }, 20);
        const deadline = setTimeout(() => {
          clearInterval(timer);
          fail(Error("Fake server did not become ready: " + output));
        }, 15000);
      });
      const exit = new Promise<number | null>((ok) => child.once("exit", (code) => ok(code)));
      const debugDirectory = join(project, ".rimeweave/bedrock-debug");
      const serverDirectory = join(debugDirectory, readdirSync(debugDirectory).find(name => name.startsWith("server-"))!);
      assert.ok(existsSync(join(serverDirectory, "behavior_packs/server_library/manifest.json")));
      assert.deepEqual(JSON.parse(readFileSync(join(serverDirectory, "config/default/permissions.json"), "utf8")).allowed_modules, ["@minecraft/server"]);
      assert.equal(await stopBedrockDebug(project), true);
      assert.equal(await exit, 0);
      assert.equal(existsSync(join(project, ".rimeweave/bedrock-debug/control.json")), false);
    } finally {
      if (runner && runner.exitCode === null) {
        try {
          await stopBedrockDebug(join(root, "project"));
        } catch {}
        if (runner.exitCode === null) runner.kill();
      }
      rmSync(root, { recursive: true, force: true });
    }
  },
);
