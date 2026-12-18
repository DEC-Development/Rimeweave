import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";

test("profile measures project callback timings and counts bridge calls", () => {
  const root = mkdtempSync(join(tmpdir(), "rimeweave-profile-"));
  try {
    mkdirSync(join(root, "src"));
    writeFileSync(
      join(root, "rimeweave.json"),
      JSON.stringify({
        id: "profile_test",
        name: "Profile",
        version: "1.0.0",
        entry: "src/main.mts",
        targets: ["bedrock"],
        mode: "runtime",
      }),
    );
    writeFileSync(
      join(root, "src/main.mts"),
      `import {world,system} from '@dec-development/rimeweave/runtime';
console.log("project startup log");
let count=0;
system.runInterval(()=>{ console.log("callback log"); count++; const p=world.getPlayers()[0]; p.sendMessage('count '+count); world.sendMessage('ok'); p.runCommand('say hi'); },2);`,
    );
    const output = execFileSync(
      process.execPath,
      [resolve("lib/cli.mts"), "profile", "10", "-p", root],
      { encoding: "utf8" },
    );
    const result = JSON.parse(output);
    assert.equal(result.callbacks, 5);
    assert.deepEqual(
      result.callbackSamples.map((s: { tick: number }) => s.tick),
      [2, 4, 6, 8, 10],
    );
    assert.deepEqual(result.apiCalls, {
      getPlayers: 5,
      worldMessage: 5,
      playerMessage: 5,
      command: 5,
    });
    assert.ok(result.totalCallbackMs >= 0);
    assert.ok(result.p95CallbackMs <= result.maxCallbackMs);
    const empty = JSON.parse(
      execFileSync(process.execPath, [resolve("lib/cli.mts"), "profile", "1", "-p", root], {
        encoding: "utf8",
      }),
    );
    assert.equal(empty.callbacks, 0);
    assert.deepEqual(empty.callbackSamples, []);
    const many = JSON.parse(
      execFileSync(process.execPath, [resolve("lib/cli.mts"), "profile", "500", "-p", root], {
        encoding: "utf8",
      }),
    );
    assert.equal(many.callbacks, 250);
    assert.equal(many.callbackSamples.length, 100);
    assert.equal(many.callbackSamples[0].callback, 1);
    assert.equal(many.callbackSamples.at(-1).callback, 250);
    for (let i = 0; i < many.callbackSamples.length; i++) {
      const sample = many.callbackSamples[i];
      assert.equal(sample.tick, sample.callback * 2);
      assert.ok(sample.durationMs >= 0);
      if (i) assert.ok(sample.callback > many.callbackSamples[i - 1].callback);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
