import { builtinBackends, type CompilerBackend } from "@dec-development/rimeweave/compiler";

const base = builtinBackends.find(backend => backend.id === "bedrock-1.21.50")!;

// Reuse a complete native backend, preserving its declared version support.
export default [{
  ...base,
  id: "project-bedrock-1.21.50",
  replaces: [base.id],
  async compile(context) {
    const artifact = await base.compile(context);
    artifact.files[context.config.id + "_BP/build-info.json"] = JSON.stringify({
      backend: "project-bedrock-1.21.50",
      minecraft: context.minecraft,
    });
    return artifact;
  },
}] satisfies CompilerBackend[];
