// Exercise both shipped entry points against an installed, disposable design project.
import { readFileSync, writeFileSync, rmSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { execFileSync, spawnSync } from "node:child_process";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { unzipSync, strFromU8 } from "fflate";
import { apply } from "./dsh/dist/index.js";

const pkg = unzipSync(readFileSync("dist/rimeweave.toolpkg"));
const manifest = JSON.parse(strFromU8(pkg["manifest.json"]));
assert.deepEqual(manifest, JSON.parse(readFileSync("tools/operit/manifest.json", "utf8")));
const Tools = {
  Files: {
    write: (file, content) => writeFileSync(file, content),
    deleteFile: (path) => rmSync(path, { force: true }),
  },
  System: {
    terminal: {
      hiddenExec(command) {
        assert.match(command, /^node -e ".*"$/);
        const child = spawnSync(process.execPath, ["-e", command.slice(9, -1)], {
          encoding: "utf8",
        });
        return { output: child.stdout + child.stderr, exitCode: child.status };
      },
    },
  },
};
function load(path) {
  const module = { exports: {} };
  runInNewContext(strFromU8(pkg[path]), { module, exports: module.exports, Tools });
  return module.exports;
}
assert.equal(load(manifest.main).registerToolPkg(), true);
const operit = load(manifest.subpackages[0].entry).rimeweave;
let dsh;
apply({
  tools: {
    register(tool) {
      dsh = tool.execute;
    },
  },
});
const scratch = mkdtempSync(join(tmpdir(), "rimeweave-host-"));
const project = join(scratch, "SnowPost");
try {
  execFileSync(process.execPath, ["lib/cli.mts", "create", project, "--design"]);
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, "install", "--ignore-scripts", "--no-audit", "--no-fund"],
    { cwd: project },
  );
  const first = JSON.parse(await dsh({ project, action: "request" }));
  const { revision, pages } = first;
  assert.ok(pages > 1);
  const last = JSON.parse(
    await operit({ project, action: "request", revision, page: String(pages) }),
  );
  assert.match(last.prompt, /风雪将至/);
  const reply = JSON.stringify({
    overview: "风雪提醒",
    diagnostics: [],
    blocks: [
      {
        sources: [1, 2],
        summary: "每100 tick 提示玩家，三轮后停止",
        dependsOn: [],
        code: 'import {system,world} from "@dec-development/rimeweave/runtime";\nlet count=0;const id=system.runInterval(()=>{for(const p of world.getPlayers())p.sendMessage(p.name+"，风雪将至！");if(++count===3)system.clearRun(id);},100);',
      },
    ],
  });
  await operit({ project, action: "apply", revision, reply });
  assert.equal(JSON.parse(await dsh({ project, action: "request" })).prompt, "");
  assert.match(await operit({ project, action: "check" }), /Type checking passed/);
  assert.match(await dsh({ project, action: "build", target: "bedrock" }), /mcaddon/);
  await assert.rejects(operit({ project, action: "apply", revision, reply }), /过期/);
  console.log("DSH and Operit package entry points passed.");
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
