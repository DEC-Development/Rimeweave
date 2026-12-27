import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { unzipSync, zipSync } from "fflate";
import type { Files } from "../../build/artifacts.mts";
import type { Config } from "../../project/types.mts";
import { java1211 } from "../java/versions/1.21.1.mts";

const version = java1211.forge.version;
const mdkHash = "8b49764ade9baeab06285dff7dcc13b860aec819cda117f24f15e51088dc23ab";
const sha = (data: Uint8Array) => createHash("sha256").update(data).digest("hex");

/** Forge's actual MDK wrapper and official mappings produce the distributable mod classes. */
export function compileForge(c: Config, dir: string, files: Files, runtime: boolean) {
  const cache = join(c.root, ".rimeweave", "forge-toolchain");
  mkdirSync(cache, { recursive: true });
  const mdk = join(cache, `forge-1.21.1-${version}-mdk.zip`);
  if (!existsSync(mdk) || sha(readFileSync(mdk)) !== mdkHash) {
    execFileSync(
      "curl",
      [
        "-q",
        "-fsSL",
        "--max-time",
        "120",
        "-o",
        mdk,
        `https://maven.minecraftforge.net/net/minecraftforge/forge/1.21.1-${version}/forge-1.21.1-${version}-mdk.zip`,
      ],
      { stdio: "inherit" },
    );
    if (sha(readFileSync(mdk)) !== mdkHash) throw Error("Forge MDK checksum mismatch");
  }
  const archive = unzipSync(readFileSync(mdk));
  for (const path of [
    "gradle/wrapper/gradle-wrapper.jar",
    "gradle/wrapper/gradle-wrapper.properties",
  ]) {
    mkdirSync(join(dir, "gradle", "wrapper"), { recursive: true });
    writeFileSync(join(dir, path), archive[path]);
  }
  const prefix = "rimeweave-jvm/" + c.id + "/";
  if (runtime) {
    const api = Object.fromEntries(
      Object.entries(files)
        .filter(
          ([path, value]) =>
            path.startsWith(prefix) && path.endsWith(".rwclass") && typeof value !== "string",
        )
        .map(([path, value]) => [path.slice(prefix.length, -8) + ".class", value as Uint8Array]),
    );
    writeFileSync(join(dir, "runtime-api.jar"), zipSync(api));
  }
  writeFileSync(join(dir, "settings.gradle"), "rootProject.name='rimeweave-forge'\n");
  writeFileSync(
    join(dir, "build.gradle"),
    `plugins { id 'java'; id 'net.minecraftforge.gradle' version '7.0.42' }
version='1.0.0'
java.toolchain.languageVersion=JavaLanguageVersion.of(21)
minecraft { mappings channel: 'official', version: '1.21.1' }
repositories { minecraft.mavenizer(it); maven fg.forgeMaven; maven fg.minecraftLibsMaven; mavenCentral() }
dependencies { implementation minecraft.dependency('net.minecraftforge:forge:1.21.1-${version}'); ${runtime ? "compileOnly files('runtime-api.jar')" : ""} }
tasks.withType(JavaCompile).configureEach { options.encoding='UTF-8' }
`,
  );
  writeFileSync(
    join(dir, "gradle.properties"),
    "org.gradle.jvmargs=-Xmx2G\norg.gradle.parallel=false\nnet.minecraftforge.gradle.merge-source-sets=true\n",
  );
  execFileSync(
    "java",
    [
      "-classpath",
      join(dir, "gradle", "wrapper", "gradle-wrapper.jar"),
      "org.gradle.wrapper.GradleWrapperMain",
      "jar",
      "--no-daemon",
      "--console",
      "plain",
    ],
    { cwd: dir, stdio: "inherit", timeout: 900000 },
  );
}

export function forgeClasses(c: Config, dir: string, files: Files) {
  const jars = readdirSync(join(dir, "build", "libs")).filter(
    (n) => n.endsWith(".jar") && !n.endsWith("-sources.jar"),
  );
  if (jars.length !== 1) throw Error("Expected one Forge mod JAR, got " + jars.join(", "));
  const prefix = "rimeweave/mod_" + c.id + "/",
    engine = "rimeweave-jvm/" + c.id + "/";
  const archive = unzipSync(readFileSync(join(dir, "build", "libs", jars[0])));
  for (const [path, value] of Object.entries(archive)) {
    if (path.startsWith(prefix) && path.endsWith(".class")) files[path] = value;
    else if (path.startsWith("dev/rimeweave/ForgeServerAdapter") && path.endsWith(".class"))
      files[engine + path.slice(0, -6) + ".rwclass"] = value;
  }
  if (!files[prefix + "Entry.class"]) throw Error("Forge build omitted its native entry");
}
