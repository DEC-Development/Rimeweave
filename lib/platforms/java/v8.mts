import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve, delimiter } from "node:path";
import { unzipSync } from "fflate";
import type { Config } from "../../project/types.mts";
import type { Files } from "../../build/artifacts.mts";
import { frameworkRoot } from "../../project/paths.mts";

export const pinned: Record<string, [string, string]> = {
  core: ["javet", "8f9603be9e455cdcc0afd060d59e1d60c702cb5c7be5c6c3e2ead160c7ee9fa3"],
  "win32-x64": [
    "javet-v8-windows-x86_64",
    "98e939725b56c791c4e80d678e26e480f59a6b92489c46912d0f6cecce9db86e",
  ],
  "linux-x64": [
    "javet-v8-linux-x86_64",
    "b9f891ba3c2bb0cefbb67026ff3ca54123c0cff234ff402b14a1567ba2c25cdb",
  ],
  "linux-arm64": [
    "javet-v8-linux-arm64",
    "248479e1d737a669dbc8b40cb46632433d37e5f0767e9a0ae2744ff2fb6e6d1d",
  ],
  "darwin-x64": [
    "javet-v8-macos-x86_64",
    "fe1a792182d37c5a13960e99a8767aaf91cab60b2392c9562ee82e91aee5604c",
  ],
  "darwin-arm64": [
    "javet-v8-macos-arm64",
    "3c0444467a8788abbba1de7980ffc9c1dd86d40e3ca8a102525376a05ea00d43",
  ],
};
const digest = (x: Uint8Array) => createHash("sha256").update(x).digest("hex");
/** Game package containing native V8 for the current build host. */
export function javaV8Runtime(c: Config, js: string): Files {
  const root = frameworkRoot;
  const cache = join(c.root, ".rimeweave", "v8");
  mkdirSync(cache, { recursive: true });
  const native = pinned[process.platform + "-" + process.arch];
  if (!native) throw Error("Javet V8 is unavailable on " + process.platform + "-" + process.arch);
  const jars = [pinned.core, native].map(([name, sha]) => {
    const file = join(cache, sha + ".jar");
    if (!existsSync(file) || digest(readFileSync(file)) !== sha) {
      const tmp = file + "." + process.pid + ".tmp";
      execFileSync(
        "curl",
        [
          "-q",
          "-fsSL",
          "--max-time",
          "120",
          "-o",
          tmp,
          `https://repo.maven.apache.org/maven2/com/caoccao/javet/${name}/6.0.5/${name}-6.0.5.jar`,
        ],
        { stdio: "inherit" },
      );
      if (digest(readFileSync(tmp)) !== sha) throw Error("V8 dependency checksum mismatch " + name);
      writeFileSync(file, readFileSync(tmp));
    }
    return file;
  });
  const source = join(root, "runtime/java-v8/src/dev/rimeweave");
  const paths = ["Runtime.java", "ServerAdapter.java", "InspectorTcpBridge.java"].map((n) =>
    join(source, n),
  );
  const key = digest(Buffer.concat(paths.map((x) => readFileSync(x)))).slice(0, 20);
  const classes = join(cache, key);
  if (!existsSync(join(classes, "dev/rimeweave/Runtime.class"))) {
    mkdirSync(classes, { recursive: true });
    execFileSync(
      "javac",
      [
        "-encoding",
        "UTF-8",
        "--release",
        "21",
        "-classpath",
        jars.join(delimiter),
        "-d",
        classes,
        ...paths,
      ],
      { stdio: "inherit" },
    );
  }
  const pkg = "rimeweave.mod_" + c.id;
  const prefix = "rimeweave-v8/" + c.id + "/";
  // Forge SecureJarHandler scans .class entries as module packages.
  const classSuffix=c.targets.includes("forge")?".rwclass":".class";
  const enginePath=(name:string)=>prefix+(name.endsWith(".class")?name.slice(0,-6)+classSuffix:name);
  const java = `package ${pkg};
public final class Bootstrap {
 public static void register(String target,String id) throws Exception {
  ClassLoader parent=Bootstrap.class.getClassLoader();
  ClassLoader engine=new ClassLoader(parent){
   @Override protected synchronized Class<?> loadClass(String name,boolean resolve) throws ClassNotFoundException {
    boolean local=name.startsWith("dev.rimeweave.")||name.startsWith("com.caoccao.javet.");
    if(!local)return super.loadClass(name,resolve);
    Class<?> value=findLoadedClass(name);if(value==null)value=findClass(name);if(resolve)resolveClass(value);return value;
   }
   @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
    try(java.io.InputStream in=getParent().getResourceAsStream("${prefix}"+name.replace('.','/')+"${classSuffix}")){
     if(in==null)throw new ClassNotFoundException(name);byte[] b=in.readAllBytes();return defineClass(name,b,0,b.length);
    } catch(java.io.IOException e){throw new ClassNotFoundException(name,e);}
   }
   @Override public java.net.URL getResource(String name){String resource=name.endsWith(".class")?name.substring(0,name.length()-6)+"${classSuffix}":name;java.net.URL own=getParent().getResource("${prefix}"+resource);return own!=null?own:getParent().getResource(name);}
  };
  Class.forName(target.equals("forge")?"dev.rimeweave.ForgeServerAdapter":"dev.rimeweave.ServerAdapter",true,engine).getMethod("register",String.class,String.class).invoke(null,target,id);
 }
}`;
  const boot = join(cache, "bootstrap-" + digest(Buffer.from(java)).slice(0, 20));
  const bootClass = join(boot, pkg.replaceAll(".", "/"), "Bootstrap.class");
  if (!existsSync(bootClass)) {
    mkdirSync(boot, { recursive: true });
    const f = join(boot, "Bootstrap.java");
    writeFileSync(f, java);
    execFileSync("javac", ["-encoding", "UTF-8", "--release", "21", "-d", boot, f], {
      stdio: "inherit",
    });
  }
  const out: Files = {};
  for (const jar of jars) {
    const zip = unzipSync(readFileSync(jar));
    for (const [name, value] of Object.entries(zip)) {
      if (name.startsWith("META-INF/LICENSE")) {
        out["META-INF/licenses/" + name.slice(9) + "-" + digest(Buffer.from(jar)).slice(0, 6)] =
          value;
        continue;
      }
      if (name.startsWith("META-INF/") || name.endsWith("/") || name === "module-info.class")
        continue;
      if (out[enginePath(name)]) throw Error("Duplicate V8 entry " + name);
      out[enginePath(name)] = value;
    }
  }
  const dir = join(classes, "dev/rimeweave");
  for (const name of readdirSync(dir))
    if (name.endsWith(".class"))
      out[enginePath("dev/rimeweave/" + name)] = readFileSync(join(dir, name));
  out[pkg.replaceAll(".", "/") + "/Bootstrap.class"] = readFileSync(bootClass);
  out[pkg.replaceAll(".", "/") + "/Bootstrap$1.class"] = readFileSync(
    bootClass.replace("Bootstrap.class", "Bootstrap$1.class"),
  );
  out["data/" + c.id + "/rimeweave/main.js"] = js;
  return out;
}
