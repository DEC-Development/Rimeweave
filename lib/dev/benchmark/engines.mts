import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { compileGameplay } from "../../platforms/java/runtime/jvm.mts";
import type { Config } from "../../project/types.mts";

// Each round runs the compiled workload and Java host in a fresh JVM.
const workload =
  "let count=0; globalThis.__rimeweaveNative.system.runInterval(() => { count++; let value=count; for(let i=0;i<100;i++) value=(value*31+i)%1000003; for(const p of globalThis.__rimeweaveNative.world.getPlayers()) p.sendMessage('value '+value); },1);";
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
   long before=System.nanoTime();
   try(Runtime runtime=new Runtime(host)){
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

export function benchmark(c: Config, ticks: number) {
  return measure(c, ticks, 1, 20);
}
export function benchmarkEngines(c: Config, ticks: number) {
  return measure(c, ticks, 3, 100);
}
function measure(c: Config, ticks: number, rounds: number, warmup: number) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 10000) throw Error("Expected 1–10000 ticks");
  const classes = compileGameplay(c, workload);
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
    const file = join(temp, "EngineBenchmark.java");
    writeFileSync(file, source);
    execFileSync("javac", ["-encoding", "UTF-8", "-cp", classes, "-d", temp, file], {
      stdio: "inherit",
    });
    for (let round = 1; round <= rounds; round++) {
      const output = execFileSync(
        "java",
        ["-cp", [temp, classes].join(delimiter), "EngineBenchmark", String(ticks), String(warmup)],
        { encoding: "utf8" },
      );
      const results = output
        .trim()
        .split(/\r?\n/)
        .filter((line) => line.startsWith("{"));
      if (results.length !== 5) throw Error("Unexpected benchmark output: " + output);
      for (const line of results)
        console.log(JSON.stringify({ engine: "AOT", round, ...JSON.parse(line) }));
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
