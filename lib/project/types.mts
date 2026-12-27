import type { Target } from "../../sdk/index.mts";
import type { MinecraftVersions } from "./versions.mts";
export interface Config {
  /** Required project IDs mapped to minimum x.y.z versions. */
  dependencies?: Record<string, string>;
  minecraft?: MinecraftVersions;
  /** Concrete game release resolved for this compilation task. */
  resolvedMinecraft?: string;
  compilerModules?: string[];
  mode?: "runtime" | "rules";
  /** LeviLamina supports the native Bedrock Script API and LSE Node.js hosts. */
  levilaminaRuntime?: "script-api" | "node";
  /** Number of native entries before a terminal creative batch in a fixed Bedrock pack stack. */
  bedrockCreativePrefix?: Partial<Record<"construction" | "equipment" | "items" | "nature", number>>;
  entities?: string;
  particles?: string;
  root: string;
  entry: string;
  name: string;
  version: string;
  id: string;
  targets: Target[];
}
