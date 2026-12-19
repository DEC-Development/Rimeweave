import type { Config } from "../project/types.mts";
import type { Declarations } from "../compiler/declarations.mts";
import type { Program, Target } from "../../sdk/index.mts";
import type { Files } from "./artifacts.mts";

export type { Config, Declarations, Program, Target, Files };
export type { MinecraftVersions } from "../project/versions.mts";

export interface CompileContext {
  /** Scoped to this task's target. Project paths still refer to the original project. */
  readonly config: Config;
  readonly target: Target;
  readonly minecraft: string;
  readonly cacheDirectory: string;
  /** Shared frontend output. Backends must not mutate declarations or rules. */
  readonly declarations: Declarations;
  readonly rules?: Program;
}

export interface CompiledArtifact {
  files: Files;
  extension: "jar" | "mcaddon" | "zip";
  /** For example v8-win32-x64. Included in the output filename. */
  classifier?: string;
}

/** Build-time API, deliberately separate from the gameplay SDK and runtime. */
export interface CompilerBackend {
  apiVersion: 1;
  id: string;
  target: Target;
  /** Explicit releases tested by this backend, never a speculative compatibility range. */
  versions: readonly string[];
  defaultVersion: string;
  /** Explicitly replace registered backends by ID. Unknown IDs are errors. */
  replaces?: readonly string[];
  compile(context: CompileContext): CompiledArtifact | Promise<CompiledArtifact>;
}
