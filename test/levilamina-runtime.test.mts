import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";

test("LeviLamina plugin binds the real game API contract and returns native cancellation", async () => {
  const [artifact] = await build(resolve("examples/forge-levilamina"), "levilamina", false);
  const files = unzipSync(readFileSync(artifact));
  const prefix = "plugins/server_demo/";
  const manifest = JSON.parse(strFromU8(files[prefix + "manifest.json"]));
  assert.equal(manifest.type, "lse-nodejs");
  assert.equal(manifest.dependencies[0].name, "legacy-script-engine-nodejs");
  const listeners = new Map<string, (...args: any[]) => unknown>();
  const messages: string[] = [];
  const data = new Map<string, string>();
  let unload: () => void = () => {};
  let closed = false;
  const player = { uniqueId: "1", name: "Alex", tell: (message: string) => messages.push(message) };
  class Database {
    get(key: string) {
      return data.get(key) ?? null;
    }
    set(key: string, value: string) {
      data.set(key, value);
      return true;
    }
    delete(key: string) {
      return data.delete(key);
    }
    close() {
      closed = true;
    }
  }
  runInNewContext(
    strFromU8(files[prefix + "main.js"]),
    {
      mc: {
        listen(name: string, fn: (...args: any[]) => unknown) {
          assert.ok(!listeners.has(name));
          listeners.set(name, fn);
          return true;
        },
      getOnlinePlayers: () => [player],
      getPlayer: (id: string) => id === player.uniqueId ? player : null,
      getEntity: () => null,
        getAllEntities: () => [],
      },
      ll: {
        onUnload(fn: () => void) {
          unload = fn;
        },
      },
      KVDatabase: Database,
    },
    { filename: "main.js" },
  );
  listeners.get("onJoin")!(player);
  listeners.get("onJoin")!(player);
  assert.deepEqual(messages, ["Welcome back! Visit #1", "Welcome back! Visit #2"]);
  assert.equal(
    listeners.get("onDestroyBlock")!(player, {
      type: "minecraft:diamond_block",
      pos: { x: 0, y: 64, z: 0, dimid: 0 },
    }),
    false,
  );
  assert.equal(
    listeners.get("onDestroyBlock")!(player, {
      type: "minecraft:stone",
      pos: { x: 0, y: 64, z: 0, dimid: 0 },
    }),
    undefined,
  );
  for (let i = 0; i < 1200; i++) listeners.get("onTick")!();
  assert.equal(messages.at(-1), "Server players: 1");
  unload();
  assert.ok(closed);
  assert.ok(files["server_demo.mcaddon"]);
});
