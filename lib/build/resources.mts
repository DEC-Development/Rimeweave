import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../project/types.mts";
import type { Files } from "./artifacts.mts";
import type { Target } from "../../sdk/index.mts";
import { isJavaTarget } from "../project/config.mts";
import { projectAssets } from "../project/assets.mts";
import { uuid as packUuid } from "../platforms/bedrock/pack.mts";
import { bedrockEngine, bedrockVersion } from "../platforms/bedrock/version.mts";
import { blockGeometryIds, modelResources } from "../platforms/bedrock/content/model-resources.mts";
import { creativeBlockIcons } from "../platforms/bedrock/creative/block-icons.mts";

const javaBlockAtlas = "assets/minecraft/atlases/blocks.json";

// Resource paths are relative to the mod JAR or the behavior pack root.
export function resources(c: Config, target: Target, files: Files) {
  const java = isJavaTarget(target);
  const prefix = java ? "" : target === "bedrock" ? c.id + "_BP/" : "behavior_pack/";
  const used = new Set(Object.keys(files).map((key) => key.toLowerCase()));
  const models = c.id + "_RP/models/";
  const routeModels = target === "bedrock" && bedrockVersion(c) === "1.26.71";
  const pendingModels = new Map<string, string>();
  function add(dest: string, src: string, contents?: string) {
    if (used.has(dest.toLowerCase())) {
      if (!mergeContentResource(dest, src, files)) throw Error("Duplicate resource: " + dest);
      return;
    }
    used.add(dest.toLowerCase());
    Object.defineProperty(files, dest, {
      value: contents ?? readFileSync(src),
      enumerable: true,
      writable: java && dest === javaBlockAtlas,
    });
  }
  function visit(dir: string, path: string, sharedRoot = false) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (sharedRoot && entry.isDirectory() && ["imports", "wiki", "structures"].includes(entry.name)) continue;
      const src = join(dir, entry.name);
      if (entry.name.includes("\\") || entry.isSymbolicLink())
        throw Error("Unsupported resource " + src);
      if (entry.isDirectory()) {
        // The shared SDK uses models/block, while Bedrock scans models/blocks.
        const blockModels = target === "bedrock" && path === c.id + "_RP/models/" && entry.name === "block";
        visit(src, path + (blockModels ? "blocks" : entry.name) + "/");
        continue;
      }
      // Wearable motion is compiled into an animation, not a model resource.
      if ((target === "bedrock" || target === "levilamina") && path.includes("/models/") &&
          entry.name.endsWith(".motion.json") && existsSync(src.slice(0, -".motion.json".length) + ".geo.json")) continue;
      const dest = path + entry.name;
      if (!entry.isFile()) throw Error("Unsupported resource " + src);
      if (routeModels && dest.startsWith(models) && dest.endsWith(".geo.json") &&
          !dest.startsWith(models + "entity/") && !dest.startsWith(models + "blocks/"))
        pendingModels.set(dest.slice(models.length), src);
      else add(dest, src);
    }
  }
  const assets = projectAssets(c);
  if (java && assets && !assets.legacy) {
    const textures = join(assets.root, "textures");
    if (existsSync(textures)) visit(textures, `assets/${c.id}/textures/`);
  }
  if (!java) {
    const resourcePrefix = target === "bedrock" ? c.id + "_RP/" : "resource_pack/";
    if (assets || Object.keys(files).some((path) => path.startsWith(resourcePrefix))) {
      const manifestPath = assets ? join(assets.root, "manifest.json") : undefined;
      const existingManifest = manifestPath && existsSync(manifestPath);
      if (assets?.legacy && !existingManifest)
        throw Error("Legacy resource pack requires native/resource/manifest.json");
      const versionParts = c.version.split(".").map(Number);
      const rp = existingManifest
        ? JSON.parse(readFileSync(manifestPath!, "utf8").replace(/^\uFEFF/, ""))
        : {
            format_version: 2,
            header: {
              name: c.name,
              description: c.name,
              uuid: packUuid(`rimeweave:${target}:${c.id}:resource-header`),
              version: versionParts,
              min_engine_version: target === "netease" ? [1, 19, 50] : bedrockEngine(c),
            },
            modules: [
              {
                type: "resources",
                uuid: packUuid(`rimeweave:${target}:${c.id}:resource-data`),
                version: versionParts,
              },
            ],
          };
      const uuid = rp.header?.uuid;
      const version = rp.header?.version;
      if (
        typeof uuid !== "string" ||
        !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid) ||
        !Array.isArray(version) ||
        version.length !== 3 ||
        version.some((n: unknown) => !Number.isInteger(n) || (n as number) < 0)
      )
        throw Error("Invalid resource pack manifest header");
      const manifestKey = prefix + "manifest.json";
      const manifest = JSON.parse(String(files[manifestKey]));
      manifest.dependencies ??= [];
      if (
        manifest.dependencies.some(
          (d: { uuid?: string }) => d.uuid?.toLowerCase() === uuid.toLowerCase(),
        )
      )
        throw Error("Duplicate resource pack dependency");
      manifest.dependencies.push({ uuid, version });
      files[manifestKey] = JSON.stringify(manifest, null, 2);
      if (assets) visit(assets.root, resourcePrefix,!assets.legacy);
      if (!existingManifest) files[resourcePrefix + "manifest.json"] = JSON.stringify(rp, null, 2);
    }
  }
  for (const group of java ? ["java", target] : ["behavior", target]) {
    const dir = join(c.root, "native", group);
    if (existsSync(dir)) visit(dir, prefix);
  }
  // Include authored blocks and their permutations before routing shared geometry files.
  if (pendingModels.size) {
    const blocks = blockGeometryIds(files, prefix);
    for (const [path, src] of pendingModels)
      for (const [key, data] of modelResources(path, src, blocks)) add(models + key, src, data);
  }
  if (routeModels) creativeBlockIcons(c.id, files);
  if (java) addJavaBlockAtlasSources(c.id, files);
}

