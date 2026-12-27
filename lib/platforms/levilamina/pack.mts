import { strToU8, zipSync } from "fflate";
import type { Config } from "../../project/types.mts";
import type { Declarations } from "../../compiler/declarations.mts";
import type { Program } from "../../../sdk/index.mts";
import type { CompiledArtifact } from "../../build/artifacts.mts";
import { validateContent } from "../../compiler/content.mts";
import { bundleNativeRuntime } from "../native-runtime.mts";
import { leviHost } from "./host.mts";
import { lower } from "../../compiler/rules/commands.mts";

export async function leviArtifact(
  c: Config,
  declarations: Declarations,
  ir: Program | undefined,
  companion: (
    config: Config,
    declarations: Declarations,
    rules: Program | undefined,
  ) => Promise<CompiledArtifact>,
): Promise<CompiledArtifact> {
  if (declarations.rendering && c.levilaminaRuntime === "node")
    throw Error("World rendering on LeviLamina requires the Script API runtime");
  const bedrock: Config = { ...c, targets: ["bedrock"] };
  const scriptApi = c.mode === "runtime" && c.levilaminaRuntime !== "node";
  const content = validateContent(bedrock, declarations);
  // Content resources use the Bedrock pack format; LSE runs the project code once.
  if (c.mode === "runtime" && !scriptApi) {
    for (const block of content.blocks)
      for (const hook of Object.keys(block.events ?? {}))
        if (!["beforeBreak", "beforeInteract"].includes(hook))
          throw Error("LeviLamina block callback unavailable: " + block.id + "." + hook);
    for (const item of content.items)
      for (const hook of Object.keys(item.events ?? {}))
        if (!["beforeUse", "beforeMine"].includes(hook))
          throw Error("LeviLamina item callback unavailable: " + item.id + "." + hook);
    if (
      content.projectiles?.some((p) => Object.keys(p.events ?? {}).length) ||
      content.items.some((i) => i.food?.effects?.length)
    )
      throw Error("LeviLamina projectile and food effect callbacks are unavailable");
    for (const e of declarations.entities) {
      if (e.client?.properties?.length) throw Error("LeviLamina Node host lacks viewer visuals: " + e.id);
      if (
        e.controller ||
        e.stateMachine ||
        e.parallelActions ||
        Object.values(e.events ?? {}).some((event) => event.run)
      )
        throw Error("LeviLamina entity controller and state callbacks unavailable: " + e.id);
    }
    if (
      declarations.huds.length ||
      declarations.playerAnimations?.length ||
      declarations.effects.length ||
      declarations.enchantments.length ||
      declarations.damageTypes.length
    )
      throw Error(
        "LeviLamina native HUD, player animations, effects, enchantments and damage types are not yet implemented",
      );
  }
  // BDS 1.21.120 has no custom dimension API. Only omit worlds for which the
  // author explicitly supplied a vanilla placement fallback. Others still fail.
  const fallback = new Set(declarations.worldgen?.structureSets.map(s => s.fallbackFor?.id));
  const legacy = declarations.dimensions?.filter(w => fallback.has(w.id)) ?? [];
  const note = legacy.length ? "Using vanilla structure placement on BDS 1.21.120 instead of custom dimensions " +
    legacy.map(w => c.id + ":" + w.id).join(", ") + ".\n" : "";
  if (note) {
    console.warn(note.trim());
    declarations = { ...declarations, dimensions: declarations.dimensions?.filter(w => !fallback.has(w.id)) };
  }
  const nativeDeclarations =
    c.mode === "runtime" && !scriptApi
      ? {
          ...declarations,
          blocks: declarations.blocks.map((b) => ({ ...b, events: undefined })),
          items: declarations.items.map((i) => ({ ...i, events: undefined })),
          projectiles: declarations.projectiles.map((p) => ({ ...p, events: undefined })),
          attributes: [],
          effects: [],
          enchantments: [],
          damageTypes: [],
        }
      : declarations;
  const program = ir ?? { schema: 1, rules: [] };
  const addon = await companion({ ...bedrock, mode: scriptApi ? "runtime" : "rules" }, nativeDeclarations, scriptApi ? undefined : program);

  let main: string;
  if (scriptApi) {
    // Script API owns all gameplay callbacks. LSE remains the native loader entry.
    main = `mc.listen("onServerStarted",()=>{logger.info(${JSON.stringify("Rimeweave " + c.id + ": gameplay uses the companion Script API pack")});});\n`;
  } else if (c.mode === "runtime") {
    main =
      leviHost(c) +
      "\n" +
      (await bundleNativeRuntime(
        c,
        declarations.entities.map((e) => e.id),
        content,
        "levilamina",
      ));
  } else {
    const { timers } = lower(c.id, program, "levilamina");
    main =
      "let tick=0; const timers=" +
      JSON.stringify(timers) +
      ';\nmc.listen("onTick",()=>{++tick;for(const {interval,fn} of timers)if(tick%interval===0)mc.runcmdEx("function "+fn);});\n';
  }
  const prefix = "plugins/" + c.id + "/";
  return {
    extension: "zip",
    files: {
      [prefix + "manifest.json"]: JSON.stringify(
        {
          name: c.id,
          version: c.version,
          type: "lse-nodejs",
          entry: "main.js",
          description: c.name,
          dependencies: [{ name: "legacy-script-engine-nodejs" }],
        },
        null,
        2,
      ),
      [prefix + "package.json"]: JSON.stringify(
        { name: c.id, version: c.version, main: "main.js", type: "commonjs", private: true },
        null,
        2,
      ),
      [prefix + "main.js"]: main,
      [prefix + "rimeweave-runtime.json"]: JSON.stringify({ engine: scriptApi ? "script-api" : "node" }),
      [c.id + ".mcaddon"]: zipSync(
        Object.fromEntries(
          Object.entries(addon.files).map(([key, value]) => [
            key,
            typeof value === "string" ? strToU8(value) : value,
          ]),
        ),
        { level: 6, mtime: new Date(2000, 0, 1) },
      ),
      "README.txt":
        "Requires LeviLamina 1.7.x (Bedrock Dedicated Server 1.21.120), plus LegacyScriptEngine Node.js 0.16.1.\nCopy plugins/" +
        c.id +
        " to the server plugins directory. Install and activate the available packs from " +
        c.id +
        ".mcaddon in the world. Restart the server.\n" + note,
    },
  };
}
