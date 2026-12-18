import type { Config } from "../../project/types.mts";
import type { Program } from "../../../sdk/index.mts";
import { lower } from "../../compiler/rules/commands.mts";
import { bedrock } from "../bedrock/pack.mts";
import { scripts } from "./scripts.mts";

/** NetEase's pack format extends the shared Bedrock data format with Python entrypoints. */
export function netease(c: Config, program: Program) {
  const python = scripts(c, lower(c.id, program, false).timers);
  return { ...bedrock(c, program, "netease"), ...Object.fromEntries(Object.entries(python).map(([path, value]) => ["behavior_pack/" + path, value])) };
}
