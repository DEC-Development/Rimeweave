import { readFileSync } from "node:fs";
import ts from "typescript";
import type { Files } from "../../../build/artifacts.mts";

function document(path: string, data: string | Uint8Array) {
  const text = (typeof data === "string" ? data : Buffer.from(data).toString()).replace(/^\uFEFF/, "");
  try {
    return JSON.parse(text);
  } catch {
    // Native packs can use comments and trailing commas.
    const { config, error } = ts.parseConfigFileTextToJson(path, text);
    if (error) throw Error("Invalid Bedrock resource " + path + ": " + error.messageText);
    return config;
  }
}

export { document as bedrockResource };

export function blockGeometryIds(files: Files, bp: string) {
  const ids = new Set<string>();
  for (const [path, data] of Object.entries(files)) {
    if (!path.startsWith(bp + "blocks/") || !path.endsWith(".json")) continue;
    const block = document(path, data)["minecraft:block"];
    if (!block) continue;
    for (const variant of [block, ...(block.permutations ?? [])]) {
      const geometry = variant.components?.["minecraft:geometry"];
      const id = typeof geometry === "string" ? geometry : geometry?.identifier;
      if (id) ids.add(id);
    }
  }
  return ids;
}

// The client scans models/blocks and models/entity. Keep the author's subdirectories
// underneath those roots and split mixed files without registering a model twice.
export function* modelResources(path: string, src: string, blocks: Set<string>) {
  const text = readFileSync(src, "utf8");
  const file = document(src, text);
  const entries = file["minecraft:geometry"];
  const ids: string[] = Array.isArray(entries)
    ? entries.map(entry => entry.description.identifier)
    : Object.keys(file).filter(key => key.startsWith("geometry."));
  const count = ids.filter(id => blocks.has(id)).length;
  if (!count || count === ids.length) {
    yield [(count ? "blocks/" : "entity/") + path, text] as const;
    return;
  }
  for (const block of [true, false]) {
    const part = { ...file };
    if (Array.isArray(entries))
      part["minecraft:geometry"] = entries.filter((_, i) => blocks.has(ids[i]) === block);
    else for (const id of ids) if (blocks.has(id) !== block) delete part[id];
    yield [(block ? "blocks/" : "entity/") + path, JSON.stringify(part, null, 2)] as const;
  }
}
