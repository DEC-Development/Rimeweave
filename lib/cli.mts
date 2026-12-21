#!/usr/bin/env node
import { DesignError, designInput } from "./compiler/design/input.mts";
import { plan } from "./compiler/design/memory.mts";
import { isDesign, withDesign } from "./compiler/design/compile.mts";
import { agentChoice, availableAgents } from "./project/agents.mts";
import { parseArgs } from "node:util";
import { resolve, join } from "node:path";
import { create } from "./project/create.mts";
import { spawnSync } from "node:child_process";
import { worldPreview } from "./compiler/world-preview.mts";
import { watch } from "chokidar";
import { build } from "./build/build.mts";
import { startHudPreview } from "./dev/ui/preview.mts";
import { previewRuntime, prepareRuntimePreview } from "./dev/preview/runtime.mts";
import { benchmarkQuickJS } from "./dev/benchmark/quickjs.mts";
import { benchmarkEngines } from "./dev/benchmark/engines.mts";
import { runBedrockDebug } from "./dev/bedrock/session.mts";
import { stopBedrockDebug } from "./dev/bedrock/control.mts";
import { runJavaDebug } from "./dev/java/session.mts";
import { stopJavaDebug } from "./dev/java/control.mts";
import { preview } from "./dev/preview/rules.mts";
import { lower } from "./compiler/rules/commands.mts";
import { compile, prepareRules } from "./compiler/rules/compile.mts";
import { config } from "./project/config.mts";
import { check } from "./project/check.mts";

