import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("Java AOT heap preserves reachable closures and reclaims cycles and dead WeakMap entries", () => {
  const dir = mkdtempSync(join(tmpdir(), "rimeweave-aot-heap-"));
  try {
    const headers = join(import.meta.dirname, "../runtime/java-aot");
    const exe = join(dir, process.platform === "win32" ? "heap.exe" : "heap");
    writeFileSync(
      join(dir, "heap.cpp"),
      `#include "native.hpp"
#include <cassert>

int main() {
  Heap heap;
  current = &heap;
  heap.global = obj();
  installCollections(heap.global);
  V map = set(heap.global, "map", construct(get(heap.global, "WeakMap"), {}));
  heap.collect();
  const auto baseline = heap.nodes.size();

  V keep = set(heap.global, "keep", obj());
  call(get(map, "set"), map, {keep, obj()});
  heap.jobs.push_back(fn([](V,V,const Args&){return V();}));
  V env = frame({});
  V key = bindLocal(env, "key", obj());
  heap.jobs.push_back(fn([](V env, V, const Args &) { return slot(env, "key"); }, env));
  V value = obj();
  set(value, "key", key); // This back-reference alone must not keep the key alive.
  call(get(map, "set"), map, {key, value});
  set(value, "child", obj());
  set(get(value, "child"), "tag", 42);
  heap.collect();
  const auto live = heap.nodes.size();

  for (int round = 0; round < 16; ++round) {
    V a = obj(), b = obj();
    set(a, "peer", b);
    set(b, "peer", a);
    heap.collect();
    assert(heap.nodes.size() == live);
    V captured = call(heap.jobs.at(1), {}, {});
    assert(eq(captured, key));
    V found = call(get(map, "get"), map, {captured});
    assert(eq(get(get(found, "child"), "tag"), 42));
    assert(eq(found, value) && eq(get(found, "key"), key));
  }

  heap.jobs.clear();
  heap.collect();
  assert(map.p->entries.size() == 1 && eq(map.p->entries[0].first, keep));
  eraseKey(heap.global, "keep");
  heap.collect();
  assert(map.p->entries.empty());
  assert(heap.nodes.size() == baseline);
}`,
    );
    execFileSync("clang++", ["-std=c++20", "-I", headers, "heap.cpp", "-o", exe], {
      cwd: dir,
      timeout: 60_000,
    });
    execFileSync(exe, { cwd: dir, timeout: 10_000 });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
