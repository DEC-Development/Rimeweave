import type TypeScript from "typescript/lib/tsserverlibrary.js";
import { stripPreviewFunctions } from "../../../lib/project/preview-syntax.mts";

export default function init({ typescript }: { typescript: typeof TypeScript }) {
  return {
    create(info: TypeScript.server.PluginCreateInfo): TypeScript.LanguageService {
      const host = info.languageServiceHost;
      const snapshot = host.getScriptSnapshot.bind(host);
      host.getScriptSnapshot = (fileName) => {
        const original = snapshot(fileName);
        if (!original) return original;
        const source = original.getText(0, original.getLength());
        const transformed = stripPreviewFunctions(typescript, fileName, source, true);
        return transformed === source
          ? original
          : typescript.ScriptSnapshot.fromString(transformed);
      };
      return info.languageService;
    },
  };
}
