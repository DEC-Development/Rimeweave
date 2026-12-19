import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { Animate, FadeIn, SlideIn, EaseOut, Loop, animationFrame } from "../sdk/ui/index.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { containerScreenLayout } from "../lib/compiler/ui/container.mts";
import { storageFormSource } from "../lib/platforms/bedrock/storage-form.mts";
import { legacyFormCells, storagePlans } from "../lib/platforms/bedrock/storage.mts";
import { build } from "../lib/build/build.mts";
import { startHudPreview } from "../lib/dev/ui/preview.mts";
import { frostAlembic, frostDraught } from "../examples/container-ui/src/brewing.mts";
import { createGameAccess } from "../sdk/game-runtime.mts";
import { bedrockGameSource } from "../lib/platforms/bedrock/game-source.mts";

const root = resolve("examples/container-ui");
test("composed animation and native slots are compiled from TypeScript", async () => {
  const animation = Animate(12, FadeIn(), SlideIn(0, -4), EaseOut());
  assert.deepEqual(animationFrame(animation, 6), { opacity: 0.75, offset: [0, -1] });
  assert.deepEqual(animationFrame(animation, 12), { opacity: 1, offset: [0, 0] });
  assert.deepEqual(animationFrame(Animate(12, FadeIn(), Loop()), 12), {
    opacity: 0,
    offset: [0, 0],
  });
  assert.throws(() => Animate(12, FadeIn(), FadeIn()), /Duplicate/);
  const { blocks } = await discoverDeclarations(config(root));
  const cache = blocks.find(block => block.id === "expedition_cache")!;
  const layout = containerScreenLayout(cache);
  assert.equal(layout.animation, undefined);
  assert.equal(layout.slots.length, 27);
  const cells=legacyFormCells(cache)!;
  assert.deepEqual(cells.slice(0,27),Array.from({length:27},(_,i)=>i));
  assert.deepEqual(cells.slice(27,36),["1","1/2","All","-","amount","+",-1,-1,-1]);
  const brewing = legacyFormCells(blocks.find(block => block.id === "frost_alembic")!)!;
  assert.deepEqual([1,4,20,22,24,33].map(index=>brewing[index]), [0,1,2,3,4,-1]);
  assert.deepEqual(cells.slice(36,63),Array.from({length:27},(_,i)=>36+i));
  assert.deepEqual(cells.slice(72,81),Array.from({length:9},(_,i)=>27+i));
});

