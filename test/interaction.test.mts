import assert from "node:assert/strict";
import test from "node:test";
import { blockInteraction } from "../sdk/interaction.mts";
import type { ScriptPlayer } from "../sdk/script.mts";

function playerHolding(typeId?: string) {
  const taken: unknown[] = [];
  const player = {
    gameMode: "survival",
    equipment: {
      get(slot: string) {
        assert.equal(slot, "mainhand");
        return typeId === undefined ? undefined : { typeId, count: 2 };
      },
    },
    inventory: {
      take(item: unknown, count?: number) {
        taken.push([item, count]);
        return true;
      },
    },
  } as ScriptPlayer;
  return { player, taken };
}

test("an empty main hand gives no interaction item", () => {
  const { player } = playerHolding();
  assert.equal(blockInteraction(player).item, undefined);
});

test("interaction items match the full ID and consume one of that type", () => {
  const { player, taken } = playerHolding("dec:bone_meal");
  const { item } = blockInteraction(player);
  assert.ok(item);
  assert.equal(item.typeId, "dec:bone_meal");
  assert.equal(item.is("minecraft:bone_meal"), false);
  assert.equal(item.is("dec:bone_meal"), true);
  item.consume();
  assert.deepEqual(taken, [[{ typeId: "dec:bone_meal" }, 1]]);
});

test("using an interaction item in creative leaves the inventory alone", () => {
  const { player, taken } = playerHolding("minecraft:bone_meal");
  player.gameMode = "creative";
  const { item } = blockInteraction(player);
  assert.ok(item);
  assert.ok(item.is("minecraft:bone_meal"));
  item.consume();
  assert.deepEqual(taken, []);
});
