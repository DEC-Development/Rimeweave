import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";
import { Animate, FadeIn, SlideIn, EaseOut, Loop, animationFrame } from "../sdk/ui/index.mts";
import { config } from "../lib/project/config.mts";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { containerScreenLayout } from "../lib/compiler/ui/container.mts";
import { build } from "../lib/build/build.mts";
import { startHudPreview } from "../lib/dev/ui/preview.mts";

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
  const layout = containerScreenLayout(blocks[0]);
  assert.deepEqual(layout.animation, animation);
  assert.equal(layout.slots.length, 9);
});

test("Bedrock native menu is scoped to the named storage entity and uses real slots", async () => {
  const [artifact] = await build(root, "bedrock", false);
  const files = unzipSync(readFileSync(artifact));
  const json = (path: string) => JSON.parse(strFromU8(files[path]));
  const entity = json("winter_container_BP/entities/rw_storage_expedition_cache.json")[
    "minecraft:entity"
  ];
  assert.equal(entity.components["minecraft:inventory"].inventory_size, 9);
  assert.equal(entity.components["minecraft:inventory"].container_type, "minecart_chest");
  const ui = json("winter_container_RP/ui/chest_screen.json");
  const panel =
    ui.small_chest_panel_top_half.modifications[0].value[0].rw_winter_container_expedition_cache;
  assert.match(panel.visible, /rw_container:winter_container:expedition_cache/);
  const controls = panel.controls[1].storage.controls;
  assert.deepEqual(
    controls
      .slice(1)
      .map(
        (entry: Record<string, { collection_index: number }>) =>
          Object.values(entry)[0].collection_index,
      ),
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal(controls[0].decoration.alpha, "@chest.rw_winter_container_expedition_cache_alpha");
  assert.equal(ui.rw_winter_container_expedition_cache_offset.duration, 0.6);
});

test("native container live preview includes animation samples and fixed interactive slots", async () => {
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
    assert.equal(frame.foregroundDraw.length, 90);
    assert.ok(frame.animatedDraw.length > 0);
    assert.deepEqual(frame.motion[0], { opacity: 0, offset: [0, -4] });
    assert.deepEqual(frame.motion.at(-1), { opacity: 1, offset: [0, 0] });
  } finally {
    await preview.close();
  }
});

test("NetEase data example compiles its custom native screen and slot listener", async () => {
  const [artifact] = await build(resolve("examples/container-ui-data"), "netease", false);
  const files = unzipSync(readFileSync(artifact));
  const ui = JSON.parse(
    strFromU8(files["resource_pack/ui/winter_container_data_storage_expedition_cache.json"]),
  );
  assert.equal(ui.slots.controls.length, 10);
  const python = Object.keys(files).find((path) => path.endsWith("/containers.py"));
  assert.ok(python);
  assert.match(strFromU8(files[python]), /PlayerAddCustomContainerItemServerEvent/);
  assert.match(strFromU8(files[python]), /rw_container:winter_container_data:expedition_cache/);
});
