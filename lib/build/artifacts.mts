export type Files = Record<string, string | Uint8Array>;

export interface CompiledArtifact {
  files: Files;
  extension: "jar" | "mcaddon" | "zip";
  /** For example aot-win32-x64. Included in the output filename. */
  classifier?: string;
}