function addJavaBlockAtlasSources(namespace: string, files: Files) {
  const root = `assets/${namespace}/`;
  const textures = new Set<string>();
  for (const [path, contents] of Object.entries(files)) {
    if (!path.startsWith(root + "models/") || !path.endsWith(".json")) continue;
    const model = JSON.parse(String(contents).replace(/^\uFEFF/, ""));
    for (const texture of Object.values(model.textures ?? {})) {
      if (typeof texture !== "string" || !texture.startsWith(namespace + ":")) continue;
      const sprite = texture.slice(namespace.length + 1);
      // Vanilla already stitches the standard item and block directories.
      if (sprite.startsWith("item/") || sprite.startsWith("block/")) continue;
      if (Object.hasOwn(files, root + "textures/" + sprite + ".png")) textures.add(texture);
    }
  }
  if (!textures.size) return;

  // Minecraft reads the mod's sources alongside the vanilla blocks atlas.
  const atlas = Object.hasOwn(files, javaBlockAtlas)
    ? JSON.parse(String(files[javaBlockAtlas]).replace(/^\uFEFF/, ""))
    : { sources: [] };
  if (!Array.isArray(atlas.sources)) throw Error("Invalid atlas sources: " + javaBlockAtlas);
  const sources = [...textures].sort().map((resource) => ({ type: "minecraft:single", resource }));
  files[javaBlockAtlas] = JSON.stringify({ ...atlas, sources: [...sources, ...atlas.sources] }, null, 2);
}

/** Merge generated resource tables and UI hooks with authored assets. */
function mergeContentResource(dest: string, src: string, files: Files): boolean {
  if (typeof files[dest] !== "string") return false;
  const atlas =
    dest.endsWith("/textures/terrain_texture.json") || dest.endsWith("/textures/item_texture.json");
  const blockTable = dest === "resource_pack/blocks.json";
  const langJson = /^assets\/[^/]+\/lang\/en_us\.json$/.test(dest);
  const langText = /^(resource_pack|[^/]+_RP)\/texts\/(zh_CN|en_US)\.lang$/.test(dest);
  const itemTag = /^data\/minecraft\/tags\/item\/((head|chest|leg|foot)_armor|swords|axes|pickaxes|shovels|hoes)\.json$/.test(dest);
  const uiDefs = dest.endsWith("/ui/_ui_defs.json");
  const uiScreen = dest.endsWith("/ui/hud_screen.json") || dest.endsWith("/ui/inventory_screen.json");
  if (!atlas && !blockTable && !langJson && !langText && !itemTag && !uiDefs && !uiScreen)
    return false;
  const authored = readFileSync(src, "utf8").replace(/^\uFEFF/, "");
  if (langText) {
    const keys = new Set(authored.split(/\r?\n/).map((line) => line.split("=")[0]));
    for (const line of String(files[dest]).trim().split("\n"))
      if (keys.has(line.split("=")[0]))
        throw Error("Duplicate localized name: " + line.split("=")[0]);
    files[dest] = authored.trimEnd() + "\n" + files[dest];
    return true;
  }
  const generated = JSON.parse(String(files[dest])),
    existing = JSON.parse(authored);
  if (uiDefs) {
    if (
      !Array.isArray(existing.ui_defs) ||
      existing.ui_defs.some((v: unknown) => typeof v !== "string")
    )
      throw Error("Invalid UI definitions: " + dest);
    files[dest] = JSON.stringify(
      { ...existing, ui_defs: [...new Set([...existing.ui_defs, ...generated.ui_defs])] },
      null,
      2,
    );
    return true;
  }
  if (uiScreen) {
    if (existing.namespace !== generated.namespace) throw Error("Invalid UI namespace: " + dest);
    for (const name of Object.keys(generated)) {
      if (name === "namespace") continue;
      const patch = generated[name];
      const original = existing[name] ?? {};
      if (typeof original !== "object" || Array.isArray(original))
        throw Error("Invalid UI control: " + name);
      for (const key of Object.keys(patch)) {
        if (key !== "modifications" && Object.hasOwn(original, key))
          throw Error("Conflicting UI property: " + name + "." + key);
      }
      existing[name] = { ...original, ...patch };
      if (patch.modifications) {
        if (original.modifications !== undefined && !Array.isArray(original.modifications))
          throw Error("Invalid UI modifications: " + name);
        existing[name].modifications = [...(original.modifications ?? []), ...patch.modifications];
      }
    }
    files[dest] = JSON.stringify(existing, null, 2);
    return true;
  }
  if (itemTag) {
    if (!Array.isArray(existing.values)) throw Error("Invalid generated item tag: " + dest);
    const values = new Map(
      [...generated.values, ...existing.values].map((value) => [JSON.stringify(value), value]),
    );
    files[dest] = JSON.stringify(
      { ...generated, ...existing, values: [...values.values()] },
      null,
      2,
    );
    return true;
  }
  const g = atlas ? generated.texture_data : generated,
    e = atlas ? existing.texture_data : existing;
  if (!g || !e || typeof g !== "object" || typeof e !== "object")
    throw Error("Invalid resource table: " + dest);
  for (const key of Object.keys(g)) {
    if (blockTable && key === "format_version") continue;
    if (Object.prototype.hasOwnProperty.call(e, key))
      throw Error("Duplicate resource key: " + key + " in " + dest);
  }
  files[dest] = JSON.stringify(
    atlas
      ? { ...generated, ...existing, texture_data: { ...g, ...e } }
      : { ...generated, ...existing },
    null,
    2,
  );
  return true;
}
