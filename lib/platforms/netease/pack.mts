import type { HudDefinition } from "../../../sdk/ui/index.mts";
import type { ContentDefinitions } from "../../compiler/content.mts";
import type { Config } from "../../project/types.mts";
import type { Program } from "../../../sdk/index.mts";
import { lower } from "../../compiler/rules/commands.mts";
import { bedrock } from "../bedrock/pack.mts";
import { scripts } from "./scripts.mts";

/** NetEase's pack format extends the shared Bedrock data format with Python entrypoints. */
export function netease(c: Config, program: Program, huds:HudDefinition[]=[], content:ContentDefinitions={blocks:[],items:[]}) {
  if (c.mode === "runtime") throw Error("Runtime not yet available for: netease");
  const { timers, uses } = lower(c.id, program, "netease");
  const python = scripts(c, timers, uses, huds, content);
  return { ...bedrock(c, program, "netease"), ...Object.fromEntries(Object.entries(python).map(([path, value]) => ["behavior_pack/" + path, value])) };
}
