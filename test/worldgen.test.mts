import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { validateWorlds } from "../lib/compiler/worldgen.mts";
import {
  createGenerator,
  defineDimension,
  terrain,
  landmark,
  grove,
  box,
  template,
  stamp,
  biome,
  portal,
  type WorldDefinition,
} from "../sdk/worldgen.mts";
import { install, settle } from "../lib/platforms/bedrock/worldgen/worldgen-runtime.mts";
import { structurePieces, bedrockWorldgen } from "../lib/platforms/bedrock/worldgen.mts";
import { bedrock } from "../lib/platforms/bedrock/pack.mts";
import { javaDimensions } from "../lib/platforms/java/worldgen.mts";
import { neteaseWorldgen } from "../lib/platforms/netease/worldgen.mts";
import type { Files } from "../lib/build/artifacts.mts";
const c = config(resolve("examples/worldgen"));
const [winter] = (await discoverDeclarations(c)).dimensions!;
const flat = biome("snow", "minecraft:snow");
const tiny = defineDimension(
  "cold",
  terrain({ radius: 1, writesPerTick: 4, relief: 0 }),
  flat,
  portal("minecraft:obsidian", "minecraft:amethyst_shard", 8),
);

test("world declarations, region size and portal ambiguity", () => {
  validateWorlds(c.id, [winter]);
  assert.equal(winter.biomes.length, 7);
  assert.equal(winter.features.length, 11);
  assert.throws(() => validateWorlds("a", [tiny, tiny]), /duplicate dimension/);
  assert.throws(() => validateWorlds("a", [tiny, { ...tiny, id: "other" }]), /portal/);
  assert.throws(
    () =>
      validateWorlds("a", [
        defineDimension(
          "bad",
          terrain(),
          flat,
          landmark(
            "city",
            { spacing: 32 },
            template("large", box("minecraft:ice", [-13, 0, -13], [13, 3, 13])),
          ),
        ),
      ]),
    /spacing/,
  );
  assert.throws(
    () => validateWorlds("a", [defineDimension("bad", terrain({ radius: -1 }), flat)]),
    /budget/,
  );
});
test("a river crosses the divide at the period boundary without cutting the interior", () => {
  const regions = {
    size: 512, centers: [{ biome: "snow", x: 8, z: 8, uplift: 0 }],
    ridges: [[[140, 0, 100, 82], [-140, 0, 100, 82]]],
    rivers: [[[256, -100, 40], [256, 100, 40]]],
  } as const;
  const w = defineDimension("pass", terrain({ sea: 64, regions }), flat);
  validateWorlds("test", [w]);
  const g = createGenerator(w, "divide");
  const height = (x: number) => g.column(x, 0).height;
  for (const x of [-256, 256]) {
    assert.ok(height(x) < 64);
    assert.ok(height(x - 48) > 115 && height(x + 48) > 115);
    assert.ok(Math.abs(height(x - 1) - height(x)) <= 1);
  }
  assert.ok(height(0) < 90);
});
test("regional profiles blend across a wrapped ridge and keep summit writes inside the world", () => {
  const regions = {
    size: 1024,
    centers: [
      { biome: "snow", x: -248, z: 8, uplift: 0, landform: "alpine" },
      { biome: "sand", x: 248, z: 8, uplift: 0, landform: "mesa" },
    ],
    ridges: [[[272, 8, 160, 165], [-272, 8, 160, 165]]],
  } as const;
  const w = defineDimension("ridge", terrain({ sea: 64, regions }), flat, biome("sand", "minecraft:sand"),
    grove("spire", { attempts: 16, chance: 1, maxSlope: 16 },
      template("needle", box("minecraft:ice", [0, 0, 0], [0, 127, 0]))));
  validateWorlds("test", [w]);
  const g = createGenerator(w, "summit");
  const height = (x: number) => g.column(x, 8).height;
  assert.ok(height(-248) > 220 && height(-248) > height(248));
  for (const x of [-512, 512]) {
    assert.ok(height(x) > 180);
    assert.ok(Math.abs(height(x - 1) - height(x + 1)) <= 4);
  }
  for (const op of g.plan(-16, 0)) {
    assert.notEqual(op.kind, "structure");
    if (op.kind === "fill") assert.ok(op.to.reduce((v, p, i) => v * (p - op.from[i] + 1), 1) <= 4096);
  }
  assert.ok([...g.plan(0, 0)].some(op => op.kind === "structure"));
});
test("large climate regions and a reachable village across world seeds", () => {
  for (const seed of ["winter-01", "623", "-20974"]) {
    const g = createGenerator(winter, seed);
    const village = g.sites(3, 3)[0];
    assert.deepEqual([village.x, village.z, village.template.name], [56, 56, "snowhaven"]);
    assert.ok(village.y > winter.terrain.sea);
    let boundaries = 0;
    for (let z = -2048; z < 2048; z += 256) {
      let last = "";
      for (let x = -2048; x < 2048; x += 8) {
        const biome = g.column(x, z).biome;
        if (last !== biome) boundaries++;
        last = biome;
      }
    }
    assert.ok((16 * 4096) / boundaries > 110);
  }
});

