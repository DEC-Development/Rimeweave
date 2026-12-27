import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createScriptActions, type ScriptClock } from "../sdk/script-actions.mts";
import type { ActionHost } from "../sdk/script.mts";

for (const stop of ["cancelAction", "dispose"]) {
  test(`${stop} releases the timer and stops a suspended action`, async () => {
    const timers = new Map<number, () => void>();
    let next = 0;
    const clock: ScriptClock = {
      runInterval(fn) {
        timers.set(++next, fn);
        return next;
      },
      clearRun(id) {
        timers.delete(id);
      },
    };
    const actions = createScriptActions(() => clock, () => {});
    const host = {} as ActionHost;
    actions.host(host, { key: "actor", valid: () => true });
    const log: string[] = [];
    host.run(async (self) => {
      try {
        await self.waitTicks(1);
        log.push("resumed");
      } finally {
        log.push("cleanup");
      }
    });
    assert.equal(host.busy, true);
    assert.equal(timers.size, 1);

    if (stop === "cancelAction") host.cancelAction();
    else actions.dispose();
    assert.equal(host.busy, false);
    assert.equal(timers.size, 0);
    await setImmediate();
    assert.deepEqual(log, ["cleanup"]);
  });
}
