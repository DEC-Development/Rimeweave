import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { zipSync, strToU8 } from "fflate";
import { java } from "../../platforms/java/pack.mts";
import { bundleJavaRuntime } from "../../platforms/java/script.mts";
import { javaV8Runtime } from "../../platforms/java/v8.mts";
import { javaStatusResources } from "../../platforms/java/status.mts";
import { loadEntities } from "../../compiler/entities/registry.mts";
import { loadJavaParticles } from "../../compiler/particles/assets.mts";
import { loadParticleDefinitions } from "../../compiler/particles/registry.mts";
import { validateContent } from "../../compiler/content.mts";
import { validateHuds } from "../../compiler/ui/validate.mts";
import { discoverDeclarations } from "../../compiler/declarations.mts";
import { applyFabricEntities } from "../../platforms/fabric/entities.mts";
import { applyNeoForgeEntities } from "../../platforms/neoforge/entities.mts";
import { resources } from "../../build/resources.mts";
import { check } from "../../project/check.mts";
import { isDesign, withDesign } from "../../compiler/design/compile.mts";
import { startV8DebugBridge } from "../inspector/v8.mts";
import { createJavaControl } from "./control.mts";
import { launchJavaGame } from "./launcher.mts";
import type { Config } from "../../project/types.mts";

export type JavaDevOptions = {
  minecraftRoot: string;
  versionId: string;
  fabricApiJar?: string;
  world?: string;
  javaExecutable?: string;
  inspectorPort?: number;
};
/** Build a debug-only V8 mod, start a loopback inspector, and launch an installed 1.21.1 client. */
export async function runJavaDebug(
  c: Config,
  target: "fabric" | "neoforge",
  options: JavaDevOptions,
) {
  if (c.mode !== "runtime") throw Error("Java game debugging requires runtime mode");
  if (!isDesign(c)) check(c.root);
  return withDesign(c, project => launchDebug(project,target,options));
}

async function launchDebug(c: Config, target: "fabric" | "neoforge", options: JavaDevOptions) {
  const declarations = await discoverDeclarations(c);
  const content = validateContent(c,declarations);
  const huds=validateHuds(c,declarations.huds);
  const entities = await loadEntities(c, declarations.entities);
  const particles = loadJavaParticles(c, await loadParticleDefinitions(c, declarations.particles));
  let game: ReturnType<typeof launchJavaGame> | undefined;
  let bridge: Awaited<ReturnType<typeof startV8DebugBridge>> | undefined;
  let stopped = false;
  const stopChild = async () => {
    stopped = true;
    if (bridge) await bridge.close();
  };
  let control: Awaited<ReturnType<typeof createJavaControl>>;
  control = await createJavaControl(c.root, target, stopChild);
  try {
    bridge = await startV8DebugBridge({ httpPort: options.inspectorPort ?? 9229 });
    if (stopped) throw Error("Java debug cancelled");
    const dir = join(c.root, ".rimeweave", "java-debug", target);
    mkdirSync(dir, { recursive: true });
    const debugFile = join(dir, "rimeweave-bundle.js");
    const compiled = await bundleJavaRuntime(c, entities.map(entity => entity.id),content);
    const pattern = /\/\/# sourceMappingURL=data:application\/json;base64,([^\s]+)/;
    const match = compiled.match(pattern);
    if (!match) throw Error("Debug source map missing");
    const map = JSON.parse(Buffer.from(match[1], "base64").toString("utf8"));
    map.sources = map.sources.map((s: string) =>
    s.startsWith("rimeweave-") ? s : pathToFileURL(resolve(process.cwd(), s)).href,
    );
    const code = compiled.replace(
      pattern,
      "//# sourceMappingURL=data:application/json;base64," +
        Buffer.from(JSON.stringify(map)).toString("base64"),
    );
    const files = { ...java(c, { schema: 1, rules: [] }, target, true), ...javaV8Runtime(c, code) };
    if (target === "fabric") applyFabricEntities(c, entities, files, undefined, particles,content,!!huds.length);
    if (target === "neoforge") applyNeoForgeEntities(c, entities, files, true, particles,content,!!huds.length);
    javaStatusResources(c,content,files);
    resources(c, target, files);
    const entries = Object.fromEntries(
      Object.entries(files).map(([k, v]) => [k, typeof v === "string" ? strToU8(v) : v]),
    );
    const jar = join(dir, c.id + "-debug.jar");
    writeFileSync(debugFile, code);
    writeFileSync(jar, zipSync(entries));
    if (stopped) throw Error("Java debug cancelled");
    game = launchJavaGame({
      target,
      minecraftRoot: options.minecraftRoot,
      versionId: options.versionId,
      projectRoot: c.root,
      modId: c.id,
      modJar: jar,
      debugPort: bridge.tcpPort,
      debugSource: pathToFileURL(debugFile).href,
      fabricApiJar: options.fabricApiJar,
      world: options.world,
      javaExecutable: options.javaExecutable,
    });
    // The ownership lock remains alive until the actual client exits. Detaching a
    // debugger never kills the client or permits a second client to reuse its world.
    let finalized = false;
    const finalize = async () => {
      if (finalized) return;
      finalized = true;
      await stopChild();
      await control.close();
    };
    game.child.once("exit", () => void finalize());
    game.child.once("error", () => void finalize());
    return { ...game, bridge, debugFile, jar, close: stopChild };
  } catch (e) {
    await stopChild();
    await control.close();
    throw e;
  }
}
