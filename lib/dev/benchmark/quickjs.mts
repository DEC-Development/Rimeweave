import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { dependencies, javaRuntime } from "../../platforms/java/quickjs.mts";
import type { Config } from "../../project/types.mts";
import { frameworkRoot } from "../../project/paths.mts";

// Uses the same Java QuickJS bridge as the Java mod. The host is a stub,
// so measurements exclude all game server and network work.
const harness = `
import dev.rimeweave.Runtime;
import java.util.*;
public class Benchmark {
 static long messages;
 static final List<Runtime.Player> players = new ArrayList<>();
 static final Runtime.Host host = new Runtime.Host() {
   public List<Runtime.Player> players(){return players;}
   public void sendMessage(String s){messages++;}
 };
 public static void main(String[] args) throws Exception {
   int count=Integer.parseInt(args[0]);
   String js="let count=0; __rimeweaveNative.system.runInterval(() => { " +
     "count++; let value=count; for(let i=0;i<100;i++) value=(value*31+i)%1000003; " +
     "for(const p of __rimeweaveNative.world.getPlayers()) p.sendMessage('value '+value); },1);";
   long startTime=System.nanoTime();
   try(Runtime runtime=new Runtime(host,js)){
     double startupMs=(System.nanoTime()-startTime)/1000000.0;
     System.out.printf(Locale.ROOT,"{\\"environment\\":\\"Java QuickJS with stub host\\",\\"startupMs\\":%.6f,\\"startupSamples\\":1}%n",startupMs);
     for(int n : new int[]{0,1,20}) {
       players.clear();
       for(int j=0;j<n;j++){ final String id=Integer.toString(j); players.add(new Runtime.Player(){
         public String id(){return id;} public String name(){return "Alex";}
         public void sendMessage(String s){messages++;} public void runCommand(String s){messages++;}
       }); }
       for(int i=0;i<20;i++) runtime.tick();
       messages=0;
       long[] samples=new long[count];
       long total=0;
       for(int i=0;i<count;i++){long start=System.nanoTime();runtime.tick();samples[i]=System.nanoTime()-start;total+=samples[i];}
       Arrays.sort(samples);
       System.out.printf(Locale.ROOT,"{\\"players\\":%d,\\"samples\\":%d,\\"meanTickMs\\":%.6f,\\"p95TickMs\\":%.6f,\\"maxTickMs\\":%.6f,\\"messages\\":%d}%n", n,count,total/1000000.0/count,samples[(int)Math.ceil(count*.95)-1]/1000000.0,samples[count-1]/1000000.0,messages);
     }
   }
 }
}`;

export function benchmarkQuickJS(c: Config, ticks: number) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 10000) throw Error("Expected 1–10000 ticks");
  // Ensures dependencies are downloaded, verified and compiled by the normal build path.
  javaRuntime(c, "", "fabric");
  const cache = join(c.root, ".rimeweave", "java-runtime");
  const root = join(frameworkRoot, "runtime", "java", "src", "dev", "rimeweave");
  const key = createHash("sha256")
    .update(
      Buffer.concat([
        readFileSync(join(root, "Runtime.java")),
        readFileSync(join(root, "ServerAdapter.java")),
      ]),
    )
    .digest("hex")
    .slice(0, 20);
  const paths = [
    join(cache, key),
    ...dependencies.map(([, digest]) => join(cache, digest + ".jar")),
  ];
  const temp = mkdtempSync(join(tmpdir(), "rimeweave-bench-"));
  try {
    const file = join(temp, "Benchmark.java");
    writeFileSync(file, harness);
    execFileSync("javac", ["-encoding", "UTF-8", "-cp", paths.join(delimiter), "-d", temp, file], {
      stdio: "inherit",
    });
    const out = execFileSync(
      "java",
      ["-cp", [temp, ...paths].join(delimiter), "Benchmark", String(ticks)],
      { encoding: "utf8" },
    );
    console.log(out.trim());
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
