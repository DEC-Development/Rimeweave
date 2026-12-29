import { existsSync, readFileSync, readdirSync, openSync, readSync, closeSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import { archiveEntries, vanillaLayers } from "./vanilla-pack.mts";

type Sides = string | Record<string, string>;
type Texture = string | { path?: string };
type Table = Record<string, string[]>;
const directions = ["west", "east", "down", "up", "north", "south"];

function metadata(file: string) {
  if (!existsSync(file)) return {};
  const { config, error } = ts.parseConfigFileTextToJson(
    file,
    `{"value":\n${readFileSync(file, "utf8")}\n}`,
  );
  if (error) throw Error("Invalid block resource index " + file + ": " + error.messageText);
  return config.value;
}

function pngHeader(file: string) {
  const fd = openSync(file, "r");
  try {
    const header = Buffer.alloc(24);
    return header.subarray(0, readSync(fd, header, 0, 24, 0));
  } finally {
    closeSync(fd);
  }
}

function frameCount(file: string | Buffer) {
  const header = typeof file === "string" ? pngHeader(file) : file;
  if (header.length < 24 || header.readUInt32BE(0) !== 0x89504e47) return 1;
  const ratio = header.readUInt32BE(20) / header.readUInt32BE(16);
  return Number.isInteger(ratio) && ratio > 1 ? ratio : 1;
}

/** Resolve symbolic resource paths only. Bedrock samples the installed pack at runtime. */
export function blockTextures(version: string, root = process.env.RIMEWEAVE_BEDROCK_PACK) {
  const blocks: Record<string, { textures?: Sides }> = {};
  const atlas: Record<string, { textures?: Texture | Texture[] }> = {};
  const available = new Set<string>();
  const sheets: Record<string, { count: number; ticks: number }> = {};
  const images = new Map<string, string | Buffer>();
  const timings = new Map<string, number>();
  if (root) {
    const vanilla = resolve(root);
    if (!existsSync(join(vanilla, "blocks.json")))
      throw Error("RIMEWEAVE_BEDROCK_PACK must point to the vanilla resource pack");
    for (const dir of vanillaLayers(vanilla, version)) {
      Object.assign(blocks, metadata(join(dir, "blocks.json")));
      Object.assign(atlas, metadata(join(dir, "textures", "terrain_texture.json")).texture_data);
      const animations = metadata(join(dir, "textures", "flipbook_textures.json"));
      if (Array.isArray(animations))
        for (const item of animations) {
          if (item.flipbook_texture?.startsWith("textures/blocks/"))
            timings.set(
              item.flipbook_texture.slice(16),
              Math.max(1, Number(item.ticks_per_frame) || 1),
            );
        }
      const record = (file: string, source: string | Buffer) => {
        if (/\.(png|tga)$/.test(file)) available.add(file.slice(0, -4));
        if (file.endsWith(".png")) images.set(file.slice(0, -4), source);
      };
      for (const [file, data] of archiveEntries(join(dir, "__brarchive", "textures", "blocks.brarchive")))
        record(file, data);
      const folder = join(dir, "textures", "blocks");
      if (existsSync(folder))
        for (const file of readdirSync(folder)) record(file, join(folder, file));
    }
  }
  for (const [name, ticks] of timings) {
    const file = images.get(name);
    if (!file) continue;
    const count = frameCount(file);
    if (count > 1) sheets[name] = { count, ticks };
  }
  const table: Table = Object.create(null);
  // Dedicated servers can provide a vanilla pack without any client textures.
  const valid = (name: string) => /^[a-z0-9_]+$/.test(name) && (!available.size || available.has(name));
  function add(id: string, sources: string[]) {
    if (!/^[a-z0-9_]+$/.test(id) || !sources.some(valid)) return;
    table["minecraft:" + id] = sources.map((name) => (valid(name) ? name : ""));
  }
  function path(key: string) {
    const entries = atlas[key]?.textures;
    const first = Array.isArray(entries) ? entries[0] : entries;
    const source = typeof first === "string" ? first : first?.path;
    return source?.startsWith("textures/blocks/") ? source.slice(16) : "";
  }
  for (const [id, { textures }] of Object.entries(blocks)) {
    if (!textures) continue;
    add(
      id.replace(/^minecraft:/, ""),
      directions.map((side) =>
        path(typeof textures === "string" ? textures : (textures[side] ?? textures.side ?? "")),
      ),
    );
  }
  const cube = (id: string, source = id) => add(id, Array(6).fill(source));
  const column = (id: string, side: string, top: string, bottom = top) =>
    add(id, [side, side, bottom, top, side, side]);
  for (const name of [
    "stone",
    "dirt",
    "coarse_dirt",
    "cobblestone",
    "mossy_cobblestone",
    "gravel",
    "sand",
    "red_sand",
    "bedrock",
    "obsidian",
    "netherrack",
    "end_stone",
    "glowstone",
    "soul_sand",
    "iron_block",
    "diamond_block",
    "gold_block",
    "emerald_block",
    "coal_block",
    "redstone_block",
    "lapis_block",
    "coal_ore",
    "diamond_ore",
    "gold_ore",
    "iron_ore",
    "glass",
    "ice",
    "snow",
    "clay",
    "tnt",
    "bookshelf",
    "cactus",
    "sponge",
    "prismarine",
    "sea_lantern",
  ])
    if (!table["minecraft:" + name]) cube(name);
  for (const id of ["grass", "grass_block"])
    column(id, "grass_side_carried", "grass_carried", "dirt");
  for (const name of ["sandstone", "red_sandstone"])
    column(name, name + "_normal", name + "_top", name + "_bottom");
  for (const name of ["oak", "spruce", "birch", "jungle", "acacia", "dark_oak"]) {
    const suffix = name === "dark_oak" ? "big_oak" : name;
    column(name + "_log", "log_" + suffix, "log_" + suffix + "_top");
    cube(name + "_planks", "planks_" + suffix);
    if (available.has("leaves_" + suffix + "_carried"))
      cube(name + "_leaves", "leaves_" + suffix + "_carried");
  }
  cube("snow_block", "snow");
  cube("bricks", "brick");
  cube("stone_bricks", "stonebrick");
  column("bookshelf", "bookshelf", "planks_oak");
  column("tnt", "tnt_side", "tnt_top", "tnt_bottom");
  column("cactus", "cactus_side", "cactus_top", "cactus_bottom");
  cube("mossy_cobblestone", "cobblestone_mossy");
  cube("prismarine", "prismarine_rough");
  return { table, sheets };
}

/** Build-time model hints for shapes whose geometry the vanilla client supplies in code. */
export function blockVisuals(version: string, root = process.env.RIMEWEAVE_BEDROCK_PACK) {
  const { table, sheets } = blockTextures(version, root);
  const models = new Map<
    string,
    { shape: "cross" | "cube" | "column" | "liquid"; cutout: boolean; faces: string[] }
  >();
  for (const [id, faces] of Object.entries(table)) {
    const name = id.slice(10);
    const cross =
      /^(short_grass|fern|tall_grass|large_fern|dandelion|poppy|blue_orchid|allium|azure_bluet|oxeye_daisy|cornflower|lily_of_the_valley|[a-z]+_tulip)$/.test(
        name,
      );
    const liquid = /^(flowing_)?(water|lava)$/.test(name);
    const column = /_log$|_stem$|_pillar$/.test(name);
    models.set(id, {
      shape: cross ? "cross" : liquid ? "liquid" : column ? "column" : "cube",
      cutout: cross || /(^|_)leaves$|(^|_)glass$/.test(name),
      faces,
    });
  }
  return { models, sheets };
}
