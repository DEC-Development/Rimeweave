import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";

const result = await build({
  entryPoints: ["tools/vscode/build-before-debug.mts"],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  write: false,
  logLevel: "silent",
});
const require = createRequire(import.meta.url);

test("sidebar build uses selected project cwd and starts debug only after success", async () => {
  let listener: (event: any) => void = () => {};
  let executed: any;
  let shown = 0;
  let disposed = 0;
  class Task {
    group: unknown;
    constructor(
      definition: object,
      scope: unknown,
      name: unknown,
      source: unknown,
      execution: unknown,
      matchers: unknown,
    ) {
      Object.assign(this, { definition, scope, name, source, execution, matchers });
    }
  }
  class ProcessExecution {
    constructor(command: string, args: string[], options: object) {
      Object.assign(this, { command, args, options });
    }
  }
  const vscode = {
    Task,
    ProcessExecution,
    TaskGroup: { Build: {} },
    TaskScope: { Workspace: 1 },
    tasks: {
      onDidEndTaskProcess(fn: typeof listener) {
        listener = fn;
        return {
          dispose() {
            disposed++;
          },
        };
      },
      executeTask(task: unknown) {
        executed = task;
        return Promise.resolve({});
      },
    },
    window: {
      showErrorMessage() {
        shown++;
        return Promise.resolve();
      },
    },
  };
  const module = {
    exports: {} as {
      buildBeforeDebug: (folder: unknown, cwd: string, program: string) => Promise<boolean>;
    },
  };
  new Function("require", "module", "exports", result.outputFiles[0].text)(
    (name: string) => (name === "vscode" ? vscode : require(name)),
    module,
    module.exports,
  );
  const folder = { name: "Project" };
  const success = module.exports.buildBeforeDebug(folder, "D:/work/my project", "D:/sdk/cli.mts");
  assert.equal(executed.scope, folder);
  assert.equal(executed.execution.options.cwd, "D:/work/my project");
  assert.deepEqual(executed.execution.args, ["D:/sdk/cli.mts", "build"]);
  listener({ execution: { task: { definition: { id: "other" } } }, exitCode: 0 });
  listener({ execution: { task: executed }, exitCode: 0 });
  assert.equal(await success, true);
  const failure = module.exports.buildBeforeDebug(folder, "D:/work/my project", "D:/sdk/cli.mts");
  listener({ execution: { task: executed }, exitCode: 1 });
  assert.equal(await failure, false);
  assert.equal(shown, 1);
  assert.equal(disposed, 2);
});
