import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";
import { parameters, description } from "./agent.mjs";

mkdirSync("dist", { recursive: true });
await build({
  entryPoints: ["tools/dsh/index.js"],
  bundle: true,
  platform: "node",
  format: "esm",
  external: ["@deepseek-ai/dsh-tools"],
  outfile: "tools/dsh/dist/index.js",
});
const metadata = {
  api_version: "2.0.1",
  name: "rimeweave",
  enabled_by_default: true,
  display_name: { zh: "霜织", en: "Rimeweave" },
  description: { zh: "编译自然语言玩法并构建 Minecraft 模组。", en: description },
  tools: [
    {
      name: "rimeweave",
      description,
      parameters: Object.entries(parameters).map(([name, p]) => ({ name, required: false, ...p })),
    },
  ],
};
const {
  outputFiles: [tools],
} = await build({
  entryPoints: ["tools/operit/tools.js"],
  bundle: true,
  platform: "neutral",
  format: "cjs",
  target: "es2020",
  write: false,
  banner: { js: "/* METADATA\n" + JSON.stringify(metadata, null, 2) + "\n*/" },
});
writeFileSync(
  "dist/rimeweave.toolpkg",
  zipSync({
    "manifest.json": readFileSync("tools/operit/manifest.json"),
    "dist/main.js": readFileSync("tools/operit/main.js"),
    "dist/tools.js": tools.contents,
  }),
);
