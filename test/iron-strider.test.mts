import test from "node:test";
import assert from "node:assert/strict";
import { Duel, Grip, skills, fights } from "../examples/iron-strider/src/duel.mts";
import { strider } from "../examples/iron-strider/src/warden.mts";
import { motion } from "../sdk/entity.mts";
import type { Entity, Player, Vector3 } from "../sdk/runtime.d.mts";

function arena(ground = true) {
  let state = "idle",
    hp = 320,
    blocked = false;
  const damage: number[] = [],
    broken: Vector3[] = [],
    effects: string[] = [],
    impulses: Vector3[] = [];
  const dimension = {
    id: "overworld",
    raycastBlock(origin: Vector3, direction: Vector3) {
      if (direction.y === -1 && ground && origin.y === 0.5) return { position: { ...origin, y: 0 } };
      return blocked ? { position: { x: 0, y: 0, z: 0 } } : undefined;
    },
    getBlock(p: Vector3) {
      return { typeId: p.x === 0 ? "iron_strider:fault" : "minecraft:stone" };
    },
    setBlock(p: Vector3) {
      broken.push(p);
    },
  };
  const boss = {
    id: "arena",
    velocity: {x: 0,y: 0,z: 0},
    motion: { pose: (): {position: Vector3; onGround: boolean} => ({position: boss.position,onGround:true}) },
    dimension,
    position: { x: 0, y: 0, z: 0 },
    eyePosition: { x: 0, y: 5, z: 0 },
    get state() {
      return state;
    },
    get health() {
      return hp;
    },
    lookAt() {},
    actions: {
      start(name: string) {
        state = name;
        return true;
      },
    },
    damage(amount: number) {
      hp -= amount;
    },
    applyImpulse(p: Vector3) {
      impulses.push(p);
    },
  } as unknown as Entity;
  const player = {
    id: "challenger",
    dimension,
    isAlive: true,
    position: { x: 0, y: 0, z: 3 },
    eyePosition: { x: 0, y: 1.6, z: 3 },
    viewDirection: { x: 0, y: 0, z: -1 },
    equipment: { get: () => ({ typeId: "iron_strider:sabre" }) },
    playAnimation(animation: {id: string}) { effects.push(animation.id); },
    actionBar() {},
    damage(amount: number) {
      damage.push(amount);
      return true;
    },
    applyImpulse(p: Vector3) { impulses.push(p); },
  } as unknown as Player;
  const duel = new Duel(boss, (_, kind) => effects.push(kind));
  fights.set(boss.id, duel);
  const advance = (n: number) => {
    for (let i = 0; i < n; i++) duel.tick([player]);
  };
  function cue(tick: number) {
    const cue = strider.stateMachine!.states[state].timeline!.find((c) => c.tick === tick)!;
    assert.ok(cue.run);
    cue.run(boss, { tick, state });
  }
  return {
    move: (p: Vector3, delta: Partial<Vector3>) => Object.assign(p, delta),
    boss,
    player,
    duel,
    damage,
    broken,
    effects,
    impulses,
    advance,
    cue,
    idle() {
      state = "idle";
    },
    half() {
      hp = 159;
    },
    wall() {
      blocked = true;
    },
  };
}

test("charged hammer clash cancels its pending impact and consumes one charge", () => {
  const a = arena(),
    grip = new Grip();
  a.advance(20);
  assert.equal(a.boss.state, "hammer");
  for (let i = 0; i < 12; i++) grip.update(true, true);
  assert.equal(a.duel.clash(a.player, "breaker", grip), false);
  a.advance(20);
  assert.equal(a.duel.clash(a.player, "sabre"), false);
  assert.ok(a.duel.clash(a.player, "breaker", grip));
  assert.equal(grip.ticks, 0);
  assert.equal(a.boss.state, "stagger");
  a.duel.resolve("hammer");
  assert.deepEqual(a.damage, []);
  assert.equal(a.broken.length, 0);
  assert.ok(a.effects.includes("parry"));
});

