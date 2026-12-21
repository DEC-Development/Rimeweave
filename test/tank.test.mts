import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { Chassis, Turret } from "../examples/frostfang/src/drive.mts";
import { vec, type Vector3 } from "../sdk/game.mts";
import { signal, projectileSignals } from "./bedrock-signals.mts";

test("equal track speeds go straight, opposite speeds pivot in place", () => {
  const chassis = new Chassis();
  for (let i = 0; i < 20; i++) chassis.drive(1, 0);
  assert.equal(chassis.yaw, 0);
  assert.equal(chassis.leftSpeed, chassis.rightSpeed);

  chassis.drive(1, 1);
  assert.ok(chassis.leftSpeed > chassis.rightSpeed && chassis.yaw > 0);

  for (let i = 0; i < 20; i++) chassis.drive(0, 0);
  const angle = chassis.yaw;
  const pivot = chassis.drive(0, -1);
  assert.ok(chassis.yaw < angle && Math.hypot(pivot.x, pivot.z) === 0);
  assert.equal(chassis.leftSpeed, -chassis.rightSpeed);
});

test("turret slews independently across the yaw boundary and respects pitch limits", () => {
  const turret = new Turret();
  turret.aimAt({ yaw: 270, pitch: 90 });
  assert.equal(turret.yaw, -6);
  assert.equal(turret.pitch, 3);
  for (let i = 0; i < 20; i++) turret.aimAt({ yaw: 270, pitch: 90 });
  assert.equal(turret.pitch, 10);
  turret.yaw = 179;
  turret.aimAt({ yaw: -179, pitch: 0 });
  assert.equal(turret.yaw, -179);
});

test("packaged tank drives, fires sideways, reloads and checks the muzzle for walls", async () => {
  const [file] = await build(resolve("examples/frostfang"), "bedrock", false);
  const files = unzipSync(readFileSync(file));
  const actor = JSON.parse(strFromU8(files["frostfang_BP/entities/tank.json"]))["minecraft:entity"];
  assert.ok(actor.components["minecraft:rideable"]);
  assert.ok(!actor.components["minecraft:input_ground_controlled"]);
  const init = signal(),
    timers = new Map<number, () => void>();
  let now = 0,
    serial = 0,
    angle = 0,
    sounds = 0,
    damage = 0,
    wall = false,
    mounted = false;
  function advance(n: number) {
    while (n-- > 0) {
      now++;
      for (const fn of [...timers.values()]) fn();
    }
  }
  const zero = vec.of(0, 0, 0);
  const common = {
    isValid: true,
    location: zero,
    dimension: { id: "minecraft:overworld" },
    getVelocity: () => zero,
    getViewDirection: () => vec.of(0, 0, 1),
    getDynamicProperty: () => undefined,
    getComponent: (_key: string): unknown => undefined,
  };
  const player = {
    ...common,
    id: "p",
    name: "P",
    typeId: "minecraft:player",
    inputInfo: { getMovementVector: () => ({ x: 0, y: 1 }) },
    getRotation: () => ({ x: 0, y: angle }),
    getComponent: (key: string): unknown =>
      key === "minecraft:riding" && mounted ? { entityRidingOn: hull } : undefined,
    getHeadLocation: () => vec.of(0, 1.6, 0),
    onScreenDisplay: { setActionBar() {} },
    getGameMode: () => "survival",
  };
  let speed = zero;
  const hull = {
    ...common,
    id: "t",
    typeId: "frostfang:tank",
    getComponent: (key: string): unknown =>
      key === "minecraft:rideable"
        ? {
            addRider() {
              mounted = true;
              return true;
            },
            getRiders: () => (mounted ? [player] : []),
          }
        : undefined,
    getRotation: () => ({ x: 0, y: 0 }),
    setRotation(r: { y: number }) {
      assert.equal(r.y, 0);
    },
    clearVelocity() {
      speed = zero;
    },
    applyImpulse(v: Vector3) {
      speed = v;
    },
    setProperty() {},
    getProperty: () => 0,
  };
  const target = {
    ...common,
    id: "v",
    typeId: "minecraft:zombie",
    location: vec.of(-5, 1, 4),
    getComponent: () => ({ currentValue: 80, effectiveMax: 80 }),
    applyDamage(n: number) {
      damage += n;
      return true;
    },
  };
  const block = {
    location: vec.of(0, 0, 4),
    typeId: "minecraft:stone",
    permutation: { getAllStates: () => ({}) },
  };
  const dim = {
    getEntities: ({ type }: { type: string }) =>
      type === hull.typeId && mounted ? [hull] : type ? [] : [player, hull],
    spawnEntity(_id: string, p: Vector3) {
      hull.location = p;
      return hull;
    },
    getBlockFromRay(_p: Vector3, d: Vector3) {
      if (d.y === -1) return { block, faceLocation: zero };
      if (wall)
        return {
          block: { ...block, location: vec.of(-1, 1, 4) },
          faceLocation: vec.of(0, 0.75, 0),
        };
    },
    getEntitiesFromRay(p: Vector3, d: Vector3) {
      assert.ok(d.x < -0.99);
      return p.x < -3 || wall ? [{ entity: target, distance: 1.5 }] : [];
    },
    spawnParticle() {},
    playSound() {
      sounds++;
    },
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__tank = {
    world: {
      beforeEvents: { worldInitialize: init },
      afterEvents: { ...projectileSignals(), entityRemove: signal() },
      getAllPlayers: () => [],
      getEntity: (id: string) => [player, hull, target].find((e) => e.id === id),
      getDimension: (id: string) => (id === "overworld" ? dim : { getEntities: () => [] }),
    },
    system: {
      get currentTick() {
        return now;
      },
      afterEvents: { scriptEventReceive: signal() },
      runInterval(fn: () => void) {
        timers.set(++serial, fn);
        return serial;
      },
      clearRun(id: number) {
        timers.delete(id);
      },
    },
  };
  const url = (s: string) => "data:text/javascript;base64," + Buffer.from(s).toString("base64");
  try {
    const api = url(
      "export const {world,system}=globalThis.__tank;export class MolangVariableMap{setFloat(){}}export class ItemStack{} export class BlockPermutation{}",
    );
    const js = strFromU8(files["frostfang_BP/scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + api + '"',
    );
    await import(url(js));
    let use!: () => void;
    init.fire({
      blockComponentRegistry: { registerCustomComponent() {} },
      itemComponentRegistry: {
        registerCustomComponent(id: string, callbacks: { onUse: (e: unknown) => void }) {
          if (id.endsWith("rw_item_tank_key"))
            use = () =>
              callbacks.onUse({
                source: player,
                itemStack: { typeId: "frostfang:tank_key", amount: 1 },
              });
        },
      },
    });
    use();
    advance(1);
    assert.ok(mounted);
    angle = 90;
    advance(22);
    assert.ok(speed.z > 0 && speed.x === 0);
    use();
    assert.equal(damage, 0);
    advance(2);
    assert.equal(damage, 36);
    use();
    advance(1);
    assert.equal(sounds, 2);
    advance(40);
    wall = true;
    use();
    advance(1);
    assert.equal(sounds, 4);
    assert.equal(damage, 36);
  } finally {
    delete globals.__tank;
  }
});
