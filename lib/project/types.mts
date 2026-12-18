import type { Target } from "../../sdk/index.mts";
export interface Config {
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
