import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { dependencies, javaRuntime } from "../../platforms/java/quickjs.mts";
import { javaV8Runtime, pinned } from "../../platforms/java/v8.mts";
import type { Config } from "../../project/types.mts";
import { frameworkRoot } from "../../project/paths.mts";

// Each engine is run in a fresh JVM with identical script and Java host. This
// measures the actual SDK bridges, but does not include Minecraft or graphics.
const source = `
import dev.rimeweave.Runtime;
import java.util.*;
public class EngineBenchmark {
 static long messages;
 static final List<Runtime.Player> players = new ArrayList<>();
 static final Runtime.Host host = new Runtime.Host() {
   public List<Runtime.Player> players(){return players;}
   public void sendMessage(String s){messages++;}
 };
 public static void main(String[] args) throws Exception {
   int samples=Integer.parseInt(args[0]), warmup=Integer.parseInt(args[1]);
   String js="let count=0; __rimeweaveNative.system.runInterval(() => { " +
     "count++; let value=count; for(let i=0;i<100;i++) value=(value*31+i)%1000003; " +
     "for(const p of __rimeweaveNative.world.getPlayers()) p.sendMessage('value '+value); },1);";
   long before=System.nanoTime();
   try(Runtime runtime=NEW_RUNTIME){
     double startup=(System.nanoTime()-before)/1000000.0;
     System.out.printf(Locale.ROOT,"{\\"startupMs\\":%.6f}%n",startup);
     for(int n : new int[]{0,1,20}) {
       players.clear();
       for(int j=0;j<n;j++){ final String id=Integer.toString(j); players.add(new Runtime.Player(){
         public String id(){return id;} public String name(){return "Alex";}
         public void sendMessage(String s){messages++;} public void runCommand(String s){messages++;}
       }); }
       long warmupStart=System.nanoTime();
       for(int i=0;i<warmup;i++) runtime.tick();
       double warmupMs=(System.nanoTime()-warmupStart)/1000000.0;
       messages=0; long[] times=new long[samples]; long total=0;
       for(int i=0;i<samples;i++){long start=System.nanoTime();runtime.tick();times[i]=System.nanoTime()-start;total+=times[i];}
       if(messages!=(long)n*samples) throw new AssertionError("Wrong bridge call count: "+messages);
       Arrays.sort(times);
       System.out.printf(Locale.ROOT,"{\\"players\\":%d,\\"warmup\\":%d,\\"warmupMs\\":%.6f,\\"samples\\":%d,\\"meanTickMs\\":%.6f,\\"p95TickMs\\":%.6f,\\"maxTickMs\\":%.6f,\\"messages\\":%d}%n",n,warmup,warmupMs,samples,total/1000000.0/samples,times[(int)Math.ceil(samples*.95)-1]/1000000.0,times[samples-1]/1000000.0,messages);
     }
     long rss=-1;
     try {
       if(System.getProperty("os.name").startsWith("Windows")) {
         Process p=new ProcessBuilder("powershell.exe","-NoProfile","-NonInteractive","-Command","(Get-Process -Id "+ProcessHandle.current().pid()+").WorkingSet64").start();
         String text=new String(p.getInputStream().readAllBytes()).trim();
         if(p.waitFor()==0)rss=Long.parseLong(text);
       } else if(System.getProperty("os.name").startsWith("Linux")) {
         for(String line:java.nio.file.Files.readAllLines(java.nio.file.Path.of("/proc/self/status")))
           if(line.startsWith("VmRSS:"))rss=Long.parseLong(line.split("\\\\s+")[1])*1024;
       }
     } catch(Exception ignored) {}
     System.out.printf(Locale.ROOT,"{\\"residentBytes\\":%d,\\"heapUsedBytes\\":%d}%n",rss,java.lang.management.ManagementFactory.getMemoryMXBean().getHeapMemoryUsage().getUsed());
   }
 }
}`;

export function benchmarkEngines(c: Config, ticks: number) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 10000) throw Error("Expected 1–10000 ticks");
  javaRuntime(c, "", "fabric");
  javaV8Runtime(c, "");
  const cache = join(c.root, ".rimeweave");
  const runtimeRoot = join(frameworkRoot, "runtime");
  const key = (dir: string, names: string[]) =>
    createHash("sha256")
      .update(
        Buffer.concat(
          names.map((n) => readFileSync(join(runtimeRoot, dir, "src", "dev", "rimeweave", n))),
        ),
      )
      .digest("hex")
      .slice(0, 20);
  const quick = join(cache, "java-runtime");
  const v8 = join(cache, "v8");
  const native = pinned[process.platform + "-" + process.arch];
  if (!native) throw Error("Unsupported V8 platform");
  const paths = {
    QuickJS: [
      join(quick, key("java", ["Runtime.java", "ServerAdapter.java"])),
      ...dependencies.map(([, hash]) => join(quick, hash + ".jar")),
    ],
    V8: [
      join(v8, key("java-v8", ["Runtime.java", "ServerAdapter.java", "InspectorTcpBridge.java"])),
      ...[pinned.core, native].map(([, hash]) => join(v8, hash + ".jar")),
    ],
  };
  const temp = mkdtempSync(join(tmpdir(), "rimeweave-engines-"));
  try {
    console.log(
      JSON.stringify({
        environment: "JVM SDK hosts with stub players; no game or network",
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        memory: "resident bytes after all workloads (not peak); -1 if unavailable",
      }),
    );
    for (const engine of ["QuickJS", "V8"] as const) {
      const file = join(temp, "EngineBenchmark.java");
      writeFileSync(
        file,
        source.replace(
          "NEW_RUNTIME",
          engine === "QuickJS" ? "new Runtime(host,js)" : "new Runtime(host,js,0)",
        ),
      );
      execFileSync(
        "javac",
        ["-encoding", "UTF-8", "-cp", paths[engine].join(delimiter), "-d", temp, file],
        { stdio: "inherit" },
      );
      for (let round = 1; round <= 3; round++) {
        const output = execFileSync(
          "java",
          [
            "-cp",
            [temp, ...paths[engine]].join(delimiter),
            "EngineBenchmark",
            String(ticks),
            "100",
          ],
          { encoding: "utf8" },
        );
        const results = output
          .trim()
          .split(/\r?\n/)
          .filter((line) => line.startsWith("{"));
        if (results.length !== 5) throw Error("Unexpected benchmark output: " + output);
        for (const line of results)
          console.log(JSON.stringify({ engine, round, ...JSON.parse(line) }));
      }
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
