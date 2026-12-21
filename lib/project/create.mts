import { basename, join, relative, resolve } from "node:path";
import { mkdirSync, copyFileSync, writeFileSync } from "node:fs";
import { targets } from "./config.mts";
import { frameworkRoot as framework } from "./paths.mts";

export function create(dir: string, explicitId?: string, rules = false, design = false) {
  if (rules && design) throw Error('请选择 --design 或 --rules 其中一种模式。');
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
  mkdirSync(join(dir, design ? "design" : "src"));
  mkdirSync(join(dir, "assets"));
  mkdirSync(join(dir, ".vscode"));
  const json = (file: string, data: object) =>
    writeFileSync(join(dir, file), JSON.stringify(data, null, 2) + "\n");
  for (const file of ["tsconfig.json", "rimeweave.schema.json"])
    copyFileSync(join(framework, "examples", "rules", file), join(dir, file));
  json("rimeweave.json", {
    $schema: "./rimeweave.schema.json",
    id,
    name,
    version: "0.1.0",
    entry: design ? "design" : "src/main.mts",
    targets: rules ? targets : ["fabric", "neoforge", "forge", "bedrock", "levilamina"],
    mode: rules ? "rules" : "runtime",
  });
  const path = relative(dir, framework).replaceAll("\\", "/");
  json("package.json", {
    name: id,
    private: true,
    type: "module",
    scripts: {
      build: "rimeweave build",
      wiki: "rimeweave build wiki",
      ...(design ? { generate: "rimeweave generate" } : {}),
      dev: "rimeweave watch",
      check: "rimeweave check",
      preview: "rimeweave preview",
    },
    devDependencies: {
      "@dec-development/rimeweave": "file:" + path,
      ...(rules ? {} : { "@minecraft/server": "1.16.0" }),
    },
  });
  if (design) {
    writeFileSync(join(dir, "design/station.md"), "# 雪原驿站\n\n## 风雪预警\n\n从脚本启动开始，每 100 tick 给每个在线玩家单独发送「{玩家名}，风雪将至！」。\n发送三轮后停止计时。即使没有玩家在线也算一轮。\n");
  } else writeFileSync(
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
      {
        label: "Rimeweave: 启动基岩版开发服务器",
        type: "process",
        command: "node",
        args: [
          "${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts",
          "bedrock-dev",
          "--server",
          "${command:rimeweave.bedrockServer}",
        ],
        options: { cwd: "${workspaceFolder}" },
        isBackground: true,
        problemMatcher: {
          owner: "rimeweave-bedrock",
          pattern: {
            regexp: "^(.*):(\\d+):(\\d+):\\s+(error|warning):\\s+(.*)$",
            file: 1,
            line: 2,
            column: 3,
            severity: 4,
            message: 5,
          },
          background: {
            activeOnStart: true,
            beginsPattern: ".",
            endsPattern: "^RIMEWEAVE_BEDROCK_DEBUG_READY$",
          },
        },
      },
      {
        label: "Rimeweave: 停止基岩版开发服务器",
        type: "process",
        command: "node",
        args: [
          "${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts",
          "bedrock-stop",
        ],
        options: { cwd: "${workspaceFolder}" },
        problemMatcher: [],
      },
      {
        label: "Rimeweave: 启动 LeviLamina 开发服务器",
        type: "process",
        command: "node",
        args: ["${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts", "levilamina-dev", "--server", "${command:rimeweave.levilaminaServer}"],
        options: { cwd: "${workspaceFolder}" },
        isBackground: true,
        problemMatcher: {
          owner: "rimeweave-levilamina",
          pattern: {regexp: "^(.*):(\\d+):(\\d+):\\s+(error|warning):\\s+(.*)$",file:1,line:2,column:3,severity:4,message:5},
          background: {activeOnStart:true,beginsPattern:".",endsPattern:"^RIMEWEAVE_LEVILAMINA_DEBUG_READY$"},
        },
      },
      {
        label: "Rimeweave: 停止 LeviLamina 开发服务器",
        type: "process",
        command: "node",
        args: ["${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts", "levilamina-stop"],
        options: { cwd: "${workspaceFolder}" },
        problemMatcher: [],
      },
      ...(["fabric", "neoforge", "forge"] as const).flatMap((target) => [
        {
          label: `Rimeweave: 启动 ${target} 游戏`,
          type: "process",
          command: "node",
          args: [
            "${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts",
            "java-dev",
            target,
            "--game-root",
            "${command:rimeweave.javaRoot}",
            "--game-version",
            `\${command:rimeweave.${target}Profile}`,
            ...(target === "fabric" ? ["--fabric-api", "${command:rimeweave.fabricApi}"] : []),
          ],
          options: { cwd: "${workspaceFolder}" },
          isBackground: true,
          problemMatcher: {
            owner: "rimeweave-java",
            pattern: {
              regexp: "^(.*):(\\d+):(\\d+):\\s+(error|warning):\\s+(.*)$",
              file: 1,
              line: 2,
              column: 3,
              severity: 4,
              message: 5,
            },
            background: {
              activeOnStart: true,
              beginsPattern: ".",
              endsPattern: "^RIMEWEAVE_JAVA_DEBUG_READY$",
            },
          },
        },
        {
          label: `Rimeweave: 停止 ${target} 调试`,
          type: "process",
          command: "node",
          args: [
            "${workspaceFolder}/node_modules/@dec-development/rimeweave/lib/cli.mts",
            "java-stop",
            target,
          ],
          options: { cwd: "${workspaceFolder}" },
          problemMatcher: [],
        },
      ]),
    ],
  });
  json(".vscode/launch.json", {
    version: "0.2.0",
    configurations: rules
      ? []
      : [
          {
            name: "Rimeweave: 基岩版游戏调试",
            type: "minecraft-js",
            request: "attach",
            mode: "connect",
              host: "127.0.0.1",
            port: 19144,
            preLaunchTask: "Rimeweave: 启动基岩版开发服务器",
            postDebugTask: "Rimeweave: 停止基岩版开发服务器",
            sourceMapRoot: "${workspaceFolder}/.rimeweave/bedrock-debug/scripts/",
            generatedSourceRoot: "${workspaceFolder}/.rimeweave/bedrock-debug/scripts/",
              localRoot: "${workspaceFolder}/.rimeweave/bedrock-debug/scripts/",
          },
          {
            name: "Rimeweave: LeviLamina 游戏调试",
            type: "minecraft-js",
            request: "attach",
            mode: "connect",
              host: "127.0.0.1",
            port: 19144,
            preLaunchTask: "Rimeweave: 启动 LeviLamina 开发服务器",
            postDebugTask: "Rimeweave: 停止 LeviLamina 开发服务器",
            sourceMapRoot: "${workspaceFolder}/.rimeweave/levilamina-debug/scripts/",
            generatedSourceRoot: "${workspaceFolder}/.rimeweave/levilamina-debug/scripts/",
              localRoot: "${workspaceFolder}/.rimeweave/levilamina-debug/scripts/",
          },
          ...(["fabric", "neoforge", "forge"] as const).map((target) => ({
            name: `Rimeweave: ${target} 游戏调试`,
            type: "pwa-node",
            request: "attach",
            address: "127.0.0.1",
            port: 9229,
            timeout: 300000,
            preLaunchTask: `Rimeweave: 启动 ${target} 游戏`,
            postDebugTask: `Rimeweave: 停止 ${target} 调试`,
            sourceMaps: true,
            localRoot: "${workspaceFolder}",
            outFiles: [`\${workspaceFolder}/.rimeweave/java-debug/${target}/*.js`],
          })),
        ],
  });
  writeFileSync(join(dir, ".gitignore"), "node_modules/\ndist/\n.rimeweave/\n");
  console.log("Created " + dir + "\nRun npm install, then npm run dev in that directory.");
}
