import assert from "node:assert/strict";
import test from "node:test";
import { resolve } from "node:path";
import { discoverDeclarations } from "../lib/compiler/declarations.mts";
import { loadParticleDefinitions } from "../lib/compiler/particles/registry.mts";
import { loadEntities } from "../lib/compiler/entities/registry.mts";
import { config } from "../lib/project/config.mts";
import { bedrockEntities } from "../lib/platforms/bedrock/entities/entities.mts";
import { createPropertySync } from "../lib/platforms/bedrock/runtime/property-sync.mts";
import { propertyLayout, propertyExpression } from "../lib/platforms/bedrock/entities/property-layout.mts";
import { visualProperty } from "../sdk/visual-property.mts";
import { strider } from "../examples/iron-strider/src/warden.mts";

const flags = Array.from({ length: 26 }, (_, i) => visualProperty("f" + i, i % 2 === 0));
const entity = {
  ...strider,
  client: { ...strider.client!, properties: [...strider.client!.properties!, ...flags] },
};
const layout = propertyLayout("test", entity);
function fixture() {
  const sync = createPropertySync("test", { "test:warden": layout });
  const saved = { ...layout.defaults };
  const writes = new Map<string, number>();
  let count = 0;
  const actor = {
    id: "a",
    typeId: "test:warden",
    getProperty: (name: string) => saved[name],
    setProperty(name: string, value: number) {
      count++;
      writes.set(name, value);
    },
  };
  const view = new Map<string, number | boolean>();
  const viewer = {
    id: "v",
    setPropertyOverrideForEntity(_: unknown, name: string, value: number | boolean) {
      view.set(name, value);
    },
    removePropertyOverrideForEntity(_: unknown, name: string) {
      view.delete(name);
    },
  };
  return { actor, viewer, view, writes, sync, count: () => count };
}

test("two 24-bit words round-trip all centidegrees with partial and repeated writes", () => {
  const { actor, sync, writes, count } = fixture();
  const a = "test:rw_pose_left_hip_a",
    b = "test:rw_pose_left_hip_b";
  for (let i = 0; i <= 36000; i++) {
    const z = (i - 18000) / 100;
    const patch = { ik_left_hip_x: -z, ik_left_hip_y: z, ik_left_hip_z: z };
    const before = count();
    sync.apply(actor, patch);
    assert.ok(count() - before <= 2);
    const first = Math.fround(writes.get(a)!),
      second = Math.fround(writes.get(b)!);
    assert.equal(first % 65536, 36000 - i);
    assert.equal(second % 65536, i);
    assert.equal(Math.floor(first / 65536) + Math.floor(second / 65536) * 256, i);
    const after = count();
    sync.apply(actor, patch);
    assert.equal(count(), after);
  }
  sync.apply(actor, { ik_left_hip_x: 1 });
  assert.equal(writes.get(a)! % 65536, 18100);
  assert.equal(Math.floor(writes.get(a)! / 65536), 36000 % 256);
  sync.remove(actor.id);
  sync.apply(actor, { ik_left_hip_x: 1 });
  assert.equal(Math.floor(writes.get(a)! / 65536), 18000 % 256);
});

test("viewer overrides preserve sibling flags and follow shared pose changes", () => {
  const { actor, viewer, view, sync } = fixture();
  const set = (key: string, value: boolean | number | null) =>
    sync.override(actor, viewer, key, value);
  set("f0", false);
  set("f23", true);
  set("f25", true);
  assert.equal(view.get("test:rw_flags_0"), 0xd55554);
  assert.equal(view.get("test:rw_flags_1"), 3);
  set("f0", null);
  assert.equal(view.get("test:rw_flags_0"), 0xd55555);
  set("f23", null);
  assert.ok(!view.has("test:rw_flags_0"));
  assert.match(propertyExpression("test", entity, "f25"), /rw_flags_1/);
  set("ik_left_hip_x", 10);
  sync.apply(actor, { ik_left_hip_z: -180 });
  assert.equal(view.get("test:rw_pose_left_hip_a"), 19000);
  sync.leave(viewer.id);
  view.clear();
  sync.apply(actor, { ik_left_hip_z: 0 });
  assert.equal(view.size, 0);
});

test("Bedrock fails the build beyond 32 properties including state and timeline", async () => {
  const project = config(resolve("examples/iron-strider"), "bedrock");
  const declarations = await discoverDeclarations(project);
  const particles = await loadParticleDefinitions(project, declarations.particles);
  const [compiled] = await loadEntities(project, declarations.entities);
  const withExtra = (n: number) => ({
    ...compiled,
    client: {
      ...compiled.client!,
      properties: [
        ...compiled.client!.properties!,
        ...Array.from({ length: n }, (_, i) => visualProperty("extra" + i, 0)),
      ],
    },
  });
  bedrockEntities(project, [withExtra(12)], {}, "bedrock", particles);
  assert.throws(
    () => bedrockEntities(project, [withExtra(13)], {}, "bedrock", particles),
    /iron_strider:warden needs 33\/32/,
  );
});