test("both village layouts have clear spawn pads after rotation and never repopulate on reload", () => {
  const base = createGenerator(winter, "winter-01").sites(3, 3)[0];
  for (const section of winter.structures[0].variants)
    for (const turns of [0, 1, 2, 3] as const) {
      const cells = new Map<string, string>();
      for (const b of stamp(section, [base.x, base.y, base.z], turns)) {
        assert.ok(typeof b.block === "string", "compiled templates contain resolved block IDs");
        for (let x = b.from[0]; x <= b.to[0]; x++)
          for (let y = b.from[1]; y <= b.to[1]; y++)
            for (let z = b.from[2]; z <= b.to[2]; z++) cells.set([x, y, z].join(), b.block);
      }
      const spawned: string[] = [],
        world = new Store();
      const dimension = {
        getBlock(p: P) {
          return {
            isAir: (cells.get([p.x, p.y, p.z].join()) ?? "minecraft:air") === "minecraft:air",
            isLiquid: false,
          };
        },
        spawnEntity(id: string) {
          spawned.push(id);
        },
      };
      const spawn = () =>
        settle(
          dimension as unknown as Parameters<typeof settle>[0],
          world as unknown as Parameters<typeof settle>[1],
          "village",
          { ...base, template: section, turns },
        );
      for (let n = 0; n < 7; n++) spawn();
      assert.equal(spawned.length, 7);
      assert.equal(spawned.filter((x) => x === "minecraft:villager").length, 4);
      assert.ok(spawned.includes("minecraft:iron_golem"));
      for (let n = 0; n < 10; n++) spawn();
      assert.equal(spawned.length, 7);
    }
});

