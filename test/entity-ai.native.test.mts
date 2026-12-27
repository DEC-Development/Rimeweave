import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync, globSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, delimiter } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { javaGoalWrapper } from "../lib/platforms/java/entities/entity-ai.mts";

/** Run the real vanilla scheduler when native development dependencies are cached. */
test("Minecraft native GoalSelector preempts and resumes eligible goals by controls", (t) => {
  const gradle = process.env.GRADLE_USER_HOME ?? join(homedir(), ".gradle");
  const mc = globSync(
    "caches/fabric-loom/minecraftMaven/net/minecraft/minecraft-common/**/minecraft-common-1.21.1-*.jar",
    { cwd: gradle },
  )[0];
  if (!mc) {
    t.skip("Build a Fabric native example first to cache Minecraft 1.21.1");
    return;
  }
  const groups = [
    "it.unimi.dsi",
    "com.google.guava",
    "com.mojang",
    "org.slf4j",
    "org.apache.commons",
    "org.apache.logging.log4j",
  ];
  const jars = groups
    .flatMap((group) => globSync(`caches/modules-2/files-2.1/${group}/**/*.jar`, { cwd: gradle }))
    .filter((path) => !/sources|javadoc|natives/.test(path));
  const cp = [mc, ...jars].map((path) => join(gradle, path)).join(delimiter);
  const dir = mkdtempSync(join(tmpdir(), "rimeweave-goal-selector-"));
  try {
    const file = join(dir, "NativeGoalSmoke.java");
    writeFileSync(
      file,
      `import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;
import net.minecraft.world.entity.ai.goal.*;
import net.minecraft.util.profiling.InactiveProfiler;
public class NativeGoalSmoke {
${javaGoalWrapper}
  static class Probe extends Goal {
    boolean running; int starts,stops;
    Probe(Flag flag){setFlags(EnumSet.of(flag));}
    public boolean canUse(){return true;}
    public boolean canContinueToUse(){return true;}
    public void start(){running=true;starts++;}
    public void stop(){running=false;stops++;}
  }
  static void check(boolean value,String message){if(!value)throw new AssertionError(message);}
  public static void main(String[] args){
    var selector=new GoalSelector(()->InactiveProfiler.INSTANCE);
    var wandering=new Probe(Goal.Flag.MOVE);
    var looking=new Probe(Goal.Flag.LOOK);
    var panic=new Probe(Goal.Flag.MOVE);
    var danger=new AtomicBoolean(false);
    var flee=new RWGoal(panic,danger::get,EnumSet.of(Goal.Flag.MOVE,Goal.Flag.LOOK));
    selector.addGoal(5,new RWGoal(wandering,()->true,EnumSet.of(Goal.Flag.MOVE)));
    selector.addGoal(5,new RWGoal(looking,()->true,EnumSet.of(Goal.Flag.LOOK)));
    selector.addGoal(1,flee);
    selector.tick();
    check(wandering.running&&looking.running&&!panic.running,"independent controls must run concurrently");
    danger.set(true);selector.tick();
    check(panic.running&&!wandering.running&&!looking.running,"higher priority must preempt both controls");
    check(wandering.stops==1&&looking.stops==1,"preemption must stop native delegate exactly once");
    danger.set(false);selector.tick();
    check(!panic.running&&wandering.running&&looking.running,"condition must stop and release both controls");
    check(panic.stops==1&&wandering.starts==2&&looking.starts==2,"goals must resume");
    selector.removeGoal(flee);danger.set(true);selector.tick();
    check(wandering.running&&looking.running&&!panic.running,"removed goals must never restart");
    System.out.println("Native GoalSelector passed");
  }
}`,
    );
    execFileSync("javac", ["-proc:none", "-cp", cp, "-d", dir, file], { stdio: "pipe" });
    const output = execFileSync("java", ["-cp", [dir, cp].join(delimiter), "NativeGoalSmoke"], {
      encoding: "utf8",
    });
    assert.match(output, /Native GoalSelector passed/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
