import type { Target } from "../../sdk/index.mts";
import type { MinecraftVersions } from "./versions.mts";
export interface Config {
  minecraft?: MinecraftVersions;
  compilerModules?: string[];
  mode?: "runtime" | "rules";
  entities?: string;
  particles?: string;
  root: string;
  entry: string;
  name: string;
  version: string;
  id: string;
  targets: Target[];
}