process.setSourceMapsEnabled(true);
function report(error: unknown) {
  if (error instanceof DesignError) return console.error(error.message);
  console.error(error instanceof Error ? error.stack : String(error));
}
async function dev(root: string, target?: string, minecraft?: string, wiki?: boolean) {
  let busy = false,
    pending = false;
  let timer: NodeJS.Timeout;
  async function rebuild() {
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    do {
      pending = false;
      try {
        await build(root, target, false, { minecraft, wiki });
      } catch (e) {
        report(e);
      }
    } while (pending);
    busy = false;
  }
  const watcher = watch(
    ["src", "design", "assets", "native", "compilers", "rimeweave.json", "tsconfig.json",
      ...(config(root, target === "wiki" ? undefined : target).compilerModules ?? []).filter(path => path.startsWith(".") || path.includes(":"))].map((p) => resolve(root, p)),
    { ignoreInitial: true },
  );
  watcher.on("all", () => {
    clearTimeout(timer);
    timer = setTimeout(rebuild, 90);
  });
  watcher.on("error", report);
  watcher.once("ready", () => {
    console.log("Watching " + root);
    void rebuild();
  });
}
async function main() {
  const {
    positionals: [cmd, arg, ...extra],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      id: { type: "string" },
      seed: { type: "string" },
      rules: { type: "boolean" },
      design: { type: "boolean" },
      stdin: { type: "boolean" },
      incremental: { type:"boolean" },
      revision: { type:"string" },
      force: { type: "boolean" },
      wiki: { type: "boolean" },
      agent: { type: "string" },
      project: { type: "string", short: "p" },
      server: { type: "string" },
      port: { type: "string" },
      "game-root": { type: "string" },
      "game-version": { type: "string" },
      "vanilla-assets": { type: "string" },
      minecraft: { type: "string" },
      "fabric-api": { type: "string" },
      world: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const root = resolve(values.project ?? ".");
  if (values.help || !cmd)
    return console.log(
      "rimeweave create <dir> [--id mod_id] [--design | --rules] | agents | lsp | design-request [--incremental] | generate [--force | --stdin [--revision <id>]] | doctor | check | preview [ticks] | world-preview [dimension] [--seed <text>] | hud-preview [--port 0] | profile [ticks] | benchmark [ticks] | benchmark-engines [ticks] | build [target|wiki] [--wiki] [--minecraft <range>] | watch [target] [--minecraft <range>] | bedrock-dev | levilamina-dev --server <executable> [--port 19144] | java-dev <fabric|neoforge|forge> --game-root <path> --game-version <profile> [--fabric-api <jar>]\n  -p, --project <directory>    --agent auto|codex|claude",
    );
  if (extra.length) throw Error("Unexpected arguments");
  if (values.agent) process.env.RIMEWEAVE_AGENT = agentChoice(values.agent);
  switch (cmd) {
    case "lsp":
      return (await import("./design-server.mts")).listen();
    case "agents":
      return console.log(JSON.stringify(availableAgents()));
    case "design-request":
    case "generate": {
      const c = config(root);
      if (!isDesign(c)) throw Error("请将运行时项目的 entry 设为 design。");
      if (cmd === "design-request") {
        const input = designInput(c);
        if (!values.incremental) return console.log(input.prompt);
        const { revision, prompt, reused } = plan(input, resolve(root, ".rimeweave", "design"));
        return console.log(JSON.stringify({ revision, reused, total: input.statements.length, prompt }));
      }
      if (values.revision && !values.stdin) throw Error("--revision 需要 --stdin");
      const response = values.stdin
        ? await import("node:stream/consumers").then((m) => m.text(process.stdin))
        : undefined;
      return withDesign(c, async () => {}, {
        force: values.force,
        response,
        revision: values.revision,
      });
    }
    case "world-preview":
      return console.log(await worldPreview(config(root),arg,values.seed));
    case "create":
      if (!arg) throw Error("Missing directory");
      return create(resolve(arg), values.id, values.rules, values.design);
    case "bedrock-dev":
    case "levilamina-dev": {
      if (!values.server) throw Error("Set --server to the Bedrock Dedicated Server executable");
      const target=cmd==="levilamina-dev"?"levilamina":"bedrock";
      const c = config(root, target);
      if (c.mode !== "runtime") throw Error("Game debugging requires runtime mode");
      const outputs=await build(root,target);
      if(outputs.length!==1)throw Error("Select one Minecraft version for debugging");
      await runBedrockDebug(c, values.server, Number(values.port ?? 19144),{artifact:outputs[0]});
      return;
    }
    case "bedrock-stop":
    case "levilamina-stop":
      await stopBedrockDebug(root,cmd==="levilamina-stop"?"levilamina":"bedrock");
      return;
    case "java-stop":
      if (arg !== "fabric" && arg !== "neoforge" && arg !== "forge") throw Error("Choose fabric, neoforge or forge");
      await stopJavaDebug(root, arg);
      return;
    case "java-dev": {
      if (arg !== "fabric" && arg !== "neoforge" && arg !== "forge") throw Error("Choose fabric, neoforge or forge");
      if (!values["game-root"] || !values["game-version"])
        throw Error("Set --game-root and --game-version to an installed Minecraft 1.21.1 profile");
      const game = await runJavaDebug(config(root, arg), arg, {
        minecraftRoot: values["game-root"],
        versionId: values["game-version"],
        fabricApiJar: values["fabric-api"],
        world: values.world,
        inspectorPort: Number(values.port ?? 9229),
      });
      game.child.stdout?.on("data", (chunk) => process.stdout.write(chunk));
      game.child.stderr?.on("data", (chunk) => process.stderr.write(chunk));
      console.log("RIMEWEAVE_JAVA_DEBUG_READY");
      await new Promise<void>((ok, fail) => {
        game.child.once("error", fail);
        game.child.once("exit", (code, signal) =>
          code === 0 || signal ? ok() : fail(Error("Minecraft exited: " + code)),
        );
      });
      return;
    }
    case "prepare-debug": {
      if (!process.env.RIMEWEAVE_DEBUG_SESSION) throw Error("Missing debug session");
      const c = config(root);
      await withDesign(c, async project => {await (project.mode === "runtime" ? prepareRuntimePreview(project) : prepareRules(project));});
      return;
    }
    case "hud-preview": {
      const preview=await startHudPreview(root,Number(values.port??0),values["vanilla-assets"]);
      console.log("RIMEWEAVE_HUD_PREVIEW "+preview.url);
      process.once("SIGINT",()=>void preview.close());
      process.once("SIGTERM",()=>void preview.close());
      return;
    }
    case "benchmark":
      return benchmarkQuickJS(config(root), Number(arg ?? 100));
    case "benchmark-engines":
      return benchmarkEngines(config(root), Number(arg ?? 200));
    case "preview":
    case "profile":
    case "check": {
      const c = config(root);
      if (cmd === "check" && !isDesign(c)) check(root);
      if (c.mode === "runtime") return withDesign(c, async c => {
        if (cmd === "profile") {
          await previewRuntime(c, Number(arg ?? 10000), true);
          return;
        }
        if (cmd === "preview") {
          await previewRuntime(c, Number(arg ?? 200));
          return;
        }
        console.log("Type checking passed");
      });
      if (cmd === "profile") throw Error("Profile requires runtime mode");
      const ir = await compile(c);
      for (const target of c.targets) lower(c.id, ir, target);
      if (cmd === "preview") console.log(preview(ir, Number(arg ?? 200)).join("\n"));
      else console.log("Checked " + ir.rules.length + " rules");
      return;
    }
    case "doctor":
      console.log("node " + process.version);
      for (const [tool, flag] of [
        ["javac", "-version"],
        ["curl", "--version"],
      ]) {
        const result = spawnSync(tool, [flag], { encoding: "utf8" });
        console.log(
          result.status === 0 ? (result.stdout || result.stderr).split("\n")[0] : tool + " missing",
        );
        if (
          result.status !== 0 ||
          (tool === "javac" && !/^javac (?:2[1-9]|[3-9]\d)\b/.test(result.stdout + result.stderr))
        )
          process.exitCode = 1;
      }
      return;
    case "build":
      await build(root, arg, true, { minecraft: values.minecraft, wiki: values.wiki });
      return;
    case "watch":
      return dev(root, arg, values.minecraft, values.wiki);
    default:
      throw Error("Unknown command: " + cmd);
  }
}
main().catch((e) => {
  report(e);
  process.exitCode = 1;
});