test("hammer, arc and jump use the real timeline, only arena tiles fracture", () => {
  const a = arena();
  a.advance(20);
  a.cue(skills.hammer.impact);
  assert.deepEqual(a.damage, [12]);
  assert.equal(a.broken.length, 3);
  assert.ok(a.broken.every((p) => p.x === 0));
  a.idle();
  a.advance(15);
  assert.equal(a.boss.state, "sweep");
  a.move(a.player.position, { z: -2 });
  a.cue(22);
  assert.deepEqual(a.damage, [12]);
  a.idle();
  a.move(a.player.position, { z: 3 });
  a.advance(15);
  assert.equal(a.boss.state, "leap");
  const beforeLaunch = a.impulses.length;
  a.cue(10);
  assert.ok(a.impulses[beforeLaunch].y > 0);
  a.move(a.boss.position, { z: 3 });
  a.move(a.player.position, { z: 10 });
  a.cue(29);
  assert.deepEqual(a.damage, [12]);
});
test("phase change interrupts hammer, supports a blade clash, backhand and a sidestep", () => {
  const a = arena();
  a.advance(20);
  a.half();
  a.advance(1);
  assert.equal(a.boss.state, "awaken");
  a.duel.resolve("hammer");
  assert.deepEqual(a.damage, []);
  a.idle();
  a.advance(8);
  assert.equal(a.boss.state, "slash");
  a.advance(14);
  assert.ok(a.duel.clash(a.player, "sabre"));
  assert.equal(a.boss.state, "slash");
  assert.equal(a.effects.at(-1), "guard");
  a.advance(5);
  a.cue(19);
  assert.equal(a.boss.state, "bind");
  assert.deepEqual(a.effects.slice(-2), ["deflect", "parry"]);
  assert.deepEqual(a.damage, []);
  assert.deepEqual(a.impulses, []);
  a.idle();
  a.advance(12);
  assert.equal(a.boss.state, "reverse");
  a.cue(14);
  assert.deepEqual(a.damage, [8]);
  a.idle();
  a.advance(8);
  assert.equal(a.boss.state, "cleave");
  a.move(a.player.position, { x: 2 });
  a.cue(31);
  assert.deepEqual(a.damage, [8]);
});
test("walls block damage and sweep tracks enforce valid bones and timing", () => {
  const a = arena();
  a.advance(20);
  a.wall();
  a.cue(28);
  assert.deepEqual(a.damage, []);
  const cut = {
    axis: "y",
    trail: "edge",
    from: -60,
    to: 90,
    windup: 10,
    strike: 5,
    recovery: 8,
  } as const;
  assert.throws(() => motion.sweep("edge", cut));
  assert.throws(() => motion.sweep("sword", { ...cut, strike: 0 }));
  const [sword, edge, roll] = motion.sweep("sword", { ...cut, roll: 180 });
  assert.equal(sword.keys[2].tick, 15);
  assert.deepEqual(
    edge.keys.map((k) => k.value[0]),
    [0, 0, 1, 1, 0],
  );
  assert.equal(roll.keys[0].value[2], 180);
});

test("ribbon rejects duplicate strips and ambiguous multi-axis motion", () => {
  const options = { strips: ["a", "b"], axis: "y", start: 0, end: 4, lifetime: 2, radius: 99 } as const;
  const yaw = motion.rotate("blade", motion.at(0,0,0,0), motion.at(4,0,80,0));
  assert.throws(() => motion.ribbon(yaw, { ...options, strips: ["a","a"] }));
  assert.throws(() => motion.ribbon(yaw, { ...options, axis: "x" }));
});

test("turning away after raising the blade loses the parry without a scripted launch", () => {
  const a = arena();
  a.half();
  a.advance(1);
  a.idle();
  a.advance(8);
  assert.equal(a.duel.clash(a.player, "sabre"), false);
  a.advance(13);
  assert.equal(a.duel.clash(a.player, "sabre"), true);
  assert.equal(a.duel.clash(a.player, "sabre"), false);
  a.move(a.player.viewDirection, { z: 1 });
  a.advance(6);
  a.cue(19);
  assert.deepEqual(a.damage, [9]);
  assert.deepEqual(a.impulses, []);
  assert.ok(!a.effects.includes("deflect"));
});

test("the approach brakes before the cut, respects walls and will not step off a ledge", () => {
  for (const terrain of ["flat", "wall", "gap"]) {
    const a = arena(terrain !== "gap");
    a.move(a.player.position, { z: 6 });
    a.half();
    a.advance(1);
    a.idle();
    a.advance(8);
    assert.equal(a.boss.state, "slash");
    if (terrain === "wall") a.wall();
    for (let tick = 1; tick <= 18; tick++) {
      const count = a.impulses.length;
      a.advance(1);
      if (a.impulses.length > count) a.move(a.boss.velocity, {z: a.boss.velocity.z + a.impulses[count].z});
      a.move(a.boss.position, { z: a.boss.position.z + a.boss.velocity.z });
      if (tick >= 14) assert.equal(a.boss.velocity.z, 0);
    }
    if (terrain === "flat") assert.ok(Math.abs(a.boss.position.z - 1.35) < 0.01);
    else assert.equal(a.boss.position.z, 0);
  }
});
