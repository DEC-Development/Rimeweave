import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { zipSync, unzipSync } from "fflate";
import { build } from "esbuild";
import { join } from "node:path";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { frameworkRoot } from "../../project/paths.mts";
import type { Template, WorldDefinition } from "../../../sdk/worldgen.mts";
import { footprint, rotate, piece } from "../../../sdk/worldgen/terrain.mts";
import { landmarkPieces } from "./landmark-pieces.mts";
import { bedrockVersion } from "./version.mts";

// Little-endian NBT. Each piece is owned by exactly one chunk. -1 leaves terrain untouched.
function structure(width: number, height: number, blocks: Int32Array, palette: string[]) {
  const int = (v: number) => {
    const b = Buffer.alloc(4);
    b.writeInt32LE(v);
    return b;
  };
  const string = (v: string) => {
    const b = Buffer.from(v),
      n = Buffer.alloc(2);
    n.writeUInt16LE(b.length);
    return Buffer.concat([n, b]);
  };
  const byte = (v: number) => Buffer.from([v]);
  const tag = (kind: number, name: string, ...body: Buffer[]) =>
    Buffer.concat([byte(kind), string(name), ...body]);
  const list = (values: Int32Array | number[]) => {
    const data = Buffer.alloc(values.length * 4);
    values.forEach((v, i) => data.writeInt32LE(v, i * 4));
    return Buffer.concat([byte(3), int(values.length), data]);
  };
  const end = byte(0);
  return tag(
    10,
    "",
    tag(3, "format_version", int(1)),
    tag(9, "size", list([width, height, width])),
    tag(
      10,
      "structure",
      tag(
        9,
        "block_indices",
        byte(9),
        int(2),
        list(blocks),
        list(new Int32Array(blocks.length).fill(-1)),
      ),
      tag(9, "entities", byte(10), int(0)),
      tag(
        10,
        "palette",
        tag(
          10,
          "default",
          tag(
            9,
            "block_palette",
            byte(10),
            int(palette.length),
            ...palette.map((name) =>
              Buffer.concat([
                tag(8, "name", string(name)),
                tag(
                  10,
                  "states",
                  ...(name.startsWith("minecraft:") && name.endsWith("_leaves")
                    ? [tag(1, "persistent_bit", byte(1))]
                    : []),
                  end,
                ),
                tag(3, "version", int(18163713)),
                end,
              ]),
            ),
          ),
          tag(10, "block_position_data", end),
          end,
        ),
        end,
      ),
      end,
    ),
    tag(9, "structure_world_origin", list([0, 0, 0])),
    end,
  );
}
export function structurePieces(t: Template, small = false) {
  const files: Record<string, Uint8Array> = {};
  const r = footprint(t),
    height = 1 + Math.max(...t.boxes.map((b) => b.to[1]));
  for (let turns = 0; turns < 4; turns++) {
    const boxes = t.boxes.map((b) => rotate(b, turns));
    const width = small ? 2 * r + 1 : 16,
      center = small ? r : 8;
    for (let dx = Math.floor((8 - r) / 16); dx <= Math.floor((8 + r) / 16); dx++)
      for (let dz = Math.floor((8 - r) / 16); dz <= Math.floor((8 + r) / 16); dz++) {
        const data = new Int32Array(width * height * width).fill(-1),
          palette: string[] = [];
        for (const { from: a, to: b, block } of boxes) {
          const x0 = Math.max(0, center + a[0] - dx * 16),
            x1 = Math.min(width - 1, center + b[0] - dx * 16);
          const z0 = Math.max(0, center + a[2] - dz * 16),
            z1 = Math.min(width - 1, center + b[2] - dz * 16);
          if (x1 < x0 || z1 < z0) continue;
          if (typeof block !== "string") throw Error("Unresolved structure block: " + block.id);
          if (!palette.includes(block)) palette.push(block);
          const index = palette.indexOf(block);
          for (let x = x0; x <= x1; x++)
            for (let y = a[1]; y <= b[1]; y++)
              for (let z = z0; z <= z1; z++) data[(x * height + y) * width + z] = index;
        }
        if (palette.length)
          files[piece(t.name, turns, dx, dz)] = structure(width, height, data, palette);
      }
  }
  return files;
}
// Cached per template, so changing climate rules does not rebuild any geometry.
export function bakedStructures(root: string, w: WorldDefinition, nativeOnly = false) {
  return bakeTemplates(root, [...w.structures, ...w.groves], nativeOnly);
}
export function bakeTemplates(root: string, groups: readonly { kind?: string; variants: readonly Template[] }[], nativeOnly = false) {
  const dir = join(root, ".rimeweave", "structures");
  mkdirSync(dir, { recursive: true });
  const out: Record<string, Uint8Array> = {};
  for (const s of groups)
    for (const t of s.variants) {
      if (t.external) continue;
      const small = s.kind === "grove";
      if (nativeOnly && !t.assets?.length) continue;
      const hash = createHash("sha256").update(JSON.stringify([t.assets?.length ? "native2" : "nbt3", small, t]));
      for (const name of new Set(t.assets?.map(a => a.path)))
        hash.update(readFileSync(join(root, "assets", "structures", name + ".mcstructure")));
      const digest = hash.digest("hex");
      const path = join(dir, digest + ".zip");
      if (existsSync(path)) {
        Object.assign(out, unzipSync(readFileSync(path)));
        continue;
      }
      const pieces = t.assets?.length ? landmarkPieces(root, t) : structurePieces(t, small);
      const tmp = path + "." + process.pid;
      writeFileSync(tmp, zipSync(pieces, { level: 1 }));
      renameSync(tmp, path);
      Object.assign(out, pieces);
    }
  return out;
}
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
    for (const [name, data] of Object.entries(bakedStructures(c.root, w))) {
      files[root + "structures/" + c.id + "/" + w.id + "/" + name + ".mcstructure"] = data;
    }
  }
  const result = await build({
    stdin: {
      contents: `
 import * as api from "@minecraft/server";
 import {install} from "./worldgen-runtime.mts";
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
