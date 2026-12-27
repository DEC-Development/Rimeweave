import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "../../../project/types.mts";
import type { Files } from "../../../build/artifacts.mts";
import { frameworkRoot } from "../../../project/paths.mts";
import { nativeCpp } from "./native.mts";

const library =
  process.platform === "win32"
    ? "rwgame.dll"
    : process.platform === "darwin"
      ? "librwgame.dylib"
      : "librwgame.so";

export function compileGameplay(c: Config, js: string) {
  const source = join(frameworkRoot, "runtime/java-jvm/src/dev/rimeweave");
  const paths = ["Runtime.java", "ServerAdapter.java"].map((name) => join(source, name));
  const code = nativeCpp(readFileSync(join(source, "host.js"), "utf8") + "\n" + js);
  const headers = join(frameworkRoot, "runtime/java-aot");
  const javaHome =
    process.env.JAVA_HOME ||
    spawnSync("javac", ["-J-XshowSettings:properties", "-version"], { encoding: "utf8" })
      .stderr?.match(/^\s*java\.home = (.+)$/m)?.[1]
      .trim();
  if (!javaHome) throw Error("Cannot locate JDK headers. Set JAVA_HOME to your JDK directory.");
  const jni = join(javaHome, "include");
  const platform = join(jni, process.platform);
  const flags = [
    "-std=c++20",
    "-O1",
    "-shared",
    "-DNOMINMAX",
    process.platform === "win32" ? "-fms-runtime-lib=static" : "-fPIC",
  ];
  const hash = createHash("sha256")
    .update(JSON.stringify([process.platform, process.arch, ...flags]))
    .update(code);
  for (const path of [...paths, join(jni, "jni.h"), join(platform, "jni_md.h")])
    hash.update(readFileSync(path));
  for (const name of readdirSync(headers, { recursive: true, encoding: "utf8" }).sort())
    if (/\.(?:h|hpp|hh|hxx|inc|inl)$/i.test(name))
      hash.update(name).update(readFileSync(join(headers, name)));

  const classes = join(c.root, ".rimeweave", "jvm", hash.digest("hex").slice(0, 20));
  if (!existsSync(join(classes, "complete"))) {
    mkdirSync(classes, { recursive: true });
    writeFileSync(join(classes, "game.cpp"), code);
    execFileSync("javac", ["-encoding", "UTF-8", "--release", "21", "-d", classes, ...paths], {
      stdio: "inherit",
    });
    execFileSync(
      "clang++",
      [
        ...flags,
        "-I",
        headers,
        "-I",
        jni,
        "-I",
        platform,
        "game.cpp",
        "-o",
        join("dev/rimeweave", library),
      ],
      { cwd: classes, timeout: 60 * 60 * 1000, stdio: "inherit" },
    );
    writeFileSync(join(classes, "complete"), "");
  }
  return classes;
}

export function javaJvmRuntime(c: Config, js: string): Files {
  const classes = compileGameplay(c, js);
  const cache = join(c.root, ".rimeweave", "jvm");
  const pkg = "rimeweave.mod_" + c.id;
  const prefix = "rimeweave-jvm/" + c.id + "/";
  // Forge SecureJarHandler scans .class entries as module packages.
  const classSuffix = c.targets.includes("forge") ? ".rwclass" : ".class";
  const java = `package ${pkg};
public final class Bootstrap {
 public static void register(String target,String id) throws Exception {
  ClassLoader parent=Bootstrap.class.getClassLoader();
  ClassLoader loader=new ClassLoader(parent){
   @Override protected synchronized Class<?> loadClass(String name,boolean resolve) throws ClassNotFoundException {
    if(!name.startsWith("dev.rimeweave."))return super.loadClass(name,resolve);
    Class<?> value=findLoadedClass(name);if(value==null)value=findClass(name);if(resolve)resolveClass(value);return value;
   }
   @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
    try(java.io.InputStream in=getParent().getResourceAsStream("${prefix}"+name.replace('.','/')+"${classSuffix}")){
     if(in==null)throw new ClassNotFoundException(name);byte[] b=in.readAllBytes();return defineClass(name,b,0,b.length);
    } catch(java.io.IOException e){throw new ClassNotFoundException(name,e);}
   }
   @Override public java.net.URL getResource(String name){String resource=name.endsWith(".class")?name.substring(0,name.length()-6)+"${classSuffix}":name;java.net.URL own=getParent().getResource("${prefix}"+resource);return own!=null?own:getParent().getResource(name);}
  };
  Class.forName(target.equals("forge")?"dev.rimeweave.ForgeServerAdapter":"dev.rimeweave.ServerAdapter",true,loader).getMethod("register",String.class,String.class).invoke(null,target,id);
 }
}`;
  const boot = join(
    cache,
    "bootstrap-" + createHash("sha256").update(java).digest("hex").slice(0, 20),
  );
  const bootClass = join(boot, pkg.replaceAll(".", "/"), "Bootstrap.class");
  if (!existsSync(bootClass)) {
    mkdirSync(boot, { recursive: true });
    const f = join(boot, "Bootstrap.java");
    writeFileSync(f, java);
    execFileSync("javac", ["-encoding", "UTF-8", "--release", "21", "-d", boot, f], {
      stdio: "inherit",
    });
  }
  const dir = join(classes, "dev/rimeweave");
  const runtime = prefix + "dev/rimeweave/";
  const out: Files = { [runtime + library]: readFileSync(join(dir, library)) };
  for (const name of readdirSync(dir))
    if (name.endsWith(".class"))
      out[runtime + name.slice(0, -6) + classSuffix] = readFileSync(join(dir, name));
  out[pkg.replaceAll(".", "/") + "/Bootstrap.class"] = readFileSync(bootClass);
  out[pkg.replaceAll(".", "/") + "/Bootstrap$1.class"] = readFileSync(
    bootClass.replace("Bootstrap.class", "Bootstrap$1.class"),
  );
  return out;
}
