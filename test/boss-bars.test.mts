import test from "node:test";
import { striderPose } from "../tools/strider-pose.mts";
import { vec } from "../sdk/game.mts";
import { skills } from "../examples/iron-strider/src/duel.mts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync, strFromU8 } from "fflate";
import { build } from "../lib/build/build.mts";
import { bedrockBossBars } from "../lib/platforms/bedrock/ui/boss-bars.mts";
import type { Files } from "../lib/build/artifacts.mts";

test("Iron Strider exports aligned blade trails and independent native boss bars", async () => {
  const [artifact] = await build("examples/iron-strider", "bedrock", false);
  checkSwordTrails(artifact);
  const pack = unzipSync(readFileSync(artifact));
  const json = (key: string) => JSON.parse(strFromU8(pack["iron_strider_" + key]));
  const properties = json("BP/entities/warden.json")["minecraft:entity"].description.properties;
  assert.equal(Object.keys(properties).length, 20);
  assert.equal(Object.keys(properties).filter(name => name.includes(":rw_pose_")).length, 16);
  const motions = json("RP/animations/rw_warden_motion.json").animations;
  const ik = JSON.stringify(motions["animation.iron_strider.warden.rw_ik"]);
  assert.doesNotMatch(ik, /rw_view_ik_/);
  for (const [, key] of ik.matchAll(/query\.property\('([^']+)'\)/g)) assert.ok(properties[key], key);
  for (const name of ["slash", "reverse", "cleave"]) {
    const bones = motions["animation.iron_strider.warden." + name].bones;
    for (const [bone, channels] of Object.entries<any>(bones)) {
      for (const values of Object.values<any>(channels)) {
        if (Array.isArray(values)) continue;
        const times = Object.keys(values).map(Number);
        assert.deepEqual(times, [...times].sort((a,b) => a-b));
        for (const frame of Object.values<any>(values)) {
          assert.ok(Array.isArray(frame) || (frame.pre && frame.post));
        }
      }
      if (/^(arc|drop)_/.test(bone)) {
        const widths = Object.values<number[]>(channels.scale);
        assert.ok(widths.every(scale => scale.every(n => n >= 0 && n <= 1)));
        assert.ok(channels.scale["0.0"].includes(0));
        assert.ok(widths.at(-1)!.includes(0));
      }
    }
    assert.ok(Object.values(bones.sword.rotation).every(Array.isArray));
  }
  const components = json("BP/entities/warden.json")["minecraft:entity"].components;
  assert.equal(components["minecraft:knockback_resistance"].value, 1);
  const players = json("RP/animations/iron_strider_player_motions.json").animations;
  for (const clip of ["guard", "deflect"]) {
    const { bones } = players["animation.iron_strider.player." + clip];
    assert.ok(bones.rightarm.rotation && bones.leftarm.rotation);
  }
  const boss = components["minecraft:boss"];
  assert.deepEqual(boss, { name: "铁步战将", hud_range: 22, should_darken_sky: false });
  assert.ok(!pack["iron_strider_RP/ui/hud_screen.json"]);
  const [path] = json("RP/ui/_ui_defs.json").ui_defs;
  const panel = json("RP/" + path).boss_health_panel;
  assert.equal(panel.bindings[0].binding_collection_name, "boss_bars");
  const [, fallback, custom] = panel.controls;
  const meter = custom.rw_warden;
  assert.equal(meter.bindings[1].source_property_name, "(#bossName = '铁步战将')");
  assert.equal(fallback.vanilla.bindings[1].source_property_name, "(not (#bossName = '铁步战将'))");
  const [{ frame }, { health }] = meter.controls;
  for (const image of [frame, health]) assert.ok(pack["iron_strider_RP/" + image.texture + ".png"]);
  assert.equal(health.bindings[0].binding_name, "#progress_percentage");
  assert.equal(health.bindings[0].binding_name_override, "#clip_ratio");
});

test("adding a skin preserves existing UI definitions and checks textures", () => {
  const files: Files = {
    "rp/ui/_ui_defs.json": JSON.stringify({ ui_defs: ["ui/hud_screen.json"] }),
  };
  const boss = {
    id: "a",
    size: { width: 1, height: 1 },
    health: 20,
    bossBar: { name: "A", skin: { frame: "textures/frame", fill: "textures/fill" } },
  } as const;
  assert.throws(() => bedrockBossBars("demo", [boss], files, "rp"), /Missing boss bar/);
  files["rp/textures/frame.png"] = files["rp/textures/fill.png"] = new Uint8Array(4);
  bedrockBossBars("demo", [boss], files, "rp");
  assert.deepEqual(JSON.parse(String(files["rp/ui/_ui_defs.json"])).ui_defs, [
    "ui/hud_screen.json",
    "ui/rw_demo_boss.json",
  ]);
});

function checkSwordTrails(path: string) {
  const pose = striderPose(path);
  for (const [clip, start, end] of [
    ["slash", 15, 22],
    ["reverse", 11, 18],
    ["cleave", 24, 31],
  ] as const) {
    const vertical = clip === "cleave";
    const tip = (time: number) => {
      const points = pose(clip, time).bone("sword")!.cubes[10].corners;
      return vec.scale(vec.add(points[0], points[3]), 0.5);
    };
    const impact = tip(skills[clip].impact);
    if (!vertical) {
      const contact = pose(clip, skills[clip].impact).bone("sword")!.cubes[10].center;
      for (const t of [0, 1.5, 3])
        assert.ok(vec.distance(contact, pose("bind",t).bone("sword")!.cubes[10].center) < 1e-6);
      assert.ok(vec.distance(contact, pose("bind",7).bone("sword")!.cubes[10].center) > 1);
    }
    assert.ok(Math.abs(impact.x) < 0.2 && impact.z > 6 && impact.y < 1.7, clip);
    // Each strip spans two successive samples. Test in world space after all
    // parent transforms, including fractional frames and the entire fade-out.
    for (let i = -6; i <= (end + 4 - start) * 6; i++) {
      const time = start + i / 6;
      const model = pose(clip, time);
      const belt = model.bone("pelvis")!.cubes[0];
      assert.equal(Math.min(...belt.corners.map(p => p.y)), 45 / 16, clip + " belt moved");
      const history = Array.from({ length: 9 }, (_, k) =>
        tip(Math.max(start, Math.min(end, time - (3 * k) / 8))),
      );
      for (let k = 0; k < 8; k++) {
        const corners = model.bone((vertical ? "drop_" : "arc_") + k)!.cubes[0].corners;
        if (time < start || time > end + 3) {
          assert.ok(vec.distance(corners[0], corners[vertical ? 2 : 1]) < 1e-6);
          continue;
        }
        const [a, b] = [0, vertical ? 2 : 1].map((j) =>
          vec.add(corners[j], vec.scale(vec.subtract(corners[j + 4], corners[j]), 2 / 23)),
        );
        const error = (u: number, v: number) =>
          Math.max(vec.distance(a, history[u]), vec.distance(b, history[v]));
        assert.ok(
          Math.min(error(k, k + 1), error(k + 1, k)) < 0.005,
          clip + " tick " + time + " strip " + k,
        );
      }
    }
  }
}
