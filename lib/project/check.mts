import ts from "typescript";
import { join } from "node:path";
import { stripPreviewFunctions } from "./preview-syntax.mts";

export function typeDiagnostics(
  root: string,
  entry?: string,
  inspect?: (program: ts.Program) => void,
) {
  const path = join(root, "tsconfig.json");
  const config = ts.readConfigFile(path, ts.sys.readFile);
  const parsed = config.error
    ? undefined
    : ts.parseJsonConfigFileContent(
        entry ? { ...config.config, files: [entry], include: [] } : config.config,
        ts.sys,
        root,
        { noEmit: true },
        path,
      );
  const diagnostics = config.error ? [config.error] : [...parsed!.errors];
  if (parsed && !diagnostics.length) {
    const host = ts.createCompilerHost(parsed.options);
    const read = host.readFile.bind(host);
    host.readFile = (file) => {
      const source = read(file);
      return source === undefined ? undefined : stripPreviewFunctions(ts, file, source, true);
    };
    const program = ts.createProgram({
      rootNames: parsed.fileNames,
      options: parsed.options,
      projectReferences: parsed.projectReferences,
      host,
    });
    diagnostics.push(...ts.getPreEmitDiagnostics(program));
    if (!diagnostics.length) inspect?.(program);
  }
  return diagnostics;
}

export function check(root: string) {
  const diagnostics = typeDiagnostics(root);
  if (diagnostics.length) {
    process.stderr.write(
      ts.formatDiagnosticsWithColorAndContext(diagnostics, {
        getCanonicalFileName: (file) =>
          ts.sys.useCaseSensitiveFileNames ? file : file.toLowerCase(),
        getCurrentDirectory: ts.sys.getCurrentDirectory,
        getNewLine: () => ts.sys.newLine,
      }),
    );
    throw Error("Type check failed");
  }
}
