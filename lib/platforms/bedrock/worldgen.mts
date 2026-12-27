import { build } from "esbuild";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { frameworkRoot } from "../../project/paths.mts";
import type { WorldDefinition } from "../../../sdk/worldgen.mts";
import { bedrockVersion } from "./version.mts";
import { bakedStructures } from '../structures/templates.mts';
export { structurePieces, bakeTemplates, bakedStructures } from '../structures/templates.mts';

export async function bedrockWorldgen(c: Config, worlds: WorldDefinition[], files: Files) {
  const root = c.id + "_BP/",
    manifest = JSON.parse(String(files[root + "manifest.json"]));
  const scriptRegistration = bedrockVersion(c) === "1.26.32";
  if (scriptRegistration)
    manifest.dependencies.find(
      (d: { module_name: string }) => d.module_name === "@minecraft/server",
    ).version = "2.8.0";
  files[root + "manifest.json"] = JSON.stringify(manifest, null, 2);
  for (const w of worlds) {
    if (!scriptRegistration)
      files[root + "dimensions/" + w.id + ".json"] = JSON.stringify({
        format_version: "1.26.50",
        "minecraft:dimension": {
          description: { identifier: c.id + ":" + w.id },
          components: {
            "minecraft:generation": { generator_type: "void" },
            "minecraft:dimension_height": { min_y: -64, height_range: 384 },
            "minecraft:default_biome": {
              biome:
                w.terrain.defaultBiome === "minecraft:snowy_plains"
                  ? "minecraft:ice_plains"
                  : w.terrain.defaultBiome,
            },
          },
        },
      });
    for (const [name, data] of Object.entries(bakedStructures(c.root, { ...w, groves: w.groves.filter(g => !g.form) }))) {
      files[root + "structures/" + c.id + "/" + w.id + "/" + name + ".mcstructure"] = data;
    }
  }
  const result = await build({
    stdin: {
      contents: `
 import * as api from "@minecraft/server";
 import {install} from "./worldgen/worldgen-runtime.mts";
 install(api,${JSON.stringify(c.id)},${JSON.stringify(worlds)},${scriptRegistration});
 `,
      resolveDir: join(frameworkRoot, "lib/platforms/bedrock"),
      loader: "ts",
    },
    external: ["@minecraft/server"],
    platform: "neutral",
    format: "esm",
    target: "es2020",
    bundle: true,
    write: false,
  });
  files[root + "scripts/worldgen.js"] = result.outputFiles[0].text;
  files[root + "scripts/main.js"] += "\nimport './worldgen.js';\n";
}
