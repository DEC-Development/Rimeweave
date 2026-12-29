import test from "node:test";
import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { tmpdir } from "node:os";
import { blockTextures } from "../lib/platforms/bedrock/content/block-textures.mts";
import { vanillaPlayer } from "../lib/platforms/bedrock/content/vanilla-pack.mts";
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
  const resource = (path:string) => JSON.parse(strFromU8(files["lookingglass_RP/" + path]));
  const behavior = JSON.parse(strFromU8(files["lookingglass_BP/entities/player.json"]))["minecraft:entity"];
  assert.equal(behavior.description.identifier, "minecraft:player");
  assert.ok(behavior.events["minecraft:trigger_raid"]);
  let group = "";
  const scales: number[] = [];
  const carrier = JSON.parse(strFromU8(files["lookingglass_BP/entities/rw_world_view.json"]))["minecraft:entity"].description;
  assert.equal(carrier.identifier, "lookingglass:rw_world_view");
  assert.equal(Object.keys(carrier.properties).length, 31);
  const client = resource("entity/rw_world_view.entity.json")["minecraft:client_entity"].description;
  assert.equal(client.identifier, carrier.identifier);
  assert.equal(resource("models/entity/rw_world_view.geo.json")["minecraft:geometry"][0].description.identifier, client.geometry.default);
  assert.ok(resource("animations/rw_world_view.json").animations[client.animations.projection]);
  assert.ok(files["lookingglass_RP/textures/lookingglass/rw_world_view/sky.png"]);
  const manifest = JSON.parse(strFromU8(files["lookingglass_BP/manifest.json"]));
  assert.equal(manifest.dependencies[0].version, "1.19.0");
  assert.ok(manifest.dependencies.some((d:{module_name:string})=>d.module_name==="@minecraft/server-ui"));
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
  const properties=new Map<string,string>();
  const player = {
    ...mob,
    id: "viewer",
    name: "Observer",
    getDynamicProperty: (key:string)=>properties.get(key),
    setDynamicProperty: (key:string,v:string)=>properties.set(key,v),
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
    triggerEvent(name: string) {
      const event = behavior.events[name];
      if (group && group !== name) assert.ok(event.remove.component_groups.includes(group));
      [group] = event.add.component_groups;
      const components = behavior.component_groups[group];
      const scale = components["minecraft:scale"].value;
      assert.equal(components["minecraft:movement"].value, behavior.components["minecraft:movement"].value * scale);
      scales.push(scale);
    },
    getComponent: (id: string) =>
      id === "minecraft:scale" ? behavior.component_groups[group]?.[id] :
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
  const choices:number[]=[];
  const forms:{caption:string;pixels:string;buttons:string[]}[]=[];
  class ActionFormData {
    caption="";pixels="";buttons:string[]=[];
    title(t:string){this.caption=t;return this;}
    button(t:string){this.buttons.push(t);return this;}
    body(t:string){this.pixels=t;return this;}
    async show(){forms.push(this);return {selection:choices.shift()};}
  }
  const mock = {
    ActionFormData,
    world: {
      beforeEvents: { worldInitialize: signal() },
      afterEvents: {...projectileSignals(),entityRemove:signal()},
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
      run(fn:()=>void){fn();},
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
    await import(url(script.replace('from "@minecraft/server-ui"','from "'+url('// '+realm+'\nexport const {ActionFormData}=globalThis.__rwRender;')+'"')));
    const baseline=timers.filter(t=>t.interval>0).length;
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
    assert.equal(timers.filter((t) => t.interval > 0).length, baseline);

    // Drive the same fold-key item hooks as the game, not the amethyst demo.
    const carriers = new Map<string, typeof mob>();
    let serial=0,patches=0;
    Object.assign(dimension,{
      getBlockFromRay:()=>undefined,
      spawnEntity(typeId:string,location:Vector3){
        assert.equal(typeId, carrier.identifier);
        const id="view"+serial++;
        const actor={...mob,id,typeId,location,setRotation(){},remove(){carriers.delete(id);}};
        carriers.set(id,actor);return actor;
      },
    });
    Object.assign(mock.world,{getEntity:(id:string)=>id===player.id?player:id===mob.id?mob:carriers.get(id)});
    Object.assign(mob,{matches:()=>true,teleport(at:Vector3){mob.location=at},clearVelocity(){},applyImpulse(){}});
    Object.assign(player,{
      getGameMode:()=>"creative",getRotation:()=>({x:0,y:0}),
      setPropertyOverrideForEntity(_actor:unknown,key:string){assert.ok(carrier.properties[key],key);patches++},removePropertyOverrideForEntity(){},
    });
    let hooks!: {onUseOn(e:unknown):void;onUse(e:unknown):void};
    mock.world.beforeEvents.worldInitialize.fire({itemComponentRegistry:{registerCustomComponent(id:string,c:typeof hooks){if(id==="lookingglass:rw_item_fold_key")hooks=c;}}});
    blocked=false;holding=true;item="lookingglass:fold_key";teleports.length=0;
    const event={source:player,itemStack:{typeId:item,amount:1}};
    const ui=JSON.parse(strFromU8(files["lookingglass_RP/ui/rw_lookingglass_screens.json"]));
    const panel=ui.rw_lookingglass_screens.controls.find((c:{choices?:unknown})=>c.choices).choices;
    const slots=new Set<number>();
    function checkBindings(node:any,parent?:any){
      if(node.collection_index!==undefined){
        assert.equal(parent.type,"stack_panel");
        assert.equal(parent.collection_name,"form_buttons");
        slots.add(node.collection_index);
      }
      for(const child of node.controls??[])checkBindings(Object.values(child)[0],node);
    }
    checkBindings(panel);

    async function changeWidth(action:number){
      choices.push(7,action);
      hooks.onUse(event);
      for(let i=0;i<4;i++){advance(1);await Promise.resolve();}
    }
    await changeWidth(0);
    assert.equal(forms[0].caption,"rw.lookingglass.choices");
    assert.equal(forms[0].buttons[8],"3 格");
    assert.equal(forms[1].buttons[8],"4 格");
    assert.equal(forms[0].pixels,"l");
    assert.equal(forms[0].buttons.length,slots.size);
    assert.deepEqual(forms[0].buttons.slice(0,4),["取消","完成","宽度","−"]);
    assert.match(forms[0].buttons[54],/折界器/);
    const preview=forms[0].buttons.slice(55);
    assert.equal(preview.length,32);
    assert.ok(preview.every(line=>/^p[0-8]{36}$/.test(line)));
    assert.match(preview.join(""),/2/);
    assert.notDeepEqual(preview,forms[1].buttons.slice(55));
    await changeWidth(1);
    assert.equal(forms[2].buttons[8],"3 格","cancel discards edits");
    choices.push(3,1);hooks.onUse(event);
    for(let i=0;i<4;i++){advance(1);await Promise.resolve();}
    assert.equal(forms[4].buttons[8],"4 格","done saves edits");
    assert.equal(forms[5].buttons[8],"3 格");
    // Select half size in the same panel, then cross in both directions.
    choices.push(32, 1); hooks.onUse(event);
    for(let i=0;i<4;i++){advance(1);await Promise.resolve();}
    assert.equal(forms[6].buttons[32], "0.5×");
    function place(z:number){
      hooks.onUse(event);
      hooks.onUseOn({...event,block:{location:vec.of(0,64,z),dimension},usedOnBlockPermutation:{type:{id:"minecraft:sand"}}});
      advance(1);
    }
    player.location=vec.of(.5,65,.5);place(3);place(-4);advance(1);
    assert.equal(carriers.size,12);assert.ok(patches>0);
    mob.location=vec.of(.5,65,3.3);walk(3.3);
    mob.location=vec.of(.5,65,3.7);walk(3.7);
    assert.ok(mob.location.z< -3,"animals use the fold-key crossing");
    assert.equal(teleports.length,1);assert.ok(player.location.z< -3);
    advance(1);assert.equal(teleports.length,1);
    walk(-3.7);assert.equal(teleports.length,2);assert.ok(player.location.z>3);
    assert.deepEqual(scales, [0.5, 1]);
    player.isSneaking=true;hooks.onUse(event);advance(1);assert.equal(carriers.size,0);
    assert.equal(properties.get("lookingglass:fold.gates"),undefined);
  } finally {
    delete globals.__rwRender;
  }
});

