import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, delimiter } from "node:path";
import { unzipSync } from "fflate";
import { build } from "esbuild";
import type { Config, Files } from "../types.mts";

const sha256 = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");
export const dependencies = [
  [
    "io/github/stefanrichterhuber/quickjs-wasm-java/1.2.1/quickjs-wasm-java-1.2.1.jar",
    "75e3914841ad930798c70b0cc5e79b16eeb5d42ded478abb4644be8afc53b387",
  ],
  [
    "com/dylibso/chicory/runtime/1.6.1/runtime-1.6.1.jar",
    "ee995e76d4fa770085f232680c2b00d72642b37509eec61112d99e047076c7f7",
  ],
  [
    "com/dylibso/chicory/wasi/1.6.1/wasi-1.6.1.jar",
    "00a33534c3f5188da5408610f84b6f6811439d5083a220b1de69ca1bcebfcbb5",
  ],
  [
    "com/dylibso/chicory/wasm/1.6.1/wasm-1.6.1.jar",
    "082c7403f8585655299de88abcc239e30db37209f774208d5bc9bfd05a077831",
  ],
  [
    "com/dylibso/chicory/log/1.6.1/log-1.6.1.jar",
    "e9f10c5b28af78f12e7fb49c79b1e89140588fa7942f32ccac9d94400eb858ac",
  ],
  [
    "org/msgpack/msgpack-core/0.9.11/msgpack-core-0.9.11.jar",
    "031b780833e8766fecb2af629bc04f2eb5d2c2b1e17475b9b6b8a81f932aea31",
  ],
  [
    "org/apache/logging/log4j/log4j-api/2.23.0/log4j-api-2.23.0.jar",
    "ff1a58a39df66d55534de744eb97225d4f7665482e73988a496681f5f2744938",
  ],
] as const;

