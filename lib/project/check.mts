import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
const require = createRequire(import.meta.url);

export function check(root: string) {
  const r = spawnSync(
    process.execPath,
    [require.resolve("typescript/bin/tsc"), "-p", root, "--noEmit"],
    { stdio: "inherit" },
  );
  if (r.status !== 0) throw Error("Type check failed");
}