test("Bedrock range selects entity-free structure storage and native block inventory", async () => {
  const artifacts = await build(root, "bedrock", false, { minecraft: ">=1.26.32" });
  assert.deepEqual(artifacts.map(path => path.match(/mc([0-9.]+)-bedrock/)?.[1]), ["1.26.32", "1.26.50", "1.26.70"]);
  for (const artifact of artifacts) {
    const files = unzipSync(readFileSync(artifact));
    const parse = (path: string) => JSON.parse(strFromU8(files[path]));
    const bp = "winter_container_BP/", rp = "winter_container_RP/";
    assert.ok(!Object.keys(files).some(path => path.startsWith(bp + "entities/rw_storage_")));
    const block = parse(bp + "blocks/expedition_cache.json")["minecraft:block"];
    const stand = parse(bp + "blocks/frost_alembic.json")["minecraft:block"];
    const icon = files[rp + "textures/item/frost_alembic.png"];
    assert.deepEqual([...icon.slice(16,24)], [0,0,0,16,0,0,0,16]);
    assert.equal(files[rp + "textures/ui/frost_alembic.png"], undefined);
    const script = strFromU8(files[bp + "scripts/main.js"]);
    if (artifact.includes("1.26.32")) assert.match(script, /"winter_container:frost_alembic":\s*"textures\/item\/frost_alembic"/);
    assert.doesNotMatch(script, /closeAllForms/);
    assert.match(script, /new CustomForm\(/);
    const deps = parse(bp + "manifest.json").dependencies;
    const uiVersion = artifact.includes("1.26.32") ? "2.1.0" : artifact.includes("1.26.50") ? "2.2.0" : "2.4.0";
    assert.ok(deps.some((d: { module_name: string; version: string }) =>
      d.module_name === "@minecraft/server-ui" && d.version === uiVersion));
    if (artifact.includes("1.26.32")) {
      assert.ok(deps.some((d: { module_name: string; version: string }) =>
        d.module_name === "@minecraft/server" && d.version === "2.8.0"));
      assert.doesNotMatch(strFromU8(files[rp + "ui/server_form.json"]), /rw_winter_container_frost_alembic/);
    } else assert.equal(files[rp + "ui/server_form.json"], undefined);
    const models = Object.keys(files)
      .filter(path => path.startsWith(rp + "models/blocks/") && path.endsWith(".geo.json"))
      .flatMap(path => parse(path)["minecraft:geometry"]);
    assert.equal(models.filter(model => model.description.identifier === stand.components["minecraft:geometry"]).length, 1);
    assert.equal(files[rp + "models/block/frost_alembic.geo.json"], undefined);
    const material = stand.components["minecraft:material_instances"]["*"].texture;
    const texture = parse(rp + "textures/terrain_texture.json").texture_data[material].textures;
    assert.ok(files[rp + texture + ".png"]);
    assert.equal(parse(bp + "items/frost_draught.json")["minecraft:item"].components["minecraft:use_animation"], "drink");
    assert.notEqual(block.components["minecraft:selection_box"], false);
    assert.equal(block.components["minecraft:collision_box"], undefined);
    if (artifact.includes("1.26.32")) {
      assert.equal(block.components["minecraft:block_entity"], undefined);
      assert.ok(parse(bp + "manifest.json").dependencies.some((d: { module_name: string }) => d.module_name === "@minecraft/server-ui"));
      assert.match(strFromU8(files[bp + "scripts/main.js"]), /structureManager\.createFromWorld/);
      assert.match(strFromU8(files[bp + "scripts/main.js"]), /"minecraft:glass_bottle":\s*"textures\/items\/potion_bottle_empty"/);
      assert.equal(files[rp + "ui/chest_screen.json"], undefined);
      const ui=parse(rp+"ui/server_form.json");
      const screens=Object.assign({},...ui.long_form.controls);
      const panel=screens.rw_winter_container_expedition_cache;
      assert.ok(panel.controls.some((entry:Record<string,unknown>)=>entry.amount_controls));
      const grid=panel.controls.find((entry:Record<string,unknown>)=>entry.slots).slots;
      assert.equal(grid.collection_name,"form_buttons");
      assert.deepEqual(grid.grid_dimensions,[9,3]);
      assert.equal(grid.grid_item_template,"server_form.rw_storage_slot");
      assert.deepEqual(panel.size,[176,166]);
      assert.ok(panel.controls.some((entry:Record<string,unknown>)=>entry["background@common.dialog_background_opaque"]));
      const inventory=panel.controls.find((entry:Record<string,unknown>)=>entry.inventory_0).inventory_0;
      assert.deepEqual(inventory.offset,[7,86]);
      assert.equal(inventory.collection_name,"form_buttons");
      assert.equal(inventory.controls[0]["0@server_form.rw_storage_cell"].collection_index,36);
      const hotbar=panel.controls.find((entry:Record<string,unknown>)=>entry.hotbar).hotbar;
      assert.deepEqual(hotbar.offset,[7,143]);
      assert.equal(hotbar.controls[8]["8@server_form.rw_storage_cell"].collection_index,80);
    } else {
      assert.equal(block.components["minecraft:block_entity"].container.slot_count, 27);
      assert.equal(block.components["minecraft:block_entity"].container.title, "Expedition Cache");
      assert.equal(stand.components["minecraft:block_entity"].container.slot_count, 5);
      assert.equal(block.components["minecraft:block_entity"].container.show_ui_on_interaction,true);
      assert.equal(stand.components["minecraft:block_entity"].container.show_ui_on_interaction,false);
      assert.equal(files[rp + "ui/data_driven_container_screen.json"], undefined);
    }
  }
});
test("Bedrock 1.21 uses explicit refresh without requiring DDUI or a form manager", async () => {
  const paths = await build(root, "bedrock", false, { minecraft: "<1.26.30" });
  assert.equal(paths.length, 2);
  for (const path of paths) {
    const files = unzipSync(readFileSync(path));
    const script = strFromU8(files["winter_container_BP/scripts/main.js"]);
    assert.doesNotMatch(script, /closeAllForms|import \* as DDUI/);
    const form = JSON.parse(strFromU8(files["winter_container_RP/ui/server_form.json"]));
    const screen = Object.assign({}, ...form.long_form.controls).rw_winter_container_frost_alembic;
    const controls = Object.assign({}, ...screen.controls);
    assert.ok(controls.refresh);
    assert.equal(controls.slot_4.controls[0]["cell@server_form.rw_storage_cell"].collection_index, 24);
    const display = Object.assign({}, ...controls.storage.controls[0].decoration.controls);
    assert.deepEqual(display.display_10.controls[0].value.controls[12].fill_12.size, [72, 4]);
  }
});

test("DDUI keeps one form open and only updates changed bindings during a split", async () => {
  const c = { ...config(root), resolvedMinecraft: "1.26.32" };
  const plan = storagePlans(c, await discoverDeclarations(c)).find(p => p.block.endsWith(":frost_alembic"))!;
  const values = plan.display!.slice();
  let watch: (() => void) | undefined, close!: () => void, shows = 0;
  const system = {
    runInterval(fn: () => void) { watch = fn; return 1; },
    clearRun() { watch = undefined; },
  };
  class Field<T> {
    writes = 0;
    value: T;
    constructor(value: T) { this.value = value; }
    getData() { return this.value; }
    setData(next: T) { assert.notEqual(next, this.value); this.value = next; this.writes++; }
  }
  const buttons: (() => void)[] = [];
  const sliders: Record<string, Field<number>> = {};
  const labels: Field<string>[] = [];
  class Form {
    dropdown() {} divider() {} closeButton() {}
    label(field: Field<string>) { labels.push(field); }
    slider(name: string, field: Field<number>) { sliders[name] = field; }
    button(label: Field<string> | string, click: () => void) {
      if (typeof label !== "string") labels.push(label);
      buttons.push(click);
    }
    show() { shows++; return new Promise<void>(done => close = done); }
  }
  const ui = { CustomForm: Form, ObservableString: Field, ObservableNumber: Field, ObservableBoolean: Field };
  const location = { x: 1, y: 2, z: 3 };
  const dimension = { id: "overworld", getBlock: () => ({ typeId: plan.block }) };
  const item = { typeId: "mod:tool", amount: 10, maxAmount: 64, isStackableWith: () => true,
    clone() { return { ...this }; } };
  let personal: typeof item | undefined = item, moved: typeof item | undefined;
  const player = { id: "one", dimension, location, getComponent: () => ({ container: {
    size: 1, getItem: () => personal, setItem: (_: number, stack: typeof item) => personal = stack,
  } }) };
  const storage = Object.assign(() => ({
    size: 5, getItem: (i: number) => i === 0 ? moved : undefined,
    setItem: (_: number, stack: typeof item) => moved = stack,
  }), { owner: () => ({ getDynamicProperty: () => JSON.stringify(values) }) });
  const open = new Function("system", "resolve", "liveUi", "readItems", storageFormSource + "\nreturn open;")(
    system, storage, ui, (inventory: { size: number; getItem(i: number): unknown }) =>
      Array.from({ length: inventory.size }, (_, i) => inventory.getItem(i)));
  const session = open(player, dimension, location, plan);
  buttons[0]();
  sliders.Amount.value = 4;
  const before = labels.map(label => label.writes);
  values[10] = "12";
  watch!();
  watch!();
  assert.equal(shows, 1);
  assert.equal(sliders.Progress.value, 60);
  assert.equal(sliders.Progress.writes, 1);
  assert.deepEqual(labels.map(label => label.writes), before);
  assert.equal(sliders.Amount.value, 4);
  buttons[1]();
  assert.equal(moved?.amount, 4);
  assert.equal(personal.amount, 6);
  close();
  await session;
  assert.equal(watch, undefined);
  assert.equal(shows, 1);
});

test("Frost Alembic runs the TS recipe through the Bedrock inventory bridge", () => {
  class Stack {
    readonly typeId:string;
    amount:number;
    readonly nameTag:string;
    constructor(typeId:string, amount:number, nameTag="") {
      this.typeId=typeId;
      this.amount=amount;
      this.nameTag=nameTag;
    }
    clone(){return new Stack(this.typeId,this.amount,this.nameTag);}
  }
  const slots: (Stack|undefined)[] = [
    new Stack("minecraft:blaze_powder", 2, "fuel"),
    new Stack("minecraft:amethyst_shard", 1),
    ...Array.from({length:3},()=>new Stack("minecraft:glass_bottle",1)),
  ];
  let fail = false;
  const native = {
    size: slots.length,
    getItem: (index:number) => slots[index]?.clone(),
    setItem(index:number, item?:Stack) {
      if(fail && index===3)throw Error("write failed");
      slots[index]=item;
    },
  };
  const game = new Function("createGameAccess","nativeWorld","storageInventory","ItemStack","toolItemSnapshot",
    bedrockGameSource+"\nreturn gameAccess;")(
      createGameAccess,{getDimension:()=>({})},()=>native,Stack,
      (item?:Stack)=>item && {typeId:item.typeId,count:item.amount},
    );
  const inventory=game.dimension("overworld").getInventory({x:0,y:64,z:0});
  let sounds=0;
  const self={inventory,data:{batch:"",ticks:0},playSound(){sounds++;}};
  const tick=()=>frostAlembic.onTick!(self as unknown as Parameters<NonNullable<typeof frostAlembic.onTick>>[0]);
  for(let i=0;i<6;i++)tick();
  const shard=slots[1];
  slots[1]=undefined;
  tick();
  assert.equal(self.data.ticks,0);
  assert.equal(slots[0]?.amount,2);
  slots[1]=shard;
  for(let i=0;i<9;i++)tick();
  const before=slots.map(stack=>stack?.clone());
  fail=true;
  assert.throws(tick,/write failed/);
  assert.deepEqual(slots,before);
  fail=false;
  tick();
  assert.equal(sounds,1);
  assert.equal(self.data.ticks,100);
  assert.deepEqual(slots[0],new Stack("minecraft:blaze_powder",1,"fuel"));
  assert.equal(slots[1],undefined);
  for(const item of slots.slice(2))assert.deepEqual(item,new Stack("winter_container:frost_draught",1));
  assert.equal(inventory.exchange([{slot:0,consume:"minecraft:blaze_powder"},{slot:1,consume:"minecraft:amethyst_shard"}]),false);
  assert.equal(slots[0]?.amount,1);
  assert.throws(()=>inventory.exchange([0,0].map(slot=>({slot,consume:"minecraft:blaze_powder"}))),/Duplicate/);
  slots.fill(undefined);
  tick();
  assert.equal(self.data.ticks, 0);
  const effects:unknown[]=[];
  const drink=frostDraught.onConsume! as Function;
  drink({}, {addEffect:(...args:unknown[])=>effects.push(args)});
  assert.deepEqual(effects,[["minecraft:speed",{duration:600,amplifier:1}]]);
});
test("native container live preview uses vanilla chest geometry", async () => {
  const preview = await startHudPreview(root);
  try {
    const list = await (await fetch(preview.url + "/api/previews")).json();
    assert.equal(list.error, "");
    assert.ok(
      list.previews.some((item: { id: string }) => item.id === "container:expedition_cache"),
    );
    const frame = await (
      await fetch(preview.url + "/api/frame", {
        method: "POST",
        body: JSON.stringify({ id: "container:expedition_cache", state: {} }),
      })
    ).json();
    assert.equal(frame.width, 176);
    assert.equal(frame.height, 166);
    assert.equal(frame.foregroundDraw.length, 63 * 3);
    assert.equal(frame.animatedDraw.length, 0);
    assert.equal(frame.motion, undefined);
    const brew = async (ticks: number) => (await fetch(preview.url + "/api/frame", {
      method: "POST", body: JSON.stringify({ id: "container:frost_alembic", state: { ticks } }),
    })).json();
    const halfway = await brew(60);
    assert.equal(halfway.animatedDraw.find((n: any) => n.color === "#65e7ed").width, 72);
    assert.ok(halfway.animatedDraw.some((n: any) => n.text === "60%"));
    assert.ok(halfway.foregroundDraw.some((n: any) => n.texture === "textures/item/frost_alembic.png"));
    const ready = await brew(100);
    assert.ok(ready.animatedDraw.some((n: any) => n.text === "Ready"));
    assert.ok(ready.animatedDraw.some((n: any) => n.texture === "textures/item/frost_draught.png"));
    assert.deepEqual(ready.foregroundDraw, halfway.foregroundDraw);
  } finally {
    await preview.close();
  }
});

test("NetEase data example compiles its custom native screen and slot listener", async () => {
  const [artifact] = await build(resolve("examples/ui-data"), "netease", false);
  const files = unzipSync(readFileSync(artifact));
  const ui = JSON.parse(
    strFromU8(files["resource_pack/ui/winter_ui_data_storage_expedition_cache.json"]),
  );
  assert.equal(ui.slots.controls.length, 10);
  const python = Object.keys(files).find((path) => path.endsWith("/containers.py"));
  assert.ok(python);
  assert.match(strFromU8(files[python]), /PlayerAddCustomContainerItemServerEvent/);
  assert.match(strFromU8(files[python]), /rw_container:winter_ui_data:expedition_cache/);
});
