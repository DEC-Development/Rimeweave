import type { Target } from "../sdk/index.mts";
export interface Config {
  mode?: "runtime" | "rules";
  javaEngine?: "quickjs" | "v8";
  entities?: string;
  root: string;
  entry: string;
  name: string;
  version: string;
  id: string;
  targets: Target[];
}
export type Files = Record<string, string | Uint8Array>;
