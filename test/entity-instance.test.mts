import test from "node:test";
import assert from "node:assert/strict";
import { createDataStore } from "../sdk/data-store.mts";
import { entity } from "../sdk/entity.mts";
import type { Entity } from "../sdk/runtime.d.mts";

const base = { health: 10, size: { width: 1, height: 1 } };

function nativeEntity(state?: string) {
  return { state, data: createDataStore(new Map<string, string | null>()) } as Entity;
}

test("entity traits update stored state before the interaction callback reads computed values", () => {
  const seen: [string, number][] = [];
  const orb = entity("orb", {
    ...base,
    state: { charge: [0, 1, 2] },
    computed: { power: self => self.state.charge * 10 },
    traits: [{ on: { interact(self) { self.state.charge++; } } }],
    on: { interact(self) { seen.push([self.definition.id, self.computed.power]); } },
  });

  const interact = orb.events!.interact.run!;
  const first = nativeEntity();
  interact(first);
  interact({ ...first });
  interact(nativeEntity());
  assert.deepEqual(seen, [["orb", 10], ["orb", 20], ["orb", 10]]);
});

test("action callbacks share instance state and preserve the native action name", () => {
  const seen: [string, boolean][] = [];
  const guard = entity("guard", {
    ...base,
    state: { energy: [0, 1] },
    computed: { ready: self => self.state.energy > 0 },
    actions: {
      charge: {
        onEnter(self) {
          assert.equal(self.definition.id, "guard");
          assert.equal(self.computed.ready, false);
          self.state.energy++;
        },
      },
    },
    on: { hurt(self, current) { seen.push([current, self.computed.ready]); } },
  });

  const actor = nativeEntity("charge");
  guard.stateMachine!.states.charge.onEnter!(actor);
  guard.events!.hurt.run!(actor);
  assert.deepEqual(seen, [["charge", true]]);
  assert.equal(actor.state, "charge");
});

test("action callbacks without a state schema read the native state string", () => {
  let state: string | undefined;
  const scout = entity("scout", {
    ...base,
    actions: { patrol: { onTick(self) { state = self.state; } } },
  });
  scout.stateMachine!.states.patrol.onTick!(nativeEntity("patrol"));
  assert.equal(state, "patrol");
});
