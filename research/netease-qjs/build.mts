import { build } from "esbuild";
import { join } from "node:path";
const root = import.meta.dirname;
await build({
  entryPoints: [join(root, "sample.mts")], outfile: join(root, "../../.rimeweave/netease-qjs-sample.js"),
  bundle: true, format: "iife", platform: "neutral", target: "es2020",
  plugins: [{name:"runtime",setup(builder) {
    builder.onResolve({filter:/^@dec-development\/rimeweave\/runtime$/}, () => ({path:"runtime",namespace:"rime"}));
    builder.onLoad({filter:/.*/,namespace:"rime"}, () => ({contents:"export const world=globalThis.__rimeweaveNative.world;export const system=globalThis.__rimeweaveNative.system;",loader:"js"}));
  }}],
});
