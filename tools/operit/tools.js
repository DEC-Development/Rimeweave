import { run } from "../agent.mjs";

// Only hexadecimal UTF-8 data crosses the shell boundary. The compiler reads
// long replies from a temporary file via stdin, even on Windows.
function hex(value) {
  return encodeURIComponent(value).replace(/%[0-9a-f]{2}|./gi, (c) =>
    c.length === 3 ? c.slice(1) : c.charCodeAt(0).toString(16).padStart(2, "0"),
  );
}
export async function rimeweave(args) {
  return run(args, async (project, argv, reply) => {
    const file = reply
      ? project +
        "/.rimeweave-reply-" +
        Date.now() +
        "-" +
        Math.random().toString(16).slice(2) +
        ".json"
      : "";
    const data = hex(JSON.stringify([project, argv, file]));
    const script =
      "const [cwd,args,file]=JSON.parse(Buffer.from('" +
      data +
      "','hex').toString());" +
      "const fs=require('node:fs');process.chdir(cwd);process.env.RIMEWEAVE_CACHE_ONLY='1';" +
      "const cli='node_modules/@dec-development/rimeweave/lib/cli.mts';" +
      "const result=require('node:child_process').spawnSync(process.execPath,[cli,...args],{input:file?fs.readFileSync(file):'',encoding:'utf8',maxBuffer:16777216});" +
      "process.stdout.write(result.stdout);process.stderr.write(result.stderr);process.exitCode=result.status??1;";
    try {
      if (file) await Tools.Files.write(file, reply, false);
      const response = await Tools.System.terminal.hiddenExec('node -e "' + script + '"', {
        executorKey: "rimeweave",
        timeoutMs: 600000,
      });
      if (response.exitCode !== 0 || response.timedOut)
        throw Error(response.output || "Rimeweave failed");
      return response.output.trim();
    } finally {
      if (file) await Tools.Files.deleteFile(file, false);
    }
  });
}
