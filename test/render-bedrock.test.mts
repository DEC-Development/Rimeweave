import test from "node:test";
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { blockTextures } from "../lib/platforms/bedrock/block-textures.mts";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { signal, projectileSignals } from "./bedrock-signals.mts";
import { vec, type Vector3 } from "../sdk/game.mts";

const root = resolve("examples/render");
const url = (source: string) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");

for (const realm of ["overworld", "winter_realms:winter"])
test("packaged Bedrock window and two-way gates render and teleport in " + realm, async () => {
  const [artifact] = await build(root, "bedrock", false, { minecraft: "1.26.32" });
  const files = unzipSync(readFileSync(artifact));
  const manifest = JSON.parse(strFromU8(files["lookingglass_BP/manifest.json"]));
  assert.equal(manifest.dependencies[0].version, "1.18.0");
  const effect = JSON.parse(
    strFromU8(files["lookingglass_RP/particles/lookingglass_rw_surface.particle.json"]),
  ).particle_effect;
  assert.ok(files["lookingglass_RP/" + effect.description.basic_render_parameters.texture + ".png"]);
  const billboard = effect.components["minecraft:particle_appearance_billboard"];
  assert.equal(billboard.direction.mode, "custom");
  assert.equal(billboard.direction.custom_direction[0].expression, "variable.nx");
  assert.equal(effect.description.identifier, "lookingglass:rw_surface");

  const timers: { fn: () => void; interval: number }[] = [];
  let item = "minecraft:compass";
  let holding = true,
    reads = 0,
    queries = 0;
  let wall = false,
    single = false;
  const parts: { id: string; position: Vector3; variables: Map<string, number> }[] = [];
  let gates = false,
    blocked = false;
  const messages: string[] = [];
  const teleports: Vector3[] = [],
    impulses: Vector3[] = [];
  const dimension = {
    id: realm === "overworld" ? "minecraft:overworld" : realm,
    getBlock(p: Vector3) {
      reads++;
      if (gates) {
        const type = p.y < 65 ? "sand" : blocked ? "stone" : "air";
        return {
          typeId: "minecraft:" + type,
          location: p,
          isAir: type === "air",
          permutation: { getAllStates: () => ({}) },
        };
      }
      if (single) return p.x === 8 && p.y === 65 && p.z === 11 ? { typeId: "minecraft:stone" } : undefined;
      if (wall && p.z === 10) return { typeId: "minecraft:stone" };
      return p.y < 65 ? { typeId: "minecraft:grass_block" } : undefined;
    },
    getEntities(): unknown[] {
      queries++;
      if (gates) return [player, mob];
      return single ? [] : [mob];
    },
  };
  const mob = {
    dimension,
    id: "mob",
    typeId: "minecraft:pig",
    location: vec.of(0.5, 65, 13),
    isValid: true,
    getVelocity: () => vec.of(0, 0, 0),
    getViewDirection: () => vec.of(0, 0, 1),
    getComponent: (_name: string): unknown => undefined,
  };
  let eyeHeight = 1.6;
  const player = {
    ...mob,
    id: "viewer",
    name: "Observer",
    isSneaking: false,
    isOnGround: true,
    onScreenDisplay: {
      setActionBar(message: string) {
        messages.push(message);
      },
    },
    teleport(p: Vector3, options: { dimension: typeof dimension }) {
      assert.equal(options.dimension, dimension);
      teleports.push(p);
      this.location = p;
    },
    clearVelocity() {},
    applyImpulse(v: Vector3) {
      impulses.push(v);
    },
    typeId: "minecraft:player",
    location: vec.of(0, 65, 0),
    getComponent: (id: string) =>
      id === "minecraft:equippable"
        ? {
            getEquipment: () => (holding ? { typeId: item, amount: 1 } : undefined),
          }
        : undefined,
    getHeadLocation: () => vec.add(player.location, vec.of(0, eyeHeight, 0)),
    spawnParticle(id: string, position: Vector3, variables: Map<string, number>) {
      assert.ok(files["lookingglass_RP/particles/" + id.replace(":", "_") + ".particle.json"]);
      parts.push({ id, position, variables });
    },
  };
  const jobs: { tick: number; fn: () => void }[] = [];
  let now = 0;
  function advanceClock(tick: number) {
    while (now < tick) {
      now++;
      for (let i = jobs.length - 1; i >= 0; i--) {
        if (jobs[i].tick === now) jobs.splice(i, 1)[0].fn();
      }
    }
  }
  const mock = {
    world: {
      beforeEvents: { worldInitialize: signal() },
      afterEvents: projectileSignals(),
      getAllPlayers: () => [player],
      getEntity: (id: string) => (id === player.id ? player : mob),
      getDimension: (id: string) => {
        assert.equal(id, realm);
        return dimension;
      },
    },
    system: {
      get currentTick() {
        return now;
      },
      runTimeout(fn: () => void, delay: number) {
        return jobs.push({ tick: now + delay, fn });
      },
      afterEvents: { scriptEventReceive: signal() },
      runInterval(fn: () => void, interval: number) {
        return timers.push({ fn, interval });
      },
      clearRun(id: number) {
        timers[id - 1].interval = 0;
      },
    },
  };
  const globals = globalThis as Record<string, unknown>;
  globals.__rwRender = mock;
  const api = url(
    // Give each world a fresh module graph, including its native bindings.
    "// " + realm + "\nexport const {world,system}=globalThis.__rwRender; export class MolangVariableMap extends Map{setFloat(k,v){this.set(k,v)}} export class ItemStack{} export class BlockPermutation{}",
  );
  try {
    const script = strFromU8(files["lookingglass_BP/scripts/main.js"]).replaceAll(
      'from "@minecraft/server"',
      'from "' + api + '"',
    );
    await import(url(script));
    let next = 0;
    function advance(ticks = 4) {
      advanceClock(next);
      parts.length = 0;
      for (const t of timers.slice()) if (t.interval === ticks) t.fn();
      next = now + ticks;
      if (ticks >= 2) advanceClock(now + 1);
    }
    advance(); // Equip the compass. The first draw is scheduled on the next interval.
    advance();
    assert.equal(reads, 384);
    assert.ok(parts.length > 1 && parts.length <= 192);
    assert.ok(
      parts.some((p) => p.position.z < 2.99),
      "foreground meshes have depth",
    );
    for (const { position, variables } of parts) {
      assert.ok(position.z > 0 && position.z <= 3);
      const normal = ["nx", "ny", "nz"].map((key) => variables.get("variable." + key)!);
      assert.ok(Math.abs(Math.hypot(...normal) - 1) < 1e-4);
      assert.ok(variables.get("variable.life")! > 0.2);
      assert.ok(variables.get("variable.half_width")! > 0);
    }
    const first = JSON.stringify(parts.map((p) => p.position));
    advance();
    advance();
    assert.equal(reads, 1089);
    assert.equal(queries, 3);
    const ground = parts.filter((p) => p.id === "lookingglass:rw_surface_grass_carried");
    const horizontal = ground.filter((p) => p.variables.get("variable.ny")! > 0.999);
    assert.ok(
      horizontal.length > ground.length / 2,
      "the ground must be horizontal except for boundary strips",
    );
    const grass = horizontal[0];
    assert.ok(grass.variables.get("variable.du")! > 0);
    assert.ok(grass.variables.get("variable.dv")! > 0);
    const texture = JSON.parse(
      strFromU8(files["lookingglass_RP/particles/lookingglass_rw_surface_grass_carried.particle.json"]),
    ).particle_effect;
    assert.equal(texture.description.basic_render_parameters.texture, "textures/blocks/grass_carried");
    assert.ok(!files["lookingglass_RP/textures/blocks/grass_carried.png"]);
    function silhouette() {
      const body = parts.filter((p) => p.id === "lookingglass:rw_surface_skin_pig");
      assert.ok(body.length > 0);
      // Compare projected locations on the fixed window, not particle centers.
      const eye = player.getHeadLocation();
      const x = body.map(({ position: p }) => eye.x + ((p.x - eye.x) * 3) / p.z),
        y = body.map(({ position: p }) => eye.y + ((p.y - eye.y) * 3) / p.z);
      return { x: (Math.min(...x) + Math.max(...x)) / 2, y: (Math.min(...y) + Math.max(...y)) / 2 };
    }
    const standing = silhouette();
    eyeHeight = 1.28;
    advance();
    const crouched = silhouette();
    assert.ok(crouched.y < standing.y - 0.05);
    eyeHeight = 1.6;
    player.location = vec.of(0, 66, 0);
    advance();
    assert.ok(silhouette().y > standing.y + 0.2);
    player.location = vec.of(1, 65, 0);
    advance();
    assert.notEqual(JSON.stringify(parts.map((p) => p.position)), first);
    assert.ok(silhouette().x > standing.x + 0.2);
    const old = silhouette().x;
    mob.location = vec.of(-0.7, 65, 13);
    advance();
    assert.ok(silhouette().x < old - 0.2);
    for (const name of ["cow", "sheep", "chicken"]) {
      mob.typeId = "minecraft:" + name;
      advance();
      assert.ok(parts.some((p) => p.id === "lookingglass:rw_surface_skin_" + name));
    }
    wall = true;
    for (let i = 0; i < 6; i++) advance();
    assert.ok(!parts.some((p) => p.id.includes("_skin_")), "nearer terrain must occlude the mob");
    assert.ok(parts.some((p) => p.id.endsWith("_stone")));
    const beforeClose = queries;
    holding = false;
    advance();
    assert.equal(parts.length, 0);
    assert.equal(queries, beforeClose);

    // Reopen looking diagonally at a single stone block. The three plane
    // centers offset by half a block along their normals must agree.
    single = holding = true;
    player.location = vec.of(0.5, 65, 0.5);
    player.getViewDirection = () => vec.of(0.6, 0, 0.8);
    for (let i = 0; i < 4; i++) advance();
    const stone = parts.filter((p) => p.id.endsWith("_stone"));
    assert.equal(stone.length, 3);
    const centers = stone.map(({ position, variables }) => {
      const half = variables.get("variable.half_width")!;
      assert.equal(half, variables.get("variable.half_height"));
      const n = vec.of(
        variables.get("variable.nx")!,
        variables.get("variable.ny")!,
        variables.get("variable.nz")!,
      );
      return vec.subtract(position, vec.scale(n, half));
    });
    assert.ok(centers.every((c) => vec.distance(c, centers[0]) < 0.0001));
    for (const axis of ["nx", "ny", "nz"]) {
      assert.equal(stone.filter((p) => Math.abs(p.variables.get("variable." + axis)!) > 0.999).length, 1);
    }
    const scans = reads;
    item = "minecraft:clock";
    advance();
    advance(2);
    const pose = () =>
      parts.map(({ id, variables }) => [id, variables.get("variable.nx"), variables.get("variable.roll")]);
    const initial = pose();
    assert.equal(initial.length, 3);
    assert.ok(parts.some((p) => p.id.endsWith("_grass_carried")));
    advance(2);
    assert.notDeepEqual(pose(), initial);
    for (let i = 0; i < 20; i++) {
      advance(2);
      assert.ok(
        parts.some((p) => p.id.endsWith("_grass_carried")),
        "the top stays visible through a quarter turn",
      );
    }
    assert.equal(reads, scans, "the turntable has no terrain source");
    holding = false;
    advance();
    advance(2);
    assert.equal(parts.length, 0);
    assert.ok(!timers.some((t) => t.interval === 2));

    gates = holding = true;
    item = "minecraft:amethyst_shard";
    player.location = vec.of(0.5, 65, 0.5);
    mob.typeId = "minecraft:pig";
    mob.location = vec.of(-1, 65, -0.5);
    player.getViewDirection = () => vec.of(0, 0, 1);
    player.getVelocity = () => vec.of(0, 0, 0.2);
    advance();
    for (let i = 0; i < 4; i++) advance(2);
    assert.ok(parts.some((p) => p.id.endsWith("_skin_pig")));
    assert.ok(parts.some((p) => p.id.endsWith("_sand")));
    const solid = () =>
      parts.filter((p) => p.id === "lookingglass:rw_surface" && p.position.z < 3.4).map((p) => p.position);
    const standingRig = solid();
    assert.ok(standingRig.length >= 6);
    player.isSneaking = true;
    advance(2);
    assert.notDeepEqual(solid(), standingRig);
    player.isSneaking = false;
    function walk(z: number) {
      player.location = vec.of(0.5, 65, z);
      advance(1);
    }
    walk(3.4);
    walk(3.6);
    assert.equal(teleports.length, 1);
    assert.ok(Math.abs(player.location.z + 2.95) < 1e-5);
    assert.equal(impulses[0].z, 0.2);
    advance(1);
    assert.equal(teleports.length, 1, "no bounce on arrival");
    player.getViewDirection = () => vec.of(0, 0, -1);
    walk(-3.6);
    assert.equal(teleports.length, 2);
    assert.ok(Math.abs(player.location.z - 2.95) < 1e-5);
    blocked = true;
    walk(3.6);
    assert.equal(teleports.length, 2, "no teleport into solid terrain");
    assert.match(messages.at(-1)!, /出口/);
    holding = false;
    advance();
    advance(2);
    assert.equal(parts.length, 0);
    assert.equal(timers.filter((t) => t.interval > 0).length, 1);
  } finally {
    delete globals.__rwRender;
  }
});

