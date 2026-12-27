import { defineLootTable } from "../sdk/loot.mts";
import test from "node:test";
import assert from "node:assert/strict";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { bedrockGameSource } from "../lib/platforms/bedrock/runtime/game-source.mts";
import type { Player } from "../sdk/runtime.d.mts";

test("player access uses real equipment slots and preserves existing stack data during swaps", () => {
  const enchanted = { typeId: "minecraft:diamond_sword", amount: 1, lore: ["custom"] };
  const shield = { typeId: "minecraft:shield", amount: 1, tag: "keep" };
  const bag = new Map<number, any>([[4, enchanted]]);
  const slots = new Map<string, any>([["Offhand", shield]]);
  const displays: unknown[] = [];
  let mode = "Survival",
    rotation = { x: 0, y: 0 },
    experience = 3,
    levels = 2;
  const inventory = {
    size: 36,
    getItem(index: number) {
      return bag.get(index);
    },
    setItem(index: number, value: unknown) {
      bag.set(index, value);
    },
  };
  const equipment = {
    getEquipment(slot: string) {
      return slots.get(slot);
    },
    setEquipment(slot: string, value: unknown) {
      slots.set(slot, value);
      return true;
    },
  };
  const commands: string[] = [];
  const actor = {
    runCommand(command: string) { commands.push(command); },
    id: "player",
    typeId: "minecraft:player",
    name: "Alex",
    selectedSlotIndex: 0,
    isSneaking: true,
    isSprinting: false,
    isSwimming: false,
    isOnGround: true,
    get level() {
      return levels;
    },
    get xpEarnedAtCurrentLevel() {
      return experience;
    },
    totalXpNeededForNextLevel: 11,
    addExperience(n: number) {
      experience += n;
    },
    addLevels(n: number) {
      levels += n;
    },
    getGameMode() {
      return mode;
    },
    setGameMode(value: string) {
      mode = value;
    },
    getRotation() {
      return rotation;
    },
    setRotation(value: typeof rotation) {
      rotation = value;
    },
    onScreenDisplay: {
      setActionBar(text: string) {
        displays.push(text);
      },
      setTitle(text: string, options: unknown) {
        displays.push([text, options]);
      },
    },
    getComponent(type: string) {
      return type === "minecraft:equippable"
        ? equipment
        : type === "minecraft:inventory"
          ? { container: inventory }
          : undefined;
    },
    getHeadLocation() {
      return { x: 0, y: 1, z: 0 };
    },
    getTags() {
      return ["test"];
    },
    addTag() {
      return true;
    },
    removeTag() {
      return true;
    },
  };
  const getNative = new Function(
    "nativeWorld",
    "createGameAccess",
    "ItemStack",
    "toolItemSnapshot",
    bedrockGameSource.replace("__RIMEWEAVE_GAME_MODE_STYLE__", "capitalized") +
      "\nreturn gameAccess;",
  );
  class NativeStack {
    constructor(publicType: string, publicCount: number) {
      Object.assign(this, { typeId: publicType, amount: publicCount });
    }
  }
  const access: ReturnType<typeof createGameAccess> = getNative(
    { getEntity: (id: string) => (id === "player" ? actor : undefined) },
    createGameAccess,
    NativeStack,
    (stack: any) => stack && { typeId: stack.typeId, count: stack.amount },
  );
  const player: Player = access.getPlayer("player")!;
  player.giveLoot(defineLootTable({ id: "gems", drops: ["minecraft:diamond"] }));
  assert.throws(() => player.giveLoot(defineLootTable({ id: "legacy:chests/reward", drops: [] })), /Invalid loot table ID/);
  assert.deepEqual(commands, ['loot give @s loot "rimeweave/gems"']);
  assert.equal(access.getPlayer("missing"), undefined);
  assert.deepEqual(player.equipment.get("offhand"), { typeId: shield.typeId, count: 1 });
  assert.equal(player.equipment.swap("offhand", 4), true);
  assert.equal(slots.get("Offhand"), enchanted);
  assert.equal(bag.get(4), shield);
  player.equipment.set("head", { typeId: "minecraft:iron_helmet", count: 1 });
  assert.equal(slots.get("Head").typeId, "minecraft:iron_helmet");
  assert.equal(player.equipment.set("head", { typeId: "minecraft:stone", count: 2 }), false);
  player.selectedSlot = 5;
  assert.equal(actor.selectedSlotIndex, 5);
  assert.throws(() => {
    player.selectedSlot = 9;
  }, /hotbar slot/);
  player.gameMode = "adventure";
  assert.equal(mode, "Adventure");
  assert.equal(player.gameMode, "adventure");
  assert.equal(player.movement.sneaking, true);
  player.addExperience(2);
  player.addLevels(1);
  assert.deepEqual(player.experience, { level: 3, points: 5, nextLevelPoints: 11 });
  player.lookAt({ x: 1, y: 1, z: 0 });
  assert.equal(rotation.y, 270);
  assert.deepEqual(player.tags, ["test"]);
  player.actionBar("Ready");
  player.title("Stage 2", { stayTicks: 15 });
  assert.deepEqual(displays, [
    "Ready",
    ["Stage 2", { subtitle: "", fadeInDuration: 10, stayDuration: 15, fadeOutDuration: 20 }],
  ]);
});