function archive(name: string, data: Buffer) {
  const index = Buffer.alloc(16 + 256);
  index.write("7d2725b1a0527026", "hex");
  index.writeUInt32LE(1, 8);
  index.writeUInt32LE(1, 12);
  index[16] = name.length;
  index.write(name, 17);
  index.writeUInt32LE(data.length, 16 + 252);
  return Buffer.concat([index, data]);
}

test("player scaling reads the latest applicable behavior layer from a Store installation", () => {
  const parent = mkdtempSync(join(tmpdir(), "rw-player-"));
  const pack = join(parent, "resource_packs", "vanilla");
  const base = join(parent, "behavior_packs", "vanilla", "entities");
  const overlay = join(parent, "behavior_packs", "vanilla_1.26.70", "__brarchive");
  try {
    mkdirSync(base, { recursive: true });
    mkdirSync(overlay, { recursive: true });
    writeFileSync(join(base, "player.json"), "base");
    const path = join(overlay, "entities.brarchive");
    const bytes = archive("player.json", Buffer.from("overlay"));
    writeFileSync(path, bytes);
    assert.equal(vanillaPlayer(pack, "1.26.50"), "base");
    assert.equal(vanillaPlayer(pack, "1.26.71"), "overlay");
    writeFileSync(path, bytes.subarray(0, -1));
    assert.throws(() => vanillaPlayer(pack, "1.26.71"), /Invalid or unsupported Bedrock archive/);
  } finally {
    rmSync(parent, { recursive: true, force: true });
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
    const packed = join(parent, "vanilla_1.26.71", "__brarchive", "textures");
    mkdirSync(packed, { recursive: true });
    image.writeUInt32BE(128, 20);
    writeFileSync(join(packed, "blocks.brarchive"), archive("new_top.png", image));
    assert.equal(blockTextures("1.26.70", vanilla).sheets.new_top.count, 4);
    assert.equal(blockTextures("1.26.71", vanilla).sheets.new_top.count, 8);
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});
