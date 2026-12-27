import { readFileSync } from "node:fs";
import { dimensionNumber } from "../../compiler/worldgen.mts";
import { footprint } from "../../../sdk/worldgen/terrain.mts";
import { bakedStructures } from "../structures/templates.mts";
import type { WorldDefinition } from "../../../sdk/worldgen.mts";
import type { Files } from "../../build/artifacts.mts";

export function neteaseWorldgen(
  rootDir: string,
  ns: string,
  worlds: WorldDefinition[],
  files: Files,
) {
  const root = "behavior_pack/";
  const realms = worlds.map((w) => {
    const number = dimensionNumber(ns, w),
      pieces: string[] = [];
    files[root + "netease_dimension/dm" + number + ".json"] = JSON.stringify({
      format_version: "1.14.0",
      "netease:dimension_info": {
        components: {
          "netease:dimension_type": "minecraft:overworld",
          "netease:generator_flat": {},
          "netease:ban_vanilla_feature": {},
          "netease:ban_vanilla_structure": {},
        },
      },
    });
    for (const [name, data] of Object.entries(bakedStructures(rootDir, w))) {
      pieces.push(name);
      files[root + "structures/" + ns + "/" + w.id + "/" + name + ".mcstructure"] = data;
    }
    return {
      ...w,
      number,
      pieces,
      groves: w.groves.map((g) => ({
        ...g,
        variants: g.variants.map((v) => ({ name: v.name, r: footprint(v) })),
      })),
      structures: w.structures.map((s) => ({ ...s, r: Math.max(...s.variants.map(footprint)) })),
    };
  });
  files[root + "netease_dimension/dimension_config.json"] = JSON.stringify({
    format_version: "1.14.0",
    "netease:dimension": { modId: ns, modDimensionId: realms.map((r) => r.number) },
  });
  files[root + "rimeweave_" + ns + "/worldgen.py"] = readFileSync(
    new URL("./worldgen.py", import.meta.url),
    "utf8",
  )
    .replace("__NS__", JSON.stringify(ns))
    .replace("__WORLDS__", () => JSON.stringify(JSON.stringify(realms)));
}
