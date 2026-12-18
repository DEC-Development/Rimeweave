import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./types.mts";

/** Shared project assets. Existing resource-pack projects retain their original layout. */
export function projectAssets(c: Config) {
  const root = join(c.root, "assets"),
    legacy = join(c.root, "native", "resource");
  const present = (directory: string) => existsSync(directory) && readdirSync(directory).length > 0;
  if (present(root)) {
    if (present(legacy))
      throw Error(
        "Both assets/ and native/resource/ contain resources; move shared assets into assets/",
      );
    return { root, legacy: false };
  }
  if (present(legacy)) return { root: legacy, legacy: true };
  return undefined;
}
