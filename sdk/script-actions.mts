import type { system } from "./runtime.d.mts";
import type { ScriptActionOptions, ScriptResult } from "./script.mts";

export type ScriptClock = Pick<typeof system, "runInterval" | "clearRun">;
type Owner = { key: string; valid(): boolean };
type Task = { cancel(): void };

export function createScriptActions(
  getClock: () => ScriptClock,
  onCancelOwner: (key: string) => void,
) {
  const tasks = new Map<string, Map<string, Task>>();
  const canceled = Symbol("action canceled");

  function cancelOwner(key: string) {
    onCancelOwner(key);
    for (const task of [...(tasks.get(key)?.values() ?? [])]) task.cancel();
  }

  function host<T extends object>(self: T, owner: Owner) {
    function start(
      body: (self: T) => ScriptResult,
      explicit = false,
      { channel = "main", interrupt = false }: ScriptActionOptions = {},
    ) {
      if (typeof channel !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(channel))
        throw Error("Invalid script action channel: " + channel);
      const previous = active(channel);
      if (previous && !interrupt) return false;
      previous?.cancel();
      const register = (task: Task) => {
        let channels = tasks.get(owner.key);
        if (!channels) tasks.set(owner.key, channels = new Map());
        channels.set(channel, task);
      };
      const waits = new Set<() => void>();
      let closed = false;
      const task = {
        cancel() {
          closed = true;
          const channels = tasks.get(owner.key);
          if (channels?.get(channel) === task) {
            channels.delete(channel);
            if (!channels.size) tasks.delete(owner.key);
          }
          for (const stop of waits) stop();
        },
      };
      if (explicit) register(task);
      function waitTicks(ticks: number) {
        if (!Number.isSafeInteger(ticks) || ticks < 1)
          throw RangeError("Expected a positive tick count");
        if (active(channel) !== task) return Promise.reject(canceled);
        return new Promise<void>((resolve, reject) => {
          const clock = getClock();
          const timer = clock.runInterval(() => {
            try {
              if (!owner.valid()) return task.cancel();
            } catch {
              return task.cancel();
            }
            if (--ticks === 0) {
              clear();
              resolve();
            }
          }, 1);
          function clear() {
            clock.clearRun(timer);
            waits.delete(stop);
          }
          function stop() {
            clear();
            reject(canceled);
          }
          waits.add(stop);
        });
      }
      const context = Object.create(self, {
        waitTicks: {
          value(ticks: number) {
            if (!closed && !explicit && !active(channel)) register(task);
            return waitTicks(ticks);
          },
        },
      });
      try {
        const result = body(context);
        if (result && typeof result.then === "function") {
          if (!closed && !active(channel)) register(task);
          Promise.resolve(result).then(task.cancel, (error) => {
            task.cancel();
            if (error !== canceled) throw error;
          });
        } else task.cancel();
      } catch (error) {
        task.cancel();
        throw error;
      }
      return true;
    }
    function active(channel: string) {return tasks.get(owner.key)?.get(channel);}
    Object.defineProperties(self, {
      busy: { get: () => tasks.has(owner.key) },
      isBusy: { value: (channel = "main") => active(channel) !== undefined },
      run: { value: (body: (self: T) => ScriptResult, options?: ScriptActionOptions) => start(body, true, options) },
      cancelAction: { value: (channel = "main") => active(channel)?.cancel() },
      cancelActions: { value: () => cancelOwner(owner.key) },
    });
    return start;
  }

  return {
    host,
    cancelOwner,
    dispose() {
      for (const key of [...tasks.keys()]) cancelOwner(key);
    },
  };
}
