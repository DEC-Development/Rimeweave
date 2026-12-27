import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { nativeCpp } from "../lib/platforms/java/runtime/native.mts";

test("Java AOT resumes generators and async closures across collection and closes iterators", () => {
  const source = nativeCpp(`(() => {
    function* cooldown() { const frame = yield 1; return frame.delay; }
    function* skill() { return yield* cooldown(); }
    const runner = skill();
    if (runner.next().value !== 1) throw Error('start');
    let closed = 0;
    function* forever() { try { while (true) yield 1; } finally { closed++; } }
    for (const x of forever()) break;
    if (closed !== 1) throw Error('iterator close');
    const a = [1], m = new Map([[1,2],[2,3]]), s = new Set([1,2]);
    let log = '';
    for (const v of a) { log += v; if (v === 1) a.push(3); }
    for (const [k,v] of m) { log += k; if (k === 1) { m.delete(2); m.set(3,4); } }
    for (const v of s) { log += v; if (v === 1) { s.delete(2); s.add(3); } }
    if (log !== '131313') throw Error('mutation ' + log);
    const task = { delay: 4, async run() {
      let i = 0;
      do { i++; await new Promise(r => globalThis.resume = r); } while (i < 2);
      const result = runner.next({delay: this.delay + i});
      if (!result.done) throw Error('delegation');
      return result.value;
    }};
    task.run().then(v => globalThis.result = v, e => globalThis.failure = e);
    let hits = 0;
    const source = {get x() { hits++; return 8; }};
    const v = {x:1,y:2,z:3};
    Object.setPrototypeOf(v, {set x(value) { hits++; }});
    Object.defineProperties(v, Object.getOwnPropertyDescriptors(v));
    v.x = 9;
    if (v.x !== 9 || hits) throw Error('own data property');
    const copy = Object.defineProperties({}, Object.getOwnPropertyDescriptors(source));
    if (hits || copy.x !== 8 || hits !== 1) throw Error('getter');
    Object.getOwnPropertyDescriptors = function(obj) { return {x:{value:obj.y}}; };
    if (Object.defineProperties({}, Object.getOwnPropertyDescriptors(v)).x !== 2) throw Error('override');
  })();`);
  const dir = mkdtempSync(join(tmpdir(), "rimeweave-suspend-"));
  try {
    const exe = join(dir, process.platform === "win32" ? "run.exe" : "run");
    writeFileSync(
      join(dir, "run.cpp"),
      source.replace(
        '#include "jni.hpp"',
        `
#include <cstdio>
int main() {
  Heap heap;
  current = &heap;
  heap.global = obj();
  install(heap.global);
  try {
    gameplay(heap.global);
    for (int i = 0; i < 2; ++i) {
      heap.collect();
      call(get(heap.global, "resume"), V(), {});
      drainJobs();
    }
    if (!eq(get(heap.global, "result"), 6)) throw get(heap.global, "failure");
  } catch (V error) {
    fprintf(stderr, "%s\\n", error.str().c_str());
    return 1;
  }
}`,
      ),
    );
    const headers = join(import.meta.dirname, "../runtime/java-aot");
    execFileSync("clang++", ["-std=c++20", "-I", headers, "run.cpp", "-o", exe], {
      cwd: dir,
      timeout: 60000,
    });
    execFileSync(exe, { cwd: dir, timeout: 10000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
