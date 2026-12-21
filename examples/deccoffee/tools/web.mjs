import { build } from "esbuild";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const world = JSON.parse(readFileSync(".rimeweave/project/assets/wiki/world.json"));
const meta = JSON.parse(readFileSync(".rimeweave/project/web/meta.json"));
const models = Object.fromEntries(
  Object.keys(meta).map((id) => [
    id,
    JSON.parse(readFileSync(".rimeweave/project/assets/models/block/" + id + ".geo.json"))[
      "minecraft:geometry"
    ][0],
  ]),
);
const pages = JSON.parse(readFileSync(".rimeweave/project/web/pages.json"));
const floors = JSON.parse(readFileSync(".rimeweave/project/web/floors.json"));
const all = [...new Set(pages.flat())];
if (all.length * 6 > 256) throw Error("Too many tile/face combinations for the lighting buffer");
for (const [id, g] of Object.entries(models)) {
  if (floors[id]) g.bones[0].cubes = floors[id];
  g.description.texture_width = g.description.texture_height = 128;
  for (const c of g.bones[0].cubes)
    for (const face of Object.values(c.uv)) {
      const [u, v] = face.uv;
      const slot = Math.floor(u / 16) + 4 * Math.floor(v / 16);
      const n = all.indexOf(pages[meta[id][3]][slot]);
      if (n < 0) throw Error("Missing atlas tile for " + id);
      face.uv = [(n % 8) * 16 + (u % 16), Math.floor(n / 8) * 16 + (v % 16)];
    }
}
const tex =
  "data:image/png;base64," + readFileSync(".rimeweave/project/web/atlas.png").toString("base64");
const { outputFiles } = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ["web/app.mts"],
  bundle: true,
  write: false,
  minify: true,
  format: "iife",
  target: "es2022",
});
const data = gzipSync(JSON.stringify({ world, models, meta, tex, tiles: all })).toString("base64");
mkdirSync("dist", { recursive: true });
const html = readFileSync("web/index.html", "utf8")
  .replace("DATA_HERE", data)
  .replace("SCRIPT_HERE", () => outputFiles[0].text.replace(/<\/script/gi, "<\\/script"));
writeFileSync("dist/DecCoffee.html", html);
console.log(
  "Offline map",
  world.blocks.length,
  "placements,",
  Object.keys(models).length,
  "models",
  html.length,
);