test("merged foundations cover every column once and respect the native write budget", () => {
  const g = createGenerator(winter, "winter-01");
  let calls = 0;
  for (let cx = -4; cx < 4; cx++) {
    const covered = new Set<number>();
    for (const op of g.plan(cx, -2)) {
      if (op.kind !== "fill" || op.from[1] !== 0) continue;
      calls++;
      const [x, , z] = op.from,
        [right, y, back] = op.to;
      assert.ok((right - x + 1) * (back - z + 1) * (y + 1) <= 4096);
      for (let a = x; a <= right; a++)
        for (let b = z; b <= back; b++) {
          const key = a - cx * 16 + 16 * (b + 32);
          assert.ok(!covered.has(key));
          assert.ok(y <= g.column(a, b).height - 3);
          covered.add(key);
        }
    }
    assert.equal(covered.size, 256);
  }
  assert.ok(calls < 8 * 16);
});
test("stable seed, negative boundaries, smooth ground and no double writes across chunk edges", () => {
  const a = createGenerator(winter, "-2147483650"),
    b = createGenerator(winter, "-2147483650");
  const chunks = [
    [-1, 0],
    [0, -1],
    [0, 0],
    [5, 4],
    [-7, -9],
    [20, 14],
  ] as const;
  const plans = chunks.map(([x, z]) => [...a.plan(x, z)]);
  for (let i = chunks.length - 1; i >= 0; i--) {
    const [x, z] = chunks[i];
    assert.deepEqual([...b.plan(x, z)], plans[i]);
    for (const op of plans[i]) {
      const list =
        op.kind === "fill" ? [op.from, op.to] : op.kind === "points" ? op.points : [op.at];
      if (op.kind === "points") assert.ok(op.points.length <= 1024);
      for (const p of list) {
        assert.equal(Math.floor(p[0] / 16), x);
        assert.equal(Math.floor(p[2] / 16), z);
      }
    }
  }
  assert.notDeepEqual([...createGenerator(winter, "123").plan(5, 4)], plans[3]);
  const labels = new Set<string>();
  let found = 0;
  for (let x = -96; x < 96; x += 3)
    for (let z = -96; z < 96; z += 3) {
      labels.add(a.column(x * 16, z * 16).biome);
      for (const p of a.sites(x, z))
        if (p.radius > 8) {
          found++;
          for (const i of [-p.radius, 0, p.radius])
            for (const j of [-p.radius, 0, p.radius])
              assert.equal(a.column(p.x + i, p.z + j).height, p.y - 1);
        }
    }
  assert.equal(labels.size, 7);
  assert.ok(found > 0);
});
test("a grove can cross a chunk edge and varies in height without depending on generation order", () => {
  // A regional plane keeps the default river at the origin out of the test canopy.
  const regions = { size: 512, centers: [{ x: 8, z: 8, uplift: 0, biome: "snow", landform: "terraces" }] } as const;
  const w = defineDimension("forest", terrain({ regions, relief: 0 }), flat,
    grove("oaks", { form: "tree", attempts: 12, chance: 1 }, template("oak",
      box("minecraft:oak_log", [0, 0, 0], [0, 14, 0]),
      box("minecraft:oak_leaves", [-4, 15, -4], [4, 17, 4]))));
  const g = createGenerator(w, "woods"), other = createGenerator(w, "woods");
  const points = (gen: typeof g, x: number) => [...gen.plan(x, 0)].flatMap(op =>
    op.kind === "points" && op.block === "minecraft:oak_leaves" ? op.points : []);
  const left = points(g, -1), right = points(g, 0);
  assert.deepEqual(points(other, 0), right);
  assert.deepEqual(points(other, -1), left);
  assert.ok(left.every(([x]) => x >= -16 && x < 0) && right.every(([x]) => x >= 0 && x < 16));
  const face = new Set(left.filter(([x]) => x === -1).map(([, y, z]) => y * 16 + z));
  assert.ok(right.some(([x, y, z]) => x === 0 && face.has(y * 16 + z)));
  assert.ok(new Set([...left, ...right].map(([, y]) => y)).size > 6);
});
test("noise is continuous at lattice borders and agrees with native ports", () => {
  const g = createGenerator(
    { ...winter, terrain: { ...winter.terrain, scale: 1 }, structures: [] },
    "winter-01",
  );
  assert.deepEqual(
    [
      [0, 0],
      [7, 9],
      [15, 15],
    ].map(([x, z]) => g.column(x - 80, z - 80).height),
    [43, 49, 57],
  );
  for (let k = 0; k < 50; k++) {
    assert.ok(Math.abs(g.noise(-80, 86 - 1e-6, 86, k) - g.noise(-80, 86 + 1e-6, 86, k)) < 1e-5);
    assert.ok(g.noise(-86, 86, 86, k) === 0);
  }
});
test("mcstructure NBT uses both block layers and sparse air-safe padding for every rotated shard", () => {
  const t = template("bridge", box("minecraft:blue_ice", [-9, 0, 0], [9, 0, 0]));
  const parts = structurePieces(t);
  assert.equal(Object.keys(parts).length, 12);
  let filled = 0;
  for (const bytes of Object.values(parts)) {
    const b = Buffer.from(bytes);
    assert.equal(b[0], 10);
    const i = b.indexOf("block_indices") + 13;
    assert.equal(b[i], 9);
    assert.equal(b.readInt32LE(i + 1), 2);
    assert.equal(b[i + 5], 3);
    assert.equal(b.readInt32LE(i + 6), 256);
    for (let j = 0; j < 256; j++) {
      const value = b.readInt32LE(i + 10 + 4 * j);
      if (value !== -1) {
        assert.equal(value, 0);
        filled++;
      }
      assert.equal(b.readInt32LE(i + 10 + 1024 + 5 + 4 * j), -1);
    }
  }
  assert.equal(filled, 19 * 4);
});
test("Bedrock registration follows version and every planned structure resolves", async () => {
  for (const version of ["1.26.32", "1.26.50", "1.26.70", "1.26.71"]) {
    const cfg = { ...c, resolvedMinecraft: version };
    const files: Files = bedrock(cfg, { schema: 1, rules: [] }, "bedrock");
    await bedrockWorldgen(cfg, [winter], files);
    const root = c.id + "_BP/";
    const dep = JSON.parse(String(files[root + "manifest.json"])).dependencies[0];
    assert.equal(
      dep.version,
      version === "1.26.32" ? "2.8.0" : version === "1.26.50" ? "2.10.0" : "2.12.0",
    );
    assert.equal(!!files[root + "dimensions/winter.json"], version !== "1.26.32");
    assert.match(String(files[root + "scripts/main.js"]), /worldgen\.js/);
    assert.match(String(files[root + "scripts/worldgen.js"]), /createTickingArea/);
    if (version === "1.26.32") {
      const g = createGenerator(winter, "45");
      let count = 0;
      for (let x = -8; x < 8; x++)
        for (let z = -8; z < 8; z++)
          for (const op of g.plan(x, z))
            if (op.kind === "structure") {
              const file =
                files[root + "structures/" + c.id + "/winter/" + op.name + ".mcstructure"];
              assert.ok(file instanceof Uint8Array, op.name);
              count++;
              const bytes = Buffer.from(file),
                start = bytes.indexOf("size") + 9;
              for (const j of [0, 2])
                assert.ok((op.at[j] & 15) + bytes.readInt32LE(start + 4 * j) <= 16);
            }
      assert.ok(count > 0);
    }
  }
  const extra: Files = {};
  javaDimensions(c.id, [winter], extra);
  neteaseWorldgen(c.root, c.id, [winter], extra);
  assert.equal(
    JSON.parse(String(extra["data/" + c.id + "/dimension/winter.json"])).generator.type,
    c.id + ":terrain",
  );
  assert.match(
    String(extra["behavior_pack/rimeweave_" + c.id + "/worldgen.py"]),
    /SetBlockByBlockPalette/,
  );
});
type P = { x: number; y: number; z: number };
class Store {
  data = new Map<string, unknown>();
  getDynamicProperty(id: string) {
    return this.data.get(id);
  }
  setDynamicProperty(id: string, v?: unknown) {
    if (v === undefined) this.data.delete(id);
    else this.data.set(id, v);
  }
}
class Volume {
  constructor(a: P, b: P) {
    this.a = a;
    this.b = b;
  }
  a: P;
  b: P;
}
class Points {
  constructor(points: P[]) {
    this.points = points;
  }
  points: P[];
}
function harness(def: WorldDefinition) {
  let tick = () => {},
    loaded = true,
    writes = 0,
    blocksWritten = 0,
    areas = 0,
    boot = "",
    held = true;
  const commands = new Map<
    string,
    (origin: { sourceEntity?: { id: string; typeId: string } }) => { status: number }
  >();
  const timers: (() => void)[] = [];
  class D {
    id: string;
    blocks = new Map<string, string>();
    constructor(id: string) {
      this.id = id;
    }
    isChunkLoaded(p: P) {
      return (
        (this.id === "minecraft:overworld" || loaded) &&
        Math.floor(p.x / 16) === 0 &&
        Math.floor(p.z / 16) === 0
      );
    }
    heightRange = { min: -64, max: 320 };
    getBlockFromRay(p: P) {
      for (let y = p.y; y >= -64; y--) {
        const location = { x: Math.floor(p.x), y, z: Math.floor(p.z) };
        const b = this.getBlock(location);
        if (!b.isAir) return { block: { ...b, location } };
      }
    }
    getBlock({ x, y, z }: P) {
      const typeId = this.blocks.get([x, y, z].join()) ?? "minecraft:air";
      return { typeId, isAir: typeId === "minecraft:air", isLiquid: false };
    }
    containsBlock(v: Volume, filter: { excludeTypes: string[] }, allowUnloaded: boolean) {
      assert.equal(allowUnloaded, false);
      assert.deepEqual(filter.excludeTypes, ["minecraft:air"]);
      for (const [key, block] of this.blocks) {
        const [x, y, z] = key.split(",").map(Number);
        if (
          x >= v.a.x &&
          x <= v.b.x &&
          y >= v.a.y &&
          y <= v.b.y &&
          z >= v.a.z &&
          z <= v.b.z &&
          block !== "minecraft:air"
        )
          return true;
      }
      return false;
    }
    fillBlocks(v: Volume | Points, b: string) {
      blocksWritten +=
        v instanceof Points
          ? v.points.length
          : (v.b.x - v.a.x + 1) * (v.b.y - v.a.y + 1) * (v.b.z - v.a.z + 1);
      writes++;
      if (v instanceof Points) for (const p of v.points) this.blocks.set([p.x, p.y, p.z].join(), b);
      else
        for (let x = v.a.x; x <= v.b.x; x++)
          for (let y = v.a.y; y <= v.b.y; y++)
            for (let z = v.a.z; z <= v.b.z; z++) this.blocks.set([x, y, z].join(), b);
    }
  }
  const overworld = new D("minecraft:overworld"),
    dest = new D("test:" + def.id);
  for (let x = 7; x <= 10; x++)
    for (let y = 0; y < 5; y++)
      if (x === 7 || x === 10 || y === 0 || y === 4)
        overworld.blocks.set([x, y + 62, 8].join(), "minecraft:obsidian");
  const player = Object.assign(new Store(), {
    id: "one",
    typeId: "minecraft:player",
    tryTeleport(p: P, o: { dimension: D }) {
      this.teleport(p, o);
      return true;
    },
    location: { x: 8.5, y: 63, z: 8.5 },
    dimension: overworld,
    getComponent() {
      return { getEquipment: () => (held ? { typeId: "minecraft:amethyst_shard" } : undefined) };
    },
    teleport(p: P, o: { dimension: D }) {
      this.dimension = o.dimension;
      this.location = p;
    },
    sendMessage() {},
  });
  const api = {
    system: {
      currentTick: 0,
      run(fn: () => void) {
        timers.push(fn);
      },
      runTimeout(fn: () => void) {
        timers.push(fn);
      },
      runInterval(fn: () => void) {
        tick = fn;
      },
      beforeEvents: {
        startup: {
          subscribe(
            fn: (e: {
              customCommandRegistry: {
                registerCommand(
                  c: { name: string; cheatsRequired: boolean },
                  callback: Parameters<typeof commands.set>[1],
                ): void;
              };
              dimensionRegistry: { registerCustomDimension(name: string): void };
            }) => void,
          ) {
            fn({
              customCommandRegistry: {
                registerCommand(c, callback) {
                  assert.equal(c.cheatsRequired, false);
                  commands.set(c.name, callback);
                },
              },
              dimensionRegistry: {
                registerCustomDimension(name) {
                  boot = name;
                },
              },
            });
          },
        },
      },
    },
    world: Object.assign(new Store(), {
      getAllPlayers: () => [player],
      seed: "678",
      getDimension: (id: string) => (id === dest.id ? dest : overworld),
      structureManager: {
        place() {
          throw Error("unexpected");
        },
      },
      tickingAreaManager: {
        maxChunkCount: 1,
        chunkCount: 0,
        async createTickingArea() {
          areas++;
        },
        removeTickingArea() {
          areas--;
        },
      },
    }),
    CommandPermissionLevel: { Any: 0 },
    CustomCommandStatus: { Success: 0, Failure: 1 },
    EquipmentSlot: { Mainhand: "Mainhand" },
    BlockVolume: Volume,
    ListBlockVolume: Points,
  };
  function start() {
    install(api as unknown as Parameters<typeof install>[0], "test", [def], true);
  }
  start();
  assert.equal(boot, dest.id);
  async function run(n: number) {
    for (let i = 0; i < n; i++) {
      const old = writes;
      blocksWritten = 0;
      api.system.currentTick++;
      tick();
      for (const f of timers.splice(0)) f();
      await Promise.resolve();
      await Promise.resolve();
      assert.ok(writes - old <= def.terrain.writesPerTick);
      assert.ok(blocksWritten <= 4096);
    }
  }
  return {
    run,
    commands,
    start,
    dest,
    player,
    overworld,
    api,
    areas: () => areas,
    writes: () => writes,
    load: (v: boolean) => (loaded = v),
    key: (v: boolean) => (held = v),
  };
}
test("command is opt-in and round-trips without a key or frame after restart", async () => {
  assert.equal(harness(tiny).commands.size, 0);
  assert.equal(winter.portal?.command, "rw:go");
  const h = harness({
    ...tiny,
    portal: portal("minecraft:obsidian", "minecraft:amethyst_shard", { command: "rw:go" }),
  });
  h.key(false);
  h.overworld.blocks.clear();
  h.overworld.blocks.set("-5,78,11", "minecraft:sand");
  h.player.location = { x: -4.4, y: 92, z: 11.2 };
  const go = () => h.commands.get("rw:go")!({ sourceEntity: h.player });
  assert.equal(h.commands.get("rw:go")!({}).status, 1);
  assert.equal(go().status, 0);
  go();
  assert.equal(h.areas(), 0);
  await h.run(18);
  assert.equal(h.player.dimension, h.dest);
  assert.equal(h.areas(), 0);
  h.start();
  go();
  await h.run(5);
  assert.equal(h.player.dimension, h.overworld);
  assert.deepEqual(h.player.location, { x: -4.5, y: 79, z: 11.5 });
  assert.equal(h.areas(), 0);
});
test("portal waits for chunks, checks headroom, releases loads and round-trips", async () => {
  const h = harness(tiny);
  h.load(false);
  await h.run(10);
  assert.equal(h.writes(), 0);
  assert.equal(h.areas(), 1);
  h.load(true);
  await h.run(16);
  assert.equal(h.player.dimension, h.dest);
  assert.equal(h.areas(), 0);
  h.player.location = { x: 8.5, y: 64, z: 8.5 };
  await h.run(8);
  assert.equal(h.player.dimension, h.overworld);
  assert.equal(h.areas(), 0);
  await h.run(10);
  assert.equal(h.player.dimension, h.overworld);
  h.player.location.z = 7.5;
  await h.run(4);
  h.player.location.z = 8.5;
  const n = h.writes();
  h.dest.blocks.set("8,65,7", "minecraft:stone");
  const warn = console.warn;
  try {
    console.warn = () => {};
    await h.run(14);
  } finally {
    console.warn = warn;
  }
  assert.equal(h.player.dimension, h.overworld);
  assert.equal(h.areas(), 0);
  assert.equal(h.writes(), n);
});
test("lit portals require an intact surface and take players both ways empty-handed", async () => {
  const surface = "test:veil";
  const h = harness({ ...tiny, portal: { ...tiny.portal!, surface } });
  await h.run(8);
  assert.equal(h.areas(), 0);
  h.key(false);
  for (let x = 8; x <= 9; x++) for (let y = 63; y <= 65; y++)
    h.overworld.blocks.set([x, y, 8].join(), surface);
  h.overworld.blocks.delete("9,65,8");
  await h.run(8);
  assert.equal(h.areas(), 0);
  assert.equal(h.player.dimension, h.overworld);
  h.overworld.blocks.set("9,65,8", surface);
  h.load(false);
  await h.run(4);
  h.player.location.z += 2;
  h.load(true);
  await h.run(26);
  assert.equal(h.player.dimension, h.dest);
  assert.equal(h.dest.blocks.get("9,66,8"), surface);
  assert.ok(h.dest.getBlock({ x: 8, y: 64, z: 7 }).isAir);
  h.player.location.z = 8.5;
  await h.run(14);
  assert.equal(h.player.dimension, h.overworld);
  await h.run(14);
  assert.equal(h.player.dimension, h.overworld);
  assert.equal(h.areas(), 0);
});
test("lost chunks regenerate after reload even when the saved cursor or completion survived", async () => {
  for (const ticks of [6, 32]) {
    const h = harness(tiny);
    h.key(false);
    h.player.dimension = h.dest;
    await h.run(ticks);
    assert.ok(h.writes() > 0);
    h.dest.blocks.clear();
    h.start();
    await h.run(32);
    assert.equal(h.dest.blocks.get("0,0,0"), "minecraft:stone");
    assert.equal(h.dest.blocks.get("8,63,7"), "minecraft:stone");
    assert.equal(h.dest.blocks.get("7,66,8"), "minecraft:obsidian");
    const n = h.writes();
    h.dest.blocks.clear();
    h.dest.blocks.set("15,200,15", "minecraft:diamond_block");
    h.start();
    await h.run(32);
    assert.equal(h.writes(), n);
    assert.equal(h.dest.blocks.size, 1);
  }
});
test("portal waits for recovery despite stale completion and transient empty reads", async () => {
  const h = harness(tiny);
  await h.run(22);
  assert.equal(h.player.dimension, h.dest);
  h.player.dimension = h.overworld;
  h.player.location = { x: 8.5, y: 63, z: 8.5 };
  h.dest.blocks.clear();
  await h.run(26);
  assert.equal(h.player.dimension, h.dest);
  assert.equal(h.dest.blocks.get("8,63,7"), "minecraft:stone");
  h.key(false);
  h.start();
  const n = h.writes();
  h.dest.blocks.clear();
  await h.run(5 - (h.api.system.currentTick % 5));
  h.dest.blocks.set("0,15,0", "minecraft:stone");
  await h.run(20);
  assert.equal(h.writes(), n);
});
test("partial chunk can resume, completed chunk protects player edits after restart", async () => {
  const h = harness(tiny);
  h.key(false);
  h.player.dimension = h.dest;
  await h.run(6);
  const n = h.writes();
  assert.ok(n > 0);
  h.start();
  await h.run(22);
  assert.equal(h.writes(), [...createGenerator(tiny, "678").plan(0, 0)].length);
  h.dest.blocks.set("1,1,1", "minecraft:diamond_block");
  h.start();
  await h.run(14);
  assert.equal(h.dest.blocks.get("1,1,1"), "minecraft:diamond_block");
});