/** Bundle the SDK facade against the Java host supplied by ServerAdapter. */
export async function bundleJavaRuntime(c: Config): Promise<string> {
  const result = await build({
    entryPoints: [c.entry],
    bundle: true,
    write: false,
    format: "iife",
    platform: "neutral",
    target: "es2020",
    sourcemap: "inline",
    logLevel: "silent",
    plugins: [
      {
        name: "rimeweave-java-runtime",
        setup(builder) {
          builder.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "rimeweave-java",
          }));
          builder.onLoad({ filter: /.*/, namespace: "rimeweave-java" }, () => ({
            contents:
              "export const world = globalThis.__rimeweaveNative.world; export const system = globalThis.__rimeweaveNative.system;",
            loader: "js",
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}

/**
 * Compile and package the embeddable runtime. A platform entrypoint must instantiate
 * Runtime with a real Host and call tick() on the game server thread.
 */
export function javaRuntime(c: Config, js: string, _target: "fabric" | "neoforge"): Files {
  const root = resolve(import.meta.dirname, "..", "..");
  const source = join(root, "runtime", "java", "src", "dev", "rimeweave", "Runtime.java");
  const adapter = join(root, "runtime", "java", "src", "dev", "rimeweave", "ServerAdapter.java");
  const cache = join(c.root, ".rimeweave", "java-runtime");
  mkdirSync(cache, { recursive: true });
  const jars = dependencies.map(([url, digest]) => {
    const jar = join(cache, digest + ".jar");
    if (!existsSync(jar) || sha256(readFileSync(jar)) !== digest) {
      const tmp = jar + "." + process.pid + ".tmp";
      execFileSync(
        "curl",
        [
          "-q",
          "-fsSL",
          "--max-time",
          "90",
          "-o",
          tmp,
          "https://repo.maven.apache.org/maven2/" + url,
        ],
        { stdio: "inherit" },
      );
      if (sha256(readFileSync(tmp)) !== digest) throw Error("Dependency checksum mismatch: " + url);
      renameSync(tmp, jar);
    }
    return jar;
  });
  const key = sha256(Buffer.concat([readFileSync(source), readFileSync(adapter)])).slice(0, 20);
  const dir = join(cache, key);
  if (!existsSync(join(dir, "dev", "rimeweave", "Runtime.class"))) {
    mkdirSync(dir, { recursive: true });
    execFileSync(
      "javac",
      [
        "-encoding",
        "UTF-8",
        "--release",
        "21",
        "-cp",
        jars.join(delimiter),
        "-d",
        dir,
        source,
        adapter,
      ],
      {
        stdio: "inherit",
      },
    );
  }
  // The engine is private to each mod. NeoForge modules cannot share the same
  // embedded packages, and different mods may carry different engine versions.
  const pkg = "rimeweave.mod_" + c.id;
  const prefix = "rimeweave-engine/" + c.id + "/";
  const bootstrap = `package ${pkg};
public final class Bootstrap {
  public static void register(String target, String id) throws Exception {
    ClassLoader parent = Bootstrap.class.getClassLoader();
    ClassLoader engine = new ClassLoader(parent) {
      @Override protected synchronized Class<?> loadClass(String name, boolean resolve) throws ClassNotFoundException {
        boolean local = name.startsWith("dev.rimeweave.") ||
          name.startsWith("io.github.stefanrichterhuber.quickjswasmjava.") ||
          name.startsWith("com.dylibso.chicory.") || name.startsWith("org.msgpack.");
        if (!local) return super.loadClass(name,resolve);
        Class<?> value = findLoadedClass(name);
        if (value == null) value = findClass(name);
        if (resolve) resolveClass(value);
        return value;
      }
      @Override protected Class<?> findClass(String name) throws ClassNotFoundException {
        String path = "${prefix}" + name.replace('.', '/') + ".class";
        try (java.io.InputStream in = getParent().getResourceAsStream(path)) {
          if (in == null) throw new ClassNotFoundException(name);
          byte[] bytes = in.readAllBytes();
          return defineClass(name, bytes, 0, bytes.length);
        } catch (java.io.IOException e) { throw new ClassNotFoundException(name,e); }
      }
      @Override public java.net.URL getResource(String name) {
        java.net.URL own = getParent().getResource("${prefix}" + name);
        return own != null ? own : getParent().getResource(name);
      }
    };
    Class.forName("dev.rimeweave.ServerAdapter", true, engine)
      .getMethod("register",String.class,String.class).invoke(null,target,id);
  }
}`;
  const bootstrapDir = join(cache, "bootstrap-" + sha256(Buffer.from(bootstrap)).slice(0, 20));
  const bootstrapFile = join(bootstrapDir, pkg.replaceAll(".", "/"), "Bootstrap.class");
  if (!existsSync(bootstrapFile)) {
    mkdirSync(bootstrapDir, { recursive: true });
    const file = join(bootstrapDir, "Bootstrap.java");
    writeFileSync(file, bootstrap);
    execFileSync("javac", ["-encoding", "UTF-8", "--release", "21", "-d", bootstrapDir, file], {
      stdio: "inherit",
    });
  }
  const files: Files = {};
  for (const jar of jars) {
    // Minecraft supplies Log4j. Bundling it would conflict with the loader's logging module.
    if (jar === jars[jars.length - 1]) continue;
    const engine = unzipSync(readFileSync(jar));
    for (const [name, bytes] of Object.entries(engine)) {
      if (!name.startsWith("META-INF/") && name !== "module-info.class" && !name.endsWith("/")) {
        if (files[prefix + name]) throw Error("Duplicate dependency entry " + name);
        files[prefix + name] = bytes;
      }
    }
  }
  const classDir = join(dir, "dev", "rimeweave");
  for (const name of readdirSync(classDir)) {
    if (name.endsWith(".class"))
      files[prefix + "dev/rimeweave/" + name] = readFileSync(join(classDir, name));
  }
  files[pkg.replaceAll(".", "/") + "/Bootstrap.class"] = readFileSync(bootstrapFile);
  files[pkg.replaceAll(".", "/") + "/Bootstrap$1.class"] = readFileSync(
    bootstrapFile.replace("Bootstrap.class", "Bootstrap$1.class"),
  );
  files["data/" + c.id + "/rimeweave/main.js"] = js;
  for (const name of readdirSync(join(root, "runtime", "java", "licenses"))) {
    files["META-INF/licenses/" + name] = readFileSync(
      join(root, "runtime", "java", "licenses", name),
    );
  }
  return files;
}
