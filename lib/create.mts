import { basename, join, relative, resolve } from "node:path";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { targets } from "./compiler.mts";

export function create(dir: string, explicitId?: string, rules = false) {
  const framework = resolve(import.meta.dirname, "..");
  const name = basename(dir);
  const id =
    explicitId ??
    name
      .replace(/([a-z])([A-Z])/g, "$1_$2")
      .toLowerCase()
      .replace(/[- ]+/g, "_");
  if (!/^[a-z][a-z0-9_]{1,63}$/.test(id))
    throw Error("Supply --id my_mod (2–64 lowercase letters, digits, underscores)");
  mkdirSync(dir);
  mkdirSync(join(dir, "src"));
  mkdirSync(join(dir, "native"));
  mkdirSync(join(dir, ".vscode"));
  const json = (file: string, data: object) =>
    writeFileSync(join(dir, file), JSON.stringify(data, null, 2) + "\n");
  for (const file of ["tsconfig.json", "rimeweave.schema.json"])
    copyFileSync(join(framework, "example", file), join(dir, file));
  json("rimeweave.json", {
    $schema: "./rimeweave.schema.json",
    id,
    name,
    version: "0.1.0",
    entry: "src/main.mts",
    targets: rules ? targets : ["fabric", "neoforge", "bedrock"],
    mode: rules ? "rules" : "runtime",
  });
  const path = relative(dir, framework).replaceAll("\\", "/");
  json("package.json", {
    name: id,
    private: true,
    type: "module",
    scripts: {
      build: "rimeweave build",
      dev: "rimeweave watch",
      check: "rimeweave check",
      preview: "rimeweave preview",
      debug: "node --inspect-brk ./node_modules/@dec-development/rimeweave/lib/cli.mts preview",
    },
    devDependencies: {
      "@dec-development/rimeweave": "file:" + path,
      ...(rules ? {} : { "@minecraft/server": "1.16.0" }),
    },
  });
  writeFileSync(
    join(dir, "src/main.mts"),
    rules
      ? `import { defineMod } from "@dec-development/rimeweave";
import { welcome } from "./welcome.mts";

export default defineMod(welcome);
`
      : `import { world, system } from "@dec-development/rimeweave/runtime";

let count = 0;
system.runInterval(() => {
  count++;
  for (const player of world.getPlayers()) player.sendMessage("Tick " + count);
}, 100);
`,
  );
  if (rules)
    writeFileSync(
      join(dir, "src/welcome.mts"),
      `import { defineFeature } from "@dec-development/rimeweave";

export const welcome = defineFeature(({ firstSeen }) => {
  firstSeen(player => player.message(${JSON.stringify("Welcome to " + name + "!")}));
});
`,
    );
  json(".vscode/tasks.json", {
    version: "2.0.0",
    tasks: [
      {
        label: "Rimeweave: 构建项目",
        type: "process",
        command: "node",
        args: ["${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts", "build"],
        options: { cwd: "${workspaceFolder}" },
        group: { kind: "build", isDefault: true },
        problemMatcher: "$tsc",
      },
    ],
  });
  json(".vscode/launch.json", {
    version: "0.2.0",
    configurations: [
      {
        name: "Rimeweave: 模拟调试",
        type: "node",
        request: "launch",
        rimeweave: true,
        preLaunchTask: "Rimeweave: 构建项目",
        cwd: "${workspaceFolder}",
        program: "${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts",
        args: ["preview"],
      },
    ],
  });
  writeFileSync(join(dir, ".gitignore"), "node_modules/\ndist/\n.rimeweave/\n");
  console.log("Created " + dir + "\nRun npm install, then npm run dev in that directory.");
}
