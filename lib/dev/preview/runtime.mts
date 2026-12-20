import { layoutHud, resolveHud } from "../../../sdk/ui/layout.mts";
import { build as bundle } from "esbuild";
import { mkdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { debugBundlePath, eventRuntimePath, particleManagerRuntimePath } from "../../project/paths.mts";
import type { Config } from "../../project/types.mts";
import { entityEntry } from "../../compiler/entities/entry.mts";
import { projectSources } from "../../compiler/source.mts";

/** Executes project logic against one simulated player on a deterministic tick clock. */
export async function previewRuntime(c: Config, ticks: number, profile = false) {
  if (!Number.isInteger(ticks) || ticks < 1 || ticks > 100000)
    throw Error("Expected 1–100000 ticks");
  let current = 0,
    nextId = 1;
  const durations: number[] = [];
  const callbackTicks: number[] = [];
  const calls = { getPlayers: 0, worldMessage: 0, playerMessage: 0, command: 0 };
  const timers = new Map<number, { callback: () => void; interval: number; next: number }>();
  const player = {
    id: "preview-player",
    name: "Alex",
    sendMessage(message: string) {
      calls.playerMessage++;
      if (!profile) console.log(`[${current}] Alex: ${message}`);
    },
    runCommand(command: string) {
      calls.command++;
      if (!profile) console.log(`[${current}] Alex command: ${command}`);
    },
  };
  const api = {
    mount(def: import("../../../sdk/ui/index.mts").HudDefinition) {
      const frame = resolveHud(layoutHud(def),def.state);
      if (!profile) console.log(`[${current}] HUD ${def.id} preview: ${frame.draw.length} layers`);
      return () => { if(!profile)console.log(`[${current}] unmounted HUD ${def.id}`); };
    },
    openScreen(target: { id: string }, screen: { id: string }) {
      if (!profile) console.log(`[${current}] ${target.id} open screen ${screen.id}`);
    },
    world: {
      sendMessage(message: string) {
        calls.worldMessage++;
        if (!profile) console.log(`[${current}] world: ${message}`);
      },
      spawnEntity() {
        throw new Error("Entity spawning is not available in the Node preview");
      },
      spawnParticle() { throw new Error("Particles require a game runtime"); },
      getEntities() {
        throw new Error("Entity queries require a game runtime");
      },
      __watchEntityEvents() {
        throw new Error("Entity code bindings require a game runtime");
      },
      getPlayers() {
        calls.getPlayers++;
        return [player];
      },
    },
    system: {
      runInterval(callback: () => void, interval: number) {
        if (typeof callback !== "function" || !Number.isInteger(interval) || interval < 1)
          throw Error("Invalid interval");
        const id = nextId++;
        timers.set(id, { callback, interval, next: current + interval });
        return id;
      },
      clearRun(id: number) {
        timers.delete(id);
      },
    },
  };
  const entry = await prepareRuntimePreview(c);
  const globals = globalThis as typeof globalThis & { __rimeweavePreview?: typeof api };
  const require = createRequire(import.meta.url);
  const methods = ["log", "info", "warn", "error", "debug"] as const;
  const original = methods.map((method) => console[method]);
  if (profile) for (const method of methods) console[method] = () => {};
  try {
    globals.__rimeweavePreview = api;
    require(entry);
    for (current = 1; current <= ticks; current++) {
      for (const [id, timer] of [...timers]) {
        if (timers.get(id) !== timer || timer.next > current) continue;
        timer.next = current + timer.interval;
        if (profile) {
          const start = performance.now();
          timer.callback();
          durations.push(performance.now() - start);
          callbackTicks.push(current);
        } else timer.callback();
      }
    }
    if (profile) {
      const sorted = [...durations].sort((a, b) => a - b);
      const total = durations.reduce((sum, ms) => sum + ms, 0);
      const p = (ratio: number) => sorted[Math.max(0, Math.ceil(sorted.length * ratio) - 1)] ?? 0;
      // Evenly sample actual callback observations in execution order.
      const count = Math.min(durations.length, 100);
      const callbackSamples = Array.from({ length: count }, (_, index) => {
        const position =
          count <= 1 ? 0 : Math.floor((index * (durations.length - 1)) / (count - 1));
        return {
          callback: position + 1,
          tick: callbackTicks[position],
          durationMs: durations[position],
        };
      });
      original[0](
        JSON.stringify(
          {
            environment: "Node preview with one simulated player",
            ticks,
            callbacks: durations.length,
            totalCallbackMs: total,
            meanCallbackMs: total / (durations.length || 1),
            p95CallbackMs: p(0.95),
            maxCallbackMs: p(1),
            callbackSamples,
            apiCalls: calls,
          },
          null,
          2,
        ),
      );
    }
  } finally {
    if (profile)
      methods.forEach((method, index) => {
        console[method] = original[index];
      });
    delete globals.__rimeweavePreview;
    delete require.cache[entry];
    unlinkSync(entry);
  }
}

export async function prepareRuntimePreview(c: Config): Promise<string> {
  const registry = entityEntry(c);
  const entry = debugBundlePath(c, "preview");
  mkdirSync(join(c.root, ".rimeweave"), { recursive: true });
  await bundle({
    entryPoints: [c.entry],
    outfile: entry,
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "es2022",
    sourcemap: "inline",
    logLevel: "silent",
    inject: registry.inject,
    plugins: [
      projectSources(c,"runtime"),
      ...registry.plugins,
      {
        name: "rimeweave-preview",
        setup(b) {
          b.onResolve({ filter: /^@dec-development\/rimeweave\/runtime$/ }, () => ({
            path: "runtime",
            namespace: "preview",
          }));
          b.onLoad({ filter: /.*/, namespace: "preview" }, () => ({
            contents: `export const world = globalThis.__rimeweavePreview.world;
export const hud={mount:globalThis.__rimeweavePreview.mount,open:globalThis.__rimeweavePreview.openScreen,show(){},update(){},hide(){}};
import {createParticleManager} from ${JSON.stringify(particleManagerRuntimePath.replaceAll("\\", "/"))};
export const system = globalThis.__rimeweavePreview.system;
export const particles = createParticleManager({spawn:world.spawnParticle},system);
world.spawnParticle=particles.spawn;
import {createGameEvents} from ${JSON.stringify(eventRuntimePath.replaceAll("\\", "/"))};
export const action = body => body;
export const events = createGameEvents({supports(){return false;},subscribe(){throw new Error("Game events require a game runtime");}});
export const entities = {defineStates(){},bind(){throw new Error("Entity code bindings require a game runtime");},dispose(){}};`,
            loader: "js",
            resolveDir: c.root,
          }));
        },
      },
    ],
  });
  return entry;
}
