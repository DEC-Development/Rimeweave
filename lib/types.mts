import type { Target } from "../sdk/index.mts";
export interface Config {
  mode?: "runtime" | "rules";
  root: string;
  entry: string;
  name: string;
  version: string;
  id: string;
  targets: Target[];
}
export type Files = Record<string, string | Uint8Array>;
