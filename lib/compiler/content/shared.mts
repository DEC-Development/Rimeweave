import { existsSync } from "node:fs";
import { join } from "node:path";
import { projectAssets } from "../../project/assets.mts";
import type { Config } from "../../project/types.mts";
import type { ContentDefinitions } from "../content.mts";

export type ContentAssets = ReturnType<typeof projectAssets>;

export function validateSharedContent(c: Config, definitions: ContentDefinitions) {
  const ids = new Set<string>(),
    assets = projectAssets(c);
  for (const definition of [...definitions.blocks, ...definitions.items]) {
    if (
      !definition ||
      typeof definition.id !== "string" ||
      !/^[a-z][a-z0-9_]{0,63}$/.test(definition.id)
    )
      throw Error("Invalid block or item id");
    if (ids.has(definition.id)) throw Error("Duplicate block/item id: " + definition.id);
    ids.add(definition.id);
    if (
      typeof definition.texture !== "string" ||
      !/^textures\/[a-z0-9_./-]+$/.test(definition.texture) ||
      definition.texture.split("/").includes("..")
    )
      throw Error("Invalid texture: " + definition.id);
    const texture = definition.texture.endsWith(".png")
      ? definition.texture
      : definition.texture + ".png";
    if (!assets || assets.legacy || !existsSync(join(assets.root, texture)))
      throw Error(`Missing shared texture ${texture} for ${definition.id}`);
    if (
      definition.displayName !== undefined &&
      (typeof definition.displayName !== "string" ||
        !definition.displayName.trim() ||
        /[\r\n]/.test(definition.displayName))
    )
      throw Error("Invalid display name: " + definition.id);
    if (
      definition.events &&
      (typeof definition.events !== "object" ||
        Object.values(definition.events).some((callback) => typeof callback !== "function"))
    )
      throw Error("Expected typed content callback: " + definition.id);
    if (c.mode !== "runtime" && definition.events && Object.keys(definition.events).length)
      throw Error("Content code hooks require runtime mode: " + definition.id);
  }
  return { ids, assets };
}
