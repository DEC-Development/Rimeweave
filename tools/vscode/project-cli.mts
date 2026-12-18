import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export function resolveProjectCli(cwd: string) {
  const local = join(cwd, "node_modules", "@dec-development", "rimeweave", "lib", "cli.mts");
  if (existsSync(local)) return local;
  const root = resolve(cwd, "../..");
  if (dirname(cwd) !== join(root, "examples")) return;
  const cli = join(root, "lib", "cli.mts");
  try {
    if (
      existsSync(cli) &&
      JSON.parse(readFileSync(join(root, "package.json"), "utf8")).name ===
        "@dec-development/rimeweave"
    )
      return cli;
  } catch {
    /* This is not an installed SDK example. */
  }
}