test("resource overlays respect the target version and split the animation sheet into frames", () => {
  const parent = mkdtempSync(join(tmpdir(), "rw-render-"));
  const vanilla = join(parent, "vanilla"),
    next = join(parent, "vanilla_1.26.32");
  try {
    for (const pack of [vanilla, next]) mkdirSync(join(pack, "textures", "blocks"), { recursive: true });
    writeFileSync(
      join(vanilla, "blocks.json"),
      '{"sample":{"textures":{"up":"top","down":"base","side":"side"}},}',
    );
    const image = Buffer.alloc(24);
    image.writeUInt32BE(0x89504e47, 0);
    image.writeUInt32BE(16, 16);
    image.writeUInt32BE(64, 20);
    for (const name of ["top", "base", "side", "new_top"])
      writeFileSync(join(vanilla, "textures", "blocks", name + ".png"), image);
    writeFileSync(
      join(vanilla, "textures", "terrain_texture.json"),
      JSON.stringify({
        texture_data: Object.fromEntries(
          ["top", "base", "side"].map((name) => [name, { textures: "textures/blocks/" + name }]),
        ),
      }),
    );
    writeFileSync(
      join(next, "textures", "terrain_texture.json"),
      JSON.stringify({
        texture_data: { top: { textures: [{ path: "textures/blocks/new_top" }] } },
      }),
    );
    writeFileSync(
      join(next, "textures", "flipbook_textures.json"),
      JSON.stringify([{ flipbook_texture: "textures/blocks/new_top", ticks_per_frame: 3 }]),
    );
    assert.equal(blockTextures("1.21.120", vanilla).table["minecraft:sample"][3], "top");
    const { table, sheets } = blockTextures("1.26.32", vanilla);
    assert.deepEqual(table["minecraft:sample"], ["side", "side", "base", "new_top", "side", "side"]);
    assert.deepEqual(sheets.new_top, { count: 4, ticks: 3 });
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
